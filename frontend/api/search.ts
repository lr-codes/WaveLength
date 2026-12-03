import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handle, qs } from './_lib/http.js';
import { FEATURED_ALBUMS } from '../src/data/featuredAlbums.js';

interface SearchResult {
  mbid: string;
  title: string;
  artist: string;
  releaseDate?: string;
  primaryType?: string;
  coverImage: string;
}

const USER_AGENT = 'Wavelength/1.0 ( contact@wavelength-app.local )';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');

const coverUrl = (mbid: string, size: 250 | 500 = 250) =>
  `https://coverartarchive.org/release-group/${mbid}/front-${size}`;

const artistCredit = (ac: any[] | undefined): string =>
  (ac || []).map((c) => `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`).join('').trim();

async function searchItunes(q: string): Promise<SearchResult[]> {
  try {
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&limit=25`);
    if (!res.ok) return [];
    const data: any = await res.json();
    return (data.results || []).map((item: any) => ({
      mbid: `itunes-${item.collectionId}`,
      title: item.collectionName,
      artist: item.artistName,
      releaseDate: item.releaseDate ? item.releaseDate.slice(0, 10) : undefined,
      primaryType: item.collectionType === 'Album' ? 'Album' : 'EP',
      coverImage: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '600x600bb') : '',
    }));
  } catch {
    return [];
  }
}

async function searchMusicBrainz(q: string, offset = 0, limit = 20): Promise<SearchResult[]> {
  try {
    const res = await fetch(
      `https://musicbrainz.org/ws/2/release-group?query=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}&fmt=json`,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) return [];
    const data: any = await res.json();
    return (data['release-groups'] || []).map((rg: any) => ({
      mbid: rg.id,
      title: rg.title,
      artist: artistCredit(rg['artist-credit']),
      releaseDate: rg['first-release-date'] || undefined,
      primaryType: rg['primary-type'] || undefined,
      coverImage: coverUrl(rg.id),
    }));
  } catch {
    return [];
  }
}

export default handle(async (req: VercelRequest, res: VercelResponse) => {
  const q = qs(req.query.q).trim();
  const page = Math.max(1, parseInt(qs(req.query.page) || '1', 10) || 1);
  const limit = 25;
  const offset = (page - 1) * limit;

  if (!q) {
    const defaultResults: SearchResult[] = FEATURED_ALBUMS.map((a) => ({
      mbid: a.mbid,
      title: a.title,
      artist: a.artist,
      releaseDate: a.releaseDate,
      primaryType: a.primaryType,
      coverImage: a.coverImage,
    }));
    return res.status(200).json({ results: defaultResults });
  }

  const cleanQ = q.toLowerCase();

  // 1. Coincidencias locales en álbumes destacados
  const localMatches: SearchResult[] = FEATURED_ALBUMS.filter(
    (a) => a.title.toLowerCase().includes(cleanQ) || a.artist.toLowerCase().includes(cleanQ)
  ).map((a) => ({
    mbid: a.mbid,
    title: a.title,
    artist: a.artist,
    releaseDate: a.releaseDate,
    primaryType: a.primaryType,
    coverImage: a.coverImage,
  }));

  // 2. Búsqueda combinada iTunes + MusicBrainz en paralelo
  const [itunesResults, mbResults] = await Promise.all([
    searchItunes(q),
    searchMusicBrainz(q, offset, limit),
  ]);

  // 3. Deduplicar por artista y título
  const seen = new Set<string>();
  const combined: SearchResult[] = [];

  for (const item of [...localMatches, ...itunesResults, ...mbResults]) {
    if (!item.title || !item.artist) continue;
    const key = `${norm(item.artist)}|${norm(item.title)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(item);
  }

  return res.status(200).json({ results: combined });
});
