import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../services/api';
import { getCached } from '../utils/cache';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import { useAlbumTransition } from '../context/AlbumTransitionContext';
import EntryRow from '../components/music/EntryRow';
import AlbumCard from '../components/music/AlbumCard';
import { EmptyState, SkeletonGrid, SkeletonRows } from '../components/common/Skeleton';
import { entryUsername, FALLBACK_COVER, formatDate } from '../utils/helpers';
import type {
  ArtistReleaseItem,
  FollowedArtist,
  FollowingLiveItem,
  LogEntry,
  SearchResult,
  SpotifyAlbum,
} from '../types';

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

type FeedMode = 'following' | 'community';

export default function Home() {
  const { user } = useAuth();
  const { openLog, version } = useLogModal();
  const { openAlbum } = useAlbumTransition();
  const spotlightPosterRef = useRef<HTMLAnchorElement>(null);

  const [featured, setFeatured] = useState<{ trending: SearchResult[]; classics: SearchResult[] } | null>(() =>
    getCached<{ trending: SearchResult[]; classics: SearchResult[] }>('featured:albums')
  );
  const [recent, setRecent] = useState<LogEntry[] | null>(() => getCached<LogEntry[]>('recent:activity'));
  const [followingFeed, setFollowingFeed] = useState<LogEntry[] | null>(
    () => getCached<{ entries: LogEntry[]; followingCount: number }>('feed:following:60')?.entries ?? null
  );
  const [followingCount, setFollowingCount] = useState(
    () => getCached<{ entries: LogEntry[]; followingCount: number }>('feed:following:60')?.followingCount ?? 0
  );
  const [feedMode, setFeedMode] = useState<FeedMode>(() => (user ? 'following' : 'community'));
  const [expandedFriends, setExpandedFriends] = useState<Record<string, number>>({});
  const [visibleFriendsCount, setVisibleFriendsCount] = useState(6);
  const [communityVisible, setCommunityVisible] = useState(6);
  const [friendsListening, setFriendsListening] = useState<FollowingLiveItem[]>([]);
  const [followedArtists, setFollowedArtists] = useState<FollowedArtist[]>(
    () => getCached<{ artists: FollowedArtist[]; releases: ArtistReleaseItem[] }>('radar:releases')?.artists ?? []
  );
  const [artistReleases, setArtistReleases] = useState<ArtistReleaseItem[] | null>(
    () => getCached<{ artists: FollowedArtist[]; releases: ArtistReleaseItem[] }>('radar:releases')?.releases ?? null
  );
  const [artistsModalOpen, setArtistsModalOpen] = useState(false);

  const [mine, setMine] = useState<LogEntry[] | null>(null);
  const [spotify, setSpotify] = useState<SpotifyAlbum[] | null>(null);

  useEffect(() => {
    document.title = 'Wavelength · Tu diario musical';
    api.getFeaturedAlbums().then(setFeatured).catch(() => setFeatured(null));
    api.getRecentActivity().then(setRecent).catch(() => setRecent([]));
  }, [version]);

  useEffect(() => {
    if (!user) {
      setMine(null);
      setFollowingFeed(null);
      setFollowingCount(0);
      setFriendsListening([]);
      setFollowedArtists([]);
      setArtistReleases(null);
      setFeedMode('community');
      return;
    }

    setFeedMode('following');
    api.getUserDiary(user.username, 1, 8).then((r) => setMine(r.entries)).catch(() => setMine([]));
    api
      .getFollowedArtistsReleases()
      .then((res) => {
        setFollowedArtists(res.artists);
        setArtistReleases(res.releases);
      })
      .catch(() => {
        setFollowedArtists([]);
        setArtistReleases([]);
      });
    api
      .getFollowingFeed(60)
      .then((res) => {
        setFollowingFeed(res.entries);
        setFollowingCount(res.followingCount);
      })
      .catch(() => {
        setFollowingFeed([]);
        setFollowingCount(0);
      });

    let alive = true;
    const loadLive = () =>
      api
        .getFollowingListening()
        .then((items) => alive && setFriendsListening(items))
        .catch(() => alive && setFriendsListening([]));
    loadLive();
    const timer = window.setInterval(loadLive, 45_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [user, version]);

  useEffect(() => {
    if (!user?.spotify?.connected) { setSpotify(null); return; }
    api.getSpotifyRecent().then(setSpotify).catch(() => setSpotify(null));
  }, [user]);

  const handleUnfollowArtistFromRadar = async (art: FollowedArtist) => {
    setFollowedArtists((prev) => prev.filter((x) => x.artistId !== art.artistId));
    setArtistReleases((prev) =>
      prev ? prev.filter((r) => r.artistId !== art.artistId && r.artist.toLowerCase() !== art.artistName.toLowerCase()) : prev
    );
    try {
      await api.unfollowArtist(art.artistId, art.artistName);
    } catch {
      api
        .getFollowedArtistsReleases()
        .then((res) => {
          setFollowedArtists(res.artists);
          setArtistReleases(res.releases);
        })
        .catch(() => undefined);
    }
  };

  const spotlight = featured?.trending?.[0] || featured?.classics?.[0];
  const activeFeed = user && feedMode === 'following' ? followingFeed : recent;
  const freshReleasesCount = (artistReleases || []).filter((r) => r.isNew || r.isUpcoming).length;

  // Agrupar escuchas de amigos por usuario manteniendo el orden cronológico de su último álbum
  const friendGroups = useMemo(() => {
    if (!followingFeed?.length) return [];
    const map = new Map<
      string,
      { userId: string; username: string; entries: LogEntry[]; seenAlbums: Set<string> }
    >();

    for (const entry of followingFeed) {
      const uid = typeof entry.user === 'string' ? entry.user : entry.user?._id;
      if (!uid) continue;
      const uname = entryUsername(entry) || 'usuario';
      const albumKey = entry.album?.mbid || entry.album?._id || entry._id;

      let group = map.get(uid);
      if (!group) {
        group = { userId: uid, username: uname, entries: [], seenAlbums: new Set() };
        map.set(uid, group);
      }
      if (group.seenAlbums.has(albumKey)) continue;
      group.seenAlbums.add(albumKey);
      group.entries.push(entry);
    }

    return Array.from(map.values()).map(({ userId, username, entries }) => ({
      userId,
      username,
      entries,
    }));
  }, [followingFeed]);

  const handleExpandFriend = (userId: string) => {
    setExpandedFriends((prev) => ({
      ...prev,
      [userId]: (prev[userId] || 0) + 4,
    }));
  };

  const handleCollapseFriend = (userId: string) => {
    setExpandedFriends((prev) => {
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  };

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

        {/* Accesos directos: Recomendaciones + Top Global */}
        <div className="home-hub-grid">
          {user && (
            <Link to="/recommendations" id="home-recommendations-cta" className="rec-home-cta card">
              <div className="rec-home-cta__body">
                <span className="section__label">MOTOR PERSONALIZADO</span>
                <strong>✨ Recomendaciones para ti</strong>
                <p className="muted small">
                  Álbumes y artistas afines basados en toda tu colección de álbumes escuchados y hábitos recientes.
                </p>
              </div>
              <span className="btn btn--primary btn--sm">Descubrir →</span>
            </Link>
          )}
          <Link to="/leaderboard" id="home-leaderboard-cta" className="rec-home-cta card">
            <div className="rec-home-cta__body">
              <span className="section__label">COMUNIDAD WAVELENGTH</span>
              <strong>🏆 Top Global de la Comunidad</strong>
              <p className="muted small">
                Descubre quién ha escuchado más álbumes en total y quién lidera cada género musical.
              </p>
            </div>
            <span className="btn btn--subtle btn--sm">Ver ranking →</span>
          </Link>
        </div>

        {/* Feed de amigos / comunidad (primero en Inicio) + Tus últimas escuchas */}
        <div className="two-col">
          <section className="section" style={{ marginTop: 0 }}>
            <div className="section__head">
              <div>
                <span className="section__label">
                  {user && feedMode === 'following' ? 'AMIGOS · SIGUIENDO' : 'COMUNIDAD'}
                </span>
                <h2>
                  {user && feedMode === 'following'
                    ? 'Últimas escuchas de tus amigos'
                    : 'Reseñas y actividad reciente'}
                </h2>
              </div>
              {user && (
                <div className="segmented" role="tablist" aria-label="Tipo de feed">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feedMode === 'following'}
                    className={feedMode === 'following' ? 'is-active' : ''}
                    onClick={() => setFeedMode('following')}
                  >
                    Siguiendo
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feedMode === 'community'}
                    className={feedMode === 'community' ? 'is-active' : ''}
                    onClick={() => setFeedMode('community')}
                  >
                    Comunidad
                  </button>
                </div>
              )}
            </div>

            {activeFeed === null ? (
              <SkeletonRows count={4} />
            ) : activeFeed.length === 0 ? (
              user && feedMode === 'following' ? (
                <EmptyState>
                  <p>
                    {followingCount === 0
                      ? 'Todavía no sigues a nadie.'
                      : 'Las personas a las que sigues aún no han registrado escuchas.'}
                  </p>
                  <p className="small muted mt-xs">
                    Busca usuarios en Buscar para seguirlos y ver aquí sus valoraciones, reseñas y lo que escuchan ahora mismo.
                  </p>
                  <div className="home-empty-actions mt-sm">
                    <Link to="/search" className="btn btn--primary btn--sm">
                      Buscar usuarios →
                    </Link>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setFeedMode('community')}
                    >
                      Ver comunidad global
                    </button>
                  </div>
                </EmptyState>
              ) : (
                <EmptyState>
                  <p>Aún no hay reseñas en la comunidad.</p>
                  <p className="small muted">¡Busca cualquier álbum y sé el primero en calificarlo con tus estrellas!</p>
                </EmptyState>
              )
            ) : user && feedMode === 'following' ? (
              <div className="stack">
                {friendGroups.slice(0, visibleFriendsCount).map((group) => {
                  const latest = group.entries[0];
                  const extraEntries = group.entries.slice(1);
                  const shownExtra = expandedFriends[group.userId] || 0;
                  const visibleExtra = extraEntries.slice(0, shownExtra);
                  const remaining = Math.max(0, extraEntries.length - shownExtra);

                  return (
                    <div key={group.userId} className="friend-activity-group">
                      <EntryRow entry={latest} showUser showReviewActions />

                      {visibleExtra.length > 0 && (
                        <div className="friend-activity-group__extra">
                          {visibleExtra.map((entry) => (
                            <EntryRow key={entry._id} entry={entry} showUser showReviewActions />
                          ))}
                        </div>
                      )}

                      {extraEntries.length > 0 && (
                        <div className="friend-activity-group__actions">
                          {remaining > 0 && (
                            <button
                              type="button"
                              className="friend-activity-group__btn"
                              onClick={() => handleExpandFriend(group.userId)}
                            >
                              {shownExtra === 0
                                ? `Más actividad de @${group.username} (+${remaining})`
                                : `Ver más de @${group.username} (+${remaining})`}
                            </button>
                          )}
                          {shownExtra > 0 && (
                            <button
                              type="button"
                              className="friend-activity-group__btn friend-activity-group__btn--muted"
                              onClick={() => handleCollapseFriend(group.userId)}
                            >
                              Ocultar ▴
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {friendGroups.length > visibleFriendsCount && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setVisibleFriendsCount((n) => n + 6)}
                  >
                    Ver más amigos ({friendGroups.length - visibleFriendsCount} más)
                  </button>
                )}
              </div>
            ) : (
              <div className="stack">
                {activeFeed.slice(0, communityVisible).map((e) => (
                  <EntryRow key={e._id} entry={e} showUser showReviewActions />
                ))}
                {activeFeed.length > communityVisible && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setCommunityVisible((n) => n + 8)}
                  >
                    Más actividad ({activeFeed.length - communityVisible} más)
                  </button>
                )}
              </div>
            )}
          </section>

          {user && (
            <aside className="section" style={{ marginTop: 0 }}>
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

        {/* Qué están escuchando ahora tus seguidos (Spotify público en directo o álbum fijado) */}
        {user && friendsListening.length > 0 && (
          <section className="section">
            <div className="section__head">
              <div>
                <span className="section__label">SIGUIENDO · EN DIRECTO</span>
                <h2>Escuchando ahora</h2>
              </div>
            </div>
            <div className="friends-live-grid">
              {friendsListening.map((item) => {
                const live = item.liveSpotify;
                const pinned = item.pinnedAlbum;
                const cover = live?.album.coverImage || pinned?.coverImage || FALLBACK_COVER;
                const title = live ? live.track : pinned?.title || '';
                const subtitle = live
                  ? `${live.artist} · ${live.album.title}`
                  : pinned?.artist || '';
                const albumMbid = live?.album.mbid || pinned?.mbid || null;

                return (
                  <article key={item.user._id} className="friend-live-card">
                    <Link to={`/u/${item.user.username}`} className="friend-live-card__user">
                      {item.user.profilePicture ? (
                        <img src={item.user.profilePicture} alt="" className="avatar friend-live-card__avatar" />
                      ) : (
                        <span className="avatar avatar--letter friend-live-card__avatar">
                          {item.user.username[0]?.toUpperCase()}
                        </span>
                      )}
                      <span className="friend-live-card__handle">@{item.user.username}</span>
                      <span className={`friend-live-card__status ${live ? 'is-spotify' : ''}`}>
                        {live
                          ? live.isPaused
                            ? 'En pausa'
                            : '● Spotify'
                          : '🎧 Escuchando'}
                      </span>
                    </Link>

                    {albumMbid ? (
                      <Link
                        to={`/album/${albumMbid}`}
                        className="friend-live-card__body"
                        onClick={(e) =>
                          openAlbum(
                            {
                              mbid: albumMbid,
                              title: live?.album.title || pinned?.title || title,
                              artist: live?.album.artist || pinned?.artist || '',
                              coverImage: cover,
                              releaseDate: pinned?.releaseDate,
                            },
                            e.currentTarget,
                            e
                          )
                        }
                      >
                        <img
                          src={cover}
                          alt={title}
                          className="friend-live-card__cover"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_COVER;
                          }}
                        />
                        <div className="friend-live-card__meta">
                          <strong>{title}</strong>
                          <span>{subtitle}</span>
                        </div>
                      </Link>
                    ) : (
                      <Link to={`/u/${item.user.username}`} className="friend-live-card__body">
                        <img
                          src={cover}
                          alt={title}
                          className="friend-live-card__cover"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_COVER;
                          }}
                        />
                        <div className="friend-live-card__meta">
                          <strong>{title}</strong>
                          <span>{subtitle}</span>
                        </div>
                      </Link>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Radar de nuevos lanzamientos de tus artistas seguidos */}
        {user && followedArtists.length > 0 && (
          <section className="section">
            <div className="section__head">
              <div>
                <span className="section__label">
                  ARTISTAS SEGUIDOS · RADAR DE LANZAMIENTOS
                  {freshReleasesCount > 0 ? ` · ${freshReleasesCount} ${freshReleasesCount === 1 ? 'NOVEDAD' : 'NOVEDADES'}` : ''}
                </span>
                <h2>Últimos lanzamientos de tus artistas</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setArtistsModalOpen(true)}
              >
                Artistas seguidos ({followedArtists.length})
              </button>
            </div>

            {artistReleases === null ? (
              <SkeletonGrid count={6} />
            ) : artistReleases.length === 0 ? (
              <EmptyState>
                No hay lanzamientos recientes disponibles de los artistas que sigues todavía.
              </EmptyState>
            ) : (
              <div className="poster-row">
                {artistReleases.slice(0, 12).map((r) => {
                  const badgeText = r.isUpcoming
                    ? 'PRÓXIMO'
                    : r.isNew
                      ? 'NUEVO'
                      : r.primaryType && r.primaryType !== 'Album'
                        ? r.primaryType
                        : undefined;
                  return (
                    <div key={`${r.artistId}-${r.mbid}`} className="radar-item">
                      <AlbumCard
                        mbid={r.mbid}
                        title={r.title}
                        artist={r.artist}
                        coverImage={r.coverImage}
                        releaseDate={r.releaseDate}
                        badge={badgeText}
                      />
                      {r.releaseDate && (
                        <span className="radar-item__date muted">
                          {formatDate(r.releaseDate)}
                          {r.primaryType ? ` · ${r.primaryType}` : ''}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Popular This Week */}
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

        {/* All-Time Classics */}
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
      </div>
      {/* Modal de gestión de artistas seguidos (lanzamientos) */}
      {artistsModalOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setArtistsModalOpen(false)}>
          <div className="modal stack" role="dialog" aria-modal="true" aria-label="Artistas seguidos">
            <button
              type="button"
              className="modal__close"
              onClick={() => setArtistsModalOpen(false)}
              aria-label="Cerrar"
            >
              ×
            </button>
            <div>
              <span className="eyebrow">RADAR DE LANZAMIENTOS</span>
              <h2>Artistas que sigues ({followedArtists.length})</h2>
              <p className="muted small">
                Recibirás sus nuevos álbumes, EPs y singles directamente en tu Inicio.
              </p>
            </div>
            {followedArtists.length === 0 ? (
              <p className="muted small">Aún no sigues a ningún artista.</p>
            ) : (
              <div className="users-list">
                {followedArtists.map((art) => (
                  <div key={art.artistId} className="user-row">
                    <Link
                      to={
                        art.artistId.startsWith('deezer-artist-')
                          ? `/artist/${encodeURIComponent(art.artistId)}`
                          : `/artist/name/${encodeURIComponent(art.artistName)}`
                      }
                      className="user-row__link"
                      onClick={() => setArtistsModalOpen(false)}
                    >
                      <img
                        src={art.artistImage || FALLBACK_COVER}
                        alt={art.artistName}
                        className="avatar user-row__avatar"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_COVER;
                        }}
                      />
                      <div className="user-row__info">
                        <strong className="user-row__name">{art.artistName}</strong>
                        <span className="user-row__bio">🔔 Avisos de lanzamientos activos</span>
                      </div>
                    </Link>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => handleUnfollowArtistFromRadar(art)}
                    >
                      Dejar de seguir
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
