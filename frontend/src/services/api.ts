import axios from 'axios';
import { supabase, isSupabaseConfigured } from './supabase';
import { cachedFetch, getCached, invalidateCache, setCached } from '../utils/cache';
import { isValidGenreTag, sanitizeGenres } from '../utils/genres';
import type {
  Album,
  BugReport,
  BugReportCategory,
  BugReportStatus,
  AlbumFriendActivity,
  AlbumMe,
  ArtistLeaderboardSummary,
  ArtistLeaderboardUserRow,
  ArtistReleaseItem,
  ArtistSearchResult,
  AuthResponse,
  CommunityArtistLeaderboard,
  CommunityLeaderboard,
  CsvImportResult,
  CustomList,
  DiaryPayload,
  FollowedArtist,
  FollowingLiveItem,
  FollowSummary,
  FriendRecommendation,
  LeaderboardPeriod,
  LeaderboardUserRow,
  LogEntry,
  NowPlaying,
  PublicUserRef,
  RecommendationsPayload,
  ReviewReply,
  SearchResult,
  SocialNotification,
  SocialNotificationType,
  SpotifyAlbum,
  SpotifyRange,
  Suggestion,
  TasteProfileSummary,
  User,
  UserStats,
  UserSummary,
  WatchlistAlbum,
  WatchlistPriority,
} from '../types';

export const API_URL: string =
  import.meta.env.VITE_API_URL &&
  !import.meta.env.VITE_API_URL.includes('127.0.0.1') &&
  !import.meta.env.VITE_API_URL.includes('localhost')
    ? import.meta.env.VITE_API_URL
    : '/api';

export const TOKEN_KEY = 'wavelength_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);

const http = axios.create({ baseURL: API_URL });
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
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

const LIGHT_ALBUM_COLUMNS =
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
// Traducción de errores de Supabase Auth al español
// =====================================================================
function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Correo electrónico o contraseña incorrectos.';
  if (m.includes('email not confirmed')) return 'Tu cuenta aún no está activada. Revisa tu correo electrónico y pulsa el enlace de confirmación.';
  if (m.includes('user already registered') || m.includes('already been registered')) return 'Ya existe una cuenta registrada con este correo. Prueba a iniciar sesión.';
  if (m.includes('password should be at least')) return 'La contraseña debe tener al menos 6 caracteres.';
  if (m.includes('unable to validate email') || m.includes('invalid email')) return 'Introduce un correo electrónico válido.';
  if (m.includes('rate limit') || m.includes('too many requests') || m.includes('for security purposes')) {
    return 'Demasiados intentos seguidos. Espera un minuto y vuelve a intentarlo.';
  }
  if (m.includes('database error saving new user')) {
    return 'Ese nombre de usuario no está disponible o contiene caracteres no válidos (usa solo letras, números, puntos o guiones, sin espacios).';
  }
  if (m.includes('same_password') || m.includes('different from the old password')) {
    return 'La nueva contraseña debe ser diferente a la actual.';
  }
  return message;
}

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;

export async function checkUsernameAvailable(username: string): Promise<boolean> {
  const clean = username.trim();
  if (!USERNAME_RE.test(clean)) return false;
  if (!isSupabaseConfigured()) return true;
  const { data, error } = await supabase.rpc('username_available', { p_username: clean });
  if (error) {
    // Fallback si el RPC no existiera
    const { data: existing } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', clean)
      .maybeSingle();
    return !existing;
  }
  return Boolean(data);
}

async function ensureOwnProfile(authUser: { id: string; email?: string; user_metadata?: Record<string, any> }) {
  const { data: existing } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();
  if (existing) return existing;

  // Si por algún motivo falta la fila en profiles, intentamos crearla automáticamente
  const rawName =
    String(authUser.user_metadata?.username || authUser.email?.split('@')[0] || '')
      .replace(/[^A-Za-z0-9_.-]/g, '')
      .slice(0, 24);
  const candidate = rawName.length >= 3 ? rawName : `user_${authUser.id.slice(0, 8)}`;

  const { data: created } = await supabase
    .from('profiles')
    .upsert({ id: authUser.id, username: candidate }, { onConflict: 'id' })
    .select('*')
    .maybeSingle();

  if (created) return created;

  // Último intento con sufijo único si hubo colisión de username
  const fallbackName = `${candidate.slice(0, 20)}_${authUser.id.slice(0, 5)}`;
  const { data: created2 } = await supabase
    .from('profiles')
    .upsert({ id: authUser.id, username: fallbackName }, { onConflict: 'id' })
    .select('*')
    .maybeSingle();
  return created2 || { id: authUser.id, username: candidate };
}

// =====================================================================
// Auth & Perfiles
// =====================================================================
export async function register(username: string, email: string, password: string): Promise<AuthResponse> {
  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (!USERNAME_RE.test(cleanUsername)) {
    throw new Error('El nombre de usuario debe tener entre 3 y 30 caracteres (solo letras, números, . _ - y sin espacios).');
  }

  if (isSupabaseConfigured()) {
    const available = await checkUsernameAvailable(cleanUsername);
    if (!available) {
      throw new Error(`El nombre de usuario «@${cleanUsername}» ya está ocupado. Prueba con otro.`);
    }

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: { username: cleanUsername },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    if (error) throw new Error(translateAuthError(error.message));

    // Supabase devuelve identities vacío cuando el email ya estaba registrado
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('Ya existe una cuenta con este correo electrónico. Prueba a iniciar sesión.');
    }

    if (!data.session) {
      return {
        token: '',
        user: null,
        needsEmailConfirmation: true,
        email: cleanEmail,
      };
    }

    const token = data.session.access_token;
    localStorage.setItem(TOKEN_KEY, token);

    const profile = await ensureOwnProfile(data.user!);
    const user: User = {
      _id: data.user!.id,
      username: profile?.username || cleanUsername,
      email: data.user!.email || cleanEmail,
      bio: profile?.bio,
      profilePicture: profile?.profile_picture,
      wantToListen: [],
    };
    return { token, user };
  }

  return http.post<AuthResponse>('/users/register', { username: cleanUsername, email: cleanEmail, password }).then((r) => r.data);
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const cleanEmail = email.trim().toLowerCase();
  if (isSupabaseConfigured()) {
    const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) throw new Error(translateAuthError(error.message));
    if (!data.session) throw new Error('No se pudo iniciar sesión.');

    const token = data.session.access_token;
    localStorage.setItem(TOKEN_KEY, token);

    const profile = await ensureOwnProfile(data.user);
    const { data: wl } = await supabase.from('watchlist').select('albums(*)').eq('user_id', data.user.id);
    const user: User = {
      _id: data.user.id,
      username: profile?.username || 'usuario',
      email: data.user.email || cleanEmail,
      bio: profile?.bio,
      profilePicture: profile?.profile_picture,
      spotify: { connected: Boolean(profile?.spotify_connected), displayName: profile?.spotify_display_name },
      wantToListen: (wl || []).map((w: any) => formatAlbum(w.albums)),
    };
    return { token, user };
  }

  return http.post<AuthResponse>('/users/login', { email: cleanEmail, password }).then((r) => r.data);
}

export async function resendConfirmationEmail(email: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: `${window.location.origin}/login` },
  });
  if (error) throw new Error(translateAuthError(error.message));
}

