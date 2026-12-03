import express from 'express';
import { z } from 'zod';
import { auth, uid } from '../middleware/auth';
import { LogEntry } from '../models/LogEntry';
import { User } from '../models/User';
import { ensureAlbum } from '../services/musicbrainz';
import { recalcAlbumRating } from '../services/albums';
import { ah, assertMbid, parseBody, ratingSchema, HttpError } from '../utils/http';

const router = express.Router();

const entryFields = {
  rating: ratingSchema.nullable().optional(),
  review: z.string().max(10000).optional(),
  listenedAt: z.coerce.date().optional(),
  relisten: z.boolean().optional(),
  liked: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
};
const createSchema = z.object({ mbid: z.string(), ...entryFields });
const updateSchema = z.object(entryFields);

/** Shared by diary, CSV import and Spotify suggestion accept. */
export async function createLogEntry(userId: string, data: z.infer<typeof createSchema>) {
  assertMbid(data.mbid);
  const album = await ensureAlbum(data.mbid);
  const { mbid, ...rest } = data;
  const entry = await LogEntry.create({ ...rest, rating: rest.rating ?? null, user: userId, album: album._id });
  await recalcAlbumRating(album._id as any);
  // Logging an album removes it from want-to-listen
  await User.updateOne({ _id: userId }, { $pull: { wantToListen: album._id } });
  return entry.populate('album');
}

router.post(
  '/diary',
  auth,
  ah(async (req, res) => {
    const body = parseBody(createSchema, req.body);
    res.status(201).json(await createLogEntry(uid(req), body));
  })
);

router.put(
  '/diary/:id',
  auth,
  ah(async (req, res) => {
    const body = parseBody(updateSchema, req.body);
    const entry = await LogEntry.findOne({ _id: req.params.id, user: uid(req) });
    if (!entry) throw new HttpError(404, 'Entry not found');
    entry.set(body);
    await entry.save();
    await recalcAlbumRating(entry.album);
    res.json(await entry.populate('album'));
  })
);

router.delete(
  '/diary/:id',
  auth,
  ah(async (req, res) => {
    const entry = await LogEntry.findOneAndDelete({ _id: req.params.id, user: uid(req) });
    if (!entry) throw new HttpError(404, 'Entry not found');
    await recalcAlbumRating(entry.album);
    res.json({ ok: true });
  })
);

router.get(
  '/diary/user/:username',
  ah(async (req, res) => {
    const user = await User.findOne({ username: req.params.username });
    if (!user) throw new HttpError(404, 'User not found');
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '30'), 10) || 30));
    const [entries, total] = await Promise.all([
      LogEntry.find({ user: user._id })
        .sort({ listenedAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('album'),
      LogEntry.countDocuments({ user: user._id }),
    ]);
    res.json({ entries, total });
  })
);

router.get(
  '/diary/recent',
  ah(async (_req, res) => {
    const entries = await LogEntry.find()
      .sort({ createdAt: -1 })
      .limit(30)
      .populate('album')
      .populate('user', 'username profilePicture');
    res.json(entries);
  })
);

router.post(
  '/watchlist/:mbid',
  auth,
  ah(async (req, res) => {
    assertMbid(req.params.mbid);
    const album = await ensureAlbum(req.params.mbid, { withDetails: false }).catch(() =>
      ensureAlbum(req.params.mbid)
    );
    await User.updateOne({ _id: uid(req) }, { $addToSet: { wantToListen: album._id } });
    res.json({ wantToListen: true });
  })
);

router.delete(
  '/watchlist/:mbid',
  auth,
  ah(async (req, res) => {
    assertMbid(req.params.mbid);
    const { Album } = await import('../models/Album');
    const album = await Album.findOne({ mbid: req.params.mbid });
    if (album) await User.updateOne({ _id: uid(req) }, { $pull: { wantToListen: album._id } });
    res.json({ wantToListen: false });
  })
);

export default router;
