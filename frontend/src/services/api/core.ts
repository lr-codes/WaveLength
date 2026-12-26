import axios from 'axios';
import { supabase, isSupabaseConfigured } from '../supabase';
import { invalidateCache } from '../../utils/cache';
import { sanitizeGenres } from '../../utils/genres';
import type { Album, CustomList, LogEntry } from '../../types';

export function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export const API_URL: string =
  import.meta.env.VITE_API_URL &&
  !import.meta.env.VITE_API_URL.includes('127.0.0.1') &&
  !import.meta.env.VITE_API_URL.includes('localhost')
    ? import.meta.env.VITE_API_URL
    : '/api';

export const TOKEN_KEY = 'wavelength_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);

export const http = axios.create({ baseURL: API_URL });
http.interceptors.request.use(async (config) => {
  let token = getToken();
  if (isSupabaseConfigured()) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        token = data.session.access_token;
        localStorage.setItem(TOKEN_KEY, token);
      }
    } catch {
      // mantener token en caché si falla
    }
  }
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function errorMessage(err: unknown, fallback = 'Ha ocurrido un error'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string } | undefined;
    return data?.message || err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

export const errorStatus = (err: unknown): number | undefined =>
  axios.isAxiosError(err) ? err.response?.status : undefined;

const SUPABASE_PAGE_SIZE = 1000;
const SUPABASE_MAX_PAGES = 50; // Hasta 50.000 filas por consulta paginada

/**
 * Supabase/PostgREST limita cada `.select()` a 1.000 filas por defecto.
 * Este helper pagina automáticamente con `.range(from, to)` para devolver
 * todas las filas sin cortes silenciosos en colecciones grandes (2.000+ álbumes).
 */
export async function fetchAllRows<T>(
  queryPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null; count?: number | null }>,
  pageSize = SUPABASE_PAGE_SIZE
): Promise<T[]> {
  const first = await queryPage(0, pageSize - 1);
  if (first.error) throw new Error(first.error.message);
  const firstRows = first.data || [];
  if (firstRows.length < pageSize) return firstRows;

  // Si la consulta devolvió `count`, descargar el resto de páginas en paralelo (en lotes de 4)
  if (typeof first.count === 'number' && first.count > firstRows.length) {
    const totalPages = Math.min(SUPABASE_MAX_PAGES, Math.ceil(first.count / pageSize));
    const all: T[] = [...firstRows];
    const CONCURRENCY = 4;
    for (let start = 1; start < totalPages; start += CONCURRENCY) {
      const end = Math.min(totalPages, start + CONCURRENCY);
      const batch = await Promise.all(
        Array.from({ length: end - start }, (_, idx) => {
          const page = start + idx;
          return queryPage(page * pageSize, (page + 1) * pageSize - 1);
        })
      );
      for (const res of batch) {
        if (res.error) throw new Error(res.error.message);
        if (res.data?.length) all.push(...res.data);
      }
    }
    return all;
  }

  // Fallback secuencial si la consulta no pidió `count`
  const all: T[] = [...firstRows];
  for (let page = 1; page < SUPABASE_MAX_PAGES; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await queryPage(from, to);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

export function invalidateUserDataCaches() {
  invalidateCache('diary:', 'profile:', 'feed:', 'ratings:', 'leaderboard:', 'recent:', 'recs:');
}

export const LIGHT_ALBUM_COLUMNS =
  'id, mbid, title, artist, artist_mbid, release_date, primary_type, cover_image, genres, average_rating, rating_count';

// =====================================================================
// Helpers para formatear filas de Supabase a los tipos de TypeScript
// =====================================================================
export function formatAlbum(row: any): Album {
  if (!row) {
    return {
      _id: '',
      mbid: '',
      title: 'Desconocido',
      artist: 'Desconocido',
      genres: [],
      averageRating: 0,
      ratingCount: 0,
    };
  }
  return {
    _id: row.id || row._id || row.mbid,
    mbid: row.mbid || '',
    title: row.title || '',
    artist: row.artist || '',
    artistMbid: row.artist_mbid || row.artistMbid,
    releaseDate: row.release_date || row.releaseDate,
    primaryType: row.primary_type || row.primaryType,
    secondaryTypes: row.secondary_types || row.secondaryTypes || [],
    coverImage: row.cover_image || row.coverImage,
    genres: sanitizeGenres(row.genres),
    tracks: row.tracks || [],
    spotifyId: row.spotify_id || row.spotifyId,
    averageRating: Number(row.average_rating ?? row.averageRating ?? 0),
    ratingCount: Number(row.rating_count ?? row.ratingCount ?? 0),
    externalRating:
      row.external_rating != null
        ? Number(row.external_rating)
        : row.externalRating != null
          ? Number(row.externalRating)
          : undefined,
    externalRatingCount: Number(row.external_rating_count ?? row.externalRatingCount ?? 0),
    externalRatingSource: row.external_rating_source || row.externalRatingSource || undefined,
  };
}

export function formatLogEntry(row: any): LogEntry {
  const userProfile = row.user || row.profiles || {};
  return {
    _id: row.id || row._id,
    user: {
      _id: userProfile.id || row.user_id || '',
      username: userProfile.username || 'usuario',
      profilePicture: userProfile.profile_picture,
    },
    album: formatAlbum(row.album || row.albums),
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    review: row.review || undefined,
    listenedAt: row.listened_at || row.listenedAt || row.created_at || new Date().toISOString(),
    relisten: Boolean(row.relisten),
    liked: Boolean(row.liked),
    tags: row.tags || [],
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
  };
}

export function formatCustomList(row: any): CustomList {
  const userProfile = row.user || row.profiles || {};
  const items = row.list_items || row.albums || [];
  return {
    _id: row.id || row._id,
    name: row.name || 'Lista',
    description: row.description || '',
    isPublic: row.is_public !== undefined ? row.is_public : Boolean(row.isPublic),
    user: {
      _id: userProfile.id || row.user_id || '',
      username: userProfile.username || 'usuario',
      profilePicture: userProfile.profile_picture,
    },
    albums: items.map((it: any) => ({
      album: formatAlbum(it.album || it.albums || it),
      notes: it.notes || undefined,
      addedAt: it.added_at || it.addedAt || new Date().toISOString(),
    })),
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || row.updatedAt || new Date().toISOString(),
  };
}

