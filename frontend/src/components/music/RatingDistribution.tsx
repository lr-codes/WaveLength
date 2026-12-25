import { useId, useMemo, useState } from 'react';
import { RATING_STEPS } from '../../utils/helpers';

interface Props {
  /** Map "0.5".."5" -> count */
  distribution: Record<string, number>;
  height?: number;
}

interface Point {
  x: number;
  y: number;
}

/**
 * Genera una curva cúbica monótona (Fritsch-Carlson) que pasa suavemente por todos los puntos
 * sin sobrepasar nunca la línea base ni crear picos artificiales, dando aspecto de campana de Gauss.
 */
function buildMonotoneSplinePath(pts: Point[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;

  const n = pts.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const d = pts[i + 1].x - pts[i].x || 1;
    dx.push(d);
    dy.push(pts[i + 1].y - pts[i].y);
    slopes.push((pts[i + 1].y - pts[i].y) / d);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 1];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const common = dx[i - 1] + dx[i];
      tangents[i] =
        (3 * common) /
        ((common + dx[i]) / slopes[i - 1] + (common + dx[i - 1]) / slopes[i]);
    }
  }

  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3;
    const c1x = pts[i].x + seg;
    const c1y = pts[i].y + tangents[i] * seg;
    const c2x = pts[i + 1].x - seg;
    const c2y = pts[i + 1].y - tangents[i + 1] * seg;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
}

