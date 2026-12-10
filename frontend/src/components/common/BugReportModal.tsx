import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import * as api from '../../services/api';
import type { BugReportCategory } from '../../types';
import Button from './Button';

const CREATOR_EMAIL = 'ruizllamasluis@gmail.com';

export const BUG_CATEGORIES: { value: BugReportCategory; label: string }[] = [
  { value: 'visual', label: 'Error visual' },
  { value: 'crash', label: 'Fallo / no carga' },
  { value: 'spotify', label: 'Spotify' },
  { value: 'profile', label: 'Perfil / álbumes' },
  { value: 'other', label: 'Otro' },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

function getDeviceSummary(): string {
  if (typeof window === 'undefined') return '';
  const w = window.innerWidth;
  const h = window.innerHeight;
  const ua = navigator.userAgent || '';
  const platform = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac/i.test(ua)
          ? 'macOS'
          : 'Web';
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return `${platform}${standalone ? ' (PWA)' : ''} · ${w}×${h}`;
}

export default function BugReportModal({ open, onClose }: Props) {
  const { user } = useAuth();
  const [category, setCategory] = useState<BugReportCategory>('visual');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setSent(false);
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const pageUrl =
    typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/';
  const deviceInfo = getDeviceSummary();

  const mailtoHref = `mailto:${CREATOR_EMAIL}?subject=${encodeURIComponent(
    `[Wavelength Bug] ${title.trim() || 'Reporte de problema'}`
  )}&body=${encodeURIComponent(
    `Categoría: ${category}\nPágina: ${pageUrl}\nDispositivo: ${deviceInfo}\nUsuario: ${user ? `@${user.username}` : 'anónimo'}\n\nDescripción:\n${description.trim()}`
  )}`;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!title.trim() || !description.trim()) {
      setError('Escribe un título breve y explica qué ha ocurrido.');
      return;
    }
    setSending(true);
    try {
      await api.submitBugReport({
        category,
        title,
        description,
        pageUrl,
        deviceInfo,
        user,
      });
      setSent(true);
      setTitle('');
      setDescription('');
    } catch (err) {
      setError(api.errorMessage(err, 'No se pudo enviar el reporte.'));
    } finally {
      setSending(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal bug-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bug-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal__head">
          <div>
            <h2 id="bug-modal-title">🐛 Reportar un bug</h2>
            <p className="muted small">Tu aviso llegará directamente al creador de Wavelength.</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Cerrar"
          >
            ✕
          </button>
        </div>

        {sent ? (
          <div className="bug-modal__success">
            <div className="bug-modal__success-icon" aria-hidden="true">✓</div>
            <h3>¡Reporte enviado!</h3>
            <p className="muted small">
              Muchas gracias por avisar. Lo revisaré cuanto antes.
            </p>
            <div className="modal__actions">
              <Button onClick={onClose}>Cerrar</Button>
            </div>
          </div>
        ) : (
          <form className="stack" onSubmit={handleSubmit}>
            <div className="field">
              <span className="field__label">Tipo de problema</span>
              <div className="bug-cat-chips">
                {BUG_CATEGORIES.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    className={`chip chip--toggle ${category === c.value ? 'chip--on' : ''}`}
                    onClick={() => setCategory(c.value)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span className="field__label">Título breve</span>
              <input
                type="text"
                className="input"
                maxLength={140}
                placeholder="Ej. No aparece el disco en el perfil de un amigo"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span className="field__label">¿Qué ha pasado?</span>
              <textarea
                className="input"
                rows={4}
                maxLength={2000}
                placeholder="Cuéntame en qué pantalla estabas, qué esperabas que pasara y qué ocurrió…"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </label>

            <div className="bug-modal__context muted small">
              Se adjunta automáticamente: <code>{pageUrl}</code> · {deviceInfo}
              {user ? ` · @${user.username}` : ''}
            </div>

            {error && (
              <div className="toast toast--err toast--inline">
                <div>{error}</div>
                <a href={mailtoHref} className="bug-modal__mailto">
                  Enviar por correo electrónico →
                </a>
              </div>
            )}

            <div className="modal__actions">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" loading={sending}>
                Enviar reporte
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
