import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import { useAlbumTransition } from '../context/AlbumTransitionContext';
import Button from '../components/common/Button';
import { EmptyState, SkeletonGrid } from '../components/common/Skeleton';
import { FALLBACK_COVER, yearOf } from '../utils/helpers';
import type { FriendRecommendation, RecommendationsPayload, RecommendedAlbum, RecommendedArtist } from '../types';

type RecFilter = 'all' | 'friends' | 'habits' | 'favorites' | 'artists' | 'genres';

const DISMISS_STORAGE_PREFIX = 'wavelength_dismissed_recs_v1_';

function normAlbumKey(artist: string, title: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\(.*?\)|\[.*?\]/g, '')
      .replace(/[^a-z0-9]/g, '');
  return `${clean(artist)}|${clean(title)}`;
}

function loadDismissed(userId: string): { mbids: string[]; keys: string[] } {
  try {
    const raw = localStorage.getItem(`${DISMISS_STORAGE_PREFIX}${userId}`);
    if (!raw) return { mbids: [], keys: [] };
    const parsed = JSON.parse(raw);
    return {
      mbids: Array.isArray(parsed?.mbids) ? parsed.mbids : [],
      keys: Array.isArray(parsed?.keys) ? parsed.keys : [],
    };
  } catch {
    return { mbids: [], keys: [] };
  }
}

