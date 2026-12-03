import express from 'express';
import { z } from 'zod';
import { auth, uid } from '../middleware/auth';
import { CustomList } from '../models/CustomList';
import { ensureAlbum } from '../services/musicbrainz';
import { ah, assertMbid, parseBody, HttpError } from '../utils/http';

const router = express.Router();

const createListSchema = z.object({
  name: z.string().min(1, 'El nombre es obligatorio').max(100),
  description: z.string().max(1000).optional(),
  isPublic: z.boolean().optional(),
});

const addAlbumSchema = z.object({
  mbid: z.string().min(1, 'El álbum es obligatorio'),
  notes: z.string().max(300).optional(),
});

// GET /api/lists - Public community lists
router.get(
  '/',
  ah(async (_req, res) => {
    const lists = await CustomList.find({ isPublic: true })
      .sort({ createdAt: -1 })
      .limit(30)
      .populate('user', 'username profilePicture')
      .populate('albums.album');
    res.json(lists);
  })
);

// GET /api/lists/me - Current user's lists
router.get(
  '/me',
  auth,
  ah(async (req, res) => {
    const lists = await CustomList.find({ user: uid(req) })
      .sort({ updatedAt: -1 })
      .populate('albums.album');
    res.json(lists);
  })
);

// POST /api/lists - Create a new custom list
router.post(
  '/',
  auth,
  ah(async (req, res) => {
    const body = parseBody(createListSchema, req.body);
    const list = await CustomList.create({
      ...body,
      user: uid(req),
      albums: [],
    });
    res.status(201).json(list);
  })
);

// GET /api/lists/:id - Get single list with albums
router.get(
  '/:id',
  ah(async (req, res) => {
    const list = await CustomList.findById(req.params.id)
      .populate('user', 'username profilePicture')
      .populate('albums.album');
    if (!list) throw new HttpError(404, 'Lista no encontrada');
    res.json(list);
  })
);

// PUT /api/lists/:id - Update list
router.put(
  '/:id',
  auth,
  ah(async (req, res) => {
    const body = parseBody(createListSchema.partial(), req.body);
    const list = await CustomList.findOneAndUpdate(
      { _id: req.params.id, user: uid(req) },
      { $set: body },
      { new: true }
    );
    if (!list) throw new HttpError(404, 'Lista no encontrada o no autorizada');
    res.json(list);
  })
);

// DELETE /api/lists/:id - Delete list
router.delete(
  '/:id',
  auth,
  ah(async (req, res) => {
    const list = await CustomList.findOneAndDelete({ _id: req.params.id, user: uid(req) });
    if (!list) throw new HttpError(404, 'Lista no encontrada o no autorizada');
    res.json({ ok: true });
  })
);

// POST /api/lists/:id/albums - Add an album to the list
router.post(
  '/:id/albums',
  auth,
  ah(async (req, res) => {
    const body = parseBody(addAlbumSchema, req.body);
    assertMbid(body.mbid);
    const album = await ensureAlbum(body.mbid);
    const list = await CustomList.findOne({ _id: req.params.id, user: uid(req) });
    if (!list) throw new HttpError(404, 'Lista no encontrada o no autorizada');

    // Avoid adding duplicate album to the same list
    const already = list.albums.some((item) => String(item.album) === String(album._id));
    if (!already) {
      list.albums.push({ album: album._id, notes: body.notes, addedAt: new Date() });
      await list.save();
    }
    const populated = await list.populate('albums.album');
    res.status(201).json(populated);
  })
);

// DELETE /api/lists/:id/albums/:albumId - Remove an album from the list
router.delete(
  '/:id/albums/:albumId',
  auth,
  ah(async (req, res) => {
    const list = await CustomList.findOne({ _id: req.params.id, user: uid(req) });
    if (!list) throw new HttpError(404, 'Lista no encontrada o no autorizada');

    list.albums = list.albums.filter(
      (item) => String(item.album) !== req.params.albumId
    );
    await list.save();
    const populated = await list.populate('albums.album');
    res.json(populated);
  })
);

export default router;
