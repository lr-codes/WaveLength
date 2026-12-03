import express from 'express';
import { z } from 'zod';
import { auth, uid, verifyToken } from '../middleware/auth';
import { User } from '../models/User';
import { ListenSuggestion } from '../models/ListenSuggestion';
import {
  spotifyConfigured,
  frontendUrl,
  buildAuthorizeUrl,
  handleCallback,
  loadSpotifyUser,
  spotifyApi,
  mapAlbums,
  checkSuggestions,
} from '../services/spotify';
import { createLogEntry } from './diary';
import { ah, parseBody, ratingSchema, HttpError } from '../utils/http';

const router = express.Router();

router.use((_req, res, next) => {
  if (!spotifyConfigured()) return res.status(503).json({ message: 'Spotify not configured' });
  next();
});

router.get('/login', (req, res) => {
  try {
    const userId = verifyToken(String(req.query.token || ''));
    res.redirect(buildAuthorizeUrl(userId));
  } catch {
    res.status(401).json({ message: 'Please authenticate' });
  }
});

router.get('/callback', async (req, res) => {
  const { code, state, error } = req.query as Record<string, string>;
  try {
    if (error || !code || !state) throw new Error(error || 'missing code');
    await handleCallback(code, state);
    res.redirect(`${frontendUrl()}/settings?spotify=connected`);
  } catch (e: any) {
    console.warn('Spotify callback failed:', e.message);
    res.redirect(`${frontendUrl()}/settings?spotify=error`);
  }
});

router.delete(
  '/',
  auth,
  ah(async (req, res) => {
    await User.updateOne({ _id: uid(req) }, { $unset: { spotify: 1 } });
    res.json({ ok: true });
  })
);

router.get(
  '/now-playing',
  auth,
  ah(async (req, res) => {
    const user = await loadSpotifyUser(uid(req));
    const data = await spotifyApi(user, '/me/player/currently-playing');
    const item = data?.item;
    if (!item || data.currently_playing_type !== 'track' || !item.album) return res.json({ playing: false });
    const [album] = await mapAlbums([item.album], true);
    res.json({
      playing: true,
      isPaused: !data.is_playing,
      track: item.name,
      artist: (item.artists || []).map((a: any) => a.name).join(', '),
      album,
      progressMs: data.progress_ms ?? 0,
      durationMs: item.duration_ms ?? 0,
    });
  })
);

router.get(
  '/recent',
  auth,
  ah(async (req, res) => {
    const user = await loadSpotifyUser(uid(req));
    const data = await spotifyApi(user, '/me/player/recently-played?limit=50');
    const groups = new Map<string, { album: any; last: string; tracks: Set<string> }>();
    for (const it of data?.items || []) {
      const a = it.track?.album;
      if (!a?.id) continue;
      const g = groups.get(a.id) || { album: a, last: it.played_at, tracks: new Set<string>() };
      if (it.played_at > g.last) g.last = it.played_at;
      g.tracks.add(it.track.id);
      groups.set(a.id, g);
    }
    const list = [...groups.values()].sort((a, b) => b.last.localeCompare(a.last));
    const mapped = await mapAlbums(list.map((g) => g.album));
    res.json({
      albums: mapped.map((m, i) => ({ ...m, lastPlayedAt: list[i].last, tracksPlayed: list[i].tracks.size })),
    });
  })
);

router.get(
  '/top-albums',
  auth,
  ah(async (req, res) => {
    const range = String(req.query.range || 'medium_term');
    if (!['short_term', 'medium_term', 'long_term'].includes(range)) throw new HttpError(400, 'Invalid range');
    const user = await loadSpotifyUser(uid(req));
    // Spotify has no "top albums" endpoint: derive from top tracks.
    const data = await spotifyApi(user, `/me/top/tracks?limit=50&time_range=${range}`);
    const groups = new Map<string, { album: any; count: number; firstIdx: number }>();
    (data?.items || []).forEach((t: any, idx: number) => {
      const a = t.album;
      if (!a?.id) return;
      const g = groups.get(a.id) || { album: a, count: 0, firstIdx: idx };
      g.count++;
      groups.set(a.id, g);
    });
    const list = [...groups.values()].sort((a, b) => b.count - a.count || a.firstIdx - b.firstIdx);
    const mapped = await mapAlbums(list.map((g) => g.album));
    res.json({ albums: mapped.map((m, i) => ({ ...m, tracksPlayed: list[i].count })) });
  })
);

router.get(
  '/saved-albums',
  auth,
  ah(async (req, res) => {
    const user = await loadSpotifyUser(uid(req));
    const data = await spotifyApi(user, '/me/albums?limit=50');
    const albums = (data?.items || []).map((i: any) => i.album).filter(Boolean);
    res.json({ albums: await mapAlbums(albums) });
  })
);

router.get(
  '/suggestions',
  auth,
  ah(async (req, res) => {
    const user = await loadSpotifyUser(uid(req));
    try {
      await checkSuggestions(user);
    } catch (e: any) {
      console.warn('On-demand suggestion check failed:', e.message);
    }
    const suggestions = await ListenSuggestion.find({ user: user._id, status: 'pending' })
      .sort({ detectedAt: -1 })
      .select('album percentListened detectedAt')
      .lean();
    res.json({ suggestions });
  })
);

router.post(
  '/suggestions/:id/dismiss',
  auth,
  ah(async (req, res) => {
    const r = await ListenSuggestion.updateOne({ _id: req.params.id, user: uid(req) }, { status: 'dismissed' });
    if (!r.matchedCount) throw new HttpError(404, 'Suggestion not found');
    res.json({ ok: true });
  })
);

router.post(
  '/suggestions/:id/accept',
  auth,
  ah(async (req, res) => {
    const body = parseBody(
      z.object({ rating: ratingSchema.nullable().optional(), review: z.string().max(10000).optional() }),
      req.body || {}
    );
    const s = await ListenSuggestion.findOne({ _id: req.params.id, user: uid(req) });
    if (!s) throw new HttpError(404, 'Suggestion not found');
    if (!s.album.mbid) throw new HttpError(422, 'Could not match this album to MusicBrainz; log it manually');
    const entry = await createLogEntry(uid(req), {
      mbid: s.album.mbid,
      rating: body.rating ?? null,
      review: body.review,
      listenedAt: s.detectedAt,
    });
    s.status = 'accepted';
    await s.save();
    res.status(201).json(entry);
  })
);

export default router;
