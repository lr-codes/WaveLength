import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

interface StarRatingProps {
  value: number | null;
  onChange?: (v: number | null) => void;
  size?: number;
  id?: string;
  showLabel?: boolean;
}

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

/**
 * Valoración por medias estrellas (0.5–5.0) con relleno continuo de izquierda a derecha.
 * Soporta clic, hover y deslizamiento táctil/ratón continuo con respuesta instantánea.
 */
export default function StarRating({ value, onChange, size = 22, id, showLabel = true }: StarRatingProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [poppedStar, setPoppedStar] = useState<number | null>(null);
  const lastStepRef = useRef<number | null>(null);
  const startValRef = useRef<number | null>(null);
  const movedRef = useRef(false);

  const interactive = !!onChange;
  const shown = preview ?? value ?? 0;

  const vibrateStep = () => {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(7);
      }
    } catch {
      // ignorar si no está soportado
    }
  };

  const computeFromClientX = useCallback((clientX: number): number | null => {
    const el = trackRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    if (x < -10) return null;
    const ratio = Math.max(0, Math.min(1, x / rect.width));
    const stepped = Math.ceil(ratio * 10) / 2;
    return Math.max(0.5, Math.min(5, stepped));
  }, []);

  const triggerPop = (v: number | null) => {
    if (!v) return;
    setPoppedStar(null);
    requestAnimationFrame(() => {
      setPoppedStar(Math.ceil(v));
      window.setTimeout(() => setPoppedStar(null), 520);
    });
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const v = computeFromClientX(e.clientX);
    startValRef.current = value;
    movedRef.current = false;
    lastStepRef.current = v;
    setDragging(true);
    setPreview(v);
    vibrateStep();
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const v = computeFromClientX(e.clientX);
    if (dragging) {
      if (v !== lastStepRef.current) {
        movedRef.current = true;
        lastStepRef.current = v;
        setPreview(v);
        vibrateStep();
      }
    } else if (e.pointerType === 'mouse') {
      setPreview(v);
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!interactive || !dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalVal = computeFromClientX(e.clientX);
    setDragging(false);
    setPreview(null);

    if (!movedRef.current && finalVal === startValRef.current) {
      onChange!(null);
    } else {
      onChange!(finalVal);
      triggerPop(finalVal);
    }
  };

  const handlePointerCancel = () => {
    if (!interactive) return;
    setDragging(false);
    setPreview(null);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const cur = value ?? 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.min(5, cur + 0.5);
      onChange!(next);
      triggerPop(next);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = cur <= 0.5 ? null : cur - 0.5;
      onChange!(next);
      triggerPop(next);
    } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
      e.preventDefault();
      onChange!(null);
    }
  };

  const activeStarIdx = shown > 0 ? Math.ceil(shown) : 0;
  const labelText = shown > 0 ? RATING_LABELS[String(shown)] : '';

  return (
    <div
      id={id}
      className={`stars ${interactive ? 'stars--interactive' : ''} ${dragging ? 'stars--dragging' : ''}`}
      role={interactive ? 'slider' : 'img'}
      tabIndex={interactive ? 0 : undefined}
      aria-label={value ? `${value} de 5 estrellas` : 'Sin valoración'}
      aria-valuemin={interactive ? 0 : undefined}
      aria-valuemax={interactive ? 5 : undefined}
      aria-valuenow={interactive ? (value ?? 0) : undefined}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={trackRef}
        className="stars__track"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => {
          if (!dragging) setPreview(null);
        }}
      >
        {[1, 2, 3, 4, 5].map((i) => {
          const fill = Math.max(0, Math.min(1, shown - (i - 1)));
          const isLead = interactive && (dragging || preview !== null) && activeStarIdx === i;
          const isPopped = poppedStar !== null && i <= poppedStar;
          const isFiveBurst = poppedStar === 5 && i === 5;
          return (
            <span
              key={i}
              className={`star ${fill > 0 ? 'star--lit' : ''} ${isLead ? 'star--active' : ''} ${isPopped ? 'star--pop' : ''} ${isFiveBurst ? 'star--five-burst' : ''}`}
              style={{
                width: size,
                height: size,
                animationDelay: isPopped ? `${(i - 1) * 34}ms` : undefined,
              }}
            >
              <svg viewBox="0 0 24 24" width={size} height={size} className="star__bg">
                <path d={STAR_PATH} />
              </svg>
              <span className="star__fill" style={{ width: `${fill * 100}%` }}>
                <svg viewBox="0 0 24 24" width={size} height={size}>
                  <path d={STAR_PATH} />
                </svg>
              </span>
            </span>
          );
        })}
      </div>

      {interactive && (
        <span className={`stars__readout ${dragging ? 'stars__readout--active' : ''}`}>
          <strong className="stars__value">{shown ? shown.toFixed(1) : '–'}</strong>
          {showLabel && labelText && <small className="stars__label">{labelText}</small>}
        </span>
      )}
    </div>
  );
}
