import { HttpError } from './http.js';

export interface MusicSearchResult {
  mbid: string;
  title: string;
  artist: string;
  releaseDate?: string;
  primaryType?: string;
  coverImage: string;
  fans?: number;
}

export interface ArtistSearchResult {
  id: string;
  name: string;
  image: string;
  fans?: number;
  genre?: string;
}

export interface AlbumRecordInput {
  mbid: string;
  title: string;
  artist: string;
  artist_mbid: string | null;
  release_date: string | null;
  primary_type: string;
  secondary_types: string[];
  genres: string[];
  cover_image: string;
  tracks: { position: number; title: string; length?: number }[];
  details_fetched_at: string;
  external_rating?: number | null;
  external_rating_count?: number;
  external_rating_source?: string | null;
}

const USER_AGENT = 'Wavelength/1.0 ( https://github.com/lr-codes/WaveLength )';
const MB_BASE = 'https://musicbrainz.org/ws/2';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]/g, '');

const upgradeItunesCover = (url?: string) =>
  url ? url.replace(/\d+x\d+bb/i, '600x600bb') : '';

const mbCoverUrl = (mbid: string, size: 250 | 500 = 250) =>
  `https://coverartarchive.org/release-group/${mbid}/front-${size}`;

const artistCredit = (ac: any[] | undefined): string =>
  (ac || []).map((c) => `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`).join('').trim();

async function fetchJson(url: string, headers: Record<string, string> = {}, timeoutMs = 6500): Promise<any> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new HttpError(res.status, `Upstream HTTP ${res.status}`);
  return res.json();
}

export function dedupeResults(items: MusicSearchResult[]): MusicSearchResult[] {
  const byKey = new Map<string, MusicSearchResult>();
  const out: MusicSearchResult[] = [];
  for (const item of items) {
    if (!item.mbid || !item.title || !item.artist) continue;
    const key = `${norm(item.artist)}|${norm(item.title)}`;
    if (!key) continue;
    const existing = byKey.get(key);
    if (existing) {
      // Conservar el mayor número de fans entre ediciones del mismo lanzamiento (ej. original vs deluxe)
      if (typeof item.fans === 'number' && item.fans > (existing.fans || 0)) {
        existing.fans = item.fans;
      }
      continue;
    }
    const copy = { ...item };
    byKey.set(key, copy);
    out.push(copy);
  }
  return out;
}

// =====================================================================
// Búsqueda en APIs públicas (iTunes + Deezer + MusicBrainz)
// =====================================================================

export async function searchItunes(q: string, limit = 25): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&country=es&limit=${limit}`
    );
    return (data.results || [])
      .filter((item: any) => item.collectionId && item.collectionName && item.artistName)
      .map((item: any) => {
        const title = String(item.collectionName);
        const trackCount = Number(item.trackCount || 0);
        const primaryType =
          /\s-\s*single$/i.test(title) || (trackCount > 0 && trackCount <= 2)
            ? 'Single'
            : /\s-\s*ep$/i.test(title) || (trackCount >= 3 && trackCount <= 6)
              ? 'EP'
              : item.collectionType === 'Album'
                ? 'Album'
                : 'EP';
        return {
          mbid: `itunes-${item.collectionId}`,
          title,
          artist: item.artistName,
          releaseDate: item.releaseDate ? String(item.releaseDate).slice(0, 10) : undefined,
          primaryType,
          coverImage: upgradeItunesCover(item.artworkUrl100),
        };
      });
  } catch {
    return [];
  }
}

export async function searchDeezerArtists(q: string, limit = 10): Promise<ArtistSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(q)}&limit=${limit}`
    );
    const cleanQ = norm(q);
    const list: ArtistSearchResult[] = (data.data || [])
      .filter((a: any) => a.id && a.name)
      .map((a: any) => ({
        id: `deezer-artist-${a.id}`,
        name: a.name,
        image: a.picture_big || a.picture_medium || a.picture || '',
        fans: typeof a.nb_fan === 'number' ? a.nb_fan : undefined,
      }));

    // Priorizar coincidencia exacta con el nombre buscado y ordenar por popularidad (fans)
    list.sort((a, b) => {
      const aExact = norm(a.name) === cleanQ ? 1 : 0;
      const bExact = norm(b.name) === cleanQ ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return (b.fans || 0) - (a.fans || 0);
    });

    // Deduplicar artistas homónimos con poquísimos fans si ya hay uno principal
    const out: ArtistSearchResult[] = [];
    const seenExact = new Set<string>();
    for (const art of list) {
      const k = norm(art.name);
      if (seenExact.has(k) && (art.fans || 0) < 500) continue;
      seenExact.add(k);
      out.push(art);
    }
    return out.slice(0, 14);
  } catch {
    return [];
  }
}

function mapDeezerRecordType(t?: string): string {
  const clean = String(t || '').toLowerCase();
  if (clean === 'ep') return 'EP';
  if (clean === 'single') return 'Single';
  if (clean === 'compile' || clean === 'compilation') return 'Compilation';
  return 'Album';
}

export async function fetchArtistAlbums(artistId: string, artistName = ''): Promise<MusicSearchResult[]> {
  if (artistId.startsWith('deezer-artist-')) {
    const id = artistId.replace(/^deezer-artist-/, '');
    try {
      const [artInfo, data] = await Promise.all([
        artistName ? Promise.resolve({ name: artistName }) : fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}`).catch(() => ({ name: '' })),
        fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}/albums?limit=100`),
      ]);
      const resolvedName = artistName || artInfo?.name || 'Artista';
      const typeRank = (t?: string) => {
        const clean = String(t || '').toLowerCase();
        if (clean === 'album') return 0;
        if (clean === 'ep') return 1;
        if (clean === 'single') return 2;
        return 3;
      };
      const raw = (data.data || []).filter((a: any) => a.id && a.title);
      // Orden cronológico ascendente por defecto (primeros lanzamientos primero) para conservar fecha original al deduplicar
      raw.sort((a: any, b: any) => {
        const tr = typeRank(a.record_type) - typeRank(b.record_type);
        if (tr !== 0) return tr;
        const da = a.release_date ? String(a.release_date) : '9999-99-99';
        const db = b.release_date ? String(b.release_date) : '9999-99-99';
        return da.localeCompare(db);
      });
      return dedupeResults(
        raw.map((item: any) => ({
          mbid: `deezer-${item.id}`,
          title: item.title,
          artist: resolvedName,
          releaseDate: item.release_date || undefined,
          primaryType: mapDeezerRecordType(item.record_type),
          coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
          fans: typeof item.fans === 'number' ? item.fans : undefined,
        }))
      );
    } catch {
      return [];
    }
  }
  return [];
}

export async function searchDeezer(q: string, limit = 20): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://api.deezer.com/search/album?q=${encodeURIComponent(q)}&limit=${limit}`
    );
    return (data.data || [])
      .filter((item: any) => item.id && item.title && item.artist?.name)
      .map((item: any) => ({
        mbid: `deezer-${item.id}`,
        title: item.title,
        artist: item.artist.name,
        primaryType:
          item.record_type === 'ep' ? 'EP' : item.record_type === 'single' ? 'Single' : 'Album',
        coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
      }));
  } catch {
    return [];
  }
}

export async function searchMusicBrainz(
  q: string,
  offset = 0,
  limit = 15
): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `${MB_BASE}/release-group?query=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}&fmt=json`,
      { 'User-Agent': USER_AGENT },
      5000
    );
    return (data['release-groups'] || [])
      .filter((rg: any) => rg.id && rg.title)
      .map((rg: any) => ({
        mbid: rg.id,
        title: rg.title,
        artist: artistCredit(rg['artist-credit']) || 'Artista desconocido',
        releaseDate: rg['first-release-date'] || undefined,
        primaryType: rg['primary-type'] || 'Album',
        coverImage: mbCoverUrl(rg.id, 250),
      }));
  } catch {
    return [];
  }
}

