import { supabase, isSupabaseConfigured } from '../services/supabase';
import { ensureAlbumInDb, searchAlbums } from '../services/api';
import type { CsvImportResult } from '../types';

const VALID_ID_RE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|itunes-\d+|deezer-\d+)$/i;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');

const truthy = (v: unknown) => /^(true|1|yes|y|si|sí)$/i.test(String(v ?? '').trim());

function toRating(raw: unknown, divide = 1): number | null {
  const str = String(raw ?? '').trim().replace(',', '.');
  const n = parseFloat(str);
  if (!Number.isFinite(n) || n <= 0) return null;
  const scaled = n / divide;
  const rounded = Math.round(scaled * 2) / 2;
  return Math.min(5, Math.max(0.5, rounded));
}

function toDateIso(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Parser RFC-4180 que soporta BOM UTF-8, comillas escapadas, saltos de línea internos y delimitador `,` o `;`. */
function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  // Detectar delimitador en la primera línea (Excel en español suele exportar con `;`)
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delim = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function parseRecords(text: string): { headers: string[]; records: Record<string, string>[] } {
  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) {
    throw new Error('El archivo CSV está vacío o no tiene filas de datos.');
  }
  const headers = matrix[0].map((h) => h.trim());
  const records = matrix.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cols[idx] ?? '').trim();
    });
    return obj;
  });
  return { headers, records };
}

function pick(rec: Record<string, string>, ...names: string[]): string {
  for (const n of names) {
    const key = Object.keys(rec).find((k) => k.trim().toLowerCase() === n.toLowerCase());
    if (key && rec[key]) return rec[key].trim();
  }
  return '';
}

interface ParsedRow {
  row: number;
  mbid: string | null;
  artist: string;
  title: string;
  rating: number | null;
  review?: string;
  listenedAt?: string;
  relisten: boolean;
  liked: boolean;
  tags: string[];
  wantOnly: boolean;
}

