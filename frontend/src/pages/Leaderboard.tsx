import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { isCreatorAccount } from '../utils/helpers';
import { EmptyState, SkeletonRows } from '../components/common/Skeleton';
import type {
  ArtistLeaderboardUserRow,
  CommunityArtistLeaderboard,
  CommunityLeaderboard,
  LeaderboardPeriod,
  LeaderboardUserRow,
} from '../types';

type Mode = 'overall' | 'genre' | 'artist';

const PERIODS: { key: LeaderboardPeriod; label: string; desc: string }[] = [
  { key: 'all', label: 'Histórico', desc: 'Colección completa' },
  { key: '1m', label: 'Último mes', desc: 'Últimos 30 días' },
  { key: '3m', label: '3 meses', desc: 'Últimos 90 días' },
  { key: '6m', label: '6 meses', desc: 'Últimos 180 días' },
  { key: '1y', label: 'Último año', desc: 'Últimos 365 días' },
];

function formatListeningDuration(minutes: number): string {
  if (!minutes || minutes < 1) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export default function Leaderboard() {
  const { user: me } = useAuth();
  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [data, setData] = useState<CommunityLeaderboard | null>(() => api.getCachedLeaderboard('all'));
  const [loading, setLoading] = useState(() => !api.getCachedLeaderboard('all'));
  const [error, setError] = useState('');
  const [artistData, setArtistData] = useState<CommunityArtistLeaderboard | null>(() =>
    api.getCachedArtistLeaderboard('all')
  );
  const [artistLoading, setArtistLoading] = useState(false);
  const [artistError, setArtistError] = useState('');
  const [mode, setMode] = useState<Mode>('overall');
  const [selectedGenre, setSelectedGenre] = useState(() => api.getCachedLeaderboard('all')?.genres[0]?.genre || '');
  const [genreQuery, setGenreQuery] = useState('');
  const [selectedArtistKey, setSelectedArtistKey] = useState(
    () => api.getCachedArtistLeaderboard('all')?.artists[0]?.artistKey || ''
  );
  const [artistQuery, setArtistQuery] = useState('');

  useEffect(() => {
    document.title = 'Top 10 Global · Wavelength';
    let alive = true;
    const cached = api.getCachedLeaderboard(period);
    if (cached) {
      setData(cached);
      setLoading(false);
      setSelectedGenre((prev) => (prev && cached.byGenre[prev]?.length ? prev : cached.genres[0]?.genre || ''));
    } else {
      setLoading(true);
    }
    setError('');
    api
      .getCommunityLeaderboard(period)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setSelectedGenre((prev) => {
          if (prev && res.byGenre[prev]?.length) return prev;
          return res.genres[0]?.genre || '';
        });
      })
      .catch((err) => alive && !cached && setError(api.errorMessage(err, 'No se pudo cargar el ranking global')))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [period]);

  useEffect(() => {
    if (mode !== 'artist') return;
    let alive = true;
    const cached = api.getCachedArtistLeaderboard(period);
    if (cached) {
      setArtistData(cached);
      setArtistLoading(false);
      setSelectedArtistKey((prev) =>
        prev && cached.byArtist[prev]?.length ? prev : cached.artists[0]?.artistKey || ''
      );
    } else {
      setArtistLoading(true);
    }
    setArtistError('');
    api
      .getCommunityArtistLeaderboard(period)
      .then((res) => {
        if (!alive) return;
        setArtistData(res);
        setSelectedArtistKey((prev) => {
          if (prev && res.byArtist[prev]?.length) return prev;
          return res.artists[0]?.artistKey || '';
        });
      })
      .catch((err) => {
        if (alive && !cached) {
          setArtistError(api.errorMessage(err, 'No se pudo cargar el ranking por artista'));
        }
      })
      .finally(() => alive && setArtistLoading(false));
    return () => {
      alive = false;
    };
  }, [mode, period]);

  const filteredGenres = useMemo(() => {
    const list = data?.genres || [];
    const q = genreQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((g) => g.genre.toLowerCase().includes(q));
  }, [data?.genres, genreQuery]);

  const filteredArtists = useMemo(() => {
    const list = artistData?.artists || [];
    const q = artistQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((a) => a.artistName.toLowerCase().includes(q));
  }, [artistData?.artists, artistQuery]);

  const selectedArtistInfo = useMemo(() => {
    const list = artistData?.artists || [];
    if (!list.length) return null;
    return list.find((a) => a.artistKey === selectedArtistKey) || list[0];
  }, [artistData?.artists, selectedArtistKey]);

  const activeRows: LeaderboardUserRow[] = useMemo(() => {
    if (!data || mode === 'artist') return [];
    if (mode === 'overall') return data.overall;
    const genreKey = selectedGenre || data.genres[0]?.genre || '';
    return (genreKey && data.byGenre[genreKey]) || [];
  }, [data, mode, selectedGenre]);

  const activeArtistRows: ArtistLeaderboardUserRow[] = useMemo(() => {
    if (!artistData || mode !== 'artist' || !selectedArtistInfo) return [];
    return artistData.byArtist[selectedArtistInfo.artistKey] || [];
  }, [artistData, mode, selectedArtistInfo]);

  const myRank = useMemo(() => {
    if (!me) return null;
    if (mode === 'artist') {
      const idx = activeArtistRows.findIndex((r) => r.user._id === me._id);
      if (idx === -1) return null;
      return { rank: idx + 1 };
    }
    const idx = activeRows.findIndex((r) => r.user._id === me._id);
    if (idx === -1) return null;
    return { rank: idx + 1 };
  }, [me, mode, activeRows, activeArtistRows]);

  const top10 = activeRows.slice(0, 10);
  const maxCount = top10[0]?.albumsCount || 1;
  const podium = top10.slice(0, 3);
  const rest = top10.slice(3);

  const artistTop10 = activeArtistRows.slice(0, 10);
  const artistMaxPlays = artistTop10[0]?.playsCount || 1;
  const artistPodium = artistTop10.slice(0, 3);
  const artistRest = artistTop10.slice(3);

  const periodMeta = PERIODS.find((p) => p.key === period) || PERIODS[0];
  const isArtistMode = mode === 'artist';
  const activeLoading = isArtistMode ? artistLoading : loading;
  const activeError = isArtistMode ? artistError : error;

  return (
    <div className="container page">
      <section className="lb-hero card">
        <div className="lb-hero__head">
          <div>
            <span className="section__label">COMUNIDAD WAVELENGTH · PÚBLICO</span>
            <h1 className="page-title">🏆 Top 10 Global</h1>
            <p className="muted small">
              {isArtistMode
                ? 'Ranking público por artista basado en las canciones escuchadas con Spotify conectado (se acumulan automáticamente sin límite de 50 pistas).'
                : 'Ranking público de la comunidad. Los filtros de 1, 3, 6 meses y 1 año se calculan a partir de las escuchas fechadas en el Diario.'}
            </p>
          </div>
          {isArtistMode
            ? artistData && (
                <div className="lb-hero__stats">
                  <div>
                    <strong>{artistData.totals.usersCount}</strong>
                    <span>oyentes</span>
                  </div>
                  <div>
                    <strong>{artistData.totals.totalPlays.toLocaleString('es-ES')}</strong>
                    <span>reproducciones</span>
                  </div>
                  {myRank && (
                    <div className="lb-hero__myrank">
                      <strong>#{myRank.rank}</strong>
                      <span>tu puesto</span>
                    </div>
                  )}
                </div>
              )
            : data && (
                <div className="lb-hero__stats">
                  <div>
                    <strong>{data.totals.usersCount}</strong>
                    <span>oyentes</span>
                  </div>
                  <div>
                    <strong>{data.totals.totalAlbumLogs.toLocaleString('es-ES')}</strong>
                    <span>álbumes</span>
                  </div>
                  {myRank && (
                    <div className="lb-hero__myrank">
                      <strong>#{myRank.rank}</strong>
                      <span>tu puesto</span>
                    </div>
                  )}
                </div>
              )}
        </div>

        <div className="lb-periods" role="group" aria-label="Periodo del ranking">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`chip chip--toggle ${period === p.key ? 'chip--on' : ''}`}
              onClick={() => setPeriod(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </section>

      <nav className="tabs mb-md" role="tablist" aria-label="Tipo de ranking">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'overall'}
          className={`tab ${mode === 'overall' ? 'tab--active' : ''}`}
          onClick={() => setMode('overall')}
        >
          🏆 Top 10 álbumes escuchados
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'genre'}
          className={`tab ${mode === 'genre' ? 'tab--active' : ''}`}
          onClick={() => setMode('genre')}
        >
          🎵 Top 10 por género
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'artist'}
          className={`tab ${mode === 'artist' ? 'tab--active' : ''}`}
          onClick={() => setMode('artist')}
        >
          🎤 Top 10 por artista
        </button>
      </nav>

      {mode === 'genre' && data && data.genres.length > 0 && (
        <section className="lb-genre-picker card mb-md">
          <div className="lb-genre-picker__top">
            <span className="section__label">ELIGE UN GÉNERO</span>
            <input
              type="search"
              className="input input--compact lb-genre-picker__search"
              placeholder="Filtrar género (ej. Shoegaze, Jazz, Hip-Hop)…"
              value={genreQuery}
              onChange={(e) => setGenreQuery(e.target.value)}
            />
          </div>
          <div className="lb-genre-picker__pills">
            {filteredGenres.slice(0, 32).map((g) => (
              <button
                key={g.genre}
                type="button"
                className={`chip chip--xs chip--toggle ${selectedGenre === g.genre ? 'chip--on' : ''}`}
                onClick={() => setSelectedGenre(g.genre)}
              >
                {g.genre} <span className="muted">({g.totalAlbums})</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {mode === 'artist' && artistData && artistData.artists.length > 0 && (
        <section className="lb-genre-picker card mb-md">
          <div className="lb-genre-picker__top">
            <span className="section__label">ELIGE UN ARTISTA</span>
            <input
              type="search"
              className="input input--compact lb-genre-picker__search"
              placeholder="Filtrar artista (ej. Radiohead, Rosalía, Kendrick)…"
              value={artistQuery}
              onChange={(e) => setArtistQuery(e.target.value)}
            />
          </div>
          <div className="lb-genre-picker__pills">
            {filteredArtists.slice(0, 36).map((a) => (
              <button
                key={a.artistKey}
                type="button"
                className={`chip chip--xs chip--toggle ${selectedArtistInfo?.artistKey === a.artistKey ? 'chip--on' : ''}`}
                onClick={() => setSelectedArtistKey(a.artistKey)}
              >
                {a.artistName} <span className="muted">({a.totalPlays})</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {activeError && <p className="error mb-md">{activeError}</p>}

      {activeLoading ? (
        <SkeletonRows count={6} />
      ) : isArtistMode ? (
        artistData?.missingTable ? (
          <EmptyState>
            Ejecuta la migración <code>0012_spotify_track_plays.sql</code> en Supabase para activar el historial
            acumulado de pistas de Spotify y el Top Global por Artista.
          </EmptyState>
        ) : artistTop10.length === 0 ? (
          <EmptyState>
            {period === 'all'
              ? 'Todavía no hay escuchas de Spotify acumuladas para el ranking por artista. Se registran automáticamente en cuanto escuchas música con Spotify conectado.'
              : `No hay reproducciones de Spotify registradas en los últimos ${periodMeta.label.toLowerCase()} para esta vista.`}
          </EmptyState>
        ) : (
          <div key={`artist-${period}-${selectedArtistInfo?.artistKey || ''}`}>
            <div className="lb-section-head">
              <h2>
                Top 10 ·{' '}
                {selectedArtistInfo ? (
                  <Link
                    to={`/artist/name/${encodeURIComponent(selectedArtistInfo.artistName)}`}
                    className="link"
                  >
                    {selectedArtistInfo.artistName}
                  </Link>
                ) : (
                  'Artista'
                )}
              </h2>
              <span className="muted small">
                {periodMeta.label} · Spotify acumulado
              </span>
            </div>

            {/* Podio Top 3 por artista */}
            <section className="lb-podium" aria-label="Podio Top 3 por artista">
              {artistPodium.map((row, idx) => {
                const rank = idx + 1;
                const isMe = Boolean(me && me._id === row.user._id);
                const isCreator = isCreatorAccount(row.user.username);
                const dur = formatListeningDuration(row.totalMinutes);
                return (
                  <Link
                    key={`artist-${period}-${selectedArtistInfo?.artistKey}-${row.user._id}`}
                    to={`/u/${encodeURIComponent(row.user.username)}`}
                    className={`lb-podium__card card lb-podium__card--${rank} ${isMe ? 'is-me' : ''}`}
                  >
                    <span className={`lb-rank lb-rank--${rank}`}>#{rank}</span>
                    {row.user.profilePicture ? (
                      <img
                        src={row.user.profilePicture}
                        alt={`@${row.user.username}`}
                        className="avatar avatar--lg"
                      />
                    ) : (
                      <span className="avatar avatar--lg avatar--letter">
                        {row.user.username[0]?.toUpperCase()}
                      </span>
                    )}
                    <strong className="lb-podium__name">@{row.user.username}</strong>
                    {isCreator && (
                      <span className="creator-badge creator-badge--sm">Creador y Desarrollador</span>
                    )}
                    <div className="lb-podium__count">
                      <strong>{row.playsCount.toLocaleString('es-ES')}</strong>{' '}
                      <span>{row.playsCount === 1 ? 'reproducción' : 'reproducciones'}</span>
                    </div>
                    <div className="lb-podium__meta muted small">
                      <span>
                        {row.uniqueTracks} {row.uniqueTracks === 1 ? 'canción' : 'canciones'}
                      </span>
                      {dur && <span> · {dur}</span>}
                    </div>
                  </Link>
                );
              })}
            </section>

            {/* Puestos #4 al #10 por artista */}
            {artistRest.length > 0 && (
              <section className="lb-list card">
                {artistRest.map((row, i) => {
                  const rank = i + 4;
                  const isMe = Boolean(me && me._id === row.user._id);
                  const isCreator = isCreatorAccount(row.user.username);
                  const pct = Math.max(4, Math.round((row.playsCount / artistMaxPlays) * 100));
                  const dur = formatListeningDuration(row.totalMinutes);
                  return (
                    <Link
                      key={`artist-${period}-${selectedArtistInfo?.artistKey}-${row.user._id}`}
                      to={`/u/${encodeURIComponent(row.user.username)}`}
                      className={`lb-row ${isMe ? 'is-me' : ''}`}
                    >
                      <span className="lb-row__rank">#{rank}</span>
                      {row.user.profilePicture ? (
                        <img
                          src={row.user.profilePicture}
                          alt={`@${row.user.username}`}
                          className="avatar avatar--sm"
                        />
                      ) : (
                        <span className="avatar avatar--sm avatar--letter">
                          {row.user.username[0]?.toUpperCase()}
                        </span>
                      )}
                      <div className="lb-row__info">
                        <div className="lb-row__name-row">
                          <strong>@{row.user.username}</strong>
                          {isCreator && (
                            <span className="creator-badge creator-badge--sm">Creador y Desarrollador</span>
                          )}
                          {isMe && <span className="chip chip--xs">Tú</span>}
                        </div>
                        <div className="lb-row__bar-wrap">
                          <div className="lb-row__bar" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <div className="lb-row__metrics">
                        <strong>
                          {row.playsCount.toLocaleString('es-ES')}{' '}
                          {row.playsCount === 1 ? 'reproducción' : 'reproducciones'}
                        </strong>
                        <span className="muted small">
                          {row.uniqueTracks} {row.uniqueTracks === 1 ? 'canción' : 'canciones'}
                          {dur ? ` · ${dur}` : ''}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </section>
            )}
          </div>
        )
      ) : top10.length === 0 ? (
        <EmptyState>
          {period === 'all'
            ? 'Todavía no hay suficientes escuchas registradas para este ranking.'
            : `No hay entradas en el Diario en los últimos ${periodMeta.label.toLowerCase()} para esta vista.`}
        </EmptyState>
      ) : (
        <div key={`${mode}-${period}-${selectedGenre}`}>
          <div className="lb-section-head">
            <h2>
              {mode === 'overall' ? 'Top 10 Global' : `Top 10 · ${selectedGenre}`}
            </h2>
            <span className="muted small">{periodMeta.label} · {periodMeta.desc}</span>
          </div>

          {/* Podio Top 3 */}
          <section className="lb-podium" aria-label="Podio Top 3">
            {podium.map((row, idx) => {
              const rank = idx + 1;
              const isMe = Boolean(me && me._id === row.user._id);
              const isCreator = isCreatorAccount(row.user.username);
              return (
                <Link
                  key={`${mode}-${period}-${selectedGenre}-${row.user._id}`}
                  to={`/u/${encodeURIComponent(row.user.username)}`}
                  className={`lb-podium__card card lb-podium__card--${rank} ${isMe ? 'is-me' : ''}`}
                >
                  <span className={`lb-rank lb-rank--${rank}`}>#{rank}</span>
                  {row.user.profilePicture ? (
                    <img
                      src={row.user.profilePicture}
                      alt={`@${row.user.username}`}
                      className="avatar avatar--lg"
                    />
                  ) : (
                    <span className="avatar avatar--lg avatar--letter">
                      {row.user.username[0]?.toUpperCase()}
                    </span>
                  )}
                  <strong className="lb-podium__name">@{row.user.username}</strong>
                  {isCreator && (
                    <span className="creator-badge creator-badge--sm">Creador y Desarrollador</span>
                  )}
                  <div className="lb-podium__count">
                    <strong>{row.albumsCount}</strong>{' '}
                    <span>{row.albumsCount === 1 ? 'álbum' : 'álbumes'}</span>
                  </div>
                  <div className="lb-podium__meta muted small">
                    {row.avgRating != null && <span>★ {row.avgRating.toFixed(2)}</span>}
                    {mode === 'overall' && row.topGenre && <span> · {row.topGenre}</span>}
                  </div>
                </Link>
              );
            })}
          </section>

          {/* Puestos #4 al #10 */}
          {rest.length > 0 && (
            <section className="lb-list card">
              {rest.map((row, i) => {
                const rank = i + 4;
                const isMe = Boolean(me && me._id === row.user._id);
                const isCreator = isCreatorAccount(row.user.username);
                const pct = Math.max(4, Math.round((row.albumsCount / maxCount) * 100));
                return (
                  <Link
                    key={`${mode}-${period}-${selectedGenre}-${row.user._id}`}
                    to={`/u/${encodeURIComponent(row.user.username)}`}
                    className={`lb-row ${isMe ? 'is-me' : ''}`}
                  >
                    <span className="lb-row__rank">#{rank}</span>
                    {row.user.profilePicture ? (
                      <img
                        src={row.user.profilePicture}
                        alt={`@${row.user.username}`}
                        className="avatar avatar--sm"
                      />
                    ) : (
                      <span className="avatar avatar--sm avatar--letter">
                        {row.user.username[0]?.toUpperCase()}
                      </span>
                    )}
                    <div className="lb-row__info">
                      <div className="lb-row__name-row">
                        <strong>@{row.user.username}</strong>
                        {isCreator && (
                          <span className="creator-badge creator-badge--sm">Creador y Desarrollador</span>
                        )}
                        {isMe && <span className="chip chip--xs">Tú</span>}
                      </div>
                      <div className="lb-row__bar-wrap">
                        <div className="lb-row__bar" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="lb-row__metrics">
                      <strong>
                        {row.albumsCount} {row.albumsCount === 1 ? 'álbum' : 'álbumes'}
                      </strong>
                      <span className="muted small">
                        {row.avgRating != null ? `★ ${row.avgRating.toFixed(2)}` : 'Sin media'}
                        {mode === 'overall' && row.topGenre ? ` · ${row.topGenre}` : ''}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
