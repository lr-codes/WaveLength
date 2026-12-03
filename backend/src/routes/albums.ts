import express from 'express';
import { auth, uid } from '../middleware/auth';
import { Album } from '../models/Album';
import { LogEntry } from '../models/LogEntry';
import { User } from '../models/User';
import { ensureAlbum, searchReleaseGroups } from '../services/musicbrainz';
import { FEATURED_ALBUMS } from '../data/featuredAlbums';
import { ah, assertMbid, HttpError } from '../utils/http';

export const searchRouter = express.Router();

searchRouter.get(
  '/',
  ah(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    if (!q) {
      return res.json({
        results: FEATURED_ALBUMS.map((a) => ({
          mbid: a.mbid,
          title: a.title,
          artist: a.artist,
          releaseDate: a.releaseDate,
          primaryType: a.primaryType,
          coverImage: a.coverImage,
        })),
      });
    }
    res.json({ results: await searchReleaseGroups(q, page) });
  })
);

const router = express.Router();

router.get(
  '/featured',
  ah(async (_req, res) => {
    const trending = FEATURED_ALBUMS.filter((a) => a.category === 'trending');
    const classics = FEATURED_ALBUMS.filter((a) => a.category === 'classic');
    res.json({ trending, classics, all: FEATURED_ALBUMS });
  })
);

router.get(
  '/mb/:mbid',
  ah(async (req, res) => {
    assertMbid(req.params.mbid);
    res.json(await ensureAlbum(req.params.mbid));
  })
);

router.get(
  '/mb/:mbid/me',
  auth,
  ah(async (req, res) => {
    assertMbid(req.params.mbid);
    const album = await Album.findOne({ mbid: req.params.mbid });
    const user = await User.findById(uid(req), { wantToListen: 1 });
    if (!user) throw new HttpError(404, 'User not found');
    if (!album) return res.json({ rating: null, entries: [], wantToListen: false });
    const entries = await LogEntry.find({ user: user._id, album: album._id })
      .sort({ listenedAt: -1, createdAt: -1 })
      .populate('album');
    const rating = entries.find((e) => e.rating != null)?.rating ?? null;
    res.json({
      rating,
      entries,
      wantToListen: user.wantToListen.some((id) => id.toString() === album._id.toString()),
    });
  })
);

router.get(
  '/mb/:mbid/reviews',
  ah(async (req, res) => {
    assertMbid(req.params.mbid);
    const album = await Album.findOne({ mbid: req.params.mbid });
    if (!album) return res.json([]);
    const entries = await LogEntry.find({ album: album._id, review: { $exists: true, $nin: [null, ''] } })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('user', 'username profilePicture')
      .populate('album');
    res.json(entries);
  })
);

export default router;