import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useSpotifySuggestions } from '../../context/SpotifySuggestionsContext';
import { FALLBACK_COVER } from '../../utils/helpers';

/** Campana de sugerencias de Spotify (sincronizada con el pop-up automático del 70% ± 5%). */
export default function SuggestionsBell() {
  const { user } = useAuth();
  const { suggestions, busyId, addToWatchlist, rateNow, dismiss } = useSpotifySuggestions();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const connected = !!user?.spotify?.connected;

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  if (!connected) return null;

  return (
    <div className="bell" ref={ref}>
      <button
        type="button"
        id="suggestions-bell"
        className="icon-btn"
        aria-label="Sugerencias de Spotify"
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {suggestions.length > 0 && <span className="bell__dot">{suggestions.length}</span>}
      </button>
      {open && (
        <div className="dropdown glass">
          <p className="eyebrow">Detectado en Spotify (≥ 65%)</p>
          {suggestions.length === 0 && (
            <p className="muted small">
              Nada pendiente. Cuando escuches en torno al 70% de un álbum en Spotify aparecerá aquí y en un aviso rápido.
            </p>
          )}
          {suggestions.map((s) => (
            <div key={s._id} className="suggestion">
              <img src={s.album.coverImage || FALLBACK_COVER} alt="" />
              <div>
                <p>
                  Has escuchado el <strong>{Math.round(s.percentListened)}%</strong> de{' '}
                  <strong>{s.album.title}</strong> <span className="muted">· {s.album.artist}</span>
                </p>
                <div className="suggestion__actions">
                  <button
                    type="button"
                    id={`suggestion-watchlist-${s._id}`}
                    className="btn btn--primary btn--sm"
                    disabled={busyId === s._id}
                    onClick={() => {
                      addToWatchlist(s);
                    }}
                  >
                    ⏱ Escuchar más tarde
                  </button>
                  <button
                    type="button"
                    id={`suggestion-accept-${s._id}`}
                    className="btn btn--subtle btn--sm"
                    onClick={() => {
                      setOpen(false);
                      rateNow(s);
                    }}
                  >
                    ★ Valorar
                  </button>
                  <button
                    type="button"
                    id={`suggestion-dismiss-${s._id}`}
                    className="btn btn--ghost btn--sm"
                    onClick={() => dismiss(s._id)}
                  >
                    Descartar
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
