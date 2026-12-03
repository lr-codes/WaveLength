import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'node:crypto';
import { handle, HttpError, originOf, qs } from './_lib/http.js';
import { db, requireUser } from './_lib/supabase.js';
import { encrypt, decrypt } from './_lib/crypto.js';

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPES = [
  'user-read-currently-playing',
  'user-read-playback-state',
  'user-read-recently-played',
  'user-top-read',
  'user-library-read',
].join(' ');

const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function getRedirectUri(req: VercelRequest) {
  if (process.env.SPOTIFY_REDIRECT_URI) return process.env.SPOTIFY_REDIRECT_URI;
  return `${originOf(req)}/api/spotify?path=callback`;
}

async function tokenRequest(body: Record<string, string>, redirectUri: string) {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId) throw new HttpError(503, 'Spotify no está configurado');

  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (clientSecret) {
    headers.Authorization = 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  }

  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers,
    body: new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, ...body }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new HttpError(502, `Error de Spotify: ${data.error_description || data.error || res.status}`);
  }
  return data as { access_token: string; refresh_token?: string; expires_in: number };
}

async function getAccessToken(userId: string, redirectUri: string): Promise<string> {
  const supabase = db();
  const { data: acc, error } = await supabase
    .from('spotify_accounts')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !acc || !acc.refresh_token) {
    throw new HttpError(400, 'Spotify no está conectado para este usuario');
  }

  const expires = new Date(acc.expires_at).getTime();
  if (acc.access_token && expires > Date.now() + 60_000) {
    return decrypt(acc.access_token);
  }

  const tok = await tokenRequest(
    { grant_type: 'refresh_token', refresh_token: decrypt(acc.refresh_token) },
    redirectUri
  );

  const updates: any = {
    access_token: encrypt(tok.access_token),
    expires_at: new Date(Date.now() + tok.expires_in * 1000).toISOString(),
  };
  if (tok.refresh_token) updates.refresh_token = encrypt(tok.refresh_token);

  await supabase.from('spotify_accounts').update(updates).eq('user_id', userId);
  return tok.access_token;
}

export default handle(async (req: VercelRequest, res: VercelResponse) => {
  const path = qs(req.query.path).replace(/^\/+/, '');
  const method = req.method?.toUpperCase();
  const redirectUri = getRedirectUri(req);
  const origin = originOf(req);

  // 1. Iniciar login Spotify (GET /api/spotify?path=login&token=...)
  if (path === 'login') {
    const userId = await requireUser(req);
    const verifier = b64url(crypto.randomBytes(64));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(16));

    const supabase = db();
    await supabase.from('spotify_oauth_states').upsert({
      state,
      user_id: userId,
      verifier,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });

    const params = new URLSearchParams({
      client_id: process.env.SPOTIFY_CLIENT_ID || '',
      response_type: 'code',
      redirect_uri: redirectUri,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
      scope: SCOPES,
    });

    return res.redirect(302, `${ACCOUNTS}/authorize?${params}`);
  }

  // 2. Callback OAuth (GET /api/spotify?path=callback&code=...&state=...)
  if (path === 'callback') {
    const code = qs(req.query.code);
    const state = qs(req.query.state);
    const errorParam = qs(req.query.error);

    if (errorParam || !code || !state) {
      return res.redirect(302, `${origin}/settings?spotify=error`);
    }

    const supabase = db();
    const { data: st, error: stErr } = await supabase
      .from('spotify_oauth_states')
      .select('*')
      .eq('state', state)
      .maybeSingle();

    if (stErr || !st || new Date(st.expires_at).getTime() < Date.now()) {
      return res.redirect(302, `${origin}/settings?spotify=expired`);
    }

    await supabase.from('spotify_oauth_states').delete().eq('state', state);

    const tok = await tokenRequest(
      {
        grant_type: 'authorization_code',
        code,
        code_verifier: st.verifier,
      },
      redirectUri
    );

    const meRes = await fetch(`${API}/me`, { headers: { Authorization: `Bearer ${tok.access_token}` } });
    const meData: any = meRes.ok ? await meRes.json() : {};

    await supabase.from('spotify_accounts').upsert({
      user_id: st.user_id,
      access_token: encrypt(tok.access_token),
      refresh_token: encrypt(tok.refresh_token || ''),
      expires_at: new Date(Date.now() + tok.expires_in * 1000).toISOString(),
      spotify_user_id: meData.id || null,
      display_name: meData.display_name || meData.id || null,
    });

    await supabase
      .from('profiles')
      .update({
        spotify_connected: true,
        spotify_display_name: meData.display_name || meData.id || 'Conectado',
      })
      .eq('id', st.user_id);

    return res.redirect(302, `${origin}/settings?spotify=connected`);
  }

  // 3. Desconectar Spotify (DELETE /api/spotify)
  if (method === 'DELETE' || path === 'disconnect') {
    const userId = await requireUser(req);
    const supabase = db();
    await supabase.from('spotify_accounts').delete().eq('user_id', userId);
    await supabase
      .from('profiles')
      .update({ spotify_connected: false, spotify_display_name: null })
      .eq('id', userId);
    return res.status(200).json({ ok: true });
  }

  // 4. Reproducción actual (GET /api/spotify?path=now-playing)
  if (path === 'now-playing') {
    const userId = await requireUser(req);
    let token: string;
    try {
      token = await getAccessToken(userId, redirectUri);
    } catch {
      return res.status(200).json({ playing: false });
    }

    const spotifyRes = await fetch(`${API}/me/player/currently-playing`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (spotifyRes.status === 204 || !spotifyRes.ok) {
      return res.status(200).json({ playing: false });
    }

    const data: any = await spotifyRes.json().catch(() => null);
    const item = data?.item;
    if (!item || data.currently_playing_type !== 'track' || !item.album) {
      return res.status(200).json({ playing: false });
    }

    const album = {
      spotifyId: item.album.id,
      title: item.album.name,
      artist: (item.album.artists || []).map((a: any) => a.name).join(', '),
      coverImage: item.album.images?.[0]?.url || '',
      mbid: null,
    };

    return res.status(200).json({
      playing: true,
      isPaused: !data.is_playing,
      track: item.name,
      artist: (item.artists || []).map((a: any) => a.name).join(', '),
      album,
      progressMs: data.progress_ms ?? 0,
      durationMs: item.duration_ms ?? 0,
    });
  }

  // 5. Escuchas recientes (GET /api/spotify?path=recent)
  if (path === 'recent') {
    const userId = await requireUser(req);
    let token: string;
    try {
      token = await getAccessToken(userId, redirectUri);
    } catch {
      return res.status(200).json({ albums: [] });
    }

    const spotifyRes = await fetch(`${API}/me/player/recently-played?limit=50`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!spotifyRes.ok) return res.status(200).json({ albums: [] });
    const data: any = await spotifyRes.json().catch(() => null);

    const albumsMap = new Map<string, any>();
    for (const it of data?.items || []) {
      const a = it.track?.album;
      if (!a?.id || albumsMap.has(a.id)) continue;
      albumsMap.set(a.id, {
        spotifyId: a.id,
        title: a.name,
        artist: (a.artists || []).map((art: any) => art.name).join(', '),
        coverImage: a.images?.[0]?.url || '',
        mbid: null,
        lastPlayedAt: it.played_at,
      });
    }

    return res.status(200).json({ albums: Array.from(albumsMap.values()) });
  }

  throw new HttpError(404, 'Ruta de Spotify no encontrada');
});
