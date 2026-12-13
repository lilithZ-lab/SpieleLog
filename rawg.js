// Anbindung an die Spieledatenbank RAWG (https://rawg.io/apidocs)
const BASIS = 'https://api.rawg.io/api';

// Kurze Plattformnamen; die Reihenfolge bestimmt auch die Gruppen in der Liste
const PLATTFORM_KURZ = {
  'PlayStation 5': 'PS5', 'PlayStation 4': 'PS4', 'PlayStation 3': 'PS3', 'PlayStation 2': 'PS2', 'PlayStation': 'PS1',
  'PS Vita': 'PS Vita', 'PSP': 'PSP',
  'Nintendo Switch 2': 'Switch 2', 'Nintendo Switch': 'Switch', 'Wii U': 'Wii U', 'Wii': 'Wii', 'GameCube': 'GameCube',
  'Nintendo 64': 'N64', 'SNES': 'SNES', 'NES': 'NES', 'Nintendo 3DS': '3DS', 'Nintendo DS': 'DS',
  'Game Boy Advance': 'GBA', 'Game Boy Color': 'GBC', 'Game Boy': 'Game Boy',
  'Xbox Series S/X': 'Xbox Series', 'Xbox One': 'Xbox One', 'Xbox 360': 'Xbox 360', 'Xbox': 'Xbox',
  'Dreamcast': 'Dreamcast', 'SEGA Saturn': 'Saturn', 'SEGA 32X': 'Sega 32X', 'SEGA CD': 'Mega-CD', 'Genesis': 'Mega Drive',
  'SEGA Master System': 'Master System', 'Game Gear': 'Game Gear',
  'Neo Geo': 'Neo Geo', '3DO': '3DO', 'Jaguar': 'Atari Jaguar', 'Atari Lynx': 'Atari Lynx',
  'Atari 7800': 'Atari 7800', 'Atari 5200': 'Atari 5200', 'Atari 2600': 'Atari 2600', 'Atari ST': 'Atari ST',
  'Commodore / Amiga': 'Amiga / C64',
  'PC': 'PC', 'macOS': 'Mac', 'Linux': 'Linux', 'iOS': 'iOS', 'Android': 'Android'
};
export const PLATTFORM_REIHE = [...new Set(Object.values(PLATTFORM_KURZ))];

const GENRE_DE = {
  'Action': 'Action', 'Adventure': 'Adventure', 'RPG': 'Rollenspiel', 'Shooter': 'Shooter', 'Strategy': 'Strategie',
  'Puzzle': 'Puzzle', 'Racing': 'Rennspiel', 'Sports': 'Sport', 'Simulation': 'Simulation', 'Platformer': 'Plattformer',
  'Fighting': 'Kampfspiel', 'Family': 'Familie', 'Indie': 'Indie', 'Arcade': 'Arcade', 'Casual': 'Casual',
  'Massively Multiplayer': 'MMO', 'Board Games': 'Brettspiel', 'Card': 'Kartenspiel', 'Educational': 'Lernspiel'
};

/** Kurzname einer RAWG-Plattform, z. B. „PlayStation 5“ → „PS5“. */
export const kurzName = name => PLATTFORM_KURZ[name] || name;

/** Sortiert Plattformen nach der festen Reihenfolge, Unbekanntes ans Ende. */
export function nachReihe(a, b) {
  const ia = PLATTFORM_REIHE.indexOf(a), ib = PLATTFORM_REIHE.indexOf(b);
  return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
}

/** Fehler mit Art: 'netz', 'schluessel' oder 'server'. */
export class RawgFehler extends Error {
  constructor(art, nachricht) { super(nachricht); this.art = art; }
}

/** Liefert eine verkleinerte Bildadresse (spart Datenvolumen). */
export function kleinesBild(url) {
  if (!url) return '';
  return url.replace('/media/games/', '/media/resize/640/-/games/')
            .replace('/media/screenshots/', '/media/resize/640/-/screenshots/');
}

function umwandeln(spiel) {
  return {
    rawgId: spiel.id,
    titel: spiel.name,
    jahr: spiel.released ? Number(spiel.released.slice(0, 4)) : null,
    genre: spiel.genres?.[0] ? (GENRE_DE[spiel.genres[0].name] || spiel.genres[0].name) : '',
    plattformen: [...new Set((spiel.platforms || []).map(p => kurzName(p.platform.name)))].sort(nachReihe),
    bild: kleinesBild(spiel.background_image),
    // Nur fuer die Sortierung der Suchtreffer, wird nicht gespeichert
    beliebtheit: Number(spiel.added) || 0,
    erschienen: spiel.released || ''
  };
}

async function abfrage(url, signal) {
  let antwort;
  try {
    antwort = await fetch(url, { signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new RawgFehler('netz', 'Keine Verbindung zur Spieledatenbank.');
  }
  if (antwort.status === 401 || antwort.status === 403) {
    throw new RawgFehler('schluessel', 'Der RAWG-Schlüssel wird nicht akzeptiert.');
  }
  if (antwort.status === 404) return null;
  if (!antwort.ok) throw new RawgFehler('server', `Die Spieledatenbank meldet Fehler ${antwort.status}.`);
  return antwort.json();
}

/** Ruft ein einzelnes Spiel per RAWG-ID ab; null, wenn es nicht mehr existiert. */
export async function holeSpiel(id, schluessel, signal) {
  const daten = await abfrage(`${BASIS}/games/${encodeURIComponent(id)}?key=${encodeURIComponent(schluessel)}`, signal);
  return daten ? umwandeln(daten) : null;
}

/** Sucht Spiele per Titel; erweitert schliesst Editionen, Remakes und unscharfe Treffer ein. */
export async function sucheSpiele(begriff, schluessel, signal, anzahl = 20, erweitert = false) {
  const url = `${BASIS}/games?key=${encodeURIComponent(schluessel)}&search=${encodeURIComponent(begriff)}`
    + (erweitert ? '' : '&search_precise=true&exclude_additions=true') + `&page_size=${anzahl}`;
  const daten = await abfrage(url, signal);
  return (daten?.results || []).map(umwandeln);
}
