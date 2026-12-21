import api, { fetchAllRows } from '../services/api';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { invalidateCache } from './cache';
import { NO_DIARY_TAG, normalizeTag } from './helpers';
import type { CsvImportResult, SearchResult } from '../types';

function parseTags(raw: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[|;,]/)) {
    const clean = normalizeTag(part);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

const VALID_ID_RE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|itunes-\d+|deezer-\d+)$/i;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');

/** Clave Unicode sin colisiones para deduplicar búsquedas (conserva escritura no latina y apodos entre `[...]`). */
const normKeyPart = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');

const makeLookupKey = (artist: string, title: string) =>
  `${normKeyPart(artist)}|${normKeyPart(title)}`;

const truthy = (v: unknown) => /^(true|1|yes|y|si|sí)$/i.test(String(v ?? '').trim());

export const DEFAULT_WISHLIST_TAGS = [
  'wishlist',
  'por escuchar',
  'por-escuchar',
  'para escuchar',
  'para-escuchar',
  'pendiente',
  'pendientes',
  'to listen',
  'to-listen',
  'listen later',
  'listen-later',
  'want to listen',
  'want-to-listen',
  'backlog',
  'queue',
  'wl',
];

const DEFAULT_WISHLIST_TAG_SET = new Set(DEFAULT_WISHLIST_TAGS.map(normalizeTag));

function matchesWishlistTag(tags: string[], customWishlistTags?: string[]): boolean {
  if (!tags.length) return false;
  const customSet =
    customWishlistTags && customWishlistTags.length > 0
      ? new Set(customWishlistTags.map(normalizeTag).filter(Boolean))
      : null;
  return tags.some((t) => {
    const clean = normalizeTag(t);
    if (!clean) return false;
    if (DEFAULT_WISHLIST_TAG_SET.has(clean)) return true;
    return Boolean(customSet && customSet.has(clean));
  });
}

function toRating(raw: unknown, divide = 1): number | null {
  const str = String(raw ?? '').trim().replace(',', '.');
  if (!str || !/^\d+(\.\d+)?$/.test(str)) return null;
  const n = Number(str);
  const maxAllowed = divide === 2 ? 10 : 5;
  if (!Number.isFinite(n) || n <= 0 || n > maxAllowed) return null;
  const scaled = n / divide;
  const rounded = Math.round(scaled * 2) / 2;
  if (rounded < 0.5 || rounded > 5) return null;
  return rounded;
}

const MAX_REVIEW_LENGTH = 10000;

function sanitizeReview(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > MAX_REVIEW_LENGTH ? trimmed.slice(0, MAX_REVIEW_LENGTH) : trimmed;
}

function toDateIso(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return undefined;
  const year = d.getUTCFullYear();
  if (year < 1900 || year > 2100) return undefined;
  return d.toISOString();
}

/** Parser RFC-4180 (BOM UTF-8, comillas escapadas, multilínea y delimitador `,` o `;`). */
export function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delim = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

export function parseRecords(text: string): { headers: string[]; records: Record<string, string>[] } {
  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) {
    throw new Error('El archivo CSV está vacío o no tiene filas de datos.');
  }
  const headers = matrix[0].map((h) => h.trim());
  const records = matrix.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cols[idx] ?? '').trim();
    });
    return obj;
  });
  return { headers, records };
}

function pick(rec: Record<string, string>, ...names: string[]): string {
  for (const n of names) {
    const key = Object.keys(rec).find((k) => k.trim().toLowerCase() === n.toLowerCase());
    if (key && rec[key]) return rec[key].trim();
  }
  return '';
}

interface ParsedRow {
  row: number;
  mbid: string | null;
  artist: string;
  title: string;
  releaseDate?: string;
  rating: number | null;
  review?: string;
  listenedAt?: string;
  relisten: boolean;
  liked: boolean;
  tags: string[];
  wantOnly: boolean;
  alsoWatchlist: boolean;
}

interface ResolvedAlbumMeta {
  dbId?: string;
  mbid: string;
  title: string;
  artist: string;
  coverImage: string;
  releaseDate?: string;
  primaryType?: string;
}

interface TagMergeOp {
  entryId: string;
  mergedTags: string[];
}

interface PreparedPlan {
  format: 'wavelength' | 'rym' | 'rym-html';
  toInsert: { item: ParsedRow; meta: ResolvedAlbumMeta }[];
  toWatchlist: ResolvedAlbumMeta[];
  tagsToUpdate: TagMergeOp[];
  skipped: number;
  duplicates: number;
  unmatched: CsvImportResult['unmatched'];
  preview: CsvImportResult['preview'];
}

// Caché en memoria entre la Vista Previa (dryRun) y Confirmar Importación: evita repetir TODAS las búsquedas
const preparedCache = new Map<string, PreparedPlan>();

