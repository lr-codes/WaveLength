import { cachedFetch, getCached } from '../../utils/cache';
import { http, withTimeout } from './core';
import { getMe } from './auth';
import { getAllUserDiary } from './diary';
import { getFollowedArtists } from './social';
import { normalizeLeaderboardGenre } from './leaderboard';
import { getSpotifyRecent, getSpotifyTopAlbums } from './spotify';
import type {
  Album,
  FollowedArtist,
  LogEntry,
  RecommendationsPayload,
  SpotifyAlbum,
  TasteProfileSummary,
  WatchlistAlbum,
} from '../../types';

// =====================================================================
// Recomendaciones personalizadas (Diario + Hábitos recientes + Spotify)
// =====================================================================
export function getCachedRecommendations(
  username: string,
  seedOffset = 0
): RecommendationsPayload | null {
  return getCached<RecommendationsPayload>(`recs:v2:${username.trim().toLowerCase()}:${seedOffset}`);
}

export async function getPersonalizedRecommendations(
  username: string,
  options: {
    spotifyConnected?: boolean;
    dismissedMbids?: string[];
    dismissedKeys?: string[];
    seedOffset?: number;
    watchlist?: WatchlistAlbum[];
    force?: boolean;
  } = {}
): Promise<RecommendationsPayload> {
  const offset = options.seedOffset || 0;
  const cacheKey = `recs:v2:${username.trim().toLowerCase()}:${offset}`;

  return cachedFetch(
    cacheKey,
    async () => {
      const [diaryRes, meUser, followedArtists, spRecent, spTop] = await Promise.all([
        getAllUserDiary(username).catch(() => ({ entries: [] as LogEntry[], total: 0 })),
        getMe().catch(() => null),
        getFollowedArtists().catch(() => [] as FollowedArtist[]),
        options.spotifyConnected
          ? withTimeout(getSpotifyRecent().catch(() => [] as SpotifyAlbum[]), 3500, [] as SpotifyAlbum[])
          : Promise.resolve([] as SpotifyAlbum[]),
        options.spotifyConnected
          ? withTimeout(
              getSpotifyTopAlbums('short_term').catch(() => [] as SpotifyAlbum[]),
              3500,
              [] as SpotifyAlbum[]
            )
          : Promise.resolve([] as SpotifyAlbum[]),
      ]);

      const entries = diaryRes.entries || [];
      const watchlist = options.watchlist ?? meUser?.wantToListen ?? [];
      const favoriteAlbums = meUser?.favoriteAlbums ?? [];
      const spotifyRecentAlbums = Array.isArray(spRecent) ? spRecent : [];
      const spotifyTopAlbums = Array.isArray(spTop) ? spTop : [];
      const usedSpotify = spotifyRecentAlbums.length > 0 || spotifyTopAlbums.length > 0;

      const normText = (s: string) =>
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/\(.*?\)|\[.*?\]/g, '')
          .replace(/[^a-z0-9]/g, '');

      const excludeMbids = new Set<string>(options.dismissedMbids || []);
      const excludeKeys = new Set<string>(options.dismissedKeys || []);

      const now = Date.now();
      const RECENT_WINDOW_MS = 45 * 24 * 60 * 60 * 1000;

      const recentArtistScore = new Map<string, { name: string; score: number }>();
      const recentGenreScore = new Map<string, { name: string; score: number }>();
      const collectionArtistScore = new Map<string, { name: string; score: number }>();
      const collectionArtistPositiveCount = new Map<string, number>();
      const topGenreScore = new Map<string, { name: string; score: number }>();

      const bump = (map: Map<string, { name: string; score: number }>, rawName: string, weight: number) => {
        const clean = String(rawName || '').trim();
        if (!clean) return;
        const k = clean.toLowerCase();
        const prev = map.get(k);
        map.set(k, { name: prev?.name || clean, score: (prev?.score || 0) + weight });
      };

      const isCollectionOnly = (tags?: string[]) =>
        Array.isArray(tags) && tags.some((t) => String(t).trim().toLowerCase() === '__no_diary');

      // 1. Construir la colección deduplicada completa de álbumes escuchados
      interface CollectionAlbumAgg {
        album: Album;
        bestRating: number | null;
        liked: boolean;
        playCount: number;
        latestDiaryMs: number;
        latestDiaryRating: number | null;
      }

      const collectionMap = new Map<string, CollectionAlbumAgg>();

      for (const e of entries) {
        const alb = e.album;
        if (!alb) continue;
        const bk = `${normText(alb.artist)}|${normText(alb.title)}`;
        if (alb.mbid) excludeMbids.add(alb.mbid);
        if (bk.length > 1) excludeKeys.add(bk);

        const aggKey = alb.mbid || bk;
        if (!aggKey) continue;

        const r = e.rating != null ? Number(e.rating) : null;
        const listenedMs = !isCollectionOnly(e.tags) && e.listenedAt ? new Date(e.listenedAt).getTime() : 0;
        const validDiaryMs = Number.isFinite(listenedMs) ? listenedMs : 0;

        const existing = collectionMap.get(aggKey);
        if (!existing) {
          collectionMap.set(aggKey, {
            album: alb,
            bestRating: r,
            liked: Boolean(e.liked),
            playCount: 1,
            latestDiaryMs: validDiaryMs,
            latestDiaryRating: validDiaryMs > 0 ? r : null,
          });
        } else {
          existing.playCount += 1;
          existing.liked = existing.liked || Boolean(e.liked);
          if (r !== null && (existing.bestRating === null || r > existing.bestRating)) {
            existing.bestRating = r;
          }
          if (validDiaryMs > existing.latestDiaryMs) {
            existing.latestDiaryMs = validDiaryMs;
            existing.latestDiaryRating = r;
          }
          if ((!existing.album.genres || existing.album.genres.length === 0) && alb.genres?.length) {
            existing.album = alb;
          }
        }
      }

      // 2. Calcular afinidad detallada sobre la colección entera de álbumes escuchados
      let totalRatedAlbums = 0;

      for (const item of collectionMap.values()) {
        const { album: alb, bestRating, liked, playCount, latestDiaryMs, latestDiaryRating } = item;
        if (bestRating !== null) totalRatedAlbums += 1;

        // Peso del álbum según valoración, favorito y reescuchas dentro de toda la colección
        let artistWeight = 0;
        if (bestRating === null) {
          artistWeight = 0.9;
        } else if (bestRating >= 4.5) {
          artistWeight = 4.5;
        } else if (bestRating >= 4) {
          artistWeight = 3.0;
        } else if (bestRating >= 3.5) {
          artistWeight = 1.6;
        } else if (bestRating >= 3) {
          artistWeight = 0.7;
        } else if (bestRating >= 2.5) {
          artistWeight = 0.1;
        } else {
          artistWeight = -1.5;
        }

        if (liked) artistWeight += 1.8;
        if (playCount > 1 && (bestRating === null || bestRating >= 3)) {
          artistWeight += 0.6 * Math.min(playCount - 1, 3);
        }

        bump(collectionArtistScore, alb.artist, artistWeight);
        if (artistWeight >= 0.9) {
          const ak = alb.artist.trim().toLowerCase();
          collectionArtistPositiveCount.set(ak, (collectionArtistPositiveCount.get(ak) || 0) + 1);
        }

        // Géneros de toda la colección (ponderados por afinidad real, evitando géneros mal valorados)
        let genreWeight = 0;
        if (bestRating === null) {
          genreWeight = 1.0;
        } else if (bestRating >= 4.5) {
          genreWeight = 3.5;
        } else if (bestRating >= 4) {
          genreWeight = 2.4;
        } else if (bestRating >= 3.5) {
          genreWeight = 1.4;
        } else if (bestRating >= 3) {
          genreWeight = 0.7;
        } else {
          genreWeight = -0.5;
        }
        if (liked) genreWeight += 1.0;

        for (const rawG of alb.genres || []) {
          const g = normalizeLeaderboardGenre(rawG);
          if (g) bump(topGenreScore, g, genreWeight);
        }

        // Hábitos recientes (solo escuchas recientes reales, sin contaminar por importaciones masivas)
        const isRecent = latestDiaryMs > 0 && now - latestDiaryMs <= RECENT_WINDOW_MS;
        const rr = latestDiaryRating ?? bestRating;
        if (isRecent && (rr === null || rr >= 3)) {
          bump(recentArtistScore, alb.artist, rr !== null && rr >= 4 ? 3 : 1.5);
          for (const rawG of alb.genres || []) {
            const g = normalizeLeaderboardGenre(rawG);
            if (g) bump(recentGenreScore, g, rr !== null && rr >= 4 ? 2.5 : 1.2);
          }
        }
      }

      // Bonus de profundidad de colección: artistas con múltiples álbumes escuchados bien recibidos
      for (const [ak, count] of collectionArtistPositiveCount.entries()) {
        if (count >= 2) {
          const existing = collectionArtistScore.get(ak);
          if (existing) {
            existing.score += Math.min((count - 1) * 1.1, 5.5);
          }
        }
      }

      // Incorporar álbumes favoritos fijados en el perfil
      for (const fav of favoriteAlbums) {
        const alb = fav?.album;
        if (!alb) continue;
        if (alb.mbid) excludeMbids.add(alb.mbid);
        const bk = `${normText(alb.artist)}|${normText(alb.title)}`;
        if (bk.length > 1) excludeKeys.add(bk);
        bump(collectionArtistScore, alb.artist, 5.0);
        for (const rawG of alb.genres || []) {
          const g = normalizeLeaderboardGenre(rawG);
          if (g) bump(topGenreScore, g, 3.0);
        }
      }

      // Incorporar artistas seguidos como señal adicional de afinidad
      for (const fa of followedArtists) {
        if (fa?.artistName) bump(collectionArtistScore, fa.artistName, 2.0);
      }

      for (const w of watchlist) {
        if (w.mbid) excludeMbids.add(w.mbid);
        const bk = `${normText(w.artist)}|${normText(w.title)}`;
        if (bk.length > 1) excludeKeys.add(bk);
      }

      for (const sa of [...spotifyRecentAlbums, ...spotifyTopAlbums]) {
        if (sa.artist) bump(recentArtistScore, sa.artist, 2.5);
        if (sa.mbid) excludeMbids.add(sa.mbid);
        if (sa.artist && sa.title) {
          excludeKeys.add(`${normText(sa.artist)}|${normText(sa.title)}`);
        }
      }

      const pickTop = (map: Map<string, { name: string; score: number }>, limit: number) =>
        [...map.values()]
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, limit)
          .map((x) => x.name);

      let recentArtists = pickTop(recentArtistScore, 12);
      const recentGenres = pickTop(recentGenreScore, 10);
      let topRatedArtists = pickTop(collectionArtistScore, 24);
      const topGenres = pickTop(topGenreScore, 18);

      if (topRatedArtists.length === 0 && collectionMap.size > 0) {
        const anyArtistMap = new Map<string, { name: string; score: number }>();
        for (const item of collectionMap.values()) bump(anyArtistMap, item.album.artist || '', 1);
        topRatedArtists = pickTop(anyArtistMap, 12);
      }
      if (recentArtists.length === 0 && topRatedArtists.length > 0) {
        recentArtists = topRatedArtists.slice(0, 6);
      }

      const taste: TasteProfileSummary = {
        recentArtists: recentArtists.slice(0, 6),
        recentGenres: recentGenres.slice(0, 5),
        topRatedArtists: topRatedArtists.slice(0, 8),
        topCollectionArtists: topRatedArtists.slice(0, 6),
        topGenres: topGenres.slice(0, 8),
        totalDiaryAlbums: collectionMap.size,
        totalCollectionAlbums: collectionMap.size,
        totalRatedAlbums,
        usedSpotify,
      };

      if (recentArtists.length === 0 && topRatedArtists.length === 0 && topGenres.length === 0) {
        return { taste, habits: [], favorites: [], genres: [], similarArtists: [] };
      }

      const { data } = await http.post<{
        habits: RecommendationsPayload['habits'];
        favorites: RecommendationsPayload['favorites'];
        genres: RecommendationsPayload['genres'];
        similarArtists: RecommendationsPayload['similarArtists'];
      }>('/search', {
        action: 'recommendations',
        recentArtists,
        recentGenres,
        topRatedArtists,
        topGenres,
        excludeKeys: Array.from(excludeKeys).slice(0, 6000),
        excludeMbids: Array.from(excludeMbids).slice(0, 6000),
        seedOffset: offset,
      });

      return {
        taste,
        habits: Array.isArray(data?.habits) ? data.habits : [],
        favorites: Array.isArray(data?.favorites) ? data.favorites : [],
        genres: Array.isArray(data?.genres) ? data.genres : [],
        similarArtists: Array.isArray(data?.similarArtists) ? data.similarArtists : [],
      };
    },
    { ttlMs: 10 * 60 * 1000, persist: true, force: options.force }
  );
}
