import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import AlbumCard from '../components/music/AlbumCard';
import { EmptyState, SkeletonGrid } from '../components/common/Skeleton';
import { FALLBACK_COVER } from '../utils/helpers';
import type { ArtistSearchResult, SearchResult } from '../types';

type SearchTab = 'all' | 'artists' | 'albums';

function formatFans(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k fans`;
  return `${n} fans`;
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') || '';
  const [q, setQ] = useState(initial);
  const [tab, setTab] = useState<SearchTab>('all');

  const [artists, setArtists] = useState<ArtistSearchResult[]>([]);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [selectedArtist, setSelectedArtist] = useState<ArtistSearchResult | null>(null);
  const [artistAlbums, setArtistAlbums] = useState<SearchResult[] | null>(null);

  const [trending, setTrending] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setQ(initial);
  }, [initial]);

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

    if (term.length < 2) {
      setResults(null);
      setArtists([]);
      setError('');
      return;
    }

    let alive = true;
    const t = window.setTimeout(() => {
      setLoading(true);
      setError('');
      if (term !== initial) setParams({ q: term }, { replace: true });
      api
        .searchCatalog(term)
        .then((res) => {
          if (!alive) return;
          setArtists(res.artists);
          setResults(res.results);
        })
        .catch((err) => alive && setError(api.errorMessage(err)))
        .finally(() => alive && setLoading(false));
    }, 350);

    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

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

  const showingSearch = q.trim().length >= 2;

  return (
    <div className="container page">
      <h1 className="page-title">Buscar</h1>
      <div className="search-hero">
        <input
          id="search-page-input"
          className="input input--xl"
          autoFocus
          placeholder="Busca cualquier artista o álbum (ej: Walls, Radiohead, Brat)…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {error && <p className="error">{error}</p>}

      {selectedArtist ? (
        <section className="section">
          <div className="section__head">
            <div className="artist-selected-head">
              <img
                src={selectedArtist.image || FALLBACK_COVER}
                alt={selectedArtist.name}
                className="artist-selected-head__img"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_COVER;
                }}
              />
              <div>
                <span className="section__label">DISCOGRAFÍA DEL ARTISTA</span>
                <h2>{selectedArtist.name}</h2>
                {selectedArtist.fans ? (
                  <p className="muted small">{formatFans(selectedArtist.fans)}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setSelectedArtist(null);
                setArtistAlbums(null);
              }}
            >
              ← Volver a «{q}»
            </button>
          </div>

          {artistAlbums === null ? (
            <SkeletonGrid />
          ) : artistAlbums.length === 0 ? (
            <EmptyState>No se encontraron álbumes de {selectedArtist.name}.</EmptyState>
          ) : (
            <div className="album-grid">
              {artistAlbums.map((r) => (
                <AlbumCard
                  key={r.mbid}
                  id={`artist-album-${r.mbid}`}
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
                      <span className="section__label">ARTISTAS</span>
                      <h2>Artistas encontrados</h2>
                    </div>
                  </div>
                  <div className={`artists-row ${loading ? 'is-loading' : ''}`}>
                    {artists.map((a) => (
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
                  {tab === 'all' && artists.length > 0 && (
                    <div className="section__head">
                      <div>
                        <span className="section__label">ÁLBUMES</span>
                        <h2>Álbumes y lanzamientos</h2>
                      </div>
                    </div>
                  )}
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
            <EmptyState>Escribe un artista o álbum para buscar en el catálogo musical.</EmptyState>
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
