export interface Track { position: number; title: string; length?: number }

export interface Album {
  _id: string;
  mbid: string;
  title: string;
  artist: string;
  artistMbid?: string;
  releaseDate?: string;
  primaryType?: string;
  secondaryTypes?: string[];
  coverImage?: string;
  genres: string[];
  tracks?: Track[];
  spotifyId?: string;
  averageRating: number;
  ratingCount: number;
  externalRating?: number;
  externalRatingCount?: number;
  externalRatingSource?: string;
}

export type ReleaseEditionType =
  | 'standard'
  | 'deluxe'
  | 'remaster'
  | 'live'
  | 'compilation'
  | 'remix'
  | 'soundtrack';

export interface SearchResult {
  mbid: string;
  title: string;
  artist: string;
  releaseDate?: string;
  originalReleaseDate?: string;
  primaryType?: string;
  secondaryTypes?: string[];
  editionType?: ReleaseEditionType;
  editionLabel?: string;
  genres?: string[];
  coverImage: string;
  fans?: number;
  averageRating?: number;
  ratingCount?: number;
  externalRating?: number;
  externalRatingCount?: number;
  externalRatingSource?: string;
  myRating?: number | null;
  listenedByMe?: boolean;
  likedByMe?: boolean;
}

export interface ArtistSearchResult {
  id: string;
  name: string;
  image: string;
  fans?: number;
  genre?: string;
  genres?: string[];
}

export interface PublicUserRef { _id: string; username: string; profilePicture?: string }

export interface LogEntry {
  _id: string;
  user: string | PublicUserRef;
  album: Album;
  rating: number | null;
  review?: string;
  listenedAt: string;
  relisten: boolean;
  liked: boolean;
  tags: string[];
  createdAt: string;
  likesCount?: number;
  likedByMe?: boolean;
}

export interface CustomListItem {
  album: Album;
  notes?: string;
  addedAt: string;
}

export interface CustomList {
  _id: string;
  name: string;
  description?: string;
  isPublic: boolean;
  user: PublicUserRef | string;
  albums: CustomListItem[];
  createdAt: string;
  updatedAt: string;
}

export type WatchlistPriority = 1 | 2 | 3 | 4;

export interface WatchlistAlbum extends Album {
  priority?: WatchlistPriority;
  addedAt?: string;
}

export interface User {
  _id: string;
  username: string;
  email: string;
  bio?: string;
  profilePicture?: string;
  spotify?: { connected: boolean; displayName?: string };
  showLiveSpotify?: boolean;
  currentlyListening?: Album | null;
  currentlyListeningUpdatedAt?: string | null;
  favoriteAlbums?: { position: number; album: Album }[];
  wantToListen?: WatchlistAlbum[];
}

export interface UserStats {
  total: number;
  avgRating: number | null;
  distribution: Record<string, number>;
  byYear: Record<string, number>;
}

export interface AuthResponse {
  token: string;
  user: User | null;
  needsEmailConfirmation?: boolean;
  email?: string;
}

export interface AlbumMe {
  rating: number | null;
  entries: LogEntry[];
  wantToListen: boolean;
  watchlistPriority?: WatchlistPriority;
}

export interface AlbumFriendActivity {
  listened: {
    user: PublicUserRef;
    rating: number | null;
    liked: boolean;
    listenedAt: string;
  }[];
  wantToListen: {
    user: PublicUserRef;
    priority?: WatchlistPriority;
  }[];
}

export interface DiaryPayload {
  mbid?: string;
  rating?: number | null;
  review?: string;
  listenedAt?: string;
  relisten?: boolean;
  liked?: boolean;
  tags?: string[];
}

export interface CsvImportResult {
  format: 'wavelength' | 'rym' | 'rym-html';
  imported: number;
  skipped: number;
  duplicates: number;
  watchlistAdded?: number;
  tagsUpdated?: number;
  failedCount?: number;
  unmatched: { row: number; artist: string; title: string }[];
  preview: {
    artist: string;
    title: string;
    rating: number | null;
    mbid: string | null;
    tags?: string[];
    wantOnly?: boolean;
    tagsMergeOnly?: boolean;
  }[];
}

export interface SpotifyAlbum {
  spotifyId: string;
  title: string;
  artist: string;
  coverImage: string;
  mbid: string | null;
  lastPlayedAt?: string;
  tracksPlayed?: number;
  totalTracks?: number;
  tracks?: Track[];
}

export type NowPlaying =
  | { playing: false }
  | {
      playing: true;
      isPaused: boolean;
      track: string;
      trackNumber?: number;
      artist: string;
      album: SpotifyAlbum;
      progressMs: number;
      durationMs: number;
    };

