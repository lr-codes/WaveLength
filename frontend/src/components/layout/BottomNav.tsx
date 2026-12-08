import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLogModal } from '../../context/LogModalContext';
import { useNowPlaying } from '../../context/NowPlayingContext';
import { FALLBACK_COVER } from '../../utils/helpers';

const HALO_RADIUS = 30;
// Arco superior de 210° rodeando por fuera la parte superior del botón (de izquierda a derecha)
const HALO_ARC_PATH = 'M 7.02 43.76 A 30 30 0 1 1 64.98 43.76';
const HALO_ARC_LENGTH = (210 / 360) * 2 * Math.PI * HALO_RADIUS;

export default function BottomNav() {
  const { user } = useAuth();
  const { openLog, openListeningPicker } = useLogModal();
  const { np, pct, openSheet } = useNowPlaying();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const fabWrapRef = useRef<HTMLDivElement>(null);

  const isPlaying = Boolean(np && np.playing);
  const isPaused = Boolean(np && np.playing && np.isPaused);
  const haloOffset = HALO_ARC_LENGTH * (1 - pct / 100);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (fabWrapRef.current?.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleFabClick = () => {
    if (!user) {
      navigate('/login');
      return;
    }
    setMenuOpen((o) => !o);
  };

  const handleChooseSearchRate = () => {
    setMenuOpen(false);
    openLog({ mbid: null, title: '', artist: '' });
  };

  const handleChooseListeningNow = () => {
    setMenuOpen(false);
    openListeningPicker();
  };

  const handleOpenNowPlayingSheet = () => {
    setMenuOpen(false);
    openSheet(true);
  };

  const profilePath = user ? `/u/${user.username}` : '/login';

  return (
    <nav className="bottom-nav" aria-label="Navegación principal inferior">
      {/* 1. Inicio */}
      <NavLink
        to="/"
        end
        className={({ isActive }) => `bottom-nav__item ${isActive ? 'bottom-nav__item--active' : ''}`}
        id="nav-tab-home"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
        <span>Inicio</span>
      </NavLink>

      {/* 2. Buscar */}
      <NavLink
        to="/search"
        className={({ isActive }) => `bottom-nav__item ${isActive ? 'bottom-nav__item--active' : ''}`}
        id="nav-tab-search"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <span>Buscar</span>
      </NavLink>

      {/* 3. Centro: Botón ＋ con mini-menú Liquid Glass (en móvil muestra portada + halo de progreso cuando suena música) */}
      <div className="bottom-nav__fab-wrap" ref={fabWrapRef}>
        {menuOpen && (
          <div className="fab-menu" role="menu" aria-label="Acciones rápidas">
            {isPlaying && np && np.playing && (
              <button
                type="button"
                role="menuitem"
                id="fab-action-now-playing"
                className="fab-menu__item fab-menu__np"
                onClick={handleOpenNowPlayingSheet}
              >
                <span className="fab-menu__np-cover">
                  <img
                    src={np.album.coverImage || FALLBACK_COVER}
                    alt={np.album.title}
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_COVER;
                    }}
                  />
                  <span className={`eq ${isPaused ? 'eq--paused' : ''}`} aria-hidden>
                    <i />
                    <i />
                    <i />
                  </span>
                </span>
                <span className="fab-menu__text">
                  <span className="fab-menu__np-badge">
                    {isPaused ? 'En pausa · Spotify' : 'Sonando en Spotify'}
                  </span>
                  <strong>{np.track}</strong>
                  <small>{np.artist}</small>
                </span>
                <span className="fab-menu__np-chev" aria-hidden>›</span>
                <span className="fab-menu__np-progress" style={{ width: `${pct}%` }} />
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              id="fab-action-rate"
              className="fab-menu__item"
              onClick={handleChooseSearchRate}
            >
              <span className="fab-menu__icon fab-menu__icon--blue" aria-hidden>★</span>
              <span className="fab-menu__text">
                <strong>Buscar álbum / artista</strong>
                <small>Valorar o escribir reseña</small>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              id="fab-action-listening"
              className="fab-menu__item"
              onClick={handleChooseListeningNow}
            >
              <span className="fab-menu__icon fab-menu__icon--green" aria-hidden>🎧</span>
              <span className="fab-menu__text">
                <strong>Escuchando ahora</strong>
                <small>Fijar álbum en tu perfil</small>
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          className={`bottom-nav__fab ${menuOpen ? 'bottom-nav__fab--open' : ''} ${isPlaying ? 'bottom-nav__fab--playing' : ''} ${isPaused ? 'bottom-nav__fab--paused' : ''}`}
          onClick={handleFabClick}
          id="nav-tab-rate"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={
            isPlaying && np && np.playing
              ? `Sonando ${np.track} de ${np.artist}. Abrir acciones rápidas`
              : 'Abrir acciones rápidas'
          }
        >
          <span className="bottom-nav__fab-inner">
            <svg
              className="bottom-nav__fab-plus"
              viewBox="0 0 24 24"
              width="26"
              height="26"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>

            {isPlaying && np && np.playing && (
              <span className="bottom-nav__fab-np" aria-hidden="true">
                <svg className="bottom-nav__fab-halo" viewBox="0 0 72 72">
                  <defs>
                    <linearGradient id="fab-halo-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#1db954" />
                      <stop offset="100%" stopColor="#4ade80" />
                    </linearGradient>
                  </defs>
                  <path
                    className="bottom-nav__fab-halo-track"
                    d={HALO_ARC_PATH}
                  />
                  <path
                    className="bottom-nav__fab-halo-fill"
                    d={HALO_ARC_PATH}
                    strokeDasharray={HALO_ARC_LENGTH}
                    strokeDashoffset={haloOffset}
                  />
                </svg>
                <img
                  src={np.album.coverImage || FALLBACK_COVER}
                  alt=""
                  className="bottom-nav__fab-cover"
                  onError={(e) => {
                    e.currentTarget.src = FALLBACK_COVER;
                  }}
                />
                <span className="bottom-nav__fab-badge">
                  <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </span>
              </span>
            )}
          </span>
        </button>
      </div>

      {/* 4. Listas */}
      <NavLink
        to="/lists"
        className={({ isActive }) => `bottom-nav__item ${isActive ? 'bottom-nav__item--active' : ''}`}
        id="nav-tab-lists"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <line x1="3" y1="6" x2="3.01" y2="6" strokeWidth="3" />
          <line x1="3" y1="12" x2="3.01" y2="12" strokeWidth="3" />
          <line x1="3" y1="18" x2="3.01" y2="18" strokeWidth="3" />
        </svg>
        <span>Listas</span>
      </NavLink>

      {/* 5. Perfil */}
      <NavLink
        to={profilePath}
        className={({ isActive }) => `bottom-nav__item ${isActive ? 'bottom-nav__item--active' : ''}`}
        id="nav-tab-profile"
      >
        {user?.profilePicture ? (
          <img src={user.profilePicture} alt="" className="bottom-nav__avatar" />
        ) : (
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        )}
        <span>{user ? `@${user.username}` : 'Perfil'}</span>
      </NavLink>
    </nav>
  );
}
