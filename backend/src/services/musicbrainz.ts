import { Album, IAlbum } from '../models/Album';
import { SearchCache } from '../models/ListenSuggestion';
import { HttpError } from '../utils/http';
import { FEATURED_ALBUMS } from '../data/featuredAlbums';

const MB_BASE = 'https://musicbrainz.org/ws/2';
const USER_AGENT = 'Wavelength/1.0 ( contact@example.com )';
const DETAILS_TTL_MS = 1000 * 60 * 60 * 24 * 30; // refresh album details monthly

export interface SearchResult {
  mbid: string;
  title: string;
  artist: string;
  releaseDate?: string;
  primaryType?: string;
  coverImage: string;
}

export const coverUrl = (mbid: string, size: 250 | 500 = 250) =>
  `https://coverartarchive.org/release-group/${mbid}/front-${size}`;

// ---- Rate-limited queue: MusicBrainz allows ~1 request per second ----
let chain: Promise<unknown> = Promise.resolve();
let lastRequest = 0;

function schedule<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = lastRequest + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequest = Date.now();
    return task();
  });
  chain = run.catch(() => undefined);
  return run;
}

async function mbFetch(path: string, retries = 1): Promise<any> {
  return schedule(async () => {
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(`${MB_BASE}/${path}${sep}fmt=json`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
    if (res.status === 503 && retries > 0) return { __retry: true };
    if (res.status === 404) throw new HttpError(404, 'Album not found on MusicBrainz');
    if (!res.ok) throw new HttpError(502, `MusicBrainz error ${res.status}`);
    return res.json();
  }).then((data: any) => (data && data.__retry ? mbFetch(path, retries - 1) : data));
}

const artistCredit = (ac: any[] | undefined): string =>
  (ac || []).map((c) => `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`).join('').trim();

function mapReleaseGroup(rg: any): SearchResult {
  return {
    mbid: rg.id,
    title: rg.title,
    artist: artistCredit(rg['artist-credit']),
    releaseDate: rg['first-release-date'] || undefined,
    primaryType: rg['primary-type'] || undefined,
    coverImage: coverUrl(rg.id),
  };
}

async function searchItunes(q: string): Promise<SearchResult[]> {
  try {
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&limit=20`);
    if (!res.ok) return [];
    const data: any = await res.json();
    return (data.results || []).map((item: any) => ({
      mbid: `itunes-${item.collectionId}`,
      title: item.collectionName,
      artist: item.artistName,
      releaseDate: item.releaseDate ? item.releaseDate.slice(0, 10) : undefined,
      primaryType: item.collectionType === 'Album' ? 'Album' : 'EP',
      coverImage: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '600x600bb') : '',
    }));
  } catch {
    return [];
  }
}

async function fetchItunesAlbum(itunesId: string): Promise<IAlbum> {
  const id = itunesId.replace(/^itunes-/, '');
  const res = await fetch(`https://itunes.apple.com/lookup?id=${id}&entity=song`);
  if (!res.ok) throw new HttpError(404, 'Album not found');
  const data: any = await res.json();
  const results = data.results || [];
  const coll = results.find((r: any) => r.wrapperType === 'collection') || results[0];
  if (!coll) throw new HttpError(404, 'Album not found');

  const songs = results.filter((r: any) => r.wrapperType === 'track');
  const tracks = songs.map((s: any, idx: number) => ({
    position: s.trackNumber || idx + 1,
    title: s.trackName,
    length: s.trackTimeMillis,
  }));

  const cover = coll.artworkUrl100 ? coll.artworkUrl100.replace('100x100bb', '600x600bb') : '';
  const update = {
    mbid: `itunes-${id}`,
    title: coll.collectionName,
    artist: coll.artistName,
    releaseDate: coll.releaseDate ? coll.releaseDate.slice(0, 10) : undefined,
    primaryType: 'Album',
    genres: coll.primaryGenreName ? [coll.primaryGenreName] : [],
    coverImage: cover,
    tracks,
    detailsFetchedAt: new Date(),
  };

  const album = await Album.findOneAndUpdate({ mbid: `itunes-${id}` }, { $set: update }, { upsert: true, new: true });
  return album!;
}

export async function searchReleaseGroups(q: string, page = 1, limit = 25): Promise<SearchResult[]> {
  const cleanQ = q.toLowerCase().trim();
  const offset = (Math.max(1, page) - 1) * limit;
  const key = `rg:${cleanQ}:${offset}:${limit}`;
  const cached = await SearchCache.findOne({ key }).lean().catch(() => null);
  if (cached) return cached.results as SearchResult[];

  // 1. Check if matches any in FEATURED_ALBUMS
  const localMatches = FEATURED_ALBUMS.filter(
    (a) => a.title.toLowerCase().includes(cleanQ) || a.artist.toLowerCase().includes(cleanQ)
  ).map((a) => ({
    mbid: a.mbid,
    title: a.title,
    artist: a.artist,
    releaseDate: a.releaseDate,
    primaryType: a.primaryType,
    coverImage: a.coverImage,
  }));

  // 2. Query iTunes (fast, rich covers) and MusicBrainz in parallel
  const [itunesRes, mbRes] = await Promise.allSettled([
    searchItunes(q),
    mbFetch(`release-group?query=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`),
  ]);

  const itunesResults = itunesRes.status === 'fulfilled' ? itunesRes.value : [];
  const mbData = mbRes.status === 'fulfilled' ? mbRes.value : null;
  const mbResults = (mbData?.['release-groups'] || []).map(mapReleaseGroup);

  // Merge and deduplicate by artist + title
  const seen = new Set<string>();
  const combined: SearchResult[] = [];

  for (const item of [...localMatches, ...itunesResults, ...mbResults]) {
    const k = `${norm(item.artist)}|${norm(item.title)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    combined.push(item);
  }

  await SearchCache.updateOne({ key }, { key, results: combined, createdAt: new Date() }, { upsert: true }).catch(() => undefined);
  return combined;
}

const luceneEscape = (s: string) => s.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');

/** Best-effort match of artist+title to a release-group. */
export async function findReleaseGroup(artist: string, title: string): Promise<SearchResult | null> {
  if (!artist || !title) return null;
  const cleanTitle = title.replace(/\s*[-(\[]\s*(remaster(ed)?|deluxe|expanded|anniversary).*$/i, '').trim() || title;
  const q = `releasegroup:"${luceneEscape(cleanTitle)}" AND artist:"${luceneEscape(artist)}"`;
  const key = `match:${q.toLowerCase()}`;
  const cached = await SearchCache.findOne({ key }).lean().catch(() => null);
  if (cached) return (cached.results as SearchResult | null) ?? null;

  const data = await mbFetch(`release-group?query=${encodeURIComponent(q)}&limit=10`);
  const groups: any[] = data['release-groups'] || [];
  const t = norm(cleanTitle);
  const best =
    groups.find((g) => norm(g.title) === t && g['primary-type'] === 'Album') ||
    groups.find((g) => norm(g.title) === t) ||
    groups.find((g) => (g.score ?? 0) >= 90);
  const result = best ? mapReleaseGroup(best) : null;
  await SearchCache.updateOne({ key }, { key, results: result, createdAt: new Date() }, { upsert: true }).catch(
    () => undefined
  );
  return result;
}

function pickRelease(releases: any[]): any | null {
  if (!releases?.length) return null;
  const score = (r: any) => (r.status === 'Official' ? 0 : 1);
  return [...releases].sort((a, b) => {
    const s = score(a) - score(b);
    if (s) return s;
    return (a.date || '9999').localeCompare(b.date || '9999');
  })[0];
}

/** Fetch album details (genres + tracklist) and upsert into Mongo. */
export async function ensureAlbum(mbid: string, opts: { withDetails?: boolean } = { withDetails: true }): Promise<IAlbum> {
  if (mbid.startsWith('itunes-')) {
    return fetchItunesAlbum(mbid);
  }

  const existing = await Album.findOne({ mbid });
  if (
    existing &&
    (!opts.withDetails ||
      (existing.detailsFetchedAt && Date.now() - existing.detailsFetchedAt.getTime() < DETAILS_TTL_MS))
  ) {
    return existing;
  }

  const feat = FEATURED_ALBUMS.find((f) => f.mbid === mbid);
  if (feat) {
    const album = await Album.findOneAndUpdate(
      { mbid },
      {
        $set: {
          mbid: feat.mbid,
          title: feat.title,
          artist: feat.artist,
          releaseDate: feat.releaseDate,
          genres: feat.genres,
          coverImage: feat.coverImage,
          primaryType: feat.primaryType,
          detailsFetchedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );
    return album!;
  }

  const rg = await mbFetch(`release-group/${mbid}?inc=genres+tags+artist-credits+releases`);
  const genres: string[] = (rg.genres?.length ? rg.genres : rg.tags || [])
    .sort((a: any, b: any) => (b.count || 0) - (a.count || 0))
    .slice(0, 8)
    .map((g: any) => g.name);

  let tracks: { position: number; title: string; length?: number }[] = [];
  const release = pickRelease(rg.releases || []);
  if (release) {
    try {
      const rel = await mbFetch(`release/${release.id}?inc=recordings`);
      let pos = 0;
      for (const medium of rel.media || []) {
        for (const t of medium.tracks || []) {
          pos += 1;
          tracks.push({ position: pos, title: t.title, length: t.length ?? t.recording?.length ?? undefined });
        }
      }
    } catch {
      tracks = [];
    }
  }

  const credit = rg['artist-credit'] || [];
  const update = {
    mbid,
    title: rg.title,
    artist: artistCredit(credit) || 'Unknown artist',
    artistMbid: credit[0]?.artist?.id,
    releaseDate: rg['first-release-date'] || undefined,
    primaryType: rg['primary-type'] || undefined,
    secondaryTypes: rg['secondary-types'] || [],
    coverImage: coverUrl(mbid, 500),
    genres,
    tracks,
    detailsFetchedAt: new Date(),
  };
  const album = await Album.findOneAndUpdate({ mbid }, { $set: update }, { upsert: true, new: true });
  return album!;
}

/** Upsert a minimal album from a search result without hitting MusicBrainz again. */
export async function ensureAlbumFromResult(r: SearchResult): Promise<IAlbum> {
  const album = await Album.findOneAndUpdate(
    { mbid: r.mbid },
    {
      $setOnInsert: {
        mbid: r.mbid,
        title: r.title,
        artist: r.artist || 'Unknown artist',
        releaseDate: r.releaseDate,
        primaryType: r.primaryType,
        coverImage: coverUrl(r.mbid, 500),
        genres: [],
      },
    },
    { upsert: true, new: true }
  );
  return album!;
}
