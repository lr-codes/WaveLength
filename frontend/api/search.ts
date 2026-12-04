import type { VercelRequest, VercelResponse } from '@vercel/node';
import { qs, route } from './_lib/http.js';
import { fetchArtistAlbums, fetchLiveFeatured, searchCatalog, searchFastAlbums } from './_lib/music.js';

export default route(async (req: VercelRequest, res: VercelResponse) => {
  const artistId = qs(req.query.artistId).trim();
  const artistName = qs(req.query.artistName).trim();

  if (artistId) {
    const results = await fetchArtistAlbums(artistId, artistName);
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    return res.status(200).json({ results, artists: [] });
  }

  const q = qs(req.query.q).trim();
  const page = Math.max(1, parseInt(qs(req.query.page) || '1', 10) || 1);
  const fast = qs(req.query.fast) === '1';

  if (!q) {
    const live = await fetchLiveFeatured();
    res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
    return res.status(200).json({ results: live.all, artists: [] });
  }

  if (fast) {
    const results = await searchFastAlbums(q);
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    return res.status(200).json({ results, artists: [] });
  }

  const { artists, results } = await searchCatalog(q, page);
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  return res.status(200).json({ results, artists });
});
