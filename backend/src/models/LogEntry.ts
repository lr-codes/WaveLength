import mongoose, { Document, Schema, Types } from 'mongoose';

export interface ILogEntry extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  album: Types.ObjectId;
  rating: number | null;
  review?: string;
  listenedAt: Date;
  relisten: boolean;
  liked: boolean;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const logEntrySchema = new Schema<ILogEntry>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    album: { type: Schema.Types.ObjectId, ref: 'Album', required: true, index: true },
    rating: { type: Number, default: null, min: 0.5, max: 5 },
    review: { type: String, trim: true, maxlength: 10000 },
    listenedAt: { type: Date, default: () => new Date() },
    relisten: { type: Boolean, default: false },
    liked: { type: Boolean, default: false },
    tags: { type: [String], default: [] },
  },
  { timestamps: true }
);

logEntrySchema.index({ user: 1, album: 1, listenedAt: -1 });
logEntrySchema.index({ createdAt: -1 });

export const LogEntry = mongoose.model<ILogEntry>('LogEntry', logEntrySchema);
