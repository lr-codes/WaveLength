import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import LogModal from '../components/music/LogModal';
import type { LogEntry, LogTarget } from '../types';

interface LogModalCtx {
  openLog: (target: LogTarget, onSaved?: (e: LogEntry) => void) => void;
  /** Incremented after every successful save so pages can refetch. */
  version: number;
}

const Ctx = createContext<LogModalCtx | null>(null);

export function LogModalProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<LogTarget | null>(null);
  const [cb, setCb] = useState<((e: LogEntry) => void) | undefined>();
  const [version, setVersion] = useState(0);

  const openLog = useCallback((t: LogTarget, onSaved?: (e: LogEntry) => void) => {
    setTarget(t);
    setCb(() => onSaved);
  }, []);

  return (
    <Ctx.Provider value={{ openLog, version }}>
      {children}
      {target && (
        <LogModal
          target={target}
          onClose={() => setTarget(null)}
          onSaved={(e) => { setVersion((v) => v + 1); cb?.(e); setTarget(null); }}
        />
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
