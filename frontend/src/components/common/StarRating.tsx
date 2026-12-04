import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

interface StarRatingProps {
  value: number | null;
  onChange?: (v: number | null) => void;
  size?: number;
  id?: string;
  showLabel?: boolean;
}

// Geometría exacta de estrella regular de 5 puntas centrada en (12, 12), R=10, r=4.2
const FULL_STAR_PATH =
  'M12 2 L14.47 8.60 L21.51 8.91 L15.99 13.30 L17.88 20.09 L12 16.20 L6.12 20.09 L8.01 13.30 L2.49 8.91 L9.53 8.60 Z';

// Cada una de las 5 puntas como sector simétrico exacto desde el centro (12, 12) en sentido horario
const POINT_PATHS = [
  'M12 12 L9.53 8.60 L12 2 L14.47 8.60 Z',      // Punta 1 (superior)
  'M12 12 L14.47 8.60 L21.51 8.91 L15.99 13.30 Z', // Punta 2 (derecha)
  'M12 12 L15.99 13.30 L17.88 20.09 L12 16.20 Z',  // Punta 3 (inferior derecha)
  'M12 12 L12 16.20 L6.12 20.09 L8.01 13.30 Z',    // Punta 4 (inferior izquierda)
  'M12 12 L8.01 13.30 L2.49 8.91 L9.53 8.60 Z',    // Punta 5 (izquierda)
];

// Media estrella exacta (50% simétrico por el eje vertical central) para pasos de 0.5★
const HALF_STAR_PATH =
  'M12 2 L12 16.20 L6.12 20.09 L8.01 13.30 L2.49 8.91 L9.53 8.60 Z';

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
 * Valoración por estrellas (0.5–5.0 interactivo y promedios decimales por puntas).
 * Cada punta es una quinta parte simétrica respecto al centro (ej. 4.1 = 4 estrellas + 1 punta).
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
    setPoppedStar(Math.ceil(v));
    window.setTimeout(() => setPoppedStar(null), 260);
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

  const renderFillPaths = (fill: number) => {
    if (fill <= 0.001) return null;
    if (fill >= 0.99) return <path d={FULL_STAR_PATH} className="star__fill-path" />;
    if (Math.abs(fill - 0.5) < 0.05) return <path d={HALF_STAR_PATH} className="star__fill-path" />;

    // Relleno radial por puntas simétricas respecto al centro (1 a 4 puntas)
    const pointsCount = Math.max(1, Math.min(4, Math.round(fill * 5)));
    return (
      <>
        {POINT_PATHS.slice(0, pointsCount).map((d, idx) => (
          <path key={idx} d={d} className="star__fill-path" />
        ))}
      </>
    );
  };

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
          const isPopped = poppedStar === i;
          return (
            <span
              key={i}
              className={`star ${fill > 0 ? 'star--lit' : ''} ${isLead ? 'star--active' : ''} ${isPopped ? 'star--pop' : ''}`}
              style={{ width: size, height: size }}
            >
              <svg viewBox="0 0 24 24" width={size} height={size} className="star__svg">
                <path d={FULL_STAR_PATH} className="star__bg-path" />
                {renderFillPaths(fill)}
              </svg>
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
