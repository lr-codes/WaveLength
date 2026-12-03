import { Types } from 'mongoose';
import { Album } from '../models/Album';
import { LogEntry } from '../models/LogEntry';

/**
 * Recalculate averageRating/ratingCount for an album using only the latest
 * rated entry per user (by listenedAt, then createdAt).
 */
export async function recalcAlbumRating(albumId: Types.ObjectId | string) {
  const id = typeof albumId === 'string' ? new Types.ObjectId(albumId) : albumId;
  const agg = await LogEntry.aggregate([
    { $match: { album: id, rating: { $ne: null } } },
    { $sort: { listenedAt: -1, createdAt: -1 } },
    { $group: { _id: '$user', rating: { $first: '$rating' } } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  const avg = agg[0]?.avg ?? 0;
  const count = agg[0]?.count ?? 0;
  await Album.updateOne({ _id: id }, { averageRating: Math.round(avg * 100) / 100, ratingCount: count });
}

export const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export function dayRange(d: Date) {
  const start = new Date(d);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { $gte: start, $lt: end };
}
