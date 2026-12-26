import { supabase, isSupabaseConfigured } from '../supabase';
import { cachedFetch, getCached, setCached } from '../../utils/cache';
import { isValidGenreTag } from '../../utils/genres';
import { fetchAllRows } from './core';
import type {
  ArtistLeaderboardSummary,
  ArtistLeaderboardUserRow,
  CommunityArtistLeaderboard,
  CommunityLeaderboard,
  LeaderboardPeriod,
  LeaderboardUserRow,
  PublicUserRef,
} from '../../types';

// =====================================================================
// Top Global de la Comunidad (Álbumes totales y por Género)
// =====================================================================
export function normalizeLeaderboardGenre(raw: string): string {
  const s = String(raw || '').trim();
  if (!s || !isValidGenreTag(s)) return '';
  const low = s.toLowerCase();
  if (low === 'hip-hop' || low === 'hip hop' || low === 'hip-hop/rap' || low === 'rap') return 'Hip-Hop';
  if (low === 'r&b/soul' || low === 'r&b' || low === 'contemporary r&b') return 'R&B';
  if (low === 'alt-rock' || low === 'alternative' || low === 'alternativa') return 'Alternative Rock';
  if (low === 'electrónica' || low === 'electronic' || low === 'electronica') return 'Electronic';
  if (low === 'música latina' || low === 'urbano latino' || low === 'latin') return 'Latin';
  return s;
}

interface RawLeaderboardDataset {
  profilesMap: Map<string, { _id: string; username: string; profilePicture?: string }>;
  albumGenresMap: Map<string, string[]>;
  entries: {
    user_id: string;
    album_id: string;
    rating: number | null;
    listened_at: string | null;
    tags: string[] | null;
  }[];
  reviewedEntries: {
    user_id: string;
    album_id: string;
    listened_at: string | null;
    tags: string[] | null;
  }[];
}

