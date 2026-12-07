import type { VercelRequest, VercelResponse } from '@vercel/node';
import { assertAlbumId, HttpError, qs, route } from './_lib/http.js';
import { detectEditionInfo, fetchAlbumDetails, fetchLiveFeatured, fetchMusicBrainzMetadata } from './_lib/music.js';
import { db } from './_lib/supabase.js';

function formatAlbum(row: any, extOverride?: { rating: number; count: number; source: string } | null) {
  const extRating =
    row.external_rating != null
      ? Number(row.external_rating)
      : extOverride
        ? extOverride.rating
        : undefined;
  const extCount =
    row.external_rating != null
      ? Number(row.external_rating_count || 0)
      : extOverride
        ? extOverride.count
        : 0;
  const extSource =
    row.external_rating != null
      ? row.external_rating_source || 'MusicBrainz'
      : extOverride
        ? extOverride.source
        : undefined;

  return {
    _id: row.id,
    mbid: row.mbid,
    title: row.title,
    artist: row.artist,
    artistMbid: row.artist_mbid || undefined,
    releaseDate: row.release_date || undefined,
    primaryType: row.primary_type || 'Album',
    secondaryTypes: row.secondary_types || [],
    coverImage: row.cover_image || '',
    genres: row.genres || [],
    tracks: row.tracks || [],
    spotifyId: row.spotify_id || undefined,
    averageRating: Number(row.average_rating || 0),
    ratingCount: Number(row.rating_count || 0),
    externalRating: extRating,
    externalRatingCount: extCount,
    externalRatingSource: extSource,
  };
}