function saveDismissed(userId: string, data: { mbids: string[]; keys: string[] }) {
  try {
    localStorage.setItem(`${DISMISS_STORAGE_PREFIX}${userId}`, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function formatFans(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k fans`;
  return `${n} fans`;
}

export default function Recommendations() {
  const { user, refreshUser } = useAuth();
  const { openLog, notifyChange } = useLogModal();
  const { openAlbum } = useAlbumTransition();

  const [data, setData] = useState<RecommendationsPayload | null>(() =>
    user ? api.getCachedRecommendations(user.username, 0) : null
  );
  const [loading, setLoading] = useState(() => !(user && api.getCachedRecommendations(user.username, 0)));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<RecFilter>('all');
  const [seedOffset, setSeedOffset] = useState(0);
  const [busyMbid, setBusyMbid] = useState<string | null>(null);
  const [friendRecs, setFriendRecs] = useState<FriendRecommendation[]>([]);
  const [dismissed, setDismissed] = useState<{ mbids: string[]; keys: string[] }>({
    mbids: [],
    keys: [],
  });

  useEffect(() => {
    document.title = 'Recomendaciones · Wavelength';
    if (user?._id) {
      setDismissed(loadDismissed(user._id));
      api
        .getReceivedFriendRecommendations()
        .then(setFriendRecs)
        .catch(() => setFriendRecs([]));
    }
  }, [user?._id]);

  const fetchRecs = useCallback(
    async (offset: number, isRefresh = false) => {
      if (!user) return;
      const cached = !isRefresh ? api.getCachedRecommendations(user.username, offset) : null;
      if (cached) {
        setData(cached);
        setLoading(false);
      } else if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');

      const dis = loadDismissed(user._id);
      try {
        const res = await api.getPersonalizedRecommendations(user.username, {
          spotifyConnected: Boolean(user.spotify?.connected),
          dismissedMbids: dis.mbids,
          dismissedKeys: dis.keys,
          seedOffset: offset,
          watchlist: user.wantToListen,
          force: isRefresh,
        });
        setData(res);
      } catch (err) {
        if (!cached) {
          setError(api.errorMessage(err, 'No se pudieron generar recomendaciones ahora mismo'));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user]
  );

  useEffect(() => {
    fetchRecs(seedOffset, seedOffset > 0);
  }, [fetchRecs, seedOffset]);

  const removeAlbumFromView = (mbid: string, artist: string, title: string) => {
    const key = normAlbumKey(artist, title);
    setData((prev) => {
      if (!prev) return prev;
      const keep = (a: RecommendedAlbum) => a.mbid !== mbid && normAlbumKey(a.artist, a.title) !== key;
      return {
        ...prev,
        habits: prev.habits.filter(keep),
        favorites: prev.favorites.filter(keep),
        genres: prev.genres.filter(keep),
      };
    });
  };

  const handleWantToListen = async (album: RecommendedAlbum) => {
    if (busyMbid) return;
    setBusyMbid(album.mbid);
    try {
      await api.addToWatchlist(album.mbid, 2);
      await refreshUser().catch(() => undefined);
      removeAlbumFromView(album.mbid, album.artist, album.title);
      notifyChange(`«${album.title}» añadido a Por escuchar`);
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setBusyMbid(null);
    }
  };

  const handleMarkListened = async (album: RecommendedAlbum) => {
    if (busyMbid) return;
    setBusyMbid(album.mbid);
    try {
      await api.createEntry({
        mbid: album.mbid,
        rating: null,
        listenedAt: new Date().toISOString(),
      });
      removeAlbumFromView(album.mbid, album.artist, album.title);
      notifyChange(`«${album.title}» marcado como escuchado`);
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setBusyMbid(null);
    }
  };

  const handleRate = (album: RecommendedAlbum) => {
    openLog({
      mbid: album.mbid,
      title: album.title,
      artist: album.artist,
      coverImage: album.coverImage,
    });
  };

  const handleDismiss = (album: RecommendedAlbum) => {
    if (!user) return;
    const key = normAlbumKey(album.artist, album.title);
    const next = {
      mbids: Array.from(new Set([...dismissed.mbids, album.mbid])),
      keys: Array.from(new Set([...dismissed.keys, key])),
    };
    setDismissed(next);
    saveDismissed(user._id, next);
    removeAlbumFromView(album.mbid, album.artist, album.title);
  };

  const handleRestoreDismissed = () => {
    if (!user) return;
    const empty = { mbids: [], keys: [] };
    setDismissed(empty);
    saveDismissed(user._id, empty);
    fetchRecs(seedOffset, true);
  };

  const handleFriendRecWatchlist = async (rec: FriendRecommendation) => {
    if (busyMbid) return;
    setBusyMbid(rec.id);
    try {
      await api.addToWatchlist(rec.album.mbid, 2, {
        title: rec.album.title,
        artist: rec.album.artist,
        coverImage: rec.album.coverImage,
        releaseDate: rec.album.releaseDate,
      });
      await api.updateFriendRecommendationStatus(rec.id, 'accepted').catch(() => undefined);
      setFriendRecs((prev) => prev.filter((x) => x.id !== rec.id));
      await refreshUser().catch(() => undefined);
      notifyChange(`«${rec.album.title}» añadido a Por escuchar`);
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setBusyMbid(null);
    }
  };

  const handleFriendRecRate = (rec: FriendRecommendation) => {
    openLog(
      {
        mbid: rec.album.mbid,
        title: rec.album.title,
        artist: rec.album.artist,
        coverImage: rec.album.coverImage,
      },
      () => {
        api.updateFriendRecommendationStatus(rec.id, 'accepted').catch(() => undefined);
        setFriendRecs((prev) => prev.filter((x) => x.id !== rec.id));
      }
    );
  };

  const handleFriendRecDismiss = async (rec: FriendRecommendation) => {
    setFriendRecs((prev) => prev.filter((x) => x.id !== rec.id));
    await api.updateFriendRecommendationStatus(rec.id, 'dismissed').catch(() => undefined);
  };

  const totalRecs = useMemo(() => {
    const engineCount = data
      ? data.habits.length + data.favorites.length + data.genres.length + data.similarArtists.length
      : 0;
    return engineCount + friendRecs.length;
  }, [data, friendRecs.length]);

  const renderAlbumCard = (item: RecommendedAlbum) => {
    const busy = busyMbid === item.mbid;
    return (
      <article key={`${item.category}-${item.mbid}`} className="rec-card card">
        <div className="rec-card__top">
          <Link
            to={`/album/${item.mbid}`}
            className="rec-card__cover-link"
            onClick={(e) =>
              openAlbum(
                {
                  mbid: item.mbid,
                  title: item.title,
                  artist: item.artist,
                  coverImage: item.coverImage,
                  releaseDate: item.releaseDate,
                },
                e.currentTarget.querySelector('img') || e.currentTarget,
                e
              )
            }
          >
            <img
              src={item.coverImage || FALLBACK_COVER}
              alt={item.title}
              className="rec-card__cover"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.src = FALLBACK_COVER;
              }}
            />
          </Link>

          <div className="rec-card__info">
            <span className="rec-card__reason">{item.reason}</span>
            <Link
              to={`/album/${item.mbid}`}
              className="rec-card__title"
              title={item.title}
              onClick={(e) =>
                openAlbum(
                  {
                    mbid: item.mbid,
                    title: item.title,
                    artist: item.artist,
                    coverImage: item.coverImage,
                    releaseDate: item.releaseDate,
                  },
                  e.currentTarget.closest('.rec-card')?.querySelector('img') || e.currentTarget,
                  e
                )
              }
            >
              {item.title}
            </Link>
            <div className="rec-card__artist-row">
              <Link
                to={`/artist/name/${encodeURIComponent(item.artist)}`}
                className="rec-card__artist"
              >
                {item.artist}
              </Link>
              {item.releaseDate && <span className="muted small"> · {yearOf(item.releaseDate)}</span>}
            </div>
            {item.genres && item.genres.length > 0 && (
              <div className="album-card__genres">
                {item.genres.slice(0, 2).map((g) => (
                  <span key={g} className="album-card__genre">
                    {g}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rec-card__actions">
          <button
            type="button"
            className="btn btn--subtle btn--sm rec-card__btn"
            disabled={busy}
            onClick={() => handleWantToListen(item)}
            title="Añadir a Por escuchar"
          >
            ⏱ Quiero
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm rec-card__btn"
            disabled={busy}
            onClick={() => handleMarkListened(item)}
            title="Marcar como ya escuchado sin nota"
          >
            ✓ Escuchado
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm rec-card__btn"
            disabled={busy}
            onClick={() => handleRate(item)}
            title="Valorar o escribir reseña"
          >
            ★ Valorar
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm rec-card__dismiss"
            disabled={busy}
            onClick={() => handleDismiss(item)}
            title="No me interesa (ocultar recomendación)"
            aria-label={`Descartar ${item.title}`}
          >
            ✕
          </button>
        </div>
      </article>
    );
  };

  const renderArtistCard = (art: RecommendedArtist) => (
    <Link
      key={art.id}
      to={`/artist/${encodeURIComponent(art.id)}`}
      state={{ artist: art }}
      className="rec-artist-card card"
    >
      <img
        src={art.image || FALLBACK_COVER}
        alt={art.name}
        className="rec-artist-card__img"
        loading="lazy"
        onError={(e) => {
          e.currentTarget.src = FALLBACK_COVER;
        }}
      />
      <div className="rec-artist-card__info">
        <strong>{art.name}</strong>
        <span className="rec-card__reason">{art.reason}</span>
        {art.fans ? <span className="muted small">{formatFans(art.fans)}</span> : null}
      </div>
    </Link>
  );

  return (
    <div className="container page">
      {/* Cabecera Taste DNA */}
      <section className="rec-hero card">
        <div className="rec-hero__head">
          <div>
            <span className="section__label">MOTOR PERSONALIZADO · PARA TI</span>
            <h1 className="page-title">Recomendaciones para ti</h1>
            <p className="muted small">
              {(data?.taste.totalCollectionAlbums || data?.taste.totalDiaryAlbums)
                ? `Analizados ${data.taste.totalCollectionAlbums || data.taste.totalDiaryAlbums} álbumes de tu colección completa${data.taste.totalRatedAlbums ? ` (${data.taste.totalRatedAlbums} valorados)` : ''}${data.taste.usedSpotify ? ' + tu actividad reciente de Spotify' : ''} para encontrar joyas que aún no has escuchado.`
                : 'Descubre discos y artistas afines a toda tu colección de álbumes escuchados, favoritos y hábitos recientes.'}
            </p>
          </div>
          <div className="rec-hero__actions">
            <Button
              id="recs-refresh-btn"
              size="sm"
              loading={refreshing}
              disabled={loading}
              onClick={() => setSeedOffset((n) => n + 1)}
            >
              🔄 Renovar sugerencias
            </Button>
            {dismissed.mbids.length > 0 && (
              <Button size="sm" variant="ghost" onClick={handleRestoreDismissed}>
                Restaurar descartados ({dismissed.mbids.length})
              </Button>
            )}
          </div>
        </div>

        {data &&
          (data.taste.recentArtists.length > 0 ||
            (data.taste.topCollectionArtists?.length || data.taste.topRatedArtists.length) > 0 ||
            data.taste.topGenres.length > 0) && (
          <div className="rec-dna">
            {(data.taste.topCollectionArtists?.length || data.taste.topRatedArtists.length) > 0 && (
              <div className="rec-dna__row">
                <span className="rec-dna__label">⭐ Artistas clave de tu colección:</span>
                <div className="rec-dna__pills">
                  {(data.taste.topCollectionArtists || data.taste.topRatedArtists).slice(0, 6).map((a) => (
                    <Link
                      key={a}
                      to={`/artist/name/${encodeURIComponent(a)}`}
                      className="chip chip--xs chip--tag-link"
                    >
                      {a}
                    </Link>
                  ))}
                </div>
              </div>
            )}
            {data.taste.recentArtists.length > 0 && (
              <div className="rec-dna__row">
                <span className="rec-dna__label">🔥 Hábitos recientes:</span>
                <div className="rec-dna__pills">
                  {data.taste.recentArtists.slice(0, 4).map((a) => (
                    <Link
                      key={a}
                      to={`/artist/name/${encodeURIComponent(a)}`}
                      className="chip chip--xs chip--tag-link"
                    >
                      {a}
                    </Link>
                  ))}
                  {data.taste.recentGenres.slice(0, 3).map((g) => (
                    <Link
                      key={g}
                      to={`/search?genre=${encodeURIComponent(g)}`}
                      className="chip chip--xs chip--tag-link"
                    >
                      #{g}
                    </Link>
                  ))}
                </div>
              </div>
            )}
            {data.taste.topGenres.length > 0 && (
              <div className="rec-dna__row">
                <span className="rec-dna__label">🧭 Tus géneros clave:</span>
                <div className="rec-dna__pills">
                  {data.taste.topGenres.slice(0, 6).map((g) => (
                    <Link
                      key={g}
                      to={`/search?genre=${encodeURIComponent(g)}`}
                      className="chip chip--xs chip--tag-link"
                    >
                      {g}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Filtros de sección */}
      {totalRecs > 0 && (
        <nav className="rec-filters" role="tablist" aria-label="Filtrar recomendaciones">
          {(
            [
              ['all', 'Todas'],
              ...(friendRecs.length > 0 ? ([['friends', `💌 De amigos (${friendRecs.length})`]] as [RecFilter, string][]) : []),
              ...(data
                ? ([
                    ['favorites', `⭐ Según tu colección (${data.favorites.length})`],
                    ['habits', `🔥 Hábitos recientes (${data.habits.length})`],
                    ['artists', `🎸 Artistas similares (${data.similarArtists.length})`],
                    ['genres', `🧭 Tus géneros (${data.genres.length})`],
                  ] as [RecFilter, string][])
                : []),
            ] as [RecFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`chip chip--toggle ${filter === key ? 'chip--on' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </nav>
      )}

      {error && <p className="error mb-md">{error}</p>}

      {loading && friendRecs.length === 0 ? (
        <section className="section">
          <p className="muted small mb-sm">Analizando tu colección completa de álbumes escuchados y buscando discos afines…</p>
          <SkeletonGrid count={6} />
        </section>
      ) : totalRecs === 0 ? (
        <EmptyState>
          <p>Todavía necesitamos conocer un poco más tus gustos musicales.</p>
          <p className="muted small mt-xs">
            Añade o valora algunos álbumes en tu colección (o conecta Spotify en Ajustes) y aquí aparecerán
            recomendaciones hechas a tu medida.
          </p>
          <div className="mt">
            <Link to="/search" className="btn btn--primary btn--sm">
              Explorar álbumes y artistas →
            </Link>
          </div>
        </EmptyState>
      ) : (
        <div className="rec-sections">
          {/* 0. Recomendaciones directas de amigos */}
          {(filter === 'all' || filter === 'friends') && friendRecs.length > 0 && (
            <section className="section">
              <div className="section__head">
                <div>
                  <span className="section__label">RECOMENDACIONES SOCIALES</span>
                  <h2>💌 Recomendados por tus amigos</h2>
                </div>
              </div>
              <div className="rec-grid">
                {friendRecs.map((rec) => {
                  const busy = busyMbid === rec.id;
                  return (
                    <article key={rec.id} className="rec-card card">
                      <div className="rec-card__top">
                        <Link
                          to={`/album/${rec.album.mbid}`}
                          className="rec-card__cover-link"
                          onClick={(e) =>
                            openAlbum(
                              {
                                mbid: rec.album.mbid,
                                title: rec.album.title,
                                artist: rec.album.artist,
                                coverImage: rec.album.coverImage,
                                releaseDate: rec.album.releaseDate,
                              },
                              e.currentTarget.querySelector('img') || e.currentTarget,
                              e
                            )
                          }
                        >
                          <img
                            src={rec.album.coverImage || FALLBACK_COVER}
                            alt={rec.album.title}
                            className="rec-card__cover"
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_COVER;
                            }}
                          />
                        </Link>
                        <div className="rec-card__info">
                          <Link to={`/u/${rec.sender.username}`} className="rec-card__sender">
                            💌 @{rec.sender.username} te recomendó
                          </Link>
                          <Link to={`/album/${rec.album.mbid}`} className="rec-card__title" title={rec.album.title}>
                            {rec.album.title}
                          </Link>
                          <div className="rec-card__artist-row">
                            <Link
                              to={`/artist/name/${encodeURIComponent(rec.album.artist)}`}
                              className="rec-card__artist"
                            >
                              {rec.album.artist}
                            </Link>
                            {rec.album.releaseDate && (
                              <span className="muted small"> · {yearOf(rec.album.releaseDate)}</span>
                            )}
                          </div>
                          {rec.message && <p className="rec-card__note">«{rec.message}»</p>}
                        </div>
                      </div>
                      <div className="rec-card__actions">
                        <button
                          type="button"
                          className="btn btn--subtle btn--sm rec-card__btn"
                          disabled={busy}
                          onClick={() => handleFriendRecWatchlist(rec)}
                          title="Añadir a Por escuchar"
                        >
                          ⏱ Quiero
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm rec-card__btn"
                          disabled={busy}
                          onClick={() => handleFriendRecRate(rec)}
                          title="Valorar o escribir reseña"
                        >
                          ★ Valorar
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm rec-card__dismiss"
                          disabled={busy}
                          onClick={() => handleFriendRecDismiss(rec)}
                          title="Descartar recomendación"
                          aria-label={`Descartar recomendación de ${rec.album.title}`}
                        >
                          ✕
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* 1. Según tu colección completa y favoritos */}
          {data && (filter === 'all' || filter === 'favorites') && data.favorites.length > 0 && (
            <section className="section">
              <div className="section__head">
                <div>
                  <span className="section__label">AFINIDAD CON TODA TU COLECCIÓN</span>
                  <h2>⭐ Según tu colección y artistas favoritos</h2>
                </div>
              </div>
              <div className="rec-grid">{data.favorites.map(renderAlbumCard)}</div>
            </section>
          )}

          {/* 2. Hábitos recientes */}
          {data && (filter === 'all' || filter === 'habits') && data.habits.length > 0 && (
            <section className="section">
              <div className="section__head">
                <div>
                  <span className="section__label">DETECCIÓN DE HÁBITOS RECIENTES</span>
                  <h2>🔥 Según lo que escuchas últimamente</h2>
                </div>
              </div>
              <div className="rec-grid">{data.habits.map(renderAlbumCard)}</div>
            </section>
          )}

          {/* 3. Artistas similares */}
          {data && (filter === 'all' || filter === 'artists') && data.similarArtists.length > 0 && (
            <section className="section">
              <div className="section__head">
                <div>
                  <span className="section__label">DESCUBRE NUEVAS DISCOGRAFÍAS</span>
                  <h2>🎸 Artistas similares a tus favoritos</h2>
                </div>
              </div>
              <div className="rec-artists-grid">{data.similarArtists.map(renderArtistCard)}</div>
            </section>
          )}

          {/* 4. Joyas en tus géneros favoritos */}
          {data && (filter === 'all' || filter === 'genres') && data.genres.length > 0 && (
            <section className="section">
              <div className="section__head">
                <div>
                  <span className="section__label">PENDIENTES EN TUS SUBGÉNEROS CLAVE</span>
                  <h2>🧭 Joyas en tus géneros favoritos</h2>
                </div>
              </div>
              <div className="rec-grid">{data.genres.map(renderAlbumCard)}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
