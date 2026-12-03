import crypto from 'crypto';
import { User, IUser } from '../models/User';
import { Album } from '../models/Album';
import { LogEntry } from '../models/LogEntry';
import { ListenSuggestion, SpotifyAlbumMap } from '../models/ListenSuggestion';
import { encrypt, decrypt } from '../utils/crypto';
import { HttpError } from '../utils/http';
import { findReleaseGroup } from './musicbrainz';
import { dayKey, dayRange } from './albums';

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPES = [
  'user-read-currently-playing',
  'user-read-playback-state',
  'user-read-recently-played',
  'user-top-read',
  'user-library-read',
].join(' ');

export const spotifyConfigured = () => !!(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_REDIRECT_URI);
export const frontendUrl = () => process.env.FRONTEND_URL || 'http://127.0.0.1:5173';

// ---- PKCE state store (in memory, 10 min TTL) ----
const pending = new Map<string, { userId: string; verifier: string; exp: number }>();
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function buildAuthorizeUrl(userId: string): string {
  const now = Date.now();
  for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
  const verifier = b64url(crypto.randomBytes(64));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  pending.set(state, { userId, verifier, exp: now + 10 * 60 * 1000 });
  const params = new URLSearchParams({
    client_id: process.env.SPOTIFY_CLIENT_ID!,
    response_type: 'code',
    redirect_uri: process.env.SPOTIFY_REDIRECT_URI!,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: SCOPES,
  });
  return `${ACCOUNTS}/authorize?${params}`;
}

