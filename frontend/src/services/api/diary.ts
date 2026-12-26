import { supabase, isSupabaseConfigured } from '../supabase';
import { cachedFetch } from '../../utils/cache';
import {
  http,
  LIGHT_ALBUM_COLUMNS,
  formatLogEntry,
  fetchAllRows,
  invalidateUserDataCaches,
} from './core';
import {
  ensureAlbumInDb,
  ensureAlbumFastInDb,
  findEquivalentAlbumIds,
  attachReviewLikes,
  type AlbumFallbackMeta,
} from './albums';
import type { DiaryPayload, LogEntry, WatchlistPriority } from '../../types';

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
