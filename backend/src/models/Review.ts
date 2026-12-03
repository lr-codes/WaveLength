import mongoose, { Document, Schema } from 'mongoose';
import { IUser } from './User';
import { IAlbum } from './Album';

export interface IReview extends Document {
  user: IUser['_id'];
  album: IAlbum['_id'];
  rating: number;
  content: string;
  likes: number;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<IReview>({
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  album: {
    type: Schema.Types.ObjectId,
    ref: 'Album',
    required: true
  },
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5
  },
  content: {
    type: String,
    required: true,
    trim: true,
    maxlength: 1000
  },
  likes: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

// Compound index to ensure one review per user per album
reviewSchema.index({ user: 1, album: 1 }, { unique: true });

// Update album's average rating and total reviews when a review is created/updated/deleted
reviewSchema.post('save', async function() {
  const Album = mongoose.model('Album');
  const album = await Album.findById(this.album);
  if (album) {
    const reviews = await mongoose.model('Review').find({ album: this.album });
    const totalRating = reviews.reduce((sum, review) => sum + review.rating, 0);
    album.averageRating = totalRating / reviews.length;
    album.totalReviews = reviews.length;
    await album.save();
  }
});

export const Review = mongoose.model<IReview>('Review', reviewSchema);