export async function searchFastAlbums(q: string): Promise<MusicSearchResult[]> {
  const [itunesResults, deezerResults] = await Promise.all([
    searchItunes(q, 8),
    searchDeezer(q, 8),
  ]);
  return dedupeResults([...itunesResults, ...deezerResults]);
}

// =====================================================================
// Búsqueda real por GÉNERO (Apple Music RSS Genre Charts + MusicBrainz Tags + hidratación Deezer)
// =====================================================================

export interface GenreSpec {
  label: string;
  mbTag: string;
  appleGenreId?: number;
  /** Cuando es un subgénero sin feed dedicado de Apple (ej. shoegaze, post-punk), usar MusicBrainz estricto */
  isSubgenre?: boolean;
}

const GENRE_ENTRIES: { keys: string[]; spec: GenreSpec }[] = [
  // ---- HIP-HOP ----
  {
    keys: ['hip hop', 'hip-hop', 'hiphop', 'rap', 'rap hip hop', 'hip hop rap'],
    spec: { label: 'Hip-Hop', mbTag: 'hip hop', appleGenreId: 18 },
  },
  {
    keys: [
      'boom bap',
      'conscious hip hop',
      'conscious hip-hop',
      'experimental hip hop',
      'experimental hip-hop',
      'abstract hip hop',
      'abstract hip-hop',
      'jazz rap',
      'cloud rap',
      'trap',
      'east coast hip hop',
      'east coast hip-hop',
      'west coast hip hop',
      'west coast hip-hop',
      'southern hip hop',
      'southern hip-hop',
      'grime',
      'uk drill',
      'drill',
      'industrial hip hop',
      'industrial hip-hop',
      'gangsta rap',
      'hardcore hip hop',
      'plugg',
    ],
    spec: { label: 'Hip-Hop', mbTag: 'hip hop', isSubgenre: true },
  },
  // ---- ROCK ----
  {
    keys: ['rock', 'rock and roll', 'rock n roll', 'classic rock', 'hard rock'],
    spec: { label: 'Rock', mbTag: 'rock', appleGenreId: 21 },
  },
  {
    keys: ['indie', 'indie rock'],
    spec: { label: 'Indie Rock', mbTag: 'indie rock', appleGenreId: 1004 },
  },
  {
    keys: ['alternative', 'alternativo', 'alternative rock', 'rock alternativo'],
    spec: { label: 'Alternative Rock', mbTag: 'alternative rock', appleGenreId: 20 },
  },
  {
    keys: ['punk', 'punk rock'],
    spec: { label: 'Punk Rock', mbTag: 'punk rock', appleGenreId: 1006 },
  },
  {
    keys: ['grunge'],
    spec: { label: 'Grunge', mbTag: 'grunge', appleGenreId: 1003 },
  },
  {
    keys: [
      'post-punk',
      'post punk',
      'postpunk',
      'shoegaze',
      'post-rock',
      'post rock',
      'math rock',
      'noise rock',
      'progressive rock',
      'prog rock',
      'prog',
      'psychedelic rock',
      'psychedelic',
      'psicodelico',
      'psicodélico',
      'psych rock',
      'art rock',
      'krautrock',
      'garage rock',
      'slowcore',
      'hardcore punk',
      'hardcore',
      'post-hardcore',
      'post hardcore',
      'pop punk',
      'emo',
      'midwest emo',
      'gothic rock',
      'darkwave',
      'coldwave',
      'new wave',
      'stoner rock',
      'surf rock',
      'britpop',
      'space rock',
      'noise pop',
      'blues rock',
      'folk rock',
      'glam rock',
    ],
    spec: { label: 'Rock', mbTag: 'rock', isSubgenre: true },
  },
  // ---- METAL ----
  {
    keys: ['metal', 'heavy metal'],
    spec: { label: 'Metal', mbTag: 'metal', appleGenreId: 1153 },
  },
  {
    keys: [
      'thrash metal',
      'death metal',
      'technical death metal',
      'melodic death metal',
      'brutal death metal',
      'black metal',
      'atmospheric black metal',
      'blackgaze',
      'doom metal',
      'funeral doom',
      'funeral doom metal',
      'sludge metal',
      'stoner metal',
      'progressive metal',
      'power metal',
      'nu metal',
      'metalcore',
      'deathcore',
      'grindcore',
      'industrial metal',
      'symphonic metal',
      'gothic metal',
      'folk metal',
      'post-metal',
      'post metal',
      'drone metal',
      'groove metal',
    ],
    spec: { label: 'Metal', mbTag: 'metal', isSubgenre: true },
  },
  // ---- POP ----
  {
    keys: ['pop', 'pop music'],
    spec: { label: 'Pop', mbTag: 'pop', appleGenreId: 14 },
  },
  {
    keys: ['k-pop', 'kpop'],
    spec: { label: 'K-Pop', mbTag: 'k-pop', appleGenreId: 51 },
  },
  {
    keys: [
      'synthpop',
      'synth-pop',
      'synth pop',
      'art pop',
      'dream pop',
      'dreampop',
      'chamber pop',
      'indie pop',
      'electropop',
      'hyperpop',
      'city pop',
      'baroque pop',
      'sophisti-pop',
      'sophisti pop',
      'dance-pop',
      'dance pop',
      'j-pop',
      'jpop',
      'shibuya-kei',
      'twee pop',
      'power pop',
      'psychedelic pop',
      'sunshine pop',
    ],
    spec: { label: 'Pop', mbTag: 'pop', isSubgenre: true },
  },
  // ---- ELECTRÓNICA ----
  {
    keys: ['electronic', 'electronica', 'electrónica', 'edm'],
    spec: { label: 'Electrónica', mbTag: 'electronic', appleGenreId: 7 },
  },
  {
    keys: ['ambient'],
    spec: { label: 'Ambient', mbTag: 'ambient', appleGenreId: 1056 },
  },
  {
    keys: ['techno'],
    spec: { label: 'Techno', mbTag: 'techno', appleGenreId: 1060 },
  },
  {
    keys: ['dance', 'disco'],
    spec: { label: 'Dance / Disco', mbTag: 'dance', appleGenreId: 17 },
  },
  {
    keys: [
      'dark ambient',
      'drone',
      'idm',
      'detroit techno',
      'minimal techno',
      'dub techno',
      'industrial techno',
      'acid techno',
      'drum and bass',
      'dnb',
      'jungle',
      'breakbeat',
      'uk garage',
      'dubstep',
      'trip-hop',
      'trip hop',
      'downtempo',
      'synthwave',
      'vaporwave',
      'glitch',
      'electro',
      'lo-fi',
      'lofi',
      'chillwave',
      'footwork',
      'witch house',
      'industrial',
      'ebm',
      'trance',
      'psytrance',
      'big beat',
      'folktronica',
      'ambient techno',
      'berlin school',
    ],
    spec: { label: 'Electrónica', mbTag: 'electronic', isSubgenre: true },
  },
  // ---- HOUSE ----
  {
    keys: ['house'],
    spec: { label: 'House', mbTag: 'house', appleGenreId: 1058 },
  },
  {
    keys: [
      'deep house',
      'tech house',
      'french house',
      'acid house',
      'microhouse',
      'lo-fi house',
      'lofi house',
      'outsider house',
      'progressive house',
      'chicago house',
      'electro house',
      'nu-disco',
      'nu disco',
      'italo disco',
      'afro house',
      'balearic beat',
    ],
    spec: { label: 'House', mbTag: 'house', isSubgenre: true },
  },
  // ---- JAZZ ----
  {
    keys: ['jazz'],
    spec: { label: 'Jazz', mbTag: 'jazz', appleGenreId: 11 },
  },
  {
    keys: [
      'bebop',
      'hard bop',
      'modal jazz',
      'cool jazz',
      'free jazz',
      'spiritual jazz',
      'jazz fusion',
      'avant-garde jazz',
      'nu jazz',
      'post-bop',
      'bossa nova',
      'acid jazz',
      'smooth jazz',
      'swing',
      'big band',
    ],
    spec: { label: 'Jazz', mbTag: 'jazz', isSubgenre: true },
  },
  // ---- R&B Y SOUL ----
  {
    keys: ['r&b', 'rnb', 'r and b', 'rhythm and blues'],
    spec: { label: 'R&B', mbTag: 'r&b', appleGenreId: 15 },
  },
  {
    keys: ['soul'],
    spec: { label: 'Soul', mbTag: 'soul', appleGenreId: 1136 },
  },
  {
    keys: ['funk', 'soul & funk', 'soul funk'],
    spec: { label: 'Funk', mbTag: 'funk', appleGenreId: 1133 },
  },
  {
    keys: [
      'neo-soul',
      'neo soul',
      'contemporary r&b',
      'alternative r&b',
      'p-funk',
      'motown',
      'quiet storm',
      'psychedelic soul',
      'southern soul',
      'boogie',
    ],
    spec: { label: 'R&B / Soul', mbTag: 'soul', isSubgenre: true },
  },
  // ---- FOLK Y COUNTRY ----
  {
    keys: ['folk'],
    spec: { label: 'Folk', mbTag: 'folk', appleGenreId: 1289 },
  },
  {
    keys: ['country'],
    spec: { label: 'Country', mbTag: 'country', appleGenreId: 6 },
  },
  {
    keys: [
      'indie folk',
      'freak folk',
      'psychedelic folk',
      'chamber folk',
      'contemporary folk',
      'neofolk',
      'singer-songwriter',
      'cantautor',
      'alt-country',
      'americana',
      'outlaw country',
      'bluegrass',
      'anti-folk',
      'american primitivism',
    ],
    spec: { label: 'Folk / Country', mbTag: 'folk', isSubgenre: true },
  },
  // ---- OTROS / MUNDO ----
  {
    keys: ['reggaeton', 'regueton', 'reguetón', 'latino', 'latin', 'latin music', 'urbano', 'musica latina', 'música latina'],
    spec: { label: 'Latino / Urbano', mbTag: 'reggaeton', appleGenreId: 12 },
  },
  {
    keys: ['reggae'],
    spec: { label: 'Reggae', mbTag: 'reggae', appleGenreId: 24 },
  },
  {
    keys: ['blues'],
    spec: { label: 'Blues', mbTag: 'blues', appleGenreId: 2 },
  },
  {
    keys: ['classical', 'clasica', 'clásica', 'musica clasica', 'música clásica'],
    spec: { label: 'Clásica', mbTag: 'classical', appleGenreId: 5 },
  },
  {
    keys: ['soundtrack', 'bso', 'banda sonora', 'bandas sonoras', 'ost', 'score'],
    spec: { label: 'Bandas Sonoras', mbTag: 'soundtrack', appleGenreId: 16 },
  },
  {
    keys: [
      'dub',
      'ska',
      'dancehall',
      'rocksteady',
      'delta blues',
      'electric blues',
      'chicago blues',
      'modern classical',
      'contemporary classical',
      'minimalism',
      'baroque',
      'flamenco',
      'salsa',
      'afrobeat',
      'afrobeats',
      'cumbia',
      'bachata',
      'tango',
      'mpb',
      'tropicalia',
    ],
    spec: { label: 'Músicas del Mundo', mbTag: 'flamenco', isSubgenre: true },
  },
];

