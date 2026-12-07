import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import ArtistDiscography, { classifyDiscographyRelease } from '../components/music/ArtistDiscography';
import Button from '../components/common/Button';
import { EmptyState, SkeletonGrid } from '../components/common/Skeleton';
import { FALLBACK_COVER } from '../utils/helpers';
import type { ArtistSearchResult, SearchResult } from '../types';

function formatFans(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k fans`;
  return `${n} fans`;
}

export default function ArtistProfile() {
  const { id, name } = useParams<{ id?: string; name?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notifyChange, version } = useLogModal();

  const preload = (location.state as { artist?: ArtistSearchResult } | null)?.artist || null;

  const [artist, setArtist] = useState<ArtistSearchResult | null>(() => {
    if (preload && (!id || preload.id === id)) return preload;
    if (name) {
      return { id: '', name: decodeURIComponent(name), image: '' };
    }
    return null;
  });
  const [albums, setAlbums] = useState<SearchResult[] | null>(null);
  const [followingArtist, setFollowingArtist] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || !artist) {
      setFollowingArtist(false);
      return;
    }
    let alive = true;
    api
      .isFollowingArtist(artist.id, artist.name)
      .then((ok) => alive && setFollowingArtist(ok))
      .catch(() => alive && setFollowingArtist(false));
    return () => {
      alive = false;
    };
  }, [user, artist]);

  const handleToggleFollowArtist = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (!artist || followBusy) return;
    const prev = followingArtist;
    const next = !prev;
    setFollowingArtist(next);
    setFollowBusy(true);
    try {
      if (next) {
        await api.followArtist({
          id: artist.id,
          name: artist.name,
          image: artist.image || albums?.[0]?.coverImage || '',
        });
        notifyChange(`Siguiendo lanzamientos de ${artist.name}`);
      } else {
        await api.unfollowArtist(artist.id, artist.name);
        notifyChange(`Dejaste de seguir lanzamientos de ${artist.name}`);
      }
    } catch (err) {
      setFollowingArtist(prev);
      alert(api.errorMessage(err));
    } finally {
      setFollowBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    const artistId = id ? decodeURIComponent(id) : undefined;
    const artistName = name ? decodeURIComponent(name) : preload?.name;

    if (preload && (!artistId || preload.id === artistId)) {
      setArtist(preload);
    } else if (artistName) {
      setArtist({ id: artistId || '', name: artistName, image: '' });
    } else {
      setArtist(null);
    }

    setAlbums(null);
    setError('');
    document.title = artistName ? `${artistName} · Wavelength` : 'Artista · Wavelength';

    api
      .getArtistProfile({ artistId, artistName })
      .then((res) => {
        if (!alive) return;
        if (res.artist) {
          setArtist(res.artist);
          document.title = `${res.artist.name} · Wavelength`;
        }
        setAlbums(res.results);
      })
      .catch((err) => {
        if (!alive) return;
        setError(api.errorMessage(err, 'No se pudo cargar el perfil del artista'));
        setAlbums([]);
      });

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, name]);

  // Al marcar como escuchado o valorar desde el perfil del artista, re-enriquecer al instante sin recargar toda la discografía
  useEffect(() => {
    if (version === 0 || !albums || !albums.length) return;
    let alive = true;
    api
      .enrichDiscographyWithRatings(albums, artist?.name || '')
      .then((updated) => {
        if (alive) setAlbums(updated);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const summary = useMemo(() => {
    const list = albums || [];
    let studioCount = 0;
    let epCount = 0;
    let singleCount = 0;
    let liveCount = 0;
    let totalListened = 0;
    let mySum = 0;
    let myCount = 0;
    const genreCounts = new Map<string, number>();

    const normBase = (t: string) =>
      t
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\(.*?\)|\[.*?\]/g, '')
        .replace(/[^a-z0-9]/g, '');

    // Si el usuario escuchó una edición Deluxe/Remaster de un álbum/EP, contar también su obra base como escuchada
    const listenedBaseKeys = new Set<string>();
    for (const a of list) {
      const listened = Boolean(a.listenedByMe || a.myRating != null);
      if (listened) {
        const bk = normBase(a.title);
        if (bk) listenedBaseKeys.add(bk);
      }
    }

    let mainCount = 0;
    let mainListened = 0;

    for (const a of list) {
      const cat = classifyDiscographyRelease(a);
      const listened = Boolean(a.listenedByMe || a.myRating != null);
      if (listened) totalListened += 1;

      if (cat === 'albums') {
        studioCount += 1;
        mainCount += 1;
        if (listened || listenedBaseKeys.has(normBase(a.title))) mainListened += 1;
      } else if (cat === 'eps') {
        epCount += 1;
        mainCount += 1;
        if (listened || listenedBaseKeys.has(normBase(a.title))) mainListened += 1;
      } else if (cat === 'singles') {
        singleCount += 1;
      } else if (cat === 'live') {
        liveCount += 1;
      }

      if (a.myRating != null) {
        mySum += a.myRating;
        myCount += 1;
      }

      for (const g of a.genres || []) {
        genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
      }
    }

    const heroGenres =
      artist?.genres && artist.genres.length > 0
        ? artist.genres.slice(0, 6)
        : [...genreCounts.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([g]) => g);

    const progressTotal = mainCount > 0 ? mainCount : list.length;
    const progressDone = mainCount > 0 ? mainListened : totalListened;
    const progressPct = progressTotal > 0 ? Math.round((progressDone / progressTotal) * 100) : 0;
    const progressLabel =
      mainCount === 0
        ? `Has escuchado ${progressDone} de ${progressTotal} lanzamientos`
        : epCount > 0 && studioCount > 0
          ? `Has escuchado ${progressDone} de ${progressTotal} álbumes y EPs`
          : epCount > 0
            ? `Has escuchado ${progressDone} de ${progressTotal} ${progressTotal === 1 ? 'EP' : 'EPs'}`
            : `Has escuchado ${progressDone} de ${progressTotal} ${progressTotal === 1 ? 'álbum de estudio' : 'álbumes de estudio'}`;

    return {
      studioCount,
      epCount,
      singleCount,
      liveCount,
      totalListened,
      progressTotal,
      progressDone,
      progressPct,
      progressLabel,
      heroGenres,
      myAvg: myCount > 0 ? mySum / myCount : null,
      myCount,
    };
  }, [albums, artist]);

  if (error && !artist) {
    return (
      <div className="container page">
        <button type="button" className="btn btn--ghost btn--sm mb-md" onClick={() => navigate(-1)}>
          ← Volver
        </button>
        <EmptyState>{error}</EmptyState>
      </div>
    );
  }

  return (
    <div className="container page">
      <div className="artist-profile-top">
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate(-1)}>
          ← Volver
        </button>
      </div>

      {artist ? (
        <section className="artist-profile-hero">
          <img
            src={artist.image || albums?.[0]?.coverImage || FALLBACK_COVER}
            alt={artist.name}
            className="artist-profile-hero__img"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_COVER;
            }}
          />
          <div className="artist-profile-hero__info">
            <span className="eyebrow">ARTISTA</span>
            <h1>{artist.name}</h1>
            <div className="artist-profile-hero__meta">
              {artist.fans ? <span>{formatFans(artist.fans)}</span> : null}
              {albums !== null && summary.studioCount > 0 && (
                <span>
                  {summary.studioCount} {summary.studioCount === 1 ? 'álbum' : 'álbumes'}
                </span>
              )}
              {albums !== null && summary.liveCount > 0 && (
                <span>
                  {summary.liveCount} {summary.liveCount === 1 ? 'en directo' : 'en directo'}
                </span>
              )}
              {albums !== null && summary.epCount > 0 && (
                <span>
                  {summary.epCount} {summary.epCount === 1 ? 'EP' : 'EPs'}
                </span>
              )}
              {albums !== null && summary.singleCount > 0 && (
                <span>
                  {summary.singleCount} {summary.singleCount === 1 ? 'single' : 'singles'}
                </span>
              )}
              {summary.myAvg != null && (
                <span className="artist-profile-hero__myavg">
                  Tu media: ★ {summary.myAvg.toFixed(1)} ({summary.myCount})
                </span>
              )}
            </div>

            {summary.heroGenres.length > 0 && (
              <div className="artist-profile-hero__genres" aria-label="Géneros principales">
                {summary.heroGenres.map((g) => (
                  <Link
                    key={g}
                    to={`/search?genre=${encodeURIComponent(g)}`}
                    className="chip chip--tag-link chip--sm"
                  >
                    {g}
                  </Link>
                ))}
              </div>
            )}

            {user && albums !== null && summary.progressTotal > 0 && (
              <div className="artist-progress" aria-label="Progreso de escucha del artista">
                <div className="artist-progress__head">
                  <span className="artist-progress__label">{summary.progressLabel}</span>
                  <strong className="artist-progress__pct">{summary.progressPct}%</strong>
                </div>
                <div
                  className="artist-progress__bar"
                  role="progressbar"
                  aria-valuenow={summary.progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="artist-progress__fill"
                    style={{ width: `${summary.progressPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="artist-profile-hero__actions">
              <Button
                id="artist-follow-releases-btn"
                size="sm"
                variant={followingArtist ? 'subtle' : 'primary'}
                loading={followBusy}
                onClick={handleToggleFollowArtist}
              >
                {followingArtist ? '✓ Siguiendo lanzamientos' : '🔔 Seguir lanzamientos'}
              </Button>
              <span className="muted small">
                {followingArtist
                  ? 'Sus nuevos discos, EPs y singles aparecerán en tu Radar en Inicio.'
                  : 'Recibe avisos en Inicio cuando saque nueva música.'}
              </span>
            </div>
          </div>
        </section>
      ) : (
        <div className="artist-profile-hero">
          <div className="skeleton artist-profile-hero__img" />
          <div className="grow">
            <div className="skeleton skeleton--title" />
            <div className="skeleton skeleton--line skeleton--short" />
          </div>
        </div>
      )}

      {error && <p className="error mt-sm">{error}</p>}

      {artist ? (
        <ArtistDiscography artist={artist} albums={albums} hideHeader />
      ) : (
        <div className="section">
          <SkeletonGrid />
        </div>
      )}
    </div>
  );
}
