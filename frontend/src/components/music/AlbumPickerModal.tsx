import { useEffect, useState } from 'react';
import * as api from '../../services/api';
import Button from '../common/Button';
import { FALLBACK_COVER } from '../../utils/helpers';
import type { SearchResult } from '../../types';

interface Props {
  eyebrow: string;
  title: string;
  subtitle?: string;
  canClear?: boolean;
  clearLabel?: string;
  onSelect: (result: SearchResult) => Promise<void>;
  onClear?: () => Promise<void>;
  onClose: () => void;
}

/** Modal reutilizable de búsqueda rápida de álbum para «Escuchando ahora» y «Top 5 favoritos». */
export default function AlbumPickerModal({
  eyebrow,
  title,
  subtitle,
  canClear,
  clearLabel = 'Quitar actual',
  onSelect,
  onClear,
  onClose,
}: Props) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busyMbid, setBusyMbid] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    const q = query.trim();
    const t = window.setTimeout(() => {
      setSearching(true);
      api
        .searchAlbums(q)
        .then((r) => alive && setMatches(r.slice(0, 12)))
        .catch(() => alive && setMatches([]))
        .finally(() => alive && setSearching(false));
    }, q ? 300 : 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  const pick = async (m: SearchResult) => {
    if (busyMbid || clearing) return;
    setError('');
    setBusyMbid(m.mbid);
    try {
      await onSelect(m);
      onClose();
    } catch (err) {
      setError(api.errorMessage(err));
      setBusyMbid(null);
    }
  };

  const handleClear = async () => {
    if (!onClear || clearing) return;
    setError('');
    setClearing(true);
    try {
      await onClear();
      onClose();
    } catch (err) {
      setError(api.errorMessage(err));
      setClearing(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal glass stack" role="dialog" aria-modal="true" aria-label={title}>
        <button type="button" className="modal__close" onClick={onClose} aria-label="Cerrar">
          ×
        </button>

        <div>
          <span className="eyebrow eyebrow--green">{eyebrow}</span>
          <h2>{title}</h2>
          {subtitle && <p className="muted small">{subtitle}</p>}
        </div>

        <input
          type="search"
          className="input"
          autoFocus
          placeholder="Busca un álbum o artista (ej: Walls, Radiohead, Rosalía…)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {error && <p className="error">{error}</p>}

        {searching && !matches ? (
          <div className="skeleton skeleton--row" />
        ) : matches && matches.length > 0 ? (
          <div className="match-list">
            {matches.map((m) => (
              <button
                key={m.mbid}
                type="button"
                className="match"
                disabled={busyMbid !== null || clearing}
                onClick={() => pick(m)}
              >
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
                    {m.artist}
                    {m.releaseDate ? ` · ${m.releaseDate.slice(0, 4)}` : ''}
                  </small>
                </span>
                {busyMbid === m.mbid && <span className="spinner" aria-hidden />}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted small">No se encontraron álbumes para «{query}».</p>
        )}

        <div className="modal__actions">
          {canClear && onClear && (
            <Button type="button" variant="danger" size="sm" loading={clearing} onClick={handleClear}>
              {clearLabel}
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </div>
    </div>
  );
}
