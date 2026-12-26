import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'node:crypto';
import { route, HttpError, originOf, qs } from './_lib/http.js';
import { db, requireUser } from './_lib/supabase.js';
import { encrypt, decrypt } from './_lib/crypto.js';
import { fetchAlbumDetails, searchDeezer, searchItunes } from './_lib/music.js';
import { sendPushToUser } from './_lib/push.js';

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPES = [
  'user-read-currently-playing',
  'user-read-playback-state',
  'user-read-recently-played',
  'user-top-read',
  'user-library-read',
].join(' ');

// Regla de detección: 70% del álbum con ±5% de margen de error → umbral mínimo 65%
const LISTEN_TARGET_RATIO = 0.7;
const LISTEN_MARGIN_RATIO = 0.05;
const LISTEN_MIN_RATIO = LISTEN_TARGET_RATIO - LISTEN_MARGIN_RATIO; // 0.65
// Ventana acumulada de 14 días apoyada en public.spotify_track_plays (supera el límite de 50 canciones de Spotify)
const WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');

const normalizeArtistKey = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function isSpotifyConfigured() {
  return Boolean(process.env.SPOTIFY_CLIENT_ID);
}

function getRedirectUri(req: VercelRequest) {
  if (process.env.SPOTIFY_REDIRECT_URI) return process.env.SPOTIFY_REDIRECT_URI;
  return `${originOf(req)}/api/spotify/callback`;
}

async function tokenRequest(body: Record<string, string>, redirectUri: string) {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId) throw new HttpError(503, 'Spotify no está configurado en el servidor');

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

