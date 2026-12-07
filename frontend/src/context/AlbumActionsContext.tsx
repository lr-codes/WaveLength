import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import StarRating from '../components/common/StarRating';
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
}

const Ctx = createContext<AlbumActionsCtx | null>(null);

export function AlbumActionsProvider({ children }: { children: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const { openLog, notifyChange } = useLogModal();
  const navigate = useNavigate();

  const [album, setAlbum] = useState<QuickAlbumTarget | null>(null);
  const [meData, setMeData] = useState<AlbumMe | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const close = useCallback(() => {
    setAlbum(null);
    setMeData(null);
    setError('');
    setBusy(false);
  }, []);

  const openAlbumActions = useCallback((target: QuickAlbumTarget) => {
    setError('');
    setBusy(false);
    setMeData(null);
    setAlbum(target);
  }, []);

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
      .getAlbumMe(album.mbid)
      .then((d) => alive && setMeData(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [album, user]);

  const cachedWatch = album
    ? user?.wantToListen?.find((w) => w.mbid === album.mbid)
    : undefined;
  const inWatchlist = meData ? meData.wantToListen : Boolean(cachedWatch);
  const currentPriority: WatchlistPriority | undefined =
    meData?.watchlistPriority ?? cachedWatch?.priority;

  const ensureAuth = () => {
    if (!user) {
      close();
      navigate('/login');
      return false;
    }
    return true;
  };

  const handleQuickRate = async (rating: number | null) => {
    if (!album || rating == null || !ensureAuth() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.createEntry({
        mbid: album.mbid,
        rating,
        listenedAt: new Date().toISOString(),
      });
      notifyChange(`Valorado «${album.title}» con ${rating}★`);
      close();
    } catch (err) {
      setError(api.errorMessage(err));
      setBusy(false);
    }
  };

  const alreadyListened = Boolean(meData && meData.entries.length > 0);
  const canUnmarkSimpleListened = Boolean(
    meData &&
      meData.entries.length > 0 &&
      meData.entries.every((e) => e.rating == null && !e.review?.trim())
  );

  const handleMarkListened = async () => {
    if (!album || !ensureAuth() || busy) return;
    setBusy(true);
    setError('');
    try {
      if (canUnmarkSimpleListened && meData) {
        for (const e of meData.entries) {
          await api.deleteEntry(e._id);
        }
        notifyChange(`«${album.title}» quitado de escuchados`);
      } else {
        await api.createEntry({
          mbid: album.mbid,
          rating: null,
          listenedAt: new Date().toISOString(),
        });
        notifyChange(`«${album.title}» marcado como escuchado`);
      }
      close();
    } catch (err) {
      setError(api.errorMessage(err));
      setBusy(false);
    }
  };

  const handleMarkFavorite = async () => {
    if (!album || !ensureAuth() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.createEntry({
        mbid: album.mbid,
        rating: meData?.rating ?? null,
        liked: true,
        listenedAt: new Date().toISOString(),
      });
      notifyChange(`«${album.title}» marcado como favorito`);
      close();
    } catch (err) {
      setError(api.errorMessage(err));
      setBusy(false);
    }
  };

  const handleWatchlistPriority = async (priority: WatchlistPriority) => {
    if (!album || !ensureAuth() || busy) return;
    setBusy(true);
    setError('');
    try {
      if (inWatchlist) {
        await api.updateWatchlistPriority(album.mbid, priority);
      } else {
        await api.addToWatchlist(album.mbid, priority);
      }
      await refreshUser().catch(() => undefined);
      const label = priorityMeta(priority).label;
      notifyChange(
        inWatchlist
          ? `Prioridad de «${album.title}» actualizada a ${label}`
          : `Añadido a «Por escuchar» · Prioridad ${label}`
      );
      close();
    } catch (err) {
      setError(api.errorMessage(err));
      setBusy(false);
    }
  };

  const handleRemoveWatchlist = async () => {
    if (!album || !ensureAuth() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.removeFromWatchlist(album.mbid);
      await refreshUser().catch(() => undefined);
      notifyChange(`«${album.title}» quitado de «Por escuchar»`);
      close();
    } catch (err) {
      setError(api.errorMessage(err));
      setBusy(false);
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

  return (
    <Ctx.Provider value={{ openAlbumActions }}>
      {children}

      {album && (
        <div
          className="action-sheet-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && close()}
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
                  Inicia sesión para valorar, registrar en el diario o guardar en tu lista «Por escuchar».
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
                {/* Valoración directa */}
                <div className="action-sheet__section action-sheet__rate">
                  <span className="action-sheet__label">Valoración rápida</span>
                  <StarRating
                    value={meData?.rating ?? null}
                    onChange={handleQuickRate}
                    size={30}
                  />
                </div>

                {/* Lista Por escuchar con prioridad */}
                <div className="action-sheet__section">
                  <div className="action-sheet__label-row">
                    <span className="action-sheet__label">
                      {inWatchlist ? 'En «Por escuchar» · Prioridad' : 'Añadir a «Por escuchar» con prioridad'}
                    </span>
                    {inWatchlist && (
                      <button
                        type="button"
                        className="action-sheet__link-danger"
                        disabled={busy}
                        onClick={handleRemoveWatchlist}
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                  <div className="priority-selector">
                    {WATCHLIST_PRIORITIES.map((p) => {
                      const active = inWatchlist && (currentPriority ?? 2) === p.value;
                      return (
                        <button
                          key={p.value}
                          type="button"
                          disabled={busy}
                          className={`priority-btn priority-btn--p${p.value} ${active ? 'is-active' : ''}`}
                          onClick={() => handleWatchlistPriority(p.value)}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Acciones rápidas */}
                <div className="action-sheet__list">
                  <button
                    type="button"
                    className="action-sheet__item"
                    disabled={busy}
                    onClick={handleOpenFullLog}
                  >
                    <span className="action-sheet__icon">＋</span>
                    <span>Registrar en el diario (reseña y etiquetas)</span>
                  </button>
                  <button
                    type="button"
                    className="action-sheet__item"
                    disabled={busy}
                    onClick={handleMarkListened}
                  >
                    <span className="action-sheet__icon">✓</span>
                    <span>
                      {canUnmarkSimpleListened
                        ? 'Quitar de escuchados'
                        : alreadyListened
                          ? 'Registrar otra escucha (sin nota)'
                          : 'Marcar como escuchado (sin nota)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="action-sheet__item"
                    disabled={busy}
                    onClick={handleMarkFavorite}
                  >
                    <span className="action-sheet__icon">♥</span>
                    <span>Marcar como favorito</span>
                  </button>
                  <button
                    type="button"
                    className="action-sheet__item"
                    disabled={busy}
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
