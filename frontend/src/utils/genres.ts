export interface GenreBranch {
  id: string;
  label: string;
  /** Etiqueta/consulta para explorar toda esta rama (Nivel 2) */
  query: string;
  /** Subgéneros específicos de Nivel 3 */
  subgenres: string[];
}

export interface GenreFamily {
  id: string;
  label: string;
  /** Consulta para explorar todo el macro-género (Nivel 1) */
  query: string;
  /** Ramas intermedias (Nivel 2) */
  branches: GenreBranch[];
}

/**
 * Árbol jerárquico de géneros musicales de 3 niveles (Nivel 1: Familia → Nivel 2: Rama → Nivel 3: Subgénero),
 * alineado con la taxonomía abierta de MusicBrainz (~280 subgéneros reales).
 */
export const GENRE_FAMILIES: GenreFamily[] = [
  {
    id: 'rock',
    label: 'Rock',
    query: 'Rock',
    branches: [
      {
        id: 'rock-alt-indie',
        label: 'Alternative & Indie',
        query: 'Indie Rock',
        subgenres: [
          'Alternative Rock',
          'Shoegaze',
          'Dream Pop',
          'Slowcore',
          'Noise Pop',
          'Britpop',
          'Slacker Rock',
          'Jangle Pop',
          'Madchester',
          'Indietronica',
          'Indie Pop',
        ],
      },
      {
        id: 'rock-postpunk',
        label: 'Post-Punk & Goth',
        query: 'Post-Punk',
        subgenres: [
          'Gothic Rock',
          'Darkwave',
          'Coldwave',
          'New Wave',
          'No Wave',
          'Dance-Punk',
          'Post-Punk Revival',
          'Deathrock',
          'Synth-Punk',
        ],
      },
      {
        id: 'rock-punk',
        label: 'Punk & Hardcore',
        query: 'Punk Rock',
        subgenres: [
          'Hardcore Punk',
          'Post-Hardcore',
          'Pop Punk',
          'Emo',
          'Midwest Emo',
          'Screamo',
          'Crust Punk',
          'Anarcho-Punk',
          'Skate Punk',
          'D-Beat',
          'Riot Grrrl',
          'Noise Rock',
        ],
      },
      {
        id: 'rock-prog',
        label: 'Prog & Experimental',
        query: 'Progressive Rock',
        subgenres: [
          'Art Rock',
          'Krautrock',
          'Post-Rock',
          'Math Rock',
          'Canterbury Scene',
          'Zeuhl',
          'Avant-Prog',
          'Space Rock',
          'Symphonic Prog',
          'Neo-Prog',
        ],
      },
      {
        id: 'rock-classic',
        label: 'Psicodélico, Garage & Clásico',
        query: 'Classic Rock',
        subgenres: [
          'Psychedelic Rock',
          'Acid Rock',
          'Neo-Psychedelia',
          'Garage Rock',
          'Garage Punk',
          'Surf Rock',
          'Stoner Rock',
          'Hard Rock',
          'Blues Rock',
          'Glam Rock',
          'Southern Rock',
          'Grunge',
          'Heartland Rock',
        ],
      },
    ],
  },
  {
    id: 'metal',
    label: 'Metal',
    query: 'Metal',
    branches: [
      {
        id: 'metal-black',
        label: 'Black Metal',
        query: 'Black Metal',
        subgenres: [
          'Atmospheric Black Metal',
          'Blackgaze',
          'Depressive Black Metal',
          'Melodic Black Metal',
          'Symphonic Black Metal',
          'Raw Black Metal',
          'Post-Black Metal',
          'Blackened Death Metal',
        ],
      },
      {
        id: 'metal-death',
        label: 'Death Metal',
        query: 'Death Metal',
        subgenres: [
          'Technical Death Metal',
          'Melodic Death Metal',
          'Brutal Death Metal',
          'Progressive Death Metal',
          'Death-Doom',
          'Slam Death Metal',
          'Dissonant Death Metal',
          'Old School Death Metal',
        ],
      },
      {
        id: 'metal-doom',
        label: 'Doom, Sludge & Stoner',
        query: 'Doom Metal',
        subgenres: [
          'Traditional Doom Metal',
          'Funeral Doom',
          'Sludge Metal',
          'Atmospheric Sludge',
          'Stoner Metal',
          'Drone Metal',
          'Epic Doom Metal',
          'Gothic Metal',
        ],
      },
      {
        id: 'metal-heavy',
        label: 'Heavy, Thrash & Power',
        query: 'Heavy Metal',
        subgenres: [
          'Thrash Metal',
          'Speed Metal',
          'Power Metal',
          'NWOBHM',
          'Groove Metal',
          'Progressive Metal',
          'Djent',
          'Symphonic Metal',
          'Folk Metal',
          'Viking Metal',
        ],
      },
      {
        id: 'metal-core',
        label: 'Core, Grind & Alternativo',
        query: 'Metalcore',
        subgenres: [
          'Grindcore',
          'Deathcore',
          'Mathcore',
          'Nu Metal',
          'Alternative Metal',
          'Industrial Metal',
          'Post-Metal',
          'Rap Metal',
          'Crossover Thrash',
        ],
      },
    ],
  },
  {
    id: 'electronic',
    label: 'Electrónica',
    query: 'Electronic',
    branches: [
      {
        id: 'elec-house',
        label: 'House',
        query: 'House',
        subgenres: [
          'Deep House',
          'Tech House',
          'French House',
          'Acid House',
          'Microhouse',
          'Lo-Fi House',
          'Outsider House',
          'Progressive House',
          'Chicago House',
          'Electro House',
          'Afro House',
          'Garage House',
          'Balearic Beat',
        ],
      },
      {
        id: 'elec-techno',
        label: 'Techno',
        query: 'Techno',
        subgenres: [
          'Detroit Techno',
          'Minimal Techno',
          'Dub Techno',
          'Industrial Techno',
          'Acid Techno',
          'Ambient Techno',
          'Hard Techno',
          'Melodic Techno',
        ],
      },
      {
        id: 'elec-ambient',
        label: 'Ambient & Experimental',
        query: 'Ambient',
        subgenres: [
          'Dark Ambient',
          'Drone',
          'IDM',
          'Glitch',
          'Electroacoustic',
          'Musique Concrète',
          'Berlin School',
          'New Age',
          'Plunderphonics',
          'Sound Collage',
        ],
      },
      {
        id: 'elec-bass',
        label: 'Bass, Breakbeat & UK',
        query: 'Drum and Bass',
        subgenres: [
          'Jungle',
          'Liquid Drum and Bass',
          'Neurofunk',
          'Breakbeat',
          'UK Garage',
          '2-Step',
          'Dubstep',
          'Future Garage',
          'Footwork',
          'Breakcore',
          'Big Beat',
          'Electro',
        ],
      },
      {
        id: 'elec-synth',
        label: 'Downtempo, Synth & Club',
        query: 'Downtempo',
        subgenres: [
          'Trip-Hop',
          'Synthwave',
          'Vaporwave',
          'Chillwave',
          'Witch House',
          'Lo-Fi',
          'Nu-Disco',
          'Italo Disco',
          'EBM',
          'Industrial',
          'Trance',
          'Psytrance',
          'Folktronica',
        ],
      },
    ],
  },
  {
    id: 'pop',
    label: 'Pop',
    query: 'Pop',
    branches: [
      {
        id: 'pop-art',
        label: 'Art & Indie Pop',
        query: 'Art Pop',
        subgenres: [
          'Chamber Pop',
          'Baroque Pop',
          'Dream Pop',
          'Indie Pop',
          'Noise Pop',
          'Twee Pop',
          'Psychedelic Pop',
          'Sunshine Pop',
          'Sophisti-Pop',
          'Hypnagogic Pop',
          'Bedroom Pop',
        ],
      },
      {
        id: 'pop-synth',
        label: 'Synth, Dance & Hyperpop',
        query: 'Synth-Pop',
        subgenres: [
          'Electropop',
          'Hyperpop',
          'Bubblegum Bass',
          'Dance-Pop',
          'Disco',
          'Eurodance',
          'New Romantic',
          'Futurepop',
        ],
      },
      {
        id: 'pop-global',
        label: 'Pop Asiático & Global',
        query: 'K-Pop',
        subgenres: [
          'J-Pop',
          'City Pop',
          'Shibuya-Kei',
          'Kayōkyoku',
          'French Pop',
          'Chanson',
          'Latin Pop',
          'Power Pop',
        ],
      },
    ],
  },
  {
    id: 'hiphop',
    label: 'Hip-Hop',
    query: 'Hip Hop',
    branches: [
      {
        id: 'hh-classic',
        label: 'Clásico & Regional',
        query: 'East Coast Hip-Hop',
        subgenres: [
          'Boom Bap',
          'West Coast Hip-Hop',
          'G-Funk',
          'Gangsta Rap',
          'Southern Hip-Hop',
          'Memphis Rap',
          'Hardcore Hip-Hop',
          'Old School Hip-Hop',
        ],
      },
      {
        id: 'hh-alt',
        label: 'Alternativo & Experimental',
        query: 'Experimental Hip-Hop',
        subgenres: [
          'Abstract Hip-Hop',
          'Conscious Hip-Hop',
          'Jazz Rap',
          'Industrial Hip-Hop',
          'Cloud Rap',
          'Lo-Fi Hip-Hop',
          'Instrumental Hip-Hop',
          'Turntablism',
          'Horrorcore',
        ],
      },
      {
        id: 'hh-trap',
        label: 'Trap, Drill & UK',
        query: 'Trap',
        subgenres: [
          'UK Drill',
          'Chicago Drill',
          'Grime',
          'Plugg',
          'Pluggnb',
          'Rage',
          'Emo Rap',
          'Phonk',
          'Latin Trap',
          'Crunk',
          'Hyphy',
        ],
      },
    ],
  },
  {
    id: 'rnb-soul',
    label: 'R&B, Soul & Funk',
    query: 'R&B',
    branches: [
      {
        id: 'rnb-modern',
        label: 'R&B',
        query: 'Contemporary R&B',
        subgenres: [
          'Alternative R&B',
          'New Jack Swing',
          'Quiet Storm',
          'Trap Soul',
          'Rhythm and Blues',
          'Doo-Wop',
        ],
      },
      {
        id: 'rnb-soul',
        label: 'Soul',
        query: 'Soul',
        subgenres: [
          'Neo-Soul',
          'Psychedelic Soul',
          'Southern Soul',
          'Motown',
          'Northern Soul',
          'Smooth Soul',
          'Blue-Eyed Soul',
          'Gospel',
        ],
      },
      {
        id: 'rnb-funk',
        label: 'Funk & Boogie',
        query: 'Funk',
        subgenres: [
          'P-Funk',
          'Jazz-Funk',
          'Boogie',
          'Synth-Funk',
          'Afro-Funk',
          'Deep Funk',
          'Go-Go',
          'Funk Rock',
        ],
      },
    ],
  },
  {
    id: 'jazz',
    label: 'Jazz',
    query: 'Jazz',
    branches: [
      {
        id: 'jazz-bop',
        label: 'Clásico & Bop',
        query: 'Bebop',
        subgenres: [
          'Hard Bop',
          'Cool Jazz',
          'Modal Jazz',
          'Post-Bop',
          'Swing',
          'Big Band',
          'Vocal Jazz',
          'Gypsy Jazz',
        ],
      },
      {
        id: 'jazz-avant',
        label: 'Avant-Garde & Spiritual',
        query: 'Free Jazz',
        subgenres: [
          'Spiritual Jazz',
          'Avant-Garde Jazz',
          'Third Stream',
          'Dark Jazz',
        ],
      },
      {
        id: 'jazz-fusion',
        label: 'Fusión & Moderno',
        query: 'Jazz Fusion',
        subgenres: [
          'Nu Jazz',
          'Acid Jazz',
          'Soul Jazz',
          'Smooth Jazz',
          'Latin Jazz',
          'Afro-Cuban Jazz',
          'Bossa Nova',
        ],
      },
    ],
  },
  {
    id: 'folk-country-blues',
    label: 'Folk, Country & Blues',
    query: 'Folk',
    branches: [
      {
        id: 'fcb-folk',
        label: 'Folk',
        query: 'Indie Folk',
        subgenres: [
          'Contemporary Folk',
          'Freak Folk',
          'Psychedelic Folk',
          'Chamber Folk',
          'Neofolk',
          'Singer-Songwriter',
          'Anti-Folk',
          'Traditional Folk',
          'Celtic Folk',
          'American Primitivism',
          'Folk Rock',
        ],
      },
      {
        id: 'fcb-country',
        label: 'Country',
        query: 'Country',
        subgenres: [
          'Alt-Country',
          'Americana',
          'Outlaw Country',
          'Bluegrass',
          'Honky Tonk',
          'Country Rock',
          'Gothic Country',
          'Progressive Bluegrass',
        ],
      },
      {
        id: 'fcb-blues',
        label: 'Blues',
        query: 'Blues',
        subgenres: [
          'Delta Blues',
          'Chicago Blues',
          'Electric Blues',
          'Acoustic Blues',
          'Texas Blues',
          'Country Blues',
          'Jump Blues',
          'Soul Blues',
        ],
      },
    ],
  },
  {
    id: 'world',
    label: 'Latino, Caribe & Mundo',
    query: 'Latino',
    branches: [
      {
        id: 'world-latin',
        label: 'Latino & Urbano',
        query: 'Reggaeton',
        subgenres: [
          'Salsa',
          'Bachata',
          'Cumbia',
          'Bolero',
          'Tango',
          'Corridos Tumbados',
          'Rock en Español',
          'Nueva Trova',
          'Merengue',
        ],
      },
      {
        id: 'world-iberia-br',
        label: 'Brasil & Península',
        query: 'MPB',
        subgenres: [
          'Bossa Nova',
          'Tropicália',
          'Samba',
          'Flamenco',
          'Fado',
          'Rumba',
        ],
      },
      {
        id: 'world-caribbean-africa',
        label: 'Caribe & África',
        query: 'Reggae',
        subgenres: [
          'Dub',
          'Ska',
          'Rocksteady',
          'Dancehall',
          'Roots Reggae',
          'Afrobeat',
          'Afrobeats',
          'Highlife',
          'Desert Blues',
          'Gnawa',
          'Ethio-Jazz',
          'Amapiano',
        ],
      },
    ],
  },
  {
    id: 'classical-ost',
    label: 'Clásica & BSO',
    query: 'Classical',
    branches: [
      {
        id: 'co-classical',
        label: 'Clásica',
        query: 'Classical',
        subgenres: [
          'Baroque',
          'Romantic',
          'Modern Classical',
          'Contemporary Classical',
          'Minimalism',
          'Impressionism',
          'Chamber Music',
          'Opera',
          'Choral',
          'Orchestral',
        ],
      },
      {
        id: 'co-ost',
        label: 'Bandas Sonoras',
        query: 'Soundtrack',
        subgenres: [
          'Film Score',
          'Video Game Music',
          'Anime Soundtrack',
          'Musical Theatre',
          'Library Music',
        ],
      },
    ],
  },
];