const cleanGenreKey = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Subgéneros adicionales de Nivel 2 y 3 (taxonomía abierta MusicBrainz) reconocidos directamente al buscar por texto
const EXTRA_SUBGENRE_TAGS: string[] = [
  // Rock
  'slacker rock', 'jangle pop', 'madchester', 'indietronica', 'no wave', 'dance-punk',
  'post-punk revival', 'deathrock', 'synth-punk', 'screamo', 'crust punk', 'anarcho-punk',
  'skate punk', 'd-beat', 'riot grrrl', 'canterbury scene', 'zeuhl', 'avant-prog',
  'symphonic prog', 'neo-prog', 'acid rock', 'neo-psychedelia', 'garage punk',
  'southern rock', 'heartland rock',
  // Metal
  'depressive black metal', 'melodic black metal', 'symphonic black metal', 'raw black metal',
  'post-black metal', 'blackened death metal', 'old school death metal', 'progressive death metal',
  'death-doom', 'slam death metal', 'dissonant death metal', 'traditional doom metal',
  'atmospheric sludge', 'epic doom metal', 'speed metal', 'nwobhm', 'djent', 'viking metal',
  'mathcore', 'alternative metal', 'rap metal', 'crossover thrash',
  // Electrónica & House & Techno
  'garage house', 'hard techno', 'melodic techno', 'leftfield techno', 'electroacoustic',
  'musique concrete', 'new age', 'plunderphonics', 'sound collage', 'liquid drum and bass',
  'neurofunk', '2-step', 'future garage', 'breakcore',
  // Pop
  'hypnagogic pop', 'bedroom pop', 'bubblegum bass', 'eurodance', 'new romantic', 'futurepop',
  'kayokyoku', 'mandopop', 'cantopop', 'french pop', 'chanson', 'latin pop',
  // Hip-Hop
  'g-funk', 'memphis rap', 'dirty south', 'golden age hip-hop', 'old school hip-hop',
  'lo-fi hip-hop', 'instrumental hip-hop', 'turntablism', 'horrorcore', 'chicago drill',
  'pluggnb', 'rage', 'emo rap', 'phonk', 'latin trap', 'crunk', 'hyphy',
  // R&B / Soul / Funk
  'new jack swing', 'trap soul', 'bedroom r&b', 'doo-wop', 'northern soul', 'smooth soul',
  'blue-eyed soul', 'chicago soul', 'gospel', 'jazz-funk', 'synth-funk', 'afro-funk',
  'deep funk', 'go-go', 'funk rock',
  // Jazz
  'vocal jazz', 'dixieland', 'gypsy jazz', 'third stream', 'dark jazz', 'soul jazz',
  'latin jazz', 'afro-cuban jazz',
  // Folk / Country / Blues
  'traditional folk', 'celtic folk', 'honky tonk', 'country rock', 'nashville sound',
  'gothic country', 'progressive bluegrass', 'acoustic blues', 'texas blues', 'country blues',
  'jump blues', 'soul blues',
  // Latino / Caribe / Mundo / Clásica / BSO
  'bolero', 'corridos tumbados', 'regional mexicano', 'rock en espanol', 'nueva trova',
  'merengue', 'vallenato', 'samba', 'fado', 'rumba', 'copla', 'roots reggae', 'highlife',
  'desert blues', 'gnawa', 'ethio-jazz', 'amapiano', 'romantic', 'impressionism',
  'chamber music', 'opera', 'choral', 'orchestral', 'film score', 'video game music',
  'anime soundtrack', 'musical theatre', 'library music',
];

