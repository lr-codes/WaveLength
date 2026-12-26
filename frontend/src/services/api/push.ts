import { supabase, isSupabaseConfigured } from '../supabase';
import { http } from './core';
import type { SocialNotificationType } from '../../types';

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

export async function emitSocialNotification(payload: {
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
