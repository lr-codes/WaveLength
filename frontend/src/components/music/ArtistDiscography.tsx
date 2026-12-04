import { useMemo, useState } from 'react';
import AlbumCard from './AlbumCard';
import { EmptyState, SkeletonGrid } from '../common/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { FALLBACK_COVER } from '../../utils/helpers';
import type { ArtistSearchResult, SearchResult } from '../../types';

export type DiscographySort =
  | 'date_asc'
  | 'popularity_desc'
  | 'date_desc'
  | 'rating_desc'
  | 'rating_asc'
  | 'my_rating_desc'
  | 'title_asc';

type GroupKey = 'albums' | 'eps' | 'singles' | 'other';

interface GroupDef {
  key: GroupKey;
  label: string;
  eyebrow: string;
  items: SearchResult[];
}

interface Props {
  artist: ArtistSearchResult;
  albums: SearchResult[] | null;
  backLabel?: string;
  onBack?: () => void;
  hideHeader?: boolean;
}

function formatFans(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k fans`;
  return `${n} fans`;
}

function classifyRelease(item: SearchResult): GroupKey {
  const t = String(item.primaryType || 'Album').toLowerCase();
  if (t === 'ep') return 'eps';
  if (t === 'single') return 'singles';
  if (t === 'compilation' || t === 'compile' || t === 'live' || t === 'other') return 'other';
  return 'albums';
}

function effectiveRating(item: SearchResult): { score: number; votes: number } | null {
  if ((item.ratingCount || 0) > 0 && item.averageRating) {
    return { score: item.averageRating, votes: item.ratingCount || 0 };
  }
  if ((item.externalRatingCount || 0) > 0 && item.externalRating) {
    return { score: item.externalRating, votes: item.externalRatingCount || 0 };
  }
  return null;
}

function sortReleases(items: SearchResult[], sortBy: DiscographySort): SearchResult[] {
  const list = [...items];

  const byDateAsc = (a: SearchResult, b: SearchResult) => {
    const da = a.releaseDate || '9999-99-99';
    const db = b.releaseDate || '9999-99-99';
    const diff = da.localeCompare(db);
    return diff !== 0 ? diff : a.title.localeCompare(b.title, 'es');
  };

  if (sortBy === 'date_asc') {
    return list.sort(byDateAsc);
  }
  if (sortBy === 'popularity_desc') {
    return list.sort((a, b) => {
      const diff = (b.fans || 0) - (a.fans || 0);
      if (diff !== 0) return diff;
      const rA = effectiveRating(a)?.score ?? -1;
      const rB = effectiveRating(b)?.score ?? -1;
      if (rA !== rB) return rB - rA;
      return byDateAsc(a, b);
    });
  }
  if (sortBy === 'date_desc') {
    return list.sort((a, b) => {
      const da = a.releaseDate || '0000-00-00';
      const db = b.releaseDate || '0000-00-00';
      const diff = db.localeCompare(da);
      return diff !== 0 ? diff : a.title.localeCompare(b.title, 'es');
    });
  }
  if (sortBy === 'rating_desc') {
    return list.sort((a, b) => {
      const rA = effectiveRating(a);
      const rB = effectiveRating(b);
      const aHas = rA ? 1 : 0;
      const bHas = rB ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (rA && rB) {
        const diff = rB.score - rA.score;
        if (diff !== 0) return diff;
        const countDiff = rB.votes - rA.votes;
        if (countDiff !== 0) return countDiff;
      }
      return byDateAsc(a, b);
    });
  }
  if (sortBy === 'rating_asc') {
    return list.sort((a, b) => {
      const rA = effectiveRating(a);
      const rB = effectiveRating(b);
      const aHas = rA ? 1 : 0;
      const bHas = rB ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (rA && rB) {
        const diff = rA.score - rB.score;
        if (diff !== 0) return diff;
      }
      return byDateAsc(a, b);
    });
  }
  if (sortBy === 'my_rating_desc') {
    return list.sort((a, b) => {
      const aHas = a.myRating != null ? 1 : 0;
      const bHas = b.myRating != null ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      const diff = (b.myRating ?? -1) - (a.myRating ?? -1);
      if (diff !== 0) return diff;
      return byDateAsc(a, b);
    });
  }
  return list.sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

export default function ArtistDiscography({
  artist,
  albums,
  backLabel = 'Volver',
  onBack,
  hideHeader = false,
}: Props) {
  const { user } = useAuth();
  const [sorts, setSorts] = useState<Record<GroupKey, DiscographySort>>({
    albums: 'date_asc',
    eps: 'date_asc',
    singles: 'date_asc',
    other: 'date_asc',
  });

  const groups = useMemo<GroupDef[]>(() => {
    const buckets: Record<GroupKey, SearchResult[]> = {
      albums: [],
      eps: [],
      singles: [],
      other: [],
    };
    for (const item of albums || []) {
      buckets[classifyRelease(item)].push(item);
    }
    const defs: GroupDef[] = [
      { key: 'albums', eyebrow: 'DISCOGRAFÍA PRINCIPAL', label: 'Álbumes', items: buckets.albums },
      { key: 'eps', eyebrow: 'EXTENDED PLAYS', label: 'EPs', items: buckets.eps },
      { key: 'singles', eyebrow: 'SENCILLOS', label: 'Singles', items: buckets.singles },
      { key: 'other', eyebrow: 'OTROS LANZAMIENTOS', label: 'Recopilatorios y otros', items: buckets.other },
    ];
    return defs.filter((g) => g.items.length > 0);
  }, [albums]);

  const setGroupSort = (key: GroupKey, value: DiscographySort) => {
    setSorts((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <section className="section artist-discog">
      {!hideHeader && (
        <div className="section__head">
          <div className="artist-selected-head">
            <img
              src={artist.image || FALLBACK_COVER}
              alt={artist.name}
              className="artist-selected-head__img"
              onError={(e) => {
                e.currentTarget.src = FALLBACK_COVER;
              }}
            />
            <div>
              <span className="section__label">DISCOGRAFÍA DEL ARTISTA</span>
              <h2>{artist.name}</h2>
              {artist.fans ? <p className="muted small">{formatFans(artist.fans)}</p> : null}
            </div>
          </div>
          {onBack && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={onBack}>
              ← {backLabel}
            </button>
          )}
        </div>
      )}

      {albums === null ? (
        <SkeletonGrid />
      ) : groups.length === 0 ? (
        <EmptyState>No se encontraron lanzamientos de {artist.name}.</EmptyState>
      ) : (
        <>
          {groups.length > 1 && (
            <nav className="artist-discog__nav" aria-label="Secciones de discografía">
              {groups.map((g) => (
                <a key={g.key} href={`#discog-${g.key}`} className="chip chip--tag-link">
                  {g.label} ({g.items.length})
                </a>
              ))}
            </nav>
          )}

          <div className="artist-discog__sections">
            {groups.map((g) => {
              const sortBy = sorts[g.key];
              const sorted = sortReleases(g.items, sortBy);
              return (
                <section key={g.key} id={`discog-${g.key}`} className="artist-discog__group">
                  <div className="section__head artist-discog__head">
                    <div>
                      <span className="section__label">{g.eyebrow}</span>
                      <h3>
                        {g.label}{' '}
                        <span className="muted small">({sorted.length})</span>
                      </h3>
                    </div>

                    <select
                      aria-label={`Ordenar ${g.label}`}
                      className="input input--compact"
                      value={sortBy}
                      onChange={(e) => setGroupSort(g.key, e.target.value as DiscographySort)}
                    >
                      <option value="date_asc">Cronológico (primeros primero)</option>
                      <option value="popularity_desc">Más populares</option>
                      <option value="date_desc">Más recientes primero</option>
                      <option value="rating_desc">Mejor nota media</option>
                      <option value="rating_asc">Peor nota media</option>
                      {user && <option value="my_rating_desc">Mi mejor nota</option>}
                      <option value="title_asc">Título (A–Z)</option>
                    </select>
                  </div>

                  <div className="album-grid">
                    {sorted.map((r) => {
                      const eff = effectiveRating(r);
                      const shownRating =
                        sortBy === 'my_rating_desc'
                          ? r.myRating ?? eff?.score
                          : eff?.score ?? r.myRating ?? undefined;
                      const popBadge =
                        sortBy === 'popularity_desc' && r.fans ? formatFans(r.fans) : undefined;
                      return (
                        <AlbumCard
                          key={r.mbid}
                          id={`artist-album-${r.mbid}`}
                          mbid={r.mbid}
                          title={r.title}
                          artist={r.artist}
                          coverImage={r.coverImage}
                          releaseDate={r.releaseDate}
                          rating={shownRating}
                          badge={popBadge}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
