import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import RatingDistribution, { BarChart } from './RatingDistribution';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { EmptyState } from '../common/Skeleton';
import { FALLBACK_COVER, isCollectionOnlyEntry } from '../../utils/helpers';
import { isValidGenreTag } from '../../utils/genres';
import type { LogEntry, UserStats } from '../../types';

interface Props {
  entries: LogEntry[];
  stats: UserStats;
}

const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTHS_FULL = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function normalizeGenre(raw: string): string {
  const s = raw.trim();
  if (!s || !isValidGenreTag(s)) return '';
  const low = s.toLowerCase();
  if (low === 'hip-hop' || low === 'hip hop' || low === 'hip-hop/rap' || low === 'rap') return 'Hip Hop';
  if (low === 'r&b/soul' || low === 'r&b' || low === 'contemporary r&b') return 'R&B';
  if (low === 'alt-rock' || low === 'alternative' || low === 'alternativa') return 'Alternative';
  if (low === 'electrónica' || low === 'electronic' || low === 'electronica') return 'Electronic';
  if (low === 'música latina' || low === 'urbano latino' || low === 'latin') return 'Latin';
  return s;
}

function releaseYearOf(iso?: string): number | null {
  if (!iso) return null;
  const y = parseInt(iso.slice(0, 4), 10);
  return Number.isFinite(y) && y >= 1900 && y <= 2035 ? y : null;
}