export default route(async (req: VercelRequest, res: VercelResponse) => {
  const mbid = qs(req.query.mbid).trim();
  const path = qs(req.query.path).replace(/^\/+/, '').trim();

  // 1. Rankings y tendencias reales en vivo (Apple Music RSS + Deezer Charts)
  if (path === 'featured' || qs(req.query.featured) === 'true') {
    const live = await fetchLiveFeatured();
    res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
    return res.status(200).json(live);
  }

  // 2. Detalle completo de un álbum (iTunes / Deezer / MusicBrainz)
  const targetMbid = mbid || path.replace(/^mb\//, '');
  if (!targetMbid) {
    throw new HttpError(400, 'Se requiere el identificador del álbum');
  }
  assertAlbumId(targetMbid);

  // Comprobar caché reciente en Supabase (si está configurado)
  let supabaseAvailable = false;
  try {
    const supabase = db();
    supabaseAvailable = true;
    const { data: existing, error } = await supabase
      .from('albums')
      .select('*')
      .eq('mbid', targetMbid)
      .maybeSingle();

    if (!error && existing) {
      const detailsAge = existing.details_fetched_at
        ? Date.now() - new Date(existing.details_fetched_at).getTime()
        : Infinity;
      if (detailsAge < 1000 * 60 * 60 * 24 * 30 && Array.isArray(existing.tracks) && existing.tracks.length > 0) {
        let extOverride: { rating: number; count: number; source: string } | null = null;
        const needsGenres = !Array.isArray(existing.genres) || existing.genres.length <= 1;
        if (existing.external_rating == null || needsGenres) {
          const meta = await fetchMusicBrainzMetadata(existing.artist, existing.title);
          if (meta) {
            const updates: Record<string, any> = {};
            if (meta.genres.length > 0 && needsGenres) {
              // Sustituir género comercial genérico único (ej. "Pop") por los subgéneros exactos de MusicBrainz
              const merged =
                meta.genres.length >= 2
                  ? meta.genres.slice(0, 6)
                  : Array.from(new Set([...meta.genres, ...(existing.genres || [])])).slice(0, 6);
              existing.genres = merged;
              updates.genres = merged;
            }
            if (meta.rating != null && meta.count > 0 && existing.external_rating == null) {
              extOverride = { rating: meta.rating, count: meta.count, source: 'MusicBrainz' };
              updates.external_rating = meta.rating;
              updates.external_rating_count = meta.count;
              updates.external_rating_source = 'MusicBrainz';
            }
            if (meta.firstReleaseDate) {
              const ed = detectEditionInfo(existing.title, existing.primary_type, existing.secondary_types);
              const curDate = existing.release_date ? String(existing.release_date) : '';
              if (
                (ed.editionType === 'standard' || ed.editionType === 'remaster') &&
                (!curDate || meta.firstReleaseDate.slice(0, 4) < curDate.slice(0, 4))
              ) {
                existing.release_date = meta.firstReleaseDate;
                updates.release_date = meta.firstReleaseDate;
              }
            }
            if (Object.keys(updates).length > 0) {
              const { error: updErr } = await supabase
                .from('albums')
                .update(updates)
                .eq('id', existing.id);
              // Si falló por faltar columnas de 0005_external_ratings.sql, guardar igualmente los subgéneros
              if (updErr && updates.genres) {
                await supabase
                  .from('albums')
                  .update({ genres: updates.genres })
                  .eq('id', existing.id)
                  .then(() => undefined, () => undefined);
              }
            }
          }
        }
        res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
        return res.status(200).json(formatAlbum(existing, extOverride));
      }
    }
  } catch {
    // Supabase no configurado o no disponible en servidor: continuar con API pública en vivo
  }

  // Obtener datos reales en vivo desde iTunes / Deezer / MusicBrainz (incluyendo nota externa de MusicBrainz)
  const albumData = await fetchAlbumDetails(targetMbid);
  const extOverride =
    albumData.external_rating != null
      ? {
          rating: albumData.external_rating,
          count: albumData.external_rating_count || 0,
          source: albumData.external_rating_source || 'MusicBrainz',
        }
      : null;

  // Guardar en Supabase para enlazar valoraciones, diario y listas
  if (supabaseAvailable) {
    try {
      const supabase = db();
      const basePayload = {
        mbid: albumData.mbid,
        title: albumData.title,
        artist: albumData.artist,
        artist_mbid: albumData.artist_mbid,
        release_date: albumData.release_date,
        primary_type: albumData.primary_type,
        secondary_types: albumData.secondary_types,
        cover_image: albumData.cover_image,
        genres: albumData.genres,
        tracks: albumData.tracks,
        details_fetched_at: albumData.details_fetched_at,
      };

      const fullPayload = extOverride
        ? {
            ...basePayload,
            external_rating: extOverride.rating,
            external_rating_count: extOverride.count,
            external_rating_source: extOverride.source,
          }
        : basePayload;

      let { data: upserted, error: upsertErr } = await supabase
        .from('albums')
        .upsert(fullPayload, { onConflict: 'mbid' })
        .select('*')
        .single();

      // Fallback si las columnas de 0005_external_ratings.sql aún no se han añadido en Supabase
      if (upsertErr && extOverride) {
        const retry = await supabase
          .from('albums')
          .upsert(basePayload, { onConflict: 'mbid' })
          .select('*')
          .single();
        upserted = retry.data;
        upsertErr = retry.error;
      }

      if (!upsertErr && upserted) {
        return res.status(200).json(formatAlbum(upserted, extOverride));
      }
    } catch {
      // Si falla el upsert en BD, devolvemos el álbum real de la API pública
    }
  }

  return res.status(200).json({
    _id: targetMbid,
    mbid: albumData.mbid,
    title: albumData.title,
    artist: albumData.artist,
    artistMbid: albumData.artist_mbid || undefined,
    releaseDate: albumData.release_date || undefined,
    primaryType: albumData.primary_type,
    secondaryTypes: albumData.secondary_types,
    coverImage: albumData.cover_image,
    genres: albumData.genres,
    tracks: albumData.tracks,
    averageRating: 0,
    ratingCount: 0,
    externalRating: extOverride?.rating,
    externalRatingCount: extOverride?.count || 0,
    externalRatingSource: extOverride?.source,
  });
});
