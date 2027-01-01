/**
 * Curated decade song catalog for the Decade Challenge voice game.
 *
 * @module services/games/music-games/decade-catalog
 */

export interface DecadeSong {
  name: string;
  artist: string;
  releaseYear: number;
  decade: string;
  searchTerm: string;
  previewUrl?: string;
}

export const DECADES = ['1960s', '1970s', '1980s', '1990s', '2000s', '2010s'];

export const DECADE_SONGS: DecadeSong[] = [
  {
    name: 'Twist and Shout',
    artist: 'The Beatles',
    releaseYear: 1963,
    decade: '1960s',
    searchTerm: 'twist and shout beatles',
  },
  {
    name: 'Respect',
    artist: 'Aretha Franklin',
    releaseYear: 1967,
    decade: '1960s',
    searchTerm: 'respect aretha franklin',
  },
  {
    name: 'Good Vibrations',
    artist: 'Beach Boys',
    releaseYear: 1966,
    decade: '1960s',
    searchTerm: 'good vibrations beach boys',
  },
  {
    name: 'Hey Jude',
    artist: 'The Beatles',
    releaseYear: 1968,
    decade: '1960s',
    searchTerm: 'hey jude beatles',
  },
  {
    name: 'Bohemian Rhapsody',
    artist: 'Queen',
    releaseYear: 1975,
    decade: '1970s',
    searchTerm: 'bohemian rhapsody queen',
  },
  {
    name: 'Stayin Alive',
    artist: 'Bee Gees',
    releaseYear: 1977,
    decade: '1970s',
    searchTerm: 'stayin alive bee gees',
  },
  {
    name: 'Hotel California',
    artist: 'Eagles',
    releaseYear: 1977,
    decade: '1970s',
    searchTerm: 'hotel california eagles',
  },
  {
    name: 'Dancing Queen',
    artist: 'ABBA',
    releaseYear: 1976,
    decade: '1970s',
    searchTerm: 'dancing queen abba',
  },
  {
    name: 'Billie Jean',
    artist: 'Michael Jackson',
    releaseYear: 1983,
    decade: '1980s',
    searchTerm: 'billie jean michael jackson',
  },
  {
    name: 'Sweet Child O Mine',
    artist: "Guns N' Roses",
    releaseYear: 1987,
    decade: '1980s',
    searchTerm: 'sweet child o mine',
  },
  {
    name: 'Take On Me',
    artist: 'a-ha',
    releaseYear: 1985,
    decade: '1980s',
    searchTerm: 'take on me aha',
  },
  {
    name: 'Livin on a Prayer',
    artist: 'Bon Jovi',
    releaseYear: 1986,
    decade: '1980s',
    searchTerm: 'livin on a prayer bon jovi',
  },
  {
    name: 'Smells Like Teen Spirit',
    artist: 'Nirvana',
    releaseYear: 1991,
    decade: '1990s',
    searchTerm: 'smells like teen spirit',
  },
  {
    name: 'Wannabe',
    artist: 'Spice Girls',
    releaseYear: 1996,
    decade: '1990s',
    searchTerm: 'wannabe spice girls',
  },
  {
    name: 'Wonderwall',
    artist: 'Oasis',
    releaseYear: 1995,
    decade: '1990s',
    searchTerm: 'wonderwall oasis',
  },
  {
    name: 'Baby One More Time',
    artist: 'Britney Spears',
    releaseYear: 1998,
    decade: '1990s',
    searchTerm: 'baby one more time',
  },
  {
    name: 'Crazy in Love',
    artist: 'Beyoncé',
    releaseYear: 2003,
    decade: '2000s',
    searchTerm: 'crazy in love beyonce',
  },
  {
    name: 'Mr. Brightside',
    artist: 'The Killers',
    releaseYear: 2004,
    decade: '2000s',
    searchTerm: 'mr brightside killers',
  },
  {
    name: 'Hey Ya',
    artist: 'OutKast',
    releaseYear: 2003,
    decade: '2000s',
    searchTerm: 'hey ya outkast',
  },
  {
    name: 'Single Ladies',
    artist: 'Beyoncé',
    releaseYear: 2008,
    decade: '2000s',
    searchTerm: 'single ladies beyonce',
  },
  {
    name: 'Rolling in the Deep',
    artist: 'Adele',
    releaseYear: 2011,
    decade: '2010s',
    searchTerm: 'rolling in the deep adele',
  },
  {
    name: 'Uptown Funk',
    artist: 'Bruno Mars',
    releaseYear: 2014,
    decade: '2010s',
    searchTerm: 'uptown funk',
  },
  {
    name: 'Shape of You',
    artist: 'Ed Sheeran',
    releaseYear: 2017,
    decade: '2010s',
    searchTerm: 'shape of you ed sheeran',
  },
  {
    name: 'Happy',
    artist: 'Pharrell Williams',
    releaseYear: 2013,
    decade: '2010s',
    searchTerm: 'happy pharrell',
  },
];
