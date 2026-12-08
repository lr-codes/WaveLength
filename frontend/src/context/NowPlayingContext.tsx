import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import * as api from '../services/api';
import { useAuth } from './AuthContext';
import type { NowPlaying } from '../types';

interface NowPlayingCtx {
  np: NowPlaying | null;
  liveProgress: number;
  pct: number;
  refresh: () => Promise<NowPlaying | null>;
  setFastPolling: (fast: boolean) => void;
  sheetOpen: boolean;
  openSheet: (fromBottom?: boolean) => void;
  closeSheet: () => void;
  sheetFromBottom: boolean;
}

const NowPlayingContext = createContext<NowPlayingCtx | null>(null);

export function NowPlayingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const connected = !!user?.spotify?.connected;

  const [np, setNp] = useState<NowPlaying | null>(null);
  const [liveProgress, setLiveProgress] = useState(0);
  const [disabled, setDisabled] = useState(false);
  const [fastPolling, setFastPolling] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetFromBottom, setSheetFromBottom] = useState(false);

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  // Reset disabled state if user reconnects Spotify or switches account
  useEffect(() => {
    setDisabled(false);
  }, [user?._id, connected]);

  const refresh = useCallback(async (): Promise<NowPlaying | null> => {
    if (!connected || disabledRef.current) return null;
    try {
      const d = await api.getNowPlaying();
      setNp(d);
      if (d.playing) setLiveProgress(d.progressMs);
      return d;
    } catch (err) {
      setNp(null);
      const s = api.errorStatus(err);
      if (s === 503 || s === 400 || s === 401 || s === 403) setDisabled(true);
      return null;
    }
  }, [connected]);

  // Polling de Spotify (cada 8s mientras el pop-up está abierto, cada 15s cerrado) + al volver a la app
  useEffect(() => {
    if (!connected || disabled) {
      setNp(null);
      return;
    }
    refresh();
    const t = window.setInterval(refresh, fastPolling || sheetOpen ? 8_000 : 15_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [connected, disabled, fastPolling, sheetOpen, refresh]);

  // Avance suave segundo a segundo de la barra/halo de progreso
  useEffect(() => {
    if (!np || !np.playing || np.isPaused) return;
    const t = window.setInterval(() => {
      setLiveProgress((p) => Math.min(np.durationMs || p, p + 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, [np]);

  // Cerrar sheet si deja de sonar música
  useEffect(() => {
    if (!np || !np.playing) {
      setSheetOpen(false);
    }
  }, [np]);

  const openSheet = useCallback(
    (fromBottom = false) => {
      setSheetFromBottom(fromBottom);
      setSheetOpen(true);
      refresh();
    },
    [refresh]
  );

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
  }, []);

  const pct =
    np && np.playing && np.durationMs
      ? Math.min(100, Math.max(0, (liveProgress / np.durationMs) * 100))
      : 0;

  return (
    <NowPlayingContext.Provider
      value={{
        np,
        liveProgress,
        pct,
        refresh,
        setFastPolling,
        sheetOpen,
        openSheet,
        closeSheet,
        sheetFromBottom,
      }}
    >
      {children}
    </NowPlayingContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useNowPlaying() {
  const ctx = useContext(NowPlayingContext);
  if (!ctx) throw new Error('useNowPlaying debe usarse dentro de NowPlayingProvider');
  return ctx;
}
