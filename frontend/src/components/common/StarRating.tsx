import { useState } from 'react';

interface StarRatingProps {
  value: number | null;
  onChange?: (v: number | null) => void;
  size?: number;
  id?: string;
}

const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z';

/** Half-star rating (0.5–5). Interactive when `onChange` is provided, read-only otherwise. */
export default function StarRating({ value, onChange, size = 22, id }: StarRatingProps) {
  const [hover, setHover] = useState<number | null>(null);
  const interactive = !!onChange;
  const shown = hover ?? value ?? 0;

  return (
    <div
      id={id}
      className={`stars ${interactive ? 'stars--interactive' : ''}`}
      role={interactive ? 'radiogroup' : 'img'}
      aria-label={value ? `${value} de 5 estrellas` : 'Sin valoración'}
      onMouseLeave={() => setHover(null)}
    >
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, shown - (i - 1)));
        return (
          <span key={i} className="star" style={{ width: size, height: size }}>
            <svg viewBox="0 0 24 24" width={size} height={size} className="star__bg"><path d={STAR_PATH} /></svg>
            <span className="star__fill" style={{ width: `${fill * 100}%` }}>
              <svg viewBox="0 0 24 24" width={size} height={size}><path d={STAR_PATH} /></svg>
            </span>
            {interactive && (
              <>
                <button
                  type="button"
                  id={id ? `${id}-${i - 0.5}` : undefined}
                  className="star__hit star__hit--left"
                  aria-label={`${i - 0.5} estrellas`}
                  onMouseEnter={() => setHover(i - 0.5)}
                  onClick={() => onChange!(value === i - 0.5 ? null : i - 0.5)}
                />
                <button
                  type="button"
                  id={id ? `${id}-${i}` : undefined}
                  className="star__hit star__hit--right"
                  aria-label={`${i} estrellas`}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => onChange!(value === i ? null : i)}
                />
              </>
            )}
          </span>
        );
      })}
      {interactive && <span className="stars__value">{shown ? shown.toFixed(1) : '–'}</span>}
    </div>
  );
}