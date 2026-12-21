import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import { useAlbumActions } from '../context/AlbumActionsContext';
import { useLongPressOverlays } from '../context/LongPressContext';
import { useLongPress } from '../hooks/useLongPress';
import type { AlbumTransitionPayload } from '../context/AlbumTransitionContext';
import StarRating from '../components/common/StarRating';
import RatingDistribution from '../components/music/RatingDistribution';
import EntryRow from '../components/music/EntryRow';
import Button from '../components/common/Button';
import { HeartIcon, VinylIcon } from '../components/common/MusicIcons';
import { EmptyState, SkeletonRows } from '../components/common/Skeleton';
import { FALLBACK_COVER, formatDate, formatDuration, priorityMeta, WATCHLIST_PRIORITIES } from '../utils/helpers';
import type { Album, AlbumFriendActivity, AlbumMe, LogEntry, WatchlistPriority } from '../types';

type ReviewSort = 'recent' | 'helpful' | 'highest' | 'lowest';
type ReviewFilter = 'all' | 'high' | 'mid' | 'low';

export default function AlbumDetail() {
  const { mbid = '' } = useParams();
  const location = useLocation();
  const preload = (location.state as { preloadAlbum?: AlbumTransitionPayload } | null)?.preloadAlbum;
  const { user, refreshUser } = useAuth();
  const { openLog, notifyChange, version } = useLogModal();
  const { openRecommendModal } = useAlbumActions();
  const { openCoverInspect, openArtistPeek } = useLongPressOverlays();
  const navigate = useNavigate();
  const [album, setAlbum] = useState<Album | null>(() =>
    preload && preload.mbid === mbid
      ? {
          _id: mbid,
          mbid,
          title: preload.title,
          artist: preload.artist,
          coverImage: preload.coverImage,
          releaseDate: preload.releaseDate,
          genres: [],
          averageRating: 0,
          ratingCount: 0,
        }
      : null
  );
  const [tracksLoading, setTracksLoading] = useState(true);
  const [me, setMe] = useState<AlbumMe | null>(null);
  const [friendsActivity, setFriendsActivity] = useState<AlbumFriendActivity | null>(null);
  const [reviews, setReviews] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState('');
  const [wlBusy, setWlBusy] = useState(false);
  const [listenedBusy, setListenedBusy] = useState(false);
  const [likedBusy, setLikedBusy] = useState(false);
  const [listeningBusy, setListeningBusy] = useState(false);
  const [likeAnim, setLikeAnim] = useState(false);
  const [listenedAnim, setListenedAnim] = useState(false);
  const [watchAnim, setWatchAnim] = useState(false);
  const [listeningAnim, setListeningAnim] = useState(false);
  const [vinylPeek, setVinylPeek] = useState(false);

  const pulseAnim = (setter: (v: boolean) => void) => {
    setter(false);
    requestAnimationFrame(() => {
      setter(true);
      window.setTimeout(() => setter(false), 720);
    });
  };

  const [sortBy, setSortBy] = useState<ReviewSort>('recent');
  const [filterBy, setFilterBy] = useState<ReviewFilter>('all');

  const coverLongPress = useLongPress(
    () => {
      if (!album) return;
      openCoverInspect({
        mbid: album.mbid,
        title: album.title,
        artist: album.artist,
        coverImage: album.coverImage,
        releaseDate: album.releaseDate,
        rating: me?.rating ?? (album.averageRating > 0 ? album.averageRating : null),
      });
    },
    { disabled: !album }
  );

  const artistLongPress = useLongPress(
    () => {
      if (!album) return;
      openArtistPeek({ name: album.artist, id: album.artistMbid });
    },
    { disabled: !album }
  );

  useEffect(() => {
    let alive = true;
    const pre = (location.state as { preloadAlbum?: AlbumTransitionPayload } | null)?.preloadAlbum;
    if (pre && pre.mbid === mbid) {
      setAlbum({
        _id: mbid,
        mbid,
        title: pre.title,
        artist: pre.artist,
        coverImage: pre.coverImage,
        releaseDate: pre.releaseDate,
        genres: [],
        averageRating: 0,
        ratingCount: 0,
      });
      document.title = `${pre.title} · ${pre.artist} · Wavelength`;
    } else {
      setAlbum(null);
    }
    setTracksLoading(true);
    setError('');
    api
      .getAlbum(mbid)
      .then((a) => {
        if (!alive) return;
        setAlbum(a);
        document.title = `${a.title} · ${a.artist} · Wavelength`;
      })
      .catch((err) => alive && setError(api.errorMessage(err, 'No se pudo cargar el álbum')))
      .finally(() => alive && setTracksLoading(false));
    return () => {
      alive = false;
    };
  }, [mbid, location.state]);

  const loadMine = useCallback(() => {
    api
      .getAlbumReviews(mbid)
      .then(setReviews)
      .catch(() => setReviews([]));
    if (user) {
      api
        .getAlbumMe(mbid, album?.artist, album?.title)
        .then(setMe)
        .catch(() => setMe(null));
    }
    api
      .getAlbum(mbid)
      .then(setAlbum)
      .catch(() => undefined);
  }, [mbid, user, album?.artist, album?.title]);

  useEffect(() => {
    loadMine();
  }, [loadMine, version]);

  useEffect(() => {
    if (!user || !mbid) {
      setFriendsActivity(null);
      return;
    }
    let alive = true;
    api
      .getAlbumFriendsActivity(mbid, album?.artist, album?.title)
      .then((data) => alive && setFriendsActivity(data))
      .catch(() => alive && setFriendsActivity({ listened: [], wantToListen: [] }));
    return () => {
      alive = false;
    };
  }, [user, mbid, album?.artist, album?.title, version]);

  const toggleListened = async () => {
    if (!user) return navigate('/login');
    if (!album || listenedBusy) return;
    setListenedBusy(true);
    try {
      const existing = me?.entries || [];
      if (existing.length === 0) {
        pulseAnim(setListenedAnim);
        await api.createEntry({
          mbid: album.mbid,
          rating: null,
          collectionOnly: true,
          fallbackMeta: {
            title: album.title,
            artist: album.artist,
            coverImage: album.coverImage,
            releaseDate: album.releaseDate,
          },
        });
        notifyChange(`«${album.title}» añadido a tu colección como escuchado`);
        loadMine();
      } else {
        const simpleOnly = existing.every((e) => e.rating == null && !e.review?.trim());
        if (simpleOnly) {
          for (const e of existing) {
            await api.deleteEntry(e._id);
          }
          notifyChange(`«${album.title}» quitado de escuchados`);
          loadMine();
        } else {
          // Ya tiene nota o reseña: abrir el modal para editar en lugar de borrar accidentalmente
          openEdit(existing[0]);
        }
      }
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setListenedBusy(false);
    }
  };

  const isAlbumLiked = Boolean(me?.entries?.some((e) => e.liked));

  const toggleAlbumLike = async () => {
    if (!user) return navigate('/login');
    if (!album || likedBusy) return;
    const nextLiked = !isAlbumLiked;
    if (nextLiked) pulseAnim(setLikeAnim);
    setLikedBusy(true);
    // Actualización optimista inmediata
    setMe((prev) =>
      prev
        ? {
            ...prev,
            entries:
              prev.entries.length > 0
                ? prev.entries.map((e, idx) => (idx === 0 ? { ...e, liked: nextLiked } : e))
                : prev.entries,
          }
        : prev
    );
    try {
      await api.toggleAlbumLike(album.mbid, nextLiked, {
        title: album.title,
        artist: album.artist,
        coverImage: album.coverImage,
        releaseDate: album.releaseDate,
      });
      notifyChange(nextLiked ? `♥ Te gusta «${album.title}»` : `Like quitado de «${album.title}»`);
      loadMine();
    } catch (err) {
      alert(api.errorMessage(err));
      loadMine();
    } finally {
      setLikedBusy(false);
    }
  };

  const isCurrentlyListening = Boolean(album && user?.currentlyListening?.mbid === album.mbid);

  const toggleCurrentlyListening = async () => {
    if (!user) return navigate('/login');
    if (!album || listeningBusy) return;
    const next = !isCurrentlyListening;
    if (next) pulseAnim(setListeningAnim);
    setListeningBusy(true);
    try {
      await api.setCurrentlyListening(next ? album.mbid : null);
      await refreshUser().catch(() => undefined);
      notifyChange(
        next ? `Ahora escuchando: «${album.title}»` : `«${album.title}» quitado de Escuchando ahora`
      );
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setListeningBusy(false);
    }
  };

  const toggleWatchlist = async () => {
    if (!user) return navigate('/login');
    if (!me) return;
    setWlBusy(true);
    try {
      if (me.wantToListen) {
        await api.removeFromWatchlist(mbid);
        setMe({ ...me, wantToListen: false, watchlistPriority: undefined });
      } else {
        pulseAnim(setWatchAnim);
        const r = await api.addToWatchlist(mbid, 2);
        setMe({ ...me, wantToListen: true, watchlistPriority: r.priority });
      }
      await refreshUser().catch(() => undefined);
    } finally {
      setWlBusy(false);
    }
  };

  const changeWatchlistPriority = async (priority: WatchlistPriority) => {
    if (!user || !me?.wantToListen) return;
    setMe({ ...me, watchlistPriority: priority });
    try {
      await api.updateWatchlistPriority(mbid, priority);
      await refreshUser().catch(() => undefined);
      notifyChange(`Prioridad actualizada a ${priorityMeta(priority).label}`);
    } catch (err) {
      alert(api.errorMessage(err));
      loadMine();
    }
  };

  const openEdit = (entry: LogEntry) => {
    if (!album) return;
    openLog({
      mbid: album.mbid,
      title: album.title,
      artist: album.artist,
      coverImage: album.coverImage,
      editEntry: { ...entry, album },
    });
  };

  const del = async (id: string) => {
    if (!confirm('¿Eliminar esta entrada del diario?')) return;
    await api.deleteEntry(id);
    loadMine();
  };

  const handleLikeChange = (id: string, liked: boolean, count: number) => {
    setReviews((prev) =>
      prev ? prev.map((r) => (r._id === id ? { ...r, likedByMe: liked, likesCount: count } : r)) : prev
    );
  };

  const filteredReviews = useMemo(() => {
    const list = [...(reviews || [])];
    const filtered = list.filter((r) => {
      if (filterBy === 'all') return true;
      if (r.rating == null) return false;
      if (filterBy === 'high') return r.rating >= 4;
      if (filterBy === 'mid') return r.rating >= 3 && r.rating < 4;
      return r.rating < 3;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'helpful') {
        const diff = (b.likesCount || 0) - (a.likesCount || 0);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'highest') {
        const diff = (b.rating ?? -1) - (a.rating ?? -1);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'lowest') {
        const diff = (a.rating ?? 99) - (b.rating ?? 99);
        if (diff !== 0) return diff;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return filtered;
  }, [reviews, sortBy, filterBy]);

  if (error) {
    return (
      <div className="container page">
        <EmptyState>{error}</EmptyState>
      </div>
    );
  }
  if (!album) {
    return (
      <div className="container page">
        <div className="album-hero">
          <div className="skeleton skeleton--cover album-hero__cover" />
          <div className="grow">
            <div className="skeleton skeleton--title" />
            <SkeletonRows count={3} />
          </div>
        </div>
      </div>
    );
  }

  const distribution: Record<string, number> = {};
  (reviews || []).forEach((r) => {
    if (r.rating != null) distribution[String(r.rating)] = (distribution[String(r.rating)] || 0) + 1;
  });
  const totalLength = album.tracks?.reduce((s, t) => s + (t.length || 0), 0) || 0;

  return (
    <div className="album-page">
      <div
        className="album-backdrop"
        style={{ backgroundImage: `url(${album.coverImage || FALLBACK_COVER})` }}
        aria-hidden
      />
      <div className="container page">
        <section className="album-hero">
          <div
            className={`album-hero__sleeve ${vinylPeek ? 'is-vinyl-out' : ''} ${coverLongPress.pressing ? 'is-pressing' : ''}`}
            {...coverLongPress.handlers}
            onClick={(e) => {
              if (coverLongPress.consumeClick(e)) return;
              setVinylPeek((v) => !v);
            }}
            title="Pulsa para sacar el vinilo · Mantén pulsado para ver portada y compartir tarjeta"
          >
            <div className="album-vinyl album-vinyl--hero" aria-hidden="true">
              <span className="album-vinyl__disc">
                <span
                  className="album-vinyl__tint"
                  style={{ backgroundImage: `url(${album.coverImage || FALLBACK_COVER})` }}
                />
                <span className="album-vinyl__grooves" />
                <span
                  className="album-vinyl__label"
                  style={{ backgroundImage: `url(${album.coverImage || FALLBACK_COVER})` }}
                />
                <span className="album-vinyl__hole" />
              </span>
            </div>
            <img
              className="album-hero__cover"
              src={album.coverImage || FALLBACK_COVER}
              alt={`Portada de ${album.title}`}
              onError={(e) => {
                e.currentTarget.src = FALLBACK_COVER;
              }}
            />
          </div>
          <div className="album-hero__info">
            <p className="eyebrow">
              {album.primaryType || 'Álbum'}
              {album.secondaryTypes?.length ? ` · ${album.secondaryTypes.join(', ')}` : ''}
            </p>
            <h1>{album.title}</h1>
            <p className="album-hero__artist">
              <Link
                to={`/artist/name/${encodeURIComponent(album.artist)}`}
                className="album-hero__artist-link"
                {...artistLongPress.handlers}
                onClick={(e) => {
                  if (artistLongPress.consumeClick(e)) return;
                }}
              >
                {album.artist}
              </Link>
            </p>
            <p className="muted">
              {album.releaseDate && formatDate(album.releaseDate)}
              {album.tracks?.length ? ` · ${album.tracks.length} pistas` : ''}
              {totalLength ? ` · ${Math.round(totalLength / 60000)} min` : ''}
            </p>
            {album.genres?.length > 0 && (
              <div className="tags">
                {album.genres.map((g) => (
                  <Link
                    key={g}
                    to={`/search?genre=${encodeURIComponent(g)}`}
                    className="chip chip--tag-link"
                    title={`Explorar ${g}`}
                  >
                    {g}
                  </Link>
                ))}
              </div>
            )}

            <div className="album-hero__actions">
              <Button
                id="album-log-btn"
                onClick={() =>
                  user
                    ? openLog({
                        mbid: album.mbid,
                        title: album.title,
                        artist: album.artist,
                        coverImage: album.coverImage,
                      })
                    : navigate('/login')
                }
              >
                ＋ Añadir al diario
              </Button>
              <Button
                id="album-listened-btn"
                variant={me && me.entries.length > 0 ? 'subtle' : 'ghost'}
                className={`btn--anim-target ${me && me.entries.length > 0 ? 'btn--listened' : ''} ${listenedAnim ? 'is-anim-vinyl' : ''}`}
                loading={listenedBusy}
                onClick={toggleListened}
                title={
                  me && me.entries.length > 0
                    ? me.entries.every((e) => e.rating == null && !e.review?.trim())
                      ? 'Pulsa para quitar de escuchados'
                      : 'Ya escuchado (pulsa para editar tu entrada)'
                    : 'Añadir a tu colección como escuchado sin nota ni entrada en diario'
                }
              >
                <span className="btn-anim-icon btn-anim-icon--vinyl">
                  <VinylIcon size={16} filled={Boolean(me && me.entries.length > 0)} />
                </span>
                <span>{me && me.entries.length > 0 ? 'Escuchado' : 'No escuchado'}</span>
              </Button>
              <Button
                id="album-like-btn"
                variant={isAlbumLiked ? 'subtle' : 'ghost'}
                className={`btn--anim-target ${isAlbumLiked ? 'btn--liked' : ''} ${likeAnim ? 'is-anim-heart' : ''}`}
                loading={likedBusy}
                onClick={toggleAlbumLike}
                title={isAlbumLiked ? 'Quitar me gusta' : 'Dar me gusta a este álbum'}
              >
                <span className="btn-anim-icon btn-anim-icon--heart">
                  <HeartIcon size={17} filled={isAlbumLiked} />
                </span>
                <span>Me gusta</span>
              </Button>
              <Button
                id="album-listening-now-btn"
                variant={isCurrentlyListening ? 'subtle' : 'ghost'}
                className={`btn--anim-target ${isCurrentlyListening ? 'btn--listening' : ''} ${listeningAnim ? 'is-anim-watch' : ''}`}
                loading={listeningBusy}
                onClick={toggleCurrentlyListening}
                title={
                  isCurrentlyListening
                    ? 'Quitar de Escuchando ahora en tu perfil'
                    : 'Fijar este álbum como Escuchando ahora en tu perfil'
                }
              >
                <span className="btn-anim-icon btn-anim-icon--watch" aria-hidden>
                  🎧
                </span>
                <span>{isCurrentlyListening ? 'Escuchando ahora' : 'Poner escuchando'}</span>
              </Button>
              <Button
                id="album-watchlist-btn"
                variant={me?.wantToListen ? 'subtle' : 'ghost'}
                className={`btn--anim-target ${watchAnim ? 'is-anim-watch' : ''}`}
                loading={wlBusy}
                onClick={toggleWatchlist}
                title={
                  me?.wantToListen
                    ? 'Quitar de Por escuchar (tu valoración y diario no se borran)'
                    : me && me.entries.length > 0
                      ? 'Añadir a Por escuchar para volver a escucharlo sin perder tu nota'
                      : 'Guardar en Por escuchar'
                }
              >
                <span className="btn-anim-icon btn-anim-icon--watch" aria-hidden>
                  {me?.wantToListen ? '✓' : '⏱'}
                </span>
                <span>
                  {me?.wantToListen
                    ? 'En Por escuchar'
                    : me && me.entries.length > 0
                      ? 'Escuchar de nuevo'
                      : 'Por escuchar'}
                </span>
              </Button>
              <Button
                id="album-recommend-btn"
                variant="ghost"
                onClick={() =>
                  user
                    ? openRecommendModal({
                        mbid: album.mbid,
                        title: album.title,
                        artist: album.artist,
                        coverImage: album.coverImage,
                        releaseDate: album.releaseDate,
                      })
                    : navigate('/login')
                }
                title="Recomendar este álbum a un amigo"
              >
                <span aria-hidden>💌</span>
                <span>Recomendar</span>
              </Button>
              {me?.wantToListen && (
                <select
                  aria-label="Prioridad en Por escuchar"
                  className={`input input--compact watchlist-select watchlist-select--p${me.watchlistPriority ?? 2}`}
                  value={me.watchlistPriority ?? 2}
                  onChange={(e) => changeWatchlistPriority(Number(e.target.value) as WatchlistPriority)}
                >
                  {WATCHLIST_PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      Prioridad: {p.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <aside className="rating-card">
            <p className="eyebrow">Comunidad Wavelength</p>
            <div className="rating-card__avg">
              <span className="rating-card__num">{album.ratingCount ? album.averageRating.toFixed(1) : '–'}</span>
              <div>
                <StarRating value={album.averageRating || 0} size={16} />
                <small className="muted">
                  {album.ratingCount
                    ? `${album.ratingCount} ${album.ratingCount === 1 ? 'valoración' : 'valoraciones'}`
                    : 'Sin valoraciones aún'}
                </small>
              </div>
            </div>
            {reviews && reviews.some((r) => r.rating != null) && (
              <RatingDistribution distribution={distribution} height={70} />
            )}

            <div className="rating-card__ext">
              <p className="eyebrow">Nota media general</p>
              {album.externalRating != null && (album.externalRatingCount || 0) > 0 ? (
                <div className="rating-card__ext-row">
                  <span className="rating-card__ext-num">{album.externalRating.toFixed(1)}</span>
                  <div>
                    <StarRating value={album.externalRating} size={14} />
                    <small className="muted">
                      {album.externalRatingCount}{' '}
                      {album.externalRatingCount === 1 ? 'voto' : 'votos'}
                    </small>
                  </div>
                </div>
              ) : tracksLoading ? (
                <span className="muted small">Consultando nota general…</span>
              ) : (
                <div className="rating-card__ext-row">
                  <span className="rating-card__ext-num muted">–</span>
                  <small className="muted">Sin votos generales registrados</small>
                </div>
              )}
            </div>

            {user && me && (
              <div className="rating-card__mine">
                <p className="eyebrow">Tu valoración</p>
                {me.rating != null ? (
                  <StarRating value={me.rating} size={20} />
                ) : me.entries.length > 0 ? (
                  <span className="album-listened-pill">✓ Escuchado (sin nota)</span>
                ) : (
                  <span className="muted small">Aún no lo has escuchado</span>
                )}
              </div>
            )}
          </aside>
        </section>

        {user &&
          friendsActivity &&
          (friendsActivity.listened.length > 0 || friendsActivity.wantToListen.length > 0) && (
            <section className="album-friends card" aria-label="Actividad de amigos">
              {friendsActivity.listened.length > 0 && (
                <div className="album-friends__group">
                  <span className="section__label">
                    ESCUCHADO POR AMIGOS ({friendsActivity.listened.length})
                  </span>
                  <div className="album-friends__list">
                    {friendsActivity.listened.map((f) => (
                      <Link
                        key={f.user._id}
                        to={`/u/${encodeURIComponent(f.user.username)}`}
                        className="album-friend-pill"
                      >
                        {f.user.profilePicture ? (
                          <img
                            src={f.user.profilePicture}
                            alt={`@${f.user.username}`}
                            className="avatar avatar--xs"
                          />
                        ) : (
                          <span className="avatar avatar--xs avatar--letter">
                            {f.user.username[0]?.toUpperCase()}
                          </span>
                        )}
                        <div className="album-friend-pill__meta">
                          <strong>@{f.user.username}</strong>
                          <span className="album-friend-pill__sub">
                            {f.rating != null ? (
                              <>
                                <StarRating value={f.rating} size={12} />
                                <span className="album-friend-pill__score">{f.rating.toFixed(1)}</span>
                              </>
                            ) : (
                              <span className="muted small">✓ Escuchado</span>
                            )}
                            {f.liked && <span className="album-friend-pill__heart" aria-label="Favorito">♥</span>}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {friendsActivity.wantToListen.length > 0 && (
                <div className="album-friends__group">
                  <span className="section__label">
                    QUIEREN ESCUCHARLO ({friendsActivity.wantToListen.length})
                  </span>
                  <div className="album-friends__list">
                    {friendsActivity.wantToListen.map((f) => (
                      <Link
                        key={f.user._id}
                        to={`/u/${encodeURIComponent(f.user.username)}`}
                        className="album-friend-pill album-friend-pill--want"
                      >
                        {f.user.profilePicture ? (
                          <img
                            src={f.user.profilePicture}
                            alt={`@${f.user.username}`}
                            className="avatar avatar--xs"
                          />
                        ) : (
                          <span className="avatar avatar--xs avatar--letter">
                            {f.user.username[0]?.toUpperCase()}
                          </span>
                        )}
                        <div className="album-friend-pill__meta">
                          <strong>@{f.user.username}</strong>
                          <span className="muted small">
                            ⏱ Por escuchar
                            {f.priority && f.priority >= 3 ? ` · ${priorityMeta(f.priority).label}` : ''}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

        <div className="two-col">
          <section className="section">
            <div className="section__head">
              <div>
                <h2>
                  Reseñas {reviews && reviews.length > 0 && <span className="muted small">({reviews.length})</span>}
                </h2>
              </div>
              <Button
                id="album-write-review-btn"
                size="sm"
                variant="subtle"
                onClick={() =>
                  user
                    ? openLog({
                        mbid: album.mbid,
                        title: album.title,
                        artist: album.artist,
                        coverImage: album.coverImage,
                        focusReview: true,
                      })
                    : navigate('/login')
                }
              >
                ✍️ Escribir reseña
              </Button>
            </div>

            {reviews && reviews.length > 0 && (
              <div className="review-controls">
                <div className="review-filters" role="group" aria-label="Filtrar reseñas por nota">
                  {(
                    [
                      ['all', 'Todas'],
                      ['high', '4★+'],
                      ['mid', '3★'],
                      ['low', '≤2.5★'],
                    ] as [ReviewFilter, string][]
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`chip chip--toggle ${filterBy === k ? 'chip--on' : ''}`}
                      onClick={() => setFilterBy(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Ordenar reseñas"
                  className="input review-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ReviewSort)}
                >
                  <option value="recent">Más recientes</option>
                  <option value="helpful">Más útiles</option>
                  <option value="highest">Nota más alta</option>
                  <option value="lowest">Nota más baja</option>
                </select>
              </div>
            )}

            {reviews === null ? (
              <SkeletonRows count={3} />
            ) : reviews.length === 0 ? (
              <EmptyState>
                <p>Nadie ha reseñado este álbum todavía.</p>
                <p className="small muted mt-xs">¡Sé el primero en compartir qué te pareció!</p>
              </EmptyState>
            ) : filteredReviews.length === 0 ? (
              <EmptyState>No hay reseñas con ese filtro de nota.</EmptyState>
            ) : (
              <div className="stack">
                {filteredReviews.map((r) => {
                  const isMine =
                    !!user &&
                    (typeof r.user === 'string' ? r.user === user._id : r.user?._id === user._id);
                  return (
                    <EntryRow
                      key={r._id}
                      entry={r}
                      showUser
                      showAlbum={false}
                      showReviewActions
                      onEdit={isMine ? openEdit : undefined}
                      onDelete={isMine ? del : undefined}
                      onLikeChange={handleLikeChange}
                    />
                  );
                })}
              </div>
            )}

            {me && me.entries.length > 0 && (
              <>
                <div className="section__head mt">
                  <h2>Tus escuchas</h2>
                </div>
                <div className="stack">
                  {me.entries.map((e) => (
                    <EntryRow
                      key={e._id}
                      entry={{ ...e, album }}
                      showAlbum={false}
                      onEdit={openEdit}
                      onDelete={del}
                    />
                  ))}
                </div>
              </>
            )}
          </section>

          <aside className="section">
            <div className="section__head">
              <h2>Lista de pistas</h2>
            </div>
            {album.tracks?.length ? (
              <ol className="tracklist">
                {album.tracks.map((t) => (
                  <li key={`${t.position}-${t.title}`}>
                    <span className="tracklist__pos">{t.position}</span>
                    <span className="tracklist__title">{t.title}</span>
                    <span className="muted">{formatDuration(t.length)}</span>
                  </li>
                ))}
              </ol>
            ) : tracksLoading ? (
              <SkeletonRows count={5} />
            ) : (
              <p className="muted">Lista de pistas no disponible.</p>
            )}
            {album.mbid.startsWith('itunes-') ? (
              <p className="small muted mt">
                <a
                  href={`https://music.apple.com/album/${album.mbid.replace(/^itunes-/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  id="album-ext-link"
                >
                  Ver en Apple Music ↗
                </a>
              </p>
            ) : album.mbid.startsWith('deezer-') ? (
              <p className="small muted mt">
                <a
                  href={`https://www.deezer.com/album/${album.mbid.replace(/^deezer-/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  id="album-ext-link"
                >
                  Ver en Deezer ↗
                </a>
              </p>
            ) : (
              <p className="small muted mt">
                <a
                  href={`https://musicbrainz.org/release-group/${album.mbid}`}
                  target="_blank"
                  rel="noreferrer"
                  id="album-mb-link"
                >
                  Ver en MusicBrainz ↗
                </a>
              </p>
            )}
            {!user && (
              <p className="small mt">
                <Link to="/login">Inicia sesión</Link> para registrar este álbum.
              </p>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