const normG = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export interface GenreLocation {
  family: GenreFamily;
  branch: GenreBranch | null;
  subgenre: string | null;
}

/** Localiza cualquier género o subgénero dentro del árbol de 3 niveles. */
export function findGenreLocation(query: string): GenreLocation | null {
  const target = normG(query);
  if (!target) return null;

  for (const family of GENRE_FAMILIES) {
    if (normG(family.label) === target || normG(family.query) === target) {
      return { family, branch: null, subgenre: null };
    }
    for (const branch of family.branches) {
      if (normG(branch.label) === target || normG(branch.query) === target) {
        return { family, branch, subgenre: null };
      }
      const sub = branch.subgenres.find((s) => normG(s) === target);
      if (sub) {
        return { family, branch, subgenre: sub };
      }
    }
  }
  return null;
}

/** Devuelve todos los nodos buscables del árbol (Nivel 1, 2 y 3) para filtrado rápido en el explorador. */
export function searchGenreNodes(term: string): { label: string; query: string; path: string }[] {
  const target = normG(term);
  if (!target) return [];
  const out: { label: string; query: string; path: string }[] = [];
  const seen = new Set<string>();

  for (const fam of GENRE_FAMILIES) {
    for (const br of fam.branches) {
      if (normG(br.label).includes(target) || normG(br.query).includes(target)) {
        const k = normG(br.query);
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ label: br.label, query: br.query, path: `${fam.label} › ${br.label}` });
        }
      }
      for (const sub of br.subgenres) {
        if (normG(sub).includes(target)) {
          const k = normG(sub);
          if (!seen.has(k)) {
            seen.add(k);
            out.push({ label: sub, query: sub, path: `${fam.label} › ${br.label}` });
          }
        }
      }
    }
  }
  return out.slice(0, 18);
}

