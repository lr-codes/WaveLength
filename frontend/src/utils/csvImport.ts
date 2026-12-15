import api, { fetchAllRows } from '../services/api';
import { supabase, isSupabaseConfigured } from '../services/supabase';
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

function toDateIso(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Parser RFC-4180 (BOM UTF-8, comillas escapadas, multilínea y delimitador `,` o `;`). */
function parseCsvMatrix(text: string): string[][] {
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

function parseRecords(text: string): { headers: string[]; records: Record<string, string>[] } {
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
    const review = extractRymReview(reviewTd);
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
    } else {
      queries.push({ query: `${artist} ${mainPart}`.trim(), matchTitle: mainPart });
    }
  } else {
    queries.push({ query: `${artist} ${cleanTitle}`.trim(), matchTitle: cleanTitle });
  }

  return queries;
}

async function fastSearchAlbum(artist: string, title: string): Promise<ResolvedAlbumMeta | null> {
  const candidates = buildSearchQueries(artist, title);
  const delays = [0, 600, 1500];
  const aNorm = norm(artist);

  for (const { query: q, matchTitle } of candidates) {
    const tNorm = norm(matchTitle);
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) await sleep(delays[attempt]);
      try {
        const res = await api.get<{ results: SearchResult[] }>('/search', {
          params: { q, fast: '1' },
        });
        const results = res.data?.results || [];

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
      } catch {
        // Reintenta ante rate limit (429), timeout o fallo temporal de red
        if (attempt === delays.length - 1) break;
      }
    }
  }
  return null;
}