const EXTRA_SUBGENRE_SET = new Set(
  EXTRA_SUBGENRE_TAGS.map((s) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[-_/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
);

export function resolveGenreQuery(q: string, forceGenre = false): GenreSpec | null {
  const clean = cleanGenreKey(q);
  if (!clean) return null;

  for (const entry of GENRE_ENTRIES) {
    for (const k of entry.keys) {
      if (cleanGenreKey(k) === clean) {
        const useExactSubTag = entry.spec.isSubgenre && clean !== cleanGenreKey(entry.spec.mbTag);
        return {
          ...entry.spec,
          label: useExactSubTag
            ? formatGenreLabel(q.trim())
            : entry.spec.label,
          mbTag: useExactSubTag ? q.trim().toLowerCase() : entry.spec.mbTag,
        };
      }
    }
  }

  if (EXTRA_SUBGENRE_SET.has(clean) || forceGenre) {
    return {
      label: formatGenreLabel(q.trim()),
      mbTag: q.trim().toLowerCase(),
      isSubgenre: true,
    };
  }
  return null;
}

const isGenericCompilationArtist = (artist: string) => {
  const n = norm(artist);
  return (
    n === 'variousartists' ||
    n === 'variosartistas' ||
    n === 'various' ||
    n === 'unknownartist' ||
    n === 'soundtrack'
  );
};

async function fetchAppleGenreAlbums(
  genreId: number,
  country: 'us' | 'es' = 'us',
  limit = 60,
  allowCompilations = false
): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://itunes.apple.com/${country}/rss/topalbums/limit=${limit}/explicit=true/genre=${genreId}/json`,
      {},
      5000
    );
    const rawEntries = data.feed?.entry;
    const entries: any[] = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];
    return entries
      .map((entry: any) => {
        const id = entry?.id?.attributes?.['im:id'];
        const title = String(entry?.['im:name']?.label || '').trim();
        const artist = String(entry?.['im:artist']?.label || '').trim();
        const imgs: any[] = Array.isArray(entry?.['im:image']) ? entry['im:image'] : [];
        const rawImg = imgs.length ? String(imgs[imgs.length - 1]?.label || '') : '';
        const coverImage = rawImg ? rawImg.replace(/\d+x\d+bb/i, '600x600bb') : '';
        const rel = entry?.['im:releaseDate']?.label
          ? String(entry['im:releaseDate'].label).slice(0, 10)
          : undefined;
        const itemCount = Number(entry?.['im:itemCount']?.label || 0);
        const primaryType =
          /\bEP\b/i.test(title) || (itemCount >= 3 && itemCount <= 6)
            ? 'EP'
            : itemCount > 0 && itemCount <= 2
              ? 'Single'
              : 'Album';
        return {
          mbid: id ? `itunes-${id}` : '',
          title,
          artist,
          releaseDate: rel,
          primaryType,
          coverImage,
        } satisfies MusicSearchResult;
      })
      .filter((a) => a.mbid && a.title && a.artist && (allowCompilations || !isGenericCompilationArtist(a.artist)));
  } catch {
    return [];
  }
}

async function fetchDeezerTopAlbumsForArtist(
  artistId: string,
  artistName: string,
  take = 3
): Promise<MusicSearchResult[]> {
  const id = artistId.replace(/^deezer-artist-/, '');
  try {
    const data = await fetchJson(
      `https://api.deezer.com/artist/${encodeURIComponent(id)}/albums?limit=16`,
      {},
      3000
    );
    const items = (data.data || [])
      .filter((a: any) => a.id && a.title && String(a.record_type || '').toLowerCase() === 'album')
      .sort((a: any, b: any) => (Number(b.fans) || 0) - (Number(a.fans) || 0))
      .slice(0, take);

    return items.map((item: any) => ({
      mbid: `deezer-${item.id}`,
      title: item.title,
      artist: artistName,
      releaseDate: item.release_date || undefined,
      primaryType: 'Album',
      coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
      fans: typeof item.fans === 'number' ? item.fans : undefined,
    }));
  } catch {
    return [];
  }
}

async function fetchMusicBrainzGenreAlbums(tag: string, limit = 35): Promise<MusicSearchResult[]> {
  try {
    const query = `tag:"${tag.replace(/"/g, '')}" AND primarytype:Album`;
    const data = await fetchJson(
      `${MB_BASE}/release-group?query=${encodeURIComponent(query)}&limit=${limit}&fmt=json`,
      { 'User-Agent': USER_AGENT },
      5500
    );
    return (data['release-groups'] || [])
      .filter((rg: any) => rg.id && rg.title)
      .map((rg: any) => ({
        mbid: rg.id,
        title: rg.title,
        artist: artistCredit(rg['artist-credit']) || 'Artista desconocido',
        releaseDate: rg['first-release-date'] || undefined,
        primaryType: rg['primary-type'] || 'Album',
        coverImage: mbCoverUrl(rg.id, 250),
      }))
      .filter((a: MusicSearchResult) => !isGenericCompilationArtist(a.artist));
  } catch {
    return [];
  }
}

async function fetchMusicBrainzGenreArtists(tag: string, limit = 35): Promise<string[]> {
  try {
    const cleanTag = cleanGenreKey(tag);
    const query = `tag:"${tag.replace(/"/g, '')}"`;
    const data = await fetchJson(
      `${MB_BASE}/artist?query=${encodeURIComponent(query)}&limit=${limit}&fmt=json`,
      { 'User-Agent': USER_AGENT },
      5500
    );
    const scored: { name: string; weight: number }[] = [];
    const seen = new Set<string>();
    for (const a of data.artists || []) {
      const name = String(a.name || '').trim();
      const k = norm(name);
      if (!name || !k || seen.has(k) || isGenericCompilationArtist(name)) continue;
      const tags: any[] = Array.isArray(a.tags) ? a.tags : [];
      const matchingTag = tags.find((t) => cleanGenreKey(String(t.name || '')) === cleanTag);
      const tagCount = matchingTag ? Number(matchingTag.count || 0) : 0;
      const maxOtherCount = tags.reduce((m, t) => Math.max(m, Number(t.count || 0)), 0);
      // Exigir que la etiqueta del género sea relevante para este artista (no una etiqueta minoritaria de 1 voto)
      if (tags.length > 0 && tagCount < Math.max(1, Math.floor(maxOtherCount * 0.25))) continue;
      seen.add(k);
      scored.push({ name, weight: tagCount * 10 + Number(a.score || 0) });
    }
    scored.sort((a, b) => b.weight - a.weight);
    return scored.map((s) => s.name);
  } catch {
    return [];
  }
}

async function lookupSingleDeezerArtist(name: string): Promise<ArtistSearchResult | null> {
  const candidates = [name];
  // Si es una colaboración "Artista A & Artista B" o "Artista A, Artista B", añadir el artista principal como respaldo
  const primary = name.split(/\s*(?:&|,|feat\.|ft\.|x)\s+/i)[0]?.trim();
  if (primary && primary.length >= 2 && primary.toLowerCase() !== name.toLowerCase()) {
    candidates.push(primary);
  }

  for (const cand of candidates) {
    try {
      const data = await fetchJson(
        `https://api.deezer.com/search/artist?q=${encodeURIComponent(cand)}&limit=4`,
        {},
        2400
      );
      const list: any[] = data.data || [];
      const clean = norm(cand);
      if (!clean) continue;
      const exact = list.find((a) => norm(String(a.name || '')) === clean);
      const close =
        exact ||
        list.find((a) => {
          const an = norm(String(a.name || ''));
          return an && (an.startsWith(clean) || clean.startsWith(an));
        });
      if (close?.id && close?.name) {
        return {
          id: `deezer-artist-${close.id}`,
          name: close.name as string,
          image: (close.picture_big || close.picture_medium || close.picture || '') as string,
          fans: typeof close.nb_fan === 'number' ? close.nb_fan : undefined,
        };
      }
    } catch {
      // probar siguiente candidato
    }
  }
  return null;
}

async function hydrateArtistsOnDeezer(names: string[], maxCount = 24): Promise<ArtistSearchResult[]> {
  const target = names.slice(0, maxCount + 6);
  const out: ArtistSearchResult[] = [];
  const seen = new Set<string>();
  const batchSize = 8;

  for (let i = 0; i < target.length && out.length < maxCount; i += batchSize) {
    const slice = target.slice(i, i + batchSize);
    const resolved = await Promise.all(slice.map((name) => lookupSingleDeezerArtist(name)));
    for (const art of resolved) {
      if (!art) continue;
      const k = norm(art.name);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(art);
      if (out.length >= maxCount) break;
    }
  }

  return out.sort((a, b) => (b.fans || 0) - (a.fans || 0));
}

