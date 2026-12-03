import { HttpError } from './http.js';

export interface MusicSearchResult {
  mbid: string;
  title: string;
  artist: string;
  releaseDate?: string;
  primaryType?: string;
  coverImage: string;
}

export interface AlbumRecordInput {
  mbid: string;
  title: string;
  artist: string;
  artist_mbid: string | null;
  release_date: string | null;
  primary_type: string;
  secondary_types: string[];
  genres: string[];
  cover_image: string;
  tracks: { position: number; title: string; length?: number }[];
  details_fetched_at: string;
}

const USER_AGENT = 'Wavelength/1.0 ( https://github.com/lr-codes/WaveLength )';
const MB_BASE = 'https://musicbrainz.org/ws/2';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');

const upgradeItunesCover = (url?: string) =>
  url ? url.replace(/\d+x\d+bb/i, '600x600bb') : '';

const mbCoverUrl = (mbid: string, size: 250 | 500 = 250) =>
  `https://coverartarchive.org/release-group/${mbid}/front-${size}`;

const artistCredit = (ac: any[] | undefined): string =>
  (ac || []).map((c) => `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`).join('').trim();

async function fetchJson(url: string, headers: Record<string, string> = {}, timeoutMs = 6500): Promise<any> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new HttpError(res.status, `Upstream HTTP ${res.status}`);
  return res.json();
}

export function dedupeResults(items: MusicSearchResult[]): MusicSearchResult[] {
  const seen = new Set<string>();
  const out: MusicSearchResult[] = [];
  for (const item of items) {
    if (!item.mbid || !item.title || !item.artist) continue;
    const key = `${norm(item.artist)}|${norm(item.title)}`;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

// =====================================================================
// Búsqueda en APIs públicas (iTunes + Deezer + MusicBrainz)
// =====================================================================

export async function searchItunes(q: string, limit = 25): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&limit=${limit}`
    );
    return (data.results || [])
      .filter((item: any) => item.collectionId && item.collectionName && item.artistName)
      .map((item: any) => ({
        mbid: `itunes-${item.collectionId}`,
        title: item.collectionName,
        artist: item.artistName,
        releaseDate: item.releaseDate ? String(item.releaseDate).slice(0, 10) : undefined,
        primaryType: item.collectionType === 'Album' ? 'Album' : 'EP',
        coverImage: upgradeItunesCover(item.artworkUrl100),
      }));
  } catch {
    return [];
  }
}

export async function searchDeezer(q: string, limit = 20): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://api.deezer.com/search/album?q=${encodeURIComponent(q)}&limit=${limit}`
    );
    return (data.data || [])
      .filter((item: any) => item.id && item.title && item.artist?.name)
      .map((item: any) => ({
        mbid: `deezer-${item.id}`,
        title: item.title,
        artist: item.artist.name,
        primaryType:
          item.record_type === 'ep' ? 'EP' : item.record_type === 'single' ? 'Single' : 'Album',
        coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
      }));
  } catch {
    return [];
  }
}

export async function searchMusicBrainz(
  q: string,
  offset = 0,
  limit = 15
): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `${MB_BASE}/release-group?query=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}&fmt=json`,
      { 'User-Agent': USER_AGENT },
      5000
    );
    return (data['release-groups'] || [])
      .filter((rg: any) => rg.id && rg.title)
      .map((rg: any) => ({
        mbid: rg.id,
        title: rg.title,
        artist: artistCredit(rg['artist-credit']) || 'Artista desconocido',
        releaseDate: rg['first-release-date'] || undefined,
        primaryType: rg['primary-type'] || 'Album',
        coverImage: mbCoverUrl(rg.id, 250),
      }));
  } catch {
    return [];
  }
}

