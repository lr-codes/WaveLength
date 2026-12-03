import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import * as api from '../services/api';
import { useAuth } from './AuthContext';
import { useLogModal } from './LogModalContext';
import { FALLBACK_COVER } from '../utils/helpers';
import Button from '../components/common/Button';
import type { Suggestion } from '../types';

interface SpotifySuggestionsCtx {
  suggestions: Suggestion[];
  busyId: string | null;
  refresh: () => Promise<void>;
  addToWatchlist: (s: Suggestion) => Promise<void>;
  rateNow: (s: Suggestion) => void;
  dismiss: (id: string) => Promise<void>;
}

const SpotifySuggestionsContext = createContext<SpotifySuggestionsCtx | null>(null);

const SEEN_KEY = 'wavelength_seen_spotify_popups';

function loadSeen(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SEEN_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function saveSeen(set: Set<string>) {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-40)));
  } catch {
    // ignore
  }
}

export function SpotifySuggestionsProvider({ children }: { children: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const { openLog } = useLogModal();
  const connected = !!user?.spotify?.connected;

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [popup, setPopup] = useState<Suggestion | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const seenRef = useRef<Set<string>>(loadSeen());

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(async () => {
    if (!connected) {
      setSuggestions([]);
      setPopup(null);
      return;
    }
    try {
      const list = await api.getSuggestions();
      setSuggestions(list);

      // Mostrar pop-up automáticamente con la sugerencia pendiente más reciente aún no mostrada en esta sesión
      const unseen = list.find((s) => !seenRef.current.has(s._id));
      if (unseen) {
        seenRef.current.add(unseen._id);
        saveSeen(seenRef.current);
        setPopup(unseen);
      }
    } catch {
      // Silencioso si Spotify está temporalmente no disponible
    }
  }, [connected]);

  useEffect(() => {
    if (!connected) {
      setSuggestions([]);
      setPopup(null);
      return;
    }
    refresh();
    const timer = window.setInterval(refresh, 90_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [connected, refresh]);

  const removeLocal = useCallback((id: string) => {
    setSuggestions((xs) => xs.filter((x) => x._id !== id));
    setPopup((curr) => (curr?._id === id ? null : curr));
  }, []);

  const addToWatchlist = useCallback(
    async (s: Suggestion) => {
      setBusyId(s._id);
      try {
        await api.addSuggestionToWatchlist(s._id);
        removeLocal(s._id);
        refreshUser().catch(() => undefined);
        showToast(`«${s.album.title}» añadido a Escuchar más tarde`);
      } catch (err) {
        showToast(api.errorMessage(err, 'No se pudo añadir a Escuchar más tarde'));
      } finally {
        setBusyId(null);
      }
    },
    [removeLocal, refreshUser, showToast]
  );

  const dismiss = useCallback(
    async (id: string) => {
      removeLocal(id);
      await api.dismissSuggestion(id).catch(() => undefined);
    },
    [removeLocal]
  );

  const rateNow = useCallback(
    (s: Suggestion) => {
      setPopup((curr) => (curr?._id === s._id ? null : curr));
      openLog(
        {
          mbid: s.album.mbid,
          title: s.album.title,
          artist: s.album.artist,
          coverImage: s.album.coverImage,
          suggestionId: s._id,
        },
        () => removeLocal(s._id)
      );
    },
    [openLog, removeLocal]
  );

  return (
    <SpotifySuggestionsContext.Provider
      value={{ suggestions, busyId, refresh, addToWatchlist, rateNow, dismiss }}
    >
      {children}

      {/* Pop-up automático al detectar >= 65% (70% ± 5%) de un álbum en Spotify */}
      {popup && (
        <div className="sp-popup glass" role="dialog" aria-live="polite" aria-label="Sugerencia de Spotify">
          <button
            type="button"
            className="sp-popup__close"
            onClick={() => dismiss(popup._id)}
            aria-label="Cerrar sugerencia"
          >
            ×
          </button>

          <div className="sp-popup__head">
            <img
              src={popup.album.coverImage || FALLBACK_COVER}
              alt={popup.album.title}
              className="sp-popup__cover"
              onError={(e) => {
                e.currentTarget.src = FALLBACK_COVER;
              }}
            />
            <div className="sp-popup__info">
              <span className="sp-popup__badge">
                ● Spotify · {Math.round(popup.percentListened)}% escuchado
                {popup.album.tracksPlayed && popup.album.totalTracks
                  ? ` (${popup.album.tracksPlayed}/${popup.album.totalTracks})`
                  : ''}
              </span>
              <h3 className="sp-popup__title">{popup.album.title}</h3>
              <p className="muted small">{popup.album.artist}</p>
            </div>
          </div>

          <p className="sp-popup__desc">
            Parece que casi has terminado este álbum. ¿Quieres guardarlo en <strong>Escuchar más tarde</strong>?
          </p>

          <div className="sp-popup__actions">
            <Button
              id="spotify-popup-watchlist"
              size="sm"
              loading={busyId === popup._id}
              onClick={() => addToWatchlist(popup)}
            >
              ⏱ Escuchar más tarde
            </Button>
            <Button id="spotify-popup-rate" size="sm" variant="subtle" onClick={() => rateNow(popup)}>
              ★ Valorar ahora
            </Button>
            <Button id="spotify-popup-dismiss" size="sm" variant="ghost" onClick={() => dismiss(popup._id)}>
              Ahora no
            </Button>
          </div>
        </div>
      )}

      {toast && (
        <div className="sp-toast glass" role="status">
          ✓ {toast}
        </div>
      )}
    </SpotifySuggestionsContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSpotifySuggestions() {
  const ctx = useContext(SpotifySuggestionsContext);
  if (!ctx) throw new Error('useSpotifySuggestions debe usarse dentro de SpotifySuggestionsProvider');
  return ctx;
}
