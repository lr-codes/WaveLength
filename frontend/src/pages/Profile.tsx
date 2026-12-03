import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import EntryRow from '../components/music/EntryRow';
import AlbumCard from '../components/music/AlbumCard';
import AlbumPickerModal from '../components/music/AlbumPickerModal';
import RatingDistribution, { BarChart } from '../components/music/RatingDistribution';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import { EmptyState, SkeletonGrid, SkeletonRows } from '../components/common/Skeleton';
import { compressAvatarFile, FALLBACK_COVER, yearOf } from '../utils/helpers';
import type {
  Album,
  CustomList,
  LogEntry,
  NowPlaying,
  SpotifyAlbum,
  SpotifyRange,
  User,
  UserStats,
} from '../types';

type Tab = 'overview' | 'albums' | 'diary' | 'lists' | 'watchlist' | 'stats' | 'spotify';
type FavMode = 'top5' | 'genre';
type AlbumSort =
  | 'their_desc'
  | 'their_asc'
  | 'mine_desc'
  | 'avg_desc'
  | 'release_desc'
  | 'release_asc'
  | 'listened_desc'
  | 'title_asc';

const PAGE = 100;
const RANGES: { v: SpotifyRange; label: string }[] = [
  { v: 'short_term', label: '4 semanas' },
  { v: 'medium_term', label: '6 meses' },
  { v: 'long_term', label: 'Siempre' },
];

