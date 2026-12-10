import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import { useAlbumTransition } from '../context/AlbumTransitionContext';
import AlbumCard from '../components/music/AlbumCard';
import AlbumPickerModal from '../components/music/AlbumPickerModal';
import AlbumCollectionView from '../components/music/AlbumCollectionView';
import DiaryView from '../components/music/DiaryView';
import ProfileStats from '../components/music/ProfileStats';
import UserRow from '../components/social/UserRow';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import { EmptyState, SkeletonGrid, SkeletonRows } from '../components/common/Skeleton';
import {
  compressAvatarFile,
  FALLBACK_COVER,
  isCollectionOnlyEntry,
  isCreatorAccount,
  isInternalTag,
  normalizeTag,
  priorityMeta,
  WATCHLIST_PRIORITIES,
  yearOf,
} from '../utils/helpers';
import type {
  Album,
  CustomList,
  FollowSummary,
  LogEntry,
  NowPlaying,
  SpotifyAlbum,
  SpotifyRange,
  User,
  UserStats,
  UserSummary,
  WatchlistAlbum,
  WatchlistPriority,
} from '../types';

type Tab = 'overview' | 'albums' | 'tags' | 'diary' | 'lists' | 'watchlist' | 'stats' | 'spotify';
type FavMode = 'top5' | 'genre';

const PAGE = 100;
const RANGES: { v: SpotifyRange; label: string }[] = [
  { v: 'short_term', label: '4 semanas' },
  { v: 'medium_term', label: '6 meses' },
  { v: 'long_term', label: 'Siempre' },
];

