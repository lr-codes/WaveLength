import { useEffect, useState, type FormEvent } from 'react';
import StarRating from '../common/StarRating';
import Button from '../common/Button';
import * as api from '../../services/api';
import { FALLBACK_COVER, todayISO } from '../../utils/helpers';
import type { LogEntry, LogTarget, SearchResult } from '../../types';

interface Props {
  target: LogTarget;
  onClose: () => void;
  onSaved: (e: LogEntry) => void;
}

/** "Registrar escucha" modal. Supports direct rating or quick album search if opened from BottomNav FAB. */
export default function LogModal({ target: initialTarget, onClose, onSaved }: Props) {
  const [target, setTarget] = useState<LogTarget>(initialTarget);
  const [mbid, setMbid] = useState<string | null>(initialTarget.mbid);
  const [searchQuery, setSearchQuery] = useState(
    initialTarget.title ? `${initialTarget.artist} ${initialTarget.title}`.trim() : ''
  );
  const [matches, setMatches] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [listenedAt, setListenedAt] = useState(todayISO());
  const [rating, setRating] = useState<number | null>(null);
  const [review, setReview] = useState('');
  const [liked, setLiked] = useState(false);
  const [relisten, setRelisten] = useState(false);
  const [tags, setTags] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (mbid || target.suggestionId) return;
    const q = searchQuery.trim();
    const t = window.setTimeout(() => {
      setSearching(true);
      api.searchAlbums(q || 'rock')
        .then((r) => setMatches(r.slice(0, 8)))
        .catch(() => setMatches([]))
        .finally(() => setSearching(false));
    }, q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [searchQuery, mbid, target.suggestionId]);

  const selectAlbum = (m: SearchResult) => {
    setMbid(m.mbid);
    setTarget({
      mbid: m.mbid,
      title: m.title,
      artist: m.artist,
      coverImage: m.coverImage,
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!mbid && !target.suggestionId) {
      setError('Por favor selecciona un álbum para calificar');
      return;
    }
    setSaving(true);
    try {
      let entry: LogEntry;
      if (target.suggestionId) {
        entry = await api.acceptSuggestion(target.suggestionId, { rating, review: review || undefined });
      } else {
        entry = await api.createEntry({
          mbid: mbid!,
          rating,
          review: review || undefined,
          listenedAt: new Date(listenedAt).toISOString(),
          liked,
          relisten,
          tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        });
      }
      onSaved(entry);
    } catch (err) {
      setError(api.errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const needsAlbum = !mbid && !target.suggestionId;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal glass" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="log-modal-title">
        <button type="button" id="log-modal-close" className="modal__close" onClick={onClose} aria-label="Cerrar">×</button>

        {/* Header */}
        <div className="modal__head">
          <img src={target.coverImage || FALLBACK_COVER} alt="" className="modal__cover" />
          <div className="grow">
            <span className="eyebrow eyebrow--green">REGISTRAR ESCUCHA</span>
            <h2 id="log-modal-title">{target.title || 'Elige un álbum para valorar'}</h2>
            <p className="muted">{target.artist || 'Busca o selecciona un álbum'}</p>
          </div>
        </div>

        {/* Album search selector if not chosen yet */}
        {needsAlbum && (
          <div className="field">
            <span className="field__label">Buscar álbum o artista</span>
            <input
              type="search"
              className="input"
              autoFocus
              placeholder="Ej: OK Computer, Pink Floyd, Brat…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searching ? (
              <div className="skeleton skeleton--row mt-xs" />
            ) : matches && matches.length > 0 ? (
              <div className="match-list">
                {matches.map((m) => (
                  <button
                    type="button"
                    key={m.mbid}
                    className="match"
                    onClick={() => selectAlbum(m)}
                  >
                    <img src={m.coverImage || FALLBACK_COVER} alt="" onError={(e) => { e.currentTarget.src = FALLBACK_COVER; }} />
                    <span>
                      <strong>{m.title}</strong>
                      <small>{m.artist} {m.releaseDate ? `· ${m.releaseDate.slice(0, 4)}` : ''}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted small mt-xs">No se encontraron álbumes.</p>
            )}
          </div>
        )}

        {/* Rating and form controls */}
        {(!needsAlbum || mbid) && (
          <>
            <div className="form-row">
              {!target.suggestionId && (
                <label className="field" htmlFor="log-date">
                  <span className="field__label">Fecha</span>
                  <input id="log-date" type="date" className="input" value={listenedAt} max={todayISO()} onChange={(e) => setListenedAt(e.target.value)} />
                </label>
              )}
              <div className="field">
                <span className="field__label">Tu Valoración (0.5 - 5★)</span>
                <StarRating id="log-rating" value={rating} onChange={setRating} size={30} />
              </div>
            </div>

            <label className="field" htmlFor="log-review">
              <span className="field__label">Reseña o comentario</span>
              <textarea id="log-review" className="input" rows={3} placeholder="Escribe tu opinión sobre el álbum…" value={review} onChange={(e) => setReview(e.target.value)} />
            </label>

            {!target.suggestionId && (
              <>
                <label className="field" htmlFor="log-tags">
                  <span className="field__label">Etiquetas (separadas por comas)</span>
                  <input id="log-tags" className="input" placeholder="vinilo, noche, favorito, en directo" value={tags} onChange={(e) => setTags(e.target.value)} />
                </label>
                <div className="toggles">
                  <button type="button" id="log-like" className={`chip chip--toggle ${liked ? 'chip--on chip--like' : ''}`} onClick={() => setLiked(!liked)}>
                    {liked ? '♥ Te gusta' : '♡ Me gusta'}
                  </button>
                  <button type="button" id="log-relisten" className={`chip chip--toggle ${relisten ? 'chip--on' : ''}`} onClick={() => setRelisten(!relisten)}>
                    {relisten ? '↻ Reescucha' : '↺ Primera escucha'}
                  </button>
                  <button type="button" className="chip chip--ghost" onClick={() => setMbid(null)}>
                    Cambiar álbum
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {error && <p className="error">{error}</p>}

        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={saving} disabled={!mbid && !target.suggestionId}>Guardar valoración</Button>
        </div>
      </form>
    </div>
  );
}