async function tokenRequest(body: Record<string, string>) {
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (secret) {
    headers.Authorization = 'Basic ' + Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${secret}`).toString('base64');
  }
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers,
    body: new URLSearchParams({ client_id: process.env.SPOTIFY_CLIENT_ID!, ...body }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, `Spotify token error: ${data.error_description || data.error || res.status}`);
  return data as { access_token: string; refresh_token?: string; expires_in: number };
}

export async function handleCallback(code: string, state: string) {
  const p = pending.get(state);
  pending.delete(state);
  if (!p || p.exp < Date.now()) throw new HttpError(400, 'Invalid or expired state');
  const tok = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: process.env.SPOTIFY_REDIRECT_URI!,
    code_verifier: p.verifier,
  });
  const meRes = await fetch(`${API}/me`, { headers: { Authorization: `Bearer ${tok.access_token}` } });
  const me: any = meRes.ok ? await meRes.json() : {};
  await User.updateOne(
    { _id: p.userId },
    {
      spotify: {
        accessToken: encrypt(tok.access_token),
        refreshToken: encrypt(tok.refresh_token || ''),
        expiresAt: new Date(Date.now() + tok.expires_in * 1000),
        spotifyUserId: me.id,
        displayName: me.display_name || me.id,
        connectedAt: new Date(),
      },
    }
  );
}

async function getAccessToken(user: IUser): Promise<string> {
  const s = user.spotify;
  if (!s?.refreshToken) throw new HttpError(400, 'Spotify not connected');
  if (s.accessToken && s.expiresAt && s.expiresAt.getTime() > Date.now() + 60_000) return decrypt(s.accessToken);
  const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(s.refreshToken) });
  const update: any = {
    'spotify.accessToken': encrypt(tok.access_token),
    'spotify.expiresAt': new Date(Date.now() + tok.expires_in * 1000),
  };
  if (tok.refresh_token) update['spotify.refreshToken'] = encrypt(tok.refresh_token);
  await User.updateOne({ _id: user._id }, { $set: update });
  return tok.access_token;
}

export async function spotifyApi(user: IUser, path: string): Promise<any> {
  const token = await getAccessToken(user);
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 204) return null;
  if (res.status === 401) throw new HttpError(401, 'Spotify authorization expired, reconnect Spotify');
  if (!res.ok) throw new HttpError(502, `Spotify API error ${res.status}`);
  return res.json();
}

export async function loadSpotifyUser(userId: string): Promise<IUser> {
  const user = await User.findById(userId);
  if (!user) throw new HttpError(404, 'User not found');
  if (!user.spotify?.refreshToken) throw new HttpError(400, 'Spotify not connected');
  return user;
}

// ---- Spotify album -> MusicBrainz mapping ----
export interface SpAlbum {
  spotifyId: string;
  title: string;
  artist: string;
  coverImage?: string;
  mbid: string | null;
}

const resolving = new Set<string>();

async function resolveMbid(sp: any): Promise<string | null> {
  const hit = await SpotifyAlbumMap.findOne({ spotifyId: sp.id }).lean();
  if (hit) return hit.mbid;
  let mbid: string | null = null;
  try {
    const r = await findReleaseGroup(sp.artists?.[0]?.name || '', sp.name || '');
    mbid = r?.mbid ?? null;
  } catch {
    return null; // transient error: don't cache
  }
  await SpotifyAlbumMap.updateOne(
    { spotifyId: sp.id },
    { spotifyId: sp.id, mbid, totalTracks: sp.total_tracks },
    { upsert: true }
  );
  if (mbid) await Album.updateOne({ mbid }, { spotifyId: sp.id });
  return mbid;
}

/**
 * Map a list of Spotify album objects. Cached mappings are returned immediately;
 * if `wait` is false, unknown ones resolve in the background (MusicBrainz is 1 req/s).
 */
export async function mapAlbums(spAlbums: any[], wait = false): Promise<SpAlbum[]> {
  const ids = spAlbums.map((a) => a.id);
  const cached = await SpotifyAlbumMap.find({ spotifyId: { $in: ids } }).lean();
  const byId = new Map(cached.map((c) => [c.spotifyId, c.mbid]));
  const out: SpAlbum[] = [];
  for (const a of spAlbums) {
    let mbid = byId.has(a.id) ? byId.get(a.id)! : null;
    if (!byId.has(a.id)) {
      if (wait) mbid = await resolveMbid(a);
      else if (!resolving.has(a.id)) {
        resolving.add(a.id);
        resolveMbid(a).finally(() => resolving.delete(a.id));
      }
    }
    out.push({
      spotifyId: a.id,
      title: a.name,
      artist: (a.artists || []).map((x: any) => x.name).join(', '),
      coverImage: a.images?.[0]?.url,
      mbid,
    });
  }
  return out;
}

// ---- Suggestions (75% rule) ----
const WINDOW_MS = 24 * 60 * 60 * 1000;

export async function checkSuggestions(user: IUser) {
  const data = await spotifyApi(user, '/me/player/recently-played?limit=50');
  const items: any[] = data?.items || [];
  const byAlbum = new Map<string, { album: any; plays: { trackId: string; at: number }[] }>();
  for (const it of items) {
    const album = it.track?.album;
    if (!album?.id) continue;
    if (!byAlbum.has(album.id)) byAlbum.set(album.id, { album, plays: [] });
    byAlbum.get(album.id)!.plays.push({ trackId: it.track.id, at: new Date(it.played_at).getTime() });
  }

  for (const { album, plays } of byAlbum.values()) {
    const total = album.total_tracks || 0;
    if (total < 2) continue;
    plays.sort((a, b) => a.at - b.at);
    let best = 0;
    let bestEnd = 0;
    for (let i = 0; i < plays.length; i++) {
      const set = new Set<string>();
      for (let j = i; j < plays.length && plays[j].at - plays[i].at <= WINDOW_MS; j++) {
        set.add(plays[j].trackId);
        if (set.size > best) {
          best = set.size;
          bestEnd = plays[j].at;
        }
      }
    }
    const pct = best / total;
    if (pct < 0.75) continue;

    const detectedAt = new Date(bestEnd);
    const key = dayKey(detectedAt);
    if (await ListenSuggestion.exists({ user: user._id, 'album.spotifyId': album.id, dayKey: key })) continue;

    const [mapped] = await mapAlbums([album], true);
    if (mapped.mbid) {
      const dbAlbum = await Album.findOne({ mbid: mapped.mbid });
      if (dbAlbum && (await LogEntry.exists({ user: user._id, album: dbAlbum._id, listenedAt: dayRange(detectedAt) }))) {
        continue;
      }
    }
    await ListenSuggestion.create({
      user: user._id,
      album: mapped,
      percentListened: Math.round(Math.min(1, pct) * 100),
      detectedAt,
      dayKey: key,
    }).catch(() => undefined); // ignore duplicate races
  }
}

let poller: NodeJS.Timeout | null = null;

export function startSuggestionPoller() {
  if (!spotifyConfigured()) {
    console.log('Spotify not configured: suggestion poller disabled');
    return;
  }
  if (poller) return;
  const tick = async () => {
    const users = await User.find({ 'spotify.refreshToken': { $exists: true, $ne: '' } });
    for (const u of users) {
      try {
        await checkSuggestions(u);
      } catch (e: any) {
        console.warn(`Suggestion poll failed for ${u.username}: ${e.message}`);
      }
    }
  };
  poller = setInterval(() => tick().catch(() => undefined), 10 * 60 * 1000);
  console.log('Spotify suggestion poller started (every 10 min)');
}
