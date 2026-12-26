import { supabase, isSupabaseConfigured } from '../supabase';
import { cachedFetch, invalidateCache } from '../../utils/cache';
import {
  http,
  LIGHT_ALBUM_COLUMNS,
  formatAlbum,
  formatLogEntry,
} from './core';
import {
  ensureAlbumFastInDb,
  type AlbumFallbackMeta,
} from './albums';
import { getPublicSpotifyLive } from './spotify';
import { notifyFriendRecommendationPush, emitSocialNotification } from './push';
import type {
  Album,
  ArtistReleaseItem,
  FollowedArtist,
  FollowingLiveItem,
  FollowSummary,
  FriendRecommendation,
  LogEntry,
  NowPlaying,
  ReviewReply,
  SocialNotification,
  SocialNotificationType,
  UserSummary,
} from '../../types';

// =====================================================================
// Sistema Social: Buscar usuarios, Seguir/Seguidores y Feed de seguidos
// =====================================================================

async function hydrateUserSummaries(rows: any[], myId: string | null): Promise<UserSummary[]> {
  if (!rows.length) return [];

  const albumIds = Array.from(
    new Set(rows.map((r) => r.currently_listening_album_id).filter(Boolean))
  );
  const profileIds = rows.map((r) => r.id).filter(Boolean);

  const [albumsRes, followsRes] = await Promise.all([
    albumIds.length > 0
      ? supabase.from('albums').select('*').in('id', albumIds)
      : Promise.resolve({ data: [] as any[] }),
    myId && profileIds.length > 0
      ? supabase
          .from('follows')
          .select('following_id')
          .eq('follower_id', myId)
          .in('following_id', profileIds)
      : Promise.resolve({ data: [] as any[], error: null }),
  ]);

  const albumsById = new Map<string, Album>();
  for (const a of albumsRes.data || []) {
    albumsById.set(a.id, formatAlbum(a));
  }

  const followingSet = new Set<string>(
    ((followsRes as any)?.data || []).map((f: any) => String(f.following_id))
  );

  return rows.map((r) => ({
    _id: r.id,
    username: r.username,
    bio: r.bio || '',
    profilePicture: r.profile_picture || '',
    currentlyListening: r.currently_listening_album_id
      ? albumsById.get(r.currently_listening_album_id) || null
      : null,
    spotifyConnected: Boolean(r.spotify_connected),
    showLiveSpotify: r.show_live_spotify !== false,
    isFollowing: followingSet.has(r.id),
  }));
}

export async function searchUsers(q: string, limit = 24): Promise<UserSummary[]> {
  if (!isSupabaseConfigured()) return [];
  const clean = q.trim().replace(/^@+/, '');
  if (clean.length < 2) return [];

  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .or(`username.ilike.%${clean}%,bio.ilike.%${clean}%`)
    .order('username', { ascending: true })
    .limit(limit);

  if (error || !data) return [];
  const summaries = await hydrateUserSummaries(data, myId);
  // Priorizar coincidencia exacta o prefijo en username
  const lower = clean.toLowerCase();
  return summaries.sort((a, b) => {
    const aExact = a.username.toLowerCase() === lower ? 2 : a.username.toLowerCase().startsWith(lower) ? 1 : 0;
    const bExact = b.username.toLowerCase() === lower ? 2 : b.username.toLowerCase().startsWith(lower) ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return a.username.localeCompare(b.username, 'es');
  });
}