async function resolveAlbumMbid(
  artist: string,
  title: string,
  cache: Map<string, string | null>
): Promise<string | null> {
  const key = `${norm(artist)}|${norm(title)}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  const cleanTitle =
    title
      .replace(/\s*[-([\s]*(remaster(ed)?|deluxe|expanded|anniversary).*$/i, '')
      .trim() || title;

  try {
    const results = await searchAlbums(`${artist} ${cleanTitle}`.trim());
    const tNorm = norm(cleanTitle);
    const aNorm = norm(artist);
    const best =
      results.find((r) => norm(r.title) === tNorm && (!aNorm || norm(r.artist).includes(aNorm))) ||
      results.find((r) => (norm(r.title).includes(tNorm) || tNorm.includes(norm(r.title))) && (!aNorm || norm(r.artist).includes(aNorm))) ||
      results.find((r) => norm(r.title) === tNorm) ||
      results[0];

    const mbid = best?.mbid || null;
    cache.set(key, mbid);
    return mbid;
  } catch {
    cache.set(key, null);
    return null;
  }
}

export async function runCsvImport(
  file: File,
  dryRun: boolean,
  onProgress?: (done: number, total: number) => void
): Promise<CsvImportResult> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase no está configurado para importar CSV.');
  }

  const { data: authData } = await supabase.auth.getUser();
  const userId = authData?.user?.id;
  if (!userId) throw new Error('Inicia sesión para importar tu diario CSV.');

  const text = await file.text();
  const { headers, records } = parseRecords(text);

  const isRym = headers.some(
    (h) => h.toLowerCase().includes('rym album') || h.toLowerCase() === 'first name'
  );
  const format: 'wavelength' | 'rym' = isRym ? 'rym' : 'wavelength';

  // Detectar si RYM exporta notas en escala 1-10 (estándar RYM) o ya en 0.5-5
  const rymMaxRating = isRym
    ? Math.max(0, ...records.map((r) => parseFloat(pick(r, 'Rating').replace(',', '.')) || 0))
    : 5;
  const rymDivide = isRym && rymMaxRating > 5 ? 2 : 1;

  const rows: ParsedRow[] = records.map((r, i) => {
    if (format === 'rym') {
      const artist =
        [pick(r, 'First Name'), pick(r, 'Last Name')].filter(Boolean).join(' ') ||
        [pick(r, 'First Name localized'), pick(r, 'Last Name localized')].filter(Boolean).join(' ') ||
        pick(r, 'Artist');
      const rawTags = pick(r, 'Tags');
      return {
        row: i + 2,
        mbid: null,
        artist,
        title: pick(r, 'Title'),
        rating: toRating(pick(r, 'Rating'), rymDivide),
        review: pick(r, 'Review') || undefined,
        listenedAt: toDateIso(pick(r, 'Purchase Date', 'Date')),
        relisten: false,
        liked: false,
        tags: rawTags
          ? rawTags
              .split(/[|;,]/)
              .map((t) => t.trim())
              .filter(Boolean)
          : [],
        wantOnly: false,
      };
    }

    const rawMbid = pick(r, 'mbid');
    const rating = toRating(pick(r, 'rating', 'nota'));
    const review = pick(r, 'review', 'reseña', 'resena') || undefined;
    const listenedAt = toDateIso(pick(r, 'listened_at', 'fecha', 'date'));
    const rawTags = pick(r, 'tags', 'etiquetas');
    return {
      row: i + 2,
      mbid: VALID_ID_RE.test(rawMbid) ? rawMbid : null,
      artist: pick(r, 'artist', 'artista'),
      title: pick(r, 'title', 'titulo', 'título', 'album', 'álbum'),
      rating,
      review,
      listenedAt,
      relisten: truthy(pick(r, 'relisten', 'reescucha')),
      liked: truthy(pick(r, 'liked', 'favorito')),
      tags: rawTags
        ? rawTags
            .split(/[|;,]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
      wantOnly: truthy(pick(r, 'want_to_listen')) && rating == null && !review && !listenedAt,
    };
  });

  // Cargar entradas existentes del usuario para evitar duplicados
  const { data: existingRows } = await supabase
    .from('log_entries')
    .select('listened_at, album:albums(mbid)')
    .eq('user_id', userId)
    .limit(2000);

  const existingSet = new Set<string>();
  const existingMbidSet = new Set<string>();
  for (const er of existingRows || []) {
    const m = (er as any).album?.mbid;
    if (!m) continue;
    existingMbidSet.add(m);
    const day = er.listened_at ? new Date(er.listened_at).toISOString().slice(0, 10) : '';
    existingSet.add(`${m}|${day}`);
  }

  let imported = 0;
  let skipped = 0;
  let duplicates = 0;
  const unmatched: CsvImportResult['unmatched'] = [];
  const preview: CsvImportResult['preview'] = [];
  const resolveCache = new Map<string, string | null>();

  // Procesar en lotes de 4 filas para ser rápido sin saturar las APIs públicas
  const BATCH = 4;
  for (let start = 0; start < rows.length; start += BATCH) {
    const slice = rows.slice(start, start + BATCH);
    await Promise.all(
      slice.map(async (item) => {
        if (!item.title && !item.mbid) {
          skipped += 1;
          return;
        }

        const mbid =
          item.mbid || (await resolveAlbumMbid(item.artist, item.title, resolveCache));

        if (preview.length < 30) {
          preview.push({
            artist: item.artist || 'Desconocido',
            title: item.title || item.mbid || 'Sin título',
            rating: item.rating,
            mbid,
          });
        }

        if (!mbid) {
          unmatched.push({ row: item.row, artist: item.artist, title: item.title });
          return;
        }

        const day = item.listenedAt ? item.listenedAt.slice(0, 10) : '';
        const isDup = day ? existingSet.has(`${mbid}|${day}`) : existingMbidSet.has(mbid);
        if (isDup && !item.wantOnly) {
          duplicates += 1;
          return;
        }

        if (!dryRun) {
          const album = await ensureAlbumInDb(mbid);
          if (item.wantOnly) {
            await supabase
              .from('watchlist')
              .upsert({ user_id: userId, album_id: album._id }, { onConflict: 'user_id,album_id' });
          } else {
            const { error: insErr } = await supabase.from('log_entries').insert({
              user_id: userId,
              album_id: album._id,
              rating: item.rating,
              review: item.review || null,
              listened_at: item.listenedAt || new Date().toISOString(),
              relisten: item.relisten,
              liked: item.liked,
              tags: item.tags,
            });
            if (insErr) throw new Error(insErr.message);
            existingMbidSet.add(mbid);
            if (day) existingSet.add(`${mbid}|${day}`);
          }
        }

        imported += 1;
      })
    );
    onProgress?.(Math.min(rows.length, start + BATCH), rows.length);
  }

  return {
    format,
    imported,
    skipped,
    duplicates,
    unmatched,
    preview,
  };
}