export async function searchByGenre(
  spec: GenreSpec
): Promise<{ artists: ArtistSearchResult[]; results: MusicSearchResult[]; genre: { label: string } }> {
  const allowCompilations = spec.mbTag === 'soundtrack';

  // Caso 1: Género con feed oficial verificado en Apple Music RSS (Hip-Hop, Rock, Pop, Electronic, Indie, R&B, Soul, Funk, Jazz, Metal, Punk, Grunge, House, Techno, Ambient, Latino, Folk, Blues, Country, Clásica, Reggae, Dance, K-Pop…)
  if (spec.appleGenreId) {
    const [usAlbums, esAlbums, mbArtists] = await Promise.all([
      fetchAppleGenreAlbums(spec.appleGenreId, 'us', 60, allowCompilations),
      fetchAppleGenreAlbums(spec.appleGenreId, 'es', 35, allowCompilations),
      fetchMusicBrainzGenreArtists(spec.mbTag, 18),
    ]);

    const appleAlbums = dedupeResults([...usAlbums, ...esAlbums]);

    // Extraer artistas reales directamente de los álbumes top del género en Apple Music + respaldo de MusicBrainz
    const artistNames: string[] = [];
    const seenNames = new Set<string>();
    for (const alb of appleAlbums) {
      const k = norm(alb.artist);
      if (!k || seenNames.has(k) || isGenericCompilationArtist(alb.artist)) continue;
      seenNames.add(k);
      artistNames.push(alb.artist);
    }
    for (const name of mbArtists) {
      const k = norm(name);
      if (!k || seenNames.has(k) || isGenericCompilationArtist(name)) continue;
      seenNames.add(k);
      artistNames.push(name);
    }

    // Hidratar hasta 24 artistas únicos del género con sus fotos HD e IDs reales en Deezer
    const artists = (await hydrateArtistsOnDeezer(artistNames, 24)).map((a) => ({
      ...a,
      genre: spec.label,
    }));

    // Si el feed de Apple tuviera pocos discos (<25), complementar con los mejores álbumes de los artistas del género
    let extraAlbums: MusicSearchResult[] = [];
    if (appleAlbums.length < 25 && artists.length > 0) {
      const nested = await Promise.all(
        artists.slice(0, 6).map((art) => fetchDeezerTopAlbumsForArtist(art.id, art.name, 2))
      );
      extraAlbums = nested.flat();
    }

    const results = dedupeResults([...appleAlbums, ...extraAlbums]).slice(0, 60);
    return { artists, results, genre: { label: spec.label } };
  }

  // Caso 2: Subgénero específico sin feed directo en Apple (Shoegaze, Post-Punk, Dream Pop, Trip-Hop, Trap, Rock Psicodélico, Prog/Post-Rock, Flamenco…)
  const [mbArtistNames, mbAlbums] = await Promise.all([
    fetchMusicBrainzGenreArtists(spec.mbTag, 32),
    fetchMusicBrainzGenreAlbums(spec.mbTag, 36),
  ]);

  const albumArtistNames = mbAlbums.map((a) => a.artist);
  const candidateNames = Array.from(new Set([...mbArtistNames, ...albumArtistNames])).slice(0, 30);

  const artists = (await hydrateArtistsOnDeezer(candidateNames, 24)).map((a) => ({
    ...a,
    genre: spec.label,
  }));

  // Traer los mejores álbumes de estudio de los 10 artistas principales del subgénero (portadas HD de Deezer)
  const topArtistAlbumsNested = await Promise.all(
    artists.slice(0, 10).map((art) => fetchDeezerTopAlbumsForArtist(art.id, art.name, 3))
  );
  const deezerSubAlbums = topArtistAlbumsNested.flat();

  const results = dedupeResults([...deezerSubAlbums, ...mbAlbums]).slice(0, 56);
  return { artists, results, genre: { label: spec.label } };
}

