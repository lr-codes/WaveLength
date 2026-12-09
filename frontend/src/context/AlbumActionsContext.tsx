import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import StarRating from '../components/common/StarRating';
import { HeartIcon, VinylIcon } from '../components/common/MusicIcons';
import * as api from '../services/api';
import { useAuth } from './AuthContext';
import { useLogModal } from './LogModalContext';
import { FALLBACK_COVER, priorityMeta, WATCHLIST_PRIORITIES, yearOf } from '../utils/helpers';
import type { AlbumMe, WatchlistPriority } from '../types';

export interface QuickAlbumTarget {
  mbid: string;
  title: string;
  artist: string;
  coverImage?: string;
  releaseDate?: string;
}

interface AlbumActionsCtx {
  openAlbumActions: (album: QuickAlbumTarget) => void;
  quickRateAlbum: (album: QuickAlbumTarget, rating: number) => Promise<void>;
}

const Ctx = createContext<AlbumActionsCtx | null>(null);

export function AlbumActionsProvider({ children }: { children: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const { openLog, notifyChange, showToast } = useLogModal();
  const navigate = useNavigate();

  const [album, setAlbum] = useState<QuickAlbumTarget | null>(null);
  const [meData, setMeData] = useState<AlbumMe | null>(null);

  // Estados optimistas instantáneos (0ms al pulsar cualquier botón)
  const [optRating, setOptRating] = useState<number | null>(null);
  const [optListened, setOptListened] = useState(false);
  const [optLiked, setOptLiked] = useState(false);
  const [optWatchlist, setOptWatchlist] = useState(false);
  const [optPriority, setOptPriority] = useState<WatchlistPriority>(2);
  const [optListeningNow, setOptListeningNow] = useState(false);
  const [error, setError] = useState('');
  const dirtyRef = useRef(false);
  const needsSyncRef = useRef(false);
  const openedAtRef = useRef(0);
  const [likeAnim, setLikeAnim] = useState(false);
  const [listenedAnim, setListenedAnim] = useState(false);
  const [watchAnim, setWatchAnim] = useState(false);
  const [listeningAnim, setListeningAnim] = useState(false);

  const pulseAnim = useCallback((setter: (v: boolean) => void) => {
    setter(false);
    requestAnimationFrame(() => {
      setter(true);
      window.setTimeout(() => setter(false), 720);
    });
  }, []);

  const close = useCallback(() => {
    const shouldSync = needsSyncRef.current;
    needsSyncRef.current = false;
    dirtyRef.current = false;
    setAlbum(null);
    setMeData(null);
    setError('');
    // Sincronizar silenciosamente una sola vez al cerrar si hubo cambios (sin recargar nada de fondo mientras editas)
    if (shouldSync) {
      notifyChange();
    }
  }, [notifyChange]);

  const openAlbumActions = useCallback(
    (target: QuickAlbumTarget) => {
      setError('');
      setMeData(null);
      dirtyRef.current = false;
      const cachedWatch = user?.wantToListen?.find((w) => w.mbid === target.mbid);
      setOptRating(null);
      setOptListened(false);
      setOptLiked(false);
      setOptWatchlist(Boolean(cachedWatch));
      setOptPriority(cachedWatch?.priority ?? 2);
      setOptListeningNow(Boolean(user?.currentlyListening?.mbid && user.currentlyListening.mbid === target.mbid));
      openedAtRef.current = Date.now();
      setAlbum(target);
    },
    [user?.wantToListen, user?.currentlyListening?.mbid]
  );

  useEffect(() => {
    if (!album) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [album, close]);

  useEffect(() => {
    if (!album || !user) return;
    let alive = true;
    api
      .getAlbumMe(album.mbid, album.artist, album.title)
      .then((d) => {
        if (!alive) return;
        setMeData(d);
        // Solo hidratar estados optimistas si el usuario aún no ha pulsado ningún botón
        if (!dirtyRef.current) {
          setOptRating(d.rating ?? null);
          setOptListened(d.entries.length > 0);
          setOptLiked(d.entries.some((e) => e.liked));
          setOptWatchlist(Boolean(d.wantToListen));
          if (d.watchlistPriority) setOptPriority(d.watchlistPriority);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [album, user]);

  const ensureAuth = () => {
    if (!user) {
      close();
      navigate('/login');
      return false;
    }
    return true;
  };

  const fallbackMeta = album
    ? {
        title: album.title,
        artist: album.artist,
        coverImage: album.coverImage,
        releaseDate: album.releaseDate,
      }
    : undefined;

  const hasDiaryOrReview = Boolean(
    meData?.entries?.some((e) => Boolean(e.review?.trim()) || e.rating != null)
  );

  // 1. Valoración rápida por estrellas (marca automáticamente como escuchado en colección)
  const handleQuickRate = async (nextRating: number | null) => {
    if (!album || !ensureAuth()) return;
    dirtyRef.current = true;
    setError('');
    const prevRating = optRating;
    const prevListened = optListened;

    setOptRating(nextRating);
    if (nextRating != null) setOptListened(true);

    try {
      const existing = meData?.entries?.[0];
      if (existing) {
        const updated = await api.updateEntry(existing._id, {
          rating: nextRating,
          review: existing.review,
          listenedAt: existing.listenedAt,
          relisten: existing.relisten,
          liked: optLiked || existing.liked,
          tags: existing.tags,
        });
        setMeData((prev) =>
          prev
            ? {
                ...prev,
                rating: nextRating,
                entries: prev.entries.map((e) => (e._id === updated._id ? updated : e)),
              }
            : { rating: nextRating, entries: [updated], wantToListen: optWatchlist, watchlistPriority: optPriority }
        );
      } else if (nextRating != null) {
        const created = await api.createEntry({
          mbid: album.mbid,
          rating: nextRating,
          liked: optLiked,
          collectionOnly: true,
          fallbackMeta,
        });
        setMeData((prev) => ({
          rating: nextRating,
          entries: [created, ...(prev?.entries || [])],
          wantToListen: prev?.wantToListen ?? optWatchlist,
          watchlistPriority: prev?.watchlistPriority ?? optPriority,
        }));
      }
      needsSyncRef.current = true;
      showToast(
        nextRating != null
          ? `Valorado «${album.title}» con ${nextRating}★`
          : `Nota quitada de «${album.title}»`
      );
    } catch (err) {
      setOptRating(prevRating);
      setOptListened(prevListened);
      setError(api.errorMessage(err));
    }
  };

  // 2. Toggle rápido: Escuchado (colección sin diario ni nota)
  const handleToggleListened = async () => {
    if (!album || !ensureAuth()) return;
    dirtyRef.current = true;
    setError('');

    const next = !optListened;
    // Si ya tiene valoración o reseña, al pulsar Escuchado no borramos sus datos por accidente
    if (!next && (optRating != null || hasDiaryOrReview)) {
      showToast('Este álbum ya tiene nota o reseña; edítalo desde el diario si quieres quitarlo.');
      return;
    }

    const prev = optListened;
    setOptListened(next);
    if (next) pulseAnim(setListenedAnim);
    if (!next) setOptLiked(false);

    try {
      if (next) {
        const created = await api.createEntry({
          mbid: album.mbid,
          rating: null,
          collectionOnly: true,
          fallbackMeta,
        });
        setMeData((cur) => ({
          rating: cur?.rating ?? null,
          entries: cur?.entries?.some((e) => e._id === created._id)
            ? cur.entries
            : [created, ...(cur?.entries || [])],
          wantToListen: cur?.wantToListen ?? optWatchlist,
          watchlistPriority: cur?.watchlistPriority ?? optPriority,
        }));
        needsSyncRef.current = true;
        showToast(`«${album.title}» añadido a tu colección como escuchado`);
      } else {
        const entriesToDel = meData?.entries || [];
        for (const e of entriesToDel) {
          await api.deleteEntry(e._id);
        }
        setMeData((cur) => (cur ? { ...cur, rating: null, entries: [] } : cur));
        needsSyncRef.current = true;
        showToast(`«${album.title}» quitado de escuchados`);
      }
    } catch (err) {
      setOptListened(prev);
      setError(api.errorMessage(err));
    }
  };

  // 3. Toggle rápido: Like (♥) al álbum
  const handleToggleLike = async () => {
    if (!album || !ensureAuth()) return;
    dirtyRef.current = true;
    setError('');

    const prevLiked = optLiked;
    const prevListened = optListened;
    const nextLiked = !prevLiked;

    setOptLiked(nextLiked);
    if (nextLiked) {
      setOptListened(true);
      pulseAnim(setLikeAnim);
    }

    try {
      const updated = await api.toggleAlbumLike(album.mbid, nextLiked, fallbackMeta);
      if (updated) {
        setMeData((cur) => {
          const existing = cur?.entries || [];
          const has = existing.some((e) => e._id === updated._id);
          return {
            rating: cur?.rating ?? updated.rating ?? null,
            entries: has ? existing.map((e) => (e._id === updated._id ? updated : e)) : [updated, ...existing],
            wantToListen: cur?.wantToListen ?? optWatchlist,
            watchlistPriority: cur?.watchlistPriority ?? optPriority,
          };
        });
      }
      needsSyncRef.current = true;
      showToast(nextLiked ? `♥ Te gusta «${album.title}»` : `Like quitado de «${album.title}»`);
    } catch (err) {
      setOptLiked(prevLiked);
      setOptListened(prevListened);
      setError(api.errorMessage(err));
    }
  };

  // 5. Toggle rápido: Fijar como «Escuchando ahora» en el perfil
  const handleToggleListeningNow = async () => {
    if (!album || !ensureAuth()) return;
    setError('');
    const prev = optListeningNow;
    const next = !prev;
    setOptListeningNow(next);
    if (next) pulseAnim(setListeningAnim);

    try {
      await api.setCurrentlyListening(next ? album.mbid : null);
      await refreshUser().catch(() => undefined);
      needsSyncRef.current = true;
      showToast(
        next ? `🎧 Ahora escuchando: «${album.title}»` : `«${album.title}» quitado de Escuchando ahora`
      );
    } catch (err) {
      setOptListeningNow(prev);
      setError(api.errorMessage(err));
    }
  };

  // 4. Toggle rápido: Lista «Por escuchar» (Watchlist)
  const handleToggleWatchlist = async () => {
    if (!album || !ensureAuth()) return;
    dirtyRef.current = true;
    setError('');

    const prev = optWatchlist;
    const next = !prev;
    setOptWatchlist(next);
    if (next) pulseAnim(setWatchAnim);

    try {
      if (next) {
        await api.addToWatchlist(album.mbid, optPriority, fallbackMeta);
        setMeData((cur) =>
          cur ? { ...cur, wantToListen: true, watchlistPriority: optPriority } : cur
        );
        needsSyncRef.current = true;
        showToast(`«${album.title}» añadido a Por escuchar`);
      } else {
        await api.removeFromWatchlist(album.mbid);
        setMeData((cur) => (cur ? { ...cur, wantToListen: false, watchlistPriority: undefined } : cur));
        needsSyncRef.current = true;
        showToast(`«${album.title}» quitado de Por escuchar`);
      }
      refreshUser().catch(() => undefined);
    } catch (err) {
      setOptWatchlist(prev);
      setError(api.errorMessage(err));
    }
  };

  const handleWatchlistPriority = async (priority: WatchlistPriority) => {
    if (!album || !ensureAuth()) return;
    dirtyRef.current = true;
    setError('');

    const prevPrio = optPriority;
    setOptPriority(priority);
    setOptWatchlist(true);

    try {
      if (optWatchlist) {
        await api.updateWatchlistPriority(album.mbid, priority);
      } else {
        await api.addToWatchlist(album.mbid, priority, fallbackMeta);
      }
      setMeData((cur) => (cur ? { ...cur, wantToListen: true, watchlistPriority: priority } : cur));
      needsSyncRef.current = true;
      showToast(`Prioridad de «${album.title}»: ${priorityMeta(priority).label}`);
      refreshUser().catch(() => undefined);
    } catch (err) {
      setOptPriority(prevPrio);
      setError(api.errorMessage(err));
    }
  };

  const handleOpenFullLog = () => {
    if (!album || !ensureAuth()) return;
    const target = {
      mbid: album.mbid,
      title: album.title,
      artist: album.artist,
      coverImage: album.coverImage,
    };
    close();
    openLog(target);
  };

  const handleOpenAlbum = () => {
    if (!album) return;
    const mbid = album.mbid;
    close();
    navigate(`/album/${mbid}`);
  };

  const quickRateAlbum = useCallback(
    async (target: QuickAlbumTarget, nextRating: number) => {
      if (!user) {
        navigate('/login');
        return;
      }
      const meta = {
        title: target.title,
        artist: target.artist,
        coverImage: target.coverImage,
        releaseDate: target.releaseDate,
      };
      try {
        const current = await api.getAlbumMe(target.mbid, target.artist, target.title).catch(() => null);
        const existing = current?.entries?.[0];
        if (existing) {
          await api.updateEntry(existing._id, {
            rating: nextRating,
            review: existing.review,
            listenedAt: existing.listenedAt,
            relisten: existing.relisten,
            liked: existing.liked,
            tags: existing.tags,
          });
        } else {
          await api.createEntry({
            mbid: target.mbid,
            rating: nextRating,
            liked: false,
            collectionOnly: true,
            fallbackMeta: meta,
          });
        }
        notifyChange(`Valorado «${target.title}» con ${nextRating.toFixed(1)}★`);
      } catch (err) {
        showToast(api.errorMessage(err, 'No se pudo guardar la valoración'));
      }
    },
    [user, navigate, notifyChange, showToast]
  );

  return (
    <Ctx.Provider value={{ openAlbumActions, quickRateAlbum }}>
      {children}

      {album && (
        <div
          className="action-sheet-backdrop"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && Date.now() - openedAtRef.current > 400) {
              close();
            }
          }}
        >
          <div className="action-sheet" role="dialog" aria-modal="true" aria-label={`Acciones para ${album.title}`}>
            <div className="action-sheet__handle" aria-hidden />

            <div className="action-sheet__head">
              <img
                src={album.coverImage || FALLBACK_COVER}
                alt=""
                className="action-sheet__cover"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_COVER;
                }}
              />
              <div className="action-sheet__info">
                <strong>{album.title}</strong>
                <span>
                  {album.artist}
                  {album.releaseDate ? ` · ${yearOf(album.releaseDate)}` : ''}
                </span>
              </div>
              <button
                type="button"
                className="action-sheet__close"
                onClick={close}
                aria-label="Cerrar menú"
              >
                ×
              </button>
            </div>

            {!user ? (
              <div className="action-sheet__section">
                <p className="muted small">
                  Inicia sesión para valorar, dar me gusta, registrar en el diario o guardar en «Por escuchar».
                </p>
                <div className="action-sheet__btns mt-sm">
                  <button
                    type="button"
                    className="btn btn--primary btn--block"
                    onClick={() => {
                      close();
                      navigate('/login');
                    }}
                  >
                    Iniciar sesión
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--block"
                    onClick={handleOpenAlbum}
                  >
                    Ver ficha del álbum →
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* 1. Valoración directa por estrellas */}
                <div className="action-sheet__section action-sheet__rate">
                  <span className="action-sheet__label">Valoración rápida</span>
                  <StarRating
                    value={optRating}
                    onChange={handleQuickRate}
                    size={32}
                  />
                </div>

                {/* 2. Fila horizontal de 3 acciones instantáneas: Escuchado · Me gusta · Por escuchar */}
                <div className="action-sheet__section">
                  <div className="action-sheet__quick-row" role="group" aria-label="Acciones rápidas">
                    <button
                      type="button"
                      className={`action-quick-btn btn--anim-target ${optListened ? 'is-active is-active--listened' : ''} ${listenedAnim ? 'is-anim-vinyl' : ''}`}
                      onClick={handleToggleListened}
                      aria-pressed={optListened}
                    >
                      <span className="action-quick-btn__icon btn-anim-icon btn-anim-icon--vinyl">
                        <VinylIcon size={20} filled={optListened} />
                      </span>
                      <span className="action-quick-btn__label">
                        {optListened ? 'Escuchado' : 'No escuchado'}
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`action-quick-btn btn--anim-target ${optLiked ? 'is-active is-active--like' : ''} ${likeAnim ? 'is-anim-heart' : ''}`}
                      onClick={handleToggleLike}
                      aria-pressed={optLiked}
                    >
                      <span className="action-quick-btn__icon btn-anim-icon btn-anim-icon--heart">
                        <HeartIcon size={21} filled={optLiked} />
                      </span>
                      <span className="action-quick-btn__label">Me gusta</span>
                    </button>

                    <button
                      type="button"
                      className={`action-quick-btn btn--anim-target ${optWatchlist ? 'is-active is-active--watch' : ''} ${watchAnim ? 'is-anim-watch' : ''}`}
                      onClick={handleToggleWatchlist}
                      aria-pressed={optWatchlist}
                    >
                      <span className="action-quick-btn__icon btn-anim-icon btn-anim-icon--watch">
                        {optWatchlist ? '✓' : '⏱'}
                      </span>
                      <span className="action-quick-btn__label">
                        {optWatchlist ? 'En lista' : 'Por escuchar'}
                      </span>
                    </button>
                  </div>

                  {/* Selector compacto de prioridad cuando está en «Por escuchar» */}
                  {optWatchlist && (
                    <div className="action-sheet__prio-inline">
                      <span className="muted small">Prioridad:</span>
                      <div className="priority-selector priority-selector--compact">
                        {WATCHLIST_PRIORITIES.map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            className={`priority-btn priority-btn--p${p.value} ${optPriority === p.value ? 'is-active' : ''}`}
                            onClick={() => handleWatchlistPriority(p.value)}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Debajo: Añadir al diario (log completo), Escuchando ahora y Ver ficha */}
                <div className="action-sheet__list">
                  <button
                    type="button"
                    className="action-sheet__item action-sheet__item--primary"
                    onClick={handleOpenFullLog}
                  >
                    <span className="action-sheet__icon">＋</span>
                    <span>Añadir al diario (reseña, fecha, etiquetas…)</span>
                  </button>
                  <button
                    type="button"
                    className={`action-sheet__item btn--anim-target ${optListeningNow ? 'action-sheet__item--listening' : ''} ${listeningAnim ? 'is-anim-watch' : ''}`}
                    onClick={handleToggleListeningNow}
                    aria-pressed={optListeningNow}
                  >
                    <span className="action-sheet__icon btn-anim-icon btn-anim-icon--watch">🎧</span>
                    <span>
                      {optListeningNow
                        ? 'Escuchando ahora (pulsar para quitar)'
                        : 'Poner como «Escuchando ahora»'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="action-sheet__item"
                    onClick={handleOpenAlbum}
                  >
                    <span className="action-sheet__icon">→</span>
                    <span>Ver ficha del álbum</span>
                  </button>
                </div>
              </>
            )}

            {error && <p className="error mt-xs">{error}</p>}
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAlbumActions() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAlbumActions debe usarse dentro de AlbumActionsProvider');
  return c;
}
