export interface GenreFamily {
  id: string;
  label: string;
  /** Valor de búsqueda cuando el usuario selecciona la familia completa */
  query: string;
  subgenres: string[];
}

/** Taxonomía jerárquica de géneros y subgéneros (estilo RYM) para explorar en Buscar. */
export const GENRE_FAMILIES: GenreFamily[] = [
  {
    id: 'rock',
    label: 'Rock',
    query: 'Rock',
    subgenres: [
      'Indie Rock',
      'Alternative Rock',
      'Post-Punk',
      'Shoegaze',
      'Post-Rock',
      'Math Rock',
      'Noise Rock',
      'Progressive Rock',
      'Psychedelic Rock',
      'Art Rock',
      'Krautrock',
      'Garage Rock',
      'Grunge',
      'Slowcore',
      'Punk Rock',
      'Hardcore Punk',
      'Post-Hardcore',
      'Emo',
      'Midwest Emo',
      'Gothic Rock',
      'Stoner Rock',
      'Britpop',
    ],
  },
  {
    id: 'metal',
    label: 'Metal',
    query: 'Metal',
    subgenres: [
      'Heavy Metal',
      'Thrash Metal',
      'Death Metal',
      'Technical Death Metal',
      'Melodic Death Metal',
      'Black Metal',
      'Atmospheric Black Metal',
      'Blackgaze',
      'Doom Metal',
      'Funeral Doom',
      'Sludge Metal',
      'Stoner Metal',
      'Progressive Metal',
      'Power Metal',
      'Nu Metal',
      'Metalcore',
      'Grindcore',
      'Industrial Metal',
      'Post-Metal',
    ],
  },
  {
    id: 'pop',
    label: 'Pop',
    query: 'Pop',
    subgenres: [
      'Synth-Pop',
      'Art Pop',
      'Dream Pop',
      'Chamber Pop',
      'Indie Pop',
      'Electropop',
      'Hyperpop',
      'City Pop',
      'Baroque Pop',
      'Noise Pop',
      'Sophisti-Pop',
      'J-Pop',
      'K-Pop',
      'Dance-Pop',
      'Power Pop',
    ],
  },
  {
    id: 'electronic',
    label: 'Electrónica',
    query: 'Electronic',
    subgenres: [
      'Ambient',
      'Dark Ambient',
      'Drone',
      'IDM',
      'Techno',
      'Detroit Techno',
      'Minimal Techno',
      'Dub Techno',
      'Industrial Techno',
      'Drum and Bass',
      'Jungle',
      'Breakbeat',
      'UK Garage',
      'Dubstep',
      'Trip-Hop',
      'Downtempo',
      'Synthwave',
      'Vaporwave',
      'Glitch',
      'Lo-Fi',
      'Electro',
    ],
  },
  {
    id: 'house',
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
      'Nu-Disco',
      'Italo Disco',
    ],
  },
  {
    id: 'hiphop',
    label: 'Hip-Hop',
    query: 'Hip Hop',
    subgenres: [
      'Boom Bap',
      'Conscious Hip-Hop',
      'Experimental Hip-Hop',
      'Abstract Hip-Hop',
      'Jazz Rap',
      'Cloud Rap',
      'Trap',
      'East Coast Hip-Hop',
      'West Coast Hip-Hop',
      'Southern Hip-Hop',
      'Grime',
      'UK Drill',
      'Industrial Hip-Hop',
      'Gangsta Rap',
    ],
  },
  {
    id: 'jazz',
    label: 'Jazz',
    query: 'Jazz',
    subgenres: [
      'Bebop',
      'Hard Bop',
      'Modal Jazz',
      'Cool Jazz',
      'Free Jazz',
      'Spiritual Jazz',
      'Jazz Fusion',
      'Avant-Garde Jazz',
      'Nu Jazz',
      'Post-Bop',
      'Bossa Nova',
    ],
  },
  {
    id: 'rnb',
    label: 'R&B y Soul',
    query: 'R&B',
    subgenres: [
      'Soul',
      'Neo-Soul',
      'Contemporary R&B',
      'Alternative R&B',
      'Funk',
      'P-Funk',
      'Motown',
      'Quiet Storm',
      'Psychedelic Soul',
    ],
  },
  {
    id: 'folk',
    label: 'Folk y Country',
    query: 'Folk',
    subgenres: [
      'Indie Folk',
      'Freak Folk',
      'Psychedelic Folk',
      'Chamber Folk',
      'Neofolk',
      'Singer-Songwriter',
      'Country',
      'Alt-Country',
      'Americana',
      'Outlaw Country',
      'Bluegrass',
    ],
  },
  {
    id: 'other',
    label: 'Otros',
    query: 'Latino',
    subgenres: [
      'Latino',
      'Reggaeton',
      'Salsa',
      'Flamenco',
      'Reggae',
      'Dub',
      'Ska',
      'Blues',
      'Delta Blues',
      'Electric Blues',
      'Classical',
      'Modern Classical',
      'Afrobeats',
      'Soundtrack',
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

export function findFamilyForGenre(query: string): GenreFamily | null {
  const target = normG(query);
  if (!target) return null;
  for (const fam of GENRE_FAMILIES) {
    if (normG(fam.label) === target || normG(fam.query) === target) return fam;
    if (fam.subgenres.some((sub) => normG(sub) === target)) return fam;
  }
  return null;
}
