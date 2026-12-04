import { RATING_STEPS } from '../../utils/helpers';

interface Props {
  /** Map "0.5".."5" -> count */
  distribution: Record<string, number>;
  height?: number;
}

/** Histogram of ratings (0.5 → 5). */
export default function RatingDistribution({ distribution, height = 90 }: Props) {
  const counts = RATING_STEPS.map((s) => distribution[String(s)] ?? distribution[s.toFixed(1)] ?? 0);
  const max = Math.max(1, ...counts);
  return (
    <div className="histogram" style={{ height }}>
      {RATING_STEPS.map((s, i) => (
        <div key={s} className="histogram__col" title={`${s}★ · ${counts[i]}`}>
          {counts[i] > 0 && <span className="histogram__count">{counts[i]}</span>}
          <div className="histogram__bar" style={{ height: `${counts[i] > 0 ? Math.max(8, (counts[i] / max) * 100) : 3}%` }} />
          <span className="histogram__label">{Number.isInteger(s) ? `${s}★` : ''}</span>
        </div>
      ))}
    </div>
  );
}

export function BarChart({ data }: { data: Record<string, number> }) {
  const keys = Object.keys(data).sort();
  const max = Math.max(1, ...keys.map((k) => data[k]));
  if (!keys.length) return <p className="muted">Sin datos todavía.</p>;
  return (
    <div className="histogram histogram--years" style={{ height: 110 }}>
      {keys.map((k) => (
        <div key={k} className="histogram__col" title={`${k} · ${data[k]}`}>
          <span className="histogram__count">{data[k]}</span>
          <div className="histogram__bar" style={{ height: `${(data[k] / max) * 100}%` }} />
          <span className="histogram__label">{k}</span>
        </div>
      ))}
    </div>
  );
}