export async function getFollowSummary(targetUserId: string): Promise<FollowSummary> {
  if (!isSupabaseConfigured() || !targetUserId) {
    return { followersCount: 0, followingCount: 0, isFollowing: false };
  }
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const [followersRes, followingRes, mineRes] = await Promise.all([
    supabase
      .from('follows')
      .select('follower_id', { count: 'exact', head: true })
      .eq('following_id', targetUserId),
    supabase
      .from('follows')
      .select('following_id', { count: 'exact', head: true })
      .eq('follower_id', targetUserId),
    myId && myId !== targetUserId
      ? supabase
          .from('follows')
          .select('following_id')
          .eq('follower_id', myId)
          .eq('following_id', targetUserId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (followersRes.error || followingRes.error) {
    return { followersCount: 0, followingCount: 0, isFollowing: false };
  }

  return {
    followersCount: followersRes.count || 0,
    followingCount: followingRes.count || 0,
    isFollowing: Boolean(mineRes.data),
  };
}

export async function followUser(targetUserId: string): Promise<{ following: boolean }> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para seguir a otros usuarios');
  if (authData.user.id === targetUserId) throw new Error('No puedes seguirte a ti mismo');

  const { error } = await supabase
    .from('follows')
    .upsert({ follower_id: authData.user.id, following_id: targetUserId }, { onConflict: 'follower_id,following_id' });

  if (error) {
    if (error.message?.toLowerCase().includes('follows') || error.code === '42P01') {
      throw new Error('Ejecuta la migración 0006_follows.sql en Supabase para activar los seguimientos.');
    }
    throw new Error(error.message);
  }
  void emitSocialNotification({
    recipientId: targetUserId,
    actorId: authData.user.id,
    type: 'follow',
  });
  return { following: true };
}

export async function unfollowUser(targetUserId: string): Promise<{ following: boolean }> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar seguimientos');

  const { error } = await supabase
    .from('follows')
    .delete()
    .eq('follower_id', authData.user.id)
    .eq('following_id', targetUserId);

  if (error) throw new Error(error.message);
  void emitSocialNotification({
    recipientId: targetUserId,
    actorId: authData.user.id,
    type: 'unfollow',
  });
  return { following: false };
}

export async function getFollowers(userId: string): Promise<UserSummary[]> {
  if (!isSupabaseConfigured() || !userId) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const { data: rows, error } = await supabase
    .from('follows')
    .select('follower_id')
    .eq('following_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error || !rows?.length) return [];
  const ids = rows.map((r: any) => r.follower_id);
  const { data: profiles } = await supabase.from('profiles').select('*').in('id', ids);
  return hydrateUserSummaries(profiles || [], myId);
}

export async function getFollowing(userId: string): Promise<UserSummary[]> {
  if (!isSupabaseConfigured() || !userId) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id || null;

  const { data: rows, error } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error || !rows?.length) return [];
  const ids = rows.map((r: any) => r.following_id);
  const { data: profiles } = await supabase.from('profiles').select('*').in('id', ids);
  return hydrateUserSummaries(profiles || [], myId);
}

export async function getFollowingFeed(
  limit = 30
): Promise<{ entries: LogEntry[]; followingCount: number }> {
  if (!isSupabaseConfigured()) return { entries: [], followingCount: 0 };
  return cachedFetch(
    `feed:following:${limit}`,
    async () => {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData?.user) return { entries: [], followingCount: 0 };

      const { data: followRows, error: fErr } = await supabase
        .from('follows')
        .select('following_id')
        .eq('follower_id', authData.user.id);

      if (fErr || !followRows?.length) return { entries: [], followingCount: 0 };
      const followingIds = followRows.map((r: any) => r.following_id);

      const { data, error } = await supabase
        .from('log_entries')
        .select(
          `*, user:profiles!log_entries_user_id_fkey(id, username, profile_picture), album:albums!log_entries_album_id_fkey(${LIGHT_ALBUM_COLUMNS})`
        )
        .in('user_id', followingIds)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error || !data) return { entries: [], followingCount: followingIds.length };

      const entries = data.map(formatLogEntry);
      // Enriquecer con likes de reseñas
      try {
        const ids = entries.map((e) => e._id);
        if (ids.length > 0) {
          const { data: likeRows } = await supabase
            .from('review_likes')
            .select('entry_id, user_id')
            .in('entry_id', ids);
          const countMap = new Map<string, number>();
          const myLikes = new Set<string>();
          for (const l of likeRows || []) {
            countMap.set(l.entry_id, (countMap.get(l.entry_id) || 0) + 1);
            if (l.user_id === authData.user.id) myLikes.add(l.entry_id);
          }
          for (const e of entries) {
            e.likesCount = countMap.get(e._id) || 0;
            e.likedByMe = myLikes.has(e._id);
          }
        }
      } catch {
        // ignore if review_likes not yet applied
      }

      return { entries, followingCount: followingIds.length };
    },
    { ttlMs: 45_000 }
  );
}

