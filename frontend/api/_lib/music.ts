import { HttpError } from './http.js';

export interface MusicSearchResult {
  mbid: string;
  title: string;
  artist: string;
  releaseDate?: string;
  primaryType?: string;
  coverImage: string;
  fans?: number;
}

export interface ArtistSearchResult {
  id: string;
  name: string;
  image: string;
  fans?: number;
  genre?: string;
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
  external_rating?: number | null;
  external_rating_count?: number;
  external_rating_source?: string | null;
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
  const byKey = new Map<string, MusicSearchResult>();
  const out: MusicSearchResult[] = [];
  for (const item of items) {
    if (!item.mbid || !item.title || !item.artist) continue;
    const key = `${norm(item.artist)}|${norm(item.title)}`;
    if (!key) continue;
    const existing = byKey.get(key);
    if (existing) {
      // Conservar el mayor número de fans entre ediciones del mismo lanzamiento (ej. original vs deluxe)
      if (typeof item.fans === 'number' && item.fans > (existing.fans || 0)) {
        existing.fans = item.fans;
      }
      continue;
    }
    const copy = { ...item };
    byKey.set(key, copy);
    out.push(copy);
  }
  return out;
}

// =====================================================================
// Búsqueda en APIs públicas (iTunes + Deezer + MusicBrainz)
// =====================================================================

export async function searchItunes(q: string, limit = 25): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&country=es&limit=${limit}`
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

export async function searchDeezerArtists(q: string, limit = 10): Promise<ArtistSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(q)}&limit=${limit}`
    );
    const cleanQ = norm(q);
    const list: ArtistSearchResult[] = (data.data || [])
      .filter((a: any) => a.id && a.name)
      .map((a: any) => ({
        id: `deezer-artist-${a.id}`,
        name: a.name,
        image: a.picture_big || a.picture_medium || a.picture || '',
        fans: typeof a.nb_fan === 'number' ? a.nb_fan : undefined,
      }));

    // Priorizar coincidencia exacta con el nombre buscado y ordenar por popularidad (fans)
    list.sort((a, b) => {
      const aExact = norm(a.name) === cleanQ ? 1 : 0;
      const bExact = norm(b.name) === cleanQ ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return (b.fans || 0) - (a.fans || 0);
    });

    // Deduplicar artistas homónimos con poquísimos fans si ya hay uno principal
    const out: ArtistSearchResult[] = [];
    const seenExact = new Set<string>();
    for (const art of list) {
      const k = norm(art.name);
      if (seenExact.has(k) && (art.fans || 0) < 500) continue;
      seenExact.add(k);
      out.push(art);
    }
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

function mapDeezerRecordType(t?: string): string {
  const clean = String(t || '').toLowerCase();
  if (clean === 'ep') return 'EP';
  if (clean === 'single') return 'Single';
  if (clean === 'compile' || clean === 'compilation') return 'Compilation';
  return 'Album';
}

export async function fetchArtistAlbums(artistId: string, artistName = ''): Promise<MusicSearchResult[]> {
  if (artistId.startsWith('deezer-artist-')) {
    const id = artistId.replace(/^deezer-artist-/, '');
    try {
      const [artInfo, data] = await Promise.all([
        artistName ? Promise.resolve({ name: artistName }) : fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}`).catch(() => ({ name: '' })),
        fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}/albums?limit=100`),
      ]);
      const resolvedName = artistName || artInfo?.name || 'Artista';
      const typeRank = (t?: string) => {
        const clean = String(t || '').toLowerCase();
        if (clean === 'album') return 0;
        if (clean === 'ep') return 1;
        if (clean === 'single') return 2;
        return 3;
      };
      const raw = (data.data || []).filter((a: any) => a.id && a.title);
      // Orden cronológico ascendente por defecto (primeros lanzamientos primero) para conservar fecha original al deduplicar
      raw.sort((a: any, b: any) => {
        const tr = typeRank(a.record_type) - typeRank(b.record_type);
        if (tr !== 0) return tr;
        const da = a.release_date ? String(a.release_date) : '9999-99-99';
        const db = b.release_date ? String(b.release_date) : '9999-99-99';
        return da.localeCompare(db);
      });
      return dedupeResults(
        raw.map((item: any) => ({
          mbid: `deezer-${item.id}`,
          title: item.title,
          artist: resolvedName,
          releaseDate: item.release_date || undefined,
          primaryType: mapDeezerRecordType(item.record_type),
          coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
          fans: typeof item.fans === 'number' ? item.fans : undefined,
        }))
      );
    } catch {
      return [];
    }
  }
  return [];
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

export async function searchFastAlbums(q: string): Promise<MusicSearchResult[]> {
  const [itunesResults, deezerResults] = await Promise.all([
    searchItunes(q, 8),
    searchDeezer(q, 8),
  ]);
  return dedupeResults([...itunesResults, ...deezerResults]);
}