export async function requestPasswordReset(email: string): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Recuperación de contraseña solo disponible con Supabase.');
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/settings?recovery=1`,
  });
  if (error) throw new Error(translateAuthError(error.message));
}

export async function updatePassword(newPassword: string): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Cambio de contraseña solo disponible con Supabase.');
  if (newPassword.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw new Error(translateAuthError(error.message));
}

async function loadWatchlistForUser(userId: string): Promise<WatchlistAlbum[]> {
  const { data, error } = await supabase
    .from('watchlist')
    .select('priority, created_at, albums(*)')
    .eq('user_id', userId)
    .order('priority', { ascending: false })
    .order('created_at', { ascending: false });

  if (!error && data) {
    return data
      .filter((w: any) => w.albums)
      .map((w: any) => ({
        ...formatAlbum(w.albums),
        priority: (Number(w.priority || 2) as WatchlistPriority),
        addedAt: w.created_at || undefined,
      }));
  }

  // Fallback si todavía no se ha ejecutado 0004_watchlist_priority.sql
  const { data: fallback } = await supabase
    .from('watchlist')
    .select('created_at, albums(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  return (fallback || [])
    .filter((w: any) => w.albums)
    .map((w: any) => ({
      ...formatAlbum(w.albums),
      priority: 2 as WatchlistPriority,
      addedAt: w.created_at || undefined,
    }));
}

export async function getMyTags(): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return [];

  const rows = await fetchAllRows<{ tags: string[] | null }>((from, to) =>
    supabase
      .from('log_entries')
      .select('tags')
      .eq('user_id', authData.user.id)
      .order('id', { ascending: true })
      .range(from, to)
  );

  const counts = new Map<string, number>();
  for (const r of rows) {
    for (const raw of (r.tags as string[]) || []) {
      const clean = raw.trim().replace(/^#+/, '').toLowerCase();
      if (!clean || clean === 'spoiler' || clean === '__no_diary') continue;
      counts.set(clean, (counts.get(clean) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

function cleanUserTag(raw: string): string {
  return raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').toLowerCase();
}

export async function renameUserTag(oldTag: string, newTag: string): Promise<{ updated: number }> {
  if (!isSupabaseConfigured()) throw new Error('Requiere conexión con Supabase');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar tus etiquetas');

  const cleanOld = cleanUserTag(oldTag);
  const cleanNew = cleanUserTag(newTag);
  if (!cleanOld || !cleanNew) throw new Error('Introduce un nombre de etiqueta válido');
  if (cleanNew === 'spoiler') throw new Error('El nombre «spoiler» está reservado');
  if (cleanOld === cleanNew) return { updated: 0 };

  const rows = await fetchAllRows<{ id: string; tags: string[] | null }>((from, to) =>
    supabase
      .from('log_entries')
      .select('id, tags')
      .eq('user_id', authData.user.id)
      .order('id', { ascending: true })
      .range(from, to)
  );

  const targets: { id: string; nextTags: string[] }[] = [];
  for (const r of rows) {
    const rawTags = Array.isArray(r.tags) ? r.tags : [];
    const hasOld = rawTags.some((t) => cleanUserTag(t) === cleanOld);
    if (!hasOld) continue;
    const nextSet = new Set<string>();
    for (const t of rawTags) {
      const c = cleanUserTag(t);
      if (!c) continue;
      nextSet.add(c === cleanOld ? cleanNew : c);
    }
    targets.push({ id: r.id, nextTags: Array.from(nextSet) });
  }

  for (let i = 0; i < targets.length; i += 10) {
    const batch = targets.slice(i, i + 10);
    await Promise.all(
      batch.map(async (item) => {
        const { error } = await supabase
          .from('log_entries')
          .update({ tags: item.nextTags })
          .eq('id', item.id)
          .eq('user_id', authData.user.id);
        if (error) throw new Error(error.message);
      })
    );
  }

  return { updated: targets.length };
}

export async function deleteUserTag(tag: string): Promise<{ updated: number }> {
  if (!isSupabaseConfigured()) throw new Error('Requiere conexión con Supabase');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar tus etiquetas');

  const cleanTarget = cleanUserTag(tag);
  if (!cleanTarget) return { updated: 0 };

  const rows = await fetchAllRows<{ id: string; tags: string[] | null }>((from, to) =>
    supabase
      .from('log_entries')
      .select('id, tags')
      .eq('user_id', authData.user.id)
      .order('id', { ascending: true })
      .range(from, to)
  );

  const targets: { id: string; nextTags: string[] }[] = [];
  for (const r of rows) {
    const rawTags = Array.isArray(r.tags) ? r.tags : [];
    const hasTag = rawTags.some((t) => cleanUserTag(t) === cleanTarget);
    if (!hasTag) continue;
    const nextTags = rawTags
      .map((t) => cleanUserTag(t))
      .filter((c) => c && c !== cleanTarget);
    targets.push({ id: r.id, nextTags: Array.from(new Set(nextTags)) });
  }

  for (let i = 0; i < targets.length; i += 10) {
    const batch = targets.slice(i, i + 10);
    await Promise.all(
      batch.map(async (item) => {
        const { error } = await supabase
          .from('log_entries')
          .update({ tags: item.nextTags })
          .eq('id', item.id)
          .eq('user_id', authData.user.id);
        if (error) throw new Error(error.message);
      })
    );
  }

  return { updated: targets.length };
}

export async function addTagToEntries(tag: string, entryIds: string[]): Promise<{ updated: number }> {
  if (!isSupabaseConfigured()) throw new Error('Requiere conexión con Supabase');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar tus etiquetas');

  const cleanTag = cleanUserTag(tag);
  if (!cleanTag) throw new Error('Introduce un nombre de etiqueta válido');
  if (cleanTag === 'spoiler') throw new Error('El nombre «spoiler» está reservado');
  if (!entryIds.length) return { updated: 0 };

  const uniqueIds = Array.from(new Set(entryIds));
  const idChunks = chunkArray(uniqueIds, 50);
  const fetched = await Promise.all(
    idChunks.map((chunk) =>
      supabase
        .from('log_entries')
        .select('id, tags')
        .eq('user_id', authData.user.id)
        .in('id', chunk)
        .then((r) => r.data || [], () => [] as any[])
    )
  );
  const rows = fetched.flat();

  const targets: { id: string; nextTags: string[] }[] = [];
  for (const r of rows) {
    const cur = (Array.isArray(r.tags) ? r.tags : []).map((t: string) => cleanUserTag(t)).filter(Boolean);
    if (cur.includes(cleanTag)) continue;
    targets.push({ id: r.id, nextTags: Array.from(new Set([...cur, cleanTag])) });
  }

  for (let i = 0; i < targets.length; i += 10) {
    const batch = targets.slice(i, i + 10);
    await Promise.all(
      batch.map(async (item) => {
        const { error } = await supabase
          .from('log_entries')
          .update({ tags: item.nextTags })
          .eq('id', item.id)
          .eq('user_id', authData.user.id);
        if (error) throw new Error(error.message);
      })
    );
  }

  return { updated: targets.length };
}

export async function removeTagFromAlbum(tag: string, albumId: string): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Requiere conexión con Supabase');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar tus etiquetas');

  const cleanTarget = cleanUserTag(tag);
  if (!cleanTarget || !albumId) return;

  const { data: rows } = await supabase
    .from('log_entries')
    .select('id, tags')
    .eq('user_id', authData.user.id)
    .eq('album_id', albumId);

  for (const r of rows || []) {
    const rawTags = Array.isArray(r.tags) ? r.tags : [];
    if (!rawTags.some((t: string) => cleanUserTag(t) === cleanTarget)) continue;
    const nextTags = Array.from(
      new Set(rawTags.map((t: string) => cleanUserTag(t)).filter((c: string) => c && c !== cleanTarget))
    );
    const { error } = await supabase
      .from('log_entries')
      .update({ tags: nextTags })
      .eq('id', r.id)
      .eq('user_id', authData.user.id);
    if (error) throw new Error(error.message);
  }
}

async function loadProfileExtras(profile: any): Promise<{
  currentlyListening: Album | null;
  currentlyListeningUpdatedAt: string | null;
  showLiveSpotify: boolean;
  favoriteAlbums: { position: number; album: Album }[];
}> {
  let currentlyListening: Album | null = null;
  if (profile?.currently_listening_album_id) {
    const { data: albumRow } = await supabase
      .from('albums')
      .select('*')
      .eq('id', profile.currently_listening_album_id)
      .maybeSingle();
    if (albumRow) currentlyListening = formatAlbum(albumRow);
  }

  let favoriteAlbums: { position: number; album: Album }[] = [];
  try {
    const { data: favRows } = await supabase
      .from('user_favorites')
      .select('position, albums(*)')
      .eq('user_id', profile.id)
      .order('position', { ascending: true });
    if (favRows) {
      favoriteAlbums = favRows
        .filter((f: any) => f.albums)
        .map((f: any) => ({ position: Number(f.position), album: formatAlbum(f.albums) }));
    }
  } catch {
    favoriteAlbums = [];
  }

  return {
    currentlyListening,
    currentlyListeningUpdatedAt: profile?.currently_listening_updated_at || null,
    showLiveSpotify: profile?.show_live_spotify !== false,
    favoriteAlbums,
  };
}

export async function getMe(): Promise<User> {
  if (isSupabaseConfigured()) {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) throw new Error('No autenticado');
    localStorage.setItem(TOKEN_KEY, sessionData.session.access_token);

    const { data: authData } = await supabase.auth.getUser();
    const authUser = authData?.user;
    if (!authUser) throw new Error('No autenticado');

    const profile = await ensureOwnProfile(authUser);
    const [wl, extras] = await Promise.all([
      loadWatchlistForUser(authUser.id),
      loadProfileExtras(profile),
    ]);

    return {
      _id: authUser.id,
      username: profile?.username || 'usuario',
      email: authUser.email || '',
      bio: profile?.bio,
      profilePicture: profile?.profile_picture,
      spotify: {
        connected: Boolean(profile?.spotify_connected),
        displayName: profile?.spotify_display_name,
      },
      ...extras,
      wantToListen: wl,
    };
  }

  return http.get<User>('/users/me').then((r) => r.data);
}

export async function updateMe(data: {
  username?: string;
  bio?: string;
  profilePicture?: string;
  showLiveSpotify?: boolean;
}): Promise<User> {
  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) throw new Error('No autenticado');

    const updatePayload: any = {};
    if (data.username !== undefined) {
      const clean = data.username.trim();
      if (!USERNAME_RE.test(clean)) {
        throw new Error('El nombre de usuario debe tener 3-30 caracteres (letras, números, . _ - y sin espacios).');
      }
      updatePayload.username = clean;
    }
    if (data.bio !== undefined) updatePayload.bio = data.bio;
    if (data.profilePicture !== undefined) updatePayload.profile_picture = data.profilePicture;
    if (data.showLiveSpotify !== undefined) updatePayload.show_live_spotify = data.showLiveSpotify;

    const { error } = await supabase.from('profiles').update(updatePayload).eq('id', authData.user.id);
    if (error) {
      if (error.message.toLowerCase().includes('unique') || error.code === '23505') {
        throw new Error('Ese nombre de usuario ya está en uso.');
      }
      throw new Error(error.message);
    }
    return getMe();
  }

  return http.put<User>('/users/me', data).then((r) => r.data);
}

export async function setCurrentlyListening(mbid: string | null): Promise<Album | null> {
  if (!isSupabaseConfigured()) throw new Error('Requiere conexión con Supabase');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para actualizar lo que escuchas');

  if (!mbid) {
    const { error } = await supabase
      .from('profiles')
      .update({ currently_listening_album_id: null, currently_listening_updated_at: null })
      .eq('id', authData.user.id);
    if (error) {
      throw new Error('Ejecuta la migración 0003_profile_listening_favorites.sql en Supabase para activar «Escuchando ahora».');
    }
    return null;
  }

  const album = await ensureAlbumInDb(mbid);
  const { error } = await supabase
    .from('profiles')
    .update({
      currently_listening_album_id: album._id,
      currently_listening_updated_at: new Date().toISOString(),
    })
    .eq('id', authData.user.id);

  if (error) {
    throw new Error('Ejecuta la migración 0003_profile_listening_favorites.sql en Supabase para activar «Escuchando ahora».');
  }
  return album;
}

export async function setFavoriteAlbum(position: number, mbid: string | null): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Requiere conexión con Supabase');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para editar tu Top 5');

  if (!mbid) {
    await supabase
      .from('user_favorites')
      .delete()
      .eq('user_id', authData.user.id)
      .eq('position', position);
    return;
  }

  const album = await ensureAlbumInDb(mbid);
  // Quitar si este álbum ya estaba en otra posición del Top 5
  await supabase
    .from('user_favorites')
    .delete()
    .eq('user_id', authData.user.id)
    .eq('album_id', album._id);

  const { error } = await supabase.from('user_favorites').upsert(
    {
      user_id: authData.user.id,
      position,
      album_id: album._id,
    },
    { onConflict: 'user_id,position' }
  );
  if (error) {
    throw new Error('Ejecuta la migración 0003_profile_listening_favorites.sql en Supabase para guardar tu Top 5.');
  }
}

export interface MyAlbumState {
  listened: boolean;
  liked: boolean;
  rating: number | null;
}

function normAlbumLookupPart(text: string, stripParens = false): string {
  let s = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (stripParens) {
    s = s.replace(/\(.*?\)|\[.*?\]/g, '');
  }
  return s.replace(/[^a-z0-9]/g, '');
}

function buildAlbumLookupKeys(album: { mbid?: string | null; title?: string | null; artist?: string | null }): string[] {
  const keys: string[] = [];
  if (album.mbid) {
    keys.push(album.mbid);
    const low = album.mbid.trim().toLowerCase();
    if (low !== album.mbid) keys.push(low);
  }
  const artistKey = normAlbumLookupPart(album.artist || '', true);
  const exactTitle = normAlbumLookupPart(album.title || '', false);
  const baseTitle = normAlbumLookupPart(album.title || '', true);
  if (artistKey && exactTitle) keys.push(`exact:${artistKey}::${exactTitle}`);
  if (artistKey && baseTitle) keys.push(`base:${artistKey}::${baseTitle}`);
  return keys;
}

export function lookupMyAlbumState(
  states: Record<string, MyAlbumState>,
  album?: { mbid?: string | null; title?: string | null; artist?: string | null } | null
): MyAlbumState | undefined {
  if (!album) return undefined;
  for (const key of buildAlbumLookupKeys(album)) {
    const hit = states[key];
    if (hit) return hit;
  }
  return undefined;
}

export async function getMyAlbumStatesMap(explicitUserId?: string): Promise<Record<string, MyAlbumState>> {
  if (!isSupabaseConfigured()) return {};
  return cachedFetch(
    `ratings:states:me:${explicitUserId || 'auth'}`,
    async () => {
      let userId = explicitUserId;
      if (!userId) {
        const { data: authData } = await supabase.auth.getUser();
        userId = authData?.user?.id;
      }
      if (!userId) return {};

      const rows = await fetchAllRows<any>((from, to) =>
        supabase
          .from('log_entries')
          .select(
            'rating, liked, listened_at, album:albums!log_entries_album_id_fkey(mbid, title, artist)',
            { count: 'exact' }
          )
          .eq('user_id', userId)
          .order('listened_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      );

      const map: Record<string, MyAlbumState> = {};
      const mergeInto = (key: string, rowRating: number | null, rowLiked: boolean) => {
        if (!key) return;
        const prev = map[key];
        if (!prev) {
          map[key] = {
            listened: true,
            liked: rowLiked,
            rating: rowRating,
          };
        } else {
          if (rowLiked) prev.liked = true;
          if (prev.rating == null && rowRating != null) prev.rating = rowRating;
        }
      };

      for (const r of rows) {
        const rawAlbum = (r as any).album;
        const alb = Array.isArray(rawAlbum) ? rawAlbum[0] : rawAlbum;
        if (!alb) continue;
        const rowRating = r.rating != null ? Number(r.rating) : null;
        const rowLiked = Boolean(r.liked);
        for (const key of buildAlbumLookupKeys(alb)) {
          mergeInto(key, rowRating, rowLiked);
        }
      }
      return map;
    },
    { ttlMs: 60_000 }
  );
}

export async function getMyRatingsMap(): Promise<Record<string, number>> {
  const states = await getMyAlbumStatesMap();
  const map: Record<string, number> = {};
  for (const [key, st] of Object.entries(states)) {
    if (st.rating != null && !key.startsWith('exact:') && !key.startsWith('base:')) {
      map[key] = st.rating;
    }
  }
  return map;
}

export async function getUserProfile(username: string): Promise<{ user: User; stats: UserStats }> {
  const key = `profile:${username.trim().toLowerCase()}`;
  return cachedFetch(
    key,
    async () => {
      if (isSupabaseConfigured()) {
        const { data: profile, error } = await supabase
          .from('profiles')
          .select('*')
          .ilike('username', username)
          .maybeSingle();

        if (error || !profile) throw new Error('Usuario no encontrado');

        const [entries, wl, extras] = await Promise.all([
          fetchAllRows<{ rating: number | null; listened_at: string | null }>((from, to) =>
            supabase
              .from('log_entries')
              .select('rating, listened_at', { count: 'exact' })
              .eq('user_id', profile.id)
              .order('id', { ascending: true })
              .range(from, to)
          ),
          loadWatchlistForUser(profile.id),
          loadProfileExtras(profile),
        ]);

        const total = entries.length;
        const rated = entries.filter((e) => e.rating != null);
        const avgRating = rated.length
          ? Number((rated.reduce((s, e) => s + Number(e.rating), 0) / rated.length).toFixed(2))
          : null;

        const distribution: Record<string, number> = {};
        const byYear: Record<string, number> = {};

        (entries || []).forEach((e) => {
          if (e.rating != null) {
            const k = String(e.rating);
            distribution[k] = (distribution[k] || 0) + 1;
          }
          if (e.listened_at) {
            const y = new Date(e.listened_at).getFullYear();
            if (y) byYear[String(y)] = (byYear[String(y)] || 0) + 1;
          }
        });

        return {
          user: {
            _id: profile.id,
            username: profile.username,
            email: '',
            bio: profile.bio,
            profilePicture: profile.profile_picture,
            spotify: { connected: profile.spotify_connected, displayName: profile.spotify_display_name },
            ...extras,
            wantToListen: wl,
          },
          stats: { total, avgRating, distribution, byYear },
        };
      }

      return http.get<{ user: User; stats: UserStats }>(`/users/${encodeURIComponent(username)}`).then((r) => r.data);
    },
    { ttlMs: 60_000 }
  );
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

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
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
async function ensureAlbumFastInDb(mbid: string, fallbackMeta?: AlbumFallbackMeta): Promise<Album> {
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

async function findEquivalentAlbumIds(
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

async function attachReviewLikes(entries: LogEntry[]): Promise<LogEntry[]> {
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

// =====================================================================
// Diario
// =====================================================================
export async function createEntry(
  data: DiaryPayload & { mbid: string; fallbackMeta?: AlbumFallbackMeta; collectionOnly?: boolean }
): Promise<LogEntry> {
  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) throw new Error('Inicia sesión para registrar');

    const album = await ensureAlbumFastInDb(data.mbid, data.fallbackMeta);
    const baseTags = (data.tags || []).filter((t) => t && t !== '__no_diary');
    const desiredTags = data.collectionOnly ? Array.from(new Set([...baseTags, '__no_diary'])) : baseTags;

    // Evitar duplicados entre "valorado" y "escuchado sin nota" (salvo si el usuario marca explícitamente Reescucha)
    if (!data.relisten) {
      const equivIds = await findEquivalentAlbumIds(album.mbid, album.artist, album.title);
      if (equivIds.length > 0) {
        const { data: existingRows } = await supabase
          .from('log_entries')
          .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
          .eq('user_id', authData.user.id)
          .in('album_id', equivIds)
          .order('listened_at', { ascending: false });

        const existing = existingRows || [];
        const isSimpleUnratedListen =
          (data.rating === undefined || data.rating === null) &&
          !data.review?.trim() &&
          !data.liked &&
          baseTags.length === 0;

        // Si ya existe cualquier registro (valorado o escuchado) y solo se marca "escuchado", no duplicar
        if (isSimpleUnratedListen && existing.length > 0) {
          return formatLogEntry(existing[0]);
        }

        // Si ya había un "escuchado sin nota ni reseña" (o solo colección) y ahora se valora/reseña/añade al diario, actualizar esa entrada
        const simpleExisting = existing.find(
          (row: any) => row.rating == null && (!row.review || !String(row.review).trim())
        );
        if (simpleExisting && (!isSimpleUnratedListen || !data.collectionOnly)) {
          const prevCleanTags = (Array.isArray(simpleExisting.tags) ? simpleExisting.tags : []).filter(
            (t: string) => t && t !== '__no_diary'
          );
          const mergedTags = Array.from(
            new Set([
              ...prevCleanTags,
              ...baseTags,
              ...(data.collectionOnly ? ['__no_diary'] : []),
            ])
          );
          const { data: updated, error: updErr } = await supabase
            .from('log_entries')
            .update({
              rating: data.rating !== undefined ? data.rating : simpleExisting.rating,
              review: data.review || simpleExisting.review || null,
              listened_at: data.listenedAt || simpleExisting.listened_at,
              liked: data.liked !== undefined ? Boolean(data.liked) : Boolean(simpleExisting.liked),
              tags: mergedTags,
            })
            .eq('id', simpleExisting.id)
            .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
            .single();

          if (!updErr && updated) {
            return formatLogEntry(updated);
          }
        }
      }
    }

    const { data: entry, error } = await supabase
      .from('log_entries')
      .insert({
        user_id: authData.user.id,
        album_id: album._id,
        rating: data.rating !== undefined ? data.rating : null,
        review: data.review || null,
        listened_at: data.listenedAt || new Date().toISOString(),
        relisten: Boolean(data.relisten),
        liked: Boolean(data.liked),
        tags: desiredTags,
      })
      .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
      .single();

    if (error) throw new Error(error.message);
    return formatLogEntry(entry);
  }

  return http.post<LogEntry>('/diary', data).then((r) => r.data);
}

export async function toggleAlbumLike(
  mbid: string,
  liked: boolean,
  fallbackMeta?: AlbumFallbackMeta
): Promise<LogEntry | null> {
  if (!isSupabaseConfigured()) throw new Error('Inicia sesión para dar me gusta');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para dar me gusta');

  const album = await ensureAlbumFastInDb(mbid, fallbackMeta);
  const equivIds = await findEquivalentAlbumIds(album.mbid, album.artist, album.title);
  const targetIds = equivIds.length > 0 ? equivIds : [album._id];

  const { data: existingRows } = await supabase
    .from('log_entries')
    .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
    .eq('user_id', authData.user.id)
    .in('album_id', targetIds)
    .order('listened_at', { ascending: false });

  if (existingRows && existingRows.length > 0) {
    const primary = existingRows[0];
    const { data: updated, error } = await supabase
      .from('log_entries')
      .update({ liked })
      .eq('id', primary.id)
      .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
      .single();
    if (error) throw new Error(error.message);
    return formatLogEntry(updated);
  }

  if (!liked) return null;
  return createEntry({
    mbid: album.mbid,
    rating: null,
    liked: true,
    collectionOnly: true,
    fallbackMeta,
  });
}

export async function updateEntry(id: string, data: DiaryPayload): Promise<LogEntry> {
  if (isSupabaseConfigured()) {
    const { data: updated, error } = await supabase
      .from('log_entries')
      .update({
        rating: data.rating !== undefined ? data.rating : null,
        review: data.review || null,
        listened_at: data.listenedAt,
        relisten: Boolean(data.relisten),
        liked: Boolean(data.liked),
        tags: data.tags || [],
      })
      .eq('id', id)
      .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
      .single();

    if (error) throw new Error(error.message);
    return formatLogEntry(updated);
  }

  return http.put<LogEntry>(`/diary/${id}`, data).then((r) => r.data);
}

export async function deleteEntry(id: string): Promise<{ ok: true }> {
  if (isSupabaseConfigured()) {
    const { error } = await supabase.from('log_entries').delete().eq('id', id);
    if (error) throw new Error(error.message);
    invalidateUserDataCaches();
    return { ok: true };
  }

  return http.delete<{ ok: true }>(`/diary/${id}`).then((r) => r.data);
}

/**
 * Elimina por completo todas las entradas de la colección/diario del usuario actual
 * en lotes seguros (para no saturar el trigger de recálculo en colecciones grandes).
 */
export async function resetMyCollection(options?: {
  includeWatchlist?: boolean;
  onProgress?: (deleted: number, total: number) => void;
}): Promise<{ deletedEntries: number; deletedWatchlist: number }> {
  if (!isSupabaseConfigured()) {
    throw new Error('Esta acción solo está disponible con Supabase configurado.');
  }

  const { data: authData, error: authErr } = await supabase.auth.getUser();
  if (authErr || !authData?.user) {
    throw new Error('Debes iniciar sesión para reiniciar tu colección.');
  }
  const uid = authData.user.id;

  const entryRows = await fetchAllRows<{ id: string }>((from, to) =>
    supabase
      .from('log_entries')
      .select('id', { count: 'exact' })
      .eq('user_id', uid)
      .order('id', { ascending: true })
      .range(from, to)
  );

  const ids = entryRows.map((r) => r.id).filter(Boolean);
  const total = ids.length;
  let deletedEntries = 0;
  options?.onProgress?.(0, total);

  const BATCH_SIZE = 150;
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batch = ids.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from('log_entries')
      .delete()
      .eq('user_id', uid)
      .in('id', batch);
    if (error) throw new Error(error.message);
    deletedEntries += batch.length;
    options?.onProgress?.(deletedEntries, total);
  }

  let deletedWatchlist = 0;
  if (options?.includeWatchlist) {
    const { count } = await supabase
      .from('watchlist')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', uid);
    const { error: wErr } = await supabase.from('watchlist').delete().eq('user_id', uid);
    if (wErr) throw new Error(wErr.message);
    deletedWatchlist = count || 0;
  }

  invalidateUserDataCaches();
  return { deletedEntries, deletedWatchlist };
}

export async function getUserDiary(
  username: string,
  page = 1,
  limit = 30
): Promise<{ entries: LogEntry[]; total: number }> {
  if (isSupabaseConfigured()) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', username)
      .maybeSingle();

    if (!profile) return { entries: [], total: 0 };

    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data: entries, count, error } = await supabase
      .from('log_entries')
      .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)', { count: 'exact' })
      .eq('user_id', profile.id)
      .order('listened_at', { ascending: false })
      .range(from, to);

    if (error) throw new Error(error.message);
    return {
      entries: (entries || []).map(formatLogEntry),
      total: count || 0,
    };
  }

  return http
    .get<{ entries: LogEntry[]; total: number }>(`/diary/user/${encodeURIComponent(username)}`, {
      params: { page, limit },
    })
    .then((r) => r.data);
}

/**
 * Carga el diario completo de un usuario paginando en lotes de 1.000 desde Supabase
 * (sin el campo pesado `tracks`) para que colecciones grandes (2.000+ álbumes)
 * muestren todos sus álbumes únicos, estadísticas, etiquetas y filtros sin cortes.
 */
export async function getAllUserDiary(username: string): Promise<{ entries: LogEntry[]; total: number }> {
  const key = `diary:all:${username.trim().toLowerCase()}`;
  return cachedFetch(
    key,
    async () => {
      if (isSupabaseConfigured()) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('id')
          .ilike('username', username)
          .maybeSingle();

        if (!profile) return { entries: [], total: 0 };

        const rows = await fetchAllRows<any>((from, to) =>
          supabase
            .from('log_entries')
            .select(
              `*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(${LIGHT_ALBUM_COLUMNS})`,
              { count: 'exact' }
            )
            .eq('user_id', profile.id)
            .order('listened_at', { ascending: false })
            .order('id', { ascending: false })
            .range(from, to)
        );

        return {
          entries: rows.map(formatLogEntry),
          total: rows.length,
        };
      }

      return getUserDiary(username, 1, 5000);
    },
    { ttlMs: 60_000 }
  );
}

export async function getRecentActivity(): Promise<LogEntry[]> {
  return cachedFetch(
    'recent:activity',
    async () => {
      if (isSupabaseConfigured()) {
        const { data: entries, error } = await supabase
          .from('log_entries')
          .select(
            `*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(${LIGHT_ALBUM_COLUMNS})`
          )
          .order('created_at', { ascending: false })
          .limit(30);

        if (error) return [];
        return attachReviewLikes((entries || []).map(formatLogEntry));
      }

      return http.get<LogEntry[]>('/diary/recent').then((r) => r.data);
    },
    { ttlMs: 45_000 }
  );
}

export async function addToWatchlist(
  mbid: string,
  priority: WatchlistPriority = 2,
  fallbackMeta?: AlbumFallbackMeta
): Promise<{ wantToListen: boolean; priority: WatchlistPriority }> {
  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) throw new Error('Inicia sesión');

    const album = await ensureAlbumFastInDb(mbid, fallbackMeta);
    const { error } = await supabase.from('watchlist').upsert(
      { user_id: authData.user.id, album_id: album._id, priority },
      { onConflict: 'user_id,album_id' }
    );
    if (error) {
      // Fallback si la columna priority todavía no existe en Supabase
      const { error: fallbackErr } = await supabase.from('watchlist').upsert(
        { user_id: authData.user.id, album_id: album._id },
        { onConflict: 'user_id,album_id' }
      );
      if (fallbackErr) throw new Error(fallbackErr.message);
    }
    return { wantToListen: true, priority };
  }

  const r = await http.post<{ wantToListen: boolean }>(`/watchlist/${mbid}`).then((x) => x.data);
  return { ...r, priority };
}

export async function updateWatchlistPriority(
  mbid: string,
  priority: WatchlistPriority
): Promise<{ priority: WatchlistPriority }> {
  if (!isSupabaseConfigured()) return { priority };
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión');

  const album = await ensureAlbumInDb(mbid);
  const { error } = await supabase
    .from('watchlist')
    .upsert({ user_id: authData.user.id, album_id: album._id, priority }, { onConflict: 'user_id,album_id' });

  if (error) {
    throw new Error('Ejecuta la migración 0004_watchlist_priority.sql en Supabase para guardar prioridades.');
  }
  return { priority };
}

export async function removeFromWatchlist(mbid: string): Promise<{ wantToListen: boolean }> {
  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) throw new Error('Inicia sesión');

    const { data: album } = await supabase.from('albums').select('id').eq('mbid', mbid).maybeSingle();
    if (album) {
      await supabase.from('watchlist').delete().eq('user_id', authData.user.id).eq('album_id', album.id);
    }
    return { wantToListen: false };
  }

  return http.delete<{ wantToListen: boolean }>(`/watchlist/${mbid}`).then((r) => r.data);
}

// =====================================================================
// Listas personalizadas
// =====================================================================
export async function getCustomLists(): Promise<CustomList[]> {
  if (isSupabaseConfigured()) {
    const { data: lists, error } = await supabase
      .from('lists')
      .select('*, user:profiles(id, username, profile_picture), list_items(*, album:albums(*))')
      .eq('is_public', true)
      .order('updated_at', { ascending: false });

    if (error) return [];
    return (lists || []).map(formatCustomList);
  }

  return http.get<CustomList[]>('/lists').then((r) => r.data);
}

export async function getUserLists(username: string): Promise<CustomList[]> {
  if (isSupabaseConfigured()) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', username)
      .maybeSingle();
    if (!profile) return [];

    const { data: lists, error } = await supabase
      .from('lists')
      .select('*, user:profiles(id, username, profile_picture), list_items(*, album:albums(*))')
      .eq('user_id', profile.id)
      .order('updated_at', { ascending: false });

    if (error) return [];
    return (lists || []).map(formatCustomList);
  }

  const all = await http.get<CustomList[]>('/lists').then((r) => r.data);
  return all.filter((l) => typeof l.user !== 'string' && l.user.username.toLowerCase() === username.toLowerCase());
}

export async function getMyLists(): Promise<CustomList[]> {
  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) return [];

    const { data: lists, error } = await supabase
      .from('lists')
      .select('*, user:profiles(id, username, profile_picture), list_items(*, album:albums(*))')
      .eq('user_id', authData.user.id)
      .order('updated_at', { ascending: false });

    if (error) return [];
    return (lists || []).map(formatCustomList);
  }

  return http.get<CustomList[]>('/lists/me').then((r) => r.data);
}

export async function getCustomList(id: string): Promise<CustomList> {
  if (isSupabaseConfigured()) {
    const { data: list, error } = await supabase
      .from('lists')
      .select('*, user:profiles(id, username, profile_picture), list_items(*, album:albums(*))')
      .eq('id', id)
      .single();

    if (error || !list) throw new Error('Lista no encontrada');
    return formatCustomList(list);
  }

  return http.get<CustomList>(`/lists/${id}`).then((r) => r.data);
}

export async function createCustomList(data: {
  name: string;
  description?: string;
  isPublic?: boolean;
}): Promise<CustomList> {
  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) throw new Error('Inicia sesión para crear una lista');

    const { data: created, error } = await supabase
      .from('lists')
      .insert({
        user_id: authData.user.id,
        name: data.name,
        description: data.description || null,
        is_public: data.isPublic !== undefined ? data.isPublic : true,
      })
      .select('*, user:profiles(id, username, profile_picture), list_items(*)')
      .single();

    if (error) throw new Error(error.message);
    return formatCustomList(created);
  }

  return http.post<CustomList>('/lists', data).then((r) => r.data);
}

export async function updateCustomList(
  id: string,
  data: { name?: string; description?: string; isPublic?: boolean }
): Promise<CustomList> {
  if (isSupabaseConfigured()) {
    const payload: Record<string, any> = {};
    if (data.name !== undefined) payload.name = data.name;
    if (data.description !== undefined) payload.description = data.description || null;
    if (data.isPublic !== undefined) payload.is_public = data.isPublic;

    const { error } = await supabase.from('lists').update(payload).eq('id', id);
    if (error) throw new Error(error.message);
    return getCustomList(id);
  }

  return http.put<CustomList>(`/lists/${id}`, data).then((r) => r.data);
}

export async function deleteCustomList(id: string): Promise<{ ok: true }> {
  if (isSupabaseConfigured()) {
    const { error } = await supabase.from('lists').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  }

  return http.delete<{ ok: true }>(`/lists/${id}`).then((r) => r.data);
}

export async function addAlbumToList(
  listId: string,
  data: { mbid: string; notes?: string }
): Promise<CustomList> {
  if (isSupabaseConfigured()) {
    const album = await ensureAlbumInDb(data.mbid);
    const { error } = await supabase.from('list_items').upsert(
      {
        list_id: listId,
        album_id: album._id,
        notes: data.notes || null,
      },
      { onConflict: 'list_id,album_id' }
    );

    if (error) throw new Error(error.message);
    return getCustomList(listId);
  }

  return http.post<CustomList>(`/lists/${listId}/albums`, data).then((r) => r.data);
}

export async function removeAlbumFromList(listId: string, albumId: string): Promise<CustomList> {
  if (isSupabaseConfigured()) {
    const { error } = await supabase
      .from('list_items')
      .delete()
      .eq('list_id', listId)
      .eq('album_id', albumId);

    if (error) throw new Error(error.message);
    return getCustomList(listId);
  }

  return http.delete<CustomList>(`/lists/${listId}/albums/${albumId}`).then((r) => r.data);
}

// =====================================================================
// CSV Export & Import (100% en cliente / navegador)
// =====================================================================
const EXPORT_ALBUM_COLUMNS =
  'id, mbid, title, artist, artist_mbid, release_date, primary_type, secondary_types, cover_image, genres, spotify_id, average_rating, rating_count, external_rating, external_rating_source';

export async function exportCsv(options?: { includeWatchlist?: boolean }): Promise<Blob> {
  const includeWatchlist = options?.includeWatchlist !== false;

  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) throw new Error('Inicia sesión para exportar');
    const uid = authData.user.id;

    // Cargar en paralelo: colección/diario completo, Por escuchar (watchlist), listas y Top 5 favoritos
    const [entries, watchlistRows, listsRows, favRows] = await Promise.all([
      fetchAllRows<any>((from, to) =>
        supabase
          .from('log_entries')
          .select(`*, album:albums(${EXPORT_ALBUM_COLUMNS})`, { count: 'exact' })
          .eq('user_id', uid)
          .order('listened_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      ),
      includeWatchlist
        ? fetchAllRows<any>((from, to) =>
            supabase
              .from('watchlist')
              .select(`album_id, priority, created_at, album:albums(${EXPORT_ALBUM_COLUMNS})`, {
                count: 'exact',
              })
              .eq('user_id', uid)
              .order('created_at', { ascending: false })
              .range(from, to)
          ).catch(() => [] as any[])
        : Promise.resolve([] as any[]),
      supabase
        .from('lists')
        .select('name, list_items(album_id)')
        .eq('user_id', uid)
        .then((r) => r.data || [], () => [] as any[]),
      supabase
        .from('profile_favorite_albums')
        .select('album_id, position')
        .eq('user_id', uid)
        .then((r) => r.data || [], () => [] as any[]),
    ]);

    // Mapas auxiliares: album_id -> nombres de listas y posición en Top 5 favoritos
    const albumListsMap = new Map<string, string[]>();
    for (const l of listsRows || []) {
      const listName = String(l?.name || '').trim();
      if (!listName) continue;
      for (const item of l?.list_items || []) {
        const aid = item?.album_id;
        if (!aid) continue;
        const arr = albumListsMap.get(aid) || [];
        if (!arr.includes(listName)) arr.push(listName);
        albumListsMap.set(aid, arr);
      }
    }

    const favPosMap = new Map<string, number>();
    for (const f of favRows || []) {
      if (f?.album_id && f?.position != null) {
        favPosMap.set(f.album_id, Number(f.position));
      }
    }

    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'status',
      'artist',
      'title',
      'release_date',
      'release_year',
      'primary_type',
      'secondary_types',
      'genres',
      'rating',
      'rating_10',
      'liked',
      'relisten',
      'in_diary',
      'listened_at',
      'listened_at_iso',
      'review',
      'tags',
      'lists',
      'favorite_position',
      'watchlist_priority',
      'community_avg_rating',
      'community_rating_count',
      'external_rating',
      'external_rating_source',
      'mbid',
      'artist_mbid',
      'spotify_id',
      'cover_image',
      'created_at',
    ];
    const lines = [headers.join(',')];

    const releaseYearOf = (iso?: string) => {
      if (!iso) return '';
      const m = String(iso).match(/^(\d{4})/);
      return m ? m[1] : '';
    };

    entries.forEach((row: any) => {
      const a = row.album || {};
      const rawTags: string[] = Array.isArray(row.tags) ? row.tags : [];
      const isNoDiary = rawTags.some((t) => String(t).trim().toLowerCase() === '__no_diary');
      const visibleTags = rawTags
        .map((t) => String(t || '').trim())
        .filter((t) => t && t.toLowerCase() !== '__no_diary');
      const cleanGenres = sanitizeGenres(a.genres);
      const listenedDate = !isNoDiary && row.listened_at ? new Date(row.listened_at) : null;
      const validListened = listenedDate && !Number.isNaN(listenedDate.getTime()) ? listenedDate : null;
      const ratingNum = row.rating != null ? Number(row.rating) : null;
      const albumId = row.album_id || a.id || '';

      lines.push(
        [
          escape(isNoDiary ? 'collection' : 'diary'),
          escape(a.artist || ''),
          escape(a.title || ''),
          escape(a.release_date || ''),
          escape(releaseYearOf(a.release_date)),
          escape(a.primary_type || ''),
          escape(Array.isArray(a.secondary_types) ? a.secondary_types.join('; ') : ''),
          escape(cleanGenres.join('; ')),
          escape(ratingNum != null ? ratingNum : ''),
          escape(ratingNum != null ? Math.round(ratingNum * 2) : ''),
          escape(row.liked ? 'true' : 'false'),
          escape(row.relisten ? 'true' : 'false'),
          escape(isNoDiary ? 'false' : 'true'),
          escape(validListened ? validListened.toISOString().slice(0, 10) : ''),
          escape(validListened ? validListened.toISOString() : ''),
          escape(row.review ?? ''),
          escape(visibleTags.join('; ')),
          escape((albumListsMap.get(albumId) || []).join('; ')),
          escape(favPosMap.get(albumId) ?? ''),
          escape(''),
          escape(a.average_rating != null && Number(a.rating_count || 0) > 0 ? Number(a.average_rating).toFixed(2) : ''),
          escape(Number(a.rating_count || 0) > 0 ? Number(a.rating_count) : ''),
          escape(a.external_rating != null ? Number(a.external_rating).toFixed(2) : ''),
          escape(a.external_rating_source || ''),
          escape(a.mbid || ''),
          escape(a.artist_mbid || ''),
          escape(a.spotify_id || ''),
          escape(a.cover_image || ''),
          escape(row.created_at ? new Date(row.created_at).toISOString() : ''),
        ].join(',')
      );
    });

    if (includeWatchlist) {
      watchlistRows.forEach((row: any) => {
        const a = row.album || {};
        if (!a.title && !a.artist) return;
        const cleanGenres = sanitizeGenres(a.genres);
        const albumId = row.album_id || a.id || '';

        lines.push(
          [
            escape('want_to_listen'),
            escape(a.artist || ''),
            escape(a.title || ''),
            escape(a.release_date || ''),
            escape(releaseYearOf(a.release_date)),
            escape(a.primary_type || ''),
            escape(Array.isArray(a.secondary_types) ? a.secondary_types.join('; ') : ''),
            escape(cleanGenres.join('; ')),
            escape(''),
            escape(''),
            escape('false'),
            escape('false'),
            escape('false'),
            escape(''),
            escape(''),
            escape(''),
            escape('wishlist'),
            escape((albumListsMap.get(albumId) || []).join('; ')),
            escape(favPosMap.get(albumId) ?? ''),
            escape(row.priority ?? 2),
            escape(a.average_rating != null && Number(a.rating_count || 0) > 0 ? Number(a.average_rating).toFixed(2) : ''),
            escape(Number(a.rating_count || 0) > 0 ? Number(a.rating_count) : ''),
            escape(a.external_rating != null ? Number(a.external_rating).toFixed(2) : ''),
            escape(a.external_rating_source || ''),
            escape(a.mbid || ''),
            escape(a.artist_mbid || ''),
            escape(a.spotify_id || ''),
            escape(a.cover_image || ''),
            escape(row.created_at ? new Date(row.created_at).toISOString() : ''),
          ].join(',')
        );
      });
    }

    // BOM UTF-8 (\uFEFF) para que Excel/Numbers abran tildes y caracteres especiales sin corrupción
    return new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  }

  return http.get<Blob>('/csv/export', { responseType: 'blob' }).then((r) => r.data);
}

export async function importCsv(
  file: File,
  dryRun: boolean,
  onProgress?: (done: number, total: number, phase?: string) => void,
  wishlistTags?: string[],
  signal?: AbortSignal
): Promise<CsvImportResult> {
  if (isSupabaseConfigured()) {
    const { runCsvImport } = await import('../utils/csvImport');
    return runCsvImport(file, dryRun, onProgress, wishlistTags, signal);
  }
  const fd = new FormData();
  fd.append('file', file);
  return http.post<CsvImportResult>('/csv/import', fd, { params: { dryRun }, signal }).then((r) => r.data);
}

// =====================================================================
// Spotify (vía Serverless endpoints)
// =====================================================================
export const getSpotifyStatus = () =>
  http.get<{ configured: boolean; redirectUri: string }>('/spotify/status').then((r) => r.data);
export const spotifyLoginUrl = () => `${API_URL}/spotify/login?token=${encodeURIComponent(getToken() || '')}`;
export const disconnectSpotify = () => http.delete<{ ok: true }>('/spotify').then((r) => r.data);
export const getNowPlaying = () =>
  http.get<NowPlaying>('/spotify/now-playing', { params: { _t: Date.now() } }).then((r) => r.data);
export const getPublicSpotifyLive = (username: string) =>
  http.get<NowPlaying>('/spotify/live', { params: { username, _t: Date.now() } }).then((r) => r.data);
export const getSpotifyRecent = () =>
  http.get<{ albums: SpotifyAlbum[] }>('/spotify/recent').then((r) => r.data.albums);
export const getSpotifyTopAlbums = (range: SpotifyRange) =>
  http.get<{ albums: SpotifyAlbum[] }>('/spotify/top-albums', { params: { range } }).then((r) => r.data.albums);
export const getSpotifySaved = () =>
  http.get<{ albums: SpotifyAlbum[] }>('/spotify/saved-albums').then((r) => r.data.albums);
export const getSuggestions = () =>
  http.get<{ suggestions: Suggestion[] }>('/spotify/suggestions').then((r) => r.data.suggestions);
export const dismissSuggestion = (id: string) =>
  http.post<{ ok: true }>(`/spotify/suggestions/${id}/dismiss`).then((r) => r.data);
export const addSuggestionToWatchlist = (id: string) =>
  http.post<{ ok: true; wantToListen: boolean; mbid: string }>(`/spotify/suggestions/${id}/watchlist`).then((r) => r.data);
export const acceptSuggestion = (id: string, data: { rating?: number | null; review?: string }) =>
  http.post<LogEntry>(`/spotify/suggestions/${id}/accept`, data).then((r) => r.data);

// =====================================================================
// Sistema Social: Buscar usuarios, Seguir/Seguidores y Feed de seguidos
// =====================================================================

async function hydrateUserSummaries(rows: any[], myId: string | null): Promise<UserSummary[]> {
  if (!rows.length) return [];

  const albumIds = Array.from(
    new Set(rows.map((r) => r.currently_listening_album_id).filter(Boolean))
  );
  const profileIds = rows.map((r) => r.id).filter(Boolean);

  const [albumsRes, followsRes] = await Promise.all([
    albumIds.length > 0
      ? supabase.from('albums').select('*').in('id', albumIds)
      : Promise.resolve({ data: [] as any[] }),
    myId && profileIds.length > 0
      ? supabase
          .from('follows')
          .select('following_id')
          .eq('follower_id', myId)
          .in('following_id', profileIds)
      : Promise.resolve({ data: [] as any[], error: null }),
  ]);

  const albumsById = new Map<string, Album>();
  for (const a of albumsRes.data || []) {
    albumsById.set(a.id, formatAlbum(a));
  }

  const followingSet = new Set<string>(
    ((followsRes as any)?.data || []).map((f: any) => String(f.following_id))
  );

  return rows.map((r) => ({
    _id: r.id,
    username: r.username,
    bio: r.bio || '',
    profilePicture: r.profile_picture || '',
    currentlyListening: r.currently_listening_album_id
      ? albumsById.get(r.currently_listening_album_id) || null
      : null,
    spotifyConnected: Boolean(r.spotify_connected),
    showLiveSpotify: r.show_live_spotify !== false,
    isFollowing: followingSet.has(r.id),
  }));
}

export async function searchUsers(q: string, limit = 24): Promise<UserSummary[]> {
  if (!isSupabaseConfigured()) return [];
  const clean = q.trim().replace(/^@+/, '');
  if (clean.length < 2) return [];

  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .or(`username.ilike.%${clean}%,bio.ilike.%${clean}%`)
    .order('username', { ascending: true })
    .limit(limit);

  if (error || !data) return [];
  const summaries = await hydrateUserSummaries(data, myId);
  // Priorizar coincidencia exacta o prefijo en username
  const lower = clean.toLowerCase();
  return summaries.sort((a, b) => {
    const aExact = a.username.toLowerCase() === lower ? 2 : a.username.toLowerCase().startsWith(lower) ? 1 : 0;
    const bExact = b.username.toLowerCase() === lower ? 2 : b.username.toLowerCase().startsWith(lower) ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return a.username.localeCompare(b.username, 'es');
  });
}

export async function getFollowSummary(targetUserId: string): Promise<FollowSummary> {
  if (!isSupabaseConfigured() || !targetUserId) {
    return { followersCount: 0, followingCount: 0, isFollowing: false };
  }
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const [followersRes, followingRes, mineRes] = await Promise.all([
    supabase
      .from('follows')
      .select('follower_id', { count: 'exact', head: true })
      .eq('following_id', targetUserId),
    supabase
      .from('follows')
      .select('following_id', { count: 'exact', head: true })
      .eq('follower_id', targetUserId),
    myId && myId !== targetUserId
      ? supabase
          .from('follows')
          .select('following_id')
          .eq('follower_id', myId)
          .eq('following_id', targetUserId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (followersRes.error || followingRes.error) {
    return { followersCount: 0, followingCount: 0, isFollowing: false };
  }

  return {
    followersCount: followersRes.count || 0,
    followingCount: followingRes.count || 0,
    isFollowing: Boolean(mineRes.data),
  };
}

export async function followUser(targetUserId: string): Promise<{ following: boolean }> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para seguir a otros usuarios');
  if (authData.user.id === targetUserId) throw new Error('No puedes seguirte a ti mismo');

  const { error } = await supabase
    .from('follows')
    .upsert({ follower_id: authData.user.id, following_id: targetUserId }, { onConflict: 'follower_id,following_id' });

  if (error) {
    if (error.message?.toLowerCase().includes('follows') || error.code === '42P01') {
      throw new Error('Ejecuta la migración 0006_follows.sql en Supabase para activar los seguimientos.');
    }
    throw new Error(error.message);
  }
  void emitSocialNotification({
    recipientId: targetUserId,
    actorId: authData.user.id,
    type: 'follow',
  });
  return { following: true };
}

export async function unfollowUser(targetUserId: string): Promise<{ following: boolean }> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar seguimientos');

  const { error } = await supabase
    .from('follows')
    .delete()
    .eq('follower_id', authData.user.id)
    .eq('following_id', targetUserId);

  if (error) throw new Error(error.message);
  void emitSocialNotification({
    recipientId: targetUserId,
    actorId: authData.user.id,
    type: 'unfollow',
  });
  return { following: false };
}

export async function getFollowers(userId: string): Promise<UserSummary[]> {
  if (!isSupabaseConfigured() || !userId) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const { data: rows, error } = await supabase
    .from('follows')
    .select('follower_id')
    .eq('following_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error || !rows?.length) return [];
  const ids = rows.map((r: any) => r.follower_id);
  const { data: profiles } = await supabase.from('profiles').select('*').in('id', ids);
  return hydrateUserSummaries(profiles || [], myId);
}

export async function getFollowing(userId: string): Promise<UserSummary[]> {
  if (!isSupabaseConfigured() || !userId) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const { data: rows, error } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error || !rows?.length) return [];
  const ids = rows.map((r: any) => r.following_id);
  const { data: profiles } = await supabase.from('profiles').select('*').in('id', ids);
  return hydrateUserSummaries(profiles || [], myId);
}

export async function getFollowingFeed(
  limit = 30
): Promise<{ entries: LogEntry[]; followingCount: number }> {
  if (!isSupabaseConfigured()) return { entries: [], followingCount: 0 };
  return cachedFetch(
    `feed:following:${limit}`,
    async () => {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData?.user) return { entries: [], followingCount: 0 };

      const { data: followRows, error: fErr } = await supabase
        .from('follows')
        .select('following_id')
        .eq('follower_id', authData.user.id);

      if (fErr || !followRows?.length) return { entries: [], followingCount: 0 };
      const followingIds = followRows.map((r: any) => r.following_id);

      const { data, error } = await supabase
        .from('log_entries')
        .select(
          `*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(${LIGHT_ALBUM_COLUMNS})`
        )
        .in('user_id', followingIds)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error || !data) return { entries: [], followingCount: followingIds.length };

      const entries = data.map(formatLogEntry);
      // Enriquecer con likes de reseñas
      try {
        const ids = entries.map((e) => e._id);
        if (ids.length > 0) {
          const { data: likeRows } = await supabase
            .from('review_likes')
            .select('entry_id, user_id')
            .in('entry_id', ids);
          const countMap = new Map<string, number>();
          const myLikes = new Set<string>();
          for (const l of likeRows || []) {
            countMap.set(l.entry_id, (countMap.get(l.entry_id) || 0) + 1);
            if (l.user_id === authData.user.id) myLikes.add(l.entry_id);
          }
          for (const e of entries) {
            e.likesCount = countMap.get(e._id) || 0;
            e.likedByMe = myLikes.has(e._id);
          }
        }
      } catch {
        // ignore if review_likes not yet applied
      }

      return { entries, followingCount: followingIds.length };
    },
    { ttlMs: 45_000 }
  );
}

export async function getFollowingListening(): Promise<FollowingLiveItem[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return [];

  const { data: followRows, error: fErr } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', authData.user.id);

  if (fErr || !followRows?.length) return [];
  const followingIds = followRows.map((r: any) => r.following_id);

  const { data: profiles } = await supabase
    .from('profiles')
    .select('*')
    .in('id', followingIds)
    .order('currently_listening_updated_at', { ascending: false, nullsFirst: false })
    .limit(30);

  if (!profiles?.length) return [];
  const summaries = await hydrateUserSummaries(profiles, authData.user.id);

  // Consultar Spotify en directo para hasta 6 seguidos que tengan Spotify conectado y público
  const spotifyCandidates = summaries
    .filter((u) => u.spotifyConnected && u.showLiveSpotify !== false)
    .slice(0, 6);

  const liveMap = new Map<string, Extract<NowPlaying, { playing: true }>>();
  await Promise.all(
    spotifyCandidates.map(async (u) => {
      try {
        const np = await getPublicSpotifyLive(u.username);
        if (np.playing) liveMap.set(u._id, np);
      } catch {
        // silencioso
      }
    })
  );

  const out: FollowingLiveItem[] = [];
  for (const u of summaries) {
    const liveSpotify = liveMap.get(u._id) || null;
    const pinnedAlbum = u.currentlyListening || null;
    if (!liveSpotify && !pinnedAlbum) continue;
    out.push({ user: u, pinnedAlbum, liveSpotify });
  }

  // Priorizar los que están sonando en directo en Spotify ahora mismo
  return out.sort((a, b) => (b.liveSpotify ? 1 : 0) - (a.liveSpotify ? 1 : 0));
}

// =====================================================================
// Seguir Artistas (Radar de nuevos lanzamientos — sin contador de seguidores)
// =====================================================================

export async function getFollowedArtists(): Promise<FollowedArtist[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return [];

  const { data, error } = await supabase
    .from('artist_follows')
    .select('*')
    .eq('user_id', authData.user.id)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data.map((row: any) => ({
    artistId: row.artist_id,
    artistName: row.artist_name,
    artistImage: row.artist_image || '',
    createdAt: row.created_at,
  }));
}

export async function isFollowingArtist(artistId: string, artistName = ''): Promise<boolean> {
  if (!isSupabaseConfigured() || (!artistId && !artistName)) return false;
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return false;

  if (artistId) {
    const { data, error } = await supabase
      .from('artist_follows')
      .select('artist_id')
      .eq('user_id', authData.user.id)
      .eq('artist_id', artistId)
      .maybeSingle();
    if (!error && data) return true;
  }

  if (artistName) {
    const { data, error } = await supabase
      .from('artist_follows')
      .select('artist_id')
      .eq('user_id', authData.user.id)
      .ilike('artist_name', artistName.trim())
      .maybeSingle();
    if (!error && data) return true;
  }

  return false;
}

export async function followArtist(artist: {
  id: string;
  name: string;
  image?: string;
}): Promise<FollowedArtist> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para seguir lanzamientos de artistas');

  const artistId = artist.id || `name-${artist.name.trim().toLowerCase()}`;
  const { data, error } = await supabase
    .from('artist_follows')
    .upsert(
      {
        user_id: authData.user.id,
        artist_id: artistId,
        artist_name: artist.name.trim(),
        artist_image: artist.image || '',
      },
      { onConflict: 'user_id,artist_id' }
    )
    .select('*')
    .single();

  if (error) {
    if (error.message?.toLowerCase().includes('artist_follows') || error.code === '42P01') {
      throw new Error('Ejecuta la migración 0007_artist_follows.sql en Supabase para activar el seguimiento de artistas.');
    }
    throw new Error(error.message);
  }

  invalidateCache('radar:');
  return {
    artistId: data.artist_id,
    artistName: data.artist_name,
    artistImage: data.artist_image || '',
    createdAt: data.created_at,
  };
}

export async function unfollowArtist(artistId: string, artistName = ''): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar tus artistas seguidos');

  if (artistId) {
    await supabase
      .from('artist_follows')
      .delete()
      .eq('user_id', authData.user.id)
      .eq('artist_id', artistId);
  }
  if (artistName) {
    await supabase
      .from('artist_follows')
      .delete()
      .eq('user_id', authData.user.id)
      .ilike('artist_name', artistName.trim());
  }
  invalidateCache('radar:');
}

export async function getFollowedArtistsReleases(): Promise<{
  artists: FollowedArtist[];
  releases: ArtistReleaseItem[];
}> {
  return cachedFetch(
    'radar:releases',
    async () => {
      const artists = await getFollowedArtists();
      if (!artists.length) return { artists: [], releases: [] };

      try {
        const res = await http.post<{ releases: ArtistReleaseItem[] }>('/search', {
          action: 'release-radar',
          artists: artists.map((a) => ({ id: a.artistId, name: a.artistName })),
        });
        return {
          artists,
          releases: Array.isArray(res.data?.releases) ? res.data.releases : [],
        };
      } catch {
        return { artists, releases: [] };
      }
    },
    { ttlMs: 5 * 60 * 1000, persist: true }
  );
}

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

// =====================================================================
// Top Global de la Comunidad (Álbumes totales y por Género)
// =====================================================================
function normalizeLeaderboardGenre(raw: string): string {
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

// =====================================================================
// Reporte de bugs (envío por cualquier usuario + buzón del creador)
// =====================================================================
function mapBugReportRow(r: any): BugReport {
  return {
    id: String(r.id),
    userId: r.user_id || null,
    username: String(r.username || 'anónimo'),
    userEmail: String(r.user_email || ''),
    category: (r.category || 'other') as BugReportCategory,
    title: String(r.title || ''),
    description: String(r.description || ''),
    pageUrl: String(r.page_url || ''),
    deviceInfo: String(r.device_info || ''),
    status: (r.status || 'open') as BugReportStatus,
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

export async function submitBugReport(payload: {
  category: BugReportCategory;
  title: string;
  description: string;
  pageUrl: string;
  deviceInfo: string;
  user?: { _id: string; username: string; email?: string } | null;
}): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase no está configurado');
  }
  const title = payload.title.trim();
  const description = payload.description.trim();
  if (!title || !description) {
    throw new Error('Escribe un título y una breve descripción del problema.');
  }

  const { error } = await supabase.from('bug_reports').insert({
    user_id: payload.user?._id || null,
    username: payload.user?.username || 'anónimo',
    user_email: payload.user?.email || '',
    category: payload.category,
    title: title.slice(0, 140),
    description: description.slice(0, 2000),
    page_url: payload.pageUrl.slice(0, 300),
    device_info: payload.deviceInfo.slice(0, 260),
    status: 'open',
  });

  if (error) {
    throw new Error(error.message || 'No se pudo enviar el reporte.');
  }
}

export async function getBugReports(): Promise<BugReport[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabase
    .from('bug_reports')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data || []).map(mapBugReportRow);
}

export async function updateBugReportStatus(id: string, status: BugReportStatus): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('bug_reports').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteBugReport(id: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('bug_reports').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// =====================================================================
// Recomendaciones de álbumes entre amigos
// =====================================================================

function mapFriendRecommendationRow(row: any): FriendRecommendation {
  const senderRow = Array.isArray(row.sender) ? row.sender[0] : row.sender;
  const albumRow = Array.isArray(row.album) ? row.album[0] : row.album;
  return {
    id: String(row.id),
    sender: {
      _id: String(senderRow?.id || row.sender_id || ''),
      username: String(senderRow?.username || 'usuario'),
      profilePicture: senderRow?.profile_picture || undefined,
    },
    recipientId: String(row.recipient_id || ''),
    album: formatAlbum(albumRow || {}),
    message: row.message || undefined,
    status: (row.status || 'pending') as FriendRecommendation['status'],
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export async function recommendAlbumToFriend(
  recipientId: string,
  mbid: string,
  fallbackMeta?: AlbumFallbackMeta,
  message?: string
): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase no está configurado.');
  }
  const { data: authData } = await supabase.auth.getUser();
  const senderId = authData?.user?.id;
  if (!senderId) throw new Error('Inicia sesión para recomendar álbumes.');
  if (senderId === recipientId) throw new Error('No puedes recomendarte un álbum a ti mismo.');

  const album = await ensureAlbumFastInDb(mbid, fallbackMeta);
  const cleanMsg = message?.trim().slice(0, 300) || null;

  const { error } = await supabase.from('album_recommendations').upsert(
    {
      sender_id: senderId,
      recipient_id: recipientId,
      album_id: album._id,
      message: cleanMsg,
      status: 'pending',
      created_at: new Date().toISOString(),
    },
    { onConflict: 'sender_id,recipient_id,album_id' }
  );

  if (error) {
    if (error.message?.toLowerCase().includes('album_recommendations') || error.code === '42P01') {
      throw new Error(
        'Ejecuta la migración 0009_album_recommendations.sql en Supabase para activar las recomendaciones entre amigos.'
      );
    }
    throw new Error(error.message || 'No se pudo enviar la recomendación.');
  }

  // Enviar notificación push al dispositivo del amigo (en segundo plano, sin bloquear)
  notifyFriendRecommendationPush({
    recipientId,
    albumTitle: album.title,
    albumArtist: album.artist,
    albumMbid: album.mbid,
    coverImage: album.coverImage,
    message: cleanMsg || undefined,
  }).catch(() => undefined);
}

export async function getRecommendedRecipientIdsForAlbum(mbid: string): Promise<string[]> {
  if (!isSupabaseConfigured() || !mbid) return [];
  const { data: authData } = await supabase.auth.getUser();
  const senderId = authData?.user?.id;
  if (!senderId) return [];

  const { data: albumRow } = await supabase.from('albums').select('id').eq('mbid', mbid).maybeSingle();
  if (!albumRow?.id) return [];

  const { data, error } = await supabase
    .from('album_recommendations')
    .select('recipient_id')
    .eq('sender_id', senderId)
    .eq('album_id', albumRow.id);

  if (error || !data) return [];
  return data.map((r: any) => String(r.recipient_id));
}

export async function getReceivedFriendRecommendations(): Promise<FriendRecommendation[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id;
  if (!myId) return [];

  const { data, error } = await supabase
    .from('album_recommendations')
    .select(
      'id, sender_id, recipient_id, message, status, created_at, sender:profiles!album_recommendations_sender_id_fkey(id, username, profile_picture), album:albums(*)'
    )
    .eq('recipient_id', myId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !data) return [];
  return data
    .filter((r: any) => r.album && r.sender)
    .map(mapFriendRecommendationRow);
}

export async function updateFriendRecommendationStatus(
  id: string,
  status: 'accepted' | 'dismissed'
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase
    .from('album_recommendations')
    .update({ status })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// =====================================================================
// Notificaciones Web Push (PWA)
// =====================================================================

export const getPushStatus = () =>
  http.get<{ configured: boolean; publicKey: string | null }>('/push').then((r) => r.data);

export const savePushSubscription = (subscription: PushSubscriptionJSON) =>
  http.post<{ ok: true }>('/push', { action: 'subscribe', subscription }).then((r) => r.data);

export const removePushSubscription = (endpoint: string) =>
  http.post<{ ok: true }>('/push', { action: 'unsubscribe', endpoint }).then((r) => r.data);

export const sendTestPush = () =>
  http.post<{ ok: true; sent: number }>('/push', { action: 'test' }).then((r) => r.data);

export const notifyFriendRecommendationPush = (payload: {
  recipientId: string;
  albumTitle: string;
  albumArtist?: string;
  albumMbid?: string;
  coverImage?: string;
  message?: string;
}) =>
  http
    .post<{ ok: true; sent: number }>('/push', { action: 'friend-recommendation', ...payload })
    .then((r) => r.data);

// =====================================================================
// Respuestas a reseñas y Notificaciones sociales (in-app + Web Push)
// =====================================================================

async function emitSocialNotification(payload: {
  recipientId: string;
  actorId: string;
  type: SocialNotificationType;
  entryId?: string;
  albumMbid?: string;
  albumTitle?: string;
  albumCover?: string;
  excerpt?: string;
}): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (!payload.recipientId || payload.recipientId === payload.actorId) return;

  const cleanExcerpt = payload.excerpt?.trim().slice(0, 200) || null;

  await supabase
    .from('user_notifications')
    .insert({
      recipient_id: payload.recipientId,
      actor_id: payload.actorId,
      type: payload.type,
      entry_id: payload.entryId || null,
      album_mbid: payload.albumMbid || null,
      album_title: payload.albumTitle || null,
      album_cover: payload.albumCover || null,
      excerpt: cleanExcerpt,
    })
    .then(() => undefined, () => undefined);

  http
    .post('/push', {
      action: 'social-event',
      type: payload.type,
      recipientId: payload.recipientId,
      albumMbid: payload.albumMbid,
      albumTitle: payload.albumTitle,
      coverImage: payload.albumCover,
      excerpt: cleanExcerpt || undefined,
    })
    .catch(() => undefined);
}

export async function getReviewReplies(entryId: string): Promise<ReviewReply[]> {
  if (!isSupabaseConfigured() || !entryId) return [];
  const { data, error } = await supabase
    .from('review_replies')
    .select('id, entry_id, body, created_at, user:profiles!review_replies_user_id_fkey(id, username, profile_picture)')
    .eq('entry_id', entryId)
    .order('created_at', { ascending: true })
    .limit(50);

  if (error || !data) return [];
  return data.map((r: any) => {
    const u = Array.isArray(r.user) ? r.user[0] : r.user;
    return {
      id: String(r.id),
      entryId: String(r.entry_id),
      user: {
        _id: String(u?.id || ''),
        username: String(u?.username || 'usuario'),
        profilePicture: u?.profile_picture || undefined,
      },
      body: String(r.body || ''),
      createdAt: r.created_at || new Date().toISOString(),
    };
  });
}

export async function createReviewReply(entryId: string, body: string): Promise<ReviewReply> {
  if (!isSupabaseConfigured()) throw new Error('Inicia sesión para responder a una reseña.');
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData?.user?.id;
  if (!userId) throw new Error('Inicia sesión para responder a una reseña.');

  const cleanBody = body.trim().slice(0, 1000);
  if (!cleanBody) throw new Error('Escribe una respuesta antes de enviar.');

  const { data, error } = await supabase
    .from('review_replies')
    .insert({ entry_id: entryId, user_id: userId, body: cleanBody })
    .select('id, entry_id, body, created_at, user:profiles!review_replies_user_id_fkey(id, username, profile_picture)')
    .single();

  if (error || !data) {
    if (error?.message?.toLowerCase().includes('review_replies') || error?.code === '42P01') {
      throw new Error('Ejecuta la migración 0011_social_notifications_and_replies.sql en Supabase.');
    }
    throw new Error(error?.message || 'No se pudo publicar tu respuesta.');
  }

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
          type: 'review_reply',
          entryId,
          albumMbid: alb?.mbid || undefined,
          albumTitle: alb?.title || undefined,
          albumCover: alb?.cover_image || undefined,
          excerpt: cleanBody,
        });
      },
      () => undefined
    );

  const u = Array.isArray((data as any).user) ? (data as any).user[0] : (data as any).user;
  return {
    id: String((data as any).id),
    entryId: String((data as any).entry_id),
    user: {
      _id: String(u?.id || userId),
      username: String(u?.username || 'usuario'),
      profilePicture: u?.profile_picture || undefined,
    },
    body: String((data as any).body || cleanBody),
    createdAt: (data as any).created_at || new Date().toISOString(),
  };
}

export async function deleteReviewReply(replyId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('review_replies').delete().eq('id', replyId);
  if (error) throw new Error(error.message);
}

export async function getSocialNotifications(): Promise<SocialNotification[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id;
  if (!myId) return [];

  const { data, error } = await supabase
    .from('user_notifications')
    .select(
      'id, type, entry_id, album_mbid, album_title, album_cover, excerpt, read, created_at, actor:profiles!user_notifications_actor_id_fkey(id, username, profile_picture)'
    )
    .eq('recipient_id', myId)
    .eq('read', false)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !data) return [];
  return data
    .filter((r: any) => r.actor)
    .map((r: any) => {
      const a = Array.isArray(r.actor) ? r.actor[0] : r.actor;
      return {
        id: String(r.id),
        type: r.type as SocialNotificationType,
        actor: {
          _id: String(a?.id || ''),
          username: String(a?.username || 'usuario'),
          profilePicture: a?.profile_picture || undefined,
        },
        entryId: r.entry_id || undefined,
        albumMbid: r.album_mbid || undefined,
        albumTitle: r.album_title || undefined,
        albumCover: r.album_cover || undefined,
        excerpt: r.excerpt || undefined,
        read: Boolean(r.read),
        createdAt: r.created_at || new Date().toISOString(),
      };
    });
}

export async function dismissSocialNotification(id: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await supabase.from('user_notifications').update({ read: true }).eq('id', id);
}

export default http;
