import * as webpushMod from 'web-push';
import { db } from './supabase.js';

const webpush = ((webpushMod as any).default || webpushMod) as typeof webpushMod;

export interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  image?: string;
  url?: string;
  tag?: string;
}

function cleanEnv(v?: string): string {
  return (v || '').trim().replace(/^["']|["']$/g, '').trim();
}

export function getVapidPublicKey(): string {
  return cleanEnv(process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY);
}

function getVapidPrivateKey(): string {
  return cleanEnv(process.env.VAPID_PRIVATE_KEY);
}

function getVapidSubject(): string {
  return cleanEnv(process.env.VAPID_SUBJECT) || 'mailto:noreply@wavelength.app';
}

export function isPushConfigured(): boolean {
  return Boolean(getVapidPublicKey() && getVapidPrivateKey());
}

let vapidInitialized = false;

function ensureVapid(): boolean {
  if (!isPushConfigured()) return false;
  if (!vapidInitialized) {
    webpush.setVapidDetails(getVapidSubject(), getVapidPublicKey(), getVapidPrivateKey());
    vapidInitialized = true;
  }
  return true;
}

/**
 * Envía una notificación Web Push a todos los dispositivos suscritos de un usuario.
 * Elimina automáticamente las suscripciones caducadas (404 / 410 Gone).
 */
export async function sendPushToUser(
  userId: string,
  payload: PushPayload
): Promise<{ sent: number; removed: number }> {
  if (!ensureVapid() || !userId) return { sent: 0, removed: 0 };

  const supabase = db();
  const { data: subs, error } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId);

  if (error || !subs || subs.length === 0) {
    return { sent: 0, removed: 0 };
  }

  const bodyStr = JSON.stringify({
    title: payload.title,
    body: payload.body,
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    image: payload.image || undefined,
    url: payload.url || '/',
    tag: payload.tag || undefined,
  });

  let sent = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subs.map(async (sub: any) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          bodyStr,
          { TTL: 60 * 60 * 12 }
        );
        sent += 1;
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || err?.status || 0);
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await supabase.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return { sent, removed: expiredIds.length };
}
