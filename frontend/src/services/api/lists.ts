import { supabase, isSupabaseConfigured } from '../supabase';
import { http, formatCustomList } from './core';
import { ensureAlbumInDb } from './albums';
import type { CustomList } from '../../types';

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