async function spotifyFetch(token: string, endpoint: string): Promise<any> {
  const res = await fetch(`${API}${endpoint}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 204) return null;
  if (res.status === 401) throw new HttpError(401, 'La sesión de Spotify caducó. Vuelve a conectarlo en Ajustes.');
  if (!res.ok) throw new HttpError(502, `Error de la API de Spotify (${res.status})`);
  return res.json();
}

function cleanAlbumTitle(title: string) {
  return (
    title
      .replace(/\s*[-([\s]*(remaster(ed)?|deluxe|expanded|anniversary|special|bonus|explicit|clean).*$/i, '')
      .trim() || title
  );
}

/** Resuelve un álbum de Spotify a un ID del catálogo público (iTunes / Deezer) con caché en Supabase. */
async function resolveCatalogId(spAlbum: any): Promise<string | null> {
  const spotifyId = spAlbum?.id;
  if (!spotifyId) return null;

  const supabase = db();
  const { data: hit } = await supabase
    .from('spotify_album_map')
    .select('mbid')
    .eq('spotify_id', spotifyId)
    .maybeSingle();

  if (hit && hit.mbid) return hit.mbid;

  const artist = spAlbum.artists?.[0]?.name || '';
  const title = cleanAlbumTitle(spAlbum.name || '');
  if (!title) return null;

  const targetTitle = norm(title);
  const targetArtist = norm(artist);

  let resolved: string | null = null;
  try {
    const query = `${artist} ${title}`.trim();
    const [itunesMatches, deezerMatches] = await Promise.all([
      searchItunes(query, 10),
      searchDeezer(query, 10),
    ]);

    const titleMatches = (mTitle: string) => {
      const nt = norm(cleanAlbumTitle(mTitle));
      return nt === targetTitle || (targetTitle.length >= 3 && (nt.includes(targetTitle) || targetTitle.includes(nt)));
    };
    const artistMatches = (mArtist: string) => {
      if (!targetArtist) return true;
      const na = norm(mArtist);
      return na === targetArtist || na.includes(targetArtist) || targetArtist.includes(na);
    };

    const allCandidates = [...itunesMatches, ...deezerMatches];
    const best =
      allCandidates.find((m) => norm(cleanAlbumTitle(m.title)) === targetTitle && artistMatches(m.artist)) ||
      allCandidates.find((m) => titleMatches(m.title) && artistMatches(m.artist)) ||
      allCandidates.find((m) => norm(cleanAlbumTitle(m.title)) === targetTitle);

    if (best) {
      resolved = best.mbid;
    }
  } catch {
    return null;
  }

  await supabase
    .from('spotify_album_map')
    .upsert(
      {
        spotify_id: spotifyId,
        mbid: resolved,
        total_tracks: spAlbum.total_tracks || null,
      },
      { onConflict: 'spotify_id' }
    )
    .then(() => undefined);

  return resolved;
}

async function mapSpotifyAlbums(spAlbums: any[], maxResolve = 6) {
  const supabase = db();
  const ids = spAlbums.map((a) => a.id).filter(Boolean);
  const byId = new Map<string, string | null>();

  if (ids.length > 0) {
    const { data: cached } = await supabase
      .from('spotify_album_map')
      .select('spotify_id, mbid')
      .in('spotify_id', ids);
    for (const row of cached || []) {
      byId.set(row.spotify_id, row.mbid);
    }
  }

  let resolvedCount = 0;
  const out = [];

  for (const a of spAlbums) {
    let mbid: string | null = byId.has(a.id) ? byId.get(a.id) ?? null : null;
    if (!byId.has(a.id) && resolvedCount < maxResolve) {
      resolvedCount += 1;
      mbid = await resolveCatalogId(a);
    }
    out.push({
      spotifyId: a.id,
      title: a.name,
      artist: (a.artists || []).map((x: any) => x.name).join(', '),
      coverImage: a.images?.[0]?.url || '',
      mbid,
      totalTracks: a.total_tracks || undefined,
    });
  }

  return out;
}

/** Garantiza que un álbum (resuelto o directamente desde Spotify) exista en public.albums y devuelve su row. */
async function ensureAlbumRowFromSpotify(albumMeta: {
  spotifyId: string;
  mbid: string | null;
  title: string;
  artist: string;
  coverImage?: string;
}) {
  const supabase = db();

  // 1. Si tenemos ID del catálogo público, cargar detalles reales y guardar
  if (albumMeta.mbid) {
    const { data: existing } = await supabase.from('albums').select('*').eq('mbid', albumMeta.mbid).maybeSingle();
    if (existing) return existing;

    try {
      const details = await fetchAlbumDetails(albumMeta.mbid);
      const { data: upserted } = await supabase
        .from('albums')
        .upsert(
          {
            ...details,
            spotify_id: albumMeta.spotifyId,
          },
          { onConflict: 'mbid' }
        )
        .select('*')
        .single();
      if (upserted) return upserted;
    } catch {
      // Fallback a los metadatos de Spotify
    }
  }

  // 2. Fallback por spotify_id o mbid sintético `spotify-<id>`
  const fallbackMbid = albumMeta.mbid || `spotify-${albumMeta.spotifyId}`;
  const { data: upserted, error } = await supabase
    .from('albums')
    .upsert(
      {
        mbid: fallbackMbid,
        title: albumMeta.title,
        artist: albumMeta.artist,
        cover_image: albumMeta.coverImage || '',
        primary_type: 'Album',
        spotify_id: albumMeta.spotifyId,
      },
      { onConflict: 'mbid' }
    )
    .select('*')
    .single();

  if (error || !upserted) throw new HttpError(500, 'No se pudo guardar el álbum');
  return upserted;
}

function dayKeyUtc(d: Date) {
  return d.toISOString().slice(0, 10);
}

/**
 * Persiste en public.spotify_track_plays las pistas recientes de Spotify (deduplicadas por user_id + track_id + played_at).
 * Permite superar el límite de 50 canciones de recently-played y alimentar el Top Global por Artista.
 */
async function recordTrackPlays(userId: string, recentItems: any[]): Promise<void> {
  if (!Array.isArray(recentItems) || recentItems.length === 0) return;

  const rows: any[] = [];
  const seenKeys = new Set<string>();

  for (const it of recentItems) {
    const track = it?.track;
    const album = track?.album;
    const playedAt = it?.played_at;
    if (!track?.id || !album?.id || !playedAt) continue;

    const dedupeKey = `${track.id}::${playedAt}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const primaryArtist = track.artists?.[0] || album.artists?.[0];
    const artistName = String(primaryArtist?.name || '').trim();
    const artistKey = normalizeArtistKey(artistName);
    if (!artistName || !artistKey) continue;

    rows.push({
      user_id: userId,
      track_id: String(track.id),
      album_id: String(album.id),
      album_title: String(album.name || '').slice(0, 260),
      album_total_tracks: Number(album.total_tracks) > 0 ? Number(album.total_tracks) : null,
      album_cover: album.images?.[0]?.url || null,
      artist_name: artistName.slice(0, 200),
      artist_key: artistKey.slice(0, 200),
      artist_spotify_id: primaryArtist?.id ? String(primaryArtist.id) : null,
      played_at: new Date(playedAt).toISOString(),
      duration_ms: Number(track.duration_ms) > 0 ? Math.round(Number(track.duration_ms)) : null,
    });
  }

  if (rows.length === 0) return;

  try {
    const supabase = db();
    await supabase
      .from('spotify_track_plays')
      .upsert(rows, { onConflict: 'user_id,track_id,played_at', ignoreDuplicates: true });
  } catch {
    // Si aún no se ha ejecutado la migración 0012_spotify_track_plays.sql, seguir sin romper nada
  }
}