function rankSearchResults(
  q: string,
  buckets: { items: MusicSearchResult[]; weight: number }[]
): MusicSearchResult[] {
  const cleanQ = norm(q);
  const words = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  const wantsSingle = words.includes('single');

  const scored: { item: MusicSearchResult; score: number }[] = [];

  for (const { items, weight } of buckets) {
    items.forEach((item, idx) => {
      const nTitle = norm(item.title);
      const nArtist = norm(item.artist);
      const combined = `${item.title} ${item.artist}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      let score = weight + Math.max(0, 22 - idx) * 2;

      // Coincidencia exacta con el título del álbum (ej. "Blonde")
      if (cleanQ && nTitle === cleanQ) {
        score += 110;
      } else if (cleanQ && (nTitle.startsWith(cleanQ) || nTitle.includes(cleanQ))) {
        score += 45;
      }

      // Coincidencia con el artista
      if (cleanQ && nArtist === cleanQ) {
        score += 60;
      } else if (cleanQ && (nArtist.startsWith(cleanQ) || nArtist.includes(cleanQ))) {
        score += 25;
      }

      // Coincidencia combinada título + artista (ej. "blonde frank ocean" → Frank Ocean - Blonde)
      if (words.length >= 2) {
        const titleHits = words.filter((w) =>
          item.title
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .includes(w)
        ).length;
        const artistHits = words.filter((w) =>
          item.artist
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .includes(w)
        ).length;
        const allHits = words.filter((w) => combined.includes(w)).length;

        if (titleHits > 0 && artistHits > 0) {
          score += 140 + (allHits === words.length ? 40 : 0);
        } else if (allHits === words.length) {
          score += 65;
        }
      }

      // Priorizar álbumes de estudio reales frente a singles sueltos o recopilatorios genéricos
      const pType = String(item.primaryType || 'Album').toLowerCase();
      if (pType === 'album') score += 28;
      else if (pType === 'ep') score += 8;
      else if (pType === 'single' && !wantsSingle) score -= 32;

      if (isGenericCompilationArtist(item.artist)) score -= 45;
      if (item.coverImage) score += 6;

      scored.push({ item, score });
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return dedupeResults(scored.map((s) => s.item));
}

export async function searchCatalog(
  q: string,
  page = 1,
  forceGenre = false
): Promise<{ artists: ArtistSearchResult[]; results: MusicSearchResult[]; genre?: { label: string } }> {
  // Si el usuario busca un género (ej. "hip hop", "rock", "shoegaze") o pulsa una pill de género,
  // devolvemos artistas reales y álbumes reales de ese género.
  const genreSpec = resolveGenreQuery(q, forceGenre);
  if (genreSpec) {
    return searchByGenre(genreSpec);
  }

  const limit = 25;
  const offset = (Math.max(1, page) - 1) * limit;

  const [artists, deezerResults, itunesResults, mbResults] = await Promise.all([
    page === 1 ? searchDeezerArtists(q, 16) : Promise.resolve([]),
    page === 1 ? searchDeezer(q, 25) : Promise.resolve([]),
    page === 1 ? searchItunes(q, 25) : Promise.resolve([]),
    searchMusicBrainz(q, offset, 20),
  ]);

  // Si el término coincide claramente con un artista principal popular (ej. "frank ocean", "walls", "radiohead"),
  // añadimos sus 4 álbumes de estudio más populares para complementar los resultados por título.
  let artistBoostAlbums: MusicSearchResult[] = [];
  const cleanQ = norm(q);
  const topArtist = artists[0];
  if (
    page === 1 &&
    topArtist &&
    (topArtist.fans || 0) >= 3000 &&
    (norm(topArtist.name) === cleanQ || norm(topArtist.name).startsWith(cleanQ))
  ) {
    artistBoostAlbums = await fetchDeezerTopAlbumsForArtist(topArtist.id, topArtist.name, 4);
  }

  // Intercalar y puntuar por relevancia real (título exacto, título + artista, álbum de estudio) sin sepultar Deezer debajo de iTunes
  const ranked = rankSearchResults(q, [
    { items: deezerResults, weight: 24 },
    { items: itunesResults, weight: 20 },
    { items: artistBoostAlbums, weight: 18 },
    { items: mbResults, weight: 12 },
  ]);

  return {
    artists,
    results: ranked,
  };
}

export async function searchAllProviders(q: string, page = 1): Promise<MusicSearchResult[]> {
  const { results } = await searchCatalog(q, page);
  return results;
}

// =====================================================================
// Rankings y novedades en vivo (Apple Music RSS + Deezer Charts)
// =====================================================================

export async function fetchAppleCharts(
  country: 'es' | 'us' = 'us',
  limit = 20
): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(
      `https://rss.marketingtools.apple.com/api/v2/${country}/music/most-played/${limit}/albums.json`
    );
    return (data.feed?.results || [])
      .filter((item: any) => item.id && item.name && item.artistName)
      .map((item: any) => ({
        mbid: `itunes-${item.id}`,
        title: item.name,
        artist: item.artistName,
        releaseDate: item.releaseDate || undefined,
        primaryType: 'Album',
        coverImage: upgradeItunesCover(item.artworkUrl100),
      }));
  } catch {
    return [];
  }
}

export async function fetchDeezerCharts(limit = 20): Promise<MusicSearchResult[]> {
  try {
    const data = await fetchJson(`https://api.deezer.com/chart/0/albums?limit=${limit}`);
    return (data.data || [])
      .filter((item: any) => item.id && item.title && item.artist?.name)
      .map((item: any) => ({
        mbid: `deezer-${item.id}`,
        title: item.title,
        artist: item.artist.name,
        primaryType:
          item.record_type === 'ep' ? 'EP' : item.record_type === 'single' ? 'Single' : 'Album',
        coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
      }));
  } catch {
    return [];
  }
}

export async function fetchLiveFeatured() {
  const [appleUs, appleEs, deezerChart] = await Promise.all([
    fetchAppleCharts('us', 20),
    fetchAppleCharts('es', 20),
    fetchDeezerCharts(20),
  ]);

  const trending = dedupeResults([...appleEs.slice(0, 12), ...appleUs.slice(0, 12)]).slice(0, 18);
  const globalAndIndie = dedupeResults([...deezerChart, ...appleUs]).filter(
    (a) => !trending.some((t) => t.mbid === a.mbid)
  );
  const classics = globalAndIndie.length >= 6 ? globalAndIndie.slice(0, 18) : dedupeResults([...deezerChart, ...appleUs]).slice(0, 18);
  const all = dedupeResults([...trending, ...classics]);

  return {
    trending,
    classics,
    spain: appleEs,
    global: appleUs,
    deezer: deezerChart,
    all,
  };
}

// =====================================================================
// Detalle completo de álbum por ID (iTunes / Deezer / MusicBrainz)
// =====================================================================

async function lookupItunesRaw(id: string, country?: string): Promise<any[]> {
  const suffix = country ? `&country=${country}` : '';
  const data = await fetchJson(
    `https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song${suffix}`
  );
  return data.results || [];
}

export async function fetchItunesAlbumDetails(itunesId: string): Promise<AlbumRecordInput> {
  const id = itunesId.replace(/^itunes-/, '');
  let results = await lookupItunesRaw(id);
  if (!results.length) {
    results = await lookupItunesRaw(id, 'es');
  }
  const coll = results.find((r: any) => r.wrapperType === 'collection') || results[0];
  if (!coll) throw new HttpError(404, 'Álbum no encontrado en iTunes / Apple Music');

  const songs = results.filter((r: any) => r.wrapperType === 'track');
  const tracks = songs.map((s: any, idx: number) => ({
    position: s.trackNumber || idx + 1,
    title: s.trackName,
    length: s.trackTimeMillis,
  }));

  return {
    mbid: `itunes-${id}`,
    title: coll.collectionName,
    artist: coll.artistName,
    artist_mbid: null,
    release_date: coll.releaseDate ? String(coll.releaseDate).slice(0, 10) : null,
    primary_type: coll.collectionType === 'Album' ? 'Album' : 'EP',
    secondary_types: [],
    genres: coll.primaryGenreName ? [coll.primaryGenreName] : [],
    cover_image: upgradeItunesCover(coll.artworkUrl100),
    tracks,
    details_fetched_at: new Date().toISOString(),
  };
}

export async function fetchDeezerAlbumDetails(deezerId: string): Promise<AlbumRecordInput> {
  const id = deezerId.replace(/^deezer-/, '');
  const data = await fetchJson(`https://api.deezer.com/album/${encodeURIComponent(id)}`);
  if (!data || data.error || !data.title) {
    throw new HttpError(404, 'Álbum no encontrado en Deezer');
  }

  const genres: string[] = (data.genres?.data || [])
    .map((g: any) => g.name)
    .filter(Boolean);

  const tracks = (data.tracks?.data || []).map((t: any, idx: number) => ({
    position: t.track_position || idx + 1,
    title: t.title,
    length: t.duration ? Number(t.duration) * 1000 : undefined,
  }));

  return {
    mbid: `deezer-${id}`,
    title: data.title,
    artist: data.artist?.name || 'Artista desconocido',
    artist_mbid: null,
    release_date: data.release_date || null,
    primary_type:
      data.record_type === 'ep' ? 'EP' : data.record_type === 'single' ? 'Single' : 'Album',
    secondary_types: [],
    genres,
    cover_image: data.cover_xl || data.cover_big || data.cover_medium || '',
    tracks,
    details_fetched_at: new Date().toISOString(),
  };
}

function pickRelease(releases: any[]): any | null {
  if (!releases?.length) return null;
  const score = (r: any) => (r.status === 'Official' ? 0 : 1);
  return [...releases].sort((a, b) => {
    const s = score(a) - score(b);
    if (s) return s;
    return (a.date || '9999').localeCompare(b.date || '9999');
  })[0];
}

export interface ArtistReleaseResult extends MusicSearchResult {
  artistId: string;
  isNew?: boolean;
  isUpcoming?: boolean;
}

/** Obtiene los lanzamientos más recientes (y próximos) de una lista de artistas seguidos. */
export async function fetchArtistsNewReleases(
  artists: { id: string; name: string }[]
): Promise<ArtistReleaseResult[]> {
  if (!artists.length) return [];
  const targets = artists.slice(0, 20);
  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const NEW_WINDOW_MS = 45 * DAY_MS;

  const all: ArtistReleaseResult[] = [];
  const batchSize = 6;

  for (let i = 0; i < targets.length; i += batchSize) {
    const slice = targets.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      slice.map(async (art) => {
        let deezerNumericId = art.id.startsWith('deezer-artist-')
          ? art.id.replace(/^deezer-artist-/, '')
          : '';
        let resolvedName = art.name;

        if (!deezerNumericId && art.name) {
          const found = await lookupSingleDeezerArtist(art.name);
          if (found?.id.startsWith('deezer-artist-')) {
            deezerNumericId = found.id.replace(/^deezer-artist-/, '');
            resolvedName = found.name || resolvedName;
          }
        }
        if (!deezerNumericId) return [] as ArtistReleaseResult[];

        try {
          const data = await fetchJson(
            `https://api.deezer.com/artist/${encodeURIComponent(deezerNumericId)}/albums?limit=25`,
            {},
            3500
          );
          const raw: any[] = (data.data || []).filter((a: any) => a.id && a.title && a.release_date);
          // Ordenar del más reciente al más antiguo y quedarnos con los 4 últimos por artista
          raw.sort((a, b) => String(b.release_date || '').localeCompare(String(a.release_date || '')));
          const seenTitle = new Set<string>();
          const picked: ArtistReleaseResult[] = [];

          for (const item of raw) {
            const tk = norm(String(item.title));
            if (!tk || seenTitle.has(tk)) continue;
            seenTitle.add(tk);

            const relMs = new Date(`${String(item.release_date).slice(0, 10)}T12:00:00Z`).getTime();
            const isUpcoming = Number.isFinite(relMs) && relMs > now;
            const isNew = Number.isFinite(relMs) && !isUpcoming && now - relMs <= NEW_WINDOW_MS;

            picked.push({
              mbid: `deezer-${item.id}`,
              title: item.title,
              artist: resolvedName,
              artistId: `deezer-artist-${deezerNumericId}`,
              releaseDate: String(item.release_date).slice(0, 10),
              primaryType: mapDeezerRecordType(item.record_type),
              coverImage: item.cover_xl || item.cover_big || item.cover_medium || '',
              fans: typeof item.fans === 'number' ? item.fans : undefined,
              isNew,
              isUpcoming,
            });
            if (picked.length >= 3) break;
          }
          return picked;
        } catch {
          return [] as ArtistReleaseResult[];
        }
      })
    );
    all.push(...batchResults.flat());
  }

  // Deduplicar y ordenar por fecha de lanzamiento más reciente primero
  const seen = new Set<string>();
  const deduped: ArtistReleaseResult[] = [];
  all.sort((a, b) => String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')));
  for (const r of all) {
    const k = `${norm(r.artist)}|${norm(r.title)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(r);
  }
  return deduped.slice(0, 30);
}

export async function fetchArtistProfile(
  artistId = '',
  artistName = ''
): Promise<{ artist: ArtistSearchResult | null; results: MusicSearchResult[] }> {
  let resolved: ArtistSearchResult | null = null;

  if (artistId.startsWith('deezer-artist-')) {
    const id = artistId.replace(/^deezer-artist-/, '');
    const [info, results] = await Promise.all([
      fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}`, {}, 4500).catch(() => null),
      fetchArtistAlbums(artistId, artistName),
    ]);
    resolved = info?.id
      ? {
          id: `deezer-artist-${info.id}`,
          name: info.name || artistName || 'Artista',
          image: info.picture_xl || info.picture_big || info.picture_medium || '',
          fans: typeof info.nb_fan === 'number' ? info.nb_fan : undefined,
        }
      : {
          id: artistId,
          name: artistName || results[0]?.artist || 'Artista',
          image: results[0]?.coverImage || '',
        };
    return { artist: resolved, results };
  }

  if (artistName.trim()) {
    resolved = await lookupSingleDeezerArtist(artistName.trim());
    if (resolved) {
      const id = resolved.id.replace(/^deezer-artist-/, '');
      const [info, results] = await Promise.all([
        fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}`, {}, 4000).catch(() => null),
        fetchArtistAlbums(resolved.id, resolved.name),
      ]);
      if (info?.id) {
        resolved = {
          id: `deezer-artist-${info.id}`,
          name: info.name || resolved.name,
          image: info.picture_xl || info.picture_big || resolved.image,
          fans: typeof info.nb_fan === 'number' ? info.nb_fan : resolved.fans,
        };
      }
      return { artist: resolved, results };
    }

    // Respaldo si el artista no está en Deezer: buscar sus álbumes en iTunes/MusicBrainz
    const [it, mb] = await Promise.all([
      searchItunes(artistName.trim(), 25),
      searchMusicBrainz(`artist:"${artistName.trim().replace(/"/g, '')}"`, 0, 25),
    ]);
    const cleanTarget = norm(artistName);
    const filtered = dedupeResults([...it, ...mb]).filter((a) => {
      const n = norm(a.artist);
      return n === cleanTarget || n.includes(cleanTarget) || cleanTarget.includes(n);
    });
    return {
      artist: {
        id: `name-${cleanTarget || 'artist'}`,
        name: artistName.trim(),
        image: filtered[0]?.coverImage || '',
      },
      results: filtered,
    };
  }

  return { artist: null, results: [] };
}

