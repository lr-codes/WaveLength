/**
 * Ligero motor de caché en memoria + sessionStorage con:
 * - Deduplicación de peticiones simultáneas (in-flight coalescing)
 * - TTL configurable y lectura síncrona de datos previos (SWR)
 * - Invalidación selectiva por prefijo tras mutaciones
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

export interface CacheOptions {
  /** Tiempo en ms durante el cual el dato se considera fresco. */
  ttlMs: number;
  /** Persistir también en sessionStorage para sobrevivir recargas suaves. */
  persist?: boolean;
  /** Forzar salto de caché y refetch desde red. */
  force?: boolean;
}

const STORAGE_PREFIX = 'wl_cache_v1:';
const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

function readSession<T>(key: string): CacheEntry<T> | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.expiresAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSession<T>(key: string, entry: CacheEntry<T>) {
  try {
    const serialized = JSON.stringify(entry);
    // Evitar llenar sessionStorage con payloads descomunales (> 350 KB)
    if (serialized.length > 350_000) return;
    sessionStorage.setItem(STORAGE_PREFIX + key, serialized);
  } catch {
    // Ignorar errores de cuota de almacenamiento
  }
}

function removeSession(key: string) {
  try {
    sessionStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // ignore
  }
}

/**
 * Lee un valor cacheado de forma síncrona (útil para inicializar estado en React sin mostrar skeleton).
 * Por defecto devuelve incluso datos expirados recientemente (stale) para SWR, salvo que `allowStale: false`.
 */
export function getCached<T>(key: string, allowStale = true): T | null {
  const now = Date.now();
  let entry = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) {
    const fromSession = readSession<T>(key);
    if (fromSession) {
      memoryCache.set(key, fromSession);
      entry = fromSession;
    }
  }
  if (!entry) return null;
  if (!allowStale && entry.expiresAt <= now) return null;
  // No devolver datos extremadamente viejos (> 30 min)
  if (now - entry.storedAt > 30 * 60 * 1000) return null;
  return entry.value;
}

/**
 * Guarda manualmente un valor en caché.
 */
export function setCached<T>(key: string, value: T, ttlMs: number, persist = false): void {
  const now = Date.now();
  const entry: CacheEntry<T> = {
    value,
    storedAt: now,
    expiresAt: now + ttlMs,
  };
  memoryCache.set(key, entry);
  if (persist) writeSession(key, entry);
}

/**
 * Ejecuta `fetcher` con caché TTL + deduplicación de peticiones en curso.
 */
export async function cachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: CacheOptions
): Promise<T> {
  const now = Date.now();

  if (!options.force) {
    let entry = memoryCache.get(key) as CacheEntry<T> | undefined;
    if (!entry && options.persist) {
      const fromSession = readSession<T>(key);
      if (fromSession) {
        memoryCache.set(key, fromSession);
        entry = fromSession;
      }
    }
    if (entry && entry.expiresAt > now) {
      return entry.value;
    }

    const pending = inFlight.get(key) as Promise<T> | undefined;
    if (pending) return pending;
  }

  const promise = fetcher()
    .then((value) => {
      setCached(key, value, options.ttlMs, Boolean(options.persist));
      return value;
    })
    .finally(() => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, promise);
  return promise;
}

/**
 * Invalida todas las entradas cuya clave empiece por alguno de los prefijos indicados.
 */
export function invalidateCache(...prefixes: string[]): void {
  if (prefixes.length === 0) return;

  for (const key of Array.from(memoryCache.keys())) {
    if (prefixes.some((p) => key.startsWith(p))) {
      memoryCache.delete(key);
    }
  }

  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const fullKey = sessionStorage.key(i);
      if (!fullKey || !fullKey.startsWith(STORAGE_PREFIX)) continue;
      const logical = fullKey.slice(STORAGE_PREFIX.length);
      if (prefixes.some((p) => logical.startsWith(p))) {
        removeSession(logical);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Limpia toda la caché (por ejemplo al cerrar sesión).
 */
export function clearAllCache(): void {
  memoryCache.clear();
  inFlight.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const fullKey = sessionStorage.key(i);
      if (fullKey && fullKey.startsWith(STORAGE_PREFIX)) {
        sessionStorage.removeItem(fullKey);
      }
    }
  } catch {
    // ignore
  }
}
