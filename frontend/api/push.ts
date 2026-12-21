import type { VercelRequest, VercelResponse } from '@vercel/node';
import { HttpError, qs, route } from './_lib/http.js';
import { getVapidPublicKey, isPushConfigured, sendPushToUser } from './_lib/push.js';
import { db, requireUser } from './_lib/supabase.js';
import { checkSpotifySuggestionsForUser } from './spotify.js';

export default route(async (req: VercelRequest, res: VercelResponse) => {
  const method = req.method || 'GET';
  const queryAction = qs(req.query.action).trim();

  // 1. Cron job en segundo plano para revisar Spotify (>= 65%) en usuarios con push activo
  // Protegido con CRON_SECRET (cabecera Authorization: Bearer <CRON_SECRET> o ?secret=<CRON_SECRET>)
  if (queryAction === 'cron') {
    const expected = (process.env.CRON_SECRET || '').trim();
    if (expected) {
      const authHeader = qs(req.headers.authorization);
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const qSecret = qs(req.query.secret).trim();
      if (bearer !== expected && qSecret !== expected) {
        throw new HttpError(401, 'No autorizado');
      }
    }

    if (!isPushConfigured()) {
      return res.status(200).json({ ok: true, checked: 0, reason: 'VAPID not configured' });
    }

    const supabase = db();
    const [{ data: pushRows }, { data: spRows }] = await Promise.all([
      supabase.from('push_subscriptions').select('user_id'),
      supabase.from('spotify_accounts').select('user_id'),
    ]);

    const pushUserIds = new Set((pushRows || []).map((r: any) => String(r.user_id)));
    const targetUsers = (spRows || [])
      .map((r: any) => String(r.user_id))
      .filter((id) => pushUserIds.has(id));

    let checked = 0;
    let notified = 0;

    // Procesar en pequeños lotes de 4 para no saturar Spotify
    for (let i = 0; i < targetUsers.length; i += 4) {
      const slice = targetUsers.slice(i, i + 4);
      const results = await Promise.all(
        slice.map(async (uid) => {
          try {
            const created = await checkSpotifySuggestionsForUser(uid);
            return created;
          } catch {
            return 0;
          }
        })
      );
      checked += slice.length;
      notified += results.reduce((a, b) => a + b, 0);
    }

    return res.status(200).json({ ok: true, checked, notified });
  }

  // 2. Estado de configuración VAPID (GET /api/push)
  if (method === 'GET') {
    const configured = isPushConfigured();
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json({
      configured,
      publicKey: configured ? getVapidPublicKey() : null,
    });
  }

  if (method !== 'POST') {
    throw new HttpError(405, 'Método no permitido');
  }

  const action = String(req.body?.action || '').trim();
  const userId = await requireUser(req);
  const supabase = db();

  // 3. Guardar suscripción Web Push del dispositivo
  if (action === 'subscribe') {
    const sub = req.body?.subscription;
    const endpoint = String(sub?.endpoint || '').trim();
    const p256dh = String(sub?.keys?.p256dh || '').trim();
    const auth = String(sub?.keys?.auth || '').trim();

    if (!endpoint || !p256dh || !auth) {
      throw new HttpError(400, 'Suscripción push inválida');
    }

    const userAgent = String(req.headers['user-agent'] || '').slice(0, 260);
    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: userAgent || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' }
    );

    if (error) {
      if (error.message?.toLowerCase().includes('push_subscriptions') || error.code === '42P01') {
        throw new HttpError(
          500,
          'Ejecuta la migración 0010_push_subscriptions.sql en Supabase para activar notificaciones push.'
        );
      }
      throw new HttpError(500, error.message);
    }

    return res.status(200).json({ ok: true });
  }

  // 4. Eliminar suscripción de este dispositivo
  if (action === 'unsubscribe') {
    const endpoint = String(req.body?.endpoint || '').trim();
    if (!endpoint) throw new HttpError(400, 'Falta endpoint');

    await supabase
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('endpoint', endpoint);

    return res.status(200).json({ ok: true });
  }

  // 5. Enviar notificación de prueba al usuario actual
  if (action === 'test') {
    if (!isPushConfigured()) {
      throw new HttpError(503, 'Faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en Vercel.');
    }
    const { sent } = await sendPushToUser(userId, {
      title: '🔔 Wavelength conectado',
      body: 'Las notificaciones push están activas en este dispositivo.',
      url: '/settings',
      tag: 'wavelength-test',
    });
    return res.status(200).json({ ok: true, sent });
  }

  // 6. Notificar a un amigo cuando le recomiendas un álbum
  if (action === 'friend-recommendation') {
    const recipientId = String(req.body?.recipientId || '').trim();
    const albumTitle = String(req.body?.albumTitle || '').trim();
    const albumArtist = String(req.body?.albumArtist || '').trim();
    const albumMbid = String(req.body?.albumMbid || '').trim();
    const coverImage = String(req.body?.coverImage || '').trim();
    const note = String(req.body?.message || '').trim().slice(0, 140);

    if (!recipientId || recipientId === userId || !albumTitle) {
      return res.status(200).json({ ok: true, sent: 0 });
    }

    const { data: senderProfile } = await supabase
      .from('profiles')
      .select('username')
      .eq('id', userId)
      .maybeSingle();

    const senderName = senderProfile?.username ? `@${senderProfile.username}` : 'Un amigo';
    const body = note
      ? `${albumTitle}${albumArtist ? ` — ${albumArtist}` : ''}\n«${note}»`
      : `${albumTitle}${albumArtist ? ` — ${albumArtist}` : ''}`;

    const result = await sendPushToUser(recipientId, {
      title: `💌 ${senderName} te recomendó un álbum`,
      body,
      image: coverImage || undefined,
      url: albumMbid ? `/album/${encodeURIComponent(albumMbid)}` : '/recommendations',
      tag: `rec-${userId}-${albumMbid || albumTitle}`,
    });

    return res.status(200).json({ ok: true, ...result });
  }

  throw new HttpError(400, 'Acción push no reconocida');
});