const NON_GENRE_TAGS = new Set([
  'seen live',
  'favorite',
  'favorites',
  'favourites',
  'album',
  'albums',
  'english',
  'american',
  'british',
  'spanish',
  'french',
  'german',
  'japanese',
  'swedish',
  'canadian',
  'australian',
  'male vocalists',
  'female vocalists',
  'instrumental',
  'explicit',
  'lp',
  'ep',
  'cd',
  'vinyl',
]);

const ACRONYM_GENRE_MAP: Record<string, string> = {
  'r&b': 'R&B',
  'contemporary r&b': 'Contemporary R&B',
  'alternative r&b': 'Alternative R&B',
  'hip hop': 'Hip-Hop',
  'hip-hop': 'Hip-Hop',
  'idm': 'IDM',
  'edm': 'EDM',
  'ebm': 'EBM',
  'dnb': 'Drum and Bass',
  'uk garage': 'UK Garage',
  'uk drill': 'UK Drill',
  'lo-fi': 'Lo-Fi',
  'lo-fi house': 'Lo-Fi House',
  'nu-disco': 'Nu-Disco',
  'j-pop': 'J-Pop',
  'k-pop': 'K-Pop',
  'p-funk': 'P-Funk',
  'mpb': 'MPB',
  'synthpop': 'Synth-Pop',
  'synth-pop': 'Synth-Pop',
  'post-punk': 'Post-Punk',
  'post-rock': 'Post-Rock',
  'post-hardcore': 'Post-Hardcore',
  'post-metal': 'Post-Metal',
  'post-bop': 'Post-Bop',
  'trip-hop': 'Trip-Hop',
  'neo-soul': 'Neo-Soul',
  'alt-country': 'Alt-Country',
};

function formatGenreLabel(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  const lower = clean.toLowerCase();
  if (ACRONYM_GENRE_MAP[lower]) return ACRONYM_GENRE_MAP[lower];
  return clean.replace(/(^|[\s-/])([a-záéíóúñ])/gi, (_, sep, ch) => `${sep}${ch.toUpperCase()}`);
}

function extractMusicBrainzGenres(rg: any, max = 6): string[] {
  const official: any[] = Array.isArray(rg?.genres) ? rg.genres : [];
  const tags: any[] = Array.isArray(rg?.tags) ? rg.tags : [];
  const source = official.length > 0 ? official : tags;

  const seen = new Set<string>();
  const out: string[] = [];

  for (const g of [...source].sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))) {
    const rawName = String(g?.name || '').trim();
    const lower = rawName.toLowerCase();
    if (!rawName || lower.length < 2 || lower.length > 34) continue;
    if (/^\d{4}s?$/.test(lower) || NON_GENRE_TAGS.has(lower)) continue;
    const formatted = formatGenreLabel(rawName);
    const key = cleanGenreKey(formatted);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(formatted);
    if (out.length >= max) break;
  }
  return out;
}

const GENERIC_COMMERCIAL_GENRES = new Set([
  'pop',
  'alternative',
  'rock',
  'electronic',
  'hip hop rap',
  'hip-hop/rap',
  'rap hip hop',
  'r&b soul',
  'r&b/soul',
  'music',
  'música',
  'musica',
]);

function mergeAlbumGenres(primary: string[], fallback: string[], max = 6): string[] {
  // Si MusicBrainz devuelve 2+ subgéneros precisos, descartar géneros comerciales demasiado genéricos de iTunes/Deezer (ej. "Pop" en Blonde)
  const filteredFallback =
    primary.length >= 2
      ? fallback.filter((g) => !GENERIC_COMMERCIAL_GENRES.has(cleanGenreKey(String(g || ''))))
      : fallback;

  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of [...primary, ...filteredFallback]) {
    const formatted = formatGenreLabel(String(g || ''));
    const key = cleanGenreKey(formatted);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(formatted);
    if (out.length >= max) break;
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchMbJsonWithRetry(url: string, timeoutMs = 4500): Promise<any | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 503 || res.status === 429) {
        if (attempt === 0) {
          await sleep(1100);
          continue;
        }
        return null;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }
  return null;
}

