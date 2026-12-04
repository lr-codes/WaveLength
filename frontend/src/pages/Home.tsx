import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import { useAlbumTransition } from '../context/AlbumTransitionContext';
import EntryRow from '../components/music/EntryRow';
import AlbumCard from '../components/music/AlbumCard';
import { EmptyState, SkeletonGrid, SkeletonRows } from '../components/common/Skeleton';
import type { LogEntry, SearchResult, SpotifyAlbum } from '../types';

const GENRES = [
  'Rock',
  'Hip Hop',
  'Electronic',
  'Pop',
  'Indie',
  'Post-Punk',
  'Shoegaze',
  'Jazz',
  'Metal',
  'Soul',
];

export default function Home() {
  const { user } = useAuth();
  const { openLog, version } = useLogModal();
  const { openAlbum } = useAlbumTransition();
  const spotlightPosterRef = useRef<HTMLAnchorElement>(null);
  const [featured, setFeatured] = useState<{ trending: SearchResult[]; classics: SearchResult[] } | null>(null);
  const [recent, setRecent] = useState<LogEntry[] | null>(null);
  const [mine, setMine] = useState<LogEntry[] | null>(null);
  const [spotify, setSpotify] = useState<SpotifyAlbum[] | null>(null);

  useEffect(() => {
    document.title = 'Wavelength · Tu diario musical';
    api.getFeaturedAlbums().then(setFeatured).catch(() => setFeatured(null));
    api.getRecentActivity().then(setRecent).catch(() => setRecent([]));
  }, [version]);

  useEffect(() => {
    if (!user) { setMine(null); return; }
    api.getUserDiary(user.username, 1, 8).then((r) => setMine(r.entries)).catch(() => setMine([]));
  }, [user, version]);

  useEffect(() => {
    if (!user?.spotify?.connected) { setSpotify(null); return; }
    api.getSpotifyRecent().then(setSpotify).catch(() => setSpotify(null));
  }, [user]);

  const spotlight = featured?.trending?.[0] || featured?.classics?.[0];

  return (
    <div className="home-container">
      {/* Letterboxd Cinematic Hero Banner */}
      {spotlight && (
        <section className="spotlight-banner">
          <div className="spotlight-banner__backdrop" style={{ backgroundImage: `url(${spotlight.coverImage})` }} aria-hidden />
          <div className="container spotlight-banner__inner">
            <div className="spotlight-banner__content">
              <span className="eyebrow eyebrow--green">DESTACADO ESTA SEMANA</span>
              <h1 className="spotlight-banner__title">{spotlight.title}</h1>
              <p className="spotlight-banner__artist">{spotlight.artist} {spotlight.releaseDate && <span className="muted">· {spotlight.releaseDate.slice(0, 4)}</span>}</p>
              <div className="spotlight-banner__actions">
                <Link
                  to={`/album/${spotlight.mbid}`}
                  className="btn btn--primary"
                  onClick={(e) =>
                    openAlbum(
                      {
                        mbid: spotlight.mbid,
                        title: spotlight.title,
                        artist: spotlight.artist,
                        coverImage: spotlight.coverImage,
                        releaseDate: spotlight.releaseDate,
                      },
                      spotlightPosterRef.current,
                      e
                    )
                  }
                >
                  Ver álbum y lista de canciones
                </Link>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => openLog({ mbid: spotlight.mbid, title: spotlight.title, artist: spotlight.artist, coverImage: spotlight.coverImage })}
                >
                  ＋ Registrar escucha
                </button>
              </div>
            </div>
            <Link
              ref={spotlightPosterRef}
              to={`/album/${spotlight.mbid}`}
              className="spotlight-banner__poster"
              onClick={(e) =>
                openAlbum(
                  {
                    mbid: spotlight.mbid,
                    title: spotlight.title,
                    artist: spotlight.artist,
                    coverImage: spotlight.coverImage,
                    releaseDate: spotlight.releaseDate,
                  },
                  spotlightPosterRef.current,
                  e
                )
              }
            >
              <img src={spotlight.coverImage} alt={spotlight.title} />
            </Link>
          </div>
        </section>
      )}

      <div className="container page">
        {/* Genre quick-tags row */}
        <section className="genre-nav">
          <span className="genre-nav__title">EXPLORAR GÉNEROS:</span>
          <div className="genre-nav__list">
            {GENRES.map((g) => (
              <Link key={g} to={`/search?genre=${encodeURIComponent(g)}`} className="genre-pill">
                {g}
              </Link>
            ))}
          </div>
        </section>

        {/* Popular This Week (Letterboxd Style) */}
        <section className="section">
          <div className="section__head">
            <div>
              <span className="section__label">TENDENCIAS EN VIVO</span>
              <h2>Populares esta semana</h2>
            </div>
            <Link to="/search" className="link-more">Buscar en el catálogo →</Link>
          </div>
          {featured?.trending ? (
            <div className="poster-row">
              {featured.trending.map((a) => (
                <AlbumCard
                  key={a.mbid}
                  id={`trending-${a.mbid}`}
                  mbid={a.mbid}
                  title={a.title}
                  artist={a.artist}
                  coverImage={a.coverImage}
                  releaseDate={a.releaseDate}
                />
              ))}
            </div>
          ) : (
            <SkeletonGrid count={6} />
          )}
        </section>

        {/* Spotify Recent row (if connected) */}
        {spotify && spotify.length > 0 && (
          <section className="section">
            <div className="section__head">
              <div>
                <span className="section__label section__label--spotify">SPOTIFY SYNC</span>
                <h2>Escuchado recientemente en Spotify</h2>
              </div>
            </div>
            <div className="poster-row">
              {spotify.map((a) => (
                <AlbumCard
                  key={a.spotifyId}
                  id={`spotify-recent-${a.spotifyId}`}
                  title={a.title}
                  artist={a.artist}
                  coverImage={a.coverImage}
                  mbid={a.mbid}
                  badge={a.tracksPlayed ? `${a.tracksPlayed} pistas` : undefined}
                  onClick={a.mbid ? undefined : () => openLog({ mbid: null, title: a.title, artist: a.artist, coverImage: a.coverImage })}
                />
              ))}
            </div>
          </section>
        )}

        {/* All-Time Classics (Letterboxd Style Top 250) */}
        <section className="section">
          <div className="section__head">
            <div>
              <span className="section__label">CHARTS GLOBALES</span>
              <h2>Lo más escuchado en el mundo</h2>
            </div>
            <Link to="/search" className="link-more">Explorar catálogo →</Link>
          </div>
          {featured?.classics ? (
            <div className="poster-row">
              {featured.classics.map((a) => (
                <AlbumCard
                  key={a.mbid}
                  id={`classic-${a.mbid}`}
                  mbid={a.mbid}
                  title={a.title}
                  artist={a.artist}
                  coverImage={a.coverImage}
                  releaseDate={a.releaseDate}
                />
              ))}
            </div>
          ) : (
            <SkeletonGrid count={6} />
          )}
        </section>

        {/* Community Activity & Reviews */}
        <div className="two-col mt-xl">
          <section className="section">
            <div className="section__head">
              <div>
                <span className="section__label">COMUNIDAD</span>
                <h2>Reseñas y actividad reciente</h2>
              </div>
            </div>
            {recent === null ? (
              <SkeletonRows count={4} />
            ) : recent.length === 0 ? (
              <EmptyState>
                <p>Aún no hay reseñas en la comunidad.</p>
                <p className="small muted">¡Busca cualquier álbum y sé el primero en calificarlo con tus estrellas!</p>
              </EmptyState>
            ) : (
              <div className="stack">
                {recent.map((e) => (
                  <EntryRow key={e._id} entry={e} showUser />
                ))}
              </div>
            )}
          </section>

          {user && (
            <aside className="section">
              <div className="section__head">
                <div>
                  <span className="section__label">TU DIARIO</span>
                  <h2>Tus últimas escuchas</h2>
                </div>
                <Link to={`/u/${user.username}`} id="home-see-diary" className="link-more">Ver todo →</Link>
              </div>
              {mine === null ? (
                <SkeletonGrid count={4} />
              ) : mine.length === 0 ? (
                <EmptyState>
                  <p>Tu diario está vacío.</p>
                  <p className="small muted">Pulsa «+ Registrar escucha» en cualquier portada.</p>
                </EmptyState>
              ) : (
                <div className="album-grid album-grid--sm">
                  {mine.map((e) => (
                    <AlbumCard
                      key={e._id}
                      mbid={e.album.mbid}
                      title={e.album.title}
                      artist={e.album.artist}
                      coverImage={e.album.coverImage}
                      rating={e.rating}
                    />
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
