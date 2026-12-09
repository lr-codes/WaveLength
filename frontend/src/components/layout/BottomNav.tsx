import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLogModal } from '../../context/LogModalContext';
import { useNowPlaying } from '../../context/NowPlayingContext';
import { useLongPress } from '../../hooks/useLongPress';
import { FALLBACK_COVER } from '../../utils/helpers';

export default function BottomNav() {
  const { user } = useAuth();
  const { openLog, openListeningPicker } = useLogModal();
  const { np, openSheet } = useNowPlaying();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const fabWrapRef = useRef<HTMLDivElement>(null);
  const profileWrapRef = useRef<HTMLDivElement>(null);
  const profileMenuOpenedAtRef = useRef(0);

  const isPlaying = Boolean(np && np.playing);
  const isPaused = Boolean(np && np.playing && np.isPaused);

  useEffect(() => {
    if (!menuOpen && !profileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuOpen && !fabWrapRef.current?.contains(target)) {
        setMenuOpen(false);
      }
      if (
        profileMenuOpen &&
        Date.now() - profileMenuOpenedAtRef.current > 350 &&
        !profileWrapRef.current?.contains(target)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, profileMenuOpen]);

  // Long-press en FAB central (+ / vinilo): abrir valoración directa de lo que suena o buscador rápido
  const fabLongPress = useLongPress(() => {
    setMenuOpen(false);
    setProfileMenuOpen(false);
    if (!user) {
      navigate('/login');
      return;
    }
    if (isPlaying && np && np.playing) {
      openLog({
        mbid: np.album.mbid,
        title: np.album.title,
        artist: np.album.artist,
        coverImage: np.album.coverImage,
      });
    } else {
      openLog({ mbid: null, title: '', artist: '' });
    }
  });

  // Long-press en tab Listas: ir directo a crear nueva lista
  const listsLongPress = useLongPress(() => {
    setMenuOpen(false);
    setProfileMenuOpen(false);
    if (!user) {
      navigate('/login');
      return;
    }
    navigate('/lists?create=1');
  });

  // Long-press en tab Perfil: desplegar saltos rápidos (Diario, Por escuchar, Estadísticas, Ajustes)
  const profileLongPress = useLongPress(
    () => {
      setMenuOpen(false);
      if (!user) {
        navigate('/login');
        return;
      }
      profileMenuOpenedAtRef.current = Date.now();
      setProfileMenuOpen(true);
    },
    { disabled: !user }
  );

  const handleFabClick = (e: React.MouseEvent) => {
    if (fabLongPress.consumeClick(e)) return;
    setProfileMenuOpen(false);
    if (!user) {
      navigate('/login');
      return;
    }
    if (!menuOpen) {
      setMenuOpen(true);
      return;
    }
    // 2º toque en el vinilo elevado: abre el widget del álbum que suena encima
    if (isPlaying) {
      setMenuOpen(false);
      openSheet(true);
      return;
    }
    setMenuOpen(false);
  };

  const handleChooseSearchRate = () => {
    setMenuOpen(false);
    openLog({ mbid: null, title: '', artist: '' });
  };

  const handleChooseListeningNow = () => {
    setMenuOpen(false);
    openListeningPicker();
  };

  const jumpProfile = (to: string) => {
    setProfileMenuOpen(false);
    navigate(to);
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

      {/* 3. Centro: Botón ＋ / Vinilo (mantener pulsado = valorar directo lo que suena o buscar) */}
      <div className="bottom-nav__fab-wrap" ref={fabWrapRef}>
        {menuOpen && (
          <div className="fab-radial" role="menu" aria-label="Acciones rápidas">
            <button
              type="button"
              role="menuitem"
              id="fab-action-rate"
              className="fab-radial__btn fab-radial__btn--left"
              onClick={handleChooseSearchRate}
              title="Buscar álbum o artista para valorar o reseñar"
            >
              <span className="fab-radial__icon fab-radial__icon--blue" aria-hidden>★</span>
              <span className="fab-radial__label">Valorar</span>
            </button>

            <button
              type="button"
              role="menuitem"
              id="fab-action-listening"
              className="fab-radial__btn fab-radial__btn--right"
              onClick={handleChooseListeningNow}
              title="Cambiar el álbum que estás escuchando ahora"
            >
              <span className="fab-radial__icon fab-radial__icon--green" aria-hidden>🎧</span>
              <span className="fab-radial__label">Escuchando</span>
            </button>
          </div>
        )}

        <button
          type="button"
          className={`bottom-nav__fab ${menuOpen ? 'bottom-nav__fab--open' : ''} ${isPlaying ? 'bottom-nav__fab--playing' : ''} ${isPaused ? 'bottom-nav__fab--paused' : ''} ${fabLongPress.pressing ? 'is-pressing' : ''}`}
          onClick={handleFabClick}
          {...fabLongPress.handlers}
          id="nav-tab-rate"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={
            isPlaying && np && np.playing
              ? menuOpen
                ? `Ver widget de ${np.album.title}`
                : `Sonando ${np.track} de ${np.artist}. Abrir acciones rápidas o mantener pulsado para valorar`
              : menuOpen
                ? 'Cerrar acciones rápidas'
                : 'Abrir acciones rápidas o mantener pulsado para valorar'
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
                <span className="bottom-nav__fab-vinyl" />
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

      {/* 4. Listas (mantener pulsado = crear nueva lista) */}
      <NavLink
        to="/lists"
        className={({ isActive }) =>
          `bottom-nav__item ${isActive ? 'bottom-nav__item--active' : ''} ${listsLongPress.pressing ? 'is-pressing' : ''}`
        }
        id="nav-tab-lists"
        {...listsLongPress.handlers}
        onClick={(e) => {
          if (listsLongPress.consumeClick(e)) return;
          setProfileMenuOpen(false);
        }}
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

      {/* 5. Perfil (mantener pulsado = menú rápido de secciones) */}
      <div className="bottom-nav__profile-wrap" ref={profileWrapRef}>
        {profileMenuOpen && user && (
          <div className="bottom-nav__quick-menu" role="menu" aria-label="Accesos rápidos de perfil">
            <button
              type="button"
              role="menuitem"
              className="bottom-nav__quick-item"
              onClick={() => jumpProfile(`/u/${user.username}?tab=diary`)}
            >
              <span aria-hidden>📅</span>
              <span>Diario</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="bottom-nav__quick-item"
              onClick={() => jumpProfile(`/u/${user.username}?tab=watchlist`)}
            >
              <span aria-hidden>⏱</span>
              <span>Por escuchar</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="bottom-nav__quick-item"
              onClick={() => jumpProfile(`/u/${user.username}?tab=stats`)}
            >
              <span aria-hidden>📊</span>
              <span>Estadísticas</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="bottom-nav__quick-item"
              onClick={() => jumpProfile('/settings')}
            >
              <span aria-hidden>⚙</span>
              <span>Ajustes</span>
            </button>
          </div>
        )}

        <NavLink
          to={profilePath}
          className={({ isActive }) =>
            `bottom-nav__item ${isActive ? 'bottom-nav__item--active' : ''} ${profileLongPress.pressing ? 'is-pressing' : ''}`
          }
          id="nav-tab-profile"
          {...profileLongPress.handlers}
          onClick={(e) => {
            if (profileLongPress.consumeClick(e)) return;
            setProfileMenuOpen(false);
          }}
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
      </div>
    </nav>
  );
}
