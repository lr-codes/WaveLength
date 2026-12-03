import type { LogEntry } from '../types';

export const formatDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export const yearOf = (iso?: string) => (iso ? iso.slice(0, 4) : '');

export const formatDuration = (ms?: number) => {
  if (!ms) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const todayISO = () => new Date().toISOString().slice(0, 10);

export const entryUsername = (e: LogEntry) => (typeof e.user === 'string' ? '' : e.user?.username || '');

export const FALLBACK_COVER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e1b4b"/><stop offset="1" stop-color="#3b1d3a"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="50" cy="50" r="22" fill="none" stroke="#f59e6b" stroke-opacity=".5" stroke-width="2"/><circle cx="50" cy="50" r="4" fill="#f59e6b" fill-opacity=".6"/></svg>',
  );

export const RATING_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
