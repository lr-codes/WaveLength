import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AlbumCard from './AlbumCard';
import StarRating from '../common/StarRating';
import { EmptyState, SkeletonGrid } from '../common/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { FALLBACK_COVER, yearOf } from '../../utils/helpers';
import type { ArtistSearchResult, SearchResult } from '../../types';

export type DiscographySort =
  | 'date_asc'
  | 'popularity_desc'
  | 'date_desc'
  | 'rating_desc'
  | 'rating_asc'
  | 'my_rating_desc'
  | 'title_asc';

export type DiscographyGroupKey =
  | 'albums'
  | 'deluxe'
  | 'live'
  | 'eps'
  | 'singles'
  | 'compilations'
  | 'other';

interface GroupDef {
  key: DiscographyGroupKey;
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
  showTop3?: boolean;
}

function formatFans(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k fans`;
  return `${n} fans`;
}

export function classifyDiscographyRelease(item: SearchResult): DiscographyGroupKey {
  const ed = item.editionType;
  const t = String(item.primaryType || 'Album').toLowerCase();
  const sec = (item.secondaryTypes || []).map((s) => s.toLowerCase());

  if (ed === 'live' || sec.includes('live') || t === 'live') return 'live';
  if (ed === 'compilation' || sec.includes('compilation') || t === 'compilation' || t === 'compile') {
    return 'compilations';
  }
  if (ed === 'remix' || ed === 'soundtrack' || sec.includes('remix') || sec.includes('soundtrack')) {
    return 'other';
  }
  if (ed === 'deluxe' || ed === 'remaster') return 'deluxe';
  if (t === 'ep') return 'eps';
  if (t === 'single') return 'singles';
  if (t === 'other') return 'other';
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

function computeTop3Albums(albums: SearchResult[]): SearchResult[] {
  const studio = albums.filter((a) => classifyDiscographyRelease(a) === 'albums');
  const pool =
    studio.length >= 3
      ? studio
      : [...studio, ...albums.filter((a) => classifyDiscographyRelease(a) === 'eps')];
  if (pool.length === 0) return [];

  const maxFans = Math.max(1, ...pool.map((a) => a.fans || 0));

  const scored = pool.map((item) => {
    const eff = effectiveRating(item);
    let score = 0;

    if (eff) {
      // Nota ponderada (evita que 1 solo voto de 5★ supere a un clásico con 80 votos de 4.6★)
      const confidence = Math.min(1, Math.log10(eff.votes + 1) / 1.8);
      score += eff.score * 20 * (0.55 + 0.45 * confidence);
    }
    if (item.fans && item.fans > 0) {
      score += (Math.log10(item.fans + 1) / Math.log10(maxFans + 1)) * (eff ? 18 : 60);
    }
    if (item.myRating != null) {
      score += item.myRating * (eff ? 2 : 8);
    }

    return { item, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.item.fans || 0) - (a.item.fans || 0);
  });

  return scored.slice(0, 3).map((x) => x.item);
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
  showTop3 = true,
}: Props) {
  const { user } = useAuth();
  const { openAlbum } = useAlbumTransition();
  const [sorts, setSorts] = useState<Record<DiscographyGroupKey, DiscographySort>>({
    albums: 'date_asc',
    deluxe: 'date_asc',
    live: 'date_asc',
    eps: 'date_asc',
    singles: 'date_asc',
    compilations: 'date_asc',
    other: 'date_asc',
  });

  const top3 = useMemo(() => (albums ? computeTop3Albums(albums) : []), [albums]);

  const groups = useMemo<GroupDef[]>(() => {
    const buckets: Record<DiscographyGroupKey, SearchResult[]> = {
      albums: [],
      deluxe: [],
      live: [],
      eps: [],
      singles: [],
      compilations: [],
      other: [],
    };
    for (const item of albums || []) {
      buckets[classifyDiscographyRelease(item)].push(item);
    }
    const defs: GroupDef[] = [
      { key: 'albums', eyebrow: 'DISCOGRAFÍA PRINCIPAL', label: 'Álbumes de estudio', items: buckets.albums },
      { key: 'deluxe', eyebrow: 'REEDICIONES Y EDICIONES ESPECIALES', label: 'Ediciones Deluxe y Remasters', items: buckets.deluxe },
      { key: 'live', eyebrow: 'GRABACIONES EN VIVO', label: 'Álbumes en directo', items: buckets.live },
      { key: 'eps', eyebrow: 'EXTENDED PLAYS', label: 'EPs', items: buckets.eps },
      { key: 'singles', eyebrow: 'SENCILLOS', label: 'Singles', items: buckets.singles },
      { key: 'compilations', eyebrow: 'RECOPILATORIOS Y ANTOLOGÍAS', label: 'Recopilatorios', items: buckets.compilations },
      { key: 'other', eyebrow: 'OTROS LANZAMIENTOS', label: 'Remixes, BSO y otros', items: buckets.other },
    ];
    return defs.filter((g) => g.items.length > 0);
  }, [albums]);

  const setGroupSort = (key: DiscographyGroupKey, value: DiscographySort) => {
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
          {showTop3 && top3.length > 0 && (
            <section className="artist-top3" aria-label="Los 3 mejores álbumes">
              <div className="section__head artist-discog__head">
                <div>
                  <span className="section__label">DESTACADOS DEL ARTISTA</span>
                  <h3>Top {top3.length} mejores álbumes</h3>
                </div>
              </div>
              <div className="artist-top3__grid">
                {top3.map((item, idx) => {
                  const eff = effectiveRating(item);
                  const shownRating = eff?.score ?? item.myRating ?? null;
                  return (
                    <Link
                      key={item.mbid}
                      to={`/album/${item.mbid}`}
                      className="artist-top3__card"
                      onClick={(e) => {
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
                        );
                      }}
                    >
                      <span className={`artist-top3__rank artist-top3__rank--${idx + 1}`}>
                        #{idx + 1}
                      </span>
                      <img
                        src={item.coverImage || FALLBACK_COVER}
                        alt={item.title}
                        className="artist-top3__cover"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_COVER;
                        }}
                      />
                      <div className="artist-top3__info">
                        <strong className="artist-top3__title" title={item.title}>
                          {item.title}
                        </strong>
                        <span className="muted small">
                          {item.releaseDate ? yearOf(item.releaseDate) : 'Álbum'}
                          {item.myRating != null
                            ? ` · Tu nota: ★ ${item.myRating.toFixed(1)}`
                            : item.listenedByMe
                              ? ' · ✓ Escuchado'
                              : ''}
                        </span>
                        {shownRating != null && (
                          <div className="artist-top3__rating">
                            <StarRating value={shownRating} size={13} />
                            <span className="artist-top3__score">{shownRating.toFixed(2)}</span>
                          </div>
                        )}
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
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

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
                      const editionBadge =
                        !popBadge && r.editionLabel && (g.key !== 'albums' || r.editionLabel === 'Remaster')
                          ? r.editionLabel
                          : undefined;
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
                          badge={popBadge || editionBadge}
                          genres={r.genres}
                          listened={Boolean(r.listenedByMe || r.myRating != null)}
                          liked={Boolean(r.likedByMe)}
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