export default function ProfileStats({ entries, stats }: Props) {
  const { openAlbum } = useAlbumTransition();

  // Solo las entradas con fecha real de diario cuentan para gráficos mensuales/anuales
  const datedEntries = useMemo(
    () => entries.filter((e) => !isCollectionOnlyEntry(e)),
    [entries]
  );

  const availableYears = useMemo(() => {
    const ys = new Set<number>();
    for (const e of datedEntries) {
      if (!e.listenedAt) continue;
      const y = new Date(e.listenedAt).getFullYear();
      if (Number.isFinite(y)) ys.add(y);
    }
    return [...ys].sort((a, b) => b - a);
  }, [datedEntries]);

  const [selectedYear, setSelectedYear] = useState<number | 'all'>(() =>
    availableYears[0] ?? new Date().getFullYear()
  );
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [genreSort, setGenreSort] = useState<'count' | 'rating'>('count');
  const [artistSort, setArtistSort] = useState<'count' | 'rating'>('count');
  const [timelineMode, setTimelineMode] = useState<'listened' | 'decade'>('listened');

  // Álbumes únicos para KPIs y rankings
  const uniqueAlbums = useMemo(() => {
    const map = new Map<string, LogEntry>();
    for (const e of entries) {
      if (!e.album?.mbid) continue;
      if (!map.has(e.album.mbid)) map.set(e.album.mbid, e);
    }
    return Array.from(map.values());
  }, [entries]);

  // Ranking por género (global)
  const genreStats = useMemo(() => {
    const map = new Map<string, { genre: string; count: number; ratingSum: number; ratingCount: number }>();
    for (const e of entries) {
      const seenInEntry = new Set<string>();
      for (const raw of e.album?.genres || []) {
        const g = normalizeGenre(raw);
        if (!g || seenInEntry.has(g)) continue;
        seenInEntry.add(g);
        const cur = map.get(g) || { genre: g, count: 0, ratingSum: 0, ratingCount: 0 };
        cur.count += 1;
        if (e.rating != null) {
          cur.ratingSum += Number(e.rating);
          cur.ratingCount += 1;
        }
        map.set(g, cur);
      }
    }
    return [...map.values()].map((g) => ({
      ...g,
      avg: g.ratingCount > 0 ? g.ratingSum / g.ratingCount : null,
    }));
  }, [entries]);

  const sortedGenres = useMemo(() => {
    const list = [...genreStats];
    if (genreSort === 'rating') {
      return list
        .filter((g) => g.avg !== null)
        .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || b.count - a.count)
        .slice(0, 10);
    }
    return list.sort((a, b) => b.count - a.count || (b.avg ?? 0) - (a.avg ?? 0)).slice(0, 10);
  }, [genreStats, genreSort]);

  // Ranking por artista
  const artistStats = useMemo(() => {
    const map = new Map<string, { artist: string; count: number; uniqueMbids: Set<string>; ratingSum: number; ratingCount: number }>();
    for (const e of entries) {
      const artist = e.album?.artist?.trim();
      if (!artist) continue;
      const cur = map.get(artist) || {
        artist,
        count: 0,
        uniqueMbids: new Set<string>(),
        ratingSum: 0,
        ratingCount: 0,
      };
      cur.count += 1;
      if (e.album.mbid) cur.uniqueMbids.add(e.album.mbid);
      if (e.rating != null) {
        cur.ratingSum += Number(e.rating);
        cur.ratingCount += 1;
      }
      map.set(artist, cur);
    }
    return [...map.values()].map((a) => ({
      artist: a.artist,
      count: a.count,
      albumsCount: a.uniqueMbids.size,
      avg: a.ratingCount > 0 ? a.ratingSum / a.ratingCount : null,
    }));
  }, [entries]);

  const sortedArtists = useMemo(() => {
    const list = [...artistStats];
    if (artistSort === 'rating') {
      return list
        .filter((a) => a.avg !== null)
        .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || b.count - a.count)
        .slice(0, 8);
    }
    return list.sort((a, b) => b.count - a.count || (b.avg ?? 0) - (a.avg ?? 0)).slice(0, 8);
  }, [artistStats, artistSort]);

  // Estadísticas por mes para el año seleccionado (y géneros de cada mes)
  const monthlyData = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, idx) => ({
      month: idx,
      entries: [] as LogEntry[],
      genres: new Map<string, number>(),
      ratingSum: 0,
      ratingCount: 0,
    }));

    for (const e of datedEntries) {
      if (!e.listenedAt) continue;
      const d = new Date(e.listenedAt);
      if (Number.isNaN(d.getTime())) continue;
      if (selectedYear !== 'all' && d.getFullYear() !== selectedYear) continue;

      const m = months[d.getMonth()];
      m.entries.push(e);
      if (e.rating != null) {
        m.ratingSum += Number(e.rating);
        m.ratingCount += 1;
      }
      const seenG = new Set<string>();
      for (const raw of e.album?.genres || []) {
        const g = normalizeGenre(raw);
        if (!g || seenG.has(g)) continue;
        seenG.add(g);
        m.genres.set(g, (m.genres.get(g) || 0) + 1);
      }
    }

    return months.map((m) => ({
      month: m.month,
      count: m.entries.length,
      entries: m.entries,
      avg: m.ratingCount > 0 ? m.ratingSum / m.ratingCount : null,
      topGenres: [...m.genres.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([genre, count]) => ({ genre, count })),
    }));
  }, [datedEntries, selectedYear]);

  // Mes activo por defecto: el último mes con escuchas del año seleccionado
  const effectiveMonthIdx = useMemo(() => {
    if (selectedMonth !== null) return selectedMonth;
    for (let i = 11; i >= 0; i--) {
      if (monthlyData[i].count > 0) return i;
    }
    return new Date().getMonth();
  }, [selectedMonth, monthlyData]);

  const activeMonth = monthlyData[effectiveMonthIdx];
  const maxMonthCount = Math.max(1, ...monthlyData.map((m) => m.count));

  // Por década de lanzamiento del álbum
  const byDecade = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of uniqueAlbums) {
      const y = releaseYearOf(e.album?.releaseDate);
      if (!y) continue;
      const label = y < 1970 ? '≤60s' : `${Math.floor(y / 10) * 10}s`;
      map[label] = (map[label] || 0) + 1;
    }
    return map;
  }, [uniqueAlbums]);

  // Porcentaje de discos con nota >= 4★ y % de reescuchas
  const ratedEntries = entries.filter((e) => e.rating != null);
  const highRatedPct = ratedEntries.length
    ? Math.round((ratedEntries.filter((e) => (e.rating ?? 0) >= 4).length / ratedEntries.length) * 100)
    : 0;
  const relistenCount = entries.filter((e) => e.relisten).length;
  const topGenreName = genreStats.length
    ? [...genreStats].sort((a, b) => b.count - a.count)[0].genre
    : '–';
  const topArtistName = artistStats.length
    ? [...artistStats].sort((a, b) => b.count - a.count)[0].artist
    : '–';

  if (entries.length === 0) {
    return (
      <EmptyState>
        Registra algunos álbumes en tu diario para desbloquear tus estadísticas detalladas por género, mes, año y artista.
      </EmptyState>
    );
  }

  const maxGenreBar =
    genreSort === 'rating'
      ? 5
      : Math.max(1, ...sortedGenres.map((g) => g.count));

  const maxArtistBar =
    artistSort === 'rating'
      ? 5
      : Math.max(1, ...sortedArtists.map((a) => a.count));

  return (
    <div className="stats-dashboard">
      {/* 1. TARJETAS RESUMEN KPI */}
      <div className="stats-kpis">
        <div className="card stat-kpi">
          <span className="eyebrow">Nota media</span>
          <strong className="stat-kpi__num">{stats.avgRating != null ? stats.avgRating.toFixed(2) : '–'}</strong>
          <small className="muted">{highRatedPct}% con 4★ o más</small>
        </div>
        <div className="card stat-kpi">
          <span className="eyebrow">Álbumes únicos</span>
          <strong className="stat-kpi__num">{uniqueAlbums.length}</strong>
          <small className="muted">
            {stats.total} escuchas{relistenCount > 0 ? ` · ${relistenCount} reescuchas` : ''}
          </small>
        </div>
        <div className="card stat-kpi">
          <span className="eyebrow">Género principal</span>
          <strong className="stat-kpi__text" title={topGenreName}>{topGenreName}</strong>
          <small className="muted">{genreStats.length} géneros explorados</small>
        </div>
        <div className="card stat-kpi">
          <span className="eyebrow">Artista más escuchado</span>
          <strong className="stat-kpi__text" title={topArtistName}>{topArtistName}</strong>
          <small className="muted">{artistStats.length} artistas distintos</small>
        </div>
      </div>

      {/* 2. ACTIVIDAD MENSUAL + GÉNEROS POR MES */}
      <section className="card stats-card">
        <div className="section__head">
          <div>
            <span className="section__label">MES A MES</span>
            <h3>Escuchas y géneros por mes</h3>
          </div>
          <select
            aria-label="Seleccionar año"
            className="input stats-year-select"
            value={String(selectedYear)}
            onChange={(e) => {
              const v = e.target.value;
              setSelectedYear(v === 'all' ? 'all' : Number(v));
              setSelectedMonth(null);
            }}
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
            <option value="all">Todos los años</option>
          </select>
        </div>

        <div className="month-chart" role="tablist" aria-label="Meses del año">
          {monthlyData.map((m) => {
            const active = m.month === effectiveMonthIdx;
            const hPct = m.count > 0 ? Math.max(10, Math.round((m.count / maxMonthCount) * 100)) : 4;
            return (
              <button
                key={m.month}
                type="button"
                role="tab"
                aria-selected={active}
                className={`month-chart__col ${active ? 'month-chart__col--active' : ''} ${m.count === 0 ? 'month-chart__col--empty' : ''}`}
                onClick={() => setSelectedMonth(m.month)}
                title={`${MONTHS_FULL[m.month]}: ${m.count} escuchas`}
              >
                <span className="month-chart__count">{m.count > 0 ? m.count : ''}</span>
                <span className="month-chart__bar-wrap">
                  <span className="month-chart__bar" style={{ height: `${hPct}%` }} />
                </span>
                <span className="month-chart__label">{MONTHS_SHORT[m.month]}</span>
              </button>
            );
          })}
        </div>

        {/* Desglose interactivo del mes seleccionado */}
        <div className="month-detail">
          <div className="month-detail__head">
            <div>
              <strong>
                {MONTHS_FULL[activeMonth.month]}
                {selectedYear !== 'all' ? ` ${selectedYear}` : ' (histórico)'}
              </strong>
              <span className="muted small">
                {' '}
                · {activeMonth.count} {activeMonth.count === 1 ? 'escucha' : 'escuchas'}
                {activeMonth.avg != null ? ` · Media ★ ${activeMonth.avg.toFixed(2)}` : ''}
              </span>
            </div>
          </div>

          {activeMonth.count === 0 ? (
            <p className="muted small">Sin escuchas registradas en {MONTHS_FULL[activeMonth.month]}.</p>
          ) : (
            <div className="month-detail__grid">
              <div>
                <p className="field__label mb-xs">Géneros en {MONTHS_FULL[activeMonth.month]}</p>
                {activeMonth.topGenres.length === 0 ? (
                  <p className="muted small">Sin etiquetas de género en los discos de este mes.</p>
                ) : (
                  <div className="stat-bars">
                    {activeMonth.topGenres.slice(0, 6).map(({ genre, count }) => {
                      const pct = Math.round((count / activeMonth.count) * 100);
                      return (
                        <div key={genre} className="stat-bar-row">
                          <div className="stat-bar-row__meta">
                            <span>{genre}</span>
                            <span className="muted small">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="stat-bar-row__track">
                            <div
                              className="stat-bar-row__fill"
                              style={{ width: `${Math.max(8, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <p className="field__label mb-xs">Discos escuchados ese mes</p>
                <div className="month-covers">
                  {activeMonth.entries.slice(0, 8).map((e) => (
                    <Link
                      key={e._id}
                      to={`/album/${e.album.mbid}`}
                      className="month-cover"
                      title={`${e.album.title} · ${e.album.artist}${e.rating != null ? ` (★ ${e.rating})` : ''}`}
                      onClick={(ev) =>
                        openAlbum(
                          {
                            mbid: e.album.mbid,
                            title: e.album.title,
                            artist: e.album.artist,
                            coverImage: e.album.coverImage,
                            releaseDate: e.album.releaseDate,
                          },
                          ev.currentTarget,
                          ev
                        )
                      }
                    >
                      <img
                        src={e.album.coverImage || FALLBACK_COVER}
                        alt={e.album.title}
                        onError={(ev) => {
                          ev.currentTarget.src = FALLBACK_COVER;
                        }}
                      />
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. DOS COLUMNAS: LO MÁS ESCUCHADO POR GÉNERO + TOP ARTISTAS */}
      <div className="stats-two-col">
        <section className="card stats-card">
          <div className="section__head">
            <div>
              <span className="section__label">GÉNEROS</span>
              <h3>Top géneros</h3>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={genreSort === 'count' ? 'is-active' : ''}
                onClick={() => setGenreSort('count')}
              >
                Más oídos
              </button>
              <button
                type="button"
                className={genreSort === 'rating' ? 'is-active' : ''}
                onClick={() => setGenreSort('rating')}
              >
                Mejor nota
              </button>
            </div>
          </div>

          {sortedGenres.length === 0 ? (
            <p className="muted small">Aún no hay géneros registrados en tus discos.</p>
          ) : (
            <div className="stat-bars">
              {sortedGenres.map((g, idx) => {
                const val = genreSort === 'rating' ? (g.avg ?? 0) : g.count;
                const pct = Math.max(8, Math.round((val / maxGenreBar) * 100));
                return (
                  <div key={g.genre} className="stat-bar-row">
                    <div className="stat-bar-row__meta">
                      <span>
                        <strong className="stat-rank">#{idx + 1}</strong> {g.genre}
                      </span>
                      <span className="muted small">
                        {g.count} {g.count === 1 ? 'disco' : 'discos'}
                        {g.avg != null ? ` · ★ ${g.avg.toFixed(2)}` : ''}
                      </span>
                    </div>
                    <div className="stat-bar-row__track">
                      <div className="stat-bar-row__fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card stats-card">
          <div className="section__head">
            <div>
              <span className="section__label">ARTISTAS</span>
              <h3>Artistas más escuchados</h3>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={artistSort === 'count' ? 'is-active' : ''}
                onClick={() => setArtistSort('count')}
              >
                Más oídos
              </button>
              <button
                type="button"
                className={artistSort === 'rating' ? 'is-active' : ''}
                onClick={() => setArtistSort('rating')}
              >
                Mejor nota
              </button>
            </div>
          </div>

          {sortedArtists.length === 0 ? (
            <p className="muted small">Sin artistas suficientes todavía.</p>
          ) : (
            <div className="stat-bars">
              {sortedArtists.map((a, idx) => {
                const val = artistSort === 'rating' ? (a.avg ?? 0) : a.count;
                const pct = Math.max(8, Math.round((val / maxArtistBar) * 100));
                return (
                  <div key={a.artist} className="stat-bar-row">
                    <div className="stat-bar-row__meta">
                      <span>
                        <strong className="stat-rank">#{idx + 1}</strong> {a.artist}
                      </span>
                      <span className="muted small">
                        {a.albumsCount} {a.albumsCount === 1 ? 'álbum' : 'álbumes'}
                        {a.avg != null ? ` · ★ ${a.avg.toFixed(2)}` : ''}
                      </span>
                    </div>
                    <div className="stat-bar-row__track">
                      <div className="stat-bar-row__fill stat-bar-row__fill--indigo" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 4. DISTRIBUCIÓN DE NOTAS + HISTÓRICO POR AÑO / DÉCADA */}
      <div className="stats-two-col">
        <section className="card stats-card">
          <div className="section__head">
            <div>
              <span className="section__label">VALORACIONES</span>
              <h3>Distribución de notas</h3>
            </div>
          </div>
          <RatingDistribution distribution={stats.distribution || {}} height={140} />
        </section>

        <section className="card stats-card">
          <div className="section__head">
            <div>
              <span className="section__label">LÍNEA TEMPORAL</span>
              <h3>{timelineMode === 'listened' ? 'Escuchas por año' : 'Álbumes por década'}</h3>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={timelineMode === 'listened' ? 'is-active' : ''}
                onClick={() => setTimelineMode('listened')}
              >
                Por año
              </button>
              <button
                type="button"
                className={timelineMode === 'decade' ? 'is-active' : ''}
                onClick={() => setTimelineMode('decade')}
              >
                Por década
              </button>
            </div>
          </div>
          <BarChart data={timelineMode === 'listened' ? (stats.byYear || {}) : byDecade} />
        </section>
      </div>
    </div>
  );
}
