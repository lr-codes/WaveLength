import type { LogEntry, WatchlistPriority } from '../types';

export const NO_DIARY_TAG = '__no_diary';

export const normalizeTag = (raw: string) =>
  raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim().toLowerCase();

export const isInternalTag = (raw: string) => {
  const c = normalizeTag(raw);
  return c === 'spoiler' || c === NO_DIARY_TAG;
};

export const isCollectionOnlyEntry = (entry: { tags?: string[] }) =>
  Boolean(entry.tags?.some((t) => normalizeTag(t) === NO_DIARY_TAG));

export const parseTagTokens = (raw: string): string[] =>
  Array.from(
    new Set(
      raw
        .split(/[,;]+/)
        .map(normalizeTag)
        .filter((t) => t && !isInternalTag(t))
    )
  );

export const WATCHLIST_PRIORITIES: { value: WatchlistPriority; label: string; desc: string }[] = [
  { value: 4, label: 'Urgente', desc: 'Escuchar cuanto antes' },
  { value: 3, label: 'Alta', desc: 'Muchas ganas de escucharlo' },
  { value: 2, label: 'Normal', desc: 'Prioridad estándar' },
  { value: 1, label: 'Baja', desc: 'Sin prisa, cuando surja' },
];

export const priorityMeta = (p?: WatchlistPriority | number | null) => {
  const n = Number(p);
  return WATCHLIST_PRIORITIES.find((x) => x.value === n) || WATCHLIST_PRIORITIES[2];
};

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

export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;

/** Recorta y comprime una imagen local a un avatar cuadrado (256x256 JPEG) en base64. */
export function compressAvatarFile(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecciona un archivo de imagen válido (JPG, PNG, WebP…)'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo procesar la imagen'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas no disponible'));
          return;
        }
        // Recorte centrado 1:1
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const CREATOR_EMAILS = new Set(['ruizllamasluis@gmail.com']);
const CREATOR_USERNAMES = new Set(
  [
    'lucho_luchez',
    ...(import.meta.env.VITE_CREATOR_USERNAME
      ? String(import.meta.env.VITE_CREATOR_USERNAME).split(',')
      : []),
  ]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

/** Identifica en exclusiva al creador y desarrollador de Wavelength. */
export function isCreatorAccount(username?: string | null, email?: string | null): boolean {
  if (email && CREATOR_EMAILS.has(email.trim().toLowerCase())) return true;
  if (username && CREATOR_USERNAMES.has(username.trim().toLowerCase())) return true;
  return false;
}
