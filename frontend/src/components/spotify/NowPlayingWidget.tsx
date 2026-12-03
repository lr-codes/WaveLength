import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import * as api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLogModal } from '../../context/LogModalContext';
import { FALLBACK_COVER, formatDuration } from '../../utils/helpers';
import type { NowPlaying, Track } from '../../types';

interface MorphState {
  stage: 'start' | 'expand' | 'fade';
  rect: { top: number; left: number; width: number; height: number };
  coverImage: string;
  title: string;
  artist: string;
}

const normTrack = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * Widget "Escuchando ahora" de Spotify:
 * - Pill animado en la cabecera con progreso en tiempo real.
 * - Al pulsarlo, despliega hacia abajo un pop-up flotante estilo notificación/Dynamic Island
 *   con la portada grande a la izquierda y la lista de pistas centrada en la canción actual a la derecha.
 * - Al pulsar «Hacer grande», el pop-up se expande suavemente a pantalla completa hasta abrir la ficha del álbum.
 */
export default function NowPlayingWidget() {
  const { user } = useAuth();
  const { openLog } = useLogModal();
  const navigate = useNavigate();

  const [np, setNp] = useState<NowPlaying | null>(null);
  const [liveProgress, setLiveProgress] = useState(0);
  const [disabled, setDisabled] = useState(false);

  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [fallbackTracks, setFallbackTracks] = useState<Track[]>([]);
  const [morph, setMorph] = useState<MorphState | null>(null);
  const [expandingBusy, setExpandingBusy] = useState(false);

  const sheetRef = useRef<HTMLDivElement>(null);
  const connected = !!user?.spotify?.connected;

  // Polling de Spotify cada 20s + al volver a la pestaña/app
  useEffect(() => {
    if (!connected || disabled) {
      setNp(null);
      return;
    }
    let alive = true;
    const tick = () =>
      api
        .getNowPlaying()
        .then((d) => {
          if (!alive) return;
          setNp(d);
          if (d.playing) setLiveProgress(d.progressMs);
        })
        .catch((err) => {
          if (!alive) return;
          setNp(null);
          const s = api.errorStatus(err);
          if (s === 503 || s === 400 || s === 401 || s === 403) setDisabled(true);
        });
    tick();
    const t = window.setInterval(tick, 20_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [connected, disabled]);

  // Avance suave segundo a segundo de la barra de progreso mientras está sonando
  useEffect(() => {
    if (!np || !np.playing || np.isPaused) return;
    const t = window.setInterval(() => {
      setLiveProgress((p) => Math.min(np.durationMs || p, p + 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, [np]);

  // Si Spotify no devolvió pistas, intentar cargar tracklist del catálogo cuando se abre
  useEffect(() => {
    if (!open || !np || !np.playing) return;
    if (np.album.tracks && np.album.tracks.length > 0) {
      setFallbackTracks([]);
      return;
    }
    if (!np.album.mbid) return;
    let alive = true;
    api
      .getAlbum(np.album.mbid)
      .then((a) => {
        if (alive && a.tracks?.length) setFallbackTracks(a.tracks);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, np]);

  const closeSheet = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 220);
  }, [open, closing]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSheet();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeSheet]);

  const tracks = useMemo<Track[]>(() => {
    if (!np || !np.playing) return [];
    if (np.album.tracks && np.album.tracks.length > 0) return np.album.tracks;
    if (fallbackTracks.length > 0) return fallbackTracks;
    return [{ position: np.trackNumber || 1, title: np.track, length: np.durationMs }];
  }, [np, fallbackTracks]);

  // Índice de la canción que está sonando ahora mismo
  const currentIdx = useMemo(() => {
    if (!np || !np.playing || tracks.length === 0) return 0;
    const normNow = normTrack(np.track);
    const byTitle = tracks.findIndex((t) => normTrack(t.title) === normNow);
    if (byTitle !== -1) return byTitle;
    if (np.trackNumber) {
      const byPos = tracks.findIndex((t) => t.position === np.trackNumber);
      if (byPos !== -1) return byPos;
    }
    return 0;
  }, [np, tracks]);

  // Ventana de 5 pistas (caben a la altura de la portada) con la canción actual centrada en el medio
  const visibleWindow = useMemo(() => {
    const WINDOW_SIZE = 5;
    if (tracks.length <= WINDOW_SIZE) {
      return tracks.map((t, idx) => ({ track: t, index: idx }));
    }
    const half = Math.floor(WINDOW_SIZE / 2); // 2 arriba, actual en medio, 2 abajo
    let start = currentIdx - half;
    if (start < 0) start = 0;
    if (start + WINDOW_SIZE > tracks.length) start = tracks.length - WINDOW_SIZE;
    return tracks.slice(start, start + WINDOW_SIZE).map((t, i) => ({
      track: t,
      index: start + i,
    }));
  }, [tracks, currentIdx]);

  // Transición fluida «Hacer grande» -> expande el pop-up hasta ocupar toda la pantalla y abre la ficha del álbum
  const handleExpandToAlbum = async () => {
    if (!np || !np.playing || expandingBusy) return;
    setExpandingBusy(true);

    // 1. Resolver el ID del álbum si faltase
    let targetMbid = np.album.mbid;
    if (!targetMbid) {
      try {
        const res = await api.searchAlbums(`${np.album.artist} ${np.album.title}`);
        targetMbid = res[0]?.mbid || null;
      } catch {
        targetMbid = null;
      }
    }

    if (!targetMbid) {
      setExpandingBusy(false);
      closeSheet();
      openLog({
        mbid: null,
        title: np.album.title,
        artist: np.album.artist,
        coverImage: np.album.coverImage,
      });
      return;
    }

    // 2. Precargar datos del álbum en paralelo mientras ocurre la expansión
    api.getAlbum(targetMbid).catch(() => undefined);

    // 3. Medir posición exacta actual del pop-up flotante
    const r = sheetRef.current?.getBoundingClientRect();
    const startRect = r
      ? { top: r.top, left: r.left, width: r.width, height: r.height }
      : { top: 64, left: window.innerWidth / 2 - 220, width: 440, height: 260 };

    setOpen(false);
    setClosing(false);
    setMorph({
      stage: 'start',
      rect: startRect,
      coverImage: np.album.coverImage || FALLBACK_COVER,
      title: np.album.title,
      artist: np.album.artist,
    });

    // 4. Iniciar la expansión a pantalla completa en el siguiente frame
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setMorph((m) => (m ? { ...m, stage: 'expand' } : null));
      });
    });

    // 5. Navegar al álbum justo cuando ocupa toda la pantalla y fundir suavemente
    window.setTimeout(() => {
      navigate(`/album/${targetMbid}`, { state: { fromNowPlaying: true } });
      setMorph((m) => (m ? { ...m, stage: 'fade' } : null));
    }, 340);

    window.setTimeout(() => {
      setMorph(null);
      setExpandingBusy(false);
    }, 580);
  };

  const handleQuickRate = () => {
    if (!np || !np.playing) return;
    closeSheet();
    openLog({
      mbid: np.album.mbid,
      title: np.album.title,
      artist: np.album.artist,
      coverImage: np.album.coverImage,
    });
  };

  if (!np || !np.playing) return null;

  const pct = np.durationMs ? Math.min(100, (liveProgress / np.durationMs) * 100) : 0;

  return (
    <>
      {/* Pill interactivo en la barra superior */}
      <button
        type="button"
        id="now-playing-widget"
        className={`now-playing ${open ? 'now-playing--open' : ''} ${np.isPaused ? 'now-playing--paused' : ''}`}
        onClick={() => (open ? closeSheet() : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Ver álbum que está sonando en Spotify"
      >
        <span className="now-playing__cover">
          <img src={np.album.coverImage || FALLBACK_COVER} alt="" />
          <span className={`eq ${np.isPaused ? 'eq--paused' : ''}`} aria-hidden>
            <i />
            <i />
            <i />
          </span>
        </span>
        <span className="now-playing__text">
          <small>{np.isPaused ? 'En pausa' : 'Sonando'}</small>
          <strong>{np.track}</strong>
          <span>{np.artist}</span>
        </span>
        <span className={`now-playing__chev ${open ? 'is-open' : ''}`} aria-hidden>
          ▾
        </span>
        <span className="now-playing__progress" style={{ width: `${pct}%` }} />
      </button>

      {/* Pop-up deslizante estilo ventana flotante móvil */}
      {open &&
        createPortal(
          <div
            className={`np-backdrop ${closing ? 'np-backdrop--closing' : ''}`}
            onMouseDown={(e) => e.target === e.currentTarget && closeSheet()}
          >
            <div
              ref={sheetRef}
              className={`np-sheet ${closing ? 'np-sheet--closing' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-label={`Escuchando ${np.album.title}`}
            >
              {/* Fondo ambiental difuminado con la portada del álbum */}
              <div
                className="np-sheet__ambient"
                style={{ backgroundImage: `url(${np.album.coverImage || FALLBACK_COVER})` }}
                aria-hidden
              />

              <div className="np-sheet__inner">
                {/* Cabecera del pop-up */}
                <div className="np-sheet__top">
                  <div className="np-sheet__meta">
                    <span className="np-sheet__status">
                      <span className={`np-dot ${np.isPaused ? 'np-dot--paused' : ''}`} />
                      {np.isPaused ? 'En pausa en Spotify' : 'Sonando ahora en Spotify'}
                    </span>
                    <h3 className="np-sheet__album-title">{np.album.title}</h3>
                    <p className="np-sheet__album-artist">{np.album.artist}</p>
                  </div>

                  <div className="np-sheet__top-actions">
                    <button
                      type="button"
                      id="np-expand-btn"
                      className="np-expand-btn"
                      onClick={handleExpandToAlbum}
                      disabled={expandingBusy}
                      title="Abrir ficha del álbum con notas y reseñas"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="15 3 21 3 21 9" />
                        <polyline points="9 21 3 21 3 15" />
                        <line x1="21" y1="3" x2="14" y2="10" />
                        <line x1="3" y1="21" x2="10" y2="14" />
                      </svg>
                      <span>Hacer grande</span>
                    </button>
                    <button
                      type="button"
                      className="np-close-btn"
                      onClick={closeSheet}
                      aria-label="Cerrar"
                    >
                      ×
                    </button>
                  </div>
                </div>

                {/* Cuerpo: Portada grande izquierda + Lista de canciones centrada derecha (misma altura) */}
                <div className="np-sheet__body">
                  <button
                    type="button"
                    className="np-sheet__art-wrap"
                    onClick={handleExpandToAlbum}
                    title="Ampliar álbum"
                  >
                    <img
                      src={np.album.coverImage || FALLBACK_COVER}
                      alt={np.album.title}
                      className="np-sheet__art"
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_COVER;
                      }}
                    />
                    <span className="np-sheet__art-hint">⤢ Ver álbum</span>
                  </button>

                  <div className="np-sheet__tracks" aria-label="Canciones del álbum">
                    {visibleWindow.map(({ track, index }) => {
                      const state =
                        index === currentIdx ? 'current' : index < currentIdx ? 'past' : 'next';
                      return (
                        <div
                          key={`${track.position}-${track.title}-${index}`}
                          className={`np-track np-track--${state}`}
                          aria-current={state === 'current' ? 'true' : undefined}
                        >
                          <span className="np-track__num">
                            {state === 'current' ? (
                              <span className={`np-eq ${np.isPaused ? 'np-eq--paused' : ''}`} aria-hidden>
                                <i />
                                <i />
                                <i />
                              </span>
                            ) : state === 'past' ? (
                              '✓'
                            ) : (
                              track.position
                            )}
                          </span>
                          <span className="np-track__title" title={track.title}>
                            {track.title}
                          </span>
                          <span className="np-track__len">
                            {track.length ? formatDuration(track.length) : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Barra de progreso en vivo + acción rápida */}
                <div className="np-sheet__footer">
                  <div className="np-bar-wrap">
                    <span className="np-time">{formatDuration(liveProgress) || '0:00'}</span>
                    <div className="np-bar">
                      <div className="np-bar__fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="np-time">{formatDuration(np.durationMs)}</span>
                  </div>

                  <button type="button" className="np-rate-btn" onClick={handleQuickRate}>
                    ★ Valorar
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Capa de transición fluida «Hacer grande» a pantalla completa */}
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
                    borderRadius: '18px',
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
              style={{ backgroundImage: `url(${morph.coverImage})` }}
            />
            <div className="np-morph__content">
              <img src={morph.coverImage} alt="" className="np-morph__cover" />
              <div className="np-morph__text">
                <strong>{morph.title}</strong>
                <span>{morph.artist}</span>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
