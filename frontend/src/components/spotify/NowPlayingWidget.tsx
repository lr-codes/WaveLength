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

interface AnchorPos {
  top: number;
  left: number;
  width: number;
  originX: string;
}

const normTrack = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * Widget "Escuchando ahora" de Spotify:
 * - Pill animado en la barra superior con progreso en vivo.
 * - Al pulsarlo, despliega una ventana flotante Liquid Glass justo debajo del propio widget,
 *   con portada a la izquierda y lista completa con scroll centrada en la canción actual a la derecha.
 * - Al pulsar «Hacer grande» (o la portada), se agranda suavemente hasta abrir la ficha del álbum.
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
  const [anchor, setAnchor] = useState<AnchorPos>({ top: 64, left: 16, width: 460, originX: '50%' });
  const [fallbackTracks, setFallbackTracks] = useState<Track[]>([]);
  const [morph, setMorph] = useState<MorphState | null>(null);
  const [expandingBusy, setExpandingBusy] = useState(false);

  const pillRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const tracksListRef = useRef<HTMLDivElement>(null);
  const activeTrackRef = useRef<HTMLDivElement>(null);

  const connected = !!user?.spotify?.connected;

  const fetchLatestNowPlaying = useCallback(async (): Promise<NowPlaying | null> => {
    if (!connected || disabled) return null;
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
  }, [connected, disabled]);

  // Polling de Spotify (cada 8s mientras el pop-up está abierto, cada 15s cerrado) + al volver a la app
  useEffect(() => {
    if (!connected || disabled) {
      setNp(null);
      return;
    }
    fetchLatestNowPlaying();
    const t = window.setInterval(fetchLatestNowPlaying, open ? 8_000 : 15_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchLatestNowPlaying();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [connected, disabled, open, fetchLatestNowPlaying]);

  // Limpiar tracklist de respaldo si cambia el álbum que está sonando
  const currentSpotifyAlbumId = np && np.playing ? np.album.spotifyId : '';
  useEffect(() => {
    setFallbackTracks([]);
  }, [currentSpotifyAlbumId]);

  // Avance suave segundo a segundo de la barra de progreso
  useEffect(() => {
    if (!np || !np.playing || np.isPaused) return;
    const t = window.setInterval(() => {
      setLiveProgress((p) => Math.min(np.durationMs || p, p + 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, [np]);

  // Cargar tracklist del catálogo como respaldo si Spotify no devolvió pistas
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

  // Calcular posición anclada justo debajo del pill sin salirse de la pantalla
  const computeAnchor = useCallback(() => {
    const vw = window.innerWidth;
    const margin = 12;
    const width = Math.min(470, vw - margin * 2);
    const rect = pillRef.current?.getBoundingClientRect();
    if (!rect) {
      setAnchor({ top: 64, left: Math.max(margin, (vw - width) / 2), width, originX: '50%' });
      return;
    }
    const pillCenterX = rect.left + rect.width / 2;
    const desiredLeft = pillCenterX - width / 2;
    const clampedLeft = Math.max(margin, Math.min(vw - width - margin, desiredLeft));
    const originX = `${Math.round(Math.max(24, Math.min(width - 24, pillCenterX - clampedLeft)))}px`;
    setAnchor({
      top: Math.round(rect.bottom + 8),
      left: Math.round(clampedLeft),
      width: Math.round(width),
      originX,
    });
  }, []);

  const closeSheet = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 210);
  }, [open, closing]);

  const toggleSheet = () => {
    if (open) {
      closeSheet();
    } else {
      computeAnchor();
      setOpen(true);
      fetchLatestNowPlaying();
    }
  };

  // Cerrar al hacer clic fuera o pulsar Escape, y reposicionar al redimensionar
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (sheetRef.current?.contains(target) || pillRef.current?.contains(target)) return;
      closeSheet();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSheet();
    };
    const onResize = () => computeAnchor();

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open, closeSheet, computeAnchor]);

  const tracks = useMemo<Track[]>(() => {
    if (!np || !np.playing) return [];
    if (np.album.tracks && np.album.tracks.length > 0) return np.album.tracks;
    if (fallbackTracks.length > 0) return fallbackTracks;
    return [{ position: np.trackNumber || 1, title: np.track, length: np.durationMs }];
  }, [np, fallbackTracks]);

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

  // Centrar automáticamente la canción actual dentro de la lista scrollable al abrir o al cambiar de canción
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const container = tracksListRef.current;
      const activeEl = activeTrackRef.current;
      if (!container || !activeEl) return;
      const targetScrollTop =
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetScrollTop), behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, currentIdx, tracks.length]);

  // Transición fluida «Hacer grande» -> refresca estado real actual, agranda el pop-up y abre la ficha del álbum exacto
  const handleExpandToAlbum = async () => {
    if (!np || !np.playing || expandingBusy) return;
    setExpandingBusy(true);

    // 1. Verificar en vivo qué álbum suena exactamente ahora para no abrir nunca el anterior
    const fresh = await fetchLatestNowPlaying();
    const active = fresh && fresh.playing ? fresh : np;

    let targetMbid = active.album.mbid;
    if (!targetMbid) {
      try {
        const res = await api.searchAlbums(`${active.album.artist} ${active.album.title}`);
        const targetNorm = normTrack(active.album.title);
        const exact =
          res.find((r) => normTrack(r.title) === targetNorm) ||
          res.find((r) => normTrack(r.title).includes(targetNorm) || targetNorm.includes(normTrack(r.title))) ||
          res[0];
        targetMbid = exact?.mbid || null;
      } catch {
        targetMbid = null;
      }
    }

    if (!targetMbid) {
      setExpandingBusy(false);
      closeSheet();
      openLog({
        mbid: null,
        title: active.album.title,
        artist: active.album.artist,
        coverImage: active.album.coverImage,
      });
      return;
    }

    api.getAlbum(targetMbid).catch(() => undefined);

    const r = sheetRef.current?.getBoundingClientRect();
    const startRect = r
      ? { top: r.top, left: r.left, width: r.width, height: r.height }
      : { top: anchor.top, left: anchor.left, width: anchor.width, height: 240 };

    setOpen(false);
    setClosing(false);
    setMorph({
      stage: 'start',
      rect: startRect,
      coverImage: active.album.coverImage || FALLBACK_COVER,
      title: active.album.title,
      artist: active.album.artist,
    });

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setMorph((m) => (m ? { ...m, stage: 'expand' } : null));
      });
    });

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
        ref={pillRef}
        type="button"
        id="now-playing-widget"
        className={`now-playing ${open ? 'now-playing--open' : ''} ${np.isPaused ? 'now-playing--paused' : ''}`}
        onClick={toggleSheet}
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

      {/* Ventana flotante Liquid Glass anclada justo debajo del widget (sin oscurecer toda la pantalla) */}
      {open &&
        createPortal(
          <div
            ref={sheetRef}
            className={`np-sheet ${closing ? 'np-sheet--closing' : ''}`}
            style={{
              top: `${anchor.top}px`,
              left: `${anchor.left}px`,
              width: `${anchor.width}px`,
              transformOrigin: `${anchor.originX} top`,
            }}
            role="dialog"
            aria-label={`Escuchando ${np.album.title}`}
          >
            {/* Brillo ambiental difuminado del álbum detrás del cristal */}
            <div
              className="np-sheet__ambient"
              style={{ backgroundImage: `url(${np.album.coverImage || FALLBACK_COVER})` }}
              aria-hidden
            />

            <div className="np-sheet__inner">
              {/* Cabecera compacta */}
              <div className="np-sheet__top">
                <div className="np-sheet__meta">
                  <span className="np-sheet__status">
                    <span className={`np-dot ${np.isPaused ? 'np-dot--paused' : ''}`} />
                    {np.isPaused ? 'En pausa' : 'Sonando en Spotify'}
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
                      width="14"
                      height="14"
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

              {/* Cuerpo: Portada izquierda + Lista completa scrollable derecha (misma altura) */}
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

                <div
                  ref={tracksListRef}
                  className="np-sheet__tracks"
                  aria-label="Canciones del álbum (desliza para ver todas)"
                >
                  {tracks.map((track, index) => {
                    const state =
                      index === currentIdx ? 'current' : index < currentIdx ? 'past' : 'next';
                    return (
                      <div
                        key={`${track.position}-${track.title}-${index}`}
                        ref={state === 'current' ? activeTrackRef : undefined}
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
          </div>,
          document.body
        )}

      {/* Capa de transición fluida «Hacer grande» a la ficha completa del álbum */}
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
                    borderRadius: '20px',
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