export async function searchAllProviders(q: string, page = 1): Promise<MusicSearchResult[]> {
  const limit = 25;
  const offset = (Math.max(1, page) - 1) * limit;

  // Para la página 1 priorizamos iTunes + Deezer (portadas en alta calidad) + MusicBrainz.
  // Para páginas posteriores, paginamos en MusicBrainz y complementamos.
  const [itunesResults, deezerResults, mbResults] = await Promise.all([
    page === 1 ? searchItunes(q, 25) : Promise.resolve([]),
    page === 1 ? searchDeezer(q, 20) : Promise.resolve([]),
    searchMusicBrainz(q, offset, 20),
  ]);

  return dedupeResults([...itunesResults, ...deezerResults, ...mbResults]);
}

// =====================================================================
// Rankings y novedades en vivo (Apple Music RSS + Deezer Charts)
// =====================================================================

export async function fetchAppleCharts(
  country: 'es' | 'us' = 'us',
  limit = 20
): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://rss.marketingtools.apple.com/api/v2/${country}/music/most-played/${limit}/albums.json`
    );
    return (data.feed?.results || [])
      .filter((item: any) => item.id && item.name && item.artistName)
      .map((item: any) => ({
        mbid: `itunes-${item.id}`,
        title: item.name,
        artist: item.artistName,
        releaseDate: item.releaseDate || undefined,
        primaryType: 'Album',
        coverImage: upgradeItunesCover(item.artworkUrl100),
      }));
  } catch {
    return [];
  }
}

export async function fetchDeezerCharts(limit = 20): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(`https://api.deezer.com/chart/0/albums?limit=${limit}`);
    return (data.data || [])
      .filter((item: any) => item.id && item.title && item.artist?.name)
      .map((item: any) => ({
        mbid: `deezer-${item.id}`,
        title: item.title,
        artist: item.artist.name,
        primaryType:
          item.record_type === 'ep' ? 'EP' : item.record_type === 'single' ? 'Single' : 'Album',
        coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
      }));
  } catch {
    return [];
  }
}

export async function fetchLiveFeatured() {
  const [appleUs, appleEs, deezerChart] = await Promise.all([
    fetchAppleCharts('us', 20),
    fetchAppleCharts('es', 20),
    fetchDeezerCharts(20),
  ]);

  const trending = dedupeResults([...appleEs.slice(0, 12), ...appleUs.slice(0, 12)]).slice(0, 18);
  const globalAndIndie = dedupeResults([...deezerChart, ...appleUs]).filter(
    (a) => !trending.some((t) => t.mbid === a.mbid)
  );
  const classics = globalAndIndie.length >= 6 ? globalAndIndie.slice(0, 18) : dedupeResults([...deezerChart, ...appleUs]).slice(0, 18);
  const all = dedupeResults([...trending, ...classics]);

  return {
    trending,
    classics,
    spain: appleEs,
    global: appleUs,
    deezer: deezerChart,
    all,
  };
}

// =====================================================================
// Detalle completo de álbum por ID (iTunes / Deezer / MusicBrainz)
// =====================================================================

async function lookupItunesRaw(id: string, country?: string): Promise<any[]> {
  const suffix = country ? `&country=${country}` : '';
  const data = await fetchJson(
    `https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song${suffix}`
  );
  return data.results || [];
}

export async function fetchItunesAlbumDetails(itunesId: string): Promise<AlbumRecordInput> {
  const id = itunesId.replace(/^itunes-/, '');
  let results = await lookupItunesRaw(id);
  if (!results.length) {
    results = await lookupItunesRaw(id, 'es');
  }
  const coll = results.find((r: any) => r.wrapperType === 'collection') || results[0];
  if (!coll) throw new HttpError(404, 'Álbum no encontrado en iTunes / Apple Music');

  const songs = results.filter((r: any) => r.wrapperType === 'track');
  const tracks = songs.map((s: any, idx: number) => ({
    position: s.trackNumber || idx + 1,
    title: s.trackName,
    length: s.trackTimeMillis,
  }));

  return {
    mbid: `itunes-${id}`,
    title: coll.collectionName,
    artist: coll.artistName,
    artist_mbid: null,
    release_date: coll.releaseDate ? String(coll.releaseDate).slice(0, 10) : null,
    primary_type: coll.collectionType === 'Album' ? 'Album' : 'EP',
    secondary_types: [],
    genres: coll.primaryGenreName ? [coll.primaryGenreName] : [],
    cover_image: upgradeItunesCover(coll.artworkUrl100),
    tracks,
    details_fetched_at: new Date().toISOString(),
  };
}

