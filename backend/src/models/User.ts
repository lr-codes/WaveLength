import mongoose, { Document, Schema, Types } from 'mongoose';
import bcrypt from 'bcryptjs';

export interface ISpotifyAuth {
  accessToken?: string; // encrypted
  refreshToken?: string; // encrypted
  expiresAt?: Date;
  spotifyUserId?: string;
  displayName?: string;
  connectedAt?: Date;
}

export interface IUser extends Document {
  _id: Types.ObjectId;
  username: string;
  email: string;
  password: string;
  bio?: string;
  profilePicture?: string;
  wantToListen: Types.ObjectId[];
  spotify?: ISpotifyAuth;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
}

const userSchema = new Schema<IUser>(
  {
    username: { type: String, required: true, unique: true, trim: true, minlength: 3, maxlength: 30 },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    password: { type: String, required: true, minlength: 6 },
    bio: { type: String, maxlength: 500 },
    profilePicture: { type: String },
    wantToListen: [{ type: Schema.Types.ObjectId, ref: 'Album' }],
    spotify: {
      accessToken: String,
      refreshToken: String,
      expiresAt: Date,
      spotifyUserId: String,
      displayName: String,
      connectedAt: Date,
    },
  },
  { timestamps: true }
);

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error: any) {
    next(error);
  }
});

userSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  return bcrypt.compare(candidatePassword, this.password);
};

export const User = mongoose.model<IUser>('User', userSchema);

/** Serialize a user for API responses (never leaks password / tokens). */
export function formatUser(user: any, opts: { includeWantToListen?: boolean; isPublic?: boolean } = {}) {
  const out: any = {
    _id: user._id,
    username: user.username,
    bio: user.bio,
    profilePicture: user.profilePicture,
    createdAt: user.createdAt,
  };
  if (!opts.isPublic) {
    out.email = user.email;
    out.spotify = {
      connected: !!user.spotify?.refreshToken,
      displayName: user.spotify?.displayName,
    };
  }
  if (opts.includeWantToListen) out.wantToListen = user.wantToListen || [];
  return out;
}