import { supabase, isSupabaseConfigured } from '../supabase';
import { cachedFetch } from '../../utils/cache';
import {
  http,
  UUID_RE,
  chunkArray,
  formatAlbum,
  formatLogEntry,
} from './core';
import { emitSocialNotification } from './push';
import type {
  Album,
  AlbumFriendActivity,
  AlbumMe,
  ArtistSearchResult,
  LogEntry,
  SearchResult,
  WatchlistPriority,
} from '../../types';

// =====================================================================
// Fallback directo a APIs públicas si se ejecuta en local sin /api
// =====================================================================
async function directItunesSearch(q: string): Promise<SearchResult[]> {
  const term = q.trim() || 'top albums';
  const res = await fetch(
    `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&limit=25`
  );
  if (!res.ok) throw new Error('No se pudo conectar con la API pública de música');
  const data = await res.json();
  return (data.results || []).map((item: any) => ({
    mbid: `itunes-${item.collectionId}`,
    title: item.collectionName,
    artist: item.artistName,
    releaseDate: item.releaseDate ? String(item.releaseDate).slice(0, 10) : undefined,
    primaryType: item.collectionType === 'Album' ? 'Album' : 'EP',
    coverImage: item.artworkUrl100 ? String(item.artworkUrl100).replace(/\d+x\d+bb/i, '600x600bb') : '',
  }));
}

async function directItunesLookup(mbid: string): Promise<Album> {
  const id = mbid.replace(/^itunes-/, '');
  let res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song`);
  let data = res.ok ? await res.json() : { results: [] };
  if (!data.results?.length) {
    res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song&country=es`);
    data = res.ok ? await res.json() : { results: [] };
  }
  const results = data.results || [];
  const coll = results.find((r: any) => r.wrapperType === 'collection') || results[0];
  if (!coll) throw new Error('Álbum no encontrado');
  const tracks = results
    .filter((r: any) => r.wrapperType === 'track')
    .map((s: any, idx: number) => ({
      position: s.trackNumber || idx + 1,
      title: s.trackName,
      length: s.trackTimeMillis,
    }));
  return {
    _id: mbid,
    mbid: `itunes-${id}`,
    title: coll.collectionName,
    artist: coll.artistName,
    releaseDate: coll.releaseDate ? String(coll.releaseDate).slice(0, 10) : undefined,
    primaryType: coll.collectionType === 'Album' ? 'Album' : 'EP',
    coverImage: coll.artworkUrl100 ? String(coll.artworkUrl100).replace(/\d+x\d+bb/i, '600x600bb') : '',
    genres: coll.primaryGenreName ? [coll.primaryGenreName] : [],
    tracks,
    averageRating: 0,
    ratingCount: 0,
  };
}

// =====================================================================
// Búsqueda y Álbumes (100% APIs públicas en vivo: Apple/iTunes, Deezer, MusicBrainz)
// =====================================================================
export async function searchCatalog(
  q: string,
  page = 1,
  forceGenre = false
): Promise<{ artists: ArtistSearchResult[]; results: SearchResult[]; genre?: { label: string } | null }> {
  try {
    const res = await http.get<{
      artists?: ArtistSearchResult[];
      results: SearchResult[];
      genre?: { label: string } | null;
    }>('/search', {
      params: forceGenre ? { genre: q, page } : { q, page },
    });
    if (Array.isArray(res.data?.results)) {
      return {
        artists: Array.isArray(res.data.artists) ? res.data.artists : [],
        results: res.data.results,
        genre: res.data.genre || null,
      };
    }
  } catch {
    // Fallback a iTunes directo si no hay proxy /api en desarrollo local
  }
  return { artists: [], results: await directItunesSearch(q), genre: null };
}