export async function getFollowingListening(): Promise<FollowingLiveItem[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return [];

  const { data: followRows, error: fErr } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', authData.user.id);

  if (fErr || !followRows?.length) return [];
  const followingIds = followRows.map((r: any) => r.following_id);

  const { data: profiles } = await supabase
    .from('profiles')
    .select('*')
    .in('id', followingIds)
    .order('currently_listening_updated_at', { ascending: false, nullsFirst: false })
    .limit(30);

  if (!profiles?.length) return [];
  const summaries = await hydrateUserSummaries(profiles, authData.user.id);

  // Consultar Spotify en directo para hasta 6 seguidos que tengan Spotify conectado y público
  const spotifyCandidates = summaries
    .filter((u) => u.spotifyConnected && u.showLiveSpotify !== false)
    .slice(0, 6);

  const liveMap = new Map<string, Extract<NowPlaying, { playing: true }>>();
  await Promise.all(
    spotifyCandidates.map(async (u) => {
      try {
        const np = await getPublicSpotifyLive(u.username);
        if (np.playing) liveMap.set(u._id, np);
      } catch {
        // silencioso
      }
    })
  );

  const out: FollowingLiveItem[] = [];
  for (const u of summaries) {
    const liveSpotify = liveMap.get(u._id) || null;
    const pinnedAlbum = u.currentlyListening || null;
    if (!liveSpotify && !pinnedAlbum) continue;
    out.push({ user: u, pinnedAlbum, liveSpotify });
  }

  // Priorizar los que están sonando en directo en Spotify ahora mismo
  return out.sort((a, b) => (b.liveSpotify ? 1 : 0) - (a.liveSpotify ? 1 : 0));
}

// =====================================================================
// Seguir Artistas (Radar de nuevos lanzamientos — sin contador de seguidores)
// =====================================================================

export async function getFollowedArtists(): Promise<FollowedArtist[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return [];

  const { data, error } = await supabase
    .from('artist_follows')
    .select('*')
    .eq('user_id', authData.user.id)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data.map((row: any) => ({
    artistId: row.artist_id,
    artistName: row.artist_name,
    artistImage: row.artist_image || '',
    createdAt: row.created_at,
  }));
}

export async function isFollowingArtist(artistId: string, artistName = ''): Promise<boolean> {
  if (!isSupabaseConfigured() || (!artistId && !artistName)) return false;
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) return false;

  if (artistId) {
    const { data, error } = await supabase
      .from('artist_follows')
      .select('artist_id')
      .eq('user_id', authData.user.id)
      .eq('artist_id', artistId)
      .maybeSingle();
    if (!error && data) return true;
  }

  if (artistName) {
    const { data, error } = await supabase
      .from('artist_follows')
      .select('artist_id')
      .eq('user_id', authData.user.id)
      .ilike('artist_name', artistName.trim())
      .maybeSingle();
    if (!error && data) return true;
  }

  return false;
}

export async function followArtist(artist: {
  id: string;
  name: string;
  image?: string;
}): Promise<FollowedArtist> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para seguir lanzamientos de artistas');

  const artistId = artist.id || `name-${artist.name.trim().toLowerCase()}`;
  const { data, error } = await supabase
    .from('artist_follows')
    .upsert(
      {
        user_id: authData.user.id,
        artist_id: artistId,
        artist_name: artist.name.trim(),
        artist_image: artist.image || '',
      },
      { onConflict: 'user_id,artist_id' }
    )
    .select('*')
    .single();

  if (error) {
    if (error.message?.toLowerCase().includes('artist_follows') || error.code === '42P01') {
      throw new Error('Ejecuta la migración 0007_artist_follows.sql en Supabase para activar el seguimiento de artistas.');
    }
    throw new Error(error.message);
  }

  invalidateCache('radar:');
  return {
    artistId: data.artist_id,
    artistName: data.artist_name,
    artistImage: data.artist_image || '',
    createdAt: data.created_at,
  };
}

export async function unfollowArtist(artistId: string, artistName = ''): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Supabase no está configurado');
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) throw new Error('Inicia sesión para gestionar tus artistas seguidos');

  if (artistId) {
    await supabase
      .from('artist_follows')
      .delete()
      .eq('user_id', authData.user.id)
      .eq('artist_id', artistId);
  }
  if (artistName) {
    await supabase
      .from('artist_follows')
      .delete()
      .eq('user_id', authData.user.id)
      .ilike('artist_name', artistName.trim());
  }
  invalidateCache('radar:');
}

export async function getFollowedArtistsReleases(): Promise<{
  artists: FollowedArtist[];
  releases: ArtistReleaseItem[];
}> {
  return cachedFetch(
    'radar:releases',
    async () => {
      const artists = await getFollowedArtists();
      if (!artists.length) return { artists: [], releases: [] };

      try {
        const res = await http.post<{ releases: ArtistReleaseItem[] }>('/search', {
          action: 'release-radar',
          artists: artists.map((a) => ({ id: a.artistId, name: a.artistName })),
        });
        return {
          artists,
          releases: Array.isArray(res.data?.releases) ? res.data.releases : [],
        };
      } catch {
        return { artists, releases: [] };
      }
    },
    { ttlMs: 5 * 60 * 1000, persist: true }
  );
}

