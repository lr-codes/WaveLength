import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as api from '../../services/api';
import { useNowPlaying } from '../../context/NowPlayingContext';
import { useLogModal } from '../../context/LogModalContext';
import { useAlbumTransition } from '../../context/AlbumTransitionContext';
import { useLongPressOverlays } from '../../context/LongPressContext';
import { useLongPress } from '../../hooks/useLongPress';
import { FALLBACK_COVER, formatDuration } from '../../utils/helpers';
import type { Track } from '../../types';

interface AnchorPos {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  originX: string;
  originY: 'top' | 'bottom';
}

const PILL_RING_RADIUS = 18.5;
const PILL_RING_CIRCUMFERENCE = 2 * Math.PI * PILL_RING_RADIUS;

const normTrack = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * Widget "Escuchando ahora" de Spotify:
 * - Pill animado en la barra superior con progreso en vivo (visible en escritorio; en móvil se mueve al botón ＋ inferior).
 * - Al pulsarlo (o desde el menú del botón ＋ en móvil), despliega una ventana flotante Liquid Glass
 *   con portada a la izquierda y lista completa con scroll centrada en la canción actual a la derecha.
 * - Al pulsar «Hacer grande» (o la portada), se agranda suavemente hasta abrir la ficha del álbum.
 */
export default function NowPlayingWidget() {
  const {
    np,
    liveProgress,
    pct,
    refresh: fetchLatestNowPlaying,
    sheetOpen: open,
    openSheet,
    closeSheet: closeSheetContext,
    sheetFromBottom,
  } = useNowPlaying();
  const { openLog } = useLogModal();
  const { openAlbum } = useAlbumTransition();
  const { openCoverInspect } = useLongPressOverlays();

  const artLongPress = useLongPress(
    () => {
      if (!np || !np.playing) return;
      openCoverInspect({
        mbid: np.album.mbid,
        title: np.album.title,
        artist: np.album.artist,
        coverImage: np.album.coverImage,
      });
    },
    { disabled: !(np && np.playing) }
  );

  const [closing, setClosing] = useState(false);
  const [anchor, setAnchor] = useState<AnchorPos>({
    top: 64,
    left: 16,
    width: 460,
    originX: '50%',
    originY: 'top',
  });
  const [fallbackTracks, setFallbackTracks] = useState<Track[]>([]);
  const [expandingBusy, setExpandingBusy] = useState(false);
  const [trackSwap, setTrackSwap] = useState(false);
  const prevTrackKeyRef = useRef<string>('');

  const pillRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const tracksListRef = useRef<HTMLDivElement>(null);
  const activeTrackRef = useRef<HTMLDivElement>(null);

  // Limpiar tracklist de respaldo si cambia el álbum que está sonando
  const currentSpotifyAlbumId = np && np.playing ? np.album.spotifyId : '';
  const currentTrackKey = np && np.playing ? `${np.album.spotifyId}:${np.track}` : '';
  useEffect(() => {
    setFallbackTracks([]);
  }, [currentSpotifyAlbumId]);

  // Efecto Dynamic Island elástico cuando cambia la canción que suena
  useEffect(() => {
    if (!currentTrackKey) {
      prevTrackKeyRef.current = '';
      return;
    }
    if (prevTrackKeyRef.current && prevTrackKeyRef.current !== currentTrackKey) {
      setTrackSwap(false);
      requestAnimationFrame(() => {
        setTrackSwap(true);
        window.setTimeout(() => setTrackSwap(false), 620);
      });
    }
    prevTrackKeyRef.current = currentTrackKey;
  }, [currentTrackKey]);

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

  // Calcular posición anclada debajo del pill (escritorio) o encima de la barra inferior (móvil)
  const computeAnchor = useCallback(() => {
    const vw = window.innerWidth;
    const margin = 12;
    const width = Math.min(470, vw - margin * 2);

    if (sheetFromBottom) {
      const clampedLeft = Math.max(margin, (vw - width) / 2);
      setAnchor({
        bottom: 84,
        left: Math.round(clampedLeft),
        width: Math.round(width),
        originX: '50%',
        originY: 'bottom',
      });
      return;
    }

    const rect = pillRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) {
      setAnchor({
        top: 64,
        left: Math.max(margin, (vw - width) / 2),
        width,
        originX: '50%',
        originY: 'top',
      });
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
      originY: 'top',
    });
  }, [sheetFromBottom]);

  useEffect(() => {
    if (open) {
      computeAnchor();
    }
  }, [open, computeAnchor]);

  const closeSheet = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    window.setTimeout(() => {
      closeSheetContext();
      setClosing(false);
    }, 210);
  }, [open, closing, closeSheetContext]);

  const toggleSheet = () => {
    if (open) {
      closeSheet();
    } else {
      openSheet(false);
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

  // Transición fluida «Hacer grande» -> abre la ficha del álbum al instante si ya tenemos mbid
  const handleExpandToAlbum = async () => {
    if (!np || !np.playing || expandingBusy) return;
    setExpandingBusy(true);

    let active = np;
    let targetMbid = active.album.mbid;

    // Solo pedir estado fresco o buscar si no tenemos todavía un mbid válido
    if (!targetMbid) {
      const fresh = await fetchLatestNowPlaying().catch(() => null);
      if (fresh && fresh.playing) {
        active = fresh;
        targetMbid = fresh.album.mbid;
      }
    }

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

    const sourceEl = sheetRef.current;
    closeSheetContext();
    setClosing(false);
    setExpandingBusy(false);

    openAlbum(
      {
        mbid: targetMbid,
        title: active.album.title,
        artist: active.album.artist,
        coverImage: active.album.coverImage,
      },
      sourceEl
    );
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

  return (
    <>
      {/* Pill interactivo Liquid Glass en la barra superior (oculto en móvil donde se muestra en el vinilo inferior) */}
      <button
        ref={pillRef}
        type="button"
        id="now-playing-widget"
        className={`now-playing ${open ? 'now-playing--open' : ''} ${np.isPaused ? 'now-playing--paused' : ''} ${trackSwap ? 'now-playing--swap' : ''}`}
        onClick={toggleSheet}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Ver álbum que está sonando en Spotify"
      >
        <span
          className="now-playing__ambient"
          style={{ backgroundImage: `url(${np.album.coverImage || FALLBACK_COVER})` }}
          aria-hidden="true"
        />
        <span className="now-playing__cover now-playing__vinyl-wrap">
          <svg className="now-playing__ring" viewBox="0 0 40 40" aria-hidden="true">
            <circle
              className="now-playing__ring-track"
              cx="20"
              cy="20"
              r={PILL_RING_RADIUS}
            />
            <circle
              className="now-playing__ring-fill"
              cx="20"
              cy="20"
              r={PILL_RING_RADIUS}
              strokeDasharray={PILL_RING_CIRCUMFERENCE}
              strokeDashoffset={PILL_RING_CIRCUMFERENCE * (1 - pct / 100)}
              transform="rotate(-90 20 20)"
            />
          </svg>
          <span className="now-playing__vinyl-ring" aria-hidden="true" />
          <img src={np.album.coverImage || FALLBACK_COVER} alt="" />
        </span>
        <span key={currentTrackKey} className="now-playing__text">
          <small>{np.isPaused ? 'En pausa' : 'Sonando'}</small>
          <strong>{np.track}</strong>
          <span>{np.artist}</span>
        </span>
        <span className={`now-playing__eq ${np.isPaused ? 'now-playing__eq--paused' : ''}`} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className={`now-playing__chev ${open ? 'is-open' : ''}`} aria-hidden>
          ▾
        </span>
      </button>

      {/* Ventana flotante Liquid Glass anclada justo debajo del widget o encima del BottomNav en móvil */}
      {open &&
        createPortal(
          <div
            ref={sheetRef}
            className={`np-sheet ${closing ? 'np-sheet--closing' : ''}`}
            style={{
              ...(anchor.bottom !== undefined
                ? { bottom: `calc(${anchor.bottom}px + var(--safe-bottom))` }
                : { top: `${anchor.top ?? 64}px` }),
              left: `${anchor.left}px`,
              width: `${anchor.width}px`,
              transformOrigin: `${anchor.originX} ${anchor.originY}`,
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
                <button
                  type="button"
                  className="np-sheet__meta np-sheet__meta--clickable"
                  onClick={handleExpandToAlbum}
                  title="Ir a la ficha del álbum"
                >
                  <span className="np-sheet__status">
                    <span className={`np-dot ${np.isPaused ? 'np-dot--paused' : ''}`} />
                    {np.isPaused ? 'En pausa' : 'Sonando en Spotify'}
                  </span>
                  <h3 className="np-sheet__album-title">{np.album.title}</h3>
                  <p className="np-sheet__album-artist">{np.album.artist}</p>
                </button>

                <div className="np-sheet__top-actions">
                  <button
                    type="button"
                    id="np-expand-btn"
                    className="np-expand-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExpandToAlbum();
                    }}
                    disabled={expandingBusy}
                    title="Abrir ficha del álbum con notas y reseñas"
                    aria-label="Abrir ficha del álbum"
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
                  className={`np-sheet__art-wrap ${np.isPaused ? 'np-sheet__art-wrap--paused' : ''} ${artLongPress.pressing ? 'is-pressing' : ''}`}
                  {...artLongPress.handlers}
                  onClick={(e) => {
                    if (artLongPress.consumeClick(e)) return;
                    handleExpandToAlbum();
                  }}
                  title="Pulsa para ver el álbum · Mantén pulsado para inspeccionar portada y compartir"
                >
                  <span className="np-sheet__vinyl" aria-hidden="true">
                    <span className="album-vinyl__disc">
                      <span
                        className="album-vinyl__tint"
                        style={{ backgroundImage: `url(${np.album.coverImage || FALLBACK_COVER})` }}
                      />
                      <span className="album-vinyl__grooves" />
                      <span
                        className="album-vinyl__label"
                        style={{ backgroundImage: `url(${np.album.coverImage || FALLBACK_COVER})` }}
                      />
                      <span className="album-vinyl__hole" />
                    </span>
                  </span>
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
    </>
  );
}
