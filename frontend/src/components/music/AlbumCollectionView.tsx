import { useEffect, useMemo, useState } from 'react';
import AlbumCard from './AlbumCard';
import { EmptyState } from '../common/Skeleton';
import { normalizeTag } from '../../utils/helpers';
import type { LogEntry } from '../../types';
import { lookupMyAlbumState, type MyAlbumState } from '../../services/api';

export type AlbumSort =
  | 'their_desc'
  | 'their_asc'
  | 'mine_desc'
  | 'avg_desc'
  | 'release_desc'
  | 'release_asc'
  | 'listened_desc'
  | 'title_asc';

type RatingTier = 'all' | '4.5+' | '4+' | '3+' | 'low' | 'unrated';
type AvgTier = 'all' | '4+' | '3.5+' | '3+';
type DecadeFilter = 'all' | '2020s' | '2010s' | '2000s' | '1990s' | '1980s' | 'classic';

interface Props {
  items: LogEntry[];
  isOwn: boolean;
  hasMe?: boolean;
  myRatings?: Record<string, number>;
  myAlbumStates?: Record<string, MyAlbumState>;
  ownerUsername?: string;
  hideTagFilter?: boolean;
  emptyMessage?: string;
  onRemoveItem?: (entry: LogEntry) => void;
  removeItemTitle?: string;
}

const DECADE_RANGES: Record<Exclude<DecadeFilter, 'all'>, [number, number]> = {
  '2020s': [2020, 2029],
  '2010s': [2010, 2019],
  '2000s': [2000, 2009],
  '1990s': [1990, 1999],
  '1980s': [1980, 1989],
  classic: [0, 1979],
};

function releaseYear(iso?: string): number | null {
  if (!iso) return null;
  const y = parseInt(iso.slice(0, 4), 10);
  return Number.isFinite(y) ? y : null;
}

/**
 * Colección de álbumes con multi-filtros combinables (géneros, etiquetas, fecha/década,
 * nota personal, nota media comunitaria, favoritos, reescuchas y texto) + ordenación simultánea.
 */
