import type { VercelRequest, VercelResponse } from '@vercel/node';
import { qs, route } from './_lib/http.js';
import { fetchArtistProfile, fetchLiveFeatured, searchCatalog, searchFastAlbums } from './_lib/music.js';

export default route(async (req: VercelRequest, res: VercelResponse) => {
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
    const results = await searchFastAlbums(queryTerm);
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    return res.status(200).json({ results, artists: [] });
  }

  const { artists, results, genre } = await searchCatalog(queryTerm, page, forceGenre);
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  return res.status(200).json({ results, artists, genre: genre || null });
});
