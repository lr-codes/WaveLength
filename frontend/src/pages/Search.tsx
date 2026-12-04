import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import AlbumCard from '../components/music/AlbumCard';
import ArtistDiscography from '../components/music/ArtistDiscography';
import { EmptyState, SkeletonGrid } from '../components/common/Skeleton';
import { FALLBACK_COVER } from '../utils/helpers';
import type { ArtistSearchResult, SearchResult } from '../types';

type SearchTab = 'all' | 'artists' | 'albums';

const QUICK_GENRES = [
  'Hip Hop',
  'Rock',
  'Pop',
  'Electronic',
  'Indie',
  'R&B',
  'Soul',
  'Jazz',
  'Metal',
  'Post-Punk',
  'Shoegaze',
  'Punk',
  'Latino',
  'Folk',
];

function formatFans(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k fans`;
  return `${n} fans`;
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const initialGenre = params.get('genre') || '';
  const initialQ = params.get('q') || initialGenre;
  const [q, setQ] = useState(initialQ);
  const [forceGenre, setForceGenre] = useState(Boolean(initialGenre));
  const [tab, setTab] = useState<SearchTab>('all');
  const [showAllArtistsInAll, setShowAllArtistsInAll] = useState(false);

  const [activeGenre, setActiveGenre] = useState<{ label: string } | null>(null);
  const [artists, setArtists] = useState<ArtistSearchResult[]>([]);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [selectedArtist, setSelectedArtist] = useState<ArtistSearchResult | null>(null);
  const [artistAlbums, setArtistAlbums] = useState<SearchResult[] | null>(null);

  const [trending, setTrending] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setQ(initialQ);
    setForceGenre(Boolean(initialGenre));
  }, [initialQ, initialGenre]);

  // Cargar tendencias en vivo al abrir Buscar sin texto
  useEffect(() => {
    let alive = true;
    api
      .searchAlbums('')
      .then((r) => alive && setTrending(r))
      .catch(() => alive && setTrending([]));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    document.title = q ? `«${q}» · Buscar · Wavelength` : 'Buscar · Wavelength';
    const term = q.trim();
    setSelectedArtist(null);
    setArtistAlbums(null);
    setShowAllArtistsInAll(false);

    if (term.length < 2) {
      setResults(null);
      setArtists([]);
      setActiveGenre(null);
      setError('');
      return;
    }

    let alive = true;
    const t = window.setTimeout(() => {
      setLoading(true);
      setError('');
      if (forceGenre) {
        if (term !== initialGenre) setParams({ genre: term }, { replace: true });
      } else if (term !== initialQ) {
        setParams({ q: term }, { replace: true });
      }
      api
        .searchCatalog(term, 1, forceGenre)
        .then((res) => {
          if (!alive) return;
          setArtists(res.artists);
          setResults(res.results);
          setActiveGenre(res.genre || null);
        })
        .catch((err) => alive && setError(api.errorMessage(err)))
        .finally(() => alive && setLoading(false));
    }, forceGenre ? 0 : 350);

    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, forceGenre]);

  const openArtistDiscography = async (artist: ArtistSearchResult) => {
    setSelectedArtist(artist);
    setArtistAlbums(null);
    setError('');
    try {
      const discs = await api.getArtistDiscography(artist.id, artist.name);
      setArtistAlbums(discs);
    } catch (err) {
      setError(api.errorMessage(err, 'No se pudo cargar la discografía del artista'));
      setArtistAlbums([]);
    }
  };

  const selectGenrePill = (genreName: string) => {
    setForceGenre(true);
    setQ(genreName);
    setTab('all');
    setParams({ genre: genreName }, { replace: true });
  };

  const showingSearch = q.trim().length >= 2;
  const visibleArtists =
    tab === 'artists' || showAllArtistsInAll ? artists : artists.slice(0, 12);

  return (
    <div className="container page">
      <h1 className="page-title">Buscar</h1>
      <div className="search-hero">
        <input
          id="search-page-input"
          className="input input--xl"
          autoFocus
          placeholder="Busca artistas, álbumes o géneros (ej: Hip Hop, Radiohead, Shoegaze)…"
          value={q}
          onChange={(e) => {
            setForceGenre(false);
            setQ(e.target.value);
          }}
        />
      </div>

      {/* Acceso rápido por géneros */}
      <div className="genre-nav" style={{ paddingTop: '0.75rem', paddingBottom: '0.25rem' }}>
        <span className="genre-nav__title">GÉNEROS:</span>
        <div className="genre-nav__list">
          {QUICK_GENRES.map((g) => {
            const isSelected = q.trim().toLowerCase() === g.toLowerCase();
            return (
              <button
                key={g}
                type="button"
                className={`genre-pill ${isSelected ? 'genre-pill--active' : ''}`}
                onClick={() => selectGenrePill(g)}
              >
                {g}
              </button>
            );
          })}
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {selectedArtist ? (
        <ArtistDiscography
          artist={selectedArtist}
          albums={artistAlbums}
          backLabel={`Volver a «${activeGenre?.label || q}»`}
          onBack={() => {
            setSelectedArtist(null);
            setArtistAlbums(null);
          }}
        />
      ) : showingSearch ? (
        <>
          <div className="search-tabs" role="tablist">
            {(
              [
                ['all', 'Todo'],
                ['artists', `Artistas${artists.length ? ` (${artists.length})` : ''}`],
                ['albums', `Álbumes${results?.length ? ` (${results.length})` : ''}`],
              ] as [SearchTab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                className={`chip chip--toggle ${tab === k ? 'chip--on' : ''}`}
                onClick={() => setTab(k)}
              >
                {label}
              </button>
            ))}
          </div>

          {loading && !results && artists.length === 0 ? (
            <SkeletonGrid />
          ) : (
            <>
              {(tab === 'all' || tab === 'artists') && artists.length > 0 && (
                <section className="section">
                  <div className="section__head">
                    <div>
                      <span className="section__label">
                        {activeGenre ? `GÉNERO · ${activeGenre.label.toUpperCase()}` : 'ARTISTAS'}
                      </span>
                      <h2>
                        {activeGenre ? `Artistas de ${activeGenre.label}` : 'Artistas encontrados'}{' '}
                        <span className="muted small">({artists.length})</span>
                      </h2>
                    </div>
                    {tab === 'all' && artists.length > 12 && (
                      <button
                        type="button"
                        className="link-more link-more--btn"
                        onClick={() => setShowAllArtistsInAll((prev) => !prev)}
                      >
                        {showAllArtistsInAll
                          ? 'Mostrar menos'
                          : `Ver todos (${artists.length}) →`}
                      </button>
                    )}
                  </div>
                  <div className={`artists-row ${loading ? 'is-loading' : ''}`}>
                    {visibleArtists.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className="artist-card"
                        onClick={() => openArtistDiscography(a)}
                      >
                        <img
                          src={a.image || FALLBACK_COVER}
                          alt={a.name}
                          className="artist-card__img"
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_COVER;
                          }}
                        />
                        <strong className="artist-card__name" title={a.name}>
                          {a.name}
                        </strong>
                        <span className="artist-card__meta">
                          {formatFans(a.fans) || 'Ver discografía'}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {tab === 'artists' && !loading && artists.length === 0 && (
                <EmptyState>No se encontraron artistas para «{q}».</EmptyState>
              )}

              {(tab === 'all' || tab === 'albums') && (
                <section className="section">
                  {(tab === 'all' && artists.length > 0) || activeGenre ? (
                    <div className="section__head">
                      <div>
                        <span className="section__label">
                          {activeGenre ? `GÉNERO · ${activeGenre.label.toUpperCase()}` : 'ÁLBUMES'}
                        </span>
                        <h2>
                          {activeGenre ? `Álbumes de ${activeGenre.label}` : 'Álbumes y lanzamientos'}{' '}
                          {results && results.length > 0 && (
                            <span className="muted small">({results.length})</span>
                          )}
                        </h2>
                      </div>
                    </div>
                  ) : null}
                  {results && results.length === 0 ? (
                    <EmptyState>Sin álbumes encontrados para «{q}».</EmptyState>
                  ) : (
                    <div className={`album-grid ${loading ? 'is-loading' : ''}`}>
                      {(results || []).map((r) => (
                        <AlbumCard
                          key={r.mbid}
                          id={`search-result-${r.mbid}`}
                          mbid={r.mbid}
                          title={r.title}
                          artist={r.artist}
                          coverImage={r.coverImage}
                          releaseDate={r.releaseDate}
                          badge={r.primaryType}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </>
      ) : (
        <section className="section">
          <div className="section__head">
            <div>
              <span className="section__label">EN VIVO</span>
              <h2>Tendencias actuales</h2>
            </div>
          </div>
          {trending === null ? (
            <SkeletonGrid />
          ) : trending.length === 0 ? (
            <EmptyState>Escribe un artista, álbum o género para explorar el catálogo musical.</EmptyState>
          ) : (
            <div className="album-grid">
              {trending.map((r) => (
                <AlbumCard
                  key={r.mbid}
                  id={`trending-search-${r.mbid}`}
                  mbid={r.mbid}
                  title={r.title}
                  artist={r.artist}
                  coverImage={r.coverImage}
                  releaseDate={r.releaseDate}
                  badge={r.primaryType}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
