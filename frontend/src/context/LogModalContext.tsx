import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import LogModal from '../components/music/LogModal';
import AlbumPickerModal from '../components/music/AlbumPickerModal';
import * as api from '../services/api';
import { useAuth } from './AuthContext';
import type { Album, LogEntry, LogTarget } from '../types';

interface LogModalCtx {
  openLog: (target: LogTarget, onSaved?: (e: LogEntry) => void) => void;
  openListeningPicker: (onUpdated?: (a: Album | null) => void) => void;
  /** Increments version to trigger refetches across pages and optionally shows a toast. */
  notifyChange: (toastMessage?: string) => void;
  /** Shows a toast notification without triggering background page refetches. */
  showToast: (toastMessage: string) => void;
  /** Incremented after every successful save so pages can refetch. */
  version: number;
}

const Ctx = createContext<LogModalCtx | null>(null);

export function LogModalProvider({ children }: { children: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const [target, setTarget] = useState<LogTarget | null>(null);
  const [cb, setCb] = useState<((e: LogEntry) => void) | undefined>();
  const [listeningOpen, setListeningOpen] = useState(false);
  const [listeningCb, setListeningCb] = useState<((a: Album | null) => void) | undefined>();
  const [toast, setToast] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const openLog = useCallback((t: LogTarget, onSaved?: (e: LogEntry) => void) => {
    setTarget(t);
    setCb(() => onSaved);
  }, []);

  const openListeningPicker = useCallback((onUpdated?: (a: Album | null) => void) => {
    setListeningCb(() => onUpdated);
    setListeningOpen(true);
  }, []);

  const notifyChange = useCallback((toastMessage?: string) => {
    api.invalidateUserDataCaches();
    setVersion((v) => v + 1);
    if (toastMessage) setToast(toastMessage);
  }, []);

  const showToast = useCallback((toastMessage: string) => {
    if (toastMessage) setToast(toastMessage);
  }, []);

  return (
    <Ctx.Provider value={{ openLog, openListeningPicker, notifyChange, showToast, version }}>
      {children}
      {target && (
        <LogModal
          target={target}
          onClose={() => setTarget(null)}
          onSaved={(e) => {
            api.invalidateUserDataCaches();
            setVersion((v) => v + 1);
            cb?.(e);
            setTarget(null);
          }}
        />
      )}
      {listeningOpen && (
        <AlbumPickerModal
          eyebrow="ESCUCHANDO AHORA"
          title="¿Qué álbum estás escuchando?"
          subtitle="Aparecerá fijado en tu perfil para que la gente vea qué estás escuchando ahora mismo."
          canClear={Boolean(user?.currentlyListening)}
          clearLabel="Quitar de mi perfil"
          onSelect={async (m) => {
            const album = await api.setCurrentlyListening(m.mbid);
            await refreshUser().catch(() => undefined);
            setVersion((v) => v + 1);
            listeningCb?.(album);
            setToast(`Ahora escuchando: «${m.title}»`);
          }}
          onClear={async () => {
            await api.setCurrentlyListening(null);
            await refreshUser().catch(() => undefined);
            setVersion((v) => v + 1);
            listeningCb?.(null);
            setToast('Álbum actual quitado de tu perfil');
          }}
          onClose={() => setListeningOpen(false)}
        />
      )}
      {toast && (
        <div className="sp-toast glass" role="status">
          🎧 {toast}
        </div>
      )}
    </Ctx.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLogModal() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useLogModal debe usarse dentro de LogModalProvider');
  return c;
}
