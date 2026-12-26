import { supabase, isSupabaseConfigured } from '../supabase';
import type { BugReport, BugReportCategory, BugReportStatus } from '../../types';

// =====================================================================
// Reporte de bugs (envío por cualquier usuario + buzón del creador)
// =====================================================================
function mapBugReportRow(r: any): BugReport {
  return {
    id: String(r.id),
    userId: r.user_id || null,
    username: String(r.username || 'anónimo'),
    userEmail: String(r.user_email || ''),
    category: (r.category || 'other') as BugReportCategory,
    title: String(r.title || ''),
    description: String(r.description || ''),
    pageUrl: String(r.page_url || ''),
    deviceInfo: String(r.device_info || ''),
    status: (r.status || 'open') as BugReportStatus,
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

export async function submitBugReport(payload: {
  category: BugReportCategory;
  title: string;
  description: string;
  pageUrl: string;
  deviceInfo: string;
  user?: { _id: string; username: string; email?: string } | null;
}): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase no está configurado');
  }
  const title = payload.title.trim();
  const description = payload.description.trim();
  if (!title || !description) {
    throw new Error('Escribe un título y una breve descripción del problema.');
  }

  const { error } = await supabase.from('bug_reports').insert({
    user_id: payload.user?._id || null,
    username: payload.user?.username || 'anónimo',
    user_email: payload.user?.email || '',
    category: payload.category,
    title: title.slice(0, 140),
    description: description.slice(0, 2000),
    page_url: payload.pageUrl.slice(0, 300),
    device_info: payload.deviceInfo.slice(0, 260),
    status: 'open',
  });

  if (error) {
    throw new Error(error.message || 'No se pudo enviar el reporte.');
  }
}

export async function getBugReports(): Promise<BugReport[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabase
    .from('bug_reports')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data || []).map(mapBugReportRow);
}

export async function updateBugReportStatus(id: string, status: BugReportStatus): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('bug_reports').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteBugReport(id: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('bug_reports').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
