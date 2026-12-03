import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import AlbumCard from '../components/music/AlbumCard';
import { EmptyState, SkeletonGrid } from '../components/common/Skeleton';
import type { SearchResult } from '../types';

export default function Search() {
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') || '';
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setQ(initial); }, [initial]);

  useEffect(() => {
    document.title = q ? `«${q}» · Buscar · Wavelength` : 'Buscar · Wavelength';
    const term = q.trim();
    if (term.length < 2) { setResults(null); return; }
    let alive = true;
    const t = window.setTimeout(() => {
      setLoading(true);
      setError('');
      if (term !== initial) setParams({ q: term }, { replace: true });
      api.searchAlbums(term)
        .then((r) => alive && setResults(r))
        .catch((err) => alive && setError(api.errorMessage(err)))
        .finally(() => alive && setLoading(false));
    }, 400);
    return () => { alive = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="container page">
      <h1 className="page-title">Buscar</h1>
      <div className="search-hero">
        <input
          id="search-page-input"
          className="input input--xl"
          autoFocus
          placeholder="Escribe un álbum o artista…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {error && <p className="error">{error}</p>}
      {loading && !results ? <SkeletonGrid /> : results === null ? (
        <EmptyState>Empieza a escribir para buscar en MusicBrainz.</EmptyState>
      ) : results.length === 0 ? (
        <EmptyState>Sin resultados para «{q}».</EmptyState>
      ) : (
        <div className={`album-grid ${loading ? 'is-loading' : ''}`}>
          {results.map((r) => (
            <AlbumCard key={r.mbid} id={`search-result-${r.mbid}`} mbid={r.mbid} title={r.title} artist={r.artist} coverImage={r.coverImage} releaseDate={r.releaseDate} badge={r.primaryType} />
          ))}
        </div>
      )}
    </div>
  );
}
