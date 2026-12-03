import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLogModal } from '../../context/LogModalContext';
import { FALLBACK_COVER } from '../../utils/helpers';
import type { NowPlaying } from '../../types';

/** "Escuchando ahora" widget. Polls every 30s; hides silently if Spotify is not connected/unavailable. */
export default function NowPlayingWidget() {
  const { user } = useAuth();
  const { openLog } = useLogModal();
  const navigate = useNavigate();
  const [np, setNp] = useState<NowPlaying | null>(null);
  const [disabled, setDisabled] = useState(false);
  const connected = !!user?.spotify?.connected;

  useEffect(() => {
    if (!connected || disabled) { setNp(null); return; }
    let alive = true;
    const tick = () =>
      api.getNowPlaying()
        .then((d) => alive && setNp(d))
        .catch((err) => {
          if (!alive) return;
          setNp(null);
          const s = api.errorStatus(err);
          if (s === 503 || s === 400 || s === 401 || s === 403) setDisabled(true);
        });
    tick();
    const t = window.setInterval(tick, 30_000);
    return () => { alive = false; window.clearInterval(t); };
  }, [connected, disabled]);

  if (!np || !np.playing) return null;

  const go = () => {
    if (np.album.mbid) navigate(`/album/${np.album.mbid}`);
    else openLog({ mbid: null, title: np.album.title, artist: np.album.artist, coverImage: np.album.coverImage });
  };
  const pct = np.durationMs ? Math.min(100, (np.progressMs / np.durationMs) * 100) : 0;

  return (
    <button type="button" id="now-playing-widget" className="now-playing" onClick={go} title="Escuchando ahora en Spotify">
      <span className="now-playing__cover">
        <img src={np.album.coverImage || FALLBACK_COVER} alt="" />
        <span className={`eq ${np.isPaused ? 'eq--paused' : ''}`} aria-hidden><i /><i /><i /></span>
      </span>
      <span className="now-playing__text">
        <small>{np.isPaused ? 'En pausa' : 'Escuchando ahora'}</small>
        <strong>{np.track}</strong>
        <span>{np.artist}</span>
      </span>
      <span className="now-playing__progress" style={{ width: `${pct}%` }} />
    </button>
  );
}
