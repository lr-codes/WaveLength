import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLogModal } from '../../context/LogModalContext';

export default function BottomNav() {
  const { user } = useAuth();
  const { openLog, openListeningPicker } = useLogModal();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const fabWrapRef = useRef<HTMLDivElement>(null);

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

      {/* 3. Centro: Botón ＋ con mini-menú Liquid Glass (Valorar/buscar álbum o Escuchando ahora) */}
      <div className="bottom-nav__fab-wrap" ref={fabWrapRef}>
        {menuOpen && (
          <div className="fab-menu" role="menu" aria-label="Acciones rápidas">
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
          className={`bottom-nav__fab ${menuOpen ? 'bottom-nav__fab--open' : ''}`}
          onClick={handleFabClick}
          id="nav-tab-rate"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label="Abrir acciones rápidas"
        >
          <span className="bottom-nav__fab-inner">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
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
