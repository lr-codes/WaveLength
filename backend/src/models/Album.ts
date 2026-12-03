import mongoose, { Document, Schema, Types } from 'mongoose';

export interface ITrack {
  position: number;
  title: string;
  length?: number;
}

export interface IAlbum extends Document {
  _id: Types.ObjectId;
  mbid: string;
  title: string;
  artist: string;
  artistMbid?: string;
  releaseDate?: string;
  primaryType?: string;
  secondaryTypes?: string[];
  coverImage?: string;
  genres: string[];
  tracks?: ITrack[];
  spotifyId?: string;
  averageRating: number;
  ratingCount: number;
  detailsFetchedAt?: Date;
}

const albumSchema = new Schema<IAlbum>(
  {
    mbid: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true },
    artist: { type: String, required: true, trim: true },
    artistMbid: String,
    releaseDate: String,
    primaryType: String,
    secondaryTypes: [String],
    coverImage: String,
    genres: { type: [String], default: [] },
    tracks: [{ _id: false, position: Number, title: String, length: Number }],
    spotifyId: { type: String, index: true },
    averageRating: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    detailsFetchedAt: Date,
  },
  { timestamps: true }
);

albumSchema.index({ title: 'text', artist: 'text' });

albumSchema.set('toJSON', {
  transform: (_doc, ret: any) => {
    delete ret.detailsFetchedAt;
    delete ret.__v;
    return ret;
  },
});

export const Album = mongoose.model<IAlbum>('Album', albumSchema);