export default function Profile() {
  const { username = '' } = useParams();
  const navigate = useNavigate();
  const { user: me, setUser, refreshUser, logout } = useAuth();
  const { openLog, openListeningPicker, version } = useLogModal();

  const [profile, setProfile] = useState<{ user: User; stats: UserStats } | null>(null);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [lists, setLists] = useState<CustomList[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<Tab>('overview');

  // Spotify en directo público del perfil visitado
  const [liveSpotify, setLiveSpotify] = useState<NowPlaying | null>(null);

  // Favoritos: Top 5 vs Por género + selector de hueco Top 5
  const [favMode, setFavMode] = useState<FavMode>('top5');
  const [selectedFavGenre, setSelectedFavGenre] = useState<string>('');
  const [editingFavSlot, setEditingFavSlot] = useState<number | null>(null);

  // Todos los álbumes: ordenación y filtros + mapa de mis notas para comparar
  const [albumSort, setAlbumSort] = useState<AlbumSort>('their_desc');
  const [albumGenreFilter, setAlbumGenreFilter] = useState<string>('all');
  const [albumQuery, setAlbumQuery] = useState('');
  const [myRatings, setMyRatings] = useState<Record<string, number>>({});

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

  useEffect(() => {
    setEntries(null);
    setPage(1);
    api
      .getUserDiary(username, 1, PAGE)
      .then((r) => {
        setEntries(r.entries);
        setTotal(r.total);
      })
      .catch(() => setEntries([]));
  }, [username, version]);

  useEffect(() => {
    setLists(null);
    const loader = isOwn ? api.getMyLists() : api.getUserLists(username);
    loader.then(setLists).catch(() => setLists([]));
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

  // Cargar mapa de mis propias notas cuando visito otro perfil (para ordenar por «Mi nota»)
  useEffect(() => {
    if (!me || isOwn) {
      setMyRatings({});
      return;
    }
    api.getMyRatingsMap().then(setMyRatings).catch(() => setMyRatings({}));
  }, [me, isOwn, version]);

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
  const watchlist = u?.wantToListen || [];

  // Colección deduplicada de álbumes escuchados por este usuario (conservando última nota y fecha)
  const uniqueAlbums = useMemo(() => {
    const map = new Map<string, LogEntry>();
    for (const e of entries || []) {
      if (!e.album?.mbid) continue;
      const existing = map.get(e.album.mbid);
      if (!existing) {
        map.set(e.album.mbid, e);
      } else if (existing.rating == null && e.rating != null) {
        map.set(e.album.mbid, { ...existing, rating: e.rating });
      }
    }
    return Array.from(map.values());
  }, [entries]);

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

  // Lista filtrada y ordenada para la sección «Todos los álbumes»
  const sortedFilteredAlbums = useMemo(() => {
    const q = albumQuery.trim().toLowerCase();
    const list = uniqueAlbums.filter((e) => {
      if (albumGenreFilter !== 'all') {
        const hasGenre = (e.album.genres || []).some(
          (g) => g.toLowerCase() === albumGenreFilter.toLowerCase()
        );
        if (!hasGenre) return false;
      }
      if (q) {
        const hit =
          e.album.title.toLowerCase().includes(q) || e.album.artist.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const myScore = (e: LogEntry) => (isOwn ? (e.rating ?? -1) : (myRatings[e.album.mbid] ?? -1));

    list.sort((a, b) => {
      switch (albumSort) {
        case 'their_desc':
          return (b.rating ?? -1) - (a.rating ?? -1);
        case 'their_asc':
          return (a.rating ?? 99) - (b.rating ?? 99);
        case 'mine_desc':
          return myScore(b) - myScore(a);
        case 'avg_desc':
          return (b.album.averageRating || 0) - (a.album.averageRating || 0);
        case 'release_desc':
          return (b.album.releaseDate || '0000').localeCompare(a.album.releaseDate || '0000');
        case 'release_asc':
          return (a.album.releaseDate || '9999').localeCompare(b.album.releaseDate || '9999');
        case 'title_asc':
          return a.album.title.localeCompare(b.album.title, 'es');
        case 'listened_desc':
        default:
          return new Date(b.listenedAt).getTime() - new Date(a.listenedAt).getTime();
      }
    });

    return list;
  }, [uniqueAlbums, albumGenreFilter, albumQuery, albumSort, isOwn, myRatings]);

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

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const loadMore = async () => {
    const next = page + 1;
    const r = await api.getUserDiary(username, next, PAGE);
    setEntries((xs) => [...(xs || []), ...r.entries]);
    setPage(next);
  };

  const del = async (id: string) => {
    if (!confirm('¿Eliminar esta entrada del diario?')) return;
    await api.deleteEntry(id);
    setEntries((xs) => (xs || []).filter((e) => e._id !== id));
    setTotal((t) => Math.max(0, t - 1));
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
    'diary',
    'lists',
    'watchlist',
    'stats',
    ...(spotifyOn ? (['spotify'] as Tab[]) : []),
  ];
  const tabLabels: Record<Tab, string> = {
    overview: 'Perfil',
    albums: `Todos los álbumes${uniqueAlbums.length ? ` (${uniqueAlbums.length})` : ''}`,
    diary: 'Diario',
    lists: 'Listas',
    watchlist: 'Por escuchar',
    stats: 'Estadísticas',
    spotify: 'Spotify',
  };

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
          <h1>@{displayUsername}</h1>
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
          {isOwn && (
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
          )}
        </div>
        <div className="profile-stats">
          <div>
            <strong>{stats?.total ?? '–'}</strong>
            <span>escuchas</span>
          </div>
          <div>
            <strong>{stats?.avgRating != null ? stats.avgRating.toFixed(2) : '–'}</strong>
            <span>media</span>
          </div>
          <div>
            <strong>{lists ? lists.length : '–'}</strong>
            <span>listas</span>
          </div>
          <div>
            <strong>{watchlist.length}</strong>
            <span>pendientes</span>
          </div>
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
              <Link to={`/album/${liveSpotify.album.mbid}`} className="btn btn--subtle btn--sm">
                Ver álbum →
              </Link>
            )}
          </div>
        </section>
      )}

      {/* 4. ÁLBUM QUE ESTÁ ESCUCHANDO AHORA (fijado por el usuario en su perfil) */}
      {currentListeningAlbum ? (
        <section className="profile-now-card card" aria-label="Álbum escuchando ahora">
          <Link to={`/album/${currentListeningAlbum.mbid}`} className="profile-now-card__cover-link">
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
            <Link to={`/album/${currentListeningAlbum.mbid}`} className="profile-now-card__title">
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
            <Link to={`/album/${currentListeningAlbum.mbid}`} className="btn btn--subtle btn--sm">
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
            onClick={() => setTab(t)}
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
                  {albumsBySelectedGenre.map((e) => (
                    <AlbumCard
                      key={e.album.mbid}
                      mbid={e.album.mbid}
                      title={e.album.title}
                      artist={e.album.artist}
                      coverImage={e.album.coverImage}
                      releaseDate={e.album.releaseDate}
                      rating={e.rating}
                    />
                  ))}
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
                {uniqueAlbums.slice(0, 8).map((e) => (
                  <AlbumCard
                    key={e.album.mbid}
                    mbid={e.album.mbid}
                    title={e.album.title}
                    artist={e.album.artist}
                    coverImage={e.album.coverImage}
                    releaseDate={e.album.releaseDate}
                    rating={e.rating}
                  />
                ))}
              </div>
            )}
          </section>

          {/* 7. ACCESO DIRECTO A TODOS LOS ÁLBUMES (con ordenación y filtros) */}
          {uniqueAlbums.length > 0 && (
            <section className="card profile-all-cta">
              <div>
                <h3>Explorar todos los álbumes de @{displayUsername}</h3>
                <p className="muted small">
                  Ordena sus {uniqueAlbums.length} álbumes por nota, tu nota, nota media, fecha de salida o filtra por género.
                </p>
              </div>
              <Button id="profile-open-all-albums" onClick={goToAllAlbums}>
                Ver todos los álbumes →
              </Button>
            </section>
          )}
        </div>
      )}

      {/* PESTAÑA TODOS LOS ÁLBUMES (con ordenación avanzada y filtro por género) */}
      {tab === 'albums' && (
        <section className="section">
          <div className="albums-toolbar card">
            <input
              type="search"
              className="input albums-toolbar__search"
              placeholder="Filtrar por álbum o artista…"
              value={albumQuery}
              onChange={(e) => setAlbumQuery(e.target.value)}
            />

            <select
              aria-label="Ordenar álbumes"
              className="input albums-toolbar__select"
              value={albumSort}
              onChange={(e) => setAlbumSort(e.target.value as AlbumSort)}
            >
              <option value="their_desc">{isOwn ? 'Mi nota: mayor a menor' : 'Su nota: mayor a menor'}</option>
              <option value="their_asc">{isOwn ? 'Mi nota: menor a mayor' : 'Su nota: menor a mayor'}</option>
              {!isOwn && me && <option value="mine_desc">Mi nota: mayor a menor</option>}
              <option value="avg_desc">Nota promedio (comunidad)</option>
              <option value="release_desc">Fecha de salida: más recientes</option>
              <option value="release_asc">Fecha de salida: más antiguos</option>
              <option value="listened_desc">Escuchado recientemente</option>
              <option value="title_asc">Título (A–Z)</option>
            </select>

            <select
              aria-label="Filtrar por género"
              className="input albums-toolbar__select"
              value={albumGenreFilter}
              onChange={(e) => setAlbumGenreFilter(e.target.value)}
            >
              <option value="all">Todos los géneros</option>
              {userGenres.map(({ genre, count }) => (
                <option key={genre} value={genre}>
                  {genre} ({count})
                </option>
              ))}
            </select>
          </div>

          {entries === null ? (
            <SkeletonGrid />
          ) : sortedFilteredAlbums.length === 0 ? (
            <EmptyState>No hay álbumes que coincidan con esos filtros.</EmptyState>
          ) : (
            <div className="album-grid">
              {sortedFilteredAlbums.map((e) => {
                const mine = !isOwn ? myRatings[e.album.mbid] : undefined;
                const badgeParts: string[] = [];
                if (mine != null) badgeParts.push(`Tú: ${mine.toFixed(1)}★`);
                else if (albumSort === 'avg_desc' && e.album.ratingCount > 0) {
                  badgeParts.push(`Media: ${e.album.averageRating.toFixed(1)}★`);
                }
                return (
                  <AlbumCard
                    key={e.album.mbid}
                    mbid={e.album.mbid}
                    title={e.album.title}
                    artist={e.album.artist}
                    coverImage={e.album.coverImage}
                    releaseDate={e.album.releaseDate}
                    rating={e.rating}
                    badge={badgeParts[0]}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'diary' &&
        (entries === null ? (
          <SkeletonRows />
        ) : entries.length === 0 ? (
          <EmptyState>
            <p>{isOwn ? 'Tu diario está vacío todavía.' : 'Este diario está vacío.'}</p>
            {isOwn && (
              <div className="mt">
                <Button onClick={() => openLog({ mbid: null, title: '', artist: '' })}>
                  ＋ Registrar mi primer álbum
                </Button>
              </div>
            )}
          </EmptyState>
        ) : (
          <div className="stack">
            {entries.map((e) => (
              <EntryRow
                key={e._id}
                entry={e}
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
            ))}
            {entries.length < total && (
              <Button id="profile-load-more" variant="ghost" onClick={loadMore}>
                Cargar más
              </Button>
            )}
          </div>
        ))}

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
          <div className="album-grid">
            {watchlist.map((a) => (
              <div key={a.mbid} className="watchlist-item">
                <AlbumCard
                  mbid={a.mbid}
                  title={a.title}
                  artist={a.artist}
                  coverImage={a.coverImage}
                  releaseDate={a.releaseDate}
                />
                {isOwn && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm btn--block mt-sm"
                    onClick={() => removeWatch(a.mbid)}
                  >
                    Quitar
                  </button>
                )}
              </div>
            ))}
          </div>
        ))}

      {tab === 'stats' && stats && (
        <div className="stats-grid">
          <div className="card glass">
            <p className="eyebrow">Valoración media</p>
            <p className="big-number gradient-text">{stats.avgRating != null ? stats.avgRating.toFixed(2) : '–'}</p>
            <p className="muted small">{stats.total} escuchas registradas</p>
          </div>
          <div className="card glass">
            <p className="eyebrow">Distribución de notas</p>
            <RatingDistribution distribution={stats.distribution || {}} height={130} />
          </div>
          <div className="card glass span-2">
            <p className="eyebrow">Escuchas por año</p>
            <BarChart data={stats.byYear || {}} />
          </div>
        </div>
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
          subtitle="Selecciona uno de tus 5 discos favoritos de todos los tiempos para mostrarlo en tu perfil."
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
    </div>
  );
}
