import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

// Load environment variables before importing modules that read them
dotenv.config();

import userRoutes from './routes/users';
import albumRoutes, { searchRouter } from './routes/albums';
import diaryRoutes from './routes/diary';
import csvRoutes from './routes/csv';
import spotifyRoutes from './routes/spotify';
import customListRoutes from './routes/customLists';
import { startSuggestionPoller } from './services/spotify';
import { HttpError } from './utils/http';

export const app = express();

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
const allowed = new Set([FRONTEND_URL, FRONTEND_URL.replace('127.0.0.1', 'localhost')]);
app.use(
  cors({
    origin: (origin, cb) => {
      // In development, allow localhost, 127.0.0.1, mobile LAN IPs, or same-origin
      if (!origin || process.env.NODE_ENV !== 'production') return cb(null, true);
      return cb(null, allowed.has(origin));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

app.use('/api/users', userRoutes);
app.use('/api/search', searchRouter);
app.use('/api/albums', albumRoutes);
app.use('/api', diaryRoutes); // /api/diary..., /api/watchlist/...
app.use('/api/csv', csvRoutes);
app.use('/api/spotify', spotifyRoutes);
app.use('/api/lists', customListRoutes);

app.get('/', (_req, res) => {
  res.json({ message: 'Welcome to Wavelength API' });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ message: 'Not found' });
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message });
  if (err?.name === 'CastError') return res.status(400).json({ message: 'Invalid id' });
  if (err?.name === 'ValidationError') return res.status(400).json({ message: err.message });
  if (err?.name === 'MulterError') return res.status(400).json({ message: err.message });
  console.error(err);
  res.status(500).json({ message: 'Internal server error' });
});

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/wavelength';

if (process.env.NODE_ENV !== 'test') {
  mongoose
    .connect(MONGODB_URI)
    .then(() => {
      console.log('Connected to MongoDB');
      startSuggestionPoller();
    })
    .catch((error) => console.error('MongoDB connection error:', error));

  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
}