/**
 * Analiza las escuchas acumuladas en Supabase (últimos 14 días) + recientes + canción actual
 * y crea sugerencias cuando el usuario escucha >= 65% (70% con ±5% de margen) de un álbum.
 */
async function detectAlbumSuggestions(userId: string, token: string): Promise<number> {
  const supabase = db();
  let newlyCreated = 0;

  const [recentData, currentData] = await Promise.all([
    spotifyFetch(token, '/me/player/recently-played?limit=50').catch(() => null),
    spotifyFetch(token, '/me/player/currently-playing').catch(() => null),
  ]);

  const recentItems: any[] = recentData?.items || [];
  await recordTrackPlays(userId, recentItems);

  const windowStartIso = new Date(Date.now() - WINDOW_MS).toISOString();

  // Cargar historial acumulado de pistas de los últimos 14 días desde Supabase (> 50 canciones)
  let persistedPlays: any[] = [];
  try {
    const { data: dbPlays } = await supabase
      .from('spotify_track_plays')
      .select('track_id, album_id, album_title, album_total_tracks, album_cover, artist_name, played_at')
      .eq('user_id', userId)
      .gte('played_at', windowStartIso)
      .order('played_at', { ascending: false })
      .limit(2000);
    persistedPlays = dbPlays || [];
  } catch {
    persistedPlays = [];
  }

  const byAlbum = new Map<string, { album: any; plays: { trackId: string; at: number }[] }>();

  const pushPlay = (albumObj: any, trackId: string, atMs: number) => {
    if (!albumObj?.id || !trackId || !Number.isFinite(atMs)) return;
    let bucket = byAlbum.get(albumObj.id);
    if (!bucket) {
      bucket = { album: albumObj, plays: [] };
      byAlbum.set(albumObj.id, bucket);
    } else if (!bucket.album.images?.length && albumObj.images?.length) {
      bucket.album = albumObj;
    }
    bucket.plays.push({ trackId, at: atMs });
  };

  // 1. Pistas recién devueltas por Spotify (tienen metadatos completos del álbum)
  for (const it of recentItems) {
    const album = it.track?.album;
    if (!album?.id || !it.track?.id) continue;
    pushPlay(album, it.track.id, new Date(it.played_at).getTime());
  }

  // 2. Pistas acumuladas en Supabase (cubre escuchas repartidas en varios días y > 50 canciones)
  for (const row of persistedPlays) {
    if (!row.album_id || !row.track_id) continue;
    const syntheticAlbum = {
      id: row.album_id,
      name: row.album_title || '',
      total_tracks: row.album_total_tracks || 0,
      images: row.album_cover ? [{ url: row.album_cover }] : [],
      artists: row.artist_name ? [{ name: row.artist_name }] : [],
    };
    pushPlay(syntheticAlbum, row.track_id, new Date(row.played_at).getTime());
  }

  // 3. Incluir también la pista que está sonando ahora si lleva más de 30s
  if (
    currentData?.currently_playing_type === 'track' &&
    currentData.item?.id &&
    currentData.item?.album?.id &&
    (currentData.progress_ms ?? 0) >= 30_000
  ) {
    pushPlay(currentData.item.album, currentData.item.id, Date.now());
  }

  // Cargar watchlist actual del usuario para no sugerir discos que ya tiene en "Escuchar más tarde"
  const { data: userWatchlist } = await supabase
    .from('watchlist')
    .select('albums(mbid, spotify_id)')
    .eq('user_id', userId);
  const watchlistMbids = new Set<string>();
  const watchlistSpotifyIds = new Set<string>();
  for (const w of userWatchlist || []) {
    const a: any = (w as any).albums;
    if (a?.mbid) watchlistMbids.add(a.mbid);
    if (a?.spotify_id) watchlistSpotifyIds.add(a.spotify_id);
  }

  for (const { album, plays } of byAlbum.values()) {
    const total = Number(album.total_tracks || 0);
    // Ignorar singles de 1-2 canciones; requerir mínimo 3 pistas para considerarlo álbum/EP
    if (total < 3) continue;
    if (watchlistSpotifyIds.has(album.id)) continue;

    plays.sort((a, b) => a.at - b.at);
    let bestUnique = 0;
    let bestEnd = 0;

    for (let i = 0; i < plays.length; i++) {
      const set = new Set<string>();
      for (let j = i; j < plays.length && plays[j].at - plays[i].at <= WINDOW_MS; j++) {
        set.add(plays[j].trackId);
        if (set.size > bestUnique) {
          bestUnique = set.size;
          bestEnd = plays[j].at;
        }
      }
    }

    const ratio = bestUnique / total;
    // 70% con ±5% de margen de error → >= 65% (ej: 67% en un álbum de 6, 9 o 12 canciones)
    if (ratio < LISTEN_MIN_RATIO) continue;

    const detectedAt = new Date(bestEnd || Date.now());
    const dKey = dayKeyUtc(detectedAt);

    // ¿Ya existe una sugerencia reciente (últimos 14 días) para este álbum (pendiente, aceptada o descartada)?
    const { data: existingSug } = await supabase
      .from('listen_suggestions')
      .select('id')
      .eq('user_id', userId)
      .eq('spotify_id', album.id)
      .gte('detected_at', windowStartIso)
      .limit(1)
      .maybeSingle();
    if (existingSug) continue;

    const [mapped] = await mapSpotifyAlbums([album], 1);
    if (mapped.mbid && watchlistMbids.has(mapped.mbid)) continue;

    // ¿Ya lo registró recientemente (en los últimos 14 días) en su diario?
    if (mapped.mbid) {
      const { data: dbAlbum } = await supabase.from('albums').select('id').eq('mbid', mapped.mbid).maybeSingle();
      if (dbAlbum) {
        const { data: loggedRecently } = await supabase
          .from('log_entries')
          .select('id')
          .eq('user_id', userId)
          .eq('album_id', dbAlbum.id)
          .gte('listened_at', windowStartIso)
          .limit(1)
          .maybeSingle();
        if (loggedRecently) continue;
      }
    }

    const percentListened = Math.round(Math.min(1, ratio) * 100);
    const { data: inserted } = await supabase
      .from('listen_suggestions')
      .upsert(
        {
          user_id: userId,
          spotify_id: album.id,
          album: {
            ...mapped,
            tracksPlayed: bestUnique,
            totalTracks: total,
          },
          percent_listened: percentListened,
          detected_at: detectedAt.toISOString(),
          day_key: dKey,
          status: 'pending',
        },
        { onConflict: 'user_id,spotify_id,day_key', ignoreDuplicates: true }
      )
      .select('id');

    if (inserted && inserted.length > 0) {
      newlyCreated += 1;
      await sendPushToUser(userId, {
        title: `🎧 Has escuchado el ${percentListened}% de un álbum`,
        body: `${mapped.title} — ${mapped.artist}. Tócalo para valorarlo o guardarlo en Por escuchar.`,
        image: mapped.coverImage || undefined,
        url: mapped.mbid ? `/album/${encodeURIComponent(mapped.mbid)}` : '/',
        tag: `spotify-${album.id}-${dKey}`,
      }).catch(() => undefined);
    }
  }
  return newlyCreated;
}