export default function AlbumCollectionView({
  items,
  isOwn,
  hasMe = false,
  myRatings = {},
  myAlbumStates = {},
  ownerUsername,
  hideTagFilter = false,
  emptyMessage = 'No hay álbumes en esta colección.',
  onRemoveItem,
  removeItemTitle = 'Quitar',
}: Props) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<AlbumSort>('their_desc');
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Multi-filtros acumulables
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [decade, setDecade] = useState<DecadeFilter>('all');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [ratingTier, setRatingTier] = useState<RatingTier>('all');
  const [avgTier, setAvgTier] = useState<AvgTier>('all');
  const [onlyLiked, setOnlyLiked] = useState(false);
  const [onlyRelisten, setOnlyRelisten] = useState(false);
  const [visibleCount, setVisibleCount] = useState(120);

  useEffect(() => {
    setVisibleCount(120);
  }, [query, sortBy, selectedGenres, selectedTags, decade, yearFrom, yearTo, ratingTier, avgTier, onlyLiked, onlyRelisten, items]);

  // Géneros y etiquetas disponibles en este subconjunto
  const availableGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of items) {
      for (const g of e.album.genres || []) {
        const clean = g.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  }, [items]);

  const availableTags = useMemo(() => {
    if (hideTagFilter) return [];
    const counts = new Map<string, number>();
    for (const e of items) {
      for (const t of e.tags || []) {
        const clean = normalizeTag(t);
        if (!clean || clean === 'spoiler' || clean === '__no_diary') continue;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  }, [items, hideTagFilter]);

  const toggleGenre = (g: string) => {
    setSelectedGenres((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]
    );
  };

  const toggleTag = (t: string) => {
    setSelectedTags((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]
    );
  };

  const clearAllFilters = () => {
    setQuery('');
    setSelectedGenres([]);
    setSelectedTags([]);
    setDecade('all');
    setYearFrom('');
    setYearTo('');
    setRatingTier('all');
    setAvgTier('all');
    setOnlyLiked(false);
    setOnlyRelisten(false);
  };

  const activeFilterCount =
    selectedGenres.length +
    selectedTags.length +
    (decade !== 'all' ? 1 : 0) +
    (yearFrom.trim() ? 1 : 0) +
    (yearTo.trim() ? 1 : 0) +
    (ratingTier !== 'all' ? 1 : 0) +
    (avgTier !== 'all' ? 1 : 0) +
    (onlyLiked ? 1 : 0) +
    (onlyRelisten ? 1 : 0);

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const minY = yearFrom.trim() ? parseInt(yearFrom, 10) : null;
    const maxY = yearTo.trim() ? parseInt(yearTo, 10) : null;

    const list = items.filter((e) => {
      // 1. Texto
      if (q) {
        const hit =
          e.album.title.toLowerCase().includes(q) ||
          e.album.artist.toLowerCase().includes(q) ||
          (e.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }

      // 2. Géneros seleccionados (coincide si tiene alguno de los géneros elegidos)
      if (selectedGenres.length > 0) {
        const albumGenres = (e.album.genres || []).map((g) => g.toLowerCase());
        const ok = selectedGenres.some((sg) => albumGenres.includes(sg.toLowerCase()));
        if (!ok) return false;
      }

      // 3. Etiquetas seleccionadas (debe incluir todas las etiquetas elegidas)
      if (selectedTags.length > 0) {
        const entryTags = (e.tags || []).map(normalizeTag);
        const ok = selectedTags.every((st) => entryTags.includes(st));
        if (!ok) return false;
      }

      // 4. Fecha: década y/o rango de años
      const y = releaseYear(e.album.releaseDate);
      if (decade !== 'all') {
        const [dMin, dMax] = DECADE_RANGES[decade];
        if (y === null || y < dMin || y > dMax) return false;
      }
      if (minY !== null && Number.isFinite(minY)) {
        if (y === null || y < minY) return false;
      }
      if (maxY !== null && Number.isFinite(maxY)) {
        if (y === null || y > maxY) return false;
      }

      // 5. Nota personal / del usuario
      if (ratingTier !== 'all') {
        const r = e.rating;
        if (ratingTier === 'unrated' && r != null) return false;
        if (ratingTier === '4.5+' && (r == null || r < 4.5)) return false;
        if (ratingTier === '4+' && (r == null || r < 4)) return false;
        if (ratingTier === '3+' && (r == null || r < 3)) return false;
        if (ratingTier === 'low' && (r == null || r > 2.5)) return false;
      }

      // 6. Nota media comunitaria
      if (avgTier !== 'all') {
        const avg = e.album.ratingCount > 0 ? e.album.averageRating : 0;
        if (avgTier === '4+' && avg < 4) return false;
        if (avgTier === '3.5+' && avg < 3.5) return false;
        if (avgTier === '3+' && avg < 3) return false;
      }

      // 7. Favoritos y reescuchas
      if (onlyLiked && !e.liked) return false;
      if (onlyRelisten && !e.relisten) return false;

      return true;
    });

    const myScore = (e: LogEntry) =>
      isOwn ? (e.rating ?? -1) : (lookupMyAlbumState(myAlbumStates, e.album)?.rating ?? myRatings[e.album.mbid] ?? -1);

    list.sort((a, b) => {
      switch (sortBy) {
        case 'their_desc':
          return (b.rating ?? -1) - (a.rating ?? -1);
        case 'their_asc':
          return (a.rating ?? 99) - (b.rating ?? 99);
        case 'mine_desc':
          return myScore(b) - myScore(a);
        case 'avg_desc':
          return (b.album.averageRating || 0) - (a.album.averageRating || 0);
        case 'release_desc':
          return (b.album.releaseDate || '0000').localeCompare(a.album.releaseDate || '0000');
        case 'release_asc':
          return (a.album.releaseDate || '9999').localeCompare(b.album.releaseDate || '9999');
        case 'title_asc':
          return a.album.title.localeCompare(b.album.title, 'es');
        case 'listened_desc':
        default:
          return new Date(b.listenedAt).getTime() - new Date(a.listenedAt).getTime();
      }
    });

    return list;
  }, [
    items,
    query,
    selectedGenres,
    selectedTags,
    decade,
    yearFrom,
    yearTo,
    ratingTier,
    avgTier,
    onlyLiked,
    onlyRelisten,
    sortBy,
    isOwn,
    myRatings,
    myAlbumStates,
  ]);

  return (
    <div className="collection-view">
      {/* Barra principal: Búsqueda + Ordenación + Botón abrir multi-filtros */}
      <div className="albums-toolbar card">
        <input
          type="search"
          className="input albums-toolbar__search"
          placeholder="Buscar álbum, artista o #etiqueta…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <select
          aria-label="Ordenar álbumes"
          className="input albums-toolbar__select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as AlbumSort)}
        >
          <option value="their_desc">{isOwn ? 'Mi nota: mayor a menor' : 'Su nota: mayor a menor'}</option>
          <option value="their_asc">{isOwn ? 'Mi nota: menor a mayor' : 'Su nota: menor a mayor'}</option>
          {!isOwn && hasMe && <option value="mine_desc">Mi nota: mayor a menor</option>}
          <option value="avg_desc">Nota media: mayor a menor</option>
          <option value="release_desc">Fecha salida: más recientes</option>
          <option value="release_asc">Fecha salida: más antiguos</option>
          <option value="listened_desc">Escuchado recientemente</option>
          <option value="title_asc">Título (A–Z)</option>
        </select>

        <button
          type="button"
          className={`btn btn--sm ${filtersOpen || activeFilterCount > 0 ? 'btn--primary' : 'btn--subtle'}`}
          onClick={() => setFiltersOpen((o) => !o)}
          aria-expanded={filtersOpen}
        >
          🎛 Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </button>
      </div>

      {/* Panel de multi-filtros combinables */}
      {filtersOpen && (
        <div className="multi-filters card">
          <div className="multi-filters__grid">
            <label className="field">
              <span className="field__label">{isOwn ? 'Mi nota' : 'Su nota'}</span>
              <select
                className="input"
                value={ratingTier}
                onChange={(e) => setRatingTier(e.target.value as RatingTier)}
              >
                <option value="all">Cualquiera</option>
                <option value="4.5+">4.5★ o más</option>
                <option value="4+">4.0★ o más</option>
                <option value="3+">3.0★ o más</option>
                <option value="low">2.5★ o menos</option>
                <option value="unrated">Sin puntuar</option>
              </select>
            </label>

            <label className="field">
              <span className="field__label">Nota media (comunidad)</span>
              <select
                className="input"
                value={avgTier}
                onChange={(e) => setAvgTier(e.target.value as AvgTier)}
              >
                <option value="all">Cualquiera</option>
                <option value="4+">4.0★ o más</option>
                <option value="3.5+">3.5★ o más</option>
                <option value="3+">3.0★ o más</option>
              </select>
            </label>

            <label className="field">
              <span className="field__label">Década</span>
              <select
                className="input"
                value={decade}
                onChange={(e) => setDecade(e.target.value as DecadeFilter)}
              >
                <option value="all">Cualquier época</option>
                <option value="2020s">2020s</option>
                <option value="2010s">2010s</option>
                <option value="2000s">2000s</option>
                <option value="1990s">90s</option>
                <option value="1980s">80s</option>
                <option value="classic">70s o antes</option>
              </select>
            </label>

            <div className="field">
              <span className="field__label">Rango de años</span>
              <div className="year-range">
                <input
                  type="number"
                  className="input"
                  placeholder="Desde"
                  min={1920}
                  max={2030}
                  value={yearFrom}
                  onChange={(e) => setYearFrom(e.target.value)}
                />
                <span className="muted">–</span>
                <input
                  type="number"
                  className="input"
                  placeholder="Hasta"
                  min={1920}
                  max={2030}
                  value={yearTo}
                  onChange={(e) => setYearTo(e.target.value)}
                />
              </div>
            </div>
          </div>

          {availableGenres.length > 0 && (
            <div className="multi-filters__group">
              <span className="field__label">Géneros (puedes marcar varios)</span>
              <div className="multi-filters__chips">
                {availableGenres.slice(0, 18).map(({ name, count }) => {
                  const active = selectedGenres.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      className={`chip chip--toggle ${active ? 'chip--on' : ''}`}
                      onClick={() => toggleGenre(name)}
                    >
                      {name} <span className="muted">({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {availableTags.length > 0 && (
            <div className="multi-filters__group">
              <span className="field__label">Etiquetas (puedes combinar varias)</span>
              <div className="multi-filters__chips">
                {availableTags.slice(0, 18).map(({ name, count }) => {
                  const active = selectedTags.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      className={`chip chip--toggle ${active ? 'chip--on' : ''}`}
                      onClick={() => toggleTag(name)}
                    >
                      #{name} <span className="muted">({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="multi-filters__footer">
            <div className="multi-filters__chips">
              <button
                type="button"
                className={`chip chip--toggle ${onlyLiked ? 'chip--on chip--like' : ''}`}
                onClick={() => setOnlyLiked((v) => !v)}
              >
                ♥ Solo favoritos
              </button>
              <button
                type="button"
                className={`chip chip--toggle ${onlyRelisten ? 'chip--on' : ''}`}
                onClick={() => setOnlyRelisten((v) => !v)}
              >
                ↻ Con reescucha
              </button>
            </div>

            {activeFilterCount > 0 && (
              <button type="button" className="btn btn--ghost btn--sm" onClick={clearAllFilters}>
                Limpiar filtros
              </button>
            )}
          </div>
        </div>
      )}

      {/* Resumen de filtros activos + contador de resultados */}
      {(activeFilterCount > 0 || query.trim()) && (
        <div className="active-filters-bar">
          <span className="muted small">
            Mostrando <strong>{filteredAndSorted.length}</strong> de {items.length} álbumes
          </span>
          <div className="multi-filters__chips">
            {selectedGenres.map((g) => (
              <button key={`g-${g}`} type="button" className="chip chip--on" onClick={() => toggleGenre(g)}>
                {g} ×
              </button>
            ))}
            {selectedTags.map((t) => (
              <button key={`t-${t}`} type="button" className="chip chip--on" onClick={() => toggleTag(t)}>
                #{t} ×
              </button>
            ))}
            {decade !== 'all' && (
              <button type="button" className="chip chip--on" onClick={() => setDecade('all')}>
                {decade === 'classic' ? '≤70s' : decade} ×
              </button>
            )}
            {(yearFrom || yearTo) && (
              <button
                type="button"
                className="chip chip--on"
                onClick={() => {
                  setYearFrom('');
                  setYearTo('');
                }}
              >
                Años: {yearFrom || '…'}–{yearTo || '…'} ×
              </button>
            )}
            {ratingTier !== 'all' && (
              <button type="button" className="chip chip--on" onClick={() => setRatingTier('all')}>
                Nota: {ratingTier === 'unrated' ? 'Sin puntuar' : ratingTier === 'low' ? '≤2.5★' : ratingTier} ×
              </button>
            )}
            {avgTier !== 'all' && (
              <button type="button" className="chip chip--on" onClick={() => setAvgTier('all')}>
                Media: {avgTier} ×
              </button>
            )}
            {onlyLiked && (
              <button type="button" className="chip chip--on chip--like" onClick={() => setOnlyLiked(false)}>
                ♥ Favoritos ×
              </button>
            )}
            {onlyRelisten && (
              <button type="button" className="chip chip--on" onClick={() => setOnlyRelisten(false)}>
                ↻ Reescuchas ×
              </button>
            )}
            <button type="button" className="btn btn--ghost btn--sm" onClick={clearAllFilters}>
              Resetear
            </button>
          </div>
        </div>
      )}

      {/* Resultados */}
      {items.length === 0 ? (
        <EmptyState>{emptyMessage}</EmptyState>
      ) : filteredAndSorted.length === 0 ? (
        <EmptyState>
          <p>Ningún álbum cumple todos esos filtros a la vez.</p>
          <div className="mt">
            <button type="button" className="btn btn--ghost btn--sm" onClick={clearAllFilters}>
              Quitar filtros
            </button>
          </div>
        </EmptyState>
      ) : (
        <>
          <div className="album-grid">
            {filteredAndSorted.slice(0, visibleCount).map((e) => {
              const myState = !isOwn ? lookupMyAlbumState(myAlbumStates, e.album) : undefined;
              const mine = !isOwn ? (myState?.rating ?? myRatings[e.album.mbid]) : undefined;
              let badge: string | undefined;
              if (mine != null) badge = `Tú: ${mine.toFixed(1)}★`;
              else if (sortBy === 'avg_desc' && e.album.ratingCount > 0) {
                badge = `Media: ${e.album.averageRating.toFixed(1)}★`;
              }
              const card = (
                <AlbumCard
                  key={e.album.mbid}
                  mbid={e.album.mbid}
                  title={e.album.title}
                  artist={e.album.artist}
                  coverImage={e.album.coverImage}
                  releaseDate={e.album.releaseDate}
                  rating={e.rating}
                  badge={badge}
                  listened={isOwn ? true : Boolean(myState?.listened)}
                  liked={isOwn ? Boolean(e.liked) : Boolean(myState?.liked)}
                  otherLiked={!isOwn && Boolean(e.liked)}
                  otherLikedLabel={
                    !isOwn ? (ownerUsername ? `Le gustó a @${ownerUsername}` : 'Le gustó') : undefined
                  }
                />
              );
              if (!onRemoveItem) return card;
              return (
                <div key={e.album.mbid} className="list-album-item">
                  {card}
                  <button
                    type="button"
                    className="list-album-item__remove"
                    title={removeItemTitle}
                    aria-label={removeItemTitle}
                    onClick={() => onRemoveItem(e)}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
          {visibleCount < filteredAndSorted.length && (
            <div className="center mt">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setVisibleCount((c) => c + 120)}
              >
                Mostrar más álbumes (quedan {filteredAndSorted.length - visibleCount})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
