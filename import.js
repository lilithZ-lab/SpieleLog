// Import aus CSV- und JSON-Dateien anderer Apps sowie aus Spielelog-Backups
import { kurzName } from './rawg.js';
import { pruefeBackup } from './speicher.js';

/** Vereinfacht Text fuer Vergleiche: klein, ohne Akzente und Sonderzeichen. */
export const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

export const FELDER = {
  titel: 'Titel', plattform: 'Plattform', status: 'Status', rating: 'Bewertung',
  art: 'Art (physisch/digital)', edition: 'Edition', genre: 'Genre', jahr: 'Jahr', notiz: 'Notizen'
};

// Spaltennamen, an denen die Zuordnung erraten wird (deutsch und englisch)
const HINWEISE = {
  titel: ['titel', 'title', 'name', 'game', 'game name', 'game title', 'spiel', 'spielname', 'spieltitel'],
  plattform: ['plattform', 'platform', 'platforms', 'konsole', 'console', 'system', 'device'],
  status: ['status', 'state', 'progress', 'fortschritt', 'completion', 'completion status', 'play status'],
  rating: ['rating', 'bewertung', 'score', 'wertung', 'stars', 'sterne', 'my rating', 'user rating'],
  art: ['art', 'format', 'ownership', 'typ', 'type', 'medium', 'media', 'copy', 'edition type'],
  edition: ['edition', 'ausgabe', 'version', 'variante', 'variant'],
  genre: ['genre', 'genres', 'kategorie', 'category'],
  jahr: ['jahr', 'year', 'release', 'released', 'release date', 'release year', 'erscheinungsjahr', 'erscheinungsdatum'],
  notiz: ['notiz', 'notizen', 'notes', 'note', 'kommentar', 'comment', 'comments', 'review']
};

const PLATTFORM_ALIAS = {
  ps5: 'PS5', playstation5: 'PS5', ps4: 'PS4', playstation4: 'PS4', ps3: 'PS3', playstation3: 'PS3',
  ps2: 'PS2', playstation2: 'PS2', ps1: 'PS1', psx: 'PS1', psone: 'PS1', playstation: 'PS1',
  psvita: 'PS Vita', vita: 'PS Vita', psp: 'PSP',
  switch: 'Switch', nintendoswitch: 'Switch', ns: 'Switch', switch2: 'Switch 2', nintendoswitch2: 'Switch 2',
  wiiu: 'Wii U', wii: 'Wii', gamecube: 'GameCube', gc: 'GameCube', ngc: 'GameCube', n64: 'N64', nintendo64: 'N64',
  snes: 'SNES', supernintendo: 'SNES', nes: 'NES', '3ds': '3DS', n3ds: '3DS', new3ds: '3DS', nintendo3ds: '3DS',
  ds: 'DS', nds: 'DS', nintendods: 'DS', gba: 'GBA', gameboyadvance: 'GBA', gbc: 'GBC', gameboycolor: 'GBC', gameboy: 'Game Boy', gb: 'Game Boy',
  xboxseriesx: 'Xbox Series', xboxseriess: 'Xbox Series', xboxseriesxs: 'Xbox Series', xboxseries: 'Xbox Series', xsx: 'Xbox Series',
  xboxone: 'Xbox One', xbone: 'Xbox One', xb1: 'Xbox One', xbox360: 'Xbox 360', x360: 'Xbox 360', xbox: 'Xbox',
  dreamcast: 'Dreamcast', dc: 'Dreamcast', saturn: 'Saturn', segasaturn: 'Saturn', megadrive: 'Mega Drive', segamegadrive: 'Mega Drive',
  genesis: 'Mega Drive', segagenesis: 'Mega Drive', md: 'Mega Drive', megacd: 'Mega-CD', segacd: 'Mega-CD', sega32x: 'Sega 32X', '32x': 'Sega 32X',
  mastersystem: 'Master System', segamastersystem: 'Master System', sms: 'Master System', gamegear: 'Game Gear', gg: 'Game Gear',
  neogeo: 'Neo Geo', '3do': '3DO', jaguar: 'Atari Jaguar', atarijaguar: 'Atari Jaguar', lynx: 'Atari Lynx', atarilynx: 'Atari Lynx',
  atari2600: 'Atari 2600', atari5200: 'Atari 5200', atari7800: 'Atari 7800', atarist: 'Atari ST',
  amiga: 'Amiga / C64', c64: 'Amiga / C64', commodore64: 'Amiga / C64', commodore: 'Amiga / C64',
  pc: 'PC', windows: 'PC', steam: 'PC', epic: 'PC', gog: 'PC', mac: 'Mac', macos: 'Mac'
};

function plattformNorm(roh) {
  const erster = String(roh).split(/[,;|]/)[0].trim();
  if (!erster) return '';
  const kurz = kurzName(erster);
  if (kurz !== erster) return kurz;
  return PLATTFORM_ALIAS[erster.toLowerCase().replace(/[^a-z0-9]/g, '')] || erster;
}

function statusNorm(roh) {
  const n = norm(roh);
  if (!n) return 'offen';
  if (/incomplet|unbeat|unfinish|unplay|nicht|not |noch nie|never|backlog|wishlist|wunsch|planned|geplant/.test(n)) return 'offen';
  if (/abgebrochen|abbruch|dropp|abandon|aufgegeben|shelved|retired|paus/.test(n)) return 'abgebrochen';
  if (/durch|fertig|beat|complet|finish|done|abgeschlossen|platin|mastered|gold|100/.test(n)) return 'fertig';
  if (/spiele|playing|aktiv|active|current|progress|laufend|started|begonnen|ongoing/.test(n)) return 'aktiv';
  return 'offen';
}

