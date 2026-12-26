import { supabase, isSupabaseConfigured } from '../supabase';
import { cachedFetch } from '../../utils/cache';
import {
  TOKEN_KEY,
  http,
  chunkArray,
  formatAlbum,
  fetchAllRows,
} from './core';
import { ensureAlbumInDb } from './albums';
import type { Album, AuthResponse, User, UserStats, WatchlistAlbum, WatchlistPriority } from '../../types';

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
