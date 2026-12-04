import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import AlbumCard from '../components/music/AlbumCard';
import UserRow from '../components/social/UserRow';
import { EmptyState, SkeletonGrid } from '../components/common/Skeleton';
import { FALLBACK_COVER } from '../utils/helpers';
import {
  findGenreLocation,
  GENRE_FAMILIES,
  searchGenreNodes,
  type GenreBranch,
  type GenreFamily,
} from '../utils/genres';
import type { ArtistSearchResult, SearchResult, UserSummary } from '../types';

type SearchTab = 'all' | 'artists' | 'albums' | 'users';

function formatFans(n?: number): string {
  if (!n) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M fans`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k fans`;
  return `${n} fans`;
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const initialGenre = params.get('genre') || '';
  const initialQ = params.get('q') || initialGenre;
  const initialLoc = findGenreLocation(initialGenre || initialQ);

  const [q, setQ] = useState(initialQ);
  const [forceGenre, setForceGenre] = useState(Boolean(initialGenre));
  const [openFamilyId, setOpenFamilyId] = useState<string | null>(initialLoc?.family.id || null);
  const [openBranchId, setOpenBranchId] = useState<string | null>(
    initialLoc?.branch?.id || initialLoc?.family.branches[0]?.id || null
  );
  const [genreFilter, setGenreFilter] = useState('');
  const [tab, setTab] = useState<SearchTab>('all');
  const [showAllArtistsInAll, setShowAllArtistsInAll] = useState(false);

  const [activeGenre, setActiveGenre] = useState<{ label: string } | null>(null);
  const [artists, setArtists] = useState<ArtistSearchResult[]>([]);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [results, setResults] = useState<SearchResult[] | null>(null);

  const [trending, setTrending] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setQ(initialQ);
    setForceGenre(Boolean(initialGenre));
    const loc = findGenreLocation(initialGenre || initialQ);
    if (loc) {
      setOpenFamilyId(loc.family.id);
      setOpenBranchId(loc.branch?.id || loc.family.branches[0]?.id || null);
    }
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
    setShowAllArtistsInAll(false);

    if (term.length < 2) {
      setResults(null);
      setArtists([]);
      setUsers([]);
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
      Promise.all([
        api.searchCatalog(term, 1, forceGenre),
        forceGenre ? Promise.resolve([] as UserSummary[]) : api.searchUsers(term).catch(() => []),
      ])
        .then(([res, foundUsers]) => {
          if (!alive) return;
          setArtists(res.artists);
          setResults(res.results);
          setUsers(foundUsers);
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

  const openArtistProfile = (artist: ArtistSearchResult) => {
    navigate(`/artist/${encodeURIComponent(artist.id)}`, {
      state: { artist },
    });
  };

  const selectGenreQuery = (genreName: string, familyId?: string, branchId?: string | null) => {
    if (familyId) setOpenFamilyId(familyId);
    if (branchId !== undefined) setOpenBranchId(branchId);
    setGenreFilter('');
    setForceGenre(true);
    setQ(genreName);
    setTab('all');
    setParams({ genre: genreName }, { replace: true });
  };

  const toggleFamily = (fam: GenreFamily) => {
    if (openFamilyId === fam.id) {
      setOpenFamilyId(null);
      setOpenBranchId(null);
    } else {
      setOpenFamilyId(fam.id);
      setOpenBranchId(fam.branches[0]?.id || null);
    }
  };

  const selectBranch = (br: GenreBranch) => {
    setOpenBranchId(br.id);
  };

  const activeFamily = GENRE_FAMILIES.find((f) => f.id === openFamilyId) || null;
  const activeBranch =
    activeFamily?.branches.find((b) => b.id === openBranchId) || activeFamily?.branches[0] || null;
  const currentLoc = useMemo(() => findGenreLocation(q), [q]);
  const quickFilterMatches = useMemo(() => searchGenreNodes(genreFilter), [genreFilter]);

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
          placeholder="Busca artistas, álbumes, subgéneros o @usuarios…"
          value={q}
          onChange={(e) => {
            setForceGenre(false);
            setQ(e.target.value);
          }}
        />
      </div>

      {/* Explorador jerárquico de 3 niveles (Familia → Rama → Subgénero) */}
      <section className="genre-explorer" aria-label="Explorar géneros y subgéneros en 3 niveles">
        <div className="genre-explorer__head">
          <span className="genre-nav__title">ÁRBOL DE GÉNEROS (3 NIVELES)</span>
          {activeFamily && (
            <button
              type="button"
              className="genre-explorer__close"
              onClick={() => {
                setOpenFamilyId(null);
                setOpenBranchId(null);
                setGenreFilter('');
              }}
            >
              Cerrar árbol ×
            </button>
          )}
        </div>

        {/* Nivel 1: Familias principales */}
        <div className="genre-explorer__families">
          {GENRE_FAMILIES.map((fam) => {
            const isOpen = openFamilyId === fam.id;
            const isActiveLoc = currentLoc?.family.id === fam.id;
            return (
              <button
                key={fam.id}
                type="button"
                aria-expanded={isOpen}
                className={`genre-pill ${isOpen || isActiveLoc ? 'genre-pill--active' : ''}`}
                onClick={() => toggleFamily(fam)}
              >
                {fam.label} {isOpen ? '▴' : '▾'}
              </button>
            );
          })}
        </div>

        {/* Panel desplegado: filtro instantáneo + Nivel 2 (Ramas) + Nivel 3 (Subgéneros) */}
        {activeFamily && (
          <div className="genre-explorer__subpanel">
            <div className="genre-explorer__top-bar">
              <div className="genre-explorer__breadcrumb">
                <button
                  type="button"
                  className="genre-crumb"
                  onClick={() => selectGenreQuery(activeFamily.query, activeFamily.id, activeBranch?.id || null)}
                >
                  {activeFamily.label}
                </button>
                {activeBranch && (
                  <>
                    <span className="muted">›</span>
                    <button
                      type="button"
                      className="genre-crumb"
                      onClick={() => selectGenreQuery(activeBranch.query, activeFamily.id, activeBranch.id)}
                    >
                      {activeBranch.label}
                    </button>
                  </>
                )}
                {currentLoc?.subgenre && currentLoc.branch?.id === activeBranch?.id && (
                  <>
                    <span className="muted">›</span>
                    <span className="genre-crumb genre-crumb--current">{currentLoc.subgenre}</span>
                  </>
                )}
              </div>

              <input
                type="search"
                className="input input--compact genre-explorer__filter"
                placeholder="Filtrar subgénero (ej: blackgaze, house…)"
                value={genreFilter}
                onChange={(e) => setGenreFilter(e.target.value)}
                aria-label="Filtrar subgéneros del árbol"
              />
            </div>

            {genreFilter.trim().length >= 2 ? (
              <div className="genre-explorer__filter-results">
                {quickFilterMatches.length === 0 ? (
                  <p className="muted small">
                    Sin coincidencias en el árbol. Pulsa Enter arriba para buscar «{genreFilter.trim()}» directamente en MusicBrainz.
                  </p>
                ) : (
                  <div className="genre-explorer__sublist">
                    {quickFilterMatches.map((m) => (
                      <button
                        key={m.query}
                        type="button"
                        className={`chip chip--xs chip--toggle ${
                          q.trim().toLowerCase() === m.query.toLowerCase() ? 'chip--on' : ''
                        }`}
                        title={m.path}
                        onClick={() => {
                          const loc = findGenreLocation(m.query);
                          selectGenreQuery(m.query, loc?.family.id, loc?.branch?.id || null);
                        }}
                      >
                        {m.label} <span className="genre-chip-path">· {m.path.split(' › ')[0]}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Nivel 2: Ramas dentro de la familia */}
                <div className="genre-explorer__level">
                  <div className="genre-explorer__subhead">
                    <span className="muted small">
                      Nivel 2 · Ramas de <strong>{activeFamily.label}</strong>
                    </span>
                    <button
                      type="button"
                      className={`chip chip--xs chip--toggle ${
                        q.trim().toLowerCase() === activeFamily.query.toLowerCase() ? 'chip--on' : ''
                      }`}
                      onClick={() => selectGenreQuery(activeFamily.query, activeFamily.id, activeBranch?.id || null)}
                    >
                      Explorar todo {activeFamily.label} →
                    </button>
                  </div>
                  <div className="genre-explorer__branches" role="tablist">
                    {activeFamily.branches.map((br) => {
                      const isSelectedBranch = activeBranch?.id === br.id;
                      return (
                        <button
                          key={br.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelectedBranch}
                          className={`genre-branch-btn ${isSelectedBranch ? 'is-active' : ''}`}
                          onClick={() => selectBranch(br)}
                        >
                          {br.label} <span className="muted">({br.subgenres.length})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Nivel 3: Subgéneros específicos de la rama seleccionada */}
                {activeBranch && (
                  <div className="genre-explorer__level genre-explorer__level--l3">
                    <div className="genre-explorer__subhead">
                      <span className="muted small">
                        Nivel 3 · Subgéneros de <strong>{activeBranch.label}</strong>
                      </span>
                      <button
                        type="button"
                        className={`chip chip--xs chip--toggle ${
                          q.trim().toLowerCase() === activeBranch.query.toLowerCase() ? 'chip--on' : ''
                        }`}
                        onClick={() => selectGenreQuery(activeBranch.query, activeFamily.id, activeBranch.id)}
                      >
                        Ver todo {activeBranch.label} →
                      </button>
                    </div>
                    <div className="genre-explorer__sublist">
                      {activeBranch.subgenres.map((sub) => {
                        const isSelected = q.trim().toLowerCase() === sub.toLowerCase();
                        return (
                          <button
                            key={sub}
                            type="button"
                            className={`chip chip--xs chip--toggle ${isSelected ? 'chip--on' : ''}`}
                            onClick={() => selectGenreQuery(sub, activeFamily.id, activeBranch.id)}
                          >
                            {sub}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {error && <p className="error">{error}</p>}

      {showingSearch ? (
        <>
          <div className="search-tabs" role="tablist">
            {(
              [
                ['all', 'Todo'],
                ['artists', `Artistas${artists.length ? ` (${artists.length})` : ''}`],
                ['albums', `Álbumes${results?.length ? ` (${results.length})` : ''}`],
                ['users', `Usuarios${users.length ? ` (${users.length})` : ''}`],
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

          {loading && !results && artists.length === 0 && users.length === 0 ? (
            <SkeletonGrid />
          ) : (
            <>
              {(tab === 'all' || tab === 'users') && users.length > 0 && (
                <section className="section">
                  <div className="section__head">
                    <div>
                      <span className="section__label">COMUNIDAD</span>
                      <h2>
                        Usuarios <span className="muted small">({users.length})</span>
                      </h2>
                    </div>
                    {tab === 'all' && users.length > 5 && (
                      <button
                        type="button"
                        className="link-more link-more--btn"
                        onClick={() => setTab('users')}
                      >
                        Ver todos ({users.length}) →
                      </button>
                    )}
                  </div>
                  <div className="users-list">
                    {(tab === 'users' ? users : users.slice(0, 5)).map((u) => (
                      <UserRow
                        key={u._id}
                        person={u}
                        onFollowChange={(uid, isF) =>
                          setUsers((prev) =>
                            prev.map((x) => (x._id === uid ? { ...x, isFollowing: isF } : x))
                          )
                        }
                      />
                    ))}
                  </div>
                </section>
              )}

              {tab === 'users' && !loading && users.length === 0 && (
                <EmptyState>No se encontraron usuarios para «{q}».</EmptyState>
              )}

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
                        onClick={() => openArtistProfile(a)}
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
                          {formatFans(a.fans) || 'Ver perfil'}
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
            <EmptyState>Escribe un artista, álbum, subgénero o @usuario para explorar.</EmptyState>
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