const JUNK_GENRE_EXACT = new Set([
  'offizielle charts',
  'deutsche charts',
  'uk charts',
  'us charts',
  'billboard',
  'billboard 200',
  'grammy',
  'grammy winner',
  'grammy nominated',
  'aoty',
  'album of the year',
  'best of',
  'seen live',
  'favorite',
  'favourite',
  'favorites',
  'favourites',
  'favorite albums',
  'favourite albums',
  'my favorite',
  'loved',
  'liked',
  'owned',
  'wishlist',
  'want',
  'spotify',
  'apple music',
  'deezer',
  'tidal',
  'bandcamp',
  'soundcloud',
  'youtube',
  'discogs',
  'pitchfork',
  'metacritic',
  'allmusic',
  'rateyourmusic',
  'rym',
  'rolling stone',
  'rollingstone',
  'plattentests',
  'laut',
  'fantano',
  'the needle drop',
  'vinyl',
  'cd',
  'cassette',
  'lp',
  'ep',
  'single',
  'album',
  'compilation',
  'greatest hits',
  'anthology',
  'box set',
  'deluxe',
  'remaster',
  'remastered',
  'reissue',
  'explicit',
  'clean',
  'censored',
  'live',
  'demo',
  'bonus',
  'english',
  'german',
  'deutsch',
  'french',
  'français',
  'spanish',
  'español',
  'japanese',
  'korean',
  'italian',
  'swedish',
  'british',
  'american',
  'canadian',
  'australian',
  'uk',
  'usa',
  'us',
  'female vocalists',
  'male vocalists',
  'singer',
  'band',
  'group',
  'various artists',
  'music',
  'música',
  'musica',
  'other',
  'misc',
  'unknown',
  'none',
  'n/a',
  'fixme',
  'check',
  'todo',
]);