function normAlbumKey(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function normExactTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export async function enrichDiscographyWithRatings(
  list: SearchResult[],
  artistName: string
): Promise<SearchResult[]> {
  if (!list.length || !isSupabaseConfigured()) return list;

  // Enriquecer con nota media comunitaria, nota general cacheada, géneros y escuchas/nota personal
  try {
    const resolvedArtist = artistName || list[0]?.artist || '';
    const uniqueMbids = Array.from(new Set(list.map((a) => a.mbid).filter(Boolean)));
    const mbidChunks = chunkArray(uniqueMbids, 40);

    const [mbidChunkResults, byArtistRes, authRes] = await Promise.all([
      Promise.all(
        mbidChunks.map((chunk) =>
          supabase
            .from('albums')
            .select('id, mbid, title, artist, genres, average_rating, rating_count, external_rating, external_rating_count, external_rating_source')
            .in('mbid', chunk)
            .then((r) => r.data || [], () => [] as any[])
        )
      ),
      resolvedArtist
        ? supabase
            .from('albums')
            .select('id, mbid, title, artist, genres, average_rating, rating_count, external_rating, external_rating_count, external_rating_source')
            .ilike('artist', `%${resolvedArtist}%`)
            .limit(300)
            .then((r) => r.data || [], () => [] as any[])
        : Promise.resolve([] as any[]),
      supabase.auth.getUser(),
    ]);

    const albumRows = [...mbidChunkResults.flat(), ...byArtistRes];
    type StatEntry = {
      id: string;
      avg: number;
      count: number;
      extAvg?: number;
      extCount?: number;
      extSource?: string;
      genres?: string[];
    };
    const statsByMbid = new Map<string, StatEntry>();
    const statsByExactTitle = new Map<string, StatEntry>();
    const statsByBaseTitle = new Map<string, StatEntry>();
    const rowById = new Map<string, any>();
    const albumIds: string[] = [];

    for (const row of albumRows) {
      if (!row?.id) continue;
      rowById.set(row.id, row);
      const avg = Number(row.average_rating) || 0;
      const count = Number(row.rating_count) || 0;
      const extAvg = row.external_rating != null ? Number(row.external_rating) : undefined;
      const extCount = Number(row.external_rating_count) || 0;
      const extSource = row.external_rating_source || undefined;
      const genres: string[] = Array.isArray(row.genres) ? row.genres.filter(Boolean) : [];
      const entry: StatEntry = { id: row.id, avg, count, extAvg, extCount, extSource, genres };
      albumIds.push(row.id);
      if (row.mbid) statsByMbid.set(row.mbid, entry);
      const exactKey = normExactTitle(String(row.title || ''));
      if (exactKey) {
        const prev = statsByExactTitle.get(exactKey);
        if (!prev || count > prev.count || (!prev.extAvg && extAvg)) statsByExactTitle.set(exactKey, entry);
      }
      const baseKey = normAlbumKey(String(row.title || ''));
      if (baseKey) {
        const prev = statsByBaseTitle.get(baseKey);
        if (!prev || count > prev.count || (!prev.extAvg && extAvg)) statsByBaseTitle.set(baseKey, entry);
      }
    }

    const myByAlbumId = new Map<string, { rating: number | null; liked: boolean }>();
    const myByMbid = new Map<string, { rating: number | null; liked: boolean }>();
    const myByExactTitle = new Map<string, { rating: number | null; liked: boolean }>();
    const myByBaseTitle = new Map<string, { rating: number | null; liked: boolean }>();

    const userId = authRes?.data?.user?.id;
    if (userId && albumIds.length > 0) {
      const uniqueIds = Array.from(new Set(albumIds));
      const idChunks = chunkArray(uniqueIds, 50);
      const logChunks = await Promise.all(
        idChunks.map((chunk) =>
          supabase
            .from('log_entries')
            .select('album_id, rating, liked')
            .eq('user_id', userId)
            .in('album_id', chunk)
            .order('listened_at', { ascending: false })
            .then((r) => r.data || [], () => [] as any[])
        )
      );
      const myLogs = logChunks.flat();

      const mergeMy = (
        map: Map<string, { rating: number | null; liked: boolean }>,
        key: string,
        rating: number | null,
        liked: boolean
      ) => {
        if (!key) return;
        const prev = map.get(key);
        if (!prev) {
          map.set(key, { rating, liked });
        } else {
          map.set(key, {
            rating: prev.rating ?? rating,
            liked: prev.liked || liked,
          });
        }
      };

      for (const l of myLogs) {
        const rating = l.rating != null ? Number(l.rating) : null;
        const liked = Boolean(l.liked);
        mergeMy(myByAlbumId, l.album_id, rating, liked);
        const row = rowById.get(l.album_id);
        if (row) {
          if (row.mbid) mergeMy(myByMbid, row.mbid, rating, liked);
          mergeMy(myByExactTitle, normExactTitle(String(row.title || '')), rating, liked);
          mergeMy(myByBaseTitle, normAlbumKey(String(row.title || '')), rating, liked);
        }
      }
    }

    return list.map((item) => {
      const isStandard = !item.editionType || item.editionType === 'standard';
      const exactKey = normExactTitle(item.title);
      const baseKey = normAlbumKey(item.title);
      const stat =
        statsByMbid.get(item.mbid) ||
        statsByExactTitle.get(exactKey) ||
        (isStandard ? statsByBaseTitle.get(baseKey) : undefined);

      const mine =
        myByMbid.get(item.mbid) ||
        myByExactTitle.get(exactKey) ||
        (isStandard ? myByBaseTitle.get(baseKey) : undefined) ||
        (stat ? myByAlbumId.get(stat.id) : undefined);

      const listenedByMe = Boolean(mine);
      const myRating = mine?.rating ?? null;
      const likedByMe = Boolean(mine?.liked);

      if (!stat && !listenedByMe) return { ...item, myRating: null, listenedByMe: false, likedByMe: false };
      const mergedGenres =
        stat?.genres && stat.genres.length > (item.genres?.length || 0)
          ? stat.genres.slice(0, 3)
          : item.genres;
      return {
        ...item,
        averageRating: stat?.avg ?? item.averageRating,
        ratingCount: stat?.count ?? item.ratingCount,
        externalRating: stat?.extAvg ?? item.externalRating,
        externalRatingCount: stat?.extCount || item.externalRatingCount,
        externalRatingSource: stat?.extSource || item.externalRatingSource,
        genres: mergedGenres,
        myRating,
        listenedByMe,
        likedByMe,
      };
    });
  } catch {
    return list;
  }
}

export async function getArtistProfile(params: {
  artistId?: string;
  artistName?: string;
}): Promise<{ artist: ArtistSearchResult | null; results: SearchResult[] }> {
  const res = await http.get<{ artist?: ArtistSearchResult | null; results: SearchResult[] }>('/search', {
    params,
  });
  const artist = res.data?.artist || null;
  const rawList: SearchResult[] = Array.isArray(res.data?.results) ? res.data.results : [];
  const results = await enrichDiscographyWithRatings(rawList, artist?.name || params.artistName || '');
  return { artist, results };
}

export async function getArtistDiscography(artistId: string, artistName = ''): Promise<SearchResult[]> {
  const { results } = await getArtistProfile({ artistId, artistName });
  return results;
}

export async function searchAlbums(q: string, page = 1): Promise<SearchResult[]> {
  const { results } = await searchCatalog(q, page);
  return results;
}

export async function getFeaturedAlbums(): Promise<{
  trending: SearchResult[];
  classics: SearchResult[];
  all: SearchResult[];
}> {
  return cachedFetch(
    'featured:albums',
    async () => {
      try {
        const res = await http.get<{
          trending: SearchResult[];
          classics: SearchResult[];
          all: SearchResult[];
        }>('/albums', { params: { featured: 'true' } });
        if (Array.isArray(res.data?.trending) && res.data.trending.length > 0) {
          return res.data;
        }
      } catch {
        // Fallback en vivo a iTunes si se corre en local sin funciones serverless
      }

      const [pop, indie] = await Promise.all([
        directItunesSearch('2026').catch(() => []),
        directItunesSearch('alternative rock').catch(() => []),
      ]);
      return {
        trending: pop.slice(0, 15),
        classics: indie.slice(0, 15),
        all: [...pop, ...indie],
      };
    },
    { ttlMs: 10 * 60 * 1000, persist: true }
  );
}

export async function ensureAlbumInDb(mbid: string): Promise<Album> {
  let cachedRow: any = null;
  if (isSupabaseConfigured()) {
    const { data: existing } = await supabase.from('albums').select('*').eq('mbid', mbid).maybeSingle();
    cachedRow = existing;
    if (
      existing &&
      Array.isArray(existing.tracks) &&
      existing.tracks.length > 0 &&
      existing.external_rating != null &&
      Array.isArray(existing.genres) &&
      existing.genres.length >= 2
    ) {
      return formatAlbum(existing);
    }
  }

  let album: Album | null = null;
  try {
    const res = await http.get<Album>('/albums', { params: { mbid } });
    if (res.data?.mbid) album = res.data;
  } catch {
    if (cachedRow) return formatAlbum(cachedRow);
    if (mbid.startsWith('itunes-')) {
      album = await directItunesLookup(mbid);
    }
  }

  if (!album) {
    if (cachedRow) return formatAlbum(cachedRow);
    throw new Error('No se pudo cargar la información del álbum');
  }

  // Asegurar que exista en la tabla `albums` de Supabase con su UUID real para poder valorar/guardar en listas
  if (isSupabaseConfigured() && (!UUID_RE.test(album._id) || album._id === album.mbid)) {
    const { data: upserted } = await supabase
      .from('albums')
      .upsert(
        {
          mbid: album.mbid,
          title: album.title,
          artist: album.artist,
          artist_mbid: album.artistMbid || null,
          release_date: album.releaseDate || null,
          primary_type: album.primaryType || 'Album',
          secondary_types: album.secondaryTypes || [],
          cover_image: album.coverImage || '',
          genres: album.genres || [],
          tracks: album.tracks || [],
          details_fetched_at: new Date().toISOString(),
        },
        { onConflict: 'mbid' }
      )
      .select('*')
      .maybeSingle();

    if (upserted) {
      const formatted = formatAlbum(upserted);
      return {
        ...formatted,
        externalRating: formatted.externalRating ?? album.externalRating,
        externalRatingCount: formatted.externalRatingCount || album.externalRatingCount || 0,
        externalRatingSource: formatted.externalRatingSource || album.externalRatingSource,
      };
    }
  }

  return album;
}

export interface AlbumFallbackMeta {
  title: string;
  artist: string;
  coverImage?: string;
  releaseDate?: string;
}

/**
 * Resuelve el registro de un álbum en Supabase en ~50-80ms sin esperar a MusicBrainz/iTunes
 * cuando ya tenemos los metadatos básicos de la tarjeta (ideal para acciones rápidas).
 */
export async function ensureAlbumFastInDb(mbid: string, fallbackMeta?: AlbumFallbackMeta): Promise<Album> {
  if (isSupabaseConfigured()) {
    const { data: existing } = await supabase.from('albums').select('*').eq('mbid', mbid).maybeSingle();
    if (existing) return formatAlbum(existing);

    if (fallbackMeta?.title && fallbackMeta?.artist) {
      const { data: upserted } = await supabase
        .from('albums')
        .upsert(
          {
            mbid,
            title: fallbackMeta.title,
            artist: fallbackMeta.artist,
            cover_image: fallbackMeta.coverImage || '',
            release_date: fallbackMeta.releaseDate || null,
            primary_type: 'Album',
          },
          { onConflict: 'mbid' }
        )
        .select('*')
        .maybeSingle();
      if (upserted) return formatAlbum(upserted);
    }
  }
  return ensureAlbumInDb(mbid);
}

export async function getAlbum(mbid: string): Promise<Album> {
  return cachedFetch(`album:${mbid}`, () => ensureAlbumInDb(mbid), { ttlMs: 5 * 60 * 1000 });
}

export async function findEquivalentAlbumIds(
  mbid: string,
  artist?: string,
  title?: string
): Promise<string[]> {
  const [{ data: exactAlbum }, { data: artistAlbums }] = await Promise.all([
    supabase.from('albums').select('id, title, artist').eq('mbid', mbid).maybeSingle(),
    artist && title
      ? supabase.from('albums').select('id, title, artist').ilike('artist', `%${artist}%`).limit(150)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const idSet = new Set<string>();
  if (exactAlbum?.id) idSet.add(exactAlbum.id);

  const targetTitle = title || exactAlbum?.title || '';
  const targetExact = targetTitle ? normExactTitle(targetTitle) : '';
  const targetBase = targetTitle ? normAlbumKey(targetTitle) : '';

  if (targetBase && Array.isArray(artistAlbums)) {
    for (const row of artistAlbums) {
      if (!row?.id || !row?.title) continue;
      const rkExact = normExactTitle(String(row.title));
      const rkBase = normAlbumKey(String(row.title));
      if (rkExact === targetExact || (rkBase && rkBase === targetBase)) {
        idSet.add(row.id);
      }
    }
  }
  return Array.from(idSet);
}

export async function getAlbumMe(mbid: string, artist?: string, title?: string): Promise<AlbumMe> {
  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) return { rating: null, entries: [], wantToListen: false };

    const albumIds = await findEquivalentAlbumIds(mbid, artist, title);
    if (!albumIds.length) return { rating: null, entries: [], wantToListen: false };

    const [entriesRes, wlRes] = await Promise.all([
      supabase
        .from('log_entries')
        .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
        .eq('user_id', authData.user.id)
        .in('album_id', albumIds)
        .order('listened_at', { ascending: false }),
      supabase
        .from('watchlist')
        .select('album_id, priority')
        .eq('user_id', authData.user.id)
        .in('album_id', albumIds)
        .limit(1)
        .then(async (r) => {
          if (!r.error) return r;
          return supabase
            .from('watchlist')
            .select('album_id')
            .eq('user_id', authData.user.id)
            .in('album_id', albumIds)
            .limit(1);
        }),
    ]);

    const mappedEntries = (entriesRes.data || []).map(formatLogEntry);
    const rating = mappedEntries.find((e) => e.rating != null)?.rating ?? null;
    const wlRow = Array.isArray(wlRes.data) ? wlRes.data[0] : wlRes.data;

    return {
      rating,
      entries: mappedEntries,
      wantToListen: Boolean(wlRow),
      watchlistPriority: wlRow
        ? (Number((wlRow as any).priority || 2) as WatchlistPriority)
        : undefined,
    };
  }

  return http.get<AlbumMe>(`/albums/mb/${mbid}/me`).then((r) => r.data);
}

export async function attachReviewLikes(entries: LogEntry[]): Promise<LogEntry[]> {
  if (!isSupabaseConfigured() || entries.length === 0) return entries;
  try {
    const ids = entries.map((e) => e._id).filter((id) => UUID_RE.test(id));
    if (ids.length === 0) return entries;

    const [{ data: likes, error }, { data: authData }] = await Promise.all([
      supabase.from('review_likes').select('entry_id, user_id').in('entry_id', ids),
      supabase.auth.getUser(),
    ]);
    if (error || !likes) return entries;

    const myId = authData?.user?.id || '';
    const counts = new Map<string, number>();
    const mine = new Set<string>();
    for (const row of likes) {
      counts.set(row.entry_id, (counts.get(row.entry_id) || 0) + 1);
      if (myId && row.user_id === myId) mine.add(row.entry_id);
    }

    return entries.map((e) => ({
      ...e,
      likesCount: counts.get(e._id) || 0,
      likedByMe: mine.has(e._id),
    }));
  } catch {
    return entries;
  }
}

export async function toggleReviewLike(entryId: string): Promise<{ liked: boolean; count: number }> {
  if (!isSupabaseConfigured()) throw new Error('Inicia sesión para dar me gusta a una reseña');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para dar me gusta a una reseña');

  const userId = authData.user.id;
  const { data: existing, error: checkErr } = await supabase
    .from('review_likes')
    .select('entry_id')
    .eq('entry_id', entryId)
    .eq('user_id', userId)
    .maybeSingle();

  if (checkErr) {
    throw new Error('Ejecuta la migración 0002_review_likes.sql en Supabase para activar los likes en reseñas.');
  }

  let liked = false;
  if (existing) {
    await supabase.from('review_likes').delete().eq('entry_id', entryId).eq('user_id', userId);
    liked = false;
  } else {
    const { error: insErr } = await supabase.from('review_likes').insert({ entry_id: entryId, user_id: userId });
    if (insErr) throw new Error(insErr.message);
    liked = true;
  }

  const { count } = await supabase
    .from('review_likes')
    .select('entry_id', { count: 'exact', head: true })
    .eq('entry_id', entryId);

  if (liked) {
    // Notificar al autor de la reseña (en segundo plano)
    supabase
      .from('log_entries')
      .select('user_id, album:albums!log_entries_album_id_fkey(mbid, title, cover_image)')
      .eq('id', entryId)
      .maybeSingle()
      .then(
        ({ data: row }: any) => {
          if (!row?.user_id || row.user_id === userId) return;
          const alb = Array.isArray(row.album) ? row.album[0] : row.album;
          void emitSocialNotification({
            recipientId: String(row.user_id),
            actorId: userId,
            type: 'review_like',
            entryId,
            albumMbid: alb?.mbid || undefined,
            albumTitle: alb?.title || undefined,
            albumCover: alb?.cover_image || undefined,
          });
        },
        () => undefined
      );
  }

  return { liked, count: count || 0 };
}

export async function getAlbumFriendsActivity(
  mbid: string,
  artist?: string,
  title?: string
): Promise<AlbumFriendActivity> {
  if (!isSupabaseConfigured()) return { listened: [], wantToListen: [] };
  try {
    const { data: authData } = await supabase.auth.getUser();
    const myId = authData?.user?.id;
    if (!myId) return { listened: [], wantToListen: [] };

    const { data: followRows, error: fErr } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', myId);

    if (fErr || !followRows?.length) return { listened: [], wantToListen: [] };
    const followingIds = followRows.map((r: any) => r.following_id).filter(Boolean);
    if (!followingIds.length) return { listened: [], wantToListen: [] };

    // Buscar el álbum por mbid y también otras ediciones equivalentes (ej. iTunes vs Deezer del mismo disco)
    const [{ data: exactAlbum }, { data: artistAlbums }] = await Promise.all([
      supabase.from('albums').select('id, title, artist').eq('mbid', mbid).maybeSingle(),
      artist && title
        ? supabase.from('albums').select('id, title, artist').ilike('artist', `%${artist}%`).limit(150)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const albumIdSet = new Set<string>();
    if (exactAlbum?.id) albumIdSet.add(exactAlbum.id);

    const targetTitle = title || exactAlbum?.title || '';
    const targetExactKey = targetTitle ? normExactTitle(targetTitle) : '';
    const targetBaseKey = targetTitle ? normAlbumKey(targetTitle) : '';
    if (targetBaseKey && Array.isArray(artistAlbums)) {
      for (const row of artistAlbums) {
        if (!row?.id || !row?.title) continue;
        const rkExact = normExactTitle(String(row.title));
        const rkBase = normAlbumKey(String(row.title));
        if (rkExact === targetExactKey || (rkBase && rkBase === targetBaseKey)) {
          albumIdSet.add(row.id);
        }
      }
    }

    const albumIds = Array.from(albumIdSet);
    if (!albumIds.length) return { listened: [], wantToListen: [] };

    const [logsRes, wlRes] = await Promise.all([
      supabase
        .from('log_entries')
        .select('user_id, rating, liked, listened_at, user:profiles!log_entries_user_id_fkey(id, username, profile_picture)')
        .in('album_id', albumIds)
        .in('user_id', followingIds)
        .order('listened_at', { ascending: false })
        .limit(100),
      supabase
        .from('watchlist')
        .select('user_id, priority, user:profiles!watchlist_user_id_fkey(id, username, profile_picture)')
        .in('album_id', albumIds)
        .in('user_id', followingIds)
        .limit(100)
        .then(async (r) => {
          if (!r.error) return r;
          return supabase
            .from('watchlist')
            .select('user_id, user:profiles!watchlist_user_id_fkey(id, username, profile_picture)')
            .in('album_id', albumIds)
            .in('user_id', followingIds)
            .limit(100);
        }),
    ]);

    // Deduplicar por amigo: conservar la entrada más reciente (priorizando la que tiene nota)
    const listenedMap = new Map<
      string,
      { user: { _id: string; username: string; profilePicture?: string }; rating: number | null; liked: boolean; listenedAt: string }
    >();
    for (const row of (logsRes.data || []) as any[]) {
      const u = row.user;
      if (!u?.id) continue;
      const rating = row.rating != null ? Number(row.rating) : null;
      const prev = listenedMap.get(u.id);
      if (!prev || (prev.rating == null && rating != null)) {
        listenedMap.set(u.id, {
          user: { _id: u.id, username: u.username || 'usuario', profilePicture: u.profile_picture },
          rating,
          liked: Boolean(row.liked) || Boolean(prev?.liked),
          listenedAt: row.listened_at || new Date().toISOString(),
        });
      }
    }

    const wantMap = new Map<
      string,
      { user: { _id: string; username: string; profilePicture?: string }; priority?: WatchlistPriority }
    >();
    for (const row of (wlRes.data || []) as any[]) {
      const u = row.user;
      if (!u?.id || wantMap.has(u.id)) continue;
      wantMap.set(u.id, {
        user: { _id: u.id, username: u.username || 'usuario', profilePicture: u.profile_picture },
        priority: row.priority != null ? (Number(row.priority) as WatchlistPriority) : undefined,
      });
    }

    const listened = Array.from(listenedMap.values()).sort((a, b) => {
      if (a.rating != null && b.rating != null && b.rating !== a.rating) return b.rating - a.rating;
      if ((a.rating != null) !== (b.rating != null)) return a.rating != null ? -1 : 1;
      return b.listenedAt.localeCompare(a.listenedAt);
    });

    return {
      listened,
      wantToListen: Array.from(wantMap.values()),
    };
  } catch {
    return { listened: [], wantToListen: [] };
  }
}

export async function getAlbumReviews(mbid: string): Promise<LogEntry[]> {
  if (isSupabaseConfigured()) {
    const { data: album } = await supabase.from('albums').select('id').eq('mbid', mbid).maybeSingle();
    if (!album) return [];

    const { data: entries } = await supabase
      .from('log_entries')
      .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
      .eq('album_id', album.id)
      .not('review', 'is', null)
      .neq('review', '')
      .order('created_at', { ascending: false })
      .limit(100);

    return attachReviewLikes((entries || []).map(formatLogEntry));
  }

  return http.get<LogEntry[]>(`/albums/mb/${mbid}/reviews`).then((r) => r.data);
}
