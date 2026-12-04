import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import StarRating from '../common/StarRating';
import Button from '../common/Button';
import { EmptyState } from '../common/Skeleton';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { FALLBACK_COVER, normalizeTag, yearOf } from '../../utils/helpers';
import type { LogEntry } from '../../types';

const MONTHS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

interface Props {
  entries: LogEntry[];
  username: string;
  isOwn: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  onEdit?: (entry: LogEntry) => void;
  onDelete?: (id: string) => void;
}

interface DayGroup {
  dayKey: string;
  dayNum: string;
  weekday: string;
  entries: LogEntry[];
}

interface MonthGroup {
  monthKey: string;
  monthLabel: string;
  year: number;
  totalEntries: number;
  days: DayGroup[];
}

function entryDateParts(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      weekday: WEEKDAYS_SHORT[now.getDay()],
    };
  }
  return {
    year: d.getFullYear(),
    month: d.getMonth(),
    day: d.getDate(),
    weekday: WEEKDAYS_SHORT[d.getDay()],
  };
}

/** Diario cronológico al estilo Letterboxd: agrupado por mes y día exacto de escucha. */
export default function DiaryView({
  entries,
  username,
  isOwn,
  hasMore,
  onLoadMore,
  onEdit,
  onDelete,
}: Props) {
  const { openAlbum } = useAlbumTransition();
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [expandedReviews, setExpandedReviews] = useState<Record<string, boolean>>({});
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    for (const e of entries) {
      set.add(entryDateParts(e.listenedAt).year);
    }
    return [...set].sort((a, b) => b - a);
  }, [entries]);

  const filtered = useMemo(() => {
    return entries
      .filter((e) => {
        const p = entryDateParts(e.listenedAt);
        if (selectedYear !== 'all' && String(p.year) !== selectedYear) return false;
        if (selectedMonth !== 'all' && String(p.month) !== selectedMonth) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = new Date(b.listenedAt).getTime() - new Date(a.listenedAt).getTime();
        if (diff !== 0) return diff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [entries, selectedYear, selectedMonth]);

  const months = useMemo<MonthGroup[]>(() => {
    const monthMap = new Map<string, MonthGroup>();

    for (const entry of filtered) {
      const p = entryDateParts(entry.listenedAt);
      const monthKey = `${p.year}-${String(p.month + 1).padStart(2, '0')}`;
      const dayKey = `${monthKey}-${String(p.day).padStart(2, '0')}`;

      let mg = monthMap.get(monthKey);
      if (!mg) {
        mg = {
          monthKey,
          monthLabel: MONTHS_ES[p.month] || '',
          year: p.year,
          totalEntries: 0,
          days: [],
        };
        monthMap.set(monthKey, mg);
      }
      mg.totalEntries += 1;

      let dg = mg.days.find((d) => d.dayKey === dayKey);
      if (!dg) {
        dg = {
          dayKey,
          dayNum: String(p.day).padStart(2, '0'),
          weekday: p.weekday,
          entries: [],
        };
        mg.days.push(dg);
      }
      dg.entries.push(entry);
    }

    return [...monthMap.values()];
  }, [filtered]);

  const totalDays = useMemo(
    () => months.reduce((acc, m) => acc + m.days.length, 0),
    [months]
  );

  const toggleReview = (id: string) =>
    setExpandedReviews((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="diary-ledger">
      <div className="diary-toolbar">
        <div className="diary-toolbar__filters">
          <select
            aria-label="Filtrar diario por año"
            className="input input--compact"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
          >
            <option value="all">Todos los años</option>
            {availableYears.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar diario por mes"
            className="input input--compact"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
          >
            <option value="all">Todos los meses</option>
            {MONTHS_ES.map((m, i) => (
              <option key={m} value={String(i)}>
                {m}
              </option>
            ))}
          </select>

          {(selectedYear !== 'all' || selectedMonth !== 'all') && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setSelectedYear('all');
                setSelectedMonth('all');
              }}
            >
              Limpiar
            </button>
          )}
        </div>

        <span className="muted small">
          {filtered.length} {filtered.length === 1 ? 'escucha' : 'escuchas'} · {totalDays}{' '}
          {totalDays === 1 ? 'día' : 'días'}
        </span>
      </div>

      {months.length === 0 ? (
        <EmptyState>No hay escuchas registradas en el periodo seleccionado.</EmptyState>
      ) : (
        <div className="diary-months">
          {months.map((mg) => (
            <section key={mg.monthKey} className="diary-month">
              <header className="diary-month__head">
                <div className="diary-month__title">
                  <span className="diary-month__badge">{mg.monthLabel.slice(0, 3).toUpperCase()}</span>
                  <h3>
                    {mg.monthLabel} <span className="muted">{mg.year}</span>
                  </h3>
                </div>
                <span className="muted small">
                  {mg.totalEntries} {mg.totalEntries === 1 ? 'álbum' : 'álbumes'} · {mg.days.length}{' '}
                  {mg.days.length === 1 ? 'día' : 'días'}
                </span>
              </header>

              <div className="diary-days">
                {mg.days.map((dg) => (
                  <div key={dg.dayKey} className="diary-day">
                    <div className="diary-day__date" aria-label={`Día ${dg.dayNum} (${dg.weekday})`}>
                      <strong className="diary-day__num">{dg.dayNum}</strong>
                      <span className="diary-day__wk">{dg.weekday}</span>
                    </div>

                    <div className="diary-day__items">
                      {dg.entries.map((entry) => {
                        const a = entry.album;
                        const isSpoiler = Boolean(entry.tags?.some((t) => normalizeTag(t) === 'spoiler'));
                        const visibleTags = Array.from(
                          new Set((entry.tags || []).map(normalizeTag).filter((t) => t && t !== 'spoiler'))
                        );
                        const hasReview = Boolean(entry.review?.trim());
                        const isExpanded = Boolean(expandedReviews[entry._id]);
                        const isRevealed = !isSpoiler || Boolean(revealedSpoilers[entry._id]);

                        return (
                          <article key={entry._id} className="diary-row">
                            <Link
                              to={`/album/${a.mbid}`}
                              className="diary-row__cover"
                              onClick={(ev) =>
                                openAlbum(
                                  {
                                    mbid: a.mbid,
                                    title: a.title,
                                    artist: a.artist,
                                    coverImage: a.coverImage,
                                    releaseDate: a.releaseDate,
                                  },
                                  ev.currentTarget,
                                  ev
                                )
                              }
                            >
                              <img
                                src={a.coverImage || FALLBACK_COVER}
                                alt={`Portada de ${a.title}`}
                                loading="lazy"
                                onError={(ev) => {
                                  ev.currentTarget.src = FALLBACK_COVER;
                                }}
                              />
                            </Link>

                            <div className="diary-row__main">
                              <div className="diary-row__top">
                                <Link
                                  to={`/album/${a.mbid}`}
                                  className="diary-row__title"
                                  onClick={(ev) =>
                                    openAlbum(
                                      {
                                        mbid: a.mbid,
                                        title: a.title,
                                        artist: a.artist,
                                        coverImage: a.coverImage,
                                        releaseDate: a.releaseDate,
                                      },
                                      ev.currentTarget.closest('.diary-row')?.querySelector('.diary-row__cover') as HTMLElement | null,
                                      ev
                                    )
                                  }
                                >
                                  <strong>{a.title}</strong>
                                </Link>
                                {a.releaseDate && (
                                  <span className="diary-row__year">{yearOf(a.releaseDate)}</span>
                                )}
                              </div>

                              <p className="diary-row__artist">{a.artist}</p>

                              <div className="diary-row__meta">
                                {entry.rating != null && <StarRating value={entry.rating} size={13} />}
                                {entry.liked && (
                                  <span className="like" title="Favorito">
                                    ♥
                                  </span>
                                )}
                                {entry.relisten && (
                                  <span className="diary-row__flag" title="Reescucha">
                                    ↻
                                  </span>
                                )}
                                {hasReview && (
                                  <button
                                    type="button"
                                    className="diary-row__review-btn"
                                    onClick={() => toggleReview(entry._id)}
                                  >
                                    {isExpanded ? 'Ocultar reseña' : 'Reseña'}
                                  </button>
                                )}
                              </div>

                              {visibleTags.length > 0 && (
                                <div className="diary-row__tags">
                                  {visibleTags.map((t) => (
                                    <Link
                                      key={t}
                                      to={`/u/${username}?tab=tags&tag=${encodeURIComponent(t)}`}
                                      className="chip chip--xs chip--tag-link"
                                    >
                                      #{t}
                                    </Link>
                                  ))}
                                </div>
                              )}

                              {hasReview && isExpanded && (
                                <div className="diary-row__review">
                                  {!isRevealed ? (
                                    <button
                                      type="button"
                                      className="spoiler-gate"
                                      onClick={() =>
                                        setRevealedSpoilers((prev) => ({ ...prev, [entry._id]: true }))
                                      }
                                    >
                                      ⚠ Contiene spoilers — <u>pulsar para leer</u>
                                    </button>
                                  ) : (
                                    <p>{entry.review}</p>
                                  )}
                                </div>
                              )}
                            </div>

                            {isOwn && (onEdit || onDelete) && (
                              <div className="diary-row__actions">
                                {onEdit && (
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    aria-label="Editar entrada"
                                    title="Editar"
                                    onClick={() => onEdit(entry)}
                                  >
                                    ✎
                                  </button>
                                )}
                                {onDelete && (
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    aria-label="Eliminar entrada"
                                    title="Eliminar"
                                    onClick={() => onDelete(entry._id)}
                                  >
                                    🗑
                                  </button>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {hasMore && onLoadMore && (
        <div className="mt">
          <Button id="profile-load-more" variant="ghost" onClick={onLoadMore}>
            Cargar más escuchas
          </Button>
        </div>
      )}
    </div>
  );
}