const JUNK_GENRE_PATTERNS: RegExp[] = [
  // Dominios web (.de, .com, .org, .co.uk, etc.)
  /\.(de|com|net|org|co\.uk|uk|fr|es|it|nl|jp|io|fm|tv|ru|br|pl|se|ch|at|info|biz)\b/i,
  /^https?:\/\//i,
  /^www\./i,
  // Años sueltos o décadas sin género ("2024", "1990s", "90s")
  /^\d{2,4}s?$/i,
  // Contadores / listas de semanas en charts ("5+ Wochen", "10+ weeks", "Top 10", "#1", "10/10")
  /^\d+\s*\+/i,
  /\b(wochen|weeks|charts|offizielle|billboard|grammy|plattentests|rollingstone|laut\.de|metacritic|pitchfork)\b/i,
  /^top\s*\d+/i,
  /\b\d+\s*\/\s*\d+\b/,
  // Caracteres propios de etiquetas técnicas o de usuario, no de géneros
  /[:@#_=?]/,
];

/**
 * Determina si una etiqueta es un género musical legítimo (descartando tags basura
 * de comunidad en MusicBrainz como sitios web `.de`, `5+ Wochen`, `Offizielle Charts`, etc.).
 */
export function isValidGenreTag(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s || s.length < 2 || s.length > 36) return false;
  const low = s.toLowerCase().replace(/\s+/g, ' ');
  if (JUNK_GENRE_EXACT.has(low)) return false;
  for (const re of JUNK_GENRE_PATTERNS) {
    if (re.test(low)) return false;
  }
  return true;
}

/** Limpia y deduplica un array de géneros eliminando etiquetas no musicales. */
export function sanitizeGenres(genres?: string[] | null): string[] {
  if (!Array.isArray(genres) || genres.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of genres) {
    const clean = String(raw || '').trim();
    if (!isValidGenreTag(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}