// =====================================================================
// Recomendaciones de álbumes entre amigos
// =====================================================================

function mapFriendRecommendationRow(row: any): FriendRecommendation {
  const senderRow = Array.isArray(row.sender) ? row.sender[0] : row.sender;
  const albumRow = Array.isArray(row.album) ? row.album[0] : row.album;
  return {
    id: String(row.id),
    sender: {
      _id: String(senderRow?.id || row.sender_id || ''),
      username: String(senderRow?.username || 'usuario'),
      profilePicture: senderRow?.profile_picture || undefined,
    },
    recipientId: String(row.recipient_id || ''),
    album: formatAlbum(albumRow || {}),
    message: row.message || undefined,
    status: (row.status || 'pending') as FriendRecommendation['status'],
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export async function recommendAlbumToFriend(
  recipientId: string,
  mbid: string,
  fallbackMeta?: AlbumFallbackMeta,
  message?: string
): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase no está configurado.');
  }
  const { data: authData } = await supabase.auth.getUser();
  const senderId = authData?.user?.id;
  if (!senderId) throw new Error('Inicia sesión para recomendar álbumes.');
  if (senderId === recipientId) throw new Error('No puedes recomendarte un álbum a ti mismo.');

  const album = await ensureAlbumFastInDb(mbid, fallbackMeta);
  const cleanMsg = message?.trim().slice(0, 300) || null;

  const { error } = await supabase.from('album_recommendations').upsert(
    {
      sender_id: senderId,
      recipient_id: recipientId,
      album_id: album._id,
      message: cleanMsg,
      status: 'pending',
      created_at: new Date().toISOString(),
    },
    { onConflict: 'sender_id,recipient_id,album_id' }
  );

  if (error) {
    if (error.message?.toLowerCase().includes('album_recommendations') || error.code === '42P01') {
      throw new Error(
        'Ejecuta la migración 0009_album_recommendations.sql en Supabase para activar las recomendaciones entre amigos.'
      );
    }
    throw new Error(error.message || 'No se pudo enviar la recomendación.');
  }

  // Enviar notificación push al dispositivo del amigo (en segundo plano, sin bloquear)
  notifyFriendRecommendationPush({
    recipientId,
    albumTitle: album.title,
    albumArtist: album.artist,
    albumMbid: album.mbid,
    coverImage: album.coverImage,
    message: cleanMsg || undefined,
  }).catch(() => undefined);
}

export async function getRecommendedRecipientIdsForAlbum(mbid: string): Promise<string[]> {
  if (!isSupabaseConfigured() || !mbid) return [];
  const { data: authData } = await supabase.auth.getUser();
  const senderId = authData?.user?.id;
  if (!senderId) return [];

  const { data: albumRow } = await supabase.from('albums').select('id').eq('mbid', mbid).maybeSingle();
  if (!albumRow?.id) return [];

  const { data, error } = await supabase
    .from('album_recommendations')
    .select('recipient_id')
    .eq('sender_id', senderId)
    .eq('album_id', albumRow.id);

  if (error || !data) return [];
  return data.map((r: any) => String(r.recipient_id));
}

export async function getReceivedFriendRecommendations(): Promise<FriendRecommendation[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id;
  if (!myId) return [];

  const { data, error } = await supabase
    .from('album_recommendations')
    .select(
      'id, sender_id, recipient_id, message, status, created_at, sender:profiles!album_recommendations_sender_id_fkey(id, username, profile_picture), album:albums(*)'
    )
    .eq('recipient_id', myId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !data) return [];
  return data
    .filter((r: any) => r.album && r.sender)
    .map(mapFriendRecommendationRow);
}

export async function updateFriendRecommendationStatus(
  id: string,
  status: 'accepted' | 'dismissed'
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase
    .from('album_recommendations')
    .update({ status })
    .eq('id', id);
  if (error) throw new Error(error.message);
}


export async function getReviewReplies(entryId: string): Promise<ReviewReply[]> {
  if (!isSupabaseConfigured() || !entryId) return [];
  const { data, error } = await supabase
    .from('review_replies')
    .select('id, entry_id, body, created_at, user:profiles!review_replies_user_id_fkey(id, username, profile_picture)')
    .eq('entry_id', entryId)
    .order('created_at', { ascending: true })
    .limit(50);

  if (error || !data) return [];
  return data.map((r: any) => {
    const u = Array.isArray(r.user) ? r.user[0] : r.user;
    return {
      id: String(r.id),
      entryId: String(r.entry_id),
      user: {
        _id: String(u?.id || ''),
        username: String(u?.username || 'usuario'),
        profilePicture: u?.profile_picture || undefined,
      },
      body: String(r.body || ''),
      createdAt: r.created_at || new Date().toISOString(),
    };
  });
}

export async function createReviewReply(entryId: string, body: string): Promise<ReviewReply> {
  if (!isSupabaseConfigured()) throw new Error('Inicia sesión para responder a una reseña.');
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData?.user?.id;
  if (!userId) throw new Error('Inicia sesión para responder a una reseña.');

  const cleanBody = body.trim().slice(0, 1000);
  if (!cleanBody) throw new Error('Escribe una respuesta antes de enviar.');

  const { data, error } = await supabase
    .from('review_replies')
    .insert({ entry_id: entryId, user_id: userId, body: cleanBody })
    .select('id, entry_id, body, created_at, user:profiles!review_replies_user_id_fkey(id, username, profile_picture)')
    .single();

  if (error || !data) {
    if (error?.message?.toLowerCase().includes('review_replies') || error?.code === '42P01') {
      throw new Error('Ejecuta la migración 0011_social_notifications_and_replies.sql en Supabase.');
    }
    throw new Error(error?.message || 'No se pudo publicar tu respuesta.');
  }

  // Notificar al autor de la reseña (en segundo plano)
  supabase
    .from('log_entries')
    .select('user_id, album:albums!log_entries_album_id_fkey(mbid, title, cover_image)')
    .eq('id', entryId)
    .maybeSingle()
    .then(
      ({ data: row }: any) => {
        if (!row?.user_id || row.user_id === userId) return;
        const alb = Array.isArray(row.album) ? row.album[0] : row.album;
        void emitSocialNotification({
          recipientId: String(row.user_id),
          actorId: userId,
          type: 'review_reply',
          entryId,
          albumMbid: alb?.mbid || undefined,
          albumTitle: alb?.title || undefined,
          albumCover: alb?.cover_image || undefined,
          excerpt: cleanBody,
        });
      },
      () => undefined
    );

  const u = Array.isArray((data as any).user) ? (data as any).user[0] : (data as any).user;
  return {
    id: String((data as any).id),
    entryId: String((data as any).entry_id),
    user: {
      _id: String(u?.id || userId),
      username: String(u?.username || 'usuario'),
      profilePicture: u?.profile_picture || undefined,
    },
    body: String((data as any).body || cleanBody),
    createdAt: (data as any).created_at || new Date().toISOString(),
  };
}

export async function deleteReviewReply(replyId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('review_replies').delete().eq('id', replyId);
  if (error) throw new Error(error.message);
}

export async function getSocialNotifications(): Promise<SocialNotification[]> {
  if (!isSupabaseConfigured()) return [];
  const { data: authData } = await supabase.auth.getUser();
  const myId = authData?.user?.id;
  if (!myId) return [];

  const { data, error } = await supabase
    .from('user_notifications')
    .select(
      'id, type, entry_id, album_mbid, album_title, album_cover, excerpt, read, created_at, actor:profiles!user_notifications_actor_id_fkey(id, username, profile_picture)'
    )
    .eq('recipient_id', myId)
    .eq('read', false)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !data) return [];
  return data
    .filter((r: any) => r.actor)
    .map((r: any) => {
      const a = Array.isArray(r.actor) ? r.actor[0] : r.actor;
      return {
        id: String(r.id),
        type: r.type as SocialNotificationType,
        actor: {
          _id: String(a?.id || ''),
          username: String(a?.username || 'usuario'),
          profilePicture: a?.profile_picture || undefined,
        },
        entryId: r.entry_id || undefined,
        albumMbid: r.album_mbid || undefined,
        albumTitle: r.album_title || undefined,
        albumCover: r.album_cover || undefined,
        excerpt: r.excerpt || undefined,
        read: Boolean(r.read),
        createdAt: r.created_at || new Date().toISOString(),
      };
    });
}

export async function dismissSocialNotification(id: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await supabase.from('user_notifications').update({ read: true }).eq('id', id);
}

export default http;