/** Distribución de valoraciones (0.5★ → 5★) con curva suave tipo campana de Gauss. */
export default function RatingDistribution({ distribution, height = 130 }: Props) {
  const uid = useId().replace(/:/g, '');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const counts = useMemo(
    () => RATING_STEPS.map((s) => distribution[String(s)] ?? distribution[s.toFixed(1)] ?? 0),
    [distribution]
  );

  const total = useMemo(() => counts.reduce((acc, c) => acc + c, 0), [counts]);
  const max = useMemo(() => Math.max(1, ...counts), [counts]);

  const mean = useMemo(() => {
    if (total === 0) return null;
    const sum = RATING_STEPS.reduce((acc, s, i) => acc + s * counts[i], 0);
    return sum / total;
  }, [counts, total]);

  const isCompact = height < 100;
  const vbW = 360;
  const vbH = isCompact ? 84 : 136;
  const padL = 16;
  const padR = 16;
  const padT = isCompact ? 10 : 22;
  const padB = isCompact ? 18 : 24;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;
  const baseY = padT + plotH;

  // 10 pasos equiespaciados con colas suaves en los extremos para cerrar la campana sobre la base
  const stepX = plotW / (RATING_STEPS.length + 1);
  const stepPoints: Point[] = RATING_STEPS.map((_, i) => {
    const x = padL + stepX * (i + 1);
    const ratio = total > 0 ? counts[i] / max : 0;
    const y = baseY - ratio * plotH;
    return { x, y };
  });

  const leftAnchor: Point = { x: padL, y: baseY };
  const rightAnchor: Point = { x: vbW - padR, y: baseY };
  const curvePoints: Point[] = [leftAnchor, ...stepPoints, rightAnchor];

  const linePath = buildMonotoneSplinePath(curvePoints);
  const areaPath = `${linePath} L ${rightAnchor.x.toFixed(2)} ${baseY.toFixed(2)} L ${leftAnchor.x.toFixed(2)} ${baseY.toFixed(2)} Z`;

  // Posición X de la media (μ) sobre el eje 0.5..5.0
  const meanX =
    mean !== null
      ? padL + stepX * (1 + ((mean - RATING_STEPS[0]) / (RATING_STEPS[RATING_STEPS.length - 1] - RATING_STEPS[0])) * (RATING_STEPS.length - 1))
      : null;

  const activeIdx = hoveredIdx;
  const activeStep = activeIdx !== null ? RATING_STEPS[activeIdx] : null;
  const activeCount = activeIdx !== null ? counts[activeIdx] : 0;
  const activePct = total > 0 && activeIdx !== null ? Math.round((activeCount / total) * 100) : 0;

  return (
    <div className={`gauss-chart ${isCompact ? 'gauss-chart--compact' : ''}`}>
      {!isCompact && (
        <div className="gauss-chart__meta">
          {activeStep !== null ? (
            <span className="gauss-chart__readout">
              <strong>{activeStep}★</strong> · {activeCount}{' '}
              {activeCount === 1 ? 'álbum' : 'álbumes'} ({activePct}%)
            </span>
          ) : (
            <span className="muted small">
              {total > 0
                ? `${total} ${total === 1 ? 'valoración' : 'valoraciones'}`
                : 'Sin valoraciones todavía'}
            </span>
          )}
          {mean !== null && (
            <span className="gauss-chart__mean-pill" title={`Nota media: ${mean.toFixed(2)}★`}>
              Media ★ {mean.toFixed(2)}
            </span>
          )}
        </div>
      )}

      <svg
        className="gauss-chart__svg"
        viewBox={`0 0 ${vbW} ${vbH}`}
        style={{ height }}
        role="img"
        aria-label="Distribución de notas"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <linearGradient id={`gauss-fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--rym-cyan)" stopOpacity="0.45" />
            <stop offset="65%" stopColor="var(--rym-blue)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--rym-blue)" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id={`gauss-stroke-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--rym-blue)" />
            <stop offset="50%" stopColor="var(--rym-cyan)" />
            <stop offset="100%" stopColor="var(--accent-green)" />
          </linearGradient>
        </defs>

        {/* Líneas guía horizontales sutiles */}
        {!isCompact && (
          <>
            <line x1={padL} y1={padT + plotH * 0.33} x2={vbW - padR} y2={padT + plotH * 0.33} className="gauss-chart__grid" />
            <line x1={padL} y1={padT + plotH * 0.66} x2={vbW - padR} y2={padT + plotH * 0.66} className="gauss-chart__grid" />
          </>
        )}

        {/* Línea base perfectamente alineada */}
        <line x1={padL} y1={baseY} x2={vbW - padR} y2={baseY} className="gauss-chart__axis" />

        {/* Barras discretas sutiles detrás de la campana */}
        {stepPoints.map((pt, i) => {
          const barW = Math.max(8, stepX * 0.42);
          const barH = Math.max(0, baseY - pt.y);
          const isHovered = hoveredIdx === i;
          return (
            <rect
              key={`bar-${RATING_STEPS[i]}`}
              x={pt.x - barW / 2}
              y={pt.y}
              width={barW}
              height={barH}
              rx={3}
              className={`gauss-chart__bar ${isHovered ? 'is-hovered' : ''}`}
            />
          );
        })}

        {/* Área rellena y curva suave tipo campana de Gauss */}
        {total > 0 && (
          <>
            <path d={areaPath} fill={`url(#gauss-fill-${uid})`} />
            <path
              d={linePath}
              fill="none"
              stroke={`url(#gauss-stroke-${uid})`}
              strokeWidth={isCompact ? 2 : 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {/* Indicador vertical de la media (μ) */}
        {!isCompact && meanX !== null && (
          <line
            x1={meanX}
            y1={padT - 2}
            x2={meanX}
            y2={baseY}
            className="gauss-chart__mean-line"
          />
        )}

        {/* Puntos, contadores y zonas interactivas */}
        {stepPoints.map((pt, i) => {
          const step = RATING_STEPS[i];
          const c = counts[i];
          const isHovered = hoveredIdx === i;
          const isInt = Number.isInteger(step);
          return (
            <g
              key={step}
              className="gauss-chart__col"
              onMouseEnter={() => setHoveredIdx(i)}
              onClick={() => setHoveredIdx((prev) => (prev === i ? null : i))}
            >
              {/* Zona táctil / hover amplia */}
              <rect
                x={pt.x - stepX / 2}
                y={0}
                width={stepX}
                height={vbH}
                fill="transparent"
                style={{ cursor: 'pointer' }}
              >
                <title>{`${step}★ · ${c} ${c === 1 ? 'álbum' : 'álbumes'}`}</title>
              </rect>

              {/* Punto sobre la curva */}
              {(c > 0 || isHovered) && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isHovered ? 4.5 : isCompact ? 2.2 : 3}
                  className={`gauss-chart__dot ${isHovered ? 'is-hovered' : ''}`}
                />
              )}

              {/* Contador encima del punto en modo completo */}
              {!isCompact && c > 0 && (
                <text
                  x={pt.x}
                  y={Math.max(11, pt.y - 7)}
                  textAnchor="middle"
                  className={`gauss-chart__count ${isHovered ? 'is-hovered' : ''}`}
                >
                  {c}
                </text>
              )}

              {/* Etiqueta del eje X perfectamente alineada */}
              {(isInt || !isCompact) && (
                <text
                  x={pt.x}
                  y={vbH - 4}
                  textAnchor="middle"
                  className={`gauss-chart__label ${isInt ? 'is-major' : 'is-half'} ${isHovered ? 'is-hovered' : ''}`}
                >
                  {isInt ? `${step}★` : String(step)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function BarChart({ data }: { data: Record<string, number> }) {
  const keys = Object.keys(data).sort();
  const max = Math.max(1, ...keys.map((k) => data[k]));
  if (!keys.length) return <p className="muted">Sin datos todavía.</p>;
  return (
    <div className="histogram histogram--years" style={{ height: 140 }}>
      {keys.map((k) => (
        <div key={k} className="histogram__col" title={`${k} · ${data[k]}`}>
          <span className="histogram__count">{data[k]}</span>
          <div className="histogram__track">
            <div
              className="histogram__bar"
              style={{ height: `${Math.max(6, (data[k] / max) * 100)}%` }}
            />
          </div>
          <span className="histogram__label">{k}</span>
        </div>
      ))}
    </div>
  );
}
