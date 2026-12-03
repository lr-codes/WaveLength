import { createContext, useCallback, useContext, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import * as api from '../services/api';
import { FALLBACK_COVER } from '../utils/helpers';

export interface AlbumTransitionPayload {
  mbid: string;
  title: string;
  artist: string;
  coverImage?: string;
  releaseDate?: string;
}

interface MorphState {
  stage: 'start' | 'expand' | 'fade';
  rect: { top: number; left: number; width: number; height: number };
  radius: string;
  payload: AlbumTransitionPayload;
}

interface AlbumTransitionCtx {
  openAlbum: (
    payload: AlbumTransitionPayload,
    sourceEl?: HTMLElement | null,
    e?: MouseEvent
  ) => void;
}

const AlbumTransitionContext = createContext<AlbumTransitionCtx | null>(null);

export function AlbumTransitionProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [morph, setMorph] = useState<MorphState | null>(null);
  const busyRef = useRef(false);

  const openAlbum = useCallback(
    (payload: AlbumTransitionPayload, sourceEl?: HTMLElement | null, e?: MouseEvent) => {
      // Respetar abrir en pestaña nueva (Ctrl/Cmd/Shift/botón central)
      if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) {
        return;
      }
      e?.preventDefault();

      if (busyRef.current) return;

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      const navState = {
        fromAlbumTransition: true,
        preloadAlbum: payload,
      };

      // Precargar datos del álbum en paralelo mientras corre la animación
      api.getAlbum(payload.mbid).catch(() => undefined);

      if (reducedMotion) {
        navigate(`/album/${payload.mbid}`, { state: navState });
        return;
      }

      const rect = sourceEl?.getBoundingClientRect();
      const startRect =
        rect && rect.width > 0 && rect.height > 0
          ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
          : {
              top: window.innerHeight / 2 - 90,
              left: window.innerWidth / 2 - 90,
              width: 180,
              height: 180,
            };

      const radius = rect && rect.width > 260 ? '20px' : '12px';

      busyRef.current = true;
      setMorph({
        stage: 'start',
        rect: startRect,
        radius,
        payload,
      });

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setMorph((m) => (m ? { ...m, stage: 'expand' } : null));
        });
      });

      window.setTimeout(() => {
        navigate(`/album/${payload.mbid}`, { state: navState });
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        setMorph((m) => (m ? { ...m, stage: 'fade' } : null));
      }, 280);

      window.setTimeout(() => {
        setMorph(null);
        busyRef.current = false;
      }, 480);
    },
    [navigate]
  );

  return (
    <AlbumTransitionContext.Provider value={{ openAlbum }}>
      {children}

      {morph &&
        createPortal(
          <div
            className={`np-morph np-morph--${morph.stage}`}
            style={
              morph.stage === 'start'
                ? {
                    top: `${morph.rect.top}px`,
                    left: `${morph.rect.left}px`,
                    width: `${morph.rect.width}px`,
                    height: `${morph.rect.height}px`,
                    borderRadius: morph.radius,
                  }
                : {
                    top: '0px',
                    left: '0px',
                    width: '100vw',
                    height: '100vh',
                    borderRadius: '0px',
                  }
            }
            aria-hidden
          >
            <div
              className="np-morph__bg"
              style={{ backgroundImage: `url(${morph.payload.coverImage || FALLBACK_COVER})` }}
            />
            <div className="np-morph__content">
              <img
                src={morph.payload.coverImage || FALLBACK_COVER}
                alt=""
                className="np-morph__cover"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_COVER;
                }}
              />
              <div className="np-morph__text">
                <strong>{morph.payload.title}</strong>
                <span>{morph.payload.artist}</span>
              </div>
            </div>
          </div>,
          document.body
        )}
    </AlbumTransitionContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAlbumTransition() {
  const ctx = useContext(AlbumTransitionContext);
  if (!ctx) throw new Error('useAlbumTransition debe usarse dentro de AlbumTransitionProvider');
  return ctx;
}
