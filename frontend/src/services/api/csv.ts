import { supabase, isSupabaseConfigured } from '../supabase';
import { sanitizeGenres } from '../../utils/genres';
import { http, fetchAllRows } from './core';
import type { CsvImportResult } from '../../types';

// =====================================================================
// CSV Export & Import (100% en cliente / navegador)
// =====================================================================
const EXPORT_ALBUM_COLUMNS =
  'id, mbid, title, artist, artist_mbid, release_date, primary_type, secondary_types, cover_image, genres, spotify_id, average_rating, rating_count, external_rating, external_rating_source';

export async function exportCsv(options?: { includeWatchlist?: boolean }): Promise<Blob> {
  const includeWatchlist = options?.includeWatchlist !== false;

  if (isSupabaseConfigured()) {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) throw new Error('Inicia sesión para exportar');
    const uid = authData.user.id;

    // Cargar en paralelo: colección/diario completo, Por escuchar (watchlist), listas y Top 5 favoritos
    const [entries, watchlistRows, listsRows, favRows] = await Promise.all([
      fetchAllRows<any>((from, to) =>
        supabase
          .from('log_entries')
          .select(`*, album:albums(${EXPORT_ALBUM_COLUMNS})`, { count: 'exact' })
          .eq('user_id', uid)
          .order('listened_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      ),
      includeWatchlist
        ? fetchAllRows<any>((from, to) =>
            supabase
              .from('watchlist')
              .select(`album_id, priority, created_at, album:albums(${EXPORT_ALBUM_COLUMNS})`, {
                count: 'exact',
              })
              .eq('user_id', uid)
              .order('created_at', { ascending: false })
              .range(from, to)
          ).catch(() => [] as any[])
        : Promise.resolve([] as any[]),
      supabase
        .from('lists')
        .select('name, list_items(album_id)')
        .eq('user_id', uid)
        .then((r) => r.data || [], () => [] as any[]),
      supabase
        .from('profile_favorite_albums')
        .select('album_id, position')
        .eq('user_id', uid)
        .then((r) => r.data || [], () => [] as any[]),
    ]);

    // Mapas auxiliares: album_id -> nombres de listas y posición en Top 5 favoritos
    const albumListsMap = new Map<string, string[]>();
    for (const l of listsRows || []) {
      const listName = String(l?.name || '').trim();
      if (!listName) continue;
      for (const item of l?.list_items || []) {
        const aid = item?.album_id;
        if (!aid) continue;
        const arr = albumListsMap.get(aid) || [];
        if (!arr.includes(listName)) arr.push(listName);
        albumListsMap.set(aid, arr);
      }
    }

    const favPosMap = new Map<string, number>();
    for (const f of favRows || []) {
      if (f?.album_id && f?.position != null) {
        favPosMap.set(f.album_id, Number(f.position));
      }
    }

    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'status',
      'artist',
      'title',
      'release_date',
      'release_year',
      'primary_type',
      'secondary_types',
      'genres',
      'rating',
      'rating_10',
      'liked',
      'relisten',
      'in_diary',
      'listened_at',
      'listened_at_iso',
      'review',
      'tags',
      'lists',
      'favorite_position',
      'watchlist_priority',
      'community_avg_rating',
      'community_rating_count',
      'external_rating',
      'external_rating_source',
      'mbid',
      'artist_mbid',
      'spotify_id',
      'cover_image',
      'created_at',
    ];
    const lines = [headers.join(',')];

    const releaseYearOf = (iso?: string) => {
      if (!iso) return '';
      const m = String(iso).match(/^(\d{4})/);
      return m ? m[1] : '';
    };

    entries.forEach((row: any) => {
      const a = row.album || {};
      const rawTags: string[] = Array.isArray(row.tags) ? row.tags : [];
      const isNoDiary = rawTags.some((t) => String(t).trim().toLowerCase() === '__no_diary');
      const visibleTags = rawTags
        .map((t) => String(t || '').trim())
        .filter((t) => t && t.toLowerCase() !== '__no_diary');
      const cleanGenres = sanitizeGenres(a.genres);
      const listenedDate = !isNoDiary && row.listened_at ? new Date(row.listened_at) : null;
      const validListened = listenedDate && !Number.isNaN(listenedDate.getTime()) ? listenedDate : null;
      const ratingNum = row.rating != null ? Number(row.rating) : null;
      const albumId = row.album_id || a.id || '';

      lines.push(
        [
          escape(isNoDiary ? 'collection' : 'diary'),
          escape(a.artist || ''),
          escape(a.title || ''),
          escape(a.release_date || ''),
          escape(releaseYearOf(a.release_date)),
          escape(a.primary_type || ''),
          escape(Array.isArray(a.secondary_types) ? a.secondary_types.join('; ') : ''),
          escape(cleanGenres.join('; ')),
          escape(ratingNum != null ? ratingNum : ''),
          escape(ratingNum != null ? Math.round(ratingNum * 2) : ''),
          escape(row.liked ? 'true' : 'false'),
          escape(row.relisten ? 'true' : 'false'),
          escape(isNoDiary ? 'false' : 'true'),
          escape(validListened ? validListened.toISOString().slice(0, 10) : ''),
          escape(validListened ? validListened.toISOString() : ''),
          escape(row.review ?? ''),
          escape(visibleTags.join('; ')),
          escape((albumListsMap.get(albumId) || []).join('; ')),
          escape(favPosMap.get(albumId) ?? ''),
          escape(''),
          escape(a.average_rating != null && Number(a.rating_count || 0) > 0 ? Number(a.average_rating).toFixed(2) : ''),
          escape(Number(a.rating_count || 0) > 0 ? Number(a.rating_count) : ''),
          escape(a.external_rating != null ? Number(a.external_rating).toFixed(2) : ''),
          escape(a.external_rating_source || ''),
          escape(a.mbid || ''),
          escape(a.artist_mbid || ''),
          escape(a.spotify_id || ''),
          escape(a.cover_image || ''),
          escape(row.created_at ? new Date(row.created_at).toISOString() : ''),
        ].join(',')
      );
    });

    if (includeWatchlist) {
      watchlistRows.forEach((row: any) => {
        const a = row.album || {};
        if (!a.title && !a.artist) return;
        const cleanGenres = sanitizeGenres(a.genres);
        const albumId = row.album_id || a.id || '';

        lines.push(
          [
            escape('want_to_listen'),
            escape(a.artist || ''),
            escape(a.title || ''),
            escape(a.release_date || ''),
            escape(releaseYearOf(a.release_date)),
            escape(a.primary_type || ''),
            escape(Array.isArray(a.secondary_types) ? a.secondary_types.join('; ') : ''),
            escape(cleanGenres.join('; ')),
            escape(''),
            escape(''),
            escape('false'),
            escape('false'),
            escape('false'),
            escape(''),
            escape(''),
            escape(''),
            escape('wishlist'),
            escape((albumListsMap.get(albumId) || []).join('; ')),
            escape(favPosMap.get(albumId) ?? ''),
            escape(row.priority ?? 2),
            escape(a.average_rating != null && Number(a.rating_count || 0) > 0 ? Number(a.average_rating).toFixed(2) : ''),
            escape(Number(a.rating_count || 0) > 0 ? Number(a.rating_count) : ''),
            escape(a.external_rating != null ? Number(a.external_rating).toFixed(2) : ''),
            escape(a.external_rating_source || ''),
            escape(a.mbid || ''),
            escape(a.artist_mbid || ''),
            escape(a.spotify_id || ''),
            escape(a.cover_image || ''),
            escape(row.created_at ? new Date(row.created_at).toISOString() : ''),
          ].join(',')
        );
      });
    }

    // BOM UTF-8 (\uFEFF) para que Excel/Numbers abran tildes y caracteres especiales sin corrupción
    return new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  }

  return http.get<Blob>('/csv/export', { responseType: 'blob' }).then((r) => r.data);
}

export async function importCsv(
  file: File,
  dryRun: boolean,
  onProgress?: (done: number, total: number, phase?: string) => void,
  wishlistTags?: string[],
  signal?: AbortSignal
): Promise<CsvImportResult> {
  if (isSupabaseConfigured()) {
    const { runCsvImport } = await import('../../utils/csvImport');
    return runCsvImport(file, dryRun, onProgress, wishlistTags, signal);
  }
  const fd = new FormData();
  fd.append('file', file);
  return http.post<CsvImportResult>('/csv/import', fd, { params: { dryRun }, signal }).then((r) => r.data);
}