/** Ejecuta tareas en paralelo con un pool de concurrencia fija (8 workers) para máxima velocidad. */
async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  onStep?: (done: number, total: number) => void
) {
  let nextIdx = 0;
  let done = 0;
  const total = items.length;

  async function next() {
    while (nextIdx < total) {
      const idx = nextIdx++;
      await worker(items[idx]);
      done += 1;
      onStep?.(done, total);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, () => next());
  await Promise.all(workers);
}

async function buildPlan(
  file: File,
  userId: string,
  onProgress?: (done: number, total: number, phase: string) => void,
  wishlistTags?: string[]
): Promise<PreparedPlan> {
  const text = await file.text();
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

    const rymMaxRating = isRym
      ? Math.max(
          0,
          ...records.map((r) => {
            const s = pick(r, 'Rating').replace(',', '.');
            if (!/^\d+(\.\d+)?$/.test(s)) return 0;
            const v = Number(s);
            return Number.isFinite(v) && v > 0 && v <= 10 ? v : 0;
          })
        )
      : 5;
    const rymDivide = isRym && rymMaxRating > 5 ? 2 : 1;

    rows = records.map((r, i) => {
      if (format === 'rym') {
        const artist =
          [pick(r, 'First Name'), pick(r, 'Last Name')].filter(Boolean).join(' ') ||
          [pick(r, 'First Name localized'), pick(r, 'Last Name localized')].filter(Boolean).join(' ') ||
          pick(r, 'Artist');
        const rating = toRating(pick(r, 'Rating'), rymDivide);
        const review = pick(r, 'Review') || undefined;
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
      const review = pick(r, 'review', 'reseña', 'resena') || undefined;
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
        .select('mbid, title, artist, cover_image, release_date, primary_type')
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
      mbid: a.mbid,
      title: a.title,
      artist: a.artist,
      coverImage: a.cover_image || '',
      releaseDate: a.release_date || undefined,
      primaryType: a.primary_type || 'Album',
    };
    knownByMbid.set(a.mbid, meta);
    knownByKey.set(`${norm(a.artist)}|${norm(a.title)}`, meta);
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
    const key = `${norm(item.artist)}|${norm(item.title)}`;
    if (!knownByKey.has(key) && !uniqueToLookup.has(key)) {
      uniqueToLookup.set(key, { artist: item.artist, title: item.title });
    }
  }

  // 3. Resolver en paralelo (6 workers + reintento con backoff en modo rápido ?fast=1 → iTunes + Deezer)
  const lookupList = Array.from(uniqueToLookup.entries());
  const lookupResults = new Map<string, ResolvedAlbumMeta | null>();

  if (lookupList.length > 0) {
    await runPool(
      lookupList,
      6,
      async ([key, { artist, title }]) => {
        const found = await fastSearchAlbum(artist, title);
        lookupResults.set(key, found);
      },
      (done, total) => onProgress?.(done, total, 'Buscando álbumes en catálogo')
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
      const key = `${norm(item.artist)}|${norm(item.title)}`;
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

export async function runCsvImport(
  file: File,
  dryRun: boolean,
  onProgress?: (done: number, total: number, phase?: string) => void,
  wishlistTags?: string[]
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
    plan = await buildPlan(file, userId, onProgress, wishlistTags);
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

  // 1. BULK UPSERT de todos los álbumes únicos (tanto de diario como de wishlist) en bloques de 100
  const uniqueAlbumsMap = new Map<string, ResolvedAlbumMeta>();
  for (const { meta } of plan.toInsert) {
    if (!uniqueAlbumsMap.has(meta.mbid)) {
      uniqueAlbumsMap.set(meta.mbid, meta);
    }
  }
  for (const meta of plan.toWatchlist) {
    if (!uniqueAlbumsMap.has(meta.mbid)) {
      uniqueAlbumsMap.set(meta.mbid, meta);
    }
  }
  const uniqueAlbums = Array.from(uniqueAlbumsMap.values());
  const mbidToUuid = new Map<string, string>();

  const CHUNK = 100;
  const totalSteps =
    uniqueAlbums.length + plan.toInsert.length + plan.toWatchlist.length + plan.tagsToUpdate.length;
  let completed = 0;

  for (let i = 0; i < uniqueAlbums.length; i += CHUNK) {
    const batch = uniqueAlbums.slice(i, i + CHUNK).map((m) => ({
      mbid: m.mbid,
      title: m.title,
      artist: m.artist,
      cover_image: m.coverImage || '',
      release_date: m.releaseDate || null,
      primary_type: m.primaryType || 'Album',
    }));

    const { data: upserted, error: upErr } = await supabase
      .from('albums')
      .upsert(batch, { onConflict: 'mbid' })
      .select('id, mbid');

    if (upErr) throw new Error(`Error guardando álbumes en lote: ${upErr.message}`);
    for (const row of upserted || []) {
      mbidToUuid.set(row.mbid, row.id);
    }

    completed += batch.length;
    onProgress?.(completed, totalSteps, 'Guardando álbumes en lote');
  }

  // 2. BULK INSERT de todas las entradas en bloques de 100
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
      review: item.review || null,
      listened_at: item.listenedAt || new Date().toISOString(),
      relisten: item.relisten,
      liked: item.liked,
      tags: finalTags,
    });
  }

  for (let i = 0; i < logPayload.length; i += CHUNK) {
    const batch = logPayload.slice(i, i + CHUNK);
    const { error: insErr } = await supabase.from('log_entries').insert(batch);
    if (insErr) throw new Error(`Error importando diario en lote: ${insErr.message}`);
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

  for (let i = 0; i < watchPayload.length; i += CHUNK) {
    const batch = watchPayload.slice(i, i + CHUNK);
    const { error: wlErr } = await supabase
      .from('watchlist')
      .upsert(batch, { onConflict: 'user_id,album_id' });
    if (wlErr) throw new Error(`Error guardando Wishlist: ${wlErr.message}`);
    completed += batch.length;
    onProgress?.(completed, totalSteps, 'Guardando lista «Por escuchar»');
  }

  // 4. Fusionar etiquetas en álbumes ya existentes en el diario
  let tagsUpdatedCount = 0;
  if (plan.tagsToUpdate.length > 0) {
    await runPool(
      plan.tagsToUpdate,
      8,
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

  // Limpiar caché de este archivo tras importarlo con éxito
  preparedCache.delete(sig);

  return {
    format: plan.format,
    imported: logPayload.length,
    watchlistAdded: watchPayload.length,
    tagsUpdated: tagsUpdatedCount,
    skipped: plan.skipped,
    duplicates: plan.duplicates,
    unmatched: plan.unmatched,
    preview: plan.preview,
  };
}
