import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import AlbumCard from '../components/music/AlbumCard';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import { EmptyState, SkeletonGrid } from '../components/common/Skeleton';
import { FALLBACK_COVER, priorityMeta, WATCHLIST_PRIORITIES } from '../utils/helpers';
import type { CustomList, SearchResult, WatchlistAlbum, WatchlistPriority } from '../types';

export default function Lists() {
  const { user, refreshUser } = useAuth();
  const { notifyChange, version } = useLogModal();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<'my' | 'community' | 'watchlist'>('my');
  const [myLists, setMyLists] = useState<CustomList[] | null>(null);
  const [communityLists, setCommunityLists] = useState<CustomList[] | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistAlbum[] | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<WatchlistPriority | 'all'>('all');
  const [activeList, setActiveList] = useState<CustomList | null>(null);

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [newListDesc, setNewListDesc] = useState('');
  const [newListPublic, setNewListPublic] = useState(true);
  const [creating, setCreating] = useState(false);
  const [togglingVisibility, setTogglingVisibility] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [albumSearchQuery, setAlbumSearchQuery] = useState('');
  const [albumMatches, setAlbumMatches] = useState<SearchResult[] | null>(null);
  const [addingAlbum, setAddingAlbum] = useState(false);

  const loadLists = useCallback(() => {
    if (user) {
      api.getMyLists().then(setMyLists).catch(() => setMyLists([]));
      api.getMe().then((u) => setWatchlist(u.wantToListen || [])).catch(() => setWatchlist([]));
    } else {
      setTab('community');
    }
    api.getCustomLists().then(setCommunityLists).catch(() => setCommunityLists([]));
  }, [user]);

  useEffect(() => {
    document.title = 'Listas · Wavelength';
    loadLists();
  }, [loadLists, version]);

  // Atajo desde long-press en el tab Listas (?create=1)
  useEffect(() => {
    if (searchParams.get('create') === '1' && user) {
      setShowCreateModal(true);
      const next = new URLSearchParams(searchParams);
      next.delete('create');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, user]);

  const sortedWatchlist = useMemo(() => {
    const raw = watchlist || [];
    return [...raw].sort((a, b) => {
      const pDiff = (b.priority ?? 2) - (a.priority ?? 2);
      if (pDiff !== 0) return pDiff;
      const tA = a.addedAt ? new Date(a.addedAt).getTime() : 0;
      const tB = b.addedAt ? new Date(b.addedAt).getTime() : 0;
      return tB - tA;
    });
  }, [watchlist]);

  const filteredWatchlist = useMemo(() => {
    if (priorityFilter === 'all') return sortedWatchlist;
    return sortedWatchlist.filter((a) => (a.priority ?? 2) === priorityFilter);
  }, [sortedWatchlist, priorityFilter]);

  const handleWatchPriority = async (mbid: string, nextPriority: WatchlistPriority) => {
    setWatchlist((prev) =>
      (prev || []).map((a) => (a.mbid === mbid ? { ...a, priority: nextPriority } : a))
    );
    try {
      await api.updateWatchlistPriority(mbid, nextPriority);
      await refreshUser().catch(() => undefined);
      notifyChange(`Prioridad actualizada a ${priorityMeta(nextPriority).label}`);
    } catch (err) {
      alert(api.errorMessage(err));
      loadLists();
    }
  };

  const handleRemoveWatch = async (mbid: string) => {
    try {
      await api.removeFromWatchlist(mbid);
      setWatchlist((prev) => (prev || []).filter((a) => a.mbid !== mbid));
      await refreshUser().catch(() => undefined);
    } catch (err) {
      alert(api.errorMessage(err));
    }
  };

  // Live album search for adding to a list
  useEffect(() => {
    if (!showAddModal) return;
    const q = albumSearchQuery.trim();
    const t = window.setTimeout(() => {
      api.searchAlbums(q)
        .then((r) => setAlbumMatches(r.slice(0, 16)))
        .catch(() => setAlbumMatches([]));
    }, q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [albumSearchQuery, showAddModal]);

  const handleCreateList = async (e: FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    setCreating(true);
    try {
      const created = await api.createCustomList({
        name: newListName.trim(),
        description: newListDesc.trim(),
        isPublic: newListPublic,
      });
      setMyLists((prev) => [created, ...(prev || [])]);
      if (created.isPublic) {
        setCommunityLists((prev) => (prev ? [created, ...prev] : prev));
      }
      setShowCreateModal(false);
      setNewListName('');
      setNewListDesc('');
      setNewListPublic(true);
      setActiveList(created);
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleVisibility = async () => {
    if (!activeList || togglingVisibility) return;
    const nextPublic = !activeList.isPublic;
    setTogglingVisibility(true);
    try {
      const updated = await api.updateCustomList(activeList._id, { isPublic: nextPublic });
      setActiveList(updated);
      setMyLists((prev) => (prev || []).map((l) => (l._id === updated._id ? updated : l)));
      setCommunityLists((prev) => {
        if (!prev) return prev;
        if (nextPublic) {
          return prev.some((l) => l._id === updated._id)
            ? prev.map((l) => (l._id === updated._id ? updated : l))
            : [updated, ...prev];
        }
        return prev.filter((l) => l._id !== updated._id);
      });
      notifyChange(nextPublic ? 'Lista cambiada a pública' : 'Lista cambiada a privada');
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setTogglingVisibility(false);
    }
  };

  const handleAddAlbum = async (m: SearchResult) => {
    if (!activeList) return;
    setAddingAlbum(true);
    try {
      const updated = await api.addAlbumToList(activeList._id, { mbid: m.mbid });
      setActiveList(updated);
      setMyLists((prev) => (prev || []).map((l) => (l._id === updated._id ? updated : l)));
      setShowAddModal(false);
      setAlbumSearchQuery('');
    } catch (err) {
      alert(api.errorMessage(err));
    } finally {
      setAddingAlbum(false);
    }
  };

  const handleRemoveAlbum = async (albumId: string) => {
    if (!activeList || !confirm('¿Eliminar este álbum de la lista?')) return;
    try {
      const updated = await api.removeAlbumFromList(activeList._id, albumId);
      setActiveList(updated);
      setMyLists((prev) => (prev || []).map((l) => (l._id === updated._id ? updated : l)));
    } catch (err) {
      alert(api.errorMessage(err));
    }
  };

  const handleDeleteList = async (listId: string) => {
    if (!confirm('¿Seguro que quieres borrar esta lista por completo?')) return;
    try {
      await api.deleteCustomList(listId);
      setMyLists((prev) => (prev || []).filter((l) => l._id !== listId));
      if (activeList?._id === listId) setActiveList(null);
    } catch (err) {
      alert(api.errorMessage(err));
    }
  };

  // If viewing a single custom list
  if (activeList) {
    const isOwner = user && (typeof activeList.user === 'string' ? activeList.user === user._id : activeList.user?._id === user._id);
    const creatorName = typeof activeList.user === 'string' ? user?.username : activeList.user?.username;

    return (
      <div className="container page">
        <button type="button" className="btn btn--ghost btn--sm mb-md" onClick={() => setActiveList(null)}>
          ← Volver a todas las listas
        </button>

        <div className="list-hero card">
          <div className="section__head">
            <div>
              <span className="section__label">
                LISTA PERSONALIZADA · {activeList.isPublic ? '🌐 PÚBLICA' : '🔒 PRIVADA'}
              </span>
              <h1 className="page-title">{activeList.name}</h1>
              <p className="muted small">
                Por @{creatorName || 'usuario'} · {activeList.albums.length} álbumes
                {!activeList.isPublic ? ' · Solo visible para ti' : ''}
              </p>
            </div>
            <div className="list-hero__actions">
              {isOwner && (
                <>
                  <Button
                    id="list-visibility-btn"
                    variant="subtle"
                    loading={togglingVisibility}
                    onClick={handleToggleVisibility}
                  >
                    {activeList.isPublic ? '🔒 Hacer privada' : '🌐 Hacer pública'}
                  </Button>
                  <Button onClick={() => setShowAddModal(true)}>
                    ＋ Añadir álbum
                  </Button>
                  <Button variant="danger" onClick={() => handleDeleteList(activeList._id)}>
                    Eliminar lista
                  </Button>
                </>
              )}
            </div>
          </div>
          {activeList.description && <p className="list-description">{activeList.description}</p>}
        </div>

        {activeList.albums.length === 0 ? (
          <EmptyState>
            <p>Esta lista está vacía.</p>
            {isOwner && (
              <div className="mt-sm">
                <Button onClick={() => setShowAddModal(true)}>＋ Añadir primer álbum</Button>
              </div>
            )}
          </EmptyState>
        ) : (
          <div className="album-grid">
            {activeList.albums.map((item, idx) => (
              <div key={`${item.album._id}-${idx}`} className="list-album-item">
                <AlbumCard
                  mbid={item.album.mbid}
                  title={item.album.title}
                  artist={item.album.artist}
                  coverImage={item.album.coverImage}
                  releaseDate={item.album.releaseDate}
                  badge={`#${idx + 1}`}
                />
                {isOwner && (
                  <button
                    type="button"
                    className="list-album-item__remove"
                    title="Eliminar de la lista"
                    onClick={() => handleRemoveAlbum(String(item.album._id))}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Modal Add Album to List */}
        {showAddModal && (
          <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowAddModal(false)}>
            <div className="modal glass" role="dialog" aria-modal="true">
              <button type="button" className="modal__close" onClick={() => setShowAddModal(false)}>×</button>
              <h2 className="mb-sm">Añadir álbum a «{activeList.name}»</h2>
              <p className="muted small mb-md">Busca cualquier álbum o artista en el catálogo global:</p>
              <input
                type="search"
                className="input"
                autoFocus
                placeholder="Ej: Pink Floyd, Kendrick Lamar, R&B, Funk…"
                value={albumSearchQuery}
                onChange={(e) => setAlbumSearchQuery(e.target.value)}
              />
              <div className="match-list mt-sm">
                {albumMatches === null ? (
                  <p className="muted small">Buscando...</p>
                ) : albumMatches.length === 0 ? (
                  <p className="muted small">No se encontraron álbumes.</p>
                ) : (
                  albumMatches.map((m) => (
                    <button
                      type="button"
                      key={m.mbid}
                      className="match"
                      disabled={addingAlbum}
                      onClick={() => handleAddAlbum(m)}
                    >
                      <img src={m.coverImage || FALLBACK_COVER} alt="" onError={(e) => { e.currentTarget.src = FALLBACK_COVER; }} />
                      <span>
                        <strong>{m.title}</strong>
                        <small>{m.artist} {m.releaseDate ? `· ${m.releaseDate.slice(0, 4)}` : ''}</small>
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="container page">
      <div className="section__head">
        <div>
          <span className="section__label">LISTAS Y COLECCIONES</span>
          <h1 className="page-title">Listas de Álbumes</h1>
        </div>
        {user && (
          <Button id="btn-create-list" onClick={() => setShowCreateModal(true)}>
            ＋ Crear nueva lista
          </Button>
        )}
      </div>

      <nav className="tabs" role="tablist">
        {user && (
          <button
            type="button"
            className={`tab ${tab === 'my' ? 'tab--active' : ''}`}
            onClick={() => setTab('my')}
          >
            Mis Listas ({myLists?.length ?? '…'})
          </button>
        )}
        <button
          type="button"
          className={`tab ${tab === 'community' ? 'tab--active' : ''}`}
          onClick={() => setTab('community')}
        >
          Explorar de la Comunidad
        </button>
        {user && (
          <button
            type="button"
            className={`tab ${tab === 'watchlist' ? 'tab--active' : ''}`}
            onClick={() => setTab('watchlist')}
          >
            ⏱ Por escuchar ({watchlist?.length ?? '…'})
          </button>
        )}
      </nav>

      {/* 1. Mis Listas */}
      {tab === 'my' && (
        <section className="section">
          {!myLists ? (
            <SkeletonGrid count={6} />
          ) : myLists.length === 0 ? (
            <EmptyState>
              <p>Aún no has creado ninguna lista.</p>
              <p className="small muted">Crea tu primera lista temática (ej: "Mis álbumes de R&B favoritos", "Ranking Radiohead").</p>
              <div className="mt-sm">
                <Button onClick={() => setShowCreateModal(true)}>＋ Crear mi primera lista</Button>
              </div>
            </EmptyState>
          ) : (
            <div className="lists-grid">
              {myLists.map((l) => (
                <div key={l._id} className="list-card card" onClick={() => setActiveList(l)}>
                  <div className="list-card__covers">
                    {l.albums.slice(0, 4).map((item, i) => (
                      <img key={i} src={item.album?.coverImage || FALLBACK_COVER} alt="" />
                    ))}
                    {l.albums.length === 0 && <div className="list-card__empty-cover">Sin discos</div>}
                  </div>
                  <div className="list-card__info">
                    <div className="list-card__title-row">
                      <h3>{l.name}</h3>
                      <span className={`list-visibility-badge ${l.isPublic ? 'is-public' : 'is-private'}`}>
                        {l.isPublic ? '🌐 Pública' : '🔒 Privada'}
                      </span>
                    </div>
                    <p className="muted small">{l.albums.length} álbumes</p>
                    {l.description && <p className="list-card__desc">{l.description}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 2. Listas de la Comunidad */}
      {tab === 'community' && (
        <section className="section">
          {!communityLists ? (
            <SkeletonGrid count={6} />
          ) : communityLists.length === 0 ? (
            <EmptyState>
              <p>No hay listas públicas todavía.</p>
              <p className="small muted">¡Sé el primero en compartir una lista con la comunidad!</p>
            </EmptyState>
          ) : (
            <div className="lists-grid">
              {communityLists.map((l) => {
                const author = typeof l.user === 'string' ? '' : l.user?.username;
                return (
                  <div key={l._id} className="list-card card" onClick={() => setActiveList(l)}>
                    <div className="list-card__covers">
                      {l.albums.slice(0, 4).map((item, i) => (
                        <img key={i} src={item.album?.coverImage || FALLBACK_COVER} alt="" />
                      ))}
                      {l.albums.length === 0 && <div className="list-card__empty-cover">Sin discos</div>}
                    </div>
                    <div className="list-card__info">
                      <h3>{l.name}</h3>
                      <p className="muted small">Por @{author || 'usuario'} · {l.albums.length} álbumes</p>
                      {l.description && <p className="list-card__desc">{l.description}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 3. Watchlist */}
      {tab === 'watchlist' && (
        <section className="section">
          {!watchlist || watchlist.length === 0 ? (
            <EmptyState>
              <p>Tu lista «Por escuchar» está vacía.</p>
              <p className="small muted">Mantén pulsado cualquier álbum o usa el botón de reloj en su ficha para guardarlo aquí con prioridad.</p>
              <div className="mt-sm">
                <Link to="/search" className="btn btn--primary btn--sm">Explorar álbumes</Link>
              </div>
            </EmptyState>
          ) : (
            <>
              <div className="watchlist-toolbar">
                <div className="watchlist-toolbar__pills" role="group" aria-label="Filtrar por prioridad">
                  <button
                    type="button"
                    className={`chip chip--xs chip--toggle ${priorityFilter === 'all' ? 'chip--on' : ''}`}
                    onClick={() => setPriorityFilter('all')}
                  >
                    Todas ({sortedWatchlist.length})
                  </button>
                  {WATCHLIST_PRIORITIES.map((p) => {
                    const count = sortedWatchlist.filter((a) => (a.priority ?? 2) === p.value).length;
                    return (
                      <button
                        key={p.value}
                        type="button"
                        className={`chip chip--xs chip--toggle ${priorityFilter === p.value ? 'chip--on' : ''}`}
                        onClick={() => setPriorityFilter(p.value)}
                      >
                        {p.label} ({count})
                      </button>
                    );
                  })}
                </div>
                <span className="muted small">Ordenado por prioridad (mayor primero)</span>
              </div>

              {filteredWatchlist.length === 0 ? (
                <EmptyState>No hay álbumes con esa prioridad.</EmptyState>
              ) : (
                <div className="album-grid">
                  {filteredWatchlist.map((a) => {
                    const prio = (a.priority ?? 2) as WatchlistPriority;
                    const meta = priorityMeta(prio);
                    return (
                      <div key={a.mbid} className="watchlist-item">
                        <AlbumCard
                          mbid={a.mbid}
                          title={a.title}
                          artist={a.artist}
                          coverImage={a.coverImage}
                          releaseDate={a.releaseDate}
                          badge={prio >= 3 ? meta.label : undefined}
                        />
                        <div className="watchlist-item__controls">
                          <select
                            aria-label={`Prioridad para ${a.title}`}
                            className={`input input--compact watchlist-select watchlist-select--p${prio}`}
                            value={prio}
                            onChange={(e) =>
                              handleWatchPriority(a.mbid, Number(e.target.value) as WatchlistPriority)
                            }
                          >
                            {WATCHLIST_PRIORITIES.map((p) => (
                              <option key={p.value} value={p.value}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => handleRemoveWatch(a.mbid)}
                            title="Quitar de Por escuchar"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Modal: Crear Nueva Lista */}
      {showCreateModal && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowCreateModal(false)}>
          <form className="modal glass" onSubmit={handleCreateList} role="dialog" aria-modal="true">
            <button type="button" className="modal__close" onClick={() => setShowCreateModal(false)}>×</button>
            <span className="eyebrow eyebrow--green">NUEVA COLECCIÓN</span>
            <h2 className="mb-sm">Crear Lista Personalizada</h2>
            <Input
              id="new-list-name"
              label="Nombre de la lista"
              placeholder="Ej: Álbumes de R&B favoritos, Ranking David Bowie…"
              required
              autoFocus
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
            />
            <label className="field" htmlFor="new-list-desc">
              <span className="field__label">Descripción (opcional)</span>
              <textarea
                id="new-list-desc"
                className="input"
                rows={3}
                placeholder="Explica de qué trata tu lista…"
                value={newListDesc}
                onChange={(e) => setNewListDesc(e.target.value)}
              />
            </label>
            <div className="field">
              <span className="field__label">Visibilidad de la lista</span>
              <div className="list-visibility-picker" role="radiogroup" aria-label="Visibilidad de la lista">
                <button
                  type="button"
                  role="radio"
                  aria-checked={newListPublic}
                  className={`chip chip--toggle ${newListPublic ? 'chip--on' : ''}`}
                  onClick={() => setNewListPublic(true)}
                >
                  🌐 Pública (visible para todos)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!newListPublic}
                  className={`chip chip--toggle ${!newListPublic ? 'chip--on' : ''}`}
                  onClick={() => setNewListPublic(false)}
                >
                  🔒 Privada (solo tú)
                </button>
              </div>
            </div>
            <div className="modal__actions">
              <Button type="button" variant="ghost" onClick={() => setShowCreateModal(false)}>Cancelar</Button>
              <Button type="submit" loading={creating}>Crear Lista</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
