export interface FeaturedAlbumData {
  mbid: string;
  title: string;
  artist: string;
  releaseDate: string;
  genres: string[];
  coverImage: string;
  primaryType: string;
  category: 'trending' | 'classic' | 'acclaimed';
}

export const FEATURED_ALBUMS: FeaturedAlbumData[] = [
  // Trending & Recent Releases (2024-2026)
  {
    mbid: "d83fb002-1df6-4555-9017-d5c411c5e608",
    title: "Brat",
    artist: "Charli xcx",
    releaseDate: "2024-06-07",
    genres: ["Electropop", "Hyperpop", "Dance-Pop", "Club"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/44/fb/04/44fb0451-b0fe-9f0e-3e11-f1fe41bc90d1/5054197946927.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "3e5276ea-5763-47a8-b6ec-754674bf0ee9",
    title: "GNX",
    artist: "Kendrick Lamar",
    releaseDate: "2024-11-22",
    genres: ["West Coast Hip Hop", "Conscious Hip Hop", "G-Funk"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/bf/25/7f/bf257f89-8d80-87a7-33a4-8ee70072cb03/24UM1G606138.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "c87a5538-ce91-45f8-8096-724bb188bb00",
    title: "CHROMAKOPIA",
    artist: "Tyler, the Creator",
    releaseDate: "2024-10-28",
    genres: ["Hip Hop", "Neo-Soul", "Experimental Hip Hop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/37/fc/55/37fc55a8-2be1-0819-61bf-104975d045d6/196872584160.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "97316710-911e-450f-a9cb-b2f567b5e678",
    title: "HIT ME HARD AND SOFT",
    artist: "Billie Eilish",
    releaseDate: "2024-05-17",
    genres: ["Art Pop", "Alt-Pop", "Indie Pop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f4/16/ef/f416ef42-4916-2d1c-b844-0b621db7c8ee/24UMGIM35306.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "75317730-811e-450f-a9cb-c2f567b5e679",
    title: "Short n' Sweet",
    artist: "Sabrina Carpenter",
    releaseDate: "2024-08-23",
    genres: ["Pop", "Dance-Pop", "Country Pop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/5c/41/50/5c41505c-3a67-c2ff-2d2c-9694e80e14d8/24UMGIM69455.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "55317730-811e-450f-a9cb-d2f567b5e680",
    title: "COWBOY CARTER",
    artist: "Beyoncé",
    releaseDate: "2024-03-29",
    genres: ["Country", "Americana", "R&B", "Pop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/5a/0f/f2/5a0ff2f5-b2fb-35f9-a764-a69493f0b2f3/886444853039.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "35317730-811e-450f-a9cb-e2f567b5e681",
    title: "Imaginal Disk",
    artist: "Magdalena Bay",
    releaseDate: "2024-08-23",
    genres: ["Synthpop", "Art Pop", "Psychedelic Pop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/e0/75/36/e07536f9-0309-40ee-c6eb-5d46e3cb236a/098787162507.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "15317730-811e-450f-a9cb-f2f567b5e682",
    title: "Romance",
    artist: "Fontaines D.C.",
    releaseDate: "2024-08-23",
    genres: ["Post-Punk", "Alternative Rock", "Indie Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/21/cf/1a/21cf1a58-867c-9b19-e58f-f13251a37c9a/196872088330.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },
  {
    mbid: "25317730-811e-450f-a9cb-a2f567b5e683",
    title: "Songs of a Lost World",
    artist: "The Cure",
    releaseDate: "2024-11-01",
    genres: ["Gothic Rock", "Post-Punk", "Alternative Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/5f/bd/28/5fbd28cf-a734-7546-d250-7fe62078ca5e/24UM1G433765.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "trending"
  },

  // All-Time Classics (Top Letterboxd / RYM)
  {
    mbid: "a6da37dd-8288-44ba-84f5-568eb43eec47",
    title: "OK Computer",
    artist: "Radiohead",
    releaseDate: "1997-05-21",
    genres: ["Art Rock", "Alternative Rock", "Space Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/b4/0f/52/b40f52b8-936d-926f-e304-4dfb9bc2db6b/634904078120.png/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "6268cc11-37d4-4bbd-9860-e88aa51cb329",
    title: "The Dark Side of the Moon",
    artist: "Pink Floyd",
    releaseDate: "1973-03-01",
    genres: ["Progressive Rock", "Art Rock", "Space Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/4a/1c/b5/4a1cb5ee-21cf-a681-d703-a24c29753c1d/5099902987623.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "cdb6616a-93be-4c22-b5f7-f836511a21cb",
    title: "To Pimp a Butterfly",
    artist: "Kendrick Lamar",
    releaseDate: "2015-03-15",
    genres: ["Conscious Hip Hop", "Jazz Rap", "Funk", "Soul"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/13/20/0f/13200f79-6a3f-1100-be87-a461327150a6/15UMGIM10959.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "6a964f40-36e6-4d2c-8097-f5da1752b1b3",
    title: "Abbey Road",
    artist: "The Beatles",
    releaseDate: "1969-09-26",
    genres: ["Pop Rock", "Art Rock", "Psychedelic Pop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/95/9b/ee/959bee25-83c3-d731-0cc9-ff441fba32f7/00602567713480.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "5b5222e1-c35f-460d-9b71-137b587a8b66",
    title: "In Rainbows",
    artist: "Radiohead",
    releaseDate: "2007-10-10",
    genres: ["Art Rock", "Alternative Rock", "Indie Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/8e/3c/6e/8e3c6eed-2a5c-5cfb-75e1-ee2774a8027a/634904032429.png/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "1c28c83e-9be7-4d76-bc39-3870632dc51e",
    title: "Discovery",
    artist: "Daft Punk",
    releaseDate: "2001-03-12",
    genres: ["French House", "Synthpop", "Nu-Disco"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/28/aa/62/28aa62b7-8cb4-b258-20d4-1a28a3f81156/0724384960650.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "f3c30654-722a-4ce2-b133-14bfda955fb8",
    title: "Rumours",
    artist: "Fleetwood Mac",
    releaseDate: "1977-02-04",
    genres: ["Pop Rock", "Soft Rock", "Classic Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/64/73/06/64730626-dcae-73cb-dc02-86ee2b3a0c5c/081227970925.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "6ebff539-78fc-3610-84a1-09dfd040822e",
    title: "Nevermind",
    artist: "Nirvana",
    releaseDate: "1991-09-24",
    genres: ["Grunge", "Alternative Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/c2/f7/a2/c2f7a26f-a88f-149b-7e61-a0c58e5745dc/00602537482484.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "d07fa843-c90d-3eb7-91a0-a9e9a4d8db1d",
    title: "Blonde",
    artist: "Frank Ocean",
    releaseDate: "2016-08-20",
    genres: ["Contemporary R&B", "Neo-Soul", "Art Pop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/bb/e6/78/bbe678b8-b127-ec17-578b-d54d924d6d67/859717901765_cover.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "d27fa843-c90d-3eb7-91a0-a9e9a4d8db2e",
    title: "Loveless",
    artist: "My Bloody Valentine",
    releaseDate: "1991-11-04",
    genres: ["Shoegaze", "Noise Pop", "Dream Pop"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e5/22/a3/e522a36b-67a6-4076-2ba7-f316bf494a86/887828038743.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "542a22b7-a362-38d7-84bc-2d17c91350e9",
    title: "Kid A",
    artist: "Radiohead",
    releaseDate: "2000-10-02",
    genres: ["Art Rock", "Electronic", "Ambient", "Post-Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/bd/e9/8d/bde98df7-3801-b3b4-5f4a-85d1eef47f48/634904078229.png/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "572a22b7-a362-38d7-84bc-2d17c91350ea",
    title: "Wish You Were Here",
    artist: "Pink Floyd",
    releaseDate: "1975-09-12",
    genres: ["Progressive Rock", "Art Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/a7/a5/d8/a7a5d852-78d9-299f-6e82-e579730c6a84/5099902988026.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "372a22b7-a362-38d7-84bc-2d17c91350eb",
    title: "Vespertine",
    artist: "Björk",
    releaseDate: "2001-08-27",
    genres: ["Glitch Pop", "Art Pop", "Microhouse", "Folktronica"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/21/fe/26/21fe26c1-a20c-7b3b-313d-5561be0e65ee/5016958047926.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "472a22b7-a362-38d7-84bc-2d17c91350ec",
    title: "Currents",
    artist: "Tame Impala",
    releaseDate: "2015-07-17",
    genres: ["Psychedelic Pop", "Synthpop", "Indie Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/05/fb/6a/05fb6ac9-3221-c16e-c5ee-e80e60803444/15UMGIM27159.rgb.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "272a22b7-a362-38d7-84bc-2d17c91350ed",
    title: "Unknown Pleasures",
    artist: "Joy Division",
    releaseDate: "1979-06-15",
    genres: ["Post-Punk", "Gothic Rock"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/34/ec/7b/34ec7b94-8594-5221-177b-607248e3d09a/0825646183906.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  },
  {
    mbid: "172a22b7-a362-38d7-84bc-2d17c91350ee",
    title: "Madvillainy",
    artist: "Madvillain",
    releaseDate: "2004-03-23",
    genres: ["Abstract Hip Hop", "Conscious Hip Hop", "Jazz Rap"],
    coverImage: "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/21/cf/1a/21cf1a58-867c-9b19-e58f-f13251a37c9a/659457206512.jpg/600x600bb.jpg",
    primaryType: "Album",
    category: "classic"
  }
];
