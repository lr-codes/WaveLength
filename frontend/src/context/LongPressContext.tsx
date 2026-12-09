import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import StarRating from '../components/common/StarRating';
import { HeartIcon } from '../components/common/MusicIcons';
import * as api from '../services/api';
import { useAuth } from './AuthContext';
import { useLogModal } from './LogModalContext';
import { shareOrDownloadAlbumCard } from '../utils/shareCard';
import { FALLBACK_COVER, formatDate, isCreatorAccount, yearOf } from '../utils/helpers';
import type { FollowSummary, LogEntry, User, UserStats } from '../types';

export interface CoverInspectTarget {
  mbid?: string | null;
  title: string;
  artist: string;
  coverImage?: string;
  releaseDate?: string;
  rating?: number | null;
}

export interface UserPeekTarget {
  username: string;
  profilePicture?: string;
  bio?: string;
}

export interface ArtistPeekTarget {
  name: string;
  id?: string;
}

export interface EntryActionsTarget {
  entry: LogEntry;
  isOwn: boolean;
  onEdit?: (entry: LogEntry) => void;
  onDelete?: (id: string) => void;
}

interface LongPressCtx {
  openCoverInspect: (target: CoverInspectTarget) => void;
  openUserPeek: (target: UserPeekTarget) => void;
  openArtistPeek: (target: ArtistPeekTarget) => void;
  openEntryActions: (target: EntryActionsTarget) => void;
}

const Ctx = createContext<LongPressCtx | null>(null);