function artNorm(roh) {
  return /digi|download|psn|eshop|e shop|steam|store|key|code|gamepass|game pass|ps plus|online/.test(norm(roh)) ? 'digital' : 'physisch';
}

function bewertungRoh(s) {
  if (!s) return 0;
  const sterne = (s.match(/★/g) || []).length;
  if (sterne) return sterne + (/½/.test(s) ? 0.5 : 0);
  const n = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function eindeutig(namen) {
  const gesehen = {};
  return namen.map(n => { if (gesehen[n]) { gesehen[n]++; return `${n} (${gesehen[n]})`; } gesehen[n] = 1; return n; });
}

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const ersteZeile = text.split(/\r?\n/, 1)[0];
  const trenner = [';', ',', '\t'].map(t => [t, ersteZeile.split(t).length]).sort((a, b) => b[1] - a[1])[0][0];
  const zeilen = [];
  let feld = '', zeile = [], inAnf = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inAnf) {
      if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else inAnf = false; } else feld += c;
    } else if (c === '"') inAnf = true;
    else if (c === trenner) { zeile.push(feld); feld = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      zeile.push(feld); feld = '';
      if (zeile.some(f => f.trim())) zeilen.push(zeile);
      zeile = [];
    } else feld += c;
  }
  zeile.push(feld);
  if (zeile.some(f => f.trim())) zeilen.push(zeile);
  if (zeilen.length < 2) throw new Error('leer');
  const spalten = eindeutig(zeilen[0].map((s, i) => s.trim() || `Spalte ${i + 1}`));
  return { spalten, zeilen: zeilen.slice(1).map(z => Object.fromEntries(spalten.map((s, i) => [s, (z[i] ?? '').trim()]))) };
}

function flach(wert) {
  if (wert == null) return '';
  if (Array.isArray(wert)) return wert.map(flach).filter(Boolean).join(', ');
  if (typeof wert === 'object') return flach(wert.name ?? wert.title ?? wert.platform ?? '');
  return String(wert);
}

function parseJson(text) {
  const daten = JSON.parse(text.replace(/^﻿/, ''));
  const liste = Array.isArray(daten) ? daten
    : daten.eintraege || daten.games || daten.items || daten.data || daten.collection || Object.values(daten).find(Array.isArray);
  if (!Array.isArray(liste) || !liste.length) throw new Error('keine Liste');
  if (liste.every(e => e && typeof e.titel === 'string' && typeof e.plattform === 'string')) {
    return { art: 'backup', eintraege: pruefeBackup(liste) };
  }
  const spalten = [...new Set(liste.flatMap(e => e && typeof e === 'object' ? Object.keys(e) : []))];
  if (!spalten.length) throw new Error('keine Spalten');
  return { art: 'tabelle', spalten, zeilen: liste.map(e => Object.fromEntries(spalten.map(s => [s, flach(e?.[s]).trim()]))) };
}

/** Liest Dateiinhalt: Spielelog-Backup oder Tabelle aus CSV/JSON. */
export function leseDatei(text, name) {
  const t = text.trim();
  if (/\.json$/i.test(name) || t.startsWith('[') || t.startsWith('{')) return parseJson(text);
  return { art: 'tabelle', ...parseCsv(text) };
}

/** Raet anhand der Spaltennamen, welche Spalte welches Feld enthaelt. */
export function rateZuordnung(spalten) {
  const zuordnung = {}, belegt = new Set();
  for (const [feld, worte] of Object.entries(HINWEISE)) {
    let s = spalten.find(x => !belegt.has(x) && worte.includes(norm(x)));
    if (!s) s = spalten.find(x => !belegt.has(x) && worte.some(w => w.length >= 5 && norm(x).includes(w)));
    zuordnung[feld] = s || '';
    if (s) belegt.add(s);
  }
  return zuordnung;
}

/** Wandelt Tabellenzeilen anhand der Zuordnung in Spielelog-Eintraege um. */
export function zeilenZuEintraegen(zeilen, zuordnung, standardPlattform) {
  const wert = (r, f) => zuordnung[f] ? String(r[zuordnung[f]] ?? '').trim() : '';
  const mitTitel = zeilen.filter(r => wert(r, 'titel'));
  const max = Math.max(0, ...mitTitel.map(r => bewertungRoh(wert(r, 'rating'))));
  const teiler = max > 10 ? 20 : max > 5 ? 2 : 1;
  const jetzt = Date.now();
  const eintraege = mitTitel.map((r, i) => {
    const jahr = (wert(r, 'jahr').match(/\b(19|20)\d{2}\b/) || [])[0];
    return {
      id: 'i' + jetzt.toString(36) + i.toString(36),
      rawgId: null,
      titel: wert(r, 'titel'),
      jahr: jahr ? Number(jahr) : null,
      genre: wert(r, 'genre').split(/[,;|]/)[0].trim(),
      plattform: plattformNorm(wert(r, 'plattform')) || standardPlattform || 'Unbekannt',
      plattformen: [],
      bild: '',
      farben: null,
      art: artNorm(wert(r, 'art')),
      edition: wert(r, 'edition'),
      status: statusNorm(wert(r, 'status')),
      rating: Math.max(0, Math.min(5, Math.round(bewertungRoh(wert(r, 'rating')) / teiler * 2) / 2)),
      notiz: wert(r, 'notiz'),
      hinzu: jetzt - i
    };
  });
  return { eintraege, uebersprungen: zeilen.length - mitTitel.length };
}