export default function Profile() {
  const { username = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user: me, setUser, refreshUser, logout } = useAuth();
  const { openLog, openListeningPicker, notifyChange, version } = useLogModal();
  const { openAlbum } = useAlbumTransition();

  const [profile, setProfile] = useState<{ user: User; stats: UserStats } | null>(null);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [lists, setLists] = useState<CustomList[] | null>(null);
  const [diaryVisible, setDiaryVisible] = useState(PAGE);
  const [tab, setTab] = useState<Tab>('overview');
  const [priorityFilter, setPriorityFilter] = useState<WatchlistPriority | 'all'>('all');

  // Sincronizar pestaña / etiqueta desde URL (?tab=tags&tag=noche)
  useEffect(() => {
    const qTab = searchParams.get('tab') as Tab | null;
    const qTag = searchParams.get('tag');
    const validTabs: Tab[] = ['overview', 'albums', 'tags', 'diary', 'lists', 'watchlist', 'stats', 'spotify'];
    if (qTab && validTabs.includes(qTab)) {
      setTab(qTab);
    }
    if (qTag) {
      setActiveTag(normalizeTag(qTag));
      if (!qTab) setTab('tags');
    }
  }, [searchParams]);

  // Spotify en directo público del perfil visitado
  const [liveSpotify, setLiveSpotify] = useState<NowPlaying | null>(null);

  // Seguimientos (seguidores / siguiendo)
  const [followInfo, setFollowInfo] = useState<FollowSummary>({
    followersCount: 0,
    followingCount: 0,
    isFollowing: false,
  });
  const [followBusy, setFollowBusy] = useState(false);
  const [followModal, setFollowModal] = useState<'followers' | 'following' | null>(null);
  const [followList, setFollowList] = useState<UserSummary[] | null>(null);

  // Favoritos: Top 5 vs Por género + selector de hueco Top 5
  const [favMode, setFavMode] = useState<FavMode>('top5');
  const [selectedFavGenre, setSelectedFavGenre] = useState<string>('');
  const [editingFavSlot, setEditingFavSlot] = useState<number | null>(null);

  // Mini-lista de etiqueta abierta + estado de mis propios álbumes (escuchado/like/nota) + gestor de etiquetas
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [myAlbumStates, setMyAlbumStates] = useState<Record<string, api.MyAlbumState>>({});
  const [tagModalMode, setTagModalMode] = useState<'create' | 'add-albums' | 'rename' | null>(null);
  const [tagModalSource, setTagModalSource] = useState('');
  const [tagModalName, setTagModalName] = useState('');
  const [tagAlbumQuery, setTagAlbumQuery] = useState('');
  const [tagSelectedIds, setTagSelectedIds] = useState<string[]>([]);
  const [tagBusy, setTagBusy] = useState(false);
  const [tagError, setTagError] = useState('');

  // Spotify personal (pestaña Spotify en perfil propio)
  const [range, setRange] = useState<SpotifyRange>('medium_term');
  const [top, setTop] = useState<SpotifyAlbum[] | null>(null);
  const [saved, setSaved] = useState<SpotifyAlbum[] | null>(null);

  // Modal de edición rápida de perfil
  const [editing, setEditing] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editAvatar, setEditAvatar] = useState('');
  const [editShowLive, setEditShowLive] = useState(true);
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const tabsNavRef = useRef<HTMLElement>(null);

  const isOwn = !!me && me.username.toLowerCase() === username.toLowerCase();
  const spotifyOn = isOwn && !!me?.spotify?.connected;

  useEffect(() => {
    document.title = `@${username} · Wavelength`;
    setError('');
    api
      .getUserProfile(username)
      .then(setProfile)
      .catch((e) => setError(api.errorMessage(e, 'Usuario no encontrado')));
  }, [username, version]);

  const lastEntriesUserRef = useRef<string>('');
  useEffect(() => {
    const userChanged = lastEntriesUserRef.current.toLowerCase() !== username.toLowerCase();
    lastEntriesUserRef.current = username;
    if (userChanged) {
      setEntries(null);
      setDiaryVisible(PAGE);
    }
    api
      .getAllUserDiary(username)
      .then((r) => {
        setEntries(r.entries);
      })
      .catch(() => {
        if (userChanged) setEntries([]);
      });
  }, [username, version]);

  const lastListsUserRef = useRef<string>('');
  useEffect(() => {
    const userChanged = lastListsUserRef.current.toLowerCase() !== username.toLowerCase();
    lastListsUserRef.current = username;
    if (userChanged) setLists(null);
    const loader = isOwn ? api.getMyLists() : api.getUserLists(username);
    loader.then(setLists).catch(() => {
      if (userChanged) setLists([]);
    });
  }, [username, isOwn, version]);

  const profileUsername = profile?.user?.username;
  const profileSpotifyOn = Boolean(profile?.user?.spotify?.connected);
  const profileShowLive = profile?.user?.showLiveSpotify !== false;

  // Cargar Spotify en directo de este usuario (si tiene Spotify conectado y público)
  useEffect(() => {
    if (!profileUsername || !profileSpotifyOn || !profileShowLive) {
      setLiveSpotify(null);
      return;
    }
    let alive = true;
    const tick = () =>
      api
        .getPublicSpotifyLive(profileUsername)
        .then((d) => alive && setLiveSpotify(d))
        .catch(() => alive && setLiveSpotify(null));
    tick();
    const t = window.setInterval(tick, 30_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [profileUsername, profileSpotifyOn, profileShowLive]);

  // Cargar estado de mis propios álbumes cuando visito otro perfil (escuchados, likes propios y notas)
  useEffect(() => {
    if (!me || isOwn) {
      setMyAlbumStates({});
      return;
    }
    api.getMyAlbumStatesMap(me._id).then(setMyAlbumStates).catch(() => setMyAlbumStates({}));
  }, [me, isOwn, version]);

  const myRatings = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [key, st] of Object.entries(myAlbumStates)) {
      if (st.rating != null && !key.startsWith('exact:') && !key.startsWith('base:')) {
        map[key] = st.rating;
      }
    }
    return map;
  }, [myAlbumStates]);

  useEffect(() => {
    if (tab !== 'spotify' || !spotifyOn) return;
    setTop(null);
    api.getSpotifyTopAlbums(range).then(setTop).catch(() => setTop([]));
  }, [tab, range, spotifyOn]);

  useEffect(() => {
    if (tab !== 'spotify' || !spotifyOn || saved) return;
    api.getSpotifySaved().then(setSaved).catch(() => setSaved([]));
  }, [tab, spotifyOn, saved]);

  const u = profile?.user || (isOwn ? me : null);
  const displayUsername = u?.username || username;
  const stats = profile?.stats;
  const watchlist: WatchlistAlbum[] = useMemo(() => {
    const raw = u?.wantToListen || [];
    return [...raw].sort((a, b) => {
      const pDiff = (b.priority ?? 2) - (a.priority ?? 2);
      if (pDiff !== 0) return pDiff;
      const tA = a.addedAt ? new Date(a.addedAt).getTime() : 0;
      const tB = b.addedAt ? new Date(b.addedAt).getTime() : 0;
      return tB - tA;
    });
  }, [u?.wantToListen]);

  const filteredWatchlist = useMemo(() => {
    if (priorityFilter === 'all') return watchlist;
    return watchlist.filter((a) => (a.priority ?? 2) === priorityFilter);
  }, [watchlist, priorityFilter]);

  // Colección deduplicada de álbumes escuchados por este usuario (fusionando todas sus etiquetas y última nota)
  const uniqueAlbums = useMemo(() => {
    const map = new Map<string, LogEntry>();
    for (const e of entries || []) {
      if (!e.album?.mbid) continue;
      const cleanEntryTags = Array.from(new Set((e.tags || []).map(normalizeTag).filter(Boolean)));
      const existing = map.get(e.album.mbid);
      if (!existing) {
        map.set(e.album.mbid, { ...e, tags: cleanEntryTags });
      } else {
        const mergedTags = Array.from(
          new Set([...(existing.tags || []), ...cleanEntryTags].filter(Boolean))
        );
        map.set(e.album.mbid, {
          ...existing,
          rating: existing.rating ?? e.rating,
          liked: existing.liked || e.liked,
          relisten: existing.relisten || e.relisten,
          tags: mergedTags,
        });
      }
    }
    return Array.from(map.values());
  }, [entries]);

  // Mini-listas generadas automáticamente por cada etiqueta asignada a los álbumes
  const tagMiniLists = useMemo(() => {
    const byTag = new Map<string, LogEntry[]>();
    for (const e of uniqueAlbums) {
      for (const rawTag of e.tags || []) {
        const clean = normalizeTag(rawTag);
        if (!clean || isInternalTag(clean)) continue;
        const arr = byTag.get(clean) || [];
        arr.push(e);
        byTag.set(clean, arr);
      }
    }
    return [...byTag.entries()]
      .map(([tag, list]) => {
        const rated = list.filter((x) => x.rating != null);
        const avgRating = rated.length
          ? rated.reduce((s, x) => s + Number(x.rating), 0) / rated.length
          : null;
        return { tag, entries: list, avgRating };
      })
      .sort((a, b) => b.entries.length - a.entries.length || a.tag.localeCompare(b.tag, 'es'));
  }, [uniqueAlbums]);

  const activeTagList = useMemo(
    () => (activeTag ? tagMiniLists.find((t) => t.tag === activeTag) || null : null),
    [activeTag, tagMiniLists]
  );

  // Todos los géneros presentes en los álbumes del usuario (ordenados por frecuencia)
  const userGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of uniqueAlbums) {
      for (const g of e.album.genres || []) {
        const clean = g.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([genre, count]) => ({ genre, count }));
  }, [uniqueAlbums]);

  useEffect(() => {
    if (!selectedFavGenre && userGenres.length > 0) {
      setSelectedFavGenre(userGenres[0].genre);
    }
  }, [userGenres, selectedFavGenre]);

  // Top 5 favoritos (manuales si el usuario los eligió; si no, top 5 mejor puntuados del diario)
  const manualFavorites = u?.favoriteAlbums || [];
  const autoTop5 = useMemo(() => {
    return [...uniqueAlbums]
      .filter((e) => e.rating != null)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, 5)
      .map((e, idx) => ({ position: idx + 1, album: e.album, rating: e.rating }));
  }, [uniqueAlbums]);

  const albumsBySelectedGenre = useMemo(() => {
    if (!selectedFavGenre) return [];
    return uniqueAlbums
      .filter((e) => (e.album.genres || []).some((g) => g.toLowerCase() === selectedFavGenre.toLowerCase()))
      .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1))
      .slice(0, 10);
  }, [uniqueAlbums, selectedFavGenre]);

  const openEditModal = () => {
    setEditUsername(u?.username || username);
    setEditBio(u?.bio || '');
    setEditAvatar(u?.profilePicture || '');
    setEditShowLive(u?.showLiveSpotify !== false);
    setEditError('');
    setEditing(true);
  };

  const handleAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setEditError('');
    try {
      const dataUrl = await compressAvatarFile(f);
      setEditAvatar(dataUrl);
    } catch (err) {
      setEditError(api.errorMessage(err));
    } finally {
      e.target.value = '';
    }
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    setEditError('');
    setSavingEdit(true);
    try {
      const updated = await api.updateMe({
        username: editUsername.trim(),
        bio: editBio.trim(),
        profilePicture: editAvatar.trim(),
        showLiveSpotify: editShowLive,
      });
      setUser(updated);
      setProfile((prev) => (prev ? { ...prev, user: updated } : prev));
      setEditing(false);
      if (updated.username.toLowerCase() !== username.toLowerCase()) {
        navigate(`/u/${updated.username}`, { replace: true });
      }
    } catch (err) {
      setEditError(api.errorMessage(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleClearListening = async () => {
    try {
      await api.setCurrentlyListening(null);
      await refreshUser().catch(() => undefined);
      setProfile((prev) =>
        prev ? { ...prev, user: { ...prev.user, currentlyListening: null } } : prev
      );
    } catch (err) {
      alert(api.errorMessage(err));
    }
  };

  const profileUserId = profile?.user?._id || (isOwn ? me?._id : undefined);

  useEffect(() => {
    if (!profileUserId) {
      setFollowInfo({ followersCount: 0, followingCount: 0, isFollowing: false });
      return;
    }
    api
      .getFollowSummary(profileUserId)
      .then(setFollowInfo)
      .catch(() => setFollowInfo({ followersCount: 0, followingCount: 0, isFollowing: false }));
  }, [profileUserId, me?._id, version]);

  const handleToggleFollow = async () => {
    if (!me) {
      navigate('/login');
      return;
    }
    if (!profileUserId || isOwn || followBusy) return;
    const prev = followInfo;
    const nextFollowing = !prev.isFollowing;
    setFollowInfo({
      ...prev,
      isFollowing: nextFollowing,
      followersCount: Math.max(0, prev.followersCount + (nextFollowing ? 1 : -1)),
    });
    setFollowBusy(true);
    try {
      if (nextFollowing) {
        await api.followUser(profileUserId);
      } else {
        await api.unfollowUser(profileUserId);
      }
    } catch (err) {
      setFollowInfo(prev);
      alert(api.errorMessage(err));
    } finally {
      setFollowBusy(false);
    }
  };

  const openFollowList = async (kind: 'followers' | 'following') => {
    if (!profileUserId) return;
    setFollowModal(kind);
    setFollowList(null);
    try {
      const data =
        kind === 'followers'
          ? await api.getFollowers(profileUserId)
          : await api.getFollowing(profileUserId);
      setFollowList(data);
    } catch {
      setFollowList([]);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const loadMore = () => {
    setDiaryVisible((v) => v + PAGE);
  };

  const del = async (id: string) => {
    if (!confirm('¿Eliminar esta entrada del diario?')) return;
    await api.deleteEntry(id);
    setEntries((xs) => (xs || []).filter((e) => e._id !== id));
  };

  const removeWatch = async (mbid: string) => {
    await api.removeFromWatchlist(mbid);
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            user: {
              ...prev.user,
              wantToListen: (prev.user.wantToListen || []).filter((a) => a.mbid !== mbid),
            },
          }
        : prev
    );
    await refreshUser().catch(() => undefined);
  };

  const changeWatchPriority = async (mbid: string, nextPriority: WatchlistPriority) => {
    // Actualización optimista inmediata para reordenar al instante
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            user: {
              ...prev.user,
              wantToListen: (prev.user.wantToListen || []).map((a) =>
                a.mbid === mbid ? { ...a, priority: nextPriority } : a
              ),
            },
          }
        : prev
    );
    try {
      await api.updateWatchlistPriority(mbid, nextPriority);
      await refreshUser().catch(() => undefined);
      notifyChange(`Prioridad actualizada a ${priorityMeta(nextPriority).label}`);
    } catch (err) {
      alert(api.errorMessage(err));
      api.getUserProfile(username).then(setProfile).catch(() => undefined);
    }
  };

  const selectTab = (next: Tab) => {
    setTab(next);
    if (next !== 'tags') setActiveTag(null);
    if (searchParams.has('tab') || searchParams.has('tag')) {
      setSearchParams({}, { replace: true });
    }
  };

  const goToAllAlbums = () => {
    setTab('albums');
    window.setTimeout(() => {
      tabsNavRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const spotifyCard = (a: SpotifyAlbum, prefix: string) => (
    <AlbumCard
      key={`${prefix}-${a.spotifyId}`}
      id={`${prefix}-${a.spotifyId}`}
      mbid={a.mbid}
      title={a.title}
      artist={a.artist}
      coverImage={a.coverImage}
      onClick={
        a.mbid
          ? undefined
          : () => openLog({ mbid: null, title: a.title, artist: a.artist, coverImage: a.coverImage })
      }
    />
  );

  if (error) {
    return (
      <div className="container page">
        <EmptyState>{error}</EmptyState>
      </div>
    );
  }

  const tabs: Tab[] = [
    'overview',
    'albums',
    'tags',
    'diary',
    ...(!isOwn ? (['lists'] as Tab[]) : []),
    'watchlist',
    'stats',
    ...(spotifyOn ? (['spotify'] as Tab[]) : []),
  ];
  const tabLabels: Record<Tab, string> = {
    overview: 'Perfil',
    albums: `Todos los álbumes${uniqueAlbums.length ? ` (${uniqueAlbums.length})` : ''}`,
    tags: `Etiquetas${tagMiniLists.length ? ` (${tagMiniLists.length})` : ''}`,
    diary: 'Diario',
    lists: 'Listas',
    watchlist: 'Por escuchar',
    stats: 'Estadísticas',
    spotify: 'Spotify',
  };

  const goToTab = (nextTab: Tab) => {
    selectTab(nextTab);
    window.setTimeout(() => {
      tabsNavRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const openCreateTagModal = () => {
    setTagModalSource('');
    setTagModalName('');
    setTagAlbumQuery('');
    setTagSelectedIds([]);
    setTagError('');
    setTagModalMode('create');
  };

  const openAddAlbumsToTagModal = (tagName: string) => {
    setTagModalSource(tagName);
    setTagModalName(tagName);
    setTagAlbumQuery('');
    setTagSelectedIds([]);
    setTagError('');
    setTagModalMode('add-albums');
  };

  const openRenameTagModal = (tagName: string) => {
    setTagModalSource(tagName);
    setTagModalName(tagName);
    setTagError('');
    setTagModalMode('rename');
  };

  const handleDeleteTag = async (tagName: string, count: number) => {
    if (
      !confirm(
        `¿Eliminar la etiqueta #${tagName} de ${count} ${count === 1 ? 'álbum' : 'álbumes'}? Los álbumes seguirán en tu diario.`
      )
    ) {
      return;
    }
    try {
      await api.deleteUserTag(tagName);
      if (activeTag === tagName) setActiveTag(null);
      notifyChange(`Etiqueta #${tagName} eliminada`);
    } catch (err) {
      alert(api.errorMessage(err));
    }
  };

  const handleRemoveAlbumFromTag = async (tagName: string, entry: LogEntry) => {
    try {
      await api.removeTagFromAlbum(tagName, entry.album._id);
      notifyChange(`«${entry.album.title}» quitado de #${tagName}`);
    } catch (err) {
      alert(api.errorMessage(err));
    }
  };

  const handleSaveTagModal = async (e: FormEvent) => {
    e.preventDefault();
    setTagError('');
    const clean = normalizeTag(tagModalName);
    if (!clean) {
      setTagError('Escribe un nombre válido para la etiqueta.');
      return;
    }
    if (clean === 'spoiler') {
      setTagError('El nombre «spoiler» está reservado.');
      return;
    }

    setTagBusy(true);
    try {
      if (tagModalMode === 'rename') {
        if (clean === tagModalSource) {
          setTagModalMode(null);
          return;
        }
        await api.renameUserTag(tagModalSource, clean);
        if (activeTag === tagModalSource) setActiveTag(clean);
        notifyChange(`Etiqueta #${tagModalSource} renombrada a #${clean}`);
        setTagModalMode(null);
      } else {
        if (tagSelectedIds.length === 0) {
          setTagError('Selecciona al menos un álbum de tu colección.');
          setTagBusy(false);
          return;
        }
        await api.addTagToEntries(clean, tagSelectedIds);
        notifyChange(
          tagModalMode === 'create'
            ? `Etiqueta #${clean} creada con ${tagSelectedIds.length} ${tagSelectedIds.length === 1 ? 'álbum' : 'álbumes'}`
            : `Añadidos ${tagSelectedIds.length} ${tagSelectedIds.length === 1 ? 'álbum' : 'álbumes'} a #${clean}`
        );
        setActiveTag(clean);
        setTagModalMode(null);
      }
    } catch (err) {
      setTagError(api.errorMessage(err));
    } finally {
      setTagBusy(false);
    }
  };

  const tagCandidateAlbums = useMemo(() => {
    if (tagModalMode !== 'create' && tagModalMode !== 'add-albums') return [];
    const targetTag = tagModalMode === 'add-albums' ? normalizeTag(tagModalSource) : '';
    const q = tagAlbumQuery.trim().toLowerCase();
    return uniqueAlbums
      .filter((e) => {
        if (targetTag && (e.tags || []).some((t) => normalizeTag(t) === targetTag)) return false;
        if (!q) return true;
        return (
          e.album.title.toLowerCase().includes(q) ||
          e.album.artist.toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [uniqueAlbums, tagModalMode, tagModalSource, tagAlbumQuery]);

  const isCreator = isCreatorAccount(displayUsername, isOwn ? me?.email : u?.email);
  const currentListeningAlbum: Album | null = u?.currentlyListening || null;

  return (
    <div className="container page">
      {/* 1 & 2. FOTO + NOMBRE + BIO */}
      <section className="profile-hero">
        {u?.profilePicture ? (
          <img src={u.profilePicture} alt={`Foto de @${displayUsername}`} className="avatar avatar--xl" />
        ) : (
          <span className="avatar avatar--xl avatar--letter">{displayUsername[0]?.toUpperCase()}</span>
        )}
        <div className="grow">
          <div className="profile-hero__name-row">
            <h1>@{displayUsername}</h1>
            {isCreator && (
              <span className="creator-badge" title="Creador y Desarrollador de Wavelength">
                Creador y Desarrollador
              </span>
            )}
          </div>
          {u?.bio ? (
            <p className="muted profile-bio">{u.bio}</p>
          ) : (
            isOwn && (
              <p className="muted small profile-bio">
                Aún no has escrito tu bio. Pulsa «Editar perfil» para personalizar tu espacio.
              </p>
            )
          )}
          {u?.spotify?.connected && (
            <span className="chip chip--spotify">
              ● Spotify{u.spotify.displayName ? ` · ${u.spotify.displayName}` : ''}
            </span>
          )}
          <div className="profile-follow-bar">
            <button
              type="button"
              className="profile-follow-stat"
              onClick={() => openFollowList('followers')}
            >
              <strong>{followInfo.followersCount}</strong>{' '}
              <span>{followInfo.followersCount === 1 ? 'seguidor' : 'seguidores'}</span>
            </button>
            <button
              type="button"
              className="profile-follow-stat"
              onClick={() => openFollowList('following')}
            >
              <strong>{followInfo.followingCount}</strong> <span>siguiendo</span>
            </button>
          </div>
          {isOwn ? (
            <div className="profile-actions">
              <Button
                id="profile-listening-btn"
                size="sm"
                onClick={() =>
                  openListeningPicker((album) => {
                    setProfile((prev) =>
                      prev ? { ...prev, user: { ...prev.user, currentlyListening: album } } : prev
                    );
                  })
                }
              >
                🎧 {currentListeningAlbum ? 'Cambiar escuchando ahora' : 'Escuchando ahora'}
              </Button>
              <Button id="profile-edit-btn" size="sm" variant="subtle" onClick={openEditModal}>
                ✏️ Editar perfil
              </Button>
              <Link to="/settings" className="btn btn--ghost btn--sm">
                ⚙ Ajustes
              </Link>
              <Button id="profile-logout-btn" size="sm" variant="ghost" onClick={handleLogout}>
                Salir
              </Button>
            </div>
          ) : (
            profileUserId && (
              <div className="profile-actions">
                <Button
                  id="profile-follow-btn"
                  size="sm"
                  variant={followInfo.isFollowing ? 'subtle' : 'primary'}
                  loading={followBusy}
                  onClick={handleToggleFollow}
                >
                  {followInfo.isFollowing ? '✓ Siguiendo' : '+ Seguir'}
                </Button>
              </div>
            )
          )}
        </div>
        <div className="profile-stats">
          <button
            type="button"
            className="profile-stat-btn"
            onClick={() => goToTab('diary')}
            title="Ver todas tus escuchas en el Diario"
          >
            <strong>{stats?.total ?? '–'}</strong>
            <span>escuchas</span>
          </button>
          <button
            type="button"
            className="profile-stat-btn"
            onClick={() => goToTab('stats')}
            title="Ver estadísticas de valoraciones"
          >
            <strong>{stats?.avgRating != null ? stats.avgRating.toFixed(2) : '–'}</strong>
            <span>media</span>
          </button>
          <button
            type="button"
            className="profile-stat-btn"
            onClick={() => (isOwn ? navigate('/lists') : goToTab('lists'))}
            title={isOwn ? 'Ir a tus Listas' : 'Ver listas públicas'}
          >
            <strong>{lists ? lists.length : '–'}</strong>
            <span>listas</span>
          </button>
          <button
            type="button"
            className="profile-stat-btn"
            onClick={() => goToTab('watchlist')}
            title="Ver álbumes Por escuchar"
          >
            <strong>{watchlist.length}</strong>
            <span>pendientes</span>
          </button>
        </div>
      </section>

      {/* 3. EN DIRECTO EN SPOTIFY (si está sonando y el usuario lo tiene en público) */}
      {liveSpotify && liveSpotify.playing && (
        <section className="profile-live-card" aria-label="Escuchando en directo en Spotify">
          <div
            className="profile-live-card__bg"
            style={{ backgroundImage: `url(${liveSpotify.album.coverImage || FALLBACK_COVER})` }}
            aria-hidden
          />
          <div className="profile-live-card__inner">
            <img
              src={liveSpotify.album.coverImage || FALLBACK_COVER}
              alt={liveSpotify.album.title}
              className="profile-live-card__cover"
              onError={(e) => {
                e.currentTarget.src = FALLBACK_COVER;
              }}
            />
            <div className="grow min-w-0">
              <span className="np-sheet__status">
                <span className={`np-dot ${liveSpotify.isPaused ? 'np-dot--paused' : ''}`} />
                {liveSpotify.isPaused ? 'En pausa en Spotify' : 'Escuchando en directo en Spotify'}
              </span>
              <strong className="profile-live-card__track">{liveSpotify.track}</strong>
              <p className="muted small">
                {liveSpotify.artist} · {liveSpotify.album.title}
              </p>
            </div>
            {liveSpotify.album.mbid && (
              <Link
                to={`/album/${liveSpotify.album.mbid}`}
                className="btn btn--subtle btn--sm"
                onClick={(e) =>
                  openAlbum(
                    {
                      mbid: liveSpotify.album.mbid!,
                      title: liveSpotify.album.title,
                      artist: liveSpotify.album.artist,
                      coverImage: liveSpotify.album.coverImage,
                    },
                    e.currentTarget.closest('.profile-live-card') as HTMLElement | null,
                    e
                  )
                }
              >
                Ver álbum →
              </Link>
            )}
          </div>
        </section>
      )}

      {/* 4. ÁLBUM QUE ESTÁ ESCUCHANDO AHORA (fijado por el usuario en su perfil) */}
      {currentListeningAlbum ? (
        <section className="profile-now-card card" aria-label="Álbum escuchando ahora">
          <Link
            to={`/album/${currentListeningAlbum.mbid}`}
            className="profile-now-card__cover-link"
            onClick={(e) =>
              openAlbum(
                {
                  mbid: currentListeningAlbum.mbid,
                  title: currentListeningAlbum.title,
                  artist: currentListeningAlbum.artist,
                  coverImage: currentListeningAlbum.coverImage,
                  releaseDate: currentListeningAlbum.releaseDate,
                },
                e.currentTarget,
                e
              )
            }
          >
            <img
              src={currentListeningAlbum.coverImage || FALLBACK_COVER}
              alt={currentListeningAlbum.title}
              className="profile-now-card__cover"
              onError={(e) => {
                e.currentTarget.src = FALLBACK_COVER;
              }}
            />
          </Link>
          <div className="grow min-w-0">
            <span className="section__label">🎧 ESCUCHANDO AHORA</span>
            <Link
              to={`/album/${currentListeningAlbum.mbid}`}
              className="profile-now-card__title"
              onClick={(e) =>
                openAlbum(
                  {
                    mbid: currentListeningAlbum.mbid,
                    title: currentListeningAlbum.title,
                    artist: currentListeningAlbum.artist,
                    coverImage: currentListeningAlbum.coverImage,
                    releaseDate: currentListeningAlbum.releaseDate,
                  },
                  e.currentTarget.closest('.profile-now-card') as HTMLElement | null,
                  e
                )
              }
            >
              {currentListeningAlbum.title}
            </Link>
            <p className="muted">
              {currentListeningAlbum.artist}
              {currentListeningAlbum.releaseDate && ` · ${yearOf(currentListeningAlbum.releaseDate)}`}
            </p>
            {currentListeningAlbum.genres?.length > 0 && (
              <div className="tags mt-xs">
                {currentListeningAlbum.genres.slice(0, 3).map((g) => (
                  <span key={g} className="chip chip--xs">
                    {g}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="profile-now-card__actions">
            <Link
              to={`/album/${currentListeningAlbum.mbid}`}
              className="btn btn--subtle btn--sm"
              onClick={(e) =>
                openAlbum(
                  {
                    mbid: currentListeningAlbum.mbid,
                    title: currentListeningAlbum.title,
                    artist: currentListeningAlbum.artist,
                    coverImage: currentListeningAlbum.coverImage,
                    releaseDate: currentListeningAlbum.releaseDate,
                  },
                  e.currentTarget.closest('.profile-now-card') as HTMLElement | null,
                  e
                )
              }
            >
              Ver álbum
            </Link>
            {isOwn && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    openListeningPicker((album) => {
                      setProfile((prev) =>
                        prev ? { ...prev, user: { ...prev.user, currentlyListening: album } } : prev
                      );
                    })
                  }
                >
                  Cambiar
                </Button>
                <Button size="sm" variant="ghost" onClick={handleClearListening}>
                  Quitar
                </Button>
              </>
            )}
          </div>
        </section>
      ) : null}

      {/* Menú de pestañas del perfil */}
      <nav ref={tabsNavRef} className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t}
            id={`profile-tab-${t}`}
            role="tab"
            aria-selected={tab === t}
            className={`tab ${tab === t ? 'tab--active' : ''}`}
            onClick={() => selectTab(t)}
          >
            {tabLabels[t]}
          </button>
        ))}
      </nav>

      {/* PESTAÑA PERFIL (RESUMEN): 5. Top 5 / Por género → 6. Últimos escuchados → 7. Enlace a Todos los álbumes */}
      {tab === 'overview' && (
        <div className="profile-overview">
          {/* 5. ÁLBUMES FAVORITOS (TOP 5 O POR GÉNERO) */}
          <section className="section">
            <div className="section__head">
              <div>
                <span className="section__label">FAVORITOS</span>
                <h2>{favMode === 'top5' ? 'Top 5 álbumes favoritos' : 'Favoritos por género'}</h2>
              </div>
              <div className="segmented" role="tablist" aria-label="Modo de favoritos">
                <button
                  type="button"
                  className={favMode === 'top5' ? 'is-active' : ''}
                  onClick={() => setFavMode('top5')}
                >
                  Top 5
                </button>
                <button
                  type="button"
                  className={favMode === 'genre' ? 'is-active' : ''}
                  onClick={() => setFavMode('genre')}
                >
                  Por género
                </button>
              </div>
            </div>

            {favMode === 'top5' ? (
              <div className="top5-grid">
                {[1, 2, 3, 4, 5].map((pos) => {
                  const manual = manualFavorites.find((f) => f.position === pos);
                  const fallbackAuto = manualFavorites.length === 0 ? autoTop5[pos - 1] : undefined;
                  const album = manual?.album || fallbackAuto?.album;
                  const autoRating = !manual ? fallbackAuto?.rating : undefined;
                  const myTopState = !isOwn && album ? api.lookupMyAlbumState(myAlbumStates, album) : undefined;
                  const ownerTopEntry = !isOwn && album ? uniqueAlbums.find((x) => x.album.mbid === album.mbid) : undefined;

                  return (
                    <div key={pos} className="top5-slot">
                      <span className="top5-slot__rank">#{pos}</span>
                      {album ? (
                        <>
                          <AlbumCard
                            mbid={album.mbid}
                            title={album.title}
                            artist={album.artist}
                            coverImage={album.coverImage}
                            releaseDate={album.releaseDate}
                            rating={autoRating}
                            listened={!isOwn ? Boolean(myTopState?.listened) : undefined}
                            liked={!isOwn ? Boolean(myTopState?.liked) : undefined}
                            otherLiked={!isOwn && Boolean(ownerTopEntry?.liked)}
                            otherLikedLabel={!isOwn ? `Le gustó a @${profile?.user.username || username}` : undefined}
                          />
                          {isOwn && (
                            <button
                              type="button"
                              className="top5-slot__edit"
                              onClick={() => setEditingFavSlot(pos)}
                              title={`Cambiar favorito #${pos}`}
                            >
                              ✎
                            </button>
                          )}
                        </>
                      ) : isOwn ? (
                        <button
                          type="button"
                          className="top5-slot__empty"
                          onClick={() => setEditingFavSlot(pos)}
                        >
                          <span>＋</span>
                          <small>Elegir #{pos}</small>
                        </button>
                      ) : (
                        <div className="top5-slot__empty top5-slot__empty--readonly">
                          <small className="muted">Vacío</small>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : userGenres.length === 0 ? (
              <EmptyState>Aún no hay álbumes con géneros registrados para agrupar.</EmptyState>
            ) : (
              <>
                <div className="genre-nav__list mb-md">
                  {userGenres.slice(0, 14).map(({ genre, count }) => (
                    <button
                      key={genre}
                      type="button"
                      className={`chip chip--toggle ${selectedFavGenre === genre ? 'chip--on' : ''}`}
                      onClick={() => setSelectedFavGenre(genre)}
                    >
                      {genre} <span className="muted">({count})</span>
                    </button>
                  ))}
                </div>
                <div className="poster-row">
                  {albumsBySelectedGenre.map((e) => {
                    const myState = !isOwn ? api.lookupMyAlbumState(myAlbumStates, e.album) : undefined;
                    return (
                      <AlbumCard
                        key={e.album.mbid}
                        mbid={e.album.mbid}
                        title={e.album.title}
                        artist={e.album.artist}
                        coverImage={e.album.coverImage}
                        releaseDate={e.album.releaseDate}
                        rating={e.rating}
                        listened={isOwn ? true : Boolean(myState?.listened)}
                        liked={isOwn ? Boolean(e.liked) : Boolean(myState?.liked)}
                        otherLiked={!isOwn && Boolean(e.liked)}
                        otherLikedLabel={!isOwn ? `Le gustó a @${profile?.user.username || username}` : undefined}
                      />
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* 6. ÚLTIMOS ÁLBUMES ESCUCHADOS */}
          <section className="section">
            <div className="section__head">
              <div>
                <span className="section__label">RECIENTES</span>
                <h2>Últimos álbumes escuchados</h2>
              </div>
              <button type="button" className="link-more link-more--btn" onClick={goToAllAlbums}>
                Ver todos los álbumes ({uniqueAlbums.length}) →
              </button>
            </div>

            {entries === null ? (
              <SkeletonGrid count={6} />
            ) : uniqueAlbums.length === 0 ? (
              <EmptyState>
                <p>{isOwn ? 'Aún no has registrado ningún álbum.' : 'Aún no ha registrado ningún álbum.'}</p>
                {isOwn && (
                  <div className="mt">
                    <Button onClick={() => openLog({ mbid: null, title: '', artist: '' })}>
                      ＋ Registrar mi primer álbum
                    </Button>
                  </div>
                )}
              </EmptyState>
            ) : (
              <div className="poster-row">
                {uniqueAlbums.slice(0, 12).map((e) => {
                  const myState = !isOwn ? api.lookupMyAlbumState(myAlbumStates, e.album) : undefined;
                  return (
                    <AlbumCard
                      key={e.album.mbid}
                      mbid={e.album.mbid}
                      title={e.album.title}
                      artist={e.album.artist}
                      coverImage={e.album.coverImage}
                      releaseDate={e.album.releaseDate}
                      rating={e.rating}
                      listened={isOwn ? true : Boolean(myState?.listened)}
                      liked={isOwn ? Boolean(e.liked) : Boolean(myState?.liked)}
                      otherLiked={!isOwn && Boolean(e.liked)}
                      otherLikedLabel={!isOwn ? `Le gustó a @${profile?.user.username || username}` : undefined}
                    />
                  );
                })}
              </div>
            )}
          </section>

          {/* 6b. MINI-LISTAS DE ETIQUETAS (si el usuario ha puesto etiquetas a sus álbumes) */}
          {tagMiniLists.length > 0 && (
            <section className="section">
              <div className="section__head">
                <div>
                  <span className="section__label">ETIQUETAS</span>
                  <h2>Mini-listas por etiqueta</h2>
                </div>
                <button
                  type="button"
                  className="link-more link-more--btn"
                  onClick={() => {
                    setActiveTag(null);
                    setTab('tags');
                  }}
                >
                  Ver todas ({tagMiniLists.length}) →
                </button>
              </div>
              <div className="tag-minilists-grid">
                {tagMiniLists.slice(0, 4).map((ml) => (
                  <button
                    key={ml.tag}
                    type="button"
                    className="card tag-minilist-card"
                    onClick={() => {
                      setActiveTag(ml.tag);
                      setTab('tags');
                      window.setTimeout(() => {
                        tabsNavRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 50);
                    }}
                  >
                    <div className="list-card__covers">
                      {[0, 1, 2, 3].map((i) => {
                        const item = ml.entries[i];
                        return item ? (
                          <img
                            key={i}
                            src={item.album.coverImage || FALLBACK_COVER}
                            alt=""
                            className="list-card__thumb"
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_COVER;
                            }}
                          />
                        ) : (
                          <div key={i} className="list-card__thumb list-card__thumb--empty" />
                        );
                      })}
                    </div>
                    <div className="tag-minilist-card__body">
                      <strong>#{ml.tag}</strong>
                      <span className="muted small">
                        {ml.entries.length} {ml.entries.length === 1 ? 'álbum' : 'álbumes'}
                        {ml.avgRating != null ? ` · ★ ${ml.avgRating.toFixed(1)}` : ''}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 7. ACCESO DIRECTO A TODOS LOS ÁLBUMES (con ordenación y filtros) */}
          {uniqueAlbums.length > 0 && (
            <section className="card profile-all-cta">
              <div>
                <h3>Explorar todos los álbumes de @{displayUsername}</h3>
                <p className="muted small">
                  Combina varios filtros a la vez (géneros, etiquetas, fecha, nota media) y ordena sus {uniqueAlbums.length} álbumes como quieras.
                </p>
              </div>
              <Button id="profile-open-all-albums" onClick={goToAllAlbums}>
                Ver todos los álbumes →
              </Button>
            </section>
          )}
        </div>
      )}

      {/* PESTAÑA TODOS LOS ÁLBUMES (multi-filtros combinables + ordenación simultánea) */}
      {tab === 'albums' && (
        <section className="section">
          {entries === null ? (
            <SkeletonGrid />
          ) : (
            <AlbumCollectionView
              items={uniqueAlbums}
              isOwn={isOwn}
              hasMe={!!me}
              myRatings={myRatings}
              myAlbumStates={myAlbumStates}
              ownerUsername={!isOwn ? (profile?.user.username || username) : undefined}
              emptyMessage="Sin álbumes registrados todavía."
            />
          )}
        </section>
      )}

      {/* PESTAÑA ETIQUETAS (Mini-listas automáticas con multi-filtros combinables + gestión completa) */}
      {tab === 'tags' && (
        <section className="section">
          {entries === null ? (
            <SkeletonGrid count={4} />
          ) : activeTagList ? (
            <>
              <div className="section__head tag-head-bar">
                <div>
                  <span className="section__label">MINI-LISTA DE ETIQUETA</span>
                  <h2>
                    #{activeTagList.tag}{' '}
                    <span className="muted small">
                      ({activeTagList.entries.length}{' '}
                      {activeTagList.entries.length === 1 ? 'álbum' : 'álbumes'}
                      {activeTagList.avgRating != null ? ` · Media ★ ${activeTagList.avgRating.toFixed(2)}` : ''})
                    </span>
                  </h2>
                </div>
                <div className="tag-head-bar__actions">
                  {isOwn && (
                    <>
                      <Button
                        id="tag-add-albums-btn"
                        size="sm"
                        onClick={() => openAddAlbumsToTagModal(activeTagList.tag)}
                      >
                        ＋ Añadir álbumes
                      </Button>
                      <Button
                        id="tag-rename-btn"
                        size="sm"
                        variant="subtle"
                        onClick={() => openRenameTagModal(activeTagList.tag)}
                      >
                        ✏️ Renombrar
                      </Button>
                      <Button
                        id="tag-delete-btn"
                        size="sm"
                        variant="danger"
                        onClick={() => handleDeleteTag(activeTagList.tag, activeTagList.entries.length)}
                      >
                        🗑️ Eliminar
                      </Button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setActiveTag(null)}
                  >
                    ← Todas
                  </button>
                </div>
              </div>

              <AlbumCollectionView
                items={activeTagList.entries}
                isOwn={isOwn}
                hasMe={!!me}
                myRatings={myRatings}
                myAlbumStates={myAlbumStates}
                ownerUsername={!isOwn ? (profile?.user.username || username) : undefined}
                hideTagFilter
                onRemoveItem={
                  isOwn ? (entry) => handleRemoveAlbumFromTag(activeTagList.tag, entry) : undefined
                }
                removeItemTitle={`Quitar de #${activeTagList.tag}`}
                emptyMessage={`No hay álbumes en #${activeTagList.tag}.`}
              />
            </>
          ) : (
            <>
              {isOwn && (
                <div className="section__head mb-sm">
                  <div>
                    <span className="section__label">ORGANIZACIÓN PERSONAL</span>
                    <h2>Tus etiquetas ({tagMiniLists.length})</h2>
                  </div>
                  <Button
                    id="tag-create-btn"
                    size="sm"
                    disabled={uniqueAlbums.length === 0}
                    onClick={openCreateTagModal}
                  >
                    ＋ Nueva etiqueta
                  </Button>
                </div>
              )}

              {tagMiniLists.length === 0 ? (
                <EmptyState>
                  <p>
                    {isOwn
                      ? 'Aún no has puesto etiquetas a ningún álbum.'
                      : 'Este usuario todavía no ha creado etiquetas.'}
                  </p>
                  <p className="muted small mt-xs">
                    {isOwn
                      ? 'Pulsa «＋ Nueva etiqueta» arriba o añade etiquetas (ej. #noche, #vinilo, #favorito) al valorar un álbum.'
                      : 'Cuando añada etiquetas a sus álbumes aparecerán aquí.'}
                  </p>
                </EmptyState>
              ) : (
                <div className="tag-minilists-grid">
                  {tagMiniLists.map((ml) => (
                    <div key={ml.tag} className="card tag-minilist-card tag-minilist-card--wrap">
                      <button
                        type="button"
                        className="tag-minilist-card__main"
                        onClick={() => setActiveTag(ml.tag)}
                      >
                        <div className="list-card__covers">
                          {[0, 1, 2, 3].map((i) => {
                            const item = ml.entries[i];
                            return item ? (
                              <img
                                key={i}
                                src={item.album.coverImage || FALLBACK_COVER}
                                alt=""
                                className="list-card__thumb"
                                onError={(e) => {
                                  e.currentTarget.src = FALLBACK_COVER;
                                }}
                              />
                            ) : (
                              <div key={i} className="list-card__thumb list-card__thumb--empty" />
                            );
                          })}
                        </div>
                        <div className="tag-minilist-card__body">
                          <strong>#{ml.tag}</strong>
                          <span className="muted small">
                            {ml.entries.length} {ml.entries.length === 1 ? 'álbum' : 'álbumes'}
                            {ml.avgRating != null ? ` · ★ ${ml.avgRating.toFixed(1)}` : ''}
                          </span>
                        </div>
                      </button>
                      {isOwn && (
                        <div className="tag-minilist-card__actions">
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            title={`Añadir álbumes a #${ml.tag}`}
                            onClick={() => openAddAlbumsToTagModal(ml.tag)}
                          >
                            ＋
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            title={`Renombrar #${ml.tag}`}
                            onClick={() => openRenameTagModal(ml.tag)}
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm tag-minilist-card__del"
                            title={`Eliminar #${ml.tag}`}
                            onClick={() => handleDeleteTag(ml.tag, ml.entries.length)}
                          >
                            🗑️
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {tab === 'diary' &&
        (entries === null ? (
          <SkeletonRows />
        ) : (() => {
            const diaryEntries = entries.filter((e) => !isCollectionOnlyEntry(e));
            return diaryEntries.length === 0 ? (
              <EmptyState>
                <p>{isOwn ? 'Tu diario está vacío todavía.' : 'Este diario está vacío.'}</p>
                {isOwn && (
                  <div className="mt">
                    <Button onClick={() => openLog({ mbid: null, title: '', artist: '' })}>
                      ＋ Añadir primera entrada al diario
                    </Button>
                  </div>
                )}
              </EmptyState>
            ) : (
              <DiaryView
                entries={diaryEntries.slice(0, diaryVisible)}
                username={displayUsername}
                isOwn={isOwn}
                hasMore={diaryVisible < diaryEntries.length}
                onLoadMore={loadMore}
                onEdit={
                  isOwn
                    ? (entry) =>
                        openLog({
                          mbid: entry.album.mbid,
                          title: entry.album.title,
                          artist: entry.album.artist,
                          coverImage: entry.album.coverImage,
                          editEntry: entry,
                        })
                    : undefined
                }
                onDelete={isOwn ? del : undefined}
              />
            );
          })())}

      {tab === 'lists' &&
        (lists === null ? (
          <SkeletonGrid count={3} />
        ) : lists.length === 0 ? (
          <EmptyState>
            <p>{isOwn ? 'Todavía no has creado ninguna lista.' : 'Este usuario aún no tiene listas públicas.'}</p>
            {isOwn && (
              <div className="mt">
                <Link to="/lists" className="btn btn--primary">
                  ＋ Crear mi primera lista
                </Link>
              </div>
            )}
          </EmptyState>
        ) : (
          <div className="lists-grid">
            {lists.map((list) => (
              <Link key={list._id} to="/lists" className="card list-card" style={{ textDecoration: 'none' }}>
                <div className="list-card__covers">
                  {[0, 1, 2, 3].map((i) => {
                    const item = list.albums[i];
                    return item ? (
                      <img
                        key={i}
                        src={item.album.coverImage || FALLBACK_COVER}
                        alt=""
                        className="list-card__thumb"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_COVER;
                        }}
                      />
                    ) : (
                      <div key={i} className="list-card__thumb list-card__thumb--empty" />
                    );
                  })}
                </div>
                <div className="list-card__body">
                  <h3>{list.name}</h3>
                  {list.description && <p className="muted small">{list.description}</p>}
                  <p className="muted small mt-sm">
                    {list.albums.length} {list.albums.length === 1 ? 'álbum' : 'álbumes'}
                    {!list.isPublic && ' · Privada'}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ))}

      {tab === 'watchlist' &&
        (watchlist.length === 0 ? (
          <EmptyState>
            <p>{isOwn ? 'No tienes álbumes pendientes por escuchar.' : 'Sin álbumes en la lista de pendientes.'}</p>
            {isOwn && (
              <div className="mt">
                <Link to="/search" className="btn btn--ghost">
                  Explorar álbumes
                </Link>
              </div>
            )}
          </EmptyState>
        ) : (
          <section className="section">
            <div className="watchlist-toolbar">
              <div className="watchlist-toolbar__pills" role="group" aria-label="Filtrar por prioridad">
                <button
                  type="button"
                  className={`chip chip--xs chip--toggle ${priorityFilter === 'all' ? 'chip--on' : ''}`}
                  onClick={() => setPriorityFilter('all')}
                >
                  Todas ({watchlist.length})
                </button>
                {WATCHLIST_PRIORITIES.map((p) => {
                  const count = watchlist.filter((a) => (a.priority ?? 2) === p.value).length;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      className={`chip chip--xs chip--toggle ${priorityFilter === p.value ? 'chip--on' : ''}`}
                      onClick={() => setPriorityFilter(p.value)}
                    >
                      {p.label} ({count})
                    </button>
                  );
                })}
              </div>
              <span className="muted small">Ordenado por prioridad (mayor primero)</span>
            </div>

            {filteredWatchlist.length === 0 ? (
              <EmptyState>No hay álbumes con esa prioridad.</EmptyState>
            ) : (
              <div className="album-grid">
                {filteredWatchlist.map((a) => {
                  const prio = (a.priority ?? 2) as WatchlistPriority;
                  const meta = priorityMeta(prio);
                  const myWatchState = !isOwn ? api.lookupMyAlbumState(myAlbumStates, a) : undefined;
                  return (
                    <div key={a.mbid} className="watchlist-item">
                      <AlbumCard
                        mbid={a.mbid}
                        title={a.title}
                        artist={a.artist}
                        coverImage={a.coverImage}
                        releaseDate={a.releaseDate}
                        badge={prio >= 3 ? meta.label : undefined}
                        listened={!isOwn ? Boolean(myWatchState?.listened) : undefined}
                        liked={!isOwn ? Boolean(myWatchState?.liked) : undefined}
                      />
                      {isOwn ? (
                        <div className="watchlist-item__controls">
                          <select
                            aria-label={`Prioridad para ${a.title}`}
                            className={`input input--compact watchlist-select watchlist-select--p${prio}`}
                            value={prio}
                            onChange={(e) =>
                              changeWatchPriority(a.mbid, Number(e.target.value) as WatchlistPriority)
                            }
                          >
                            {WATCHLIST_PRIORITIES.map((p) => (
                              <option key={p.value} value={p.value}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => removeWatch(a.mbid)}
                            title="Quitar de Por escuchar"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <span className={`watchlist-prio-tag watchlist-prio-tag--p${prio}`}>
                          Prioridad {meta.label}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ))}

      {tab === 'stats' && stats && (
        <ProfileStats entries={entries || []} stats={stats} />
      )}

      {tab === 'spotify' && spotifyOn && (
        <>
          <section className="section">
            <div className="section__head">
              <h2>Top álbumes</h2>
              <div className="segmented">
                {RANGES.map((r) => (
                  <button
                    key={r.v}
                    id={`top-range-${r.v}`}
                    className={range === r.v ? 'is-active' : ''}
                    onClick={() => setRange(r.v)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
            {top === null ? (
              <SkeletonGrid count={6} />
            ) : top.length === 0 ? (
              <EmptyState>Sin datos de Spotify.</EmptyState>
            ) : (
              <div className="album-grid">{top.map((a) => spotifyCard(a, 'top'))}</div>
            )}
          </section>
          <section className="section">
            <div className="section__head">
              <h2>Álbumes guardados</h2>
            </div>
            {saved === null ? (
              <SkeletonGrid count={6} />
            ) : saved.length === 0 ? (
              <EmptyState>No tienes álbumes guardados.</EmptyState>
            ) : (
              <div className="album-grid">{saved.map((a) => spotifyCard(a, 'saved'))}</div>
            )}
          </section>
        </>
      )}

      {/* Modal selector de puesto Top 5 favoritos */}
      {editingFavSlot !== null && (
        <AlbumPickerModal
          eyebrow="TOP 5 FAVORITOS"
          title={`Elegir álbum favorito #${editingFavSlot}`}
          subtitle="Busca por nombre del álbum o artista, o elige directamente entre tus discos escuchados."
          localAlbums={[...uniqueAlbums]
            .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1))
            .map((e) => ({
              mbid: e.album.mbid,
              title: e.album.title,
              artist: e.album.artist,
              releaseDate: e.album.releaseDate,
              primaryType: e.album.primaryType,
              coverImage: e.album.coverImage || '',
            }))}
          canClear={manualFavorites.some((f) => f.position === editingFavSlot)}
          clearLabel="Vaciar este puesto"
          onSelect={async (m) => {
            await api.setFavoriteAlbum(editingFavSlot, m.mbid);
            const refreshed = await api.getUserProfile(username);
            setProfile(refreshed);
            await refreshUser().catch(() => undefined);
          }}
          onClear={async () => {
            await api.setFavoriteAlbum(editingFavSlot, null);
            const refreshed = await api.getUserProfile(username);
            setProfile(refreshed);
            await refreshUser().catch(() => undefined);
          }}
          onClose={() => setEditingFavSlot(null)}
        />
      )}

      {/* Modal de seguidores / siguiendo */}
      {followModal && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setFollowModal(null)}>
          <div className="modal stack" role="dialog" aria-modal="true">
            <button
              type="button"
              className="modal__close"
              onClick={() => setFollowModal(null)}
              aria-label="Cerrar"
            >
              ×
            </button>
            <div>
              <span className="eyebrow">@{displayUsername}</span>
              <h2>{followModal === 'followers' ? 'Seguidores' : 'Siguiendo'}</h2>
            </div>
            {followList === null ? (
              <SkeletonRows count={3} />
            ) : followList.length === 0 ? (
              <p className="muted small">
                {followModal === 'followers'
                  ? 'Todavía no tiene seguidores.'
                  : 'Todavía no sigue a ningún usuario.'}
              </p>
            ) : (
              <div className="users-list">
                {followList.map((person) => (
                  <UserRow
                    key={person._id}
                    person={person}
                    onNavigate={() => setFollowModal(null)}
                    onFollowChange={(uid, isF) => {
                      setFollowList((prev) =>
                        prev ? prev.map((x) => (x._id === uid ? { ...x, isFollowing: isF } : x)) : prev
                      );
                      if (isOwn) {
                        setFollowInfo((prev) => ({
                          ...prev,
                          followingCount: Math.max(0, prev.followingCount + (isF ? 1 : -1)),
                        }));
                      }
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de edición rápida del perfil */}
      {editing && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setEditing(false)}>
          <form className="modal glass stack" onSubmit={saveEdit} role="dialog" aria-modal="true">
            <button type="button" className="modal__close" onClick={() => setEditing(false)} aria-label="Cerrar">
              ×
            </button>
            <div>
              <span className="eyebrow eyebrow--green">TU PERFIL</span>
              <h2>Editar perfil</h2>
            </div>

            <div className="avatar-upload">
              {editAvatar ? (
                <img src={editAvatar} alt="" className="avatar avatar--lg" />
              ) : (
                <span className="avatar avatar--lg avatar--letter">
                  {(editUsername || displayUsername)[0]?.toUpperCase()}
                </span>
              )}
              <div className="avatar-upload__controls">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={handleAvatarFile}
                />
                <div className="avatar-upload__btns">
                  <Button type="button" size="sm" variant="subtle" onClick={() => avatarInputRef.current?.click()}>
                    📷 Subir foto
                  </Button>
                  {editAvatar && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditAvatar('')}>
                      Quitar
                    </Button>
                  )}
                </div>
                <span className="muted small">Sube una foto desde tu móvil/PC o pega una URL abajo.</span>
              </div>
            </div>

            <Input
              id="edit-profile-username"
              label="Nombre de usuario"
              value={editUsername}
              onChange={(e) => setEditUsername(e.target.value)}
              required
              minLength={3}
              maxLength={30}
            />

            <Input
              id="edit-profile-avatar-url"
              label="URL de imagen (opcional)"
              value={editAvatar.startsWith('data:') ? '' : editAvatar}
              onChange={(e) => setEditAvatar(e.target.value)}
              placeholder="https://…"
            />

            <label className="field" htmlFor="edit-profile-bio">
              <span className="field__label">Bio ({editBio.length}/300)</span>
              <textarea
                id="edit-profile-bio"
                className="input"
                rows={3}
                maxLength={300}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="Tus géneros favoritos, artistas imprescindibles, qué escuchas últimamente…"
              />
            </label>

            <label className="check small">
              <input
                type="checkbox"
                checked={editShowLive}
                onChange={(e) => setEditShowLive(e.target.checked)}
              />
              <span>Mostrar en mi perfil público lo que escucho en directo en Spotify</span>
            </label>

            {editError && <p className="error">{editError}</p>}

            <div className="modal__actions">
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={savingEdit}>
                Guardar cambios
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de gestión de etiquetas (crear, renombrar, añadir álbumes) */}
      {tagModalMode && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && !tagBusy && setTagModalMode(null)}
        >
          <form className="modal glass" onSubmit={handleSaveTagModal} role="dialog" aria-modal="true">
            <button
              type="button"
              className="modal__close"
              onClick={() => !tagBusy && setTagModalMode(null)}
              aria-label="Cerrar"
            >
              ×
            </button>
            <span className="eyebrow eyebrow--green">GESTIÓN DE ETIQUETAS</span>
            <h2 className="mb-sm">
              {tagModalMode === 'rename'
                ? `Renombrar #${tagModalSource}`
                : tagModalMode === 'add-albums'
                  ? `Añadir álbumes a #${tagModalSource}`
                  : 'Crear nueva etiqueta'}
            </h2>

            {tagModalMode !== 'add-albums' && (
              <Input
                id="tag-modal-name"
                label={tagModalMode === 'rename' ? 'Nuevo nombre de la etiqueta' : 'Nombre de la etiqueta'}
                placeholder="Ej: vinilo, noche, favoritos-90s…"
                autoFocus
                required
                value={tagModalName}
                onChange={(e) => setTagModalName(e.target.value)}
              />
            )}

            {tagModalMode === 'rename' && (
              <p className="muted small">
                Se actualizará en todos tus álbumes con #{tagModalSource}. Si ya existe otra etiqueta con el nuevo
                nombre, se fusionarán automáticamente.
              </p>
            )}

            {(tagModalMode === 'create' || tagModalMode === 'add-albums') && (
              <div className="field mt-sm">
                <span className="field__label">
                  Selecciona álbumes de tu colección ({tagSelectedIds.length} seleccionados)
                </span>
                <input
                  type="search"
                  className="input"
                  placeholder="Filtrar tus álbumes por título o artista…"
                  value={tagAlbumQuery}
                  onChange={(e) => setTagAlbumQuery(e.target.value)}
                />
                <div className="tag-album-picker">
                  {tagCandidateAlbums.length === 0 ? (
                    <p className="muted small">No hay álbumes disponibles para añadir.</p>
                  ) : (
                    tagCandidateAlbums.map((entry) => {
                      const checked = tagSelectedIds.includes(entry._id);
                      return (
                        <button
                          key={entry._id}
                          type="button"
                          className={`tag-album-option ${checked ? 'is-selected' : ''}`}
                          onClick={() =>
                            setTagSelectedIds((prev) =>
                              prev.includes(entry._id)
                                ? prev.filter((x) => x !== entry._id)
                                : [...prev, entry._id]
                            )
                          }
                        >
                          <img
                            src={entry.album.coverImage || FALLBACK_COVER}
                            alt=""
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_COVER;
                            }}
                          />
                          <span className="tag-album-option__info">
                            <strong>{entry.album.title}</strong>
                            <small>{entry.album.artist}</small>
                          </span>
                          <span className="tag-album-option__check">{checked ? '✓' : '+'}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {tagError && <p className="error mt-xs">{tagError}</p>}

            <div className="modal__actions">
              <Button type="button" variant="ghost" disabled={tagBusy} onClick={() => setTagModalMode(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={tagBusy}>
                {tagModalMode === 'rename'
                  ? 'Guardar nombre'
                  : tagModalMode === 'add-albums'
                    ? `Añadir (${tagSelectedIds.length})`
                    : `Crear etiqueta (${tagSelectedIds.length})`}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