export async function fetchDeezerAlbumDetails(deezerId: string): Promise<AlbumRecordInput> {
  const id = deezerId.replace(/^deezer-/, '');
  const data = await fetchJson(`https://api.deezer.com/album/${encodeURIComponent(id)}`);
  if (!data || data.error || !data.title) {
    throw new HttpError(404, 'Álbum no encontrado en Deezer');
  }

  const genres: string[] = (data.genres?.data || [])
    .map((g: any) => g.name)
    .filter(Boolean);

  const tracks = (data.tracks?.data || []).map((t: any, idx: number) => ({
    position: t.track_position || idx + 1,
    title: t.title,
    length: t.duration ? Number(t.duration) * 1000 : undefined,
  }));

  return {
    mbid: `deezer-${id}`,
    title: data.title,
    artist: data.artist?.name || 'Artista desconocido',
    artist_mbid: null,
    release_date: data.release_date || null,
    primary_type:
      data.record_type === 'ep' ? 'EP' : data.record_type === 'single' ? 'Single' : 'Album',
    secondary_types: [],
    genres,
    cover_image: data.cover_xl || data.cover_big || data.cover_medium || '',
    tracks,
    details_fetched_at: new Date().toISOString(),
  };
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

export async function fetchMusicBrainzAlbumDetails(mbid: string): Promise<AlbumRecordInput> {
  const rg = await fetchJson(
    `${MB_BASE}/release-group/${encodeURIComponent(mbid)}?inc=genres+tags+artist-credits+releases&fmt=json`,
    { 'User-Agent': USER_AGENT },
    8000
  ).catch((err) => {
    if (err instanceof HttpError && err.status === 404) {
      throw new HttpError(404, 'Álbum no encontrado en MusicBrainz');
    }
    throw new HttpError(502, 'Error al consultar MusicBrainz');
  });

  const genres: string[] = (rg.genres?.length ? rg.genres : rg.tags || [])
    .sort((a: any, b: any) => (b.count || 0) - (a.count || 0))
    .slice(0, 8)
    .map((g: any) => g.name);

  let tracks: { position: number; title: string; length?: number }[] = [];
  const release = pickRelease(rg.releases || []);
  if (release) {
    try {
      const rel = await fetchJson(
        `${MB_BASE}/release/${encodeURIComponent(release.id)}?inc=recordings&fmt=json`,
        { 'User-Agent': USER_AGENT },
        7000
      );
      let pos = 0;
      for (const medium of rel.media || []) {
        for (const t of medium.tracks || []) {
          pos += 1;
          tracks.push({
            position: pos,
            title: t.title,
            length: t.length ?? t.recording?.length ?? undefined,
          });
        }
      }
    } catch {
      tracks = [];
    }
  }

  const credit = rg['artist-credit'] || [];
  return {
    mbid,
    title: rg.title,
    artist: artistCredit(credit) || 'Artista desconocido',
    artist_mbid: credit[0]?.artist?.id || null,
    release_date: rg['first-release-date'] || null,
    primary_type: rg['primary-type'] || 'Album',
    secondary_types: rg['secondary-types'] || [],
    cover_image: mbCoverUrl(mbid, 500),
    genres,
    tracks,
    details_fetched_at: new Date().toISOString(),
  };
}

export async function fetchAlbumDetails(id: string): Promise<AlbumRecordInput> {
  if (id.startsWith('itunes-')) return fetchItunesAlbumDetails(id);
  if (id.startsWith('deezer-')) return fetchDeezerAlbumDetails(id);
  return fetchMusicBrainzAlbumDetails(id);
}
