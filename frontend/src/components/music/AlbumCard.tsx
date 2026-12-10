import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import StarRating from '../common/StarRating';
import { HeartIcon, VinylIcon } from '../common/MusicIcons';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { useAlbumActions } from '../../context/AlbumActionsContext';
import { triggerHaptic } from '../../hooks/useLongPress';
import { FALLBACK_COVER, yearOf } from '../../utils/helpers';

const SLIDE_ARM_MS = 210;
const LONG_PRESS_MS = 460;
const MOVE_CANCEL_PX = 10;
const SLIDE_TRIGGER_PX = 14;
const PILL_WIDTH = 224;

const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z';

const RATING_LABELS: Record<string, string> = {
  '0.5': 'Horrible',
  '1': 'Muy malo',
  '1.5': 'Malo',
  '2': 'Flojo',
  '2.5': 'Regular',
  '3': 'Bueno',
  '3.5': 'Muy bueno',
  '4': 'Genial',
  '4.5': 'Excelente',
  '5': 'Obra maestra',
};

interface SlideHudState {
  left: number;
  top: number;
  value: number | null;
}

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
  otherLiked?: boolean;
  otherLikedLabel?: string;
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
  otherLiked,
  otherLikedLabel,
  onClick,
  id,
}: AlbumCardProps) {
  const { openAlbum } = useAlbumTransition();
  const { openAlbumActions, quickRateAlbum } = useAlbumActions();
  const coverRef = useRef<HTMLDivElement>(null);

  const armTimerRef = useRef<number | null>(null);
  const sheetTimerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const slideArmedRef = useRef(false);
  const slideActiveRef = useRef(false);
  const slidePillLeftRef = useRef(0);
  const lastSlideValRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const [pressing, setPressing] = useState(false);
  const [slideHud, setSlideHud] = useState<SlideHudState | null>(null);

  const clearTimers = () => {
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
    if (sheetTimerRef.current !== null) {
      window.clearTimeout(sheetTimerRef.current);
      sheetTimerRef.current = null;
    }
  };

  const resetGesture = () => {
    clearTimers();
    startPosRef.current = null;
    slideArmedRef.current = false;
    slideActiveRef.current = false;
    lastSlideValRef.current = null;
    setPressing(false);
    setSlideHud(null);
  };

  useEffect(() => clearTimers, []);

  const triggerActions = () => {
    if (!mbid) return;
    triggerHaptic(14);
    openAlbumActions({ mbid, title, artist, coverImage, releaseDate });
  };

  const computeSlideRating = (clientX: number): number | null => {
    const pad = 14;
    const trackLeft = slidePillLeftRef.current + pad;
    const trackWidth = PILL_WIDTH - pad * 2;
    const rel = clientX - trackLeft;
    if (rel < -16) return null;
    const ratio = Math.max(0, Math.min(1, rel / trackWidth));
    const stepped = Math.ceil(ratio * 10) / 2;
    return Math.max(0.5, Math.min(5, stepped));
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (!mbid) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressedRef.current = false;
    resetGesture();
    startPosRef.current = { x: e.clientX, y: e.clientY };

    armTimerRef.current = window.setTimeout(() => {
      slideArmedRef.current = true;
      setPressing(true);
      armTimerRef.current = null;
    }, SLIDE_ARM_MS);

    sheetTimerRef.current = window.setTimeout(() => {
      if (slideActiveRef.current) return;
      longPressedRef.current = true;
      clearTimers();
      setPressing(false);
      triggerActions();
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!startPosRef.current) return;
    const dx = e.clientX - startPosRef.current.x;
    const dy = e.clientY - startPosRef.current.y;

    // Si ya estamos en modo "deslizar para valorar", actualizar estrellas en vivo
    if (slideActiveRef.current) {
      e.preventDefault();
      const nextVal = computeSlideRating(e.clientX);
      if (nextVal !== lastSlideValRef.current) {
        lastSlideValRef.current = nextVal;
        if (nextVal !== null) triggerHaptic(7);
        setSlideHud((prev) => (prev ? { ...prev, value: nextVal } : prev));
      }
      return;
    }

    // Antes de armarse el gesto, cualquier movimiento cancela (scroll normal)
    if (!slideArmedRef.current) {
      if (Math.abs(dx) > MOVE_CANCEL_PX || Math.abs(dy) > MOVE_CANCEL_PX) {
        resetGesture();
      }
      return;
    }

    // Gesto armado: si desliza horizontalmente, entramos en modo Slide-to-Rate
    if (Math.abs(dx) > SLIDE_TRIGGER_PX && Math.abs(dx) > Math.abs(dy) * 1.15) {
      clearTimers();
      slideActiveRef.current = true;
      longPressedRef.current = true;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // ignorar si no admite captura
      }

      const rect = (coverRef.current || (e.currentTarget as HTMLElement)).getBoundingClientRect();
      const vw = window.innerWidth;
      const margin = 12;
      const pillLeft = Math.round(
        Math.max(margin, Math.min(vw - PILL_WIDTH - margin, rect.left + rect.width / 2 - PILL_WIDTH / 2))
      );
      const pillTop = Math.round(Math.max(14, rect.top - 78));
      slidePillLeftRef.current = pillLeft;

      const initialVal = computeSlideRating(e.clientX) ?? (rating ?? 3);
      lastSlideValRef.current = initialVal;
      triggerHaptic(12);
      setSlideHud({ left: pillLeft, top: pillTop, value: initialVal });
      return;
    }

    // Si desliza verticalmente, cancelar todo para dejar hacer scroll
    if (Math.abs(dy) > MOVE_CANCEL_PX) {
      resetGesture();
    }
  };

  const handlePointerUp = (e: PointerEvent) => {
    if (slideActiveRef.current) {
      if ((e.currentTarget as HTMLElement).hasPointerCapture?.(e.pointerId)) {
        try {
          (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      const chosen = lastSlideValRef.current;
      resetGesture();
      if (chosen != null && mbid) {
        triggerHaptic(16);
        void quickRateAlbum({ mbid, title, artist, coverImage, releaseDate }, chosen);
      }
      return;
    }
    resetGesture();
  };

  const handleContextMenu = (e: MouseEvent) => {
    if (!mbid) return;
    e.preventDefault();
    e.stopPropagation();
    // Si el gesto táctil (long-press o slide-to-rate) ya se disparó, ignorar el contextmenu posterior del navegador
    if (longPressedRef.current || slideActiveRef.current) return;
    longPressedRef.current = true;
    resetGesture();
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
        {(rating != null || otherLiked) && (
          <div className="album-card__rating-row">
            {rating != null && <StarRating value={rating} size={14} />}
            {otherLiked && (
              <span
                className="album-card__other-liked"
                title={otherLikedLabel || 'Le gustó'}
                aria-label={otherLikedLabel || 'Le gustó'}
              >
                <HeartIcon size={13} filled={false} />
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );

  const hud =
    slideHud &&
    createPortal(
      <div
        className={`slide-rate-hud ${slideHud.value === null ? 'slide-rate-hud--cancel' : ''}`}
        style={{ left: `${slideHud.left}px`, top: `${slideHud.top}px`, width: `${PILL_WIDTH}px` }}
        role="status"
        aria-live="polite"
      >
        <div className="slide-rate-hud__head">
          <span className="slide-rate-hud__title">{title}</span>
          <strong className="slide-rate-hud__score">
            {slideHud.value !== null ? `${slideHud.value.toFixed(1)}★` : 'Cancelar'}
          </strong>
        </div>
        <div className="slide-rate-hud__stars" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((i) => {
            const shown = slideHud.value ?? 0;
            const fill = Math.max(0, Math.min(1, shown - (i - 1)));
            return (
              <span key={i} className={`slide-rate-hud__star ${fill > 0 ? 'is-lit' : ''}`}>
                <svg viewBox="0 0 24 24" width="24" height="24" className="star__bg">
                  <path d={STAR_PATH} />
                </svg>
                <span className="star__fill" style={{ width: `${fill * 100}%` }}>
                  <svg viewBox="0 0 24 24" width="24" height="24">
                    <path d={STAR_PATH} />
                  </svg>
                </span>
              </span>
            );
          })}
        </div>
        <span className="slide-rate-hud__label">
          {slideHud.value !== null
            ? RATING_LABELS[String(slideHud.value)] || 'Suelta para guardar'
            : 'Suelta para cancelar'}
        </span>
      </div>,
      document.body
    );

  const cardClass = `album-card ${pressing ? 'album-card--pressing' : ''} ${slideHud ? 'album-card--sliding' : ''}`;

  if (mbid && !onClick) {
    return (
      <>
        <Link
          id={id}
          to={`/album/${mbid}`}
          className={cardClass}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={resetGesture}
          onPointerLeave={() => {
            if (!slideActiveRef.current) resetGesture();
          }}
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
        {hud}
      </>
    );
  }
  return (
    <>
      <button
        id={id}
        type="button"
        className={`${cardClass} album-card--btn`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={resetGesture}
        onPointerLeave={() => {
          if (!slideActiveRef.current) resetGesture();
        }}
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
      {hud}
    </>
  );
}