export async function searchCatalog(
  q: string,
  page = 1
): Promise<{ artists: ArtistSearchResult[]; results: MusicSearchResult[] }> {
  const limit = 25;
  const offset = (Math.max(1, page) - 1) * limit;

  const [artists, itunesResults, deezerResults, mbResults] = await Promise.all([
    page === 1 ? searchDeezerArtists(q, 10) : Promise.resolve([]),
    page === 1 ? searchItunes(q, 25) : Promise.resolve([]),
    page === 1 ? searchDeezer(q, 20) : Promise.resolve([]),
    searchMusicBrainz(q, offset, 20),
  ]);

  // Si el término coincide exactamente (o muy cerca) con el nombre de un artista principal (ej. "walls"),
  // traemos también sus álbumes/EPs reales para mostrarlos arriba junto a los discos con ese título.
  let artistBoostAlbums: MusicSearchResult[] = [];
  const cleanQ = norm(q);
  const topArtist = artists[0];
  if (
    page === 1 &&
    topArtist &&
    (norm(topArtist.name) === cleanQ || norm(topArtist.name).startsWith(cleanQ))
  ) {
    const discog = await fetchArtistAlbums(topArtist.id, topArtist.name);
    artistBoostAlbums = discog.filter((a) => a.primaryType !== 'Single').slice(0, 10);
    if (artistBoostAlbums.length === 0) artistBoostAlbums = discog.slice(0, 6);
  }

  return {
    artists,
    results: dedupeResults([...artistBoostAlbums, ...itunesResults, ...deezerResults, ...mbResults]),
  };
}

export async function searchAllProviders(q: string, page = 1): Promise<MusicSearchResult[]> {
  const { results } = await searchCatalog(q, page);
  return results;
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

export async function fetchMusicBrainzRating(
  artist: string,
  title: string
): Promise<{ rating: number; count: number; source: 'MusicBrainz' } | null> {
  const cleanTitle = title.replace(/\(.*?\)|\[.*?\]/g, '').replace(/"/g, '').trim();
  const cleanArtist = artist.replace(/"/g, '').trim();
  if (!cleanTitle || !cleanArtist) return null;

  const targetTitle = norm(cleanTitle);
  const targetArtist = norm(cleanArtist);

  try {
    let data = await fetchJson(
      `${MB_BASE}/release-group?query=${encodeURIComponent(`releasegroup:"${cleanTitle}" AND artist:"${cleanArtist}"`)}&limit=4&fmt=json`,
      { 'User-Agent': USER_AGENT },
      3500
    );
    let rgs: any[] = data['release-groups'] || [];

    if (!rgs.length) {
      data = await fetchJson(
        `${MB_BASE}/release-group?query=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}&limit=4&fmt=json`,
        { 'User-Agent': USER_AGENT },
        3000
      );
      rgs = data['release-groups'] || [];
    }

    if (!rgs.length) return null;

    // Elegir la mejor coincidencia por título y artista normalizados
    const best =
      rgs.find((rg) => {
        const rgTitle = norm(String(rg.title || ''));
        const rgArtist = norm(artistCredit(rg['artist-credit']));
        return (
          (rgTitle === targetTitle || rgTitle.startsWith(targetTitle) || targetTitle.startsWith(rgTitle)) &&
          (rgArtist === targetArtist || rgArtist.includes(targetArtist) || targetArtist.includes(rgArtist))
        );
      }) || rgs[0];

    if (!best?.id) return null;

    const details = await fetchJson(
      `${MB_BASE}/release-group/${encodeURIComponent(best.id)}?inc=ratings&fmt=json`,
      { 'User-Agent': USER_AGENT },
      3500
    );
    const val = details?.rating?.value;
    const count = Number(details?.rating?.['votes-count'] || 0);
    if (val != null && count > 0) {
      return {
        rating: Math.round(Number(val) * 100) / 100,
        count,
        source: 'MusicBrainz',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchMusicBrainzAlbumDetails(mbid: string): Promise<AlbumRecordInput> {
  const rg = await fetchJson(
    `${MB_BASE}/release-group/${encodeURIComponent(mbid)}?inc=genres+tags+artist-credits+releases+ratings&fmt=json`,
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

  const extVal = rg.rating?.value;
  const extCount = Number(rg.rating?.['votes-count'] || 0);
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
    external_rating: extVal != null && extCount > 0 ? Math.round(Number(extVal) * 100) / 100 : null,
    external_rating_count: extVal != null && extCount > 0 ? extCount : 0,
    external_rating_source: extVal != null && extCount > 0 ? 'MusicBrainz' : null,
  };
}

export async function fetchAlbumDetails(id: string): Promise<AlbumRecordInput> {
  if (id.startsWith('itunes-')) {
    const album = await fetchItunesAlbumDetails(id);
    const ext = await fetchMusicBrainzRating(album.artist, album.title);
    if (ext) {
      album.external_rating = ext.rating;
      album.external_rating_count = ext.count;
      album.external_rating_source = ext.source;
    }
    return album;
  }
  if (id.startsWith('deezer-')) {
    const album = await fetchDeezerAlbumDetails(id);
    const ext = await fetchMusicBrainzRating(album.artist, album.title);
    if (ext) {
      album.external_rating = ext.rating;
      album.external_rating_count = ext.count;
      album.external_rating_source = ext.source;
    }
    return album;
  }
  return fetchMusicBrainzAlbumDetails(id);
}