export interface MusicBrainzMetaResult {
  rating: number | null;
  count: number;
  source: 'MusicBrainz' | null;
  genres: string[];
}

export async function fetchMusicBrainzMetadata(
  artist: string,
  title: string
): Promise<MusicBrainzMetaResult | null> {
  const cleanTitle = title
    .replace(/[’‘]/g, "'")
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\s*[-–—:]\s*(ep|single|deluxe|remaster(ed)?|anniversary|expanded|bonus|edition|live|version).*$/i, '')
    .replace(/"/g, '')
    .trim();
  const cleanArtist = artist
    .replace(/[’‘]/g, "'")
    .replace(/"/g, '')
    .trim();
  if (!cleanTitle || !cleanArtist) return null;

  const primaryArtist = cleanArtist.split(/\s*(?:&|,|feat\.|ft\.)\s+/i)[0]?.trim() || cleanArtist;
  const targetTitle = norm(cleanTitle);
  const targetArtist = norm(primaryArtist);

  try {
    let data = await fetchMbJsonWithRetry(
      `${MB_BASE}/release-group?query=${encodeURIComponent(`releasegroup:"${cleanTitle}" AND artist:"${primaryArtist}"`)}&limit=6&fmt=json`,
      4500
    );
    let rgs: any[] = data?.['release-groups'] || [];

    if (!rgs.length) {
      await sleep(1050);
      data = await fetchMbJsonWithRetry(
        `${MB_BASE}/release-group?query=${encodeURIComponent(`artist:"${primaryArtist}" AND primarytype:Album`)}&limit=25&fmt=json`,
        4500
      );
      rgs = data?.['release-groups'] || [];
    }

    if (!rgs.length) return null;

    // Puntuar candidatos dando prioridad al release-group de estudio original (donde se concentran votos y subgéneros)
    const ranked = rgs
      .filter((rg) => rg?.id)
      .map((rg) => {
        const rgTitle = norm(String(rg.title || ''));
        const rgArtist = norm(artistCredit(rg['artist-credit']));
        let score = 0;
        if (rgTitle === targetTitle) score += 60;
        else if (rgTitle.startsWith(targetTitle) || targetTitle.startsWith(rgTitle)) score += 30;
        if (rgArtist === targetArtist) score += 40;
        else if (rgArtist.includes(targetArtist) || targetArtist.includes(rgArtist)) score += 20;
        if (rg['primary-type'] === 'Album') score += 15;
        const sec: string[] = Array.isArray(rg['secondary-types']) ? rg['secondary-types'] : [];
        if (sec.length === 0) score += 15;
        return { rg, score };
      })
      .filter((x) => x.score >= 50)
      .sort((a, b) => b.score - a.score);

    const best = ranked[0]?.rg;
    if (!best?.id) return null;

    // Extraer tags iniciales ya presentes en la respuesta de búsqueda como respaldo instantáneo
    let bestGenres: string[] = extractMusicBrainzGenres(best, 6);
    let bestRating: number | null = null;
    let bestCount = 0;

    // Respetar el rate limit de 1 req/s de MusicBrainz antes de pedir ratings + géneros oficiales
    await sleep(1050);
    const details = await fetchMbJsonWithRetry(
      `${MB_BASE}/release-group/${encodeURIComponent(best.id)}?inc=ratings+genres+tags&fmt=json`,
      4500
    );

    if (details) {
      const genres = extractMusicBrainzGenres(details, 6);
      if (genres.length > 0) bestGenres = genres;
      const val = details?.rating?.value;
      const count = Number(details?.rating?.['votes-count'] || 0);
      if (val != null && count > 0) {
        bestRating = Math.round(Number(val) * 100) / 100;
        bestCount = count;
      }
    }

    if (bestRating == null && bestGenres.length === 0) return null;
    return {
      rating: bestRating,
      count: bestCount,
      source: bestRating != null ? 'MusicBrainz' : null,
      genres: bestGenres,
    };
  } catch {
    return null;
  }
}

export async function fetchMusicBrainzRating(
  artist: string,
  title: string
): Promise<{ rating: number; count: number; source: 'MusicBrainz' } | null> {
  const meta = await fetchMusicBrainzMetadata(artist, title);
  if (!meta || meta.rating == null || meta.count <= 0) return null;
  return { rating: meta.rating, count: meta.count, source: 'MusicBrainz' };
}

export async function fetchMusicBrainzAlbumDetails(mbid: string): Promise<AlbumRecordInput> {
  const rg = await fetchJson(
    `${MB_BASE}/release-group/${encodeURIComponent(mbid)}?inc=genres+tags+artist-credits+releases+ratings&fmt=json`,
    { 'User-Agent': USER_AGENT },
    8000
  ).catch((err) => {
    if (err instanceof HttpError && err.status === 404) {
      throw new HttpError(404, 'Álbum no encontrado en MusicBrainz');
    }
    throw new HttpError(502, 'Error al consultar MusicBrainz');
  });

  const genres = extractMusicBrainzGenres(rg, 8);

  let tracks: { position: number; title: string; length?: number }[] = [];
  const release = pickRelease(rg.releases || []);
  if (release) {
    try {
      const rel = await fetchJson(
        `${MB_BASE}/release/${encodeURIComponent(release.id)}?inc=recordings&fmt=json`,
        { 'User-Agent': USER_AGENT },
        7000
      );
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
    } catch {
      tracks = [];
    }
  }

  const extVal = rg.rating?.value;
  const extCount = Number(rg.rating?.['votes-count'] || 0);
  const credit = rg['artist-credit'] || [];
  return {
    mbid,
    title: rg.title,
    artist: artistCredit(credit) || 'Artista desconocido',
    artist_mbid: credit[0]?.artist?.id || null,
    release_date: rg['first-release-date'] || null,
    primary_type: rg['primary-type'] || 'Album',
    secondary_types: rg['secondary-types'] || [],
    cover_image: mbCoverUrl(mbid, 500),
    genres,
    tracks,
    details_fetched_at: new Date().toISOString(),
    external_rating: extVal != null && extCount > 0 ? Math.round(Number(extVal) * 100) / 100 : null,
    external_rating_count: extVal != null && extCount > 0 ? extCount : 0,
    external_rating_source: extVal != null && extCount > 0 ? 'MusicBrainz' : null,
  };
}

export async function fetchAlbumDetails(id: string): Promise<AlbumRecordInput> {
  if (id.startsWith('itunes-')) {
    const album = await fetchItunesAlbumDetails(id);
    const meta = await fetchMusicBrainzMetadata(album.artist, album.title);
    if (meta) {
      if (meta.genres.length > 0) {
        album.genres = mergeAlbumGenres(meta.genres, album.genres, 6);
      }
      if (meta.rating != null && meta.count > 0) {
        album.external_rating = meta.rating;
        album.external_rating_count = meta.count;
        album.external_rating_source = 'MusicBrainz';
      }
    }
    return album;
  }
  if (id.startsWith('deezer-')) {
    const album = await fetchDeezerAlbumDetails(id);
    const meta = await fetchMusicBrainzMetadata(album.artist, album.title);
    if (meta) {
      if (meta.genres.length > 0) {
        album.genres = mergeAlbumGenres(meta.genres, album.genres, 6);
      }
      if (meta.rating != null && meta.count > 0) {
        album.external_rating = meta.rating;
        album.external_rating_count = meta.count;
        album.external_rating_source = 'MusicBrainz';
      }
    }
    return album;
  }
  return fetchMusicBrainzAlbumDetails(id);
}