async function fetchRawLeaderboardDataset(): Promise<RawLeaderboardDataset> {
  return cachedFetch(
    'leaderboard:raw',
    async () => {
      // 4 consultas ligeras en paralelo: sin joins repetidos ni descarga de textos de reseñas
      const [profilesRows, albumRows, entries, reviewedEntries] = await Promise.all([
        fetchAllRows<{ id: string; username: string | null; profile_picture: string | null }>((from, to) =>
          supabase
            .from('profiles')
            .select('id, username, profile_picture', { count: 'exact' })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows<{ id: string; genres: string[] | null }>((from, to) =>
          supabase
            .from('albums')
            .select('id, genres', { count: 'exact' })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows<{
          user_id: string;
          album_id: string;
          rating: number | null;
          listened_at: string | null;
          tags: string[] | null;
        }>((from, to) =>
          supabase
            .from('log_entries')
            .select('user_id, album_id, rating, listened_at, tags', { count: 'exact' })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows<{
          user_id: string;
          album_id: string;
          listened_at: string | null;
          tags: string[] | null;
        }>((from, to) =>
          supabase
            .from('log_entries')
            .select('user_id, album_id, listened_at, tags', { count: 'exact' })
            .not('review', 'is', null)
            .neq('review', '')
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ]);

      const profilesMap = new Map<string, { _id: string; username: string; profilePicture?: string }>();
      for (const p of profilesRows) {
        if (!p?.id) continue;
        profilesMap.set(p.id, {
          _id: p.id,
          username: p.username || 'usuario',
          profilePicture: p.profile_picture || undefined,
        });
      }

      const albumGenresMap = new Map<string, string[]>();
      for (const a of albumRows) {
        if (!a?.id || !Array.isArray(a.genres) || a.genres.length === 0) continue;
        const normalized: string[] = [];
        const seen = new Set<string>();
        for (const rg of a.genres) {
          const g = normalizeLeaderboardGenre(rg);
          if (g && !seen.has(g)) {
            seen.add(g);
            normalized.push(g);
          }
        }
        if (normalized.length > 0) albumGenresMap.set(a.id, normalized);
      }

      return { profilesMap, albumGenresMap, entries, reviewedEntries };
    },
    { ttlMs: 3 * 60 * 1000 }
  );
}

function computeLeaderboardForPeriod(
  dataset: RawLeaderboardDataset,
  period: LeaderboardPeriod
): CommunityLeaderboard {
  const periodDays: Record<Exclude<LeaderboardPeriod, 'all'>, number> = {
    '1m': 30,
    '3m': 90,
    '6m': 180,
    '1y': 365,
  };
  const cutoffMs =
    period !== 'all' ? Date.now() - periodDays[period] * 24 * 60 * 60 * 1000 : null;

  interface UserBucket {
    user: { _id: string; username: string; profilePicture?: string };
    albumRatings: Map<string, number | null>;
    reviewsAlbums: Set<string>;
    genreAlbums: Map<string, Map<string, number | null>>;
  }

  const users = new Map<string, UserBucket>();

  const isInPeriod = (listenedAt: string | null, tags: string[] | null): boolean => {
    if (period === 'all') return true;
    if (Array.isArray(tags) && tags.some((t) => String(t).trim().toLowerCase() === '__no_diary')) {
      return false;
    }
    if (!listenedAt || cutoffMs === null) return false;
    const ms = Date.parse(listenedAt);
    return Number.isFinite(ms) && ms >= cutoffMs;
  };

  for (const r of dataset.entries) {
    if (!isInPeriod(r.listened_at, r.tags)) continue;

    const u = dataset.profilesMap.get(r.user_id);
    const albumId = r.album_id;
    if (!u || !albumId) continue;

    let bucket = users.get(u._id);
    if (!bucket) {
      bucket = {
        user: u,
        albumRatings: new Map(),
        reviewsAlbums: new Set(),
        genreAlbums: new Map(),
      };
      users.set(u._id, bucket);
    }

    const rating = r.rating != null ? Number(r.rating) : null;
    const prevRating = bucket.albumRatings.get(albumId);
    if (prevRating === undefined || (prevRating === null && rating !== null)) {
      bucket.albumRatings.set(albumId, rating);
    }

    const genres = dataset.albumGenresMap.get(albumId);
    if (genres) {
      for (const g of genres) {
        let gMap = bucket.genreAlbums.get(g);
        if (!gMap) {
          gMap = new Map();
          bucket.genreAlbums.set(g, gMap);
        }
        const prevGR = gMap.get(albumId);
        if (prevGR === undefined || (prevGR === null && rating !== null)) {
          gMap.set(albumId, rating);
        }
      }
    }
  }

  for (const r of dataset.reviewedEntries) {
    if (!isInPeriod(r.listened_at, r.tags)) continue;
    const bucket = users.get(r.user_id);
    if (bucket && r.album_id) {
      bucket.reviewsAlbums.add(r.album_id);
    }
  }

  const overall: LeaderboardUserRow[] = [];
  const genreTotals = new Map<string, { totalAlbums: number; users: LeaderboardUserRow[] }>();

  for (const b of users.values()) {
    const albumsCount = b.albumRatings.size;
    if (albumsCount === 0) continue;

    let sum = 0;
    let ratedCount = 0;
    for (const v of b.albumRatings.values()) {
      if (v != null) {
        sum += v;
        ratedCount += 1;
      }
    }

    let topGenre: string | undefined;
    let topGenreCount = 0;
    for (const [g, gMap] of b.genreAlbums.entries()) {
      const gCount = gMap.size;
      if (gCount > topGenreCount) {
        topGenreCount = gCount;
        topGenre = g;
      }

      let gSum = 0;
      let gRated = 0;
      for (const v of gMap.values()) {
        if (v != null) {
          gSum += v;
          gRated += 1;
        }
      }
      const entry = genreTotals.get(g) || { totalAlbums: 0, users: [] };
      entry.totalAlbums += gCount;
      entry.users.push({
        user: b.user,
        albumsCount: gCount,
        ratedCount: gRated,
        reviewsCount: 0,
        avgRating: gRated > 0 ? gSum / gRated : null,
      });
      genreTotals.set(g, entry);
    }

    overall.push({
      user: b.user,
      albumsCount,
      ratedCount,
      reviewsCount: b.reviewsAlbums.size,
      avgRating: ratedCount > 0 ? sum / ratedCount : null,
      topGenre,
    });
  }

  overall.sort(
    (a, b) =>
      b.albumsCount - a.albumsCount ||
      b.ratedCount - a.ratedCount ||
      (b.avgRating ?? 0) - (a.avgRating ?? 0)
  );

  const byGenre: Record<string, LeaderboardUserRow[]> = {};
  const genres: { genre: string; totalAlbums: number; usersCount: number }[] = [];

  for (const [g, info] of genreTotals.entries()) {
    info.users.sort(
      (a, b) =>
        b.albumsCount - a.albumsCount ||
        b.ratedCount - a.ratedCount ||
        (b.avgRating ?? 0) - (a.avgRating ?? 0)
    );
    byGenre[g] = info.users.slice(0, 50);
    genres.push({ genre: g, totalAlbums: info.totalAlbums, usersCount: info.users.length });
  }

  genres.sort((a, b) => b.totalAlbums - a.totalAlbums || b.usersCount - a.usersCount);

  return {
    overall: overall.slice(0, 100),
    genres: genres.slice(0, 40),
    byGenre,
    totals: {
      usersCount: overall.length,
      totalAlbumLogs: overall.reduce((acc, u) => acc + u.albumsCount, 0),
    },
  };
}

export function getCachedLeaderboard(period: LeaderboardPeriod = 'all'): CommunityLeaderboard | null {
  return getCached<CommunityLeaderboard>(`leaderboard:period:${period}`);
}

export async function getCommunityLeaderboard(
  period: LeaderboardPeriod = 'all'
): Promise<CommunityLeaderboard> {
  if (!isSupabaseConfigured()) {
    return { overall: [], genres: [], byGenre: {}, totals: { usersCount: 0, totalAlbumLogs: 0 } };
  }

  const periodKey = `leaderboard:period:${period}`;
  const cached = getCached<CommunityLeaderboard>(periodKey, false);
  if (cached) return cached;

  const dataset = await fetchRawLeaderboardDataset();
  const result = computeLeaderboardForPeriod(dataset, period);
  setCached(periodKey, result, 3 * 60 * 1000, false);
  return result;
}

export function getCachedArtistLeaderboard(
  period: LeaderboardPeriod = 'all'
): CommunityArtistLeaderboard | null {
  return getCached<CommunityArtistLeaderboard>(`leaderboard:artists:period:${period}`);
}

export async function getCommunityArtistLeaderboard(
  period: LeaderboardPeriod = 'all'
): Promise<CommunityArtistLeaderboard> {
  const empty: CommunityArtistLeaderboard = {
    artists: [],
    byArtist: {},
    totals: { usersCount: 0, totalPlays: 0, artistsCount: 0 },
  };
  if (!isSupabaseConfigured()) return empty;

  const periodKey = `leaderboard:artists:period:${period}`;
  const cached = getCached<CommunityArtistLeaderboard>(periodKey, false);
  if (cached) return cached;

  const periodDays: Record<Exclude<LeaderboardPeriod, 'all'>, number> = {
    '1m': 30,
    '3m': 90,
    '6m': 180,
    '1y': 365,
  };
  const sinceIso =
    period === 'all'
      ? null
      : new Date(Date.now() - periodDays[period] * 24 * 60 * 60 * 1000).toISOString();

  const { data: rows, error } = await supabase.rpc('get_artist_leaderboard', {
    p_since: sinceIso,
  });

  if (error) {
    const msg = String(error.message || '').toLowerCase();
    if (
      error.code === '42883' ||
      error.code === '42P01' ||
      error.code === 'PGRST202' ||
      msg.includes('get_artist_leaderboard') ||
      msg.includes('spotify_track_plays')
    ) {
      return { ...empty, missingTable: true };
    }
    throw new Error(error.message || 'No se pudo cargar el ranking por artista');
  }

  const list = (rows || []) as {
    artist_key: string;
    artist_name: string;
    user_id: string;
    plays_count: number | string;
    unique_tracks: number | string;
    unique_albums: number | string;
    total_ms: number | string;
  }[];

  if (list.length === 0) {
    setCached(periodKey, empty, 2 * 60 * 1000, false);
    return empty;
  }

  const userIds = Array.from(new Set(list.map((r) => r.user_id).filter(Boolean)));
  const profilesMap = new Map<string, PublicUserRef>();

  for (let i = 0; i < userIds.length; i += 200) {
    const chunk = userIds.slice(i, i + 200);
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, username, profile_picture')
      .in('id', chunk);
    for (const p of profs || []) {
      profilesMap.set(p.id, {
        _id: p.id,
        username: p.username,
        profilePicture: p.profile_picture || undefined,
      });
    }
  }

  const byArtistMap = new Map<
    string,
    { artistName: string; totalPlays: number; rows: ArtistLeaderboardUserRow[] }
  >();
  const globalUsers = new Set<string>();
  let totalPlays = 0;

  for (const r of list) {
    const user = profilesMap.get(r.user_id);
    if (!user || !r.artist_key) continue;

    const playsCount = Number(r.plays_count || 0);
    const uniqueTracks = Number(r.unique_tracks || 0);
    const uniqueAlbums = Number(r.unique_albums || 0);
    const totalMinutes = Math.round(Number(r.total_ms || 0) / 60_000);
    if (playsCount <= 0) continue;

    globalUsers.add(user._id);
    totalPlays += playsCount;

    let bucket = byArtistMap.get(r.artist_key);
    if (!bucket) {
      bucket = {
        artistName: r.artist_name || r.artist_key,
        totalPlays: 0,
        rows: [],
      };
      byArtistMap.set(r.artist_key, bucket);
    }
    bucket.totalPlays += playsCount;
    bucket.rows.push({
      user,
      playsCount,
      uniqueTracks,
      uniqueAlbums,
      totalMinutes,
    });
  }

  const artists: ArtistLeaderboardSummary[] = [];
  const byArtist: Record<string, ArtistLeaderboardUserRow[]> = {};

  for (const [artistKey, info] of byArtistMap.entries()) {
    info.rows.sort(
      (a, b) =>
        b.playsCount - a.playsCount ||
        b.uniqueTracks - a.uniqueTracks ||
        b.totalMinutes - a.totalMinutes
    );
    byArtist[artistKey] = info.rows.slice(0, 50);
    artists.push({
      artistKey,
      artistName: info.artistName,
      totalPlays: info.totalPlays,
      usersCount: info.rows.length,
    });
  }

  artists.sort((a, b) => b.totalPlays - a.totalPlays || b.usersCount - a.usersCount);

  const result: CommunityArtistLeaderboard = {
    artists: artists.slice(0, 120),
    byArtist,
    totals: {
      usersCount: globalUsers.size,
      totalPlays,
      artistsCount: artists.length,
    },
  };

  setCached(periodKey, result, 3 * 60 * 1000, false);
  return result;
}