/** Usado por el cron de /api/push?action=cron para detectar álbumes >= 65% en segundo plano. */
export async function checkSpotifySuggestionsForUser(userId: string): Promise<number> {
  if (!isSpotifyConfigured()) return 0;
  const redirectUri = process.env.SPOTIFY_REDIRECT_URI || 'https://wave-length-five.vercel.app/api/spotify/callback';
  const token = await getAccessToken(userId, redirectUri);
  return detectAlbumSuggestions(userId, token);
}

export default route(async (req: VercelRequest, res: VercelResponse) => {
  const path = qs(req.query.path).replace(/^\/+/, '');
  const method = (req.method || 'GET').toUpperCase();
  const redirectUri = getRedirectUri(req);
  const origin = originOf(req);

  // 0. Estado de configuración de Spotify (GET /api/spotify/status)
  if (path === 'status') {
    return res.status(200).json({
      configured: isSpotifyConfigured(),
      redirectUri,
    });
  }

  // 1. Iniciar login Spotify OAuth PKCE (GET /api/spotify/login?token=...)
  if (path === 'login') {
    if (!isSpotifyConfigured()) {
      return res.redirect(302, `${origin}/settings?spotify=not_configured`);
    }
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
      client_id: process.env.SPOTIFY_CLIENT_ID!,
      response_type: 'code',
      redirect_uri: redirectUri,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
      scope: SCOPES,
    });

    return res.redirect(302, `${ACCOUNTS}/authorize?${params}`);
  }

  // 2. Callback OAuth (GET /api/spotify/callback?code=...&state=...)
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

  // 4. Reproducción actual (GET /api/spotify/now-playing)
  if (path === 'now-playing') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const userId = await requireUser(req);
    let token: string;
    try {
      token = await getAccessToken(userId, redirectUri);
    } catch {
      return res.status(200).json({ playing: false });
    }

    const data = await spotifyFetch(token, '/me/player/currently-playing').catch(() => null);
    const item = data?.item;
    if (!item || data.currently_playing_type !== 'track' || !item.album) {
      return res.status(200).json({ playing: false });
    }

    const [mappedArr, tracksData] = await Promise.all([
      mapSpotifyAlbums([item.album], 1),
      spotifyFetch(token, `/albums/${encodeURIComponent(item.album.id)}/tracks?limit=50`).catch(() => null),
    ]);
    const album = {
      ...mappedArr[0],
      tracks: (tracksData?.items || []).map((t: any, idx: number) => ({
        position: t.track_number || idx + 1,
        title: t.name,
        length: t.duration_ms ?? undefined,
      })),
    };

    return res.status(200).json({
      playing: true,
      isPaused: !data.is_playing,
      track: item.name,
      trackNumber: item.track_number ?? 1,
      artist: (item.artists || []).map((a: any) => a.name).join(', '),
      album,
      progressMs: data.progress_ms ?? 0,
      durationMs: item.duration_ms ?? 0,
    });
  }

  // 4b. Reproducción pública en directo de cualquier usuario (si tiene show_live_spotify = true)
  // GET /api/spotify/live?username=...
  if (path === 'live') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const username = qs(req.query.username).trim();
    if (!username) return res.status(200).json({ playing: false });

    const supabase = db();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, spotify_connected, show_live_spotify')
      .ilike('username', username)
      .maybeSingle();

    // Si show_live_spotify es explícitamente false o no tiene Spotify conectado, no exponer nada
    if (!profile || !profile.spotify_connected || profile.show_live_spotify === false) {
      return res.status(200).json({ playing: false });
    }

    let token: string;
    try {
      token = await getAccessToken(profile.id, redirectUri);
    } catch {
      return res.status(200).json({ playing: false });
    }

    const data = await spotifyFetch(token, '/me/player/currently-playing').catch(() => null);
    const item = data?.item;
    if (!item || data.currently_playing_type !== 'track' || !item.album) {
      return res.status(200).json({ playing: false });
    }

    const [album] = await mapSpotifyAlbums([item.album], 1);
    return res.status(200).json({
      playing: true,
      isPaused: !data.is_playing,
      track: item.name,
      trackNumber: item.track_number ?? 1,
      artist: (item.artists || []).map((a: any) => a.name).join(', '),
      album,
      progressMs: data.progress_ms ?? 0,
      durationMs: item.duration_ms ?? 0,
    });
  }

  // 5. Escuchas recientes (GET /api/spotify/recent)
  if (path === 'recent') {
    const userId = await requireUser(req);
    let token: string;
    try {
      token = await getAccessToken(userId, redirectUri);
    } catch {
      return res.status(200).json({ albums: [] });
    }

    const data = await spotifyFetch(token, '/me/player/recently-played?limit=50').catch(() => null);
    await recordTrackPlays(userId, data?.items || []);
    const groups = new Map<string, { album: any; last: string; tracks: Set<string> }>();

    for (const it of data?.items || []) {
      const a = it.track?.album;
      if (!a?.id) continue;
      const g = groups.get(a.id) || { album: a, last: it.played_at, tracks: new Set<string>() };
      if (it.played_at > g.last) g.last = it.played_at;
      if (it.track?.id) g.tracks.add(it.track.id);
      groups.set(a.id, g);
    }

    const list = [...groups.values()].sort((a, b) => b.last.localeCompare(a.last));
    const mapped = await mapSpotifyAlbums(
      list.map((g) => g.album),
      8
    );

    return res.status(200).json({
      albums: mapped.map((m, i) => ({
        ...m,
        lastPlayedAt: list[i].last,
        tracksPlayed: list[i].tracks.size,
      })),
    });
  }

  // 6. Top álbumes (GET /api/spotify/top-albums?range=short_term|medium_term|long_term)
  if (path === 'top-albums') {
    const userId = await requireUser(req);
    const range = qs(req.query.range) || 'medium_term';
    if (!['short_term', 'medium_term', 'long_term'].includes(range)) {
      throw new HttpError(400, 'Rango de tiempo no válido');
    }
    const token = await getAccessToken(userId, redirectUri);
    const data = await spotifyFetch(token, `/me/top/tracks?limit=50&time_range=${range}`);

    const groups = new Map<string, { album: any; count: number; firstIdx: number }>();
    (data?.items || []).forEach((t: any, idx: number) => {
      const a = t.album;
      if (!a?.id) return;
      const g = groups.get(a.id) || { album: a, count: 0, firstIdx: idx };
      g.count += 1;
      groups.set(a.id, g);
    });

    const list = [...groups.values()].sort((a, b) => b.count - a.count || a.firstIdx - b.firstIdx);
    const mapped = await mapSpotifyAlbums(
      list.map((g) => g.album),
      8
    );
    return res.status(200).json({
      albums: mapped.map((m, i) => ({ ...m, tracksPlayed: list[i].count })),
    });
  }

  // 7. Álbumes guardados en biblioteca de Spotify (GET /api/spotify/saved-albums)
  if (path === 'saved-albums') {
    const userId = await requireUser(req);
    const token = await getAccessToken(userId, redirectUri);
    const data = await spotifyFetch(token, '/me/albums?limit=50');
    const spAlbums = (data?.items || []).map((i: any) => i.album).filter(Boolean);
    const mapped = await mapSpotifyAlbums(spAlbums, 8);
    return res.status(200).json({ albums: mapped });
  }

  // 8. Sugerencias basadas en 70% ± 5% de escucha (GET /api/spotify/suggestions)
  if (path === 'suggestions' && method === 'GET') {
    const userId = await requireUser(req);
    let token: string;
    try {
      token = await getAccessToken(userId, redirectUri);
    } catch {
      return res.status(200).json({ suggestions: [] });
    }

    try {
      await detectAlbumSuggestions(userId, token);
    } catch (err) {
      console.warn('Error detectando sugerencias de Spotify:', err);
    }

    const supabase = db();
    const { data: rows } = await supabase
      .from('listen_suggestions')
      .select('id, album, percent_listened, detected_at')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .order('detected_at', { ascending: false })
      .limit(15);

    const suggestions = (rows || []).map((r: any) => ({
      _id: r.id,
      album: r.album,
      percentListened: r.percent_listened,
      detectedAt: r.detected_at,
    }));

    return res.status(200).json({ suggestions });
  }

  // 9. Acciones sobre una sugerencia: dismiss | watchlist | accept
  const sugMatch = path.match(/^suggestions\/([^/]+)\/(dismiss|watchlist|accept)$/);
  if (sugMatch && method === 'POST') {
    const [, sugId, action] = sugMatch;
    const userId = await requireUser(req);
    const supabase = db();

    const { data: s, error: sErr } = await supabase
      .from('listen_suggestions')
      .select('*')
      .eq('id', sugId)
      .eq('user_id', userId)
      .maybeSingle();

    if (sErr || !s) throw new HttpError(404, 'Sugerencia no encontrada');

    if (action === 'dismiss') {
      await supabase
        .from('listen_suggestions')
        .update({ status: 'dismissed' })
        .eq('id', sugId)
        .eq('user_id', userId);
      return res.status(200).json({ ok: true });
    }

    if (action === 'watchlist') {
      const albumRow = await ensureAlbumRowFromSpotify(s.album);
      await supabase.from('watchlist').upsert(
        {
          user_id: userId,
          album_id: albumRow.id,
        },
        { onConflict: 'user_id,album_id' }
      );
      await supabase
        .from('listen_suggestions')
        .update({ status: 'accepted' })
        .eq('id', sugId)
        .eq('user_id', userId);

      return res.status(200).json({ ok: true, wantToListen: true, mbid: albumRow.mbid });
    }

    if (action === 'accept') {
      const body = (req.body || {}) as { rating?: number | null; review?: string };
      const albumRow = await ensureAlbumRowFromSpotify(s.album);
      const { data: entry, error: entryErr } = await supabase
        .from('log_entries')
        .insert({
          user_id: userId,
          album_id: albumRow.id,
          rating: body.rating !== undefined ? body.rating : null,
          review: body.review || null,
          listened_at: s.detected_at || new Date().toISOString(),
        })
        .select('*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(*)')
        .single();

      if (entryErr || !entry) throw new HttpError(500, 'No se pudo registrar la escucha');

      await supabase
        .from('listen_suggestions')
        .update({ status: 'accepted' })
        .eq('id', sugId)
        .eq('user_id', userId);

      return res.status(201).json({
        _id: entry.id,
        user: {
          _id: entry.user?.id || userId,
          username: entry.user?.username || 'usuario',
          profilePicture: entry.user?.profile_picture,
        },
        album: {
          _id: albumRow.id,
          mbid: albumRow.mbid,
          title: albumRow.title,
          artist: albumRow.artist,
          coverImage: albumRow.cover_image,
          genres: albumRow.genres || [],
          averageRating: Number(albumRow.average_rating || 0),
          ratingCount: Number(albumRow.rating_count || 0),
        },
        rating: entry.rating !== null ? Number(entry.rating) : null,
        review: entry.review || undefined,
        listenedAt: entry.listened_at,
        relisten: Boolean(entry.relisten),
        liked: Boolean(entry.liked),
        tags: entry.tags || [],
        createdAt: entry.created_at,
      });
    }
  }

  throw new HttpError(404, 'Ruta de Spotify no encontrada');
});
