import type { VercelRequest, VercelResponse } from '@vercel/node';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<unknown>;

/** Wraps a Vercel function so thrown HttpErrors become JSON responses. */
export const route =
  (fn: Handler) =>
  async (req: VercelRequest, res: VercelResponse) => {
    try {
      await fn(req, res);
    } catch (err: any) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ message: err.message });
        return;
      }
      console.error(err);
      res.status(500).json({ message: err?.message || 'Error interno del servidor' });
    }
  };

export const handle = route;

export const ALBUM_ID_RE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|itunes-\d+|deezer-\d+|spotify-[a-z0-9]+)$/i;

export function assertAlbumId(id: string) {
  if (!ALBUM_ID_RE.test(id)) throw new HttpError(400, 'Identificador de álbum no válido');
}

export const qs = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : String(v ?? ''));

/** Public origin of the deployment (https://xxx.vercel.app or custom domain). */
export function originOf(req: VercelRequest): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const proto = qs(req.headers['x-forwarded-proto']) || 'https';
  const host = qs(req.headers['x-forwarded-host']) || qs(req.headers.host);
  return `${proto}://${host}`;
}
