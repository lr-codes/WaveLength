import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import * as api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLogModal } from '../../context/LogModalContext';
import { useSpotifySuggestions } from '../../context/SpotifySuggestionsContext';
import type { FriendRecommendation, SocialNotification, Suggestion } from '../../types';
import { FALLBACK_COVER, formatDate } from '../../utils/helpers';

const MAX_VISIBLE = 4;
const REMOVE_ANIMATION_MS = 220;

function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'ahora';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'ahora';
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} d`;
  return formatDate(iso);
}

function TrashIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
}

function useIsMobile(breakpoint = 768): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= breakpoint : false
  );

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [breakpoint]);

  return isMobile;
}

interface NotificationItemProps {
  suggestion: Suggestion;
  busy: boolean;
  onWatchlist: () => void;
  onRate: () => void;
  onDismiss: () => void;
}

function NotificationItem({
  suggestion,
  busy,
  onWatchlist,
  onRate,
  onDismiss,
}: NotificationItemProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const removedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const touchRef = useRef<{
    x: number;
    y: number;
    time: number;
    locked: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const triggerRemove = useCallback(() => {
    if (removedRef.current) return;
    removedRef.current = true;
    setDragging(false);
    setRemoving(true);
    setOffsetX(-420);
    timerRef.current = window.setTimeout(() => {
      onDismiss();
    }, REMOVE_ANIMATION_MS);
  }, [onDismiss]);

  const getThreshold = () => {
    const w = cardRef.current?.offsetWidth || 320;
    return Math.max(88, Math.min(130, w * 0.3));
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (removing || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), locked: 'none' };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchRef.current;
    if (!start || removing || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (start.locked === 'none') {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        start.locked = 'horizontal';
        setDragging(true);
      } else if (Math.abs(dy) > 8) {
        start.locked = 'vertical';
        return;
      } else {
        return;
      }
    }

    if (start.locked !== 'horizontal') return;

    // Deslizar a la izquierda para borrar; pequeña resistencia si se tira a la derecha
    const next = dx < 0 ? Math.max(-280, dx) : Math.min(18, dx * 0.15);
    setOffsetX(next);
  };

  const handleTouchEnd = () => {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start || start.locked !== 'horizontal' || removing) {
      setDragging(false);
      return;
    }

    const elapsed = Math.max(1, Date.now() - start.time);
    const velocity = offsetX / elapsed; // px/ms (negativo hacia la izquierda)
    const threshold = getThreshold();

    if (offsetX <= -threshold || (velocity < -0.45 && offsetX < -42)) {
      triggerRemove();
    } else {
      setDragging(false);
      setOffsetX(0);
    }
  };

  const threshold = getThreshold();
  const swipeProgress = Math.min(1, Math.abs(Math.min(0, offsetX)) / threshold);
  const armed = offsetX <= -threshold;
  const relTime = formatRelativeTime(suggestion.detectedAt);

  return (
    <div
      ref={cardRef}
      className={`notif-item ${removing ? 'notif-item--removing' : ''}`}
      role="listitem"
    >
      {/* Fondo rojo visible al deslizar a la izquierda en móvil */}
      <div
        className={`notif-item__swipe-bg ${armed ? 'is-armed' : ''}`}
        style={{ opacity: removing ? 1 : Math.max(0.15, swipeProgress) }}
        aria-hidden="true"
      >
        <span
          className="notif-item__swipe-label"
          style={{ transform: `scale(${0.85 + swipeProgress * 0.2})` }}
        >
          <TrashIcon size={18} />
          <span>{armed ? 'Soltar para borrar' : 'Eliminar'}</span>
        </span>
      </div>

      {/* Superficie interactiva de la notificación */}
      <div
        className={`notif-item__card ${dragging ? 'is-dragging' : ''}`}
        style={{ transform: `translate3d(${offsetX}px, 0, 0)` }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <img
          src={suggestion.album.coverImage || FALLBACK_COVER}
          alt={suggestion.album.title}
          className="notif-item__cover"
          onError={(e) => {
            e.currentTarget.src = FALLBACK_COVER;
          }}
        />

        <div className="notif-item__body">
          <div className="notif-item__top">
            <span className="notif-item__meta">
              <span className="notif-item__dot" aria-hidden="true" />
              Spotify · {Math.round(suggestion.percentListened)}%
              {suggestion.album.tracksPlayed && suggestion.album.totalTracks
                ? ` (${suggestion.album.tracksPlayed}/${suggestion.album.totalTracks})`
                : ''}
              {relTime ? ` · ${relTime}` : ''}
            </span>

            <button
              type="button"
              id={`suggestion-dismiss-${suggestion._id}`}
              className="notif-item__trash"
              aria-label={`Eliminar notificación de ${suggestion.album.title}`}
              title="Eliminar notificación"
              onClick={triggerRemove}
            >
              <TrashIcon size={15} />
            </button>
          </div>

          <p className="notif-item__title" title={suggestion.album.title}>
            {suggestion.album.title}
          </p>
          <p className="notif-item__artist" title={suggestion.album.artist}>
            {suggestion.album.artist}
          </p>

          <div className="notif-item__actions">
            <button
              type="button"
              id={`suggestion-watchlist-${suggestion._id}`}
              className="btn btn--primary btn--sm notif-item__btn"
              disabled={busy || removing}
              onClick={onWatchlist}
            >
              ⏱ Más tarde
            </button>
            <button
              type="button"
              id={`suggestion-accept-${suggestion._id}`}
              className="btn btn--subtle btn--sm notif-item__btn"
              disabled={removing}
              onClick={onRate}
            >
              ★ Valorar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface FriendRecNotificationProps {
  rec: FriendRecommendation;
  busy: boolean;
  onWatchlist: () => void;
  onOpenAlbum: () => void;
  onDismiss: () => void;
}

function FriendRecNotificationItem({
  rec,
  busy,
  onWatchlist,
  onOpenAlbum,
  onDismiss,
}: FriendRecNotificationProps) {
  const [removing, setRemoving] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const triggerRemove = () => {
    if (removing) return;
    setRemoving(true);
    timerRef.current = window.setTimeout(() => {
      onDismiss();
    }, REMOVE_ANIMATION_MS);
  };

  const relTime = formatRelativeTime(rec.createdAt);

  return (
    <div
      className={`notif-item ${removing ? 'notif-item--removing' : ''}`}
      role="listitem"
    >
      <div className="notif-item__card">
        <img
          src={rec.album.coverImage || FALLBACK_COVER}
          alt={rec.album.title}
          className="notif-item__cover"
          onClick={onOpenAlbum}
          style={{ cursor: 'pointer' }}
          onError={(e) => {
            e.currentTarget.src = FALLBACK_COVER;
          }}
        />

        <div className="notif-item__body">
          <div className="notif-item__top">
            <span className="notif-item__meta">
              <span className="notif-item__dot notif-item__dot--friend" aria-hidden="true" />
              💌 @{rec.sender.username} te recomendó
              {relTime ? ` · ${relTime}` : ''}
            </span>

            <button
              type="button"
              className="notif-item__trash"
              aria-label={`Descartar recomendación de ${rec.album.title}`}
              title="Descartar"
              onClick={triggerRemove}
            >
              <TrashIcon size={15} />
            </button>
          </div>

          <p
            className="notif-item__title"
            title={rec.album.title}
            onClick={onOpenAlbum}
            style={{ cursor: 'pointer' }}
          >
            {rec.album.title}
          </p>
          <p className="notif-item__artist" title={rec.album.artist}>
            {rec.album.artist}
          </p>
          {rec.message && (
            <p className="notif-item__quote">«{rec.message}»</p>
          )}

          <div className="notif-item__actions">
            <button
              type="button"
              className="btn btn--primary btn--sm notif-item__btn"
              disabled={busy || removing}
              onClick={onWatchlist}
            >
              ⏱ Por escuchar
            </button>
            <button
              type="button"
              className="btn btn--subtle btn--sm notif-item__btn"
              disabled={removing}
              onClick={onOpenAlbum}
            >
              → Ver álbum
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SocialNotifItemProps {
  notif: SocialNotification;
  onOpen: () => void;
  onDismiss: () => void;
}

function SocialNotificationItem({ notif, onOpen, onDismiss }: SocialNotifItemProps) {
  const [removing, setRemoving] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const triggerRemove = () => {
    if (removing) return;
    setRemoving(true);
    timerRef.current = window.setTimeout(() => {
      onDismiss();
    }, REMOVE_ANIMATION_MS);
  };

  const relTime = formatRelativeTime(notif.createdAt);
  const metaText =
    notif.type === 'review_reply'
      ? `💬 @${notif.actor.username} respondió a tu reseña`
      : notif.type === 'review_like'
        ? `♥ A @${notif.actor.username} le gustó tu reseña`
        : notif.type === 'follow'
          ? `👤 @${notif.actor.username} te empezó a seguir`
          : `👋 @${notif.actor.username} dejó de seguirte`;

  const actionLabel =
    notif.type === 'review_reply' || notif.type === 'review_like' ? '→ Ver álbum' : '→ Ver perfil';

  return (
    <div
      className={`notif-item ${removing ? 'notif-item--removing' : ''}`}
      role="listitem"
    >
      <div className="notif-item__card">
        {notif.albumCover ? (
          <img
            src={notif.albumCover}
            alt={notif.albumTitle || ''}
            className="notif-item__cover"
            onClick={onOpen}
            style={{ cursor: 'pointer' }}
            onError={(e) => {
              e.currentTarget.src = FALLBACK_COVER;
            }}
          />
        ) : notif.actor.profilePicture ? (
          <img
            src={notif.actor.profilePicture}
            alt={notif.actor.username}
            className="notif-item__cover notif-item__cover--avatar"
            onClick={onOpen}
            style={{ cursor: 'pointer' }}
          />
        ) : (
          <div
            className="notif-item__cover notif-item__cover--letter"
            onClick={onOpen}
            style={{ cursor: 'pointer' }}
          >
            {notif.actor.username[0]?.toUpperCase()}
          </div>
        )}

        <div className="notif-item__body">
          <div className="notif-item__top">
            <span className="notif-item__meta">
              <span className="notif-item__dot notif-item__dot--social" aria-hidden="true" />
              {metaText}
              {relTime ? ` · ${relTime}` : ''}
            </span>

            <button
              type="button"
              className="notif-item__trash"
              aria-label="Descartar notificación"
              title="Descartar"
              onClick={triggerRemove}
            >
              <TrashIcon size={15} />
            </button>
          </div>

          {notif.albumTitle && (
            <p
              className="notif-item__title"
              title={notif.albumTitle}
              onClick={onOpen}
              style={{ cursor: 'pointer' }}
            >
              {notif.albumTitle}
            </p>
          )}
          {notif.excerpt && <p className="notif-item__quote">«{notif.excerpt}»</p>}

          <div className="notif-item__actions">
            <button
              type="button"
              className="btn btn--subtle btn--sm notif-item__btn"
              disabled={removing}
              onClick={onOpen}
            >
              {actionLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Campana y centro de notificaciones (actividad social + recomendaciones de amigos + Spotify). */
export default function SuggestionsBell() {
  const { user, refreshUser } = useAuth();
  const { notifyChange, showToast } = useLogModal();
  const navigate = useNavigate();
  const { suggestions, busyId, refresh, addToWatchlist, rateNow, dismiss } = useSpotifySuggestions();
  const [socialNotifs, setSocialNotifs] = useState<SocialNotification[]>([]);
  const [friendRecs, setFriendRecs] = useState<FriendRecommendation[]>([]);
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile(768);
  const connected = !!user?.spotify?.connected;

  const loadSocialAndRecs = useCallback(async () => {
    if (!user) {
      setSocialNotifs([]);
      setFriendRecs([]);
      return;
    }
    const [notifs, recs] = await Promise.all([
      api.getSocialNotifications().catch(() => [] as SocialNotification[]),
      api.getReceivedFriendRecommendations().catch(() => [] as FriendRecommendation[]),
    ]);
    setSocialNotifs(notifs);
    setFriendRecs(recs);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setSocialNotifs([]);
      setFriendRecs([]);
      return;
    }
    loadSocialAndRecs();
    const timer = window.setInterval(loadSocialAndRecs, 90_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadSocialAndRecs();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user, loadSocialAndRecs]);

  const activeSpotify = connected ? suggestions : [];
  const totalCount = socialNotifs.length + friendRecs.length + activeSpotify.length;
  const visibleSocialNotifs = socialNotifs.slice(0, MAX_VISIBLE);
  const friendSlots = Math.max(0, MAX_VISIBLE - visibleSocialNotifs.length);
  const visibleFriendRecs = friendRecs.slice(0, friendSlots);
  const spotifySlots = Math.max(0, MAX_VISIBLE - visibleSocialNotifs.length - visibleFriendRecs.length);
  const visibleSuggestions = activeSpotify.slice(0, spotifySlots);
  const visibleCount = visibleSocialNotifs.length + visibleFriendRecs.length + visibleSuggestions.length;
  const remainingCount = Math.max(0, totalCount - visibleCount);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (bellRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Bloquear scroll del fondo mientras la hoja de notificaciones está abierta en móvil
  useEffect(() => {
    if (!open || !isMobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, isMobile]);

  if (!user) return null;

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        loadSocialAndRecs(),
        connected ? refresh() : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDismissSocial = async (id: string) => {
    setSocialNotifs((prev) => prev.filter((x) => x.id !== id));
    await api.dismissSocialNotification(id).catch(() => undefined);
  };

  const handleOpenSocial = (notif: SocialNotification) => {
    setOpen(false);
    void handleDismissSocial(notif.id);
    if ((notif.type === 'review_reply' || notif.type === 'review_like') && notif.albumMbid) {
      navigate(`/album/${notif.albumMbid}`);
    } else {
      navigate(`/u/${notif.actor.username}`);
    }
  };

  const handleFriendWatchlist = async (rec: FriendRecommendation) => {
    if (friendBusyId) return;
    setFriendBusyId(rec.id);
    try {
      await api.addToWatchlist(rec.album.mbid, 2, {
        title: rec.album.title,
        artist: rec.album.artist,
        coverImage: rec.album.coverImage,
        releaseDate: rec.album.releaseDate,
      });
      await api.updateFriendRecommendationStatus(rec.id, 'accepted').catch(() => undefined);
      setFriendRecs((prev) => prev.filter((x) => x.id !== rec.id));
      refreshUser().catch(() => undefined);
      notifyChange(`«${rec.album.title}» añadido a Por escuchar`);
    } catch (err) {
      showToast(api.errorMessage(err, 'No se pudo añadir a Por escuchar'));
    } finally {
      setFriendBusyId(null);
    }
  };

  const handleFriendDismiss = async (id: string) => {
    setFriendRecs((prev) => prev.filter((x) => x.id !== id));
    await api.updateFriendRecommendationStatus(id, 'dismissed').catch(() => undefined);
  };

  const panelContent = (
    <div
      ref={panelRef}
      className={`notif-panel ${isMobile ? 'notif-panel--sheet' : 'notif-panel--popover'}`}
      role="dialog"
      aria-label="Centro de notificaciones"
    >
      {isMobile && <div className="notif-panel__handle" aria-hidden="true" />}

      <div className="notif-panel__header">
        <div className="notif-panel__heading">
          <h3 className="notif-panel__title">Notificaciones</h3>
          {totalCount > 0 && (
            <span className="notif-panel__count">
              {totalCount > MAX_VISIBLE
                ? `${visibleCount} de ${totalCount}`
                : totalCount}
            </span>
          )}
        </div>

        <div className="notif-panel__header-actions">
          <button
            type="button"
            className={`notif-panel__icon-btn ${refreshing ? 'is-spinning' : ''}`}
            onClick={handleRefresh}
            aria-label="Actualizar notificaciones"
            title="Comprobar notificaciones ahora"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
          </button>
          <button
            type="button"
            className="notif-panel__icon-btn"
            onClick={() => setOpen(false)}
            aria-label="Cerrar notificaciones"
            title="Cerrar"
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      {totalCount === 0 ? (
        <div className="notif-panel__empty">
          <div className="notif-panel__empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
          </div>
          <p className="notif-panel__empty-title">Todo al día</p>
          <p className="notif-panel__empty-desc">
            Cuando un amigo te recomiende un álbum{connected ? ' o escuches en torno al 70% de un disco en Spotify' : ''} aparecerá aquí.
          </p>
        </div>
      ) : (
        <>
          <p className="notif-panel__hint">
            {friendRecs.length > 0 && activeSpotify.length === 0
              ? 'Recomendaciones de tus amigos · Pulsa la papelera para descartar'
              : isMobile
                ? 'Desliza a la izquierda sobre un aviso para eliminarlo'
                : 'Recomendaciones y avisos de Spotify · Pulsa la papelera para descartar'}
          </p>

          <div className="notif-list" role="list">
            {visibleSocialNotifs.map((n) => (
              <SocialNotificationItem
                key={n.id}
                notif={n}
                onOpen={() => handleOpenSocial(n)}
                onDismiss={() => handleDismissSocial(n.id)}
              />
            ))}
            {visibleFriendRecs.map((rec) => (
              <FriendRecNotificationItem
                key={rec.id}
                rec={rec}
                busy={friendBusyId === rec.id}
                onWatchlist={() => handleFriendWatchlist(rec)}
                onOpenAlbum={() => {
                  setOpen(false);
                  navigate(`/album/${rec.album.mbid}`);
                }}
                onDismiss={() => handleFriendDismiss(rec.id)}
              />
            ))}
            {visibleSuggestions.map((s) => (
              <NotificationItem
                key={s._id}
                suggestion={s}
                busy={busyId === s._id}
                onWatchlist={() => addToWatchlist(s)}
                onRate={() => {
                  setOpen(false);
                  rateNow(s);
                }}
                onDismiss={() => dismiss(s._id)}
              />
            ))}
          </div>

          {remainingCount > 0 && (
            <div className="notif-panel__footer">
              <span className="notif-panel__queue-dot" aria-hidden="true" />
              <span>
                +{remainingCount} {remainingCount === 1 ? 'notificación más' : 'notificaciones más'} en cola
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="bell" ref={bellRef}>
      <button
        type="button"
        id="suggestions-bell"
        className={`icon-btn bell__btn ${open ? 'bell__btn--active' : ''}`}
        aria-label={`Notificaciones${totalCount > 0 ? ` (${totalCount} pendientes)` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {totalCount > 0 && (
          <span className="bell__dot" aria-hidden="true">
            {totalCount > 99 ? '99+' : totalCount}
          </span>
        )}
      </button>

      {open &&
        (isMobile
          ? createPortal(
              <div className="notif-backdrop" onClick={() => setOpen(false)}>
                <div className="notif-sheet-wrap" onClick={(e) => e.stopPropagation()}>
                  {panelContent}
                </div>
              </div>,
              document.body
            )
          : panelContent)}
    </div>
  );
}
