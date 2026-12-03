import express from 'express';
import multer from 'multer';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { auth, uid } from '../middleware/auth';
import { LogEntry } from '../models/LogEntry';
import { User } from '../models/User';
import { Album } from '../models/Album';
import { ensureAlbum, findReleaseGroup } from '../services/musicbrainz';
import { recalcAlbumRating, dayRange } from '../services/albums';
import { ah, HttpError, MBID_RE } from '../utils/http';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const COLUMNS = [
  'mbid',
  'artist',
  'title',
  'release_date',
  'rating',
  'review',
  'listened_at',
  'relisten',
  'liked',
  'tags',
  'want_to_listen',
];

router.get(
  '/export',
  auth,
  ah(async (req, res) => {
    const user = await User.findById(uid(req)).populate('wantToListen');
    if (!user) throw new HttpError(404, 'User not found');
    const entries = await LogEntry.find({ user: user._id }).sort({ listenedAt: -1 }).populate('album');
    const wantIds = new Set((user.wantToListen as any[]).map((a) => String(a._id)));
    const rows: any[][] = entries.map((e: any) => [
      e.album?.mbid,
      e.album?.artist,
      e.album?.title,
      e.album?.releaseDate || '',
      e.rating ?? '',
      e.review || '',
      e.listenedAt ? new Date(e.listenedAt).toISOString() : '',
      e.relisten ? 'true' : 'false',
      e.liked ? 'true' : 'false',
      (e.tags || []).join('|'),
      wantIds.has(String(e.album?._id)) ? 'true' : 'false',
    ]);
    for (const a of user.wantToListen as any[]) {
      rows.push([a.mbid, a.artist, a.title, a.releaseDate || '', '', '', '', 'false', 'false', '', 'true']);
    }
    const csv = stringify(rows, { header: true, columns: COLUMNS });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="wavelength-${user.username}.csv"`);
    res.send(csv);
  })
);

interface ParsedRow {
  row: number;
  mbid: string | null;
  artist: string;
  title: string;
  rating: number | null;
  review?: string;
  listenedAt?: Date;
  relisten: boolean;
  liked: boolean;
  tags: string[];
  wantOnly: boolean;
}

const truthy = (v: any) => /^(true|1|yes|y)$/i.test(String(v ?? '').trim());
const toRating = (v: any, divide = 1): number | null => {
  const n = parseFloat(String(v ?? '').trim());
  if (!isFinite(n) || n <= 0) return null;
  const r = Math.round((n / divide) * 2) / 2;
  return Math.min(5, Math.max(0.5, r));
};
const toDate = (v: any): Date | undefined => {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  const d = new Date(s);
  return isNaN(d.getTime()) ? undefined : d;
};
const pick = (rec: Record<string, any>, ...names: string[]) => {
  for (const n of names) {
    const key = Object.keys(rec).find((k) => k.trim().toLowerCase() === n.toLowerCase());
    if (key && String(rec[key] ?? '').trim()) return String(rec[key]).trim();
  }
  return '';
};

router.post(
  '/import',
  auth,
  upload.single('file'),
  ah(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Missing file (multipart field "file")');
    const dryRun = String(req.query.dryRun ?? 'true') !== 'false';
    let records: Record<string, any>[];
    try {
      records = parse(req.file.buffer, {
        columns: true,
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        relax_quotes: true,
        trim: true,
      });
    } catch (e: any) {
      throw new HttpError(400, `Invalid CSV: ${e.message}`);
    }
    const headers = records.length ? Object.keys(records[0]) : [];
    const format: 'wavelength' | 'rym' = headers.some((h) => h.includes('RYM Album')) ? 'rym' : 'wavelength';

    const rows: ParsedRow[] = records.map((r, i) => {
      if (format === 'rym') {
        const artist =
          [pick(r, 'First Name'), pick(r, 'Last Name')].filter(Boolean).join(' ') ||
          [pick(r, 'First Name localized'), pick(r, 'Last Name localized')].filter(Boolean).join(' ');
        return {
          row: i + 2,
          mbid: null,
          artist,
          title: pick(r, 'Title'),
          rating: toRating(pick(r, 'Rating'), 2),
          review: pick(r, 'Review') || undefined,
          listenedAt: toDate(pick(r, 'Purchase Date')),
          relisten: false,
          liked: false,
          tags: [],
          wantOnly: false,
        };
      }
      const mbid = pick(r, 'mbid');
      const rating = toRating(pick(r, 'rating'));
      const review = pick(r, 'review') || undefined;
      const listenedAt = toDate(pick(r, 'listened_at'));
      return {
        row: i + 2,
        mbid: MBID_RE.test(mbid) ? mbid.toLowerCase() : null,
        artist: pick(r, 'artist'),
        title: pick(r, 'title'),
        rating,
        review,
        listenedAt,
        relisten: truthy(pick(r, 'relisten')),
        liked: truthy(pick(r, 'liked')),
        tags: pick(r, 'tags')
          .split('|')
          .map((t) => t.trim())
          .filter(Boolean),
        wantOnly: truthy(pick(r, 'want_to_listen')) && rating == null && !review && !listenedAt,
      };
    });

    const userId = uid(req);
    const result = {
      format,
      imported: 0,
      skipped: 0,
      duplicates: 0,
      unmatched: [] as { row: number; artist: string; title: string }[],
      preview: [] as { artist: string; title: string; rating: number | null; mbid: string | null }[],
    };
    const matchCache = new Map<string, string | null>();
    const touched = new Set<string>();

    for (const r of rows) {
      if (!r.mbid && (!r.artist || !r.title)) {
        result.skipped++;
        continue;
      }
      let mbid = r.mbid;
      if (!mbid) {
        const k = `${r.artist.toLowerCase()}|${r.title.toLowerCase()}`;
        if (!matchCache.has(k)) {
          try {
            matchCache.set(k, (await findReleaseGroup(r.artist, r.title))?.mbid ?? null);
          } catch {
            matchCache.set(k, null);
          }
        }
        mbid = matchCache.get(k)!;
      }
      if (result.preview.length < 50) result.preview.push({ artist: r.artist, title: r.title, rating: r.rating, mbid });
      if (!mbid) {
        result.unmatched.push({ row: r.row, artist: r.artist, title: r.title });
        continue;
      }

      // Duplicate detection
      const existingAlbum = await Album.findOne({ mbid });
      if (existingAlbum) {
        if (r.wantOnly) {
          const already = await User.exists({ _id: userId, wantToListen: existingAlbum._id });
          if (already) {
            result.duplicates++;
            continue;
          }
        } else {
          const q: any = { user: userId, album: existingAlbum._id };
          if (r.listenedAt) q.listenedAt = dayRange(r.listenedAt);
          if (await LogEntry.exists(q)) {
            result.duplicates++;
            continue;
          }
        }
      }

      if (dryRun) {
        result.imported++;
        continue;
      }
      try {
        const album = existingAlbum ?? (await ensureAlbum(mbid));
        if (r.wantOnly) {
          await User.updateOne({ _id: userId }, { $addToSet: { wantToListen: album._id } });
        } else {
          await LogEntry.create({
            user: userId,
            album: album._id,
            rating: r.rating,
            review: r.review,
            listenedAt: r.listenedAt ?? new Date(),
            relisten: r.relisten,
            liked: r.liked,
            tags: r.tags,
          });
          touched.add(String(album._id));
        }
        result.imported++;
      } catch {
        result.skipped++;
      }
    }
    for (const id of touched) await recalcAlbumRating(id);
    res.json(result);
  })
);

export default router;
