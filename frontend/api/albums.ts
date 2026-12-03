import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handle, HttpError, qs } from './_lib/http.js';
import { db } from './_lib/supabase.js';
import { FEATURED_ALBUMS } from '../src/data/featuredAlbums.js';

const USER_AGENT = 'Wavelength/1.0 ( contact@wavelength-app.local )';
const MB_BASE = 'https://musicbrainz.org/ws/2';

const coverUrl = (mbid: string, size: 250 | 500 = 500) =>
  `https://coverartarchive.org/release-group/${mbid}/front-${size}`;

const artistCredit = (ac: any[] | undefined): string =>
  (ac || []).map((c) => `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`).join('').trim();

function pickRelease(releases: any[]): any | null {
  if (!releases?.length) return null;
  const score = (r: any) => (r.status === 'Official' ? 0 : 1);
  return [...releases].sort((a, b) => {
    const s = score(a) - score(b);
    if (s) return s;
    return (a.date || '9999').localeCompare(b.date || '9999');
  })[0];
}

async function fetchItunesAlbum(itunesId: string) {
  const id = itunesId.replace(/^itunes-/, '');
  const res = await fetch(`https://itunes.apple.com/lookup?id=${id}&entity=song`);
  if (!res.ok) throw new HttpError(404, 'Álbum no encontrado en iTunes');
  const data: any = await res.json();
  const results = data.results || [];
  const coll = results.find((r: any) => r.wrapperType === 'collection') || results[0];
  if (!coll) throw new HttpError(404, 'Álbum no encontrado en iTunes');

  const songs = results.filter((r: any) => r.wrapperType === 'track');
  const tracks = songs.map((s: any, idx: number) => ({
    position: s.trackNumber || idx + 1,
    title: s.trackName,
    length: s.trackTimeMillis,
  }));

  const cover = coll.artworkUrl100 ? coll.artworkUrl100.replace('100x100bb', '600x600bb') : '';
  return {
    mbid: `itunes-${id}`,
    title: coll.collectionName,
    artist: coll.artistName,
    artist_mbid: null,
    release_date: coll.releaseDate ? coll.releaseDate.slice(0, 10) : null,
    primary_type: 'Album',
    secondary_types: [],
    genres: coll.primaryGenreName ? [coll.primaryGenreName] : [],
    cover_image: cover,
    tracks,
    details_fetched_at: new Date().toISOString(),
  };
}

async function fetchMbAlbum(mbid: string) {
  const res = await fetch(`${MB_BASE}/release-group/${mbid}?inc=genres+tags+artist-credits+releases&fmt=json`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (res.status === 404) throw new HttpError(404, 'Álbum no encontrado en MusicBrainz');
  if (!res.ok) throw new HttpError(502, `Error en MusicBrainz: ${res.status}`);
  const rg: any = await res.json();

  const genres: string[] = (rg.genres?.length ? rg.genres : rg.tags || [])
    .sort((a: any, b: any) => (b.count || 0) - (a.count || 0))
    .slice(0, 8)
    .map((g: any) => g.name);

  let tracks: { position: number; title: string; length?: number }[] = [];
  const release = pickRelease(rg.releases || []);
  if (release) {
    try {
      const relRes = await fetch(`${MB_BASE}/release/${release.id}?inc=recordings&fmt=json`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      if (relRes.ok) {
        const rel: any = await relRes.json();
        let pos = 0;
        for (const medium of rel.media || []) {
          for (const t of medium.tracks || []) {
            pos += 1;
            tracks.push({
              position: pos,
              title: t.title,
              length: t.length ?? t.recording?.length ?? undefined,
            });
          }
        }
      }
    } catch {
      tracks = [];
    }
  }

  const credit = rg['artist-credit'] || [];
  return {
    mbid,
    title: rg.title,
    artist: artistCredit(credit) || 'Artista Desconocido',
    artist_mbid: credit[0]?.artist?.id || null,
    release_date: rg['first-release-date'] || null,
    primary_type: rg['primary-type'] || 'Album',
    secondary_types: rg['secondary-types'] || [],
    cover_image: coverUrl(mbid, 500),
    genres,
    tracks,
    details_fetched_at: new Date().toISOString(),
  };
}

function formatAlbum(row: any) {
  return {
    _id: row.id,
    mbid: row.mbid,
    title: row.title,
    artist: row.artist,
    artistMbid: row.artist_mbid,
    releaseDate: row.release_date,
    primaryType: row.primary_type,
    secondaryTypes: row.secondary_types || [],
    coverImage: row.cover_image,
    genres: row.genres || [],
    tracks: row.tracks || [],
    spotifyId: row.spotify_id,
    averageRating: Number(row.average_rating || 0),
    ratingCount: Number(row.rating_count || 0),
  };
}

export default handle(async (req: VercelRequest, res: VercelResponse) => {
  const mbid = qs(req.query.mbid).trim();
  const path = qs(req.query.path).trim();

  // Caso 1: Destacados
  if (path === 'featured' || qs(req.query.featured) === 'true') {
    const trending = FEATURED_ALBUMS.filter((a) => a.category === 'trending');
    const classics = FEATURED_ALBUMS.filter((a) => a.category === 'classic');
    return res.status(200).json({ trending, classics, all: FEATURED_ALBUMS });
  }

  // Caso 2: Cargar álbum por mbid
  const targetMbid = mbid || path.replace(/^mb\//, '');
  if (!targetMbid) {
    throw new HttpError(400, 'Se requiere mbid');
  }

  // Buscar en Supabase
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
      // Si ya tiene pistas y fue consultado en los últimos 30 días, devolverlo
      if (detailsAge < 1000 * 60 * 60 * 24 * 30 && existing.tracks?.length > 0) {
        return res.status(200).json(formatAlbum(existing));
      }
    }
  } catch {
    // Si Supabase no está configurado, seguimos con obtención en vivo
  }

  // Buscar en destacados primero
  const feat = FEATURED_ALBUMS.find((f) => f.mbid === targetMbid);
  let albumData: any;

  if (feat) {
    albumData = {
      mbid: feat.mbid,
      title: feat.title,
      artist: feat.artist,
      artist_mbid: null,
      release_date: feat.releaseDate || null,
      primary_type: feat.primaryType || 'Album',
      secondary_types: [],
      cover_image: feat.coverImage,
      genres: feat.genres || [],
      tracks: feat.tracks || [],
      details_fetched_at: new Date().toISOString(),
    };
  } else if (targetMbid.startsWith('itunes-')) {
    albumData = await fetchItunesAlbum(targetMbid);
  } else {
    albumData = await fetchMbAlbum(targetMbid);
  }

  // Guardar en Supabase si está disponible
  if (supabaseAvailable) {
    try {
      const supabase = db();
      const { data: upserted, error: upsertErr } = await supabase
        .from('albums')
        .upsert(
          {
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
          },
          { onConflict: 'mbid' }
        )
        .select('*')
        .single();

      if (!upsertErr && upserted) {
        return res.status(200).json(formatAlbum(upserted));
      }
    } catch {
      // Ignorar fallo de base de datos y devolver datos en memoria
    }
  }

  return res.status(200).json({
    _id: targetMbid,
    ...albumData,
    releaseDate: albumData.release_date,
    primaryType: albumData.primary_type,
    secondaryTypes: albumData.secondary_types,
    coverImage: albumData.cover_image,
    averageRating: 0,
    ratingCount: 0,
  });
});
