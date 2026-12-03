import { useEffect, useRef, useState } from 'react';
import * as api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLogModal } from '../../context/LogModalContext';
import { FALLBACK_COVER } from '../../utils/helpers';
import type { Suggestion } from '../../types';

/** Bell with Spotify-based "¿Añadir al diario?" suggestions. Polls every 2 min. */
export default function SuggestionsBell() {
  const { user } = useAuth();
  const { openLog } = useLogModal();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const connected = !!user?.spotify?.connected;

  useEffect(() => {
    if (!connected) { setItems([]); return; }
    let alive = true;
    const tick = () => api.getSuggestions().then((s) => alive && setItems(s)).catch(() => alive && setItems([]));
    tick();
    const t = window.setInterval(tick, 120_000);
    return () => { alive = false; window.clearInterval(t); };
  }, [connected]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  if (!connected) return null;

  const remove = (id: string) => setItems((xs) => xs.filter((x) => x._id !== id));
  const dismiss = (id: string) => { remove(id); api.dismissSuggestion(id).catch(() => undefined); };
  const accept = (s: Suggestion) => {
    setOpen(false);
    openLog(
      { mbid: s.album.mbid, title: s.album.title, artist: s.album.artist, coverImage: s.album.coverImage, suggestionId: s._id },
      () => remove(s._id),
    );
  };

  return (
    <div className="bell" ref={ref}>
      <button type="button" id="suggestions-bell" className="icon-btn" aria-label="Sugerencias" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {items.length > 0 && <span className="bell__dot">{items.length}</span>}
      </button>
      {open && (
        <div className="dropdown glass">
          <p className="eyebrow">Sugerencias de Spotify</p>
          {items.length === 0 && <p className="muted small">Nada pendiente. ¡Sigue escuchando!</p>}
          {items.map((s) => (
            <div key={s._id} className="suggestion">
              <img src={s.album.coverImage || FALLBACK_COVER} alt="" />
              <div>
                <p>Has escuchado el <strong>{Math.round(s.percentListened)}%</strong> de <strong>{s.album.title}</strong> <span className="muted">· {s.album.artist}</span>. ¿Añadir al diario?</p>
                <div className="suggestion__actions">
                  <button type="button" id={`suggestion-accept-${s._id}`} className="btn btn--primary btn--sm" onClick={() => accept(s)}>Añadir</button>
                  <button type="button" id={`suggestion-dismiss-${s._id}`} className="btn btn--ghost btn--sm" onClick={() => dismiss(s._id)}>Descartar</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
