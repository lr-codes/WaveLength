import mongoose, { Schema, Types } from 'mongoose';

/** Pending "you listened to most of this album" suggestion derived from Spotify history. */
export interface IListenSuggestion {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  album: { spotifyId: string; title: string; artist: string; coverImage?: string; mbid: string | null };
  percentListened: number;
  detectedAt: Date;
  dayKey: string; // YYYY-MM-DD of detection window end, for dedupe
  status: 'pending' | 'dismissed' | 'accepted';
}

const schema = new Schema<IListenSuggestion>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    album: {
      spotifyId: { type: String, required: true },
      title: String,
      artist: String,
      coverImage: String,
      mbid: { type: String, default: null },
    },
    percentListened: Number,
    detectedAt: Date,
    dayKey: String,
    status: { type: String, enum: ['pending', 'dismissed', 'accepted'], default: 'pending' },
  },
  { timestamps: true }
);

schema.index({ user: 1, 'album.spotifyId': 1, dayKey: 1 }, { unique: true });

export const ListenSuggestion = mongoose.model<IListenSuggestion>('ListenSuggestion', schema);

/** Cache: Spotify album id -> MusicBrainz release-group mbid (null = no match found). */
const mapSchema = new Schema(
  {
    spotifyId: { type: String, required: true, unique: true },
    mbid: { type: String, default: null },
    totalTracks: Number,
  },
  { timestamps: true }
);
export const SpotifyAlbumMap = mongoose.model<{ spotifyId: string; mbid: string | null; totalTracks?: number }>(
  'SpotifyAlbumMap',
  mapSchema
);

/** Cache for MusicBrainz search responses. */
const searchCacheSchema = new Schema({
  key: { type: String, required: true, unique: true },
  results: Schema.Types.Mixed,
  createdAt: { type: Date, default: () => new Date(), expires: 60 * 60 * 24 },
});
export const SearchCache = mongoose.model<{ key: string; results: any; createdAt: Date }>(
  'SearchCache',
  searchCacheSchema
);