const normArtist = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export function LongPressProvider({ children }: { children: ReactNode }) {
  const { user: me } = useAuth();
  const { notifyChange, showToast } = useLogModal();
  const navigate = useNavigate();
  const openedAtRef = useRef(0);

  // 1. Cover Inspect state
  const [coverTarget, setCoverTarget] = useState<CoverInspectTarget | null>(null);
  const [sharingCard, setSharingCard] = useState(false);

  // 2. User Peek state
  const [userPeekTarget, setUserPeekTarget] = useState<UserPeekTarget | null>(null);
  const [userPeekProfile, setUserPeekProfile] = useState<{ user: User; stats: UserStats } | null>(null);
  const [userPeekRecent, setUserPeekRecent] = useState<LogEntry[]>([]);
  const [userPeekFollow, setUserPeekFollow] = useState<FollowSummary | null>(null);
  const [userPeekLoading, setUserPeekLoading] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  // 3. Artist Peek state
  const [artistPeekTarget, setArtistPeekTarget] = useState<ArtistPeekTarget | null>(null);
  const [artistStats, setArtistStats] = useState<{
    loading: boolean;
    count: number;
    avg: number | null;
    topAlbums: { mbid: string; title: string; coverImage?: string; rating: number | null }[];
  }>({ loading: false, count: 0, avg: null, topAlbums: [] });

  // 4. Entry Quick Actions state
  const [entryTarget, setEntryTarget] = useState<EntryActionsTarget | null>(null);
  const [entryRating, setEntryRating] = useState<number | null>(null);
  const [entryLiked, setEntryLiked] = useState(false);
  const [entryRelisten, setEntryRelisten] = useState(false);
  const [entryBusy, setEntryBusy] = useState(false);

  const closeAll = useCallback(() => {
    setCoverTarget(null);
    setUserPeekTarget(null);
    setArtistPeekTarget(null);
    setEntryTarget(null);
  }, []);

  const anyOpen = Boolean(coverTarget || userPeekTarget || artistPeekTarget || entryTarget);

  useEffect(() => {
    if (!anyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anyOpen, closeAll]);

  const handleBackdropPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget && Date.now() - openedAtRef.current > 400) {
        closeAll();
      }
    },
    [closeAll]
  );

  // --- Openers ---
  const openCoverInspect = useCallback((target: CoverInspectTarget) => {
    openedAtRef.current = Date.now();
    setUserPeekTarget(null);
    setArtistPeekTarget(null);
    setEntryTarget(null);
    setCoverTarget(target);
  }, []);

  const openUserPeek = useCallback((target: UserPeekTarget) => {
    openedAtRef.current = Date.now();
    setCoverTarget(null);
    setArtistPeekTarget(null);
    setEntryTarget(null);
    setUserPeekProfile(null);
    setUserPeekRecent([]);
    setUserPeekFollow(null);
    setUserPeekLoading(true);
    setUserPeekTarget(target);
  }, []);

  const openArtistPeek = useCallback((target: ArtistPeekTarget) => {
    openedAtRef.current = Date.now();
    setCoverTarget(null);
    setUserPeekTarget(null);
    setEntryTarget(null);
    setArtistStats({ loading: true, count: 0, avg: null, topAlbums: [] });
    setArtistPeekTarget(target);
  }, []);

  const openEntryActions = useCallback((target: EntryActionsTarget) => {
    openedAtRef.current = Date.now();
    setCoverTarget(null);
    setUserPeekTarget(null);
    setArtistPeekTarget(null);
    setEntryRating(target.entry.rating ?? null);
    setEntryLiked(Boolean(target.entry.liked));
    setEntryRelisten(Boolean(target.entry.relisten));
    setEntryBusy(false);
    setEntryTarget(target);
  }, []);

  // --- Fetch User Peek data ---
  useEffect(() => {
    if (!userPeekTarget) return;
    let alive = true;
    const uname = userPeekTarget.username;

    Promise.all([
      api.getUserProfile(uname).catch(() => null),
      api.getUserDiary(uname, 1, 3).catch(() => ({ entries: [] as LogEntry[], total: 0 })),
    ]).then(([prof, diary]) => {
      if (!alive) return;
      setUserPeekProfile(prof);
      setUserPeekRecent((diary?.entries || []).slice(0, 3));
      setUserPeekLoading(false);
      if (prof?.user?._id) {
        api
          .getFollowSummary(prof.user._id)
          .then((f) => alive && setUserPeekFollow(f))
          .catch(() => undefined);
      }
    });

    return () => {
      alive = false;
    };
  }, [userPeekTarget]);

  // --- Fetch Artist Peek personal stats ---
  useEffect(() => {
    if (!artistPeekTarget) return;
    if (!me) {
      setArtistStats({ loading: false, count: 0, avg: null, topAlbums: [] });
      return;
    }
    let alive = true;
    const targetNorm = normArtist(artistPeekTarget.name);

    api
      .getAllUserDiary(me.username)
      .then(({ entries }) => {
        if (!alive) return;
        const byMbid = new Map<
          string,
          { mbid: string; title: string; coverImage?: string; rating: number | null }
        >();

        for (const e of entries) {
          const artistStr = e.album?.artist || '';
          const parts = artistStr.split(/,|&|feat\.|ft\./i).map(normArtist);
          const match = normArtist(artistStr) === targetNorm || parts.includes(targetNorm);
          if (!match || !e.album?.mbid) continue;

          const prev = byMbid.get(e.album.mbid);
          if (!prev || (e.rating != null && (prev.rating == null || e.rating > prev.rating))) {
            byMbid.set(e.album.mbid, {
              mbid: e.album.mbid,
              title: e.album.title,
              coverImage: e.album.coverImage,
              rating: e.rating ?? null,
            });
          }
        }

        const list = [...byMbid.values()];
        const rated = list.filter((x) => x.rating != null);
        const avg =
          rated.length > 0
            ? rated.reduce((sum, x) => sum + (x.rating || 0), 0) / rated.length
            : null;
        const topAlbums = [...list]
          .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1))
          .slice(0, 3);

        setArtistStats({ loading: false, count: list.length, avg, topAlbums });
      })
      .catch(() => {
        if (alive) setArtistStats({ loading: false, count: 0, avg: null, topAlbums: [] });
      });

    return () => {
      alive = false;
    };
  }, [artistPeekTarget, me]);

  // --- Handlers: Cover Inspect ---
  const handleShareCard = async () => {
    if (!coverTarget || sharingCard) return;
    setSharingCard(true);
    try {
      const mode = await shareOrDownloadAlbumCard({
        title: coverTarget.title,
        artist: coverTarget.artist,
        coverImage: coverTarget.coverImage,
        releaseDate: coverTarget.releaseDate,
        rating: coverTarget.rating,
        username: me?.username,
      });
      showToast(
        mode === 'shared'
          ? 'Tarjeta compartida'
          : 'Tarjeta PNG descargada — lista para compartir'
      );
    } catch (err) {
      // Ignorar si el usuario canceló el diálogo nativo de compartir
      if (err instanceof DOMException && err.name === 'AbortError') return;
      showToast('No se pudo generar la tarjeta para compartir');
    } finally {
      setSharingCard(false);
    }
  };

  const handleCopyAlbumLink = async () => {
    if (!coverTarget) return;
    const url = coverTarget.mbid
      ? `${window.location.origin}/album/${coverTarget.mbid}`
      : window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Enlace copiado al portapapeles');
    } catch {
      showToast('No se pudo copiar el enlace');
    }
  };

  // --- Handlers: User Peek ---
  const handleTogglePeekFollow = async () => {
    const targetUser = userPeekProfile?.user;
    if (!targetUser || followBusy) return;
    if (!me) {
      closeAll();
      navigate('/login');
      return;
    }
    if (me._id === targetUser._id) return;

    const prev = Boolean(userPeekFollow?.isFollowing);
    const next = !prev;
    setFollowBusy(true);
    setUserPeekFollow((cur) =>
      cur
        ? {
            ...cur,
            isFollowing: next,
            followersCount: Math.max(0, cur.followersCount + (next ? 1 : -1)),
          }
        : { isFollowing: next, followersCount: next ? 1 : 0, followingCount: 0 }
    );
    try {
      if (next) {
        await api.followUser(targetUser._id);
        showToast(`Ahora sigues a @${targetUser.username}`);
      } else {
        await api.unfollowUser(targetUser._id);
        showToast(`Dejaste de seguir a @${targetUser.username}`);
      }
    } catch (err) {
      setUserPeekFollow((cur) => (cur ? { ...cur, isFollowing: prev } : cur));
      showToast(api.errorMessage(err));
    } finally {
      setFollowBusy(false);
    }
  };

  // --- Handlers: Entry Actions ---
  const persistEntryPatch = async (patch: {
    rating?: number | null;
    liked?: boolean;
    relisten?: boolean;
  }, toastMsg: string) => {
    if (!entryTarget || entryBusy) return;
    const e = entryTarget.entry;
    setEntryBusy(true);
    try {
      await api.updateEntry(e._id, {
        rating: patch.rating !== undefined ? patch.rating : entryRating,
        review: e.review,
        listenedAt: e.listenedAt,
        relisten: patch.relisten !== undefined ? patch.relisten : entryRelisten,
        liked: patch.liked !== undefined ? patch.liked : entryLiked,
        tags: e.tags,
      });
      notifyChange(toastMsg);
    } catch (err) {
      showToast(api.errorMessage(err));
    } finally {
      setEntryBusy(false);
    }
  };

  const handleEntryRate = (nextRating: number | null) => {
    if (!entryTarget) return;
    setEntryRating(nextRating);
    void persistEntryPatch(
      { rating: nextRating },
      nextRating != null
        ? `Nota actualizada a ${nextRating.toFixed(1)}★`
        : 'Nota quitada de la entrada'
    );
  };

  const handleEntryToggleLike = () => {
    if (!entryTarget) return;
    const next = !entryLiked;
    setEntryLiked(next);
    void persistEntryPatch(
      { liked: next },
      next ? 'Marcado como favorito ♥' : 'Quitado de favoritos'
    );
  };

  const handleEntryToggleRelisten = () => {
    if (!entryTarget) return;
    const next = !entryRelisten;
    setEntryRelisten(next);
    void persistEntryPatch(
      { relisten: next },
      next ? 'Marcado como reescucha ↻' : 'Desmarcado como reescucha'
    );
  };

  const handleShareEntry = async () => {
    if (!entryTarget) return;
    const e = entryTarget.entry;
    const score = e.rating != null ? ` (${e.rating.toFixed(1)}★)` : '';
    const snippet = e.review?.trim() ? `\n«${e.review.trim().slice(0, 220)}»` : '';
    const url = e.album?.mbid ? `${window.location.origin}/album/${e.album.mbid}` : window.location.href;
    const text = `${e.album.title} · ${e.album.artist}${score}${snippet}\n${url}`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `${e.album.title} en Wavelength`, text, url });
        closeAll();
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Reseña copiada al portapapeles');
      closeAll();
    } catch {
      showToast('No se pudo copiar');
    }
  };

  const peekUser = userPeekProfile?.user;
  const isPeekMe = Boolean(me && peekUser && me._id === peekUser._id);

  return (
    <Ctx.Provider value={{ openCoverInspect, openUserPeek, openArtistPeek, openEntryActions }}>
      {children}

      {/* 1. Modal de inspección de portada a pantalla completa + Tarjeta compartible */}
      {coverTarget &&
        createPortal(
          <div
            className="cover-inspect-backdrop"
            onPointerDown={handleBackdropPointerDown}
            role="dialog"
            aria-modal="true"
            aria-label={`Portada de ${coverTarget.title}`}
          >
            <div
              className="cover-inspect__ambient"
              style={{ backgroundImage: `url(${coverTarget.coverImage || FALLBACK_COVER})` }}
              aria-hidden="true"
            />
            <button
              type="button"
              className="cover-inspect__close"
              onClick={closeAll}
              aria-label="Cerrar vista de portada"
            >
              ×
            </button>

            <div className="cover-inspect__content">
              <div className="cover-inspect__art-wrap">
                <img
                  src={coverTarget.coverImage || FALLBACK_COVER}
                  alt={`Portada de ${coverTarget.title}`}
                  className="cover-inspect__art"
                  onError={(e) => {
                    e.currentTarget.src = FALLBACK_COVER;
                  }}
                />
              </div>

              <div className="cover-inspect__meta">
                <h2>{coverTarget.title}</h2>
                <p>
                  {coverTarget.artist}
                  {coverTarget.releaseDate ? ` · ${yearOf(coverTarget.releaseDate)}` : ''}
                </p>
                {coverTarget.rating != null && coverTarget.rating > 0 && (
                  <div className="cover-inspect__rating">
                    <StarRating value={coverTarget.rating} size={18} />
                  </div>
                )}
              </div>

              <div className="cover-inspect__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={handleShareCard}
                  disabled={sharingCard}
                >
                  {sharingCard ? 'Generando tarjeta…' : '✨ Generar tarjeta para compartir'}
                </button>
                <button type="button" className="btn btn--subtle" onClick={handleCopyAlbumLink}>
                  🔗 Copiar enlace
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 2. Peek & Pop de Usuario */}
      {userPeekTarget &&
        createPortal(
          <div
            className="peek-backdrop"
            onPointerDown={handleBackdropPointerDown}
            role="dialog"
            aria-modal="true"
            aria-label={`Vista rápida de @${userPeekTarget.username}`}
          >
            <div className="peek-card">
              <button
                type="button"
                className="peek-card__close"
                onClick={closeAll}
                aria-label="Cerrar"
              >
                ×
              </button>

              <div className="peek-card__head">
                {peekUser?.profilePicture || userPeekTarget.profilePicture ? (
                  <img
                    src={peekUser?.profilePicture || userPeekTarget.profilePicture}
                    alt={`@${userPeekTarget.username}`}
                    className="avatar avatar--lg"
                  />
                ) : (
                  <span className="avatar avatar--lg avatar--letter">
                    {userPeekTarget.username[0]?.toUpperCase()}
                  </span>
                )}
                <div className="peek-card__title">
                  <div className="peek-card__name-row">
                    <strong>@{userPeekTarget.username}</strong>
                    {isCreatorAccount(userPeekTarget.username) && (
                      <span className="creator-badge creator-badge--sm">Creador</span>
                    )}
                  </div>
                  {(peekUser?.bio || userPeekTarget.bio) && (
                    <p className="peek-card__bio">{peekUser?.bio || userPeekTarget.bio}</p>
                  )}
                </div>
              </div>

              {peekUser?.currentlyListening && (
                <div className="peek-card__listening">
                  <span aria-hidden>🎧</span>
                  <span>
                    Escuchando: <strong>{peekUser.currentlyListening.title}</strong> ·{' '}
                    {peekUser.currentlyListening.artist}
                  </span>
                </div>
              )}

              {userPeekProfile?.stats && (
                <div className="peek-card__stats">
                  <div>
                    <strong>{userPeekProfile.stats.total}</strong>
                    <span>Álbumes</span>
                  </div>
                  <div>
                    <strong>
                      {userPeekProfile.stats.avgRating != null
                        ? userPeekProfile.stats.avgRating.toFixed(1)
                        : '–'}
                    </strong>
                    <span>Media ★</span>
                  </div>
                  <div>
                    <strong>{userPeekFollow?.followersCount ?? '–'}</strong>
                    <span>Seguidores</span>
                  </div>
                </div>
              )}

              {userPeekLoading ? (
                <p className="muted small">Cargando actividad reciente…</p>
              ) : userPeekRecent.length > 0 ? (
                <div className="peek-card__recent">
                  <span className="peek-card__section-label">Últimos escuchados</span>
                  <div className="peek-card__albums">
                    {userPeekRecent.map((e) => (
                      <button
                        key={e._id}
                        type="button"
                        className="peek-album-mini"
                        onClick={() => {
                          closeAll();
                          navigate(`/album/${e.album.mbid}`);
                        }}
                      >
                        <img
                          src={e.album.coverImage || FALLBACK_COVER}
                          alt={e.album.title}
                          onError={(ev) => {
                            ev.currentTarget.src = FALLBACK_COVER;
                          }}
                        />
                        {e.rating != null && (
                          <span className="peek-album-mini__score">{e.rating.toFixed(1)}★</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="peek-card__actions">
                {!isPeekMe && peekUser && (
                  <button
                    type="button"
                    className={`btn btn--sm ${userPeekFollow?.isFollowing ? 'btn--subtle' : 'btn--primary'}`}
                    disabled={followBusy}
                    onClick={handleTogglePeekFollow}
                  >
                    {userPeekFollow?.isFollowing ? 'Siguiendo' : 'Seguir'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => {
                    const u = userPeekTarget.username;
                    closeAll();
                    navigate(`/u/${u}`);
                  }}
                >
                  Ver perfil →
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 3. Peek & Pop de Artista */}
      {artistPeekTarget &&
        createPortal(
          <div
            className="peek-backdrop"
            onPointerDown={handleBackdropPointerDown}
            role="dialog"
            aria-modal="true"
            aria-label={`Resumen de ${artistPeekTarget.name}`}
          >
            <div className="peek-card">
              <button
                type="button"
                className="peek-card__close"
                onClick={closeAll}
                aria-label="Cerrar"
              >
                ×
              </button>

              <span className="eyebrow eyebrow--green">Artista</span>
              <h3 className="peek-card__artist-name">{artistPeekTarget.name}</h3>

              {!me ? (
                <p className="muted small">
                  Inicia sesión para ver tu historial y nota media con este artista.
                </p>
              ) : artistStats.loading ? (
                <p className="muted small">Calculando tu historial con {artistPeekTarget.name}…</p>
              ) : (
                <>
                  <div className="peek-card__stats peek-card__stats--two">
                    <div>
                      <strong>{artistStats.count}</strong>
                      <span>{artistStats.count === 1 ? 'Álbum escuchado' : 'Álbumes escuchados'}</span>
                    </div>
                    <div>
                      <strong>{artistStats.avg != null ? `${artistStats.avg.toFixed(2)}★` : '–'}</strong>
                      <span>Tu nota media</span>
                    </div>
                  </div>

                  {artistStats.topAlbums.length > 0 ? (
                    <div className="peek-card__recent">
                      <span className="peek-card__section-label">Tus mejor valorados</span>
                      <div className="peek-card__albums">
                        {artistStats.topAlbums.map((al) => (
                          <button
                            key={al.mbid}
                            type="button"
                            className="peek-album-mini"
                            onClick={() => {
                              closeAll();
                              navigate(`/album/${al.mbid}`);
                            }}
                          >
                            <img
                              src={al.coverImage || FALLBACK_COVER}
                              alt={al.title}
                              onError={(ev) => {
                                ev.currentTarget.src = FALLBACK_COVER;
                              }}
                            />
                            {al.rating != null && (
                              <span className="peek-album-mini__score">{al.rating.toFixed(1)}★</span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="muted small">Aún no has registrado álbumes de este artista.</p>
                  )}
                </>
              )}

              <div className="peek-card__actions">
                <button
                  type="button"
                  className="btn btn--sm btn--primary btn--block"
                  onClick={() => {
                    const target = artistPeekTarget;
                    closeAll();
                    navigate(
                      target.id
                        ? `/artist/${encodeURIComponent(target.id)}`
                        : `/artist/name/${encodeURIComponent(target.name)}`
                    );
                  }}
                >
                  Ver discografía del artista →
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 4. Menú rápido para filas del Diario y Reseñas */}
      {entryTarget &&
        createPortal(
          <div
            className="action-sheet-backdrop"
            onPointerDown={handleBackdropPointerDown}
          >
            <div
              className="action-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={`Acciones para la entrada de ${entryTarget.entry.album.title}`}
            >
              <div className="action-sheet__handle" aria-hidden />

              <div className="action-sheet__head">
                <img
                  src={entryTarget.entry.album.coverImage || FALLBACK_COVER}
                  alt=""
                  className="action-sheet__cover"
                  onError={(e) => {
                    e.currentTarget.src = FALLBACK_COVER;
                  }}
                />
                <div className="action-sheet__info">
                  <strong>{entryTarget.entry.album.title}</strong>
                  <span>
                    {entryTarget.entry.album.artist} · {formatDate(entryTarget.entry.listenedAt)}
                  </span>
                </div>
                <button
                  type="button"
                  className="action-sheet__close"
                  onClick={closeAll}
                  aria-label="Cerrar menú"
                >
                  ×
                </button>
              </div>

              {entryTarget.isOwn && (
                <>
                  <div className="action-sheet__section action-sheet__rate">
                    <span className="action-sheet__label">Cambiar nota</span>
                    <StarRating value={entryRating} onChange={handleEntryRate} size={30} />
                  </div>

                  <div className="action-sheet__section">
                    <div className="action-sheet__quick-row action-sheet__quick-row--two">
                      <button
                        type="button"
                        className={`action-quick-btn ${entryLiked ? 'is-active is-active--like' : ''}`}
                        onClick={handleEntryToggleLike}
                        disabled={entryBusy}
                        aria-pressed={entryLiked}
                      >
                        <span className="action-quick-btn__icon">
                          <HeartIcon size={20} filled={entryLiked} />
                        </span>
                        <span className="action-quick-btn__label">
                          {entryLiked ? 'Favorito' : 'Marcar favorito'}
                        </span>
                      </button>

                      <button
                        type="button"
                        className={`action-quick-btn ${entryRelisten ? 'is-active is-active--listened' : ''}`}
                        onClick={handleEntryToggleRelisten}
                        disabled={entryBusy}
                        aria-pressed={entryRelisten}
                      >
                        <span className="action-quick-btn__icon">↻</span>
                        <span className="action-quick-btn__label">
                          {entryRelisten ? 'Reescucha' : 'Marcar reescucha'}
                        </span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="action-sheet__list">
                {entryTarget.isOwn && entryTarget.onEdit && (
                  <button
                    type="button"
                    className="action-sheet__item action-sheet__item--primary"
                    onClick={() => {
                      const { entry, onEdit } = entryTarget;
                      closeAll();
                      onEdit?.(entry);
                    }}
                  >
                    <span className="action-sheet__icon">✎</span>
                    <span>Editar reseña, fecha o etiquetas</span>
                  </button>
                )}

                <button
                  type="button"
                  className="action-sheet__item"
                  onClick={handleShareEntry}
                >
                  <span className="action-sheet__icon">↗</span>
                  <span>Compartir o copiar reseña</span>
                </button>

                <button
                  type="button"
                  className="action-sheet__item"
                  onClick={() => {
                    const mbid = entryTarget.entry.album.mbid;
                    closeAll();
                    navigate(`/album/${mbid}`);
                  }}
                >
                  <span className="action-sheet__icon">→</span>
                  <span>Ver ficha del álbum</span>
                </button>

                {entryTarget.isOwn && entryTarget.onDelete && (
                  <button
                    type="button"
                    className="action-sheet__item action-sheet__item--danger"
                    onClick={() => {
                      const { entry, onDelete } = entryTarget;
                      closeAll();
                      onDelete?.(entry._id);
                    }}
                  >
                    <span className="action-sheet__icon">🗑</span>
                    <span>Eliminar entrada</span>
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </Ctx.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLongPressOverlays() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useLongPressOverlays debe usarse dentro de LongPressProvider');
  return c;
}
