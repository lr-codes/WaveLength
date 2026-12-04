import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import * as api from '../services/api';
import { useLogModal } from '../context/LogModalContext';
import ArtistDiscography from '../components/music/ArtistDiscography';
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
  const { version } = useLogModal();

  const preload = (location.state as { artist?: ArtistSearchResult } | null)?.artist || null;

  const [artist, setArtist] = useState<ArtistSearchResult | null>(() => {
    if (preload && (!id || preload.id === id)) return preload;
    if (name) {
      return { id: '', name: decodeURIComponent(name), image: '' };
    }
    return null;
  });
  const [albums, setAlbums] = useState<SearchResult[] | null>(null);
  const [error, setError] = useState('');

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
  }, [id, name, version]);

  const summary = useMemo(() => {
    const list = albums || [];
    let studioCount = 0;
    let epCount = 0;
    let singleCount = 0;
    let mySum = 0;
    let myCount = 0;

    for (const a of list) {
      const t = String(a.primaryType || 'Album').toLowerCase();
      if (t === 'ep') epCount += 1;
      else if (t === 'single') singleCount += 1;
      else if (t === 'album') studioCount += 1;

      if (a.myRating != null) {
        mySum += a.myRating;
        myCount += 1;
      }
    }

    return {
      studioCount,
      epCount,
      singleCount,
      myAvg: myCount > 0 ? mySum / myCount : null,
      myCount,
    };
  }, [albums]);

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
