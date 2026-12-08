import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import StarRating from '../common/StarRating';
import { HeartIcon, VinylIcon } from '../common/MusicIcons';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { useAlbumActions } from '../../context/AlbumActionsContext';
import { FALLBACK_COVER, yearOf } from '../../utils/helpers';

const LONG_PRESS_MS = 420;
const MOVE_CANCEL_PX = 10;

interface AlbumCardProps {
  mbid?: string | null;
  title: string;
  artist: string;
  coverImage?: string;
  releaseDate?: string;
  rating?: number | null;
  badge?: string;
  genres?: string[];
  listened?: boolean;
  liked?: boolean;
  onClick?: () => void;
  id?: string;
}

export default function AlbumCard({
  mbid,
  title,
  artist,
  coverImage,
  releaseDate,
  rating,
  badge,
  genres,
  listened,
  liked,
  onClick,
  id,
}: AlbumCardProps) {
  const { openAlbum } = useAlbumTransition();
  const { openAlbumActions } = useAlbumActions();
  const coverRef = useRef<HTMLDivElement>(null);

  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  };

  useEffect(() => clearTimer, []);

  const triggerActions = () => {
    if (!mbid) return;
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(14);
      } catch {
        // ignore vibration failures
      }
    }
    openAlbumActions({ mbid, title, artist, coverImage, releaseDate });
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (!mbid) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressedRef.current = false;
    startPosRef.current = { x: e.clientX, y: e.clientY };
    clearTimer();
    startPosRef.current = { x: e.clientX, y: e.clientY };
    timerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      timerRef.current = null;
      triggerActions();
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!startPosRef.current || timerRef.current === null) return;
    const dx = Math.abs(e.clientX - startPosRef.current.x);
    const dy = Math.abs(e.clientY - startPosRef.current.y);
    if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
      clearTimer();
    }
  };

  const handleContextMenu = (e: MouseEvent) => {
    if (!mbid) return;
    e.preventDefault();
    clearTimer();
    triggerActions();
  };

  const body = (
    <>
      <div className="album-card__sleeve">
        <div className="album-vinyl" aria-hidden="true">
          <span className="album-vinyl__disc">
            <span
              className="album-vinyl__tint"
              style={{ backgroundImage: `url(${coverImage || FALLBACK_COVER})` }}
            />
            <span className="album-vinyl__grooves" />
            <span
              className="album-vinyl__label"
              style={{ backgroundImage: `url(${coverImage || FALLBACK_COVER})` }}
            />
            <span className="album-vinyl__hole" />
          </span>
        </div>
        <div className="album-card__cover" ref={coverRef}>
          <img
            src={coverImage || FALLBACK_COVER}
            alt={`Portada de ${title}`}
            loading="lazy"
            draggable={false}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = FALLBACK_COVER;
            }}
          />
          {badge && <span className="album-card__badge">{badge}</span>}
          {liked && (
            <span className="album-card__liked" title="Me gusta" aria-label="Me gusta">
              <HeartIcon size={21} filled />
            </span>
          )}
          {listened && (
            <span className="album-card__listened" title="En tu colección" aria-label="En tu colección">
              <VinylIcon size={22} filled />
            </span>
          )}
        </div>
      </div>
      <div className="album-card__meta">
        <h3 className="album-card__title" title={title}>
          {title}
        </h3>
        <p className="album-card__artist">
          {artist}
          {releaseDate && <span className="muted"> · {yearOf(releaseDate)}</span>}
        </p>
        {genres && genres.length > 0 && (
          <div className="album-card__genres" aria-label="Géneros">
            {genres.slice(0, 2).map((g) => (
              <span key={g} className="album-card__genre">
                {g}
              </span>
            ))}
          </div>
        )}
        {rating != null && <StarRating value={rating} size={14} />}
      </div>
    </>
  );

  if (mbid && !onClick) {
    return (
      <Link
        id={id}
        to={`/album/${mbid}`}
        className="album-card"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={clearTimer}
        onPointerCancel={clearTimer}
        onPointerLeave={clearTimer}
        onContextMenu={handleContextMenu}
        onClick={(e) => {
          if (longPressedRef.current) {
            e.preventDefault();
            e.stopPropagation();
            longPressedRef.current = false;
            return;
          }
          openAlbum(
            { mbid, title, artist, coverImage, releaseDate },
            coverRef.current || e.currentTarget,
            e
          );
        }}
      >
        {body}
      </Link>
    );
  }
  return (
    <button
      id={id}
      type="button"
      className="album-card album-card--btn"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onPointerLeave={clearTimer}
      onContextMenu={handleContextMenu}
      onClick={(e) => {
        if (longPressedRef.current) {
          e.preventDefault();
          e.stopPropagation();
          longPressedRef.current = false;
          return;
        }
        onClick?.();
      }}
    >
      {body}
    </button>
  );
}
