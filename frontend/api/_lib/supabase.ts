import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest } from '@vercel/node';
import { HttpError, qs } from './http.js';

let admin: SupabaseClient | null = null;

/** Supabase client with the service_role key (bypasses RLS). Server-only. */
export function db(): SupabaseClient {
  if (!admin) {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new HttpError(500, 'Supabase no está configurado (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
    }
    admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return admin;
}

/** Validates the Supabase access token (Authorization: Bearer … or ?token=) and returns the user id. */
export async function requireUser(req: VercelRequest): Promise<string> {
  const header = qs(req.headers.authorization);
  const token = header.startsWith('Bearer ') ? header.slice(7) : qs(req.query.token);
  if (!token) throw new HttpError(401, 'Inicia sesión para continuar');
  const { data, error } = await db().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Sesión no válida, vuelve a iniciar sesión');
  return data.user.id;
}
