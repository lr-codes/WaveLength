import mongoose, { Document, Schema, Types } from 'mongoose';

export interface ICustomListItem {
  album: Types.ObjectId;
  notes?: string;
  addedAt: Date;
}

export interface ICustomList extends Document {
  _id: Types.ObjectId;
  name: string;
  description?: string;
  isPublic: boolean;
  user: Types.ObjectId;
  albums: ICustomListItem[];
  createdAt: Date;
  updatedAt: Date;
}

const customListSchema = new Schema<ICustomList>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 1000 },
    isPublic: { type: Boolean, default: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    albums: [
      {
        _id: false,
        album: { type: Schema.Types.ObjectId, ref: 'Album', required: true },
        notes: { type: String, maxlength: 300 },
        addedAt: { type: Date, default: () => new Date() },
      },
    ],
  },
  { timestamps: true }
);

customListSchema.index({ user: 1, createdAt: -1 });

export const CustomList = mongoose.model<ICustomList>('CustomList', customListSchema);
