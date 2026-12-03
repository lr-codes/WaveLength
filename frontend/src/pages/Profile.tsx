import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import EntryRow from '../components/music/EntryRow';
import AlbumCard from '../components/music/AlbumCard';
import RatingDistribution, { BarChart } from '../components/music/RatingDistribution';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import { EmptyState, SkeletonGrid, SkeletonRows } from '../components/common/Skeleton';
import { compressAvatarFile, FALLBACK_COVER } from '../utils/helpers';
import type { CustomList, LogEntry, SpotifyAlbum, SpotifyRange, User, UserStats } from '../types';

type Tab = 'diary' | 'albums' | 'lists' | 'watchlist' | 'stats' | 'spotify';
const PAGE = 30;
const RANGES: { v: SpotifyRange; label: string }[] = [
  { v: 'short_term', label: '4 semanas' },
  { v: 'medium_term', label: '6 meses' },
  { v: 'long_term', label: 'Siempre' },
];

export default function Profile() {
  const { username = '' } = useParams();
  const navigate = useNavigate();
  const { user: me, setUser, logout } = useAuth();
  const { openLog, version } = useLogModal();

  const [profile, setProfile] = useState<{ user: User; stats: UserStats } | null>(null);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [lists, setLists] = useState<CustomList[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<Tab>('diary');
  const [range, setRange] = useState<SpotifyRange>('medium_term');
  const [top, setTop] = useState<SpotifyAlbum[] | null>(null);
  const [saved, setSaved] = useState<SpotifyAlbum[] | null>(null);

  // Modal de edición rápida de perfil
  const [editing, setEditing] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editAvatar, setEditAvatar] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const isOwn = !!me && me.username.toLowerCase() === username.toLowerCase();
  const spotifyOn = isOwn && !!me?.spotify?.connected;

  useEffect(() => {
    document.title = `@${username} · Wavelength`;
    setError('');
    api
      .getUserProfile(username)
      .then(setProfile)
      .catch((e) => setError(api.errorMessage(e, 'Usuario no encontrado')));
  }, [username, version]);

  useEffect(() => {
    setEntries(null);
    setPage(1);
    api
      .getUserDiary(username, 1, PAGE)
      .then((r) => {
        setEntries(r.entries);
        setTotal(r.total);
      })
      .catch(() => setEntries([]));
  }, [username, version]);

  useEffect(() => {
    setLists(null);
    const loader = isOwn ? api.getMyLists() : api.getUserLists(username);
    loader.then(setLists).catch(() => setLists([]));
  }, [username, isOwn, version]);

  useEffect(() => {
    if (tab !== 'spotify' || !spotifyOn) return;
    setTop(null);
    api.getSpotifyTopAlbums(range).then(setTop).catch(() => setTop([]));
  }, [tab, range, spotifyOn]);

  useEffect(() => {
    if (tab !== 'spotify' || !spotifyOn || saved) return;
    api.getSpotifySaved().then(setSaved).catch(() => setSaved([]));
  }, [tab, spotifyOn, saved]);

  const openEditModal = () => {
    const u = profile?.user || me;
    setEditUsername(u?.username || username);
    setEditBio(u?.bio || '');
    setEditAvatar(u?.profilePicture || '');
    setEditError('');
    setEditing(true);
  };

  const handleAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setEditError('');
    try {
      const dataUrl = await compressAvatarFile(f);
      setEditAvatar(dataUrl);
    } catch (err) {
      setEditError(api.errorMessage(err));
    } finally {
      e.target.value = '';
    }
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    setEditError('');
    setSavingEdit(true);
    try {
      const updated = await api.updateMe({
        username: editUsername.trim(),
        bio: editBio.trim(),
        profilePicture: editAvatar.trim(),
      });
      setUser(updated);
      setProfile((prev) => (prev ? { ...prev, user: updated } : prev));
      setEditing(false);
      if (updated.username.toLowerCase() !== username.toLowerCase()) {
        navigate(`/u/${updated.username}`, { replace: true });
      }
    } catch (err) {
      setEditError(api.errorMessage(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const loadMore = async () => {
    const next = page + 1;
    const r = await api.getUserDiary(username, next, PAGE);
    setEntries((xs) => [...(xs || []), ...r.entries]);
    setPage(next);
  };

  const del = async (id: string) => {
    if (!confirm('¿Eliminar esta entrada del diario?')) return;
    await api.deleteEntry(id);
    setEntries((xs) => (xs || []).filter((e) => e._id !== id));
    setTotal((t) => Math.max(0, t - 1));
  };

  const removeWatch = async (mbid: string) => {
    await api.removeFromWatchlist(mbid);
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            user: {
              ...prev.user,
              wantToListen: (prev.user.wantToListen || []).filter((a) => a.mbid !== mbid),
            },
          }
        : prev
    );
  };

  const spotifyCard = (a: SpotifyAlbum, prefix: string) => (
    <AlbumCard
      key={`${prefix}-${a.spotifyId}`}
      id={`${prefix}-${a.spotifyId}`}
      mbid={a.mbid}
      title={a.title}
      artist={a.artist}
      coverImage={a.coverImage}
      onClick={
        a.mbid
          ? undefined
          : () => openLog({ mbid: null, title: a.title, artist: a.artist, coverImage: a.coverImage })
      }
    />
  );

  if (error) {
    return (
      <div className="container page">
        <EmptyState>{error}</EmptyState>
      </div>
    );
  }

  const u = profile?.user || (isOwn ? me : null);
  const displayUsername = u?.username || username;
  const stats = profile?.stats;
  const watchlist = u?.wantToListen || [];
  const uniqueAlbums = Array.from(new Map((entries || []).map((e) => [e.album?.mbid, e])).values()).filter(
    (e) => e.album
  );

  const tabs: Tab[] = ['diary', 'albums', 'lists', 'watchlist', 'stats', ...(spotifyOn ? (['spotify'] as Tab[]) : [])];
  const tabLabels: Record<Tab, string> = {
    diary: 'Diario',
    albums: 'Álbumes',
    lists: 'Listas',
    watchlist: 'Por escuchar',
    stats: 'Estadísticas',
    spotify: 'Spotify',
  };

  return (
    <div className="container page">
      <section className="profile-hero">
        {u?.profilePicture ? (
          <img src={u.profilePicture} alt={`Foto de @${displayUsername}`} className="avatar avatar--xl" />
        ) : (
          <span className="avatar avatar--xl avatar--letter">{displayUsername[0]?.toUpperCase()}</span>
        )}
        <div className="grow">
          <h1>@{displayUsername}</h1>
          {u?.bio ? (
            <p className="muted">{u.bio}</p>
          ) : (
            isOwn && <p className="muted small">Aún no has escrito tu bio. Pulsa «Editar perfil» para personalizar tu espacio.</p>
          )}
          {u?.spotify?.connected && (
            <span className="chip chip--spotify">
              ● Spotify{u.spotify.displayName ? ` · ${u.spotify.displayName}` : ''}
            </span>
          )}
          {isOwn && (
            <div className="profile-actions">
              <Button id="profile-edit-btn" size="sm" variant="subtle" onClick={openEditModal}>
                ✏️ Editar perfil
              </Button>
              <Link to="/settings" className="btn btn--ghost btn--sm">
                ⚙ Ajustes
              </Link>
              <Button id="profile-logout-btn" size="sm" variant="ghost" onClick={handleLogout}>
                Salir
              </Button>
            </div>
          )}
        </div>
        <div className="profile-stats">
          <div>
            <strong>{stats?.total ?? '–'}</strong>
            <span>escuchas</span>
          </div>
          <div>
            <strong>{stats?.avgRating != null ? stats.avgRating.toFixed(2) : '–'}</strong>
            <span>media</span>
          </div>
          <div>
            <strong>{lists ? lists.length : '–'}</strong>
            <span>listas</span>
          </div>
          <div>
            <strong>{watchlist.length}</strong>
            <span>pendientes</span>
          </div>
        </div>
      </section>

      <nav className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t}
            id={`profile-tab-${t}`}
            role="tab"
            aria-selected={tab === t}
            className={`tab ${tab === t ? 'tab--active' : ''}`}
            onClick={() => setTab(t)}
          >
            {tabLabels[t]}
          </button>
        ))}
      </nav>

      {tab === 'diary' &&
        (entries === null ? (
          <SkeletonRows />
        ) : entries.length === 0 ? (
          <EmptyState>
            <p>{isOwn ? 'Tu diario está vacío todavía.' : 'Este diario está vacío.'}</p>
            {isOwn && (
              <div className="mt">
                <Button onClick={() => openLog({ mbid: null, title: '', artist: '' })}>
                  ＋ Registrar mi primer álbum
                </Button>
              </div>
            )}
          </EmptyState>
        ) : (
          <div className="stack">
            {entries.map((e) => (
              <EntryRow
                key={e._id}
                entry={e}
                onEdit={
                  isOwn
                    ? (entry) =>
                        openLog({
                          mbid: entry.album.mbid,
                          title: entry.album.title,
                          artist: entry.album.artist,
                          coverImage: entry.album.coverImage,
                          editEntry: entry,
                        })
                    : undefined
                }
                onDelete={isOwn ? del : undefined}
              />
            ))}
            {entries.length < total && (
              <Button id="profile-load-more" variant="ghost" onClick={loadMore}>
                Cargar más
              </Button>
            )}
          </div>
        ))}

      {tab === 'albums' &&
        (entries === null ? (
          <SkeletonGrid />
        ) : uniqueAlbums.length === 0 ? (
          <EmptyState>Sin álbumes registrados todavía.</EmptyState>
        ) : (
          <div className="album-grid">
            {uniqueAlbums.map((e) => (
              <AlbumCard
                key={e.album.mbid}
                mbid={e.album.mbid}
                title={e.album.title}
                artist={e.album.artist}
                coverImage={e.album.coverImage}
                rating={e.rating}
              />
            ))}
          </div>
        ))}

      {tab === 'lists' &&
        (lists === null ? (
          <SkeletonGrid count={3} />
        ) : lists.length === 0 ? (
          <EmptyState>
            <p>{isOwn ? 'Todavía no has creado ninguna lista.' : 'Este usuario aún no tiene listas públicas.'}</p>
            {isOwn && (
              <div className="mt">
                <Link to="/lists" className="btn btn--primary">
                  ＋ Crear mi primera lista
                </Link>
              </div>
            )}
          </EmptyState>
        ) : (
          <div className="lists-grid">
            {lists.map((list) => (
              <Link key={list._id} to="/lists" className="card list-card" style={{ textDecoration: 'none' }}>
                <div className="list-card__covers">
                  {[0, 1, 2, 3].map((i) => {
                    const item = list.albums[i];
                    return item ? (
                      <img
                        key={i}
                        src={item.album.coverImage || FALLBACK_COVER}
                        alt=""
                        className="list-card__thumb"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_COVER;
                        }}
                      />
                    ) : (
                      <div key={i} className="list-card__thumb list-card__thumb--empty" />
                    );
                  })}
                </div>
                <div className="list-card__body">
                  <h3>{list.name}</h3>
                  {list.description && <p className="muted small">{list.description}</p>}
                  <p className="muted small mt-sm">
                    {list.albums.length} {list.albums.length === 1 ? 'álbum' : 'álbumes'}
                    {!list.isPublic && ' · Privada'}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ))}

      {tab === 'watchlist' &&
        (watchlist.length === 0 ? (
          <EmptyState>
            <p>{isOwn ? 'No tienes álbumes pendientes por escuchar.' : 'Sin álbumes en la lista de pendientes.'}</p>
            {isOwn && (
              <div className="mt">
                <Link to="/search" className="btn btn--ghost">
                  Explorar álbumes
                </Link>
              </div>
            )}
          </EmptyState>
        ) : (
          <div className="album-grid">
            {watchlist.map((a) => (
              <div key={a.mbid} className="watchlist-item">
                <AlbumCard
                  mbid={a.mbid}
                  title={a.title}
                  artist={a.artist}
                  coverImage={a.coverImage}
                  releaseDate={a.releaseDate}
                />
                {isOwn && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm btn--block mt-sm"
                    onClick={() => removeWatch(a.mbid)}
                  >
                    Quitar
                  </button>
                )}
              </div>
            ))}
          </div>
        ))}

      {tab === 'stats' && stats && (
        <div className="stats-grid">
          <div className="card glass">
            <p className="eyebrow">Valoración media</p>
            <p className="big-number gradient-text">{stats.avgRating != null ? stats.avgRating.toFixed(2) : '–'}</p>
            <p className="muted small">{stats.total} escuchas registradas</p>
          </div>
          <div className="card glass">
            <p className="eyebrow">Distribución de notas</p>
            <RatingDistribution distribution={stats.distribution || {}} height={130} />
          </div>
          <div className="card glass span-2">
            <p className="eyebrow">Escuchas por año</p>
            <BarChart data={stats.byYear || {}} />
          </div>
        </div>
      )}

      {tab === 'spotify' && spotifyOn && (
        <>
          <section className="section">
            <div className="section__head">
              <h2>Top álbumes</h2>
              <div className="segmented">
                {RANGES.map((r) => (
                  <button
                    key={r.v}
                    id={`top-range-${r.v}`}
                    className={range === r.v ? 'is-active' : ''}
                    onClick={() => setRange(r.v)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
            {top === null ? (
              <SkeletonGrid count={6} />
            ) : top.length === 0 ? (
              <EmptyState>Sin datos de Spotify.</EmptyState>
            ) : (
              <div className="album-grid">{top.map((a) => spotifyCard(a, 'top'))}</div>
            )}
          </section>
          <section className="section">
            <div className="section__head">
              <h2>Álbumes guardados</h2>
            </div>
            {saved === null ? (
              <SkeletonGrid count={6} />
            ) : saved.length === 0 ? (
              <EmptyState>No tienes álbumes guardados.</EmptyState>
            ) : (
              <div className="album-grid">{saved.map((a) => spotifyCard(a, 'saved'))}</div>
            )}
          </section>
        </>
      )}

      {/* Modal de edición rápida del perfil */}
      {editing && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setEditing(false)}>
          <form className="modal glass stack" onSubmit={saveEdit} role="dialog" aria-modal="true">
            <button type="button" className="modal__close" onClick={() => setEditing(false)} aria-label="Cerrar">
              ×
            </button>
            <div>
              <span className="eyebrow eyebrow--green">TU PERFIL</span>
              <h2>Editar perfil</h2>
            </div>

            <div className="avatar-upload">
              {editAvatar ? (
                <img src={editAvatar} alt="" className="avatar avatar--lg" />
              ) : (
                <span className="avatar avatar--lg avatar--letter">
                  {(editUsername || displayUsername)[0]?.toUpperCase()}
                </span>
              )}
              <div className="avatar-upload__controls">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={handleAvatarFile}
                />
                <div className="avatar-upload__btns">
                  <Button type="button" size="sm" variant="subtle" onClick={() => avatarInputRef.current?.click()}>
                    📷 Subir foto
                  </Button>
                  {editAvatar && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditAvatar('')}>
                      Quitar
                    </Button>
                  )}
                </div>
                <span className="muted small">Sube una foto desde tu móvil/PC o pega una URL abajo.</span>
              </div>
            </div>

            <Input
              id="edit-profile-username"
              label="Nombre de usuario"
              value={editUsername}
              onChange={(e) => setEditUsername(e.target.value)}
              required
              minLength={3}
              maxLength={30}
            />

            <Input
              id="edit-profile-avatar-url"
              label="URL de imagen (opcional)"
              value={editAvatar.startsWith('data:') ? '' : editAvatar}
              onChange={(e) => setEditAvatar(e.target.value)}
              placeholder="https://…"
            />

            <label className="field" htmlFor="edit-profile-bio">
              <span className="field__label">Bio ({editBio.length}/300)</span>
              <textarea
                id="edit-profile-bio"
                className="input"
                rows={3}
                maxLength={300}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="Tus géneros favoritos, artistas imprescindibles, qué escuchas últimamente…"
              />
            </label>

            {editError && <p className="error">{editError}</p>}

            <div className="modal__actions">
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={savingEdit}>
                Guardar cambios
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