export interface Suggestion {
  _id: string;
  album: SpotifyAlbum;
  percentListened: number;
  detectedAt: string;
}

export type SpotifyRange = 'short_term' | 'medium_term' | 'long_term';

/** Minimal album info used to prefill the log modal. */
export interface LogTarget {
  mbid: string | null;
  title: string;
  artist: string;
  coverImage?: string;
  suggestionId?: string;
  editEntry?: LogEntry;
  focusReview?: boolean;
}

export interface UserSummary {
  _id: string;
  username: string;
  bio?: string;
  profilePicture?: string;
  currentlyListening?: Album | null;
  spotifyConnected?: boolean;
  showLiveSpotify?: boolean;
  isFollowing?: boolean;
}

export interface FollowSummary {
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
}

export interface FollowingLiveItem {
  user: UserSummary;
  pinnedAlbum?: Album | null;
  liveSpotify?: Extract<NowPlaying, { playing: true }> | null;
}

export interface FollowedArtist {
  artistId: string;
  artistName: string;
  artistImage: string;
  createdAt: string;
}

export interface ArtistReleaseItem extends SearchResult {
  artistId: string;
  isNew?: boolean;
  isUpcoming?: boolean;
}

export interface RecommendedAlbum extends SearchResult {
  reason: string;
  seed?: string;
  category: 'habits' | 'favorites' | 'genres';
}

export interface RecommendedArtist extends ArtistSearchResult {
  reason: string;
  seedArtist: string;
}

export interface TasteProfileSummary {
  recentArtists: string[];
  recentGenres: string[];
  topRatedArtists: string[];
  topCollectionArtists?: string[];
  topGenres: string[];
  totalDiaryAlbums: number;
  totalCollectionAlbums?: number;
  totalRatedAlbums?: number;
  usedSpotify: boolean;
}

export interface RecommendationsPayload {
  taste: TasteProfileSummary;
  habits: RecommendedAlbum[];
  favorites: RecommendedAlbum[];
  genres: RecommendedAlbum[];
  similarArtists: RecommendedArtist[];
}

export type LeaderboardPeriod = 'all' | '1m' | '3m' | '6m' | '1y';

export interface LeaderboardUserRow {
  user: PublicUserRef;
  albumsCount: number;
  ratedCount: number;
  reviewsCount: number;
  avgRating: number | null;
  topGenre?: string;
}

export interface CommunityLeaderboard {
  overall: LeaderboardUserRow[];
  genres: { genre: string; totalAlbums: number; usersCount: number }[];
  byGenre: Record<string, LeaderboardUserRow[]>;
  totals: {
    usersCount: number;
    totalAlbumLogs: number;
  };
}

export interface ArtistLeaderboardUserRow {
  user: PublicUserRef;
  playsCount: number;
  uniqueTracks: number;
  uniqueAlbums: number;
  totalMinutes: number;
}

export interface ArtistLeaderboardSummary {
  artistKey: string;
  artistName: string;
  totalPlays: number;
  usersCount: number;
}

export interface CommunityArtistLeaderboard {
  artists: ArtistLeaderboardSummary[];
  byArtist: Record<string, ArtistLeaderboardUserRow[]>;
  totals: {
    usersCount: number;
    totalPlays: number;
    artistsCount: number;
  };
  missingTable?: boolean;
}

export interface FriendRecommendation {
  id: string;
  sender: PublicUserRef;
  recipientId: string;
  album: Album;
  message?: string;
  status: 'pending' | 'accepted' | 'dismissed';
  createdAt: string;
}

export interface ReviewReply {
  id: string;
  entryId: string;
  user: PublicUserRef;
  body: string;
  createdAt: string;
}

export type SocialNotificationType = 'review_reply' | 'review_like' | 'follow' | 'unfollow';

export interface SocialNotification {
  id: string;
  type: SocialNotificationType;
  actor: PublicUserRef;
  entryId?: string;
  albumMbid?: string;
  albumTitle?: string;
  albumCover?: string;
  excerpt?: string;
  read: boolean;
  createdAt: string;
}

export type BugReportCategory = 'visual' | 'crash' | 'spotify' | 'profile' | 'other';
export type BugReportStatus = 'open' | 'in_progress' | 'resolved';

export interface BugReport {
  id: string;
  userId: string | null;
  username: string;
  userEmail: string;
  category: BugReportCategory;
  title: string;
  description: string;
  pageUrl: string;
  deviceInfo: string;
  status: BugReportStatus;
  createdAt: string;
}
