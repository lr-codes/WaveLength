import { useEffect, useMemo, useState } from 'react';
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
  /** Álbumes ya escuchados/valorados por el usuario para sugerir primero y filtrar al instante. */
  localAlbums?: SearchResult[];
  onSelect: (result: SearchResult) => Promise<void>;
  onClear?: () => Promise<void>;
  onClose: () => void;
}

const normTxt = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Modal reutilizable de búsqueda rápida de álbum para «Escuchando ahora» y «Top 5 favoritos». */
export default function AlbumPickerModal({
  eyebrow,
  title,
  subtitle,
  canClear,
  clearLabel = 'Quitar actual',
  localAlbums = [],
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
        .then((r) => alive && setMatches(r.slice(0, 24)))
        .catch(() => alive && setMatches([]))
        .finally(() => alive && setSearching(false));
    }, q ? 280 : 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  // Coincidencias instantáneas en los propios álbumes del usuario (por título, artista o ambos)
  const localMatches = useMemo(() => {
    if (!localAlbums.length) return [];
    const q = query.trim();
    if (!q) return localAlbums.slice(0, 8);
    const words = normTxt(q)
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    if (!words.length) return [];
    return localAlbums
      .filter((a) => {
        const hay = normTxt(`${a.title} ${a.artist}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 8);
  }, [localAlbums, query]);

  // Fusionar coincidencias del diario primero + resultados del catálogo global sin duplicados
  const combinedMatches = useMemo(() => {
    const out: SearchResult[] = [];
    const seen = new Set<string>();
    const add = (m: SearchResult) => {
      const k = `${normTxt(m.artist).replace(/[^a-z0-9]/g, '')}|${normTxt(m.title).replace(/[^a-z0-9]/g, '')}`;
      if (!m.mbid || seen.has(k)) return;
      seen.add(k);
      out.push(m);
    };
    for (const m of localMatches) add(m);
    for (const m of matches || []) add(m);
    return out;
  }, [localMatches, matches]);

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
          placeholder="Busca por nombre de álbum o artista (ej: Blonde, Frank Ocean, OK Computer…)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {error && <p className="error">{error}</p>}

        {searching && combinedMatches.length === 0 ? (
          <div className="skeleton skeleton--row" />
        ) : combinedMatches.length > 0 ? (
          <div className={`match-list ${searching ? 'is-loading' : ''}`}>
            {combinedMatches.map((m) => (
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
