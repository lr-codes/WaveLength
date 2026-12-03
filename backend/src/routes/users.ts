import express from 'express';
import { z } from 'zod';
import { auth, uid, signToken } from '../middleware/auth';
import { User, formatUser } from '../models/User';
import { LogEntry } from '../models/LogEntry';
import { ah, parseBody, HttpError } from '../utils/http';

const router = express.Router();

const registerSchema = z.object({
  username: z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_.-]+$/, 'Invalid characters'),
  email: z.string().trim().email(),
  password: z.string().min(6),
});

router.post(
  '/register',
  ah(async (req, res) => {
    const body = parseBody(registerSchema, req.body);
    const exists = await User.findOne({ $or: [{ email: body.email.toLowerCase() }, { username: body.username }] });
    if (exists) throw new HttpError(400, 'User already exists');
    const user = await User.create(body);
    res.status(201).json({ token: signToken(user.id), user: formatUser(user) });
  })
);

router.post(
  '/login',
  ah(async (req, res) => {
    const body = parseBody(z.object({ email: z.string().trim(), password: z.string() }), req.body);
    const user = await User.findOne({ email: body.email.toLowerCase() });
    if (!user || !(await user.comparePassword(body.password))) throw new HttpError(401, 'Invalid credentials');
    res.json({ token: signToken(user.id), user: formatUser(user) });
  })
);

router.get(
  '/me',
  auth,
  ah(async (req, res) => {
    const user = await User.findById(uid(req)).populate('wantToListen');
    if (!user) throw new HttpError(404, 'User not found');
    res.json(formatUser(user, { includeWantToListen: true }));
  })
);

router.put(
  '/me',
  auth,
  ah(async (req, res) => {
    const body = parseBody(
      z.object({ bio: z.string().max(500).optional(), profilePicture: z.string().max(2000).optional() }),
      req.body
    );
    const user = await User.findByIdAndUpdate(uid(req), { $set: body }, { new: true }).populate('wantToListen');
    if (!user) throw new HttpError(404, 'User not found');
    res.json(formatUser(user, { includeWantToListen: true }));
  })
);

router.get(
  '/:username',
  ah(async (req, res) => {
    const user = await User.findOne({ username: req.params.username });
    if (!user) throw new HttpError(404, 'User not found');
    const entries = await LogEntry.find({ user: user._id }, { rating: 1, listenedAt: 1 }).lean();
    const distribution: Record<string, number> = {};
    for (let r = 0.5; r <= 5; r += 0.5) distribution[String(r)] = 0;
    const byYear: Record<string, number> = {};
    let sum = 0;
    let rated = 0;
    for (const e of entries) {
      if (e.rating != null) {
        distribution[String(e.rating)] = (distribution[String(e.rating)] || 0) + 1;
        sum += e.rating;
        rated++;
      }
      const y = String(new Date(e.listenedAt).getUTCFullYear());
      byYear[y] = (byYear[y] || 0) + 1;
    }
    res.json({
      user: formatUser(user, { isPublic: true }),
      stats: {
        total: entries.length,
        avgRating: rated ? Math.round((sum / rated) * 100) / 100 : 0,
        distribution,
        byYear,
      },
    });
  })
);

export default router;