function fileSignature(file: File, userId: string, wishlistTags?: string[]) {
  const wt = (wishlistTags || [])
    .map(normalizeTag)
    .filter(Boolean)
    .sort()
    .join('|');
  return `${userId}|${file.name}|${file.size}|${file.lastModified}|wt:${wt}`;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Importación cancelada por el usuario.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Importación cancelada por el usuario.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Importación cancelada por el usuario.', 'AbortError');
  }
}

function isRymPrintHtml(fileName: string, text: string): boolean {
  if (/\.html?$/i.test(fileName)) return true;
  const head = text.slice(0, 4000);
  if (/^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype\s+html|<html\b)/i.test(head)) return true;
  return head.includes('or_q_album') && head.includes('or_q_artist');
}

function cleanWs(raw: string): string {
  return raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Extrae el artista de una celda `td.or_q_artist` de RYM Print Page.
 * Si un artista en escritura no latina incluye `<span class="subtext">[Parannoul]</span>`,
 * usa el nombre romanizado para maximizar coincidencias en iTunes/Deezer/MusicBrainz.
 */
function extractRymArtist(td: Element | null): string {
  if (!td) return '';
  const clone = td.cloneNode(true) as Element;
  // Eliminar popups ocultos de RYM (`<div class="credited_list">`) que duplican los créditos de colaboraciones/orquestas
  clone.querySelectorAll('.credited_list').forEach((el) => el.remove());
  const artistLinks = Array.from(clone.querySelectorAll('a.artist'));
  for (const a of artistLinks) {
    const sub = a.querySelector('.subtext');
    if (!sub) continue;
    const romanized = cleanWs(sub.textContent || '').replace(/^\[|\]$/g, '').trim();
    sub.remove();
    const primary = cleanWs(a.textContent || '');
    if (romanized && !/[a-z]/i.test(primary)) {
      a.textContent = romanized;
    } else {
      a.textContent = primary;
    }
  }
  return cleanWs(clone.textContent || '');
}

/**
 * Extrae el título de `td.or_q_album`. Si el título principal no tiene letras latinas
 * y trae traducción/romanización entre corchetes o paréntesis (p. ej. `狂言 [Kyougen]`),
 * conserva la versión limpia para búsqueda y visualización.
 */
function extractRymTitle(td: Element | null): string {
  if (!td) return '';
  const link = td.querySelector('a.album') || td;
  return cleanWs(link.textContent || '');
}

function extractRymTags(td: Element | null): string[] {
  if (!td) return [];
  const anchors = Array.from(td.querySelectorAll('.or_q_tagcloud a, a[href*="/stag/"], a[href*="/tag/"]'));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of anchors) {
    const clean = normalizeTag(a.textContent || '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function extractRymReview(td: Element | null): string | undefined {
  if (!td) return undefined;
  const container = td.querySelector('.or_q_review') || td;
  const clone = container.cloneNode(true) as Element;
  clone
    .querySelectorAll('.track_rating_header, table.trackratings, script, style')
    .forEach((el) => el.remove());
  const text = cleanWs(clone.textContent || '');
  return text || undefined;
}

function detectRymWishlistPage(html: string, doc: Document): boolean {
  const urls: string[] = [];
  const savedMatch = html.match(/<!--\s*saved from url=\(\d+\)(https?:\/\/[^\s>]+)\s*-->/i);
  if (savedMatch?.[1]) urls.push(savedMatch[1]);
  const headerHref = doc.querySelector('th.or_q_header a[href]')?.getAttribute('href');
  if (headerHref) urls.push(headerHref);

  for (const u of urls) {
    const m = u.match(/\/collection(?:_p)?\/[^/?#]+\/([^?#]+)/i);
    if (!m?.[1]) continue;
    const tokens = m[1]
      .split(/[,/]/)
      .map((t) => decodeURIComponent(t).trim().toLowerCase())
      .filter(Boolean);
    if (tokens.some((t) => t === 'w' || t === 'wishlist')) return true;
  }
  return false;
}

/**
 * Parsea el archivo HTML guardado desde el botón oficial «Print this page» de Rate Your Music
 * (`https://rateyourmusic.com/collection_p/<usuario>/...`).
 * Soporta filas estándar y filas divididas en 2 `<tr>` (cuando el álbum tiene reseña o track ratings
 * y la columna `or_q_tags_td` baja a la segunda fila).
 */
export function parseRymPrintHtml(html: string, wishlistTags?: string[]): ParsedRow[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const pageIsWishlist = detectRymWishlistPage(html, doc);

  const tableRows = Array.from(doc.querySelectorAll('table.mbgen tr'));
  const allRows = tableRows.length > 0 ? tableRows : Array.from(doc.querySelectorAll('table tr'));

  const parsed: ParsedRow[] = [];
  const byAlbumId = new Map<string, ParsedRow>();
  let lastRow: ParsedRow | null = null;
  let itemIndex = 0;

  for (const tr of allRows) {
    const albumTd = tr.querySelector('td.or_q_album');
    if (albumTd) {
      itemIndex += 1;
      const artistTd = tr.querySelector('td.or_q_artist');
      const ratingTd = tr.querySelector('td.or_q_rating');
      const ownershipTd = tr.querySelector('td.or_q_ownership');
      const tagsTd = tr.querySelector('td.or_q_tags_td');

      const artist = extractRymArtist(artistTd);
      const title = extractRymTitle(albumTd);
      const ratingText = cleanWs(ratingTd?.textContent || '');
      const rating = toRating(ratingText, 1);
      const ownership = cleanWs(ownershipTd?.textContent || '').toLowerCase();
      const tags = extractRymTags(tagsTd);

      const isWishlist =
        pageIsWishlist ||
        ownership === 'w' ||
        ownership.includes('wishlist') ||
        matchesWishlistTag(tags, wishlistTags);

      const rowObj: ParsedRow = {
        row: itemIndex,
        mbid: null,
        artist,
        title,
        rating,
        review: undefined,
        listenedAt: undefined,
        relisten: false,
        liked: false,
        tags,
        wantOnly: isWishlist && rating == null,
        alsoWatchlist: isWishlist,
      };

      parsed.push(rowObj);
      lastRow = rowObj;

      const albumTitleAttr = albumTd.querySelector('a.album')?.getAttribute('title') || '';
      const idFromTitle = albumTitleAttr.match(/\[Album(\d+)\]/i)?.[1];
      const idFromRating = ratingTd?.getAttribute('id')?.match(/ratingl(\d+)/i)?.[1];
      const albumId = idFromTitle || idFromRating;
      if (albumId) byAlbumId.set(albumId, rowObj);
      continue;
    }

    // Fila de continuación (cuando RYM muestra reseña / track ratings + columna de tags en un segundo <tr>)
    const reviewTd = tr.querySelector('td.or_q_review_td');
    const tagsTd = tr.querySelector('td.or_q_tags_td');
    if (!reviewTd && !tagsTd) continue;

    const tagCloudId = tagsTd?.querySelector('.or_q_tagcloud')?.getAttribute('id')?.match(/tagl(\d+)/i)?.[1];
    const target = (tagCloudId && byAlbumId.get(tagCloudId)) || lastRow;
    if (!target) continue;

    const extraTags = extractRymTags(tagsTd);
    if (extraTags.length > 0) {
      target.tags = Array.from(new Set([...target.tags, ...extraTags]));
    }
    const review = sanitizeReview(extractRymReview(reviewTd));
    if (review) {
      target.review = review;
    }

    if (matchesWishlistTag(target.tags, wishlistTags)) {
      target.alsoWatchlist = true;
    }
    target.wantOnly = target.alsoWatchlist && target.rating == null && !target.review;
  }

  if (parsed.length === 0) {
    throw new Error(
      'No se encontraron álbumes en el archivo HTML. Asegúrate de guardarlo desde el botón «Print this page» de tu colección en Rate Your Music.'
    );
  }

  return parsed;
}

function buildSearchQueries(artist: string, title: string): { query: string; matchTitle: string }[] {
  const cleanTitle =
    title
      .replace(/\s*[-([\s]*(remaster(ed)?|deluxe|expanded|anniversary).*$/i, '')
      .trim() || title;

  const queries: { query: string; matchTitle: string }[] = [];
  const bracketMatch = cleanTitle.match(/^([^\[\(]+?)\s*[\[\(]([^\]\)]+)[\]\)]\s*$/);

  if (bracketMatch) {
    const mainPart = bracketMatch[1].trim();
    const altPart = bracketMatch[2].trim();
    if (!/[a-z]/i.test(mainPart) && /[a-z]/i.test(altPart)) {
      // Título en escritura no latina con romanización/traducción (p. ej. `狂言 [Kyougen]`)
      queries.push({ query: `${artist} ${mainPart}`.trim(), matchTitle: mainPart });
      queries.push({ query: `${artist} ${altPart}`.trim(), matchTitle: altPart });
    } else if (norm(mainPart) === norm(artist) && altPart) {
      // Álbumes homónimos con apodo entre corchetes (ej. `Led Zeppelin [IV]`, `Kyuss [Welcome to Sky Valley]`, `Autechre [LP5]`)
      queries.push({ query: `${artist} ${altPart}`.trim(), matchTitle: altPart });
      queries.push({ query: `${artist} ${mainPart}`.trim(), matchTitle: mainPart });
    } else {
      queries.push({ query: `${artist} ${mainPart}`.trim(), matchTitle: mainPart });
    }
  } else {
    queries.push({ query: `${artist} ${cleanTitle}`.trim(), matchTitle: cleanTitle });
  }

  return queries;
}

interface RateLimitState {
  cooldownUntil: number;
  consecutiveHits: number;
}

async function fastSearchAlbum(
  artist: string,
  title: string,
  rateState: RateLimitState,
  signal?: AbortSignal
): Promise<ResolvedAlbumMeta | null> {
  const candidates = buildSearchQueries(artist, title);
  const delays = [0, 1400, 3000, 5500];
  const aNorm = norm(artist);

  for (const { query: q, matchTitle } of candidates) {
    const tNorm = norm(matchTitle);
    for (let attempt = 0; attempt < delays.length; attempt++) {
      throwIfAborted(signal);
      const waitFromCooldown = rateState.cooldownUntil - Date.now();
      const waitMs = Math.max(delays[attempt], waitFromCooldown > 0 ? waitFromCooldown : 0);
      if (waitMs > 0) await sleep(waitMs, signal);

      try {
        const res = await api.get<{ results: SearchResult[]; rateLimited?: boolean }>('/search', {
          params: { q, fast: '1' },
          timeout: 12000,
          signal,
        });
        const results = res.data?.results || [];

        if (res.data?.rateLimited && results.length === 0) {
          rateState.consecutiveHits += 1;
          const backoff = Math.min(10000, 1500 * Math.pow(1.6, Math.min(rateState.consecutiveHits - 1, 4)));
          rateState.cooldownUntil = Math.max(rateState.cooldownUntil, Date.now() + backoff);
          if (attempt < delays.length - 1) continue;
          return null;
        }

        rateState.consecutiveHits = 0;

        const best =
          (tNorm &&
            results.find((r) => norm(r.title) === tNorm && (!aNorm || norm(r.artist).includes(aNorm)))) ||
          (tNorm &&
            results.find(
              (r) =>
                (norm(r.title).includes(tNorm) || tNorm.includes(norm(r.title))) &&
                (!aNorm || norm(r.artist).includes(aNorm))
            )) ||
          (tNorm && results.find((r) => norm(r.title) === tNorm)) ||
          results.find((r) => !aNorm || norm(r.artist).includes(aNorm)) ||
          results[0];

        if (best) {
          return {
            mbid: best.mbid,
            title: best.title,
            artist: best.artist,
            coverImage: best.coverImage || '',
            releaseDate: best.releaseDate,
            primaryType: best.primaryType || 'Album',
          };
        }
        break; // Sin resultados para esta variante, probar siguiente variante si existe
      } catch (err: any) {
        if (signal?.aborted || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
          throw new DOMException('Importación cancelada por el usuario.', 'AbortError');
        }
        rateState.consecutiveHits += 1;
        const backoff = Math.min(10000, 1500 * Math.pow(1.6, Math.min(rateState.consecutiveHits - 1, 4)));
        rateState.cooldownUntil = Math.max(rateState.cooldownUntil, Date.now() + backoff);
        // Reintenta ante rate limit (429), timeout o fallo temporal de red
        if (attempt === delays.length - 1) break;
      }
    }
  }
  return null;
}

/** Ejecuta tareas en paralelo con un pool de concurrencia fija y espaciado opcional para evitar rate-limits. */
async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  onStep?: (done: number, total: number) => void,
  options?: { spacingMs?: number; signal?: AbortSignal }
) {
  let nextIdx = 0;
  let done = 0;
  const total = items.length;
  const spacingMs = options?.spacingMs ?? 0;
  const signal = options?.signal;

  async function next() {
    while (nextIdx < total) {
      throwIfAborted(signal);
      const idx = nextIdx++;
      await worker(items[idx]);
      done += 1;
      onStep?.(done, total);
      if (spacingMs > 0 && nextIdx < total) {
        await sleep(spacingMs, signal);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, () => next());
  await Promise.all(workers);
}

async function buildPlan(
  file: File,
  userId: string,
  onProgress?: (done: number, total: number, phase: string) => void,
  wishlistTags?: string[],
  signal?: AbortSignal
): Promise<PreparedPlan> {
  throwIfAborted(signal);
  const text = await file.text();
  throwIfAborted(signal);
  let format: 'wavelength' | 'rym' | 'rym-html';
  let rows: ParsedRow[];

  if (isRymPrintHtml(file.name, text)) {
    format = 'rym-html';
    rows = parseRymPrintHtml(text, wishlistTags);
  } else {
    const { headers, records } = parseRecords(text);

    const isRym = headers.some(
      (h) => h.toLowerCase().includes('rym album') || h.toLowerCase() === 'first name'
    );
    format = isRym ? 'rym' : 'wavelength';

    let rymMaxRating = isRym ? 0 : 5;
    if (isRym) {
      for (const r of records) {
        const s = pick(r, 'Rating').replace(',', '.');
        if (!/^\d+(\.\d+)?$/.test(s)) continue;
        const v = Number(s);
        if (Number.isFinite(v) && v > rymMaxRating && v <= 10) {
          rymMaxRating = v;
        }
      }
    }
    const rymDivide = isRym && rymMaxRating > 5 ? 2 : 1;

    rows = records.map((r, i) => {
      if (format === 'rym') {
        const artist =
          [pick(r, 'First Name'), pick(r, 'Last Name')].filter(Boolean).join(' ') ||
          [pick(r, 'First Name localized'), pick(r, 'Last Name localized')].filter(Boolean).join(' ') ||
          pick(r, 'Artist');
        const rating = toRating(pick(r, 'Rating'), rymDivide);
        const review = sanitizeReview(pick(r, 'Review'));
        const listenedAt = toDateIso(pick(r, 'Purchase Date', 'Date'));
        const rawTags = pick(r, 'Tags', 'Tag', 'Etiquetas', 'RYM Tags', 'Labels');
        const parsedTags = parseTags(rawTags);
        const ownership = pick(r, 'Ownership').toLowerCase();
        const isWishlist =
          ownership === 'w' ||
          ownership === 'wishlist' ||
          truthy(pick(r, 'want_to_listen', 'wishlist')) ||
          matchesWishlistTag(parsedTags, wishlistTags);
        const wantOnly = isWishlist && rating == null && !review;
        return {
          row: i + 2,
          mbid: null,
          artist,
          title: pick(r, 'Title'),
          releaseDate: pick(r, 'Release_Date') || undefined,
          rating,
          review,
          listenedAt,
          relisten: false,
          liked: false,
          tags: parsedTags,
          wantOnly,
          alsoWatchlist: isWishlist,
        };
      }

      const rawMbid = pick(r, 'mbid');
      const rating = toRating(pick(r, 'rating', 'nota'));
      const review = sanitizeReview(pick(r, 'review', 'reseña', 'resena'));
      const listenedAt = toDateIso(pick(r, 'listened_at', 'fecha', 'date'));
      const rawTags = pick(r, 'tags', 'tag', 'etiquetas', 'rym tags', 'labels');
      const parsedTags = parseTags(rawTags);
      const isWishlist =
        truthy(pick(r, 'want_to_listen', 'wishlist')) ||
        matchesWishlistTag(parsedTags, wishlistTags);
      return {
        row: i + 2,
        mbid: VALID_ID_RE.test(rawMbid) ? rawMbid : null,
        artist: pick(r, 'artist', 'artista'),
        title: pick(r, 'title', 'titulo', 'título', 'album', 'álbum'),
        releaseDate: pick(r, 'release_date') || undefined,
        rating,
        review,
        listenedAt,
        relisten: truthy(pick(r, 'relisten', 'reescucha')),
        liked: truthy(pick(r, 'liked', 'favorito')),
        tags: parsedTags,
        wantOnly: isWishlist && rating == null && !review && !listenedAt,
        alsoWatchlist: isWishlist,
      };
    });
  }

  // 1. Pre-cargar en paralelo (paginado en lotes de 1.000): entradas existentes, watchlist y caché de álbumes
  throwIfAborted(signal);
  onProgress?.(0, rows.length, 'Comprobando caché en base de datos');
  const [existingEntries, existingWatchlist, dbAlbums] = await Promise.all([
    fetchAllRows<any>((from, to) =>
      supabase
        .from('log_entries')
        .select('id, listened_at, tags, album:albums!log_entries_album_id_fkey(mbid)')
        .eq('user_id', userId)
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from('watchlist')
        .select('album:albums(mbid)')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from('albums')
        .select('id, mbid, title, artist, cover_image, release_date, primary_type')
        .order('id', { ascending: true })
        .range(from, to)
    ),
  ]);

  const existingDaySet = new Set<string>();
  const existingMbidSet = new Set<string>();
  const existingByMbid = new Map<string, { id: string; tags: string[] }[]>();
  for (const er of existingEntries || []) {
    const m = (er as any).album?.mbid;
    if (!m) continue;
    existingMbidSet.add(m);
    const day = er.listened_at ? new Date(er.listened_at).toISOString().slice(0, 10) : '';
    existingDaySet.add(`${m}|${day}`);
    const list = existingByMbid.get(m) || [];
    list.push({ id: er.id, tags: Array.isArray(er.tags) ? er.tags : [] });
    existingByMbid.set(m, list);
  }

  const existingWatchMbidSet = new Set<string>();
  for (const w of existingWatchlist || []) {
    const m = (w as any).album?.mbid;
    if (m) existingWatchMbidSet.add(m);
  }

  // Mapa rápido en memoria con álbumes ya existentes en Supabase (0 ms por hit)
  const knownByMbid = new Map<string, ResolvedAlbumMeta>();
  const knownByKey = new Map<string, ResolvedAlbumMeta>();
  for (const a of dbAlbums || []) {
    const meta: ResolvedAlbumMeta = {
      dbId: a.id,
      mbid: a.mbid,
      title: a.title,
      artist: a.artist,
      coverImage: a.cover_image || '',
      releaseDate: a.release_date || undefined,
      primaryType: a.primary_type || 'Album',
    };
    knownByMbid.set(a.mbid, meta);
    knownByKey.set(makeLookupKey(a.artist, a.title), meta);
  }

  // 2. Identificar las claves únicas que realmente necesitan consulta externa
  const uniqueToLookup = new Map<string, { artist: string; title: string }>();
  for (const item of rows) {
    if (!item.title && !item.mbid) continue;
    if (item.mbid) {
      if (!knownByMbid.has(item.mbid)) {
        knownByMbid.set(item.mbid, {
          mbid: item.mbid,
          title: item.title || item.mbid,
          artist: item.artist || 'Artista desconocido',
          coverImage: '',
          releaseDate: item.releaseDate,
          primaryType: 'Album',
        });
      }
      continue;
    }
    const key = makeLookupKey(item.artist, item.title);
    if (!knownByKey.has(key) && !uniqueToLookup.has(key)) {
      uniqueToLookup.set(key, { artist: item.artist, title: item.title });
    }
  }

  // 3. Resolver en paralelo con control adaptativo de rate-limit (4 workers espaciados en lotes grandes)
  const lookupList = Array.from(uniqueToLookup.entries());
  const lookupResults = new Map<string, ResolvedAlbumMeta | null>();

  if (lookupList.length > 0) {
    const isLarge = lookupList.length > 50;
    const rateState: RateLimitState = { cooldownUntil: 0, consecutiveHits: 0 };
    await runPool(
      lookupList,
      isLarge ? 4 : 6,
      async ([key, { artist, title }]) => {
        const found = await fastSearchAlbum(artist, title, rateState, signal);
        // Si el mbid resuelto ya existía en Supabase, heredar su dbId para ahorrar upserts
        if (found && !found.dbId) {
          const cached = knownByMbid.get(found.mbid);
          if (cached?.dbId) found.dbId = cached.dbId;
        }
        lookupResults.set(key, found);
      },
      (done, total) => onProgress?.(done, total, 'Buscando álbumes en catálogo'),
      { spacingMs: isLarge ? 75 : 0, signal }
    );
  }

  // 4. Armar plan final con deduplicación, Wishlist y fusión inteligente de etiquetas
  let skipped = 0;
  let duplicates = 0;
  const unmatched: CsvImportResult['unmatched'] = [];
  const preview: CsvImportResult['preview'] = [];
  const toInsert: PreparedPlan['toInsert'] = [];
  const toWatchlistMap = new Map<string, ResolvedAlbumMeta>();
  const tagMergeMap = new Map<string, Set<string>>(); // entryId -> merged tags
  const seenInFile = new Set<string>();

  for (const item of rows) {
    if (!item.title && !item.mbid) {
      skipped += 1;
      continue;
    }

    let meta: ResolvedAlbumMeta | null = null;
    if (item.mbid) {
      meta = knownByMbid.get(item.mbid) || null;
    } else {
      const key = makeLookupKey(item.artist, item.title);
      meta = knownByKey.get(key) || lookupResults.get(key) || null;
    }

    if (!meta) {
      if (preview.length < 40) {
        preview.push({
          artist: item.artist || 'Desconocido',
          title: item.title || 'Sin título',
          rating: item.rating,
          mbid: null,
          tags: item.tags,
          wantOnly: item.wantOnly,
        });
      }
      unmatched.push({ row: item.row, artist: item.artist, title: item.title });
      continue;
    }

    let addedToWatch = false;
    if ((item.wantOnly || item.alsoWatchlist) && !existingWatchMbidSet.has(meta.mbid) && !toWatchlistMap.has(meta.mbid)) {
      toWatchlistMap.set(meta.mbid, meta);
      addedToWatch = true;
    }

    // Si es exclusivamente Wishlist (sin nota/reseña), no crear entrada falsa en el diario
    if (item.wantOnly) {
      // Si además traía tags y ya existe en el diario, fusionar esos tags
      let mergedAnyTag = false;
      if (item.tags.length > 0 && existingByMbid.has(meta.mbid)) {
        for (const existing of existingByMbid.get(meta.mbid) || []) {
          const curSet = tagMergeMap.get(existing.id) || new Set(existing.tags.map(normalizeTag).filter(Boolean));
          const before = curSet.size;
          for (const t of item.tags) curSet.add(t);
          if (curSet.size > before) {
            tagMergeMap.set(existing.id, curSet);
            mergedAnyTag = true;
          }
        }
      }
      if (!addedToWatch && !mergedAnyTag) {
        duplicates += 1;
      }
      if (preview.length < 40) {
        preview.push({
          artist: item.artist || meta.artist || 'Desconocido',
          title: item.title || meta.title || 'Sin título',
          rating: item.rating,
          mbid: meta.mbid,
          tags: item.tags,
          wantOnly: true,
        });
      }
      continue;
    }

    const day = item.listenedAt ? item.listenedAt.slice(0, 10) : '';
    const dedupKey = `${meta.mbid}|${day}`;
    const isDup =
      (day ? existingDaySet.has(dedupKey) : existingMbidSet.has(meta.mbid)) ||
      seenInFile.has(dedupKey);

    if (isDup) {
      // Si el álbum ya existe en el diario pero el CSV trae etiquetas nuevas, fusionarlas sin duplicar
      let mergedAnyTag = false;
      if (item.tags.length > 0 && existingByMbid.has(meta.mbid)) {
        for (const existing of existingByMbid.get(meta.mbid) || []) {
          const curSet = tagMergeMap.get(existing.id) || new Set(existing.tags.map(normalizeTag).filter(Boolean));
          const before = curSet.size;
          for (const t of item.tags) curSet.add(t);
          if (curSet.size > before) {
            tagMergeMap.set(existing.id, curSet);
            mergedAnyTag = true;
          }
        }
      }
      if (!mergedAnyTag && !addedToWatch) {
        duplicates += 1;
      }
      if (preview.length < 40) {
        preview.push({
          artist: item.artist || meta.artist || 'Desconocido',
          title: item.title || meta.title || 'Sin título',
          rating: item.rating,
          mbid: meta.mbid,
          tags: item.tags,
          tagsMergeOnly: mergedAnyTag,
        });
      }
      continue;
    }

    if (preview.length < 40) {
      preview.push({
        artist: item.artist || meta.artist || 'Desconocido',
        title: item.title || meta.title || 'Sin título',
        rating: item.rating,
        mbid: meta.mbid,
        tags: item.tags,
      });
    }

    seenInFile.add(dedupKey);
    toInsert.push({ item, meta });
  }

  const tagsToUpdate: TagMergeOp[] = Array.from(tagMergeMap.entries()).map(([entryId, set]) => ({
    entryId,
    mergedTags: Array.from(set),
  }));

  return {
    format,
    toInsert,
    toWatchlist: Array.from(toWatchlistMap.values()),
    tagsToUpdate,
    skipped,
    duplicates,
    unmatched,
    preview,
  };
}

/**
 * Ejecuta escrituras por lotes de forma resiliente:
 * 1) Reintenta una vez ante timeout o fallo transitorio de Supabase.
 * 2) Si el lote sigue fallando y tiene más de 1 elemento, lo divide por la mitad recursivamente
 *    para aislar cualquier fila problemática o aliviar timeouts de triggers en colecciones de 1.500+ álbumes.
 */
async function writeResilientBatch<T>(
  batch: T[],
  writer: (slice: T[]) => Promise<void>,
  onFailed?: (count: number) => void
): Promise<number> {
  if (batch.length === 0) return 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writer(batch);
      return batch.length;
    } catch {
      if (attempt === 0) {
        await sleep(800);
      }
    }
  }
  if (batch.length === 1) {
    onFailed?.(1);
    return 0;
  }
  const mid = Math.ceil(batch.length / 2);
  const left = await writeResilientBatch(batch.slice(0, mid), writer, onFailed);
  const right = await writeResilientBatch(batch.slice(mid), writer, onFailed);
  return left + right;
}

export async function runCsvImport(
  file: File,
  dryRun: boolean,
  onProgress?: (done: number, total: number, phase?: string) => void,
  wishlistTags?: string[],
  signal?: AbortSignal
): Promise<CsvImportResult> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase no está configurado para importar CSV.');
  }

  const { data: authData } = await supabase.auth.getUser();
  const userId = authData?.user?.id;
  if (!userId) throw new Error('Inicia sesión para importar tu diario CSV.');

  const sig = fileSignature(file, userId, wishlistTags);

  // Reutilizar plan ya resuelto durante la vista previa (evita repetir las búsquedas al confirmar)
  let plan = !dryRun ? preparedCache.get(sig) : undefined;
  if (!plan) {
    plan = await buildPlan(file, userId, onProgress, wishlistTags, signal);
    preparedCache.set(sig, plan);
  }

  if (dryRun) {
    return {
      format: plan.format,
      imported: plan.toInsert.length,
      watchlistAdded: plan.toWatchlist.length,
      tagsUpdated: plan.tagsToUpdate.length,
      skipped: plan.skipped,
      duplicates: plan.duplicates,
      unmatched: plan.unmatched,
      preview: plan.preview,
    };
  }

  // Invalidar caché del plan antes de escribir: evita re-insertar duplicados si el usuario reintenta tras un corte
  preparedCache.delete(sig);

  // 1. BULK UPSERT solo de los álbumes nuevos (los ya existentes en Supabase reutilizan su dbId directamente)
  const mbidToUuid = new Map<string, string>();
  const albumsToUpsertMap = new Map<string, ResolvedAlbumMeta>();

  const registerAlbum = (meta: ResolvedAlbumMeta) => {
    if (meta.dbId) {
      mbidToUuid.set(meta.mbid, meta.dbId);
    } else if (!albumsToUpsertMap.has(meta.mbid)) {
      albumsToUpsertMap.set(meta.mbid, meta);
    }
  };
  for (const { meta } of plan.toInsert) registerAlbum(meta);
  for (const meta of plan.toWatchlist) registerAlbum(meta);

  const albumsToUpsert = Array.from(albumsToUpsertMap.values());

  const CHUNK_ALBUMS = 50;
  const CHUNK_ENTRIES = 35; // Lotes seguros frente al statement_timeout de 8s de Supabase con triggers por fila
  const CHUNK_WATCHLIST = 50;
  const totalSteps =
    albumsToUpsert.length + plan.toInsert.length + plan.toWatchlist.length + plan.tagsToUpdate.length;
  let completed = 0;
  let failedCount = 0;

  for (let i = 0; i < albumsToUpsert.length; i += CHUNK_ALBUMS) {
    const batch = albumsToUpsert.slice(i, i + CHUNK_ALBUMS).map((m) => ({
      mbid: m.mbid,
      title: (m.title || '').trim() || m.mbid,
      artist: (m.artist || '').trim() || 'Artista desconocido',
      cover_image: m.coverImage || '',
      release_date: m.releaseDate || null,
      primary_type: m.primaryType || 'Album',
    }));

    await writeResilientBatch(
      batch,
      async (slice) => {
        const { data: upserted, error: upErr } = await supabase
          .from('albums')
          .upsert(slice, { onConflict: 'mbid' })
          .select('id, mbid');
        if (upErr) throw new Error(upErr.message);
        for (const row of upserted || []) {
          mbidToUuid.set(row.mbid, row.id);
        }
      },
      (n) => {
        failedCount += n;
      }
    );

    completed += batch.length;
    onProgress?.(completed, totalSteps, 'Guardando álbumes en lote');
  }

  // 2. BULK INSERT de todas las entradas en lotes resilientes de 35
  // Si la fila NO trae fecha concreta de escucha, se guarda en colección (con nota, reseña y etiquetas)
  // pero marcada con NO_DIARY_TAG para no saturar el diario ni distorsionar las estadísticas mensuales/anuales.
  const logPayload: any[] = [];
  for (const { item, meta } of plan.toInsert) {
    const albumUuid = mbidToUuid.get(meta.mbid);
    if (!albumUuid) continue;
    const finalTags = item.listenedAt
      ? item.tags
      : Array.from(new Set([...item.tags, NO_DIARY_TAG]));
    logPayload.push({
      user_id: userId,
      album_id: albumUuid,
      rating: item.rating,
      review: sanitizeReview(item.review) || null,
      listened_at: item.listenedAt || new Date().toISOString(),
      relisten: item.relisten,
      liked: item.liked,
      tags: finalTags,
    });
  }

  let importedCount = 0;
  for (let i = 0; i < logPayload.length; i += CHUNK_ENTRIES) {
    const batch = logPayload.slice(i, i + CHUNK_ENTRIES);
    const written = await writeResilientBatch(
      batch,
      async (slice) => {
        const { error: insErr } = await supabase.from('log_entries').insert(slice);
        if (insErr) throw new Error(insErr.message);
      },
      (n) => {
        failedCount += n;
      }
    );
    importedCount += written;
    completed += batch.length;
    onProgress?.(completed, totalSteps, 'Guardando valoraciones en lote');
  }

  // 3. BULK UPSERT del Wishlist a "Por escuchar" (watchlist)
  const watchPayload: { user_id: string; album_id: string }[] = [];
  for (const meta of plan.toWatchlist) {
    const albumUuid = mbidToUuid.get(meta.mbid);
    if (!albumUuid) continue;
    watchPayload.push({ user_id: userId, album_id: albumUuid });
  }

  let watchlistAddedCount = 0;
  for (let i = 0; i < watchPayload.length; i += CHUNK_WATCHLIST) {
    const batch = watchPayload.slice(i, i + CHUNK_WATCHLIST);
    const written = await writeResilientBatch(
      batch,
      async (slice) => {
        const { error: wlErr } = await supabase
          .from('watchlist')
          .upsert(slice, { onConflict: 'user_id,album_id' });
        if (wlErr) throw new Error(wlErr.message);
      },
      (n) => {
        failedCount += n;
      }
    );
    watchlistAddedCount += written;
    completed += batch.length;
    onProgress?.(completed, totalSteps, 'Guardando lista «Por escuchar»');
  }

  // 4. Fusionar etiquetas en álbumes ya existentes en el diario
  let tagsUpdatedCount = 0;
  if (plan.tagsToUpdate.length > 0) {
    await runPool(
      plan.tagsToUpdate,
      6,
      async (op) => {
        const { error: tagErr } = await supabase
          .from('log_entries')
          .update({ tags: op.mergedTags })
          .eq('id', op.entryId)
          .eq('user_id', userId);
        if (!tagErr) tagsUpdatedCount += 1;
      },
      (done) => {
        onProgress?.(completed + done, totalSteps, 'Fusionando etiquetas en álbumes existentes');
      }
    );
    completed += plan.tagsToUpdate.length;
  }

  // Invalidar cachés locales para que el perfil/diario/colección muestren los nuevos álbumes al instante
  invalidateCache();

  return {
    format: plan.format,
    imported: importedCount,
    watchlistAdded: watchlistAddedCount,
    tagsUpdated: tagsUpdatedCount,
    failedCount: failedCount > 0 ? failedCount : undefined,
    skipped: plan.skipped,
    duplicates: plan.duplicates,
    unmatched: plan.unmatched,
    preview: plan.preview,
  };
}
