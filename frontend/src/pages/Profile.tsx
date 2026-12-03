import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import * as api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLogModal } from '../context/LogModalContext';
import EntryRow from '../components/music/EntryRow';
import AlbumCard from '../components/music/AlbumCard';
import RatingDistribution, { BarChart } from '../components/music/RatingDistribution';
import Button from '../components/common/Button';
import { EmptyState, SkeletonGrid, SkeletonRows } from '../components/common/Skeleton';
import type { LogEntry, SpotifyAlbum, SpotifyRange, User, UserStats } from '../types';

type Tab = 'diary' | 'albums' | 'stats' | 'spotify';
const PAGE = 30;
const RANGES: { v: SpotifyRange; label: string }[] = [
  { v: 'short_term', label: '4 semanas' },
  { v: 'medium_term', label: '6 meses' },
  { v: 'long_term', label: 'Siempre' },
];

export default function Profile() {
  const { username = '' } = useParams();
  const { user: me } = useAuth();
  const { openLog, version } = useLogModal();
  const [profile, setProfile] = useState<{ user: User; stats: UserStats } | null>(null);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<Tab>('diary');
  const [range, setRange] = useState<SpotifyRange>('medium_term');
  const [top, setTop] = useState<SpotifyAlbum[] | null>(null);
  const [saved, setSaved] = useState<SpotifyAlbum[] | null>(null);

  const isOwn = me?.username === username;
  const spotifyOn = isOwn && !!me?.spotify?.connected;

  useEffect(() => {
    document.title = `@${username} · Wavelength`;
    setError('');
    api.getUserProfile(username).then(setProfile).catch((e) => setError(api.errorMessage(e, 'Usuario no encontrado')));
  }, [username, version]);

  useEffect(() => {
    setEntries(null); setPage(1);
    api.getUserDiary(username, 1, PAGE).then((r) => { setEntries(r.entries); setTotal(r.total); }).catch(() => setEntries([]));
  }, [username, version]);

  useEffect(() => {
    if (tab !== 'spotify' || !spotifyOn) return;
    setTop(null);
    api.getSpotifyTopAlbums(range).then(setTop).catch(() => setTop([]));
  }, [tab, range, spotifyOn]);

  useEffect(() => {
    if (tab !== 'spotify' || !spotifyOn || saved) return;
    api.getSpotifySaved().then(setSaved).catch(() => setSaved([]));
  }, [tab, spotifyOn, saved]);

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
    setTotal((t) => t - 1);
  };

  const spotifyCard = (a: SpotifyAlbum, prefix: string) => (
    <AlbumCard
      key={`${prefix}-${a.spotifyId}`}
      id={`${prefix}-${a.spotifyId}`}
      mbid={a.mbid}
      title={a.title}
      artist={a.artist}
      coverImage={a.coverImage}
      onClick={a.mbid ? undefined : () => openLog({ mbid: null, title: a.title, artist: a.artist, coverImage: a.coverImage })}
    />
  );

  if (error) return <div className="container page"><EmptyState>{error}</EmptyState></div>;

  const u = profile?.user;
  const stats = profile?.stats;
  const uniqueAlbums = Array.from(new Map((entries || []).map((e) => [e.album?.mbid, e])).values()).filter((e) => e.album);

  return (
    <div className="container page">
      <section className="profile-hero">
        {u?.profilePicture ? <img src={u.profilePicture} alt="" className="avatar avatar--xl" /> : <span className="avatar avatar--xl avatar--letter">{username[0]?.toUpperCase()}</span>}
        <div className="grow">
          <h1>@{username}</h1>
          {u?.bio ? <p className="muted">{u.bio}</p> : isOwn && <p className="muted small">Añade una bio desde Ajustes.</p>}
          {u?.spotify?.connected && <span className="chip chip--spotify">● Spotify{u.spotify.displayName ? ` · ${u.spotify.displayName}` : ''}</span>}
        </div>
        <div className="profile-stats">
          <div><strong>{stats?.total ?? '–'}</strong><span>escuchas</span></div>
          <div><strong>{stats?.avgRating != null ? stats.avgRating.toFixed(2) : '–'}</strong><span>media</span></div>
          <div><strong>{stats ? Object.keys(stats.byYear || {}).length : '–'}</strong><span>años</span></div>
        </div>
      </section>

      <nav className="tabs" role="tablist">
        {(['diary', 'albums', 'stats', ...(spotifyOn ? ['spotify'] : [])] as Tab[]).map((t) => (
          <button key={t} id={`profile-tab-${t}`} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'tab--active' : ''}`} onClick={() => setTab(t)}>
            {{ diary: 'Diario', albums: 'Álbumes', stats: 'Estadísticas', spotify: 'Spotify' }[t]}
          </button>
        ))}
      </nav>

      {tab === 'diary' && (
        entries === null ? <SkeletonRows /> : entries.length === 0 ? <EmptyState>Este diario está vacío.</EmptyState> : (
          <div className="stack">
            {entries.map((e) => <EntryRow key={e._id} entry={e} onDelete={isOwn ? del : undefined} />)}
            {entries.length < total && <Button id="profile-load-more" variant="ghost" onClick={loadMore}>Cargar más</Button>}
          </div>
        )
      )}

      {tab === 'albums' && (
        entries === null ? <SkeletonGrid /> : uniqueAlbums.length === 0 ? <EmptyState>Sin álbumes todavía.</EmptyState> : (
          <div className="album-grid">
            {uniqueAlbums.map((e) => <AlbumCard key={e.album.mbid} mbid={e.album.mbid} title={e.album.title} artist={e.album.artist} coverImage={e.album.coverImage} rating={e.rating} />)}
          </div>
        )
      )}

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
                  <button key={r.v} id={`top-range-${r.v}`} className={range === r.v ? 'is-active' : ''} onClick={() => setRange(r.v)}>{r.label}</button>
                ))}
              </div>
            </div>
            {top === null ? <SkeletonGrid count={6} /> : top.length === 0 ? <EmptyState>Sin datos de Spotify.</EmptyState> : (
              <div className="album-grid">{top.map((a) => spotifyCard(a, 'top'))}</div>
            )}
          </section>
          <section className="section">
            <div className="section__head"><h2>Álbumes guardados</h2></div>
            {saved === null ? <SkeletonGrid count={6} /> : saved.length === 0 ? <EmptyState>No tienes álbumes guardados.</EmptyState> : (
              <div className="album-grid">{saved.map((a) => spotifyCard(a, 'saved'))}</div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
