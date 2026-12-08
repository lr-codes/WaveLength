import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../services/api';
import NowPlayingWidget from '../spotify/NowPlayingWidget';
import SuggestionsBell from '../spotify/SuggestionsBell';

export default function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [q, setQ] = useState('');

  useEffect(() => {
    if (location.pathname === '/search') setQ(new URLSearchParams(location.search).get('q') || '');
  }, [location]);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <header className="header glass">
      <div className="header__inner container">
        <Link to="/" className="logo" id="nav-logo" aria-label="Wavelength, inicio">
          <span className="logo__mark" aria-hidden>
            <svg viewBox="0 0 32 32" width="26" height="26"><path d="M2 16c3 0 3-8 6-8s3 16 6 16 3-20 6-20 3 24 6 24 3-12 4-12" fill="none" stroke="url(#lg)" strokeWidth="2.6" strokeLinecap="round" /><defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stopColor="#f59e6b" /><stop offset="1" stopColor="#f472b6" /></linearGradient></defs></svg>
          </span>
          <span className="logo__text">Wavelength</span>
        </Link>

        <form className="search-box" onSubmit={onSearch} role="search">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            id="header-search"
            type="search"
            placeholder="Buscar álbumes o artistas…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Buscar"
          />
        </form>

        <nav className="nav">
          <NavLink
            to="/leaderboard"
            id="nav-leaderboard"
            className="btn btn--ghost btn--sm"
            onMouseEnter={() => {
              api.getCommunityLeaderboard('all').catch(() => undefined);
            }}
            onTouchStart={() => {
              api.getCommunityLeaderboard('all').catch(() => undefined);
            }}
          >
            🏆 Top
          </NavLink>
          {user ? (
            <>
              <NavLink
                to="/recommendations"
                id="nav-recommendations"
                className="btn btn--ghost btn--sm"
                onMouseEnter={() => {
                  api
                    .getPersonalizedRecommendations(user.username, {
                      spotifyConnected: Boolean(user.spotify?.connected),
                      watchlist: user.wantToListen,
                    })
                    .catch(() => undefined);
                }}
                onTouchStart={() => {
                  api
                    .getPersonalizedRecommendations(user.username, {
                      spotifyConnected: Boolean(user.spotify?.connected),
                      watchlist: user.wantToListen,
                    })
                    .catch(() => undefined);
                }}
              >
                ✨ Para ti
              </NavLink>
              <NowPlayingWidget />
              <SuggestionsBell />
              <NavLink to={`/u/${user.username}`} id="nav-profile" className="avatar-link" title="Mi perfil">
                {user.profilePicture ? <img src={user.profilePicture} alt="" className="avatar" /> : <span className="avatar avatar--letter">{user.username[0]?.toUpperCase()}</span>}
              </NavLink>
              <NavLink to="/settings" id="nav-settings" className="icon-btn" aria-label="Ajustes">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
              </NavLink>
              <button
                type="button"
                id="nav-logout"
                className="btn btn--ghost btn--sm"
                onClick={async () => {
                  await logout();
                  navigate('/login', { replace: true });
                }}
              >
                Salir
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login" id="nav-login" className="btn btn--ghost btn--sm">Entrar</NavLink>
              <NavLink to="/register" id="nav-register" className="btn btn--primary btn--sm">Crear cuenta</NavLink>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
