import type { VercelRequest, VercelResponse } from '@vercel/node';
import { qs, route } from './_lib/http.js';
import {
  fetchArtistProfile,
  fetchArtistsNewReleases,
  fetchLiveFeatured,
  generateRecommendations,
  searchCatalog,
  searchFastAlbumsWithStatus,
} from './_lib/music.js';

export default route(async (req: VercelRequest, res: VercelResponse) => {
  // Motor de recomendaciones personalizadas (POST action: 'recommendations')
  if (req.method === 'POST' && req.body?.action === 'recommendations') {
    const strArr = (v: unknown, max: number) =>
      Array.isArray(v)
        ? v.map((x) => String(x || '').trim()).filter(Boolean).slice(0, max)
        : [];
    const data = await generateRecommendations({
      recentArtists: strArr(req.body.recentArtists, 12),
      recentGenres: strArr(req.body.recentGenres, 12),
      topRatedArtists: strArr(req.body.topRatedArtists, 24),
      topGenres: strArr(req.body.topGenres, 18),
      excludeKeys: strArr(req.body.excludeKeys, 6000),
      excludeMbids: strArr(req.body.excludeMbids, 6000),
      seedOffset: Number(req.body.seedOffset || 0) || 0,
    });
    res.setHeader('Cache-Control', 'private, max-age=120');
    return res.status(200).json(data);
  }

  // Radar de nuevos lanzamientos de artistas seguidos (POST con lista de artistas o GET ?releaseRadar=1)
  if (req.method === 'POST' && req.body?.action === 'release-radar') {
    const rawArtists = Array.isArray(req.body.artists) ? req.body.artists : [];
    const clean = rawArtists
      .filter((a: any) => a && (typeof a.id === 'string' || typeof a.name === 'string'))
      .map((a: any) => ({
        id: String(a.id || '').trim(),
        name: String(a.name || '').trim(),
      }))
      .slice(0, 20);
    const releases = await fetchArtistsNewReleases(clean);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.status(200).json({ releases });
  }

  const artistId = qs(req.query.artistId).trim();
  const artistName = qs(req.query.artistName).trim();

  if (artistId || artistName) {
    const { artist, results } = await fetchArtistProfile(artistId, artistName);
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    return res.status(200).json({ artist, results, artists: [] });
  }

  const q = qs(req.query.q).trim();
  const genreParam = qs(req.query.genre).trim();
  const page = Math.max(1, parseInt(qs(req.query.page) || '1', 10) || 1);
  const fast = qs(req.query.fast) === '1';

  const queryTerm = genreParam || q;
  const forceGenre = Boolean(genreParam);

  if (!queryTerm) {
    const live = await fetchLiveFeatured();
    res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
    return res.status(200).json({ results: live.all, artists: [] });
  }

  if (fast) {
    const { results, rateLimited } = await searchFastAlbumsWithStatus(queryTerm);
    if (rateLimited) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    }
    return res.status(200).json({ results, artists: [], rateLimited });
  }

  const { artists, results, genre } = await searchCatalog(queryTerm, page, forceGenre);
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  return res.status(200).json({ results, artists, genre: genre || null });
});
