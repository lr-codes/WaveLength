import { createClient } from '@supabase/supabase-js';

function normalizeSupabaseUrl(raw?: string): string {
  const cleaned = (raw || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned) return '';
  try {
    const u = new URL(cleaned);
    // Siempre usar solo el origen (ej: https://xxx.supabase.co), quitando /rest/v1/ si se pegó por error
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.origin;
    }
  } catch {
    // URL inválida
  }
  return '';
}

const supabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim().replace(/^["']|["']$/g, '').trim();

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    '⚠️ Supabase no está configurado. Añade VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en frontend/.env o Vercel'
  );
}

// Fallback dummy URL to prevent createClient from throwing an error if env is empty
export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

export const isSupabaseConfigured = () => Boolean(supabaseUrl && supabaseAnonKey);
