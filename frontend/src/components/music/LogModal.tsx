import { useEffect, useRef, useState, type FormEvent } from 'react';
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

/** Modal "Registrar / Editar escucha y reseña". Soporta búsqueda rápida, edición, spoilers y medias estrellas deslizables. */
export default function LogModal({ target: initialTarget, onClose, onSaved }: Props) {
  const edit = initialTarget.editEntry;
  const isEditing = Boolean(edit);

  const initialHasSpoiler = Boolean(edit?.tags?.some((t) => t.toLowerCase() === 'spoiler'));
  const initialCleanTags = (edit?.tags || []).filter((t) => t.toLowerCase() !== 'spoiler').join(', ');

  const [target, setTarget] = useState<LogTarget>(initialTarget);
  const [mbid, setMbid] = useState<string | null>(initialTarget.mbid || edit?.album?.mbid || null);
  const [searchQuery, setSearchQuery] = useState(
    initialTarget.title ? `${initialTarget.artist} ${initialTarget.title}`.trim() : ''
  );
  const [matches, setMatches] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [listenedAt, setListenedAt] = useState(
    edit?.listenedAt ? new Date(edit.listenedAt).toISOString().slice(0, 10) : todayISO()
  );
  const [rating, setRating] = useState<number | null>(edit ? edit.rating : null);
  const [review, setReview] = useState(edit?.review || '');
  const [liked, setLiked] = useState(Boolean(edit?.liked));
  const [relisten, setRelisten] = useState(Boolean(edit?.relisten));
  const [hasSpoiler, setHasSpoiler] = useState(initialHasSpoiler);
  const [tags, setTags] = useState(initialCleanTags);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const reviewRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (initialTarget.focusReview && reviewRef.current) {
      reviewRef.current.focus();
    }
  }, [initialTarget.focusReview]);

  useEffect(() => {
    if (mbid || target.suggestionId || isEditing) return;
    const q = searchQuery.trim();
    const t = window.setTimeout(() => {
      setSearching(true);
      api
        .searchAlbums(q)
        .then((r) => setMatches(r.slice(0, 8)))
        .catch(() => setMatches([]))
        .finally(() => setSearching(false));
    }, q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [searchQuery, mbid, target.suggestionId, isEditing]);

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
    if (!mbid && !target.suggestionId && !isEditing) {
      setError('Por favor selecciona un álbum para calificar');
      return;
    }

    const parsedTags = tags
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t && t.toLowerCase() !== 'spoiler');
    if (hasSpoiler && review.trim()) {
      parsedTags.push('spoiler');
    }

    setSaving(true);
    try {
      let entry: LogEntry;
      if (isEditing && edit) {
        entry = await api.updateEntry(edit._id, {
          rating,
          review: review.trim() || undefined,
          listenedAt: new Date(listenedAt).toISOString(),
          liked,
          relisten,
          tags: parsedTags,
        });
      } else if (target.suggestionId) {
        entry = await api.acceptSuggestion(target.suggestionId, {
          rating,
          review: review.trim() || undefined,
        });
      } else {
        entry = await api.createEntry({
          mbid: mbid!,
          rating,
          review: review.trim() || undefined,
          listenedAt: new Date(listenedAt).toISOString(),
          liked,
          relisten,
          tags: parsedTags,
        });
      }
      onSaved(entry);
    } catch (err) {
      setError(api.errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const needsAlbum = !mbid && !target.suggestionId && !isEditing;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal glass" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="log-modal-title">
        <button type="button" id="log-modal-close" className="modal__close" onClick={onClose} aria-label="Cerrar">
          ×
        </button>

        {/* Header */}
        <div className="modal__head">
          <img
            src={target.coverImage || edit?.album?.coverImage || FALLBACK_COVER}
            alt=""
            className="modal__cover"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_COVER;
            }}
          />
          <div className="grow">
            <span className="eyebrow eyebrow--green">
              {isEditing ? 'EDITAR VALORACIÓN Y RESEÑA' : 'REGISTRAR ESCUCHA'}
            </span>
            <h2 id="log-modal-title">{target.title || edit?.album?.title || 'Elige un álbum para valorar'}</h2>
            <p className="muted">{target.artist || edit?.album?.artist || 'Busca o selecciona un álbum'}</p>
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
                  <button type="button" key={m.mbid} className="match" onClick={() => selectAlbum(m)}>
                    <img
                      src={m.coverImage || FALLBACK_COVER}
                      alt=""
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_COVER;
                      }}
                    />
                    <span>
                      <strong>{m.title}</strong>
                      <small>
                        {m.artist} {m.releaseDate ? `· ${m.releaseDate.slice(0, 4)}` : ''}
                      </small>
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
                  <input
                    id="log-date"
                    type="date"
                    className="input"
                    value={listenedAt}
                    max={todayISO()}
                    onChange={(e) => setListenedAt(e.target.value)}
                  />
                </label>
              )}
              <div className="field">
                <span className="field__label">Tu valoración (desliza o pulsa)</span>
                <StarRating id="log-rating" value={rating} onChange={setRating} size={32} />
              </div>
            </div>

            <label className="field" htmlFor="log-review">
              <span className="field__label">Reseña o comentario</span>
              <textarea
                ref={reviewRef}
                id="log-review"
                className="input"
                rows={4}
                placeholder="¿Qué te transmitió este disco? Mejores canciones, producción, letras…"
                value={review}
                onChange={(e) => setReview(e.target.value)}
              />
            </label>

            {!target.suggestionId && (
              <>
                <label className="field" htmlFor="log-tags">
                  <span className="field__label">Etiquetas (crean mini-listas automáticas en tu perfil)</span>
                  <input
                    id="log-tags"
                    className="input"
                    placeholder="vinilo, noche, chill, gym, verano"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                  />
                  <div className="tag-suggestions">
                    {['vinilo', 'noche', 'chill', 'gym', 'verano', 'viaje', 'clásico'].map((sug) => {
                      const currentList = tags
                        .split(',')
                        .map((t) => t.trim().toLowerCase())
                        .filter(Boolean);
                      const isAdded = currentList.includes(sug);
                      return (
                        <button
                          key={sug}
                          type="button"
                          className={`chip chip--xs chip--toggle ${isAdded ? 'chip--on' : ''}`}
                          onClick={() => {
                            const next = isAdded
                              ? currentList.filter((t) => t !== sug)
                              : [...currentList, sug];
                            setTags(next.join(', '));
                          }}
                        >
                          {isAdded ? `✓ #${sug}` : `+ #${sug}`}
                        </button>
                      );
                    })}
                  </div>
                </label>
                <div className="toggles">
                  <button
                    type="button"
                    id="log-like"
                    className={`chip chip--toggle ${liked ? 'chip--on chip--like' : ''}`}
                    onClick={() => setLiked(!liked)}
                  >
                    {liked ? '♥ Favorito' : '♡ Favorito'}
                  </button>
                  <button
                    type="button"
                    id="log-relisten"
                    className={`chip chip--toggle ${relisten ? 'chip--on' : ''}`}
                    onClick={() => setRelisten(!relisten)}
                  >
                    {relisten ? '↻ Reescucha' : '↺ Primera escucha'}
                  </button>
                  {review.trim().length > 0 && (
                    <button
                      type="button"
                      id="log-spoiler"
                      className={`chip chip--toggle ${hasSpoiler ? 'chip--on chip--warn-toggle' : ''}`}
                      onClick={() => setHasSpoiler(!hasSpoiler)}
                    >
                      {hasSpoiler ? '⚠ Contiene spoilers' : '👁 Marcar spoilers'}
                    </button>
                  )}
                  {!isEditing && (
                    <button type="button" className="chip chip--ghost" onClick={() => setMbid(null)}>
                      Cambiar álbum
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {error && <p className="error">{error}</p>}

        <div className="modal__actions">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={saving} disabled={!mbid && !target.suggestionId && !isEditing}>
            {isEditing ? 'Guardar cambios' : 'Guardar valoración'}
          </Button>
        </div>
      </form>
    </div>
  );
}
