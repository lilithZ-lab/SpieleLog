// Barcode per Kamera lesen und ueber den eigenen Vermittler (Cloudflare Worker) erkennen
const FORMATE = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

// Reihenfolge wichtig: Speziellere Namen zuerst (Wii U vor Wii, SNES vor NES, GBA vor Game Boy)
const PLATTFORM_MUSTER = [
  ['PS5', 'playstation ?5|ps5'], ['PS4', 'playstation ?4|ps4'], ['PS3', 'playstation ?3|ps3'], ['PS2', 'playstation ?2|ps2'],
  ['PS Vita', 'ps ?vita|playstation vita'], ['PSP', 'psp'], ['PS1', 'playstation ?1|ps1|psx|psone'],
  ['Switch 2', 'switch ?2'], ['Switch', 'nintendo switch|switch'], ['Wii U', 'wii ?u'], ['Wii', 'nintendo wii|wii'],
  ['GameCube', 'gamecube|ngc'], ['N64', 'nintendo ?64|n64'],
  ['SNES', 'super nintendo( ent\\.?( system)?| entertainment system)?|snes|super nes|super famicom'],
  ['NES', 'nintendo entertainment system|nes'], ['3DS', 'nintendo 3ds|3ds'], ['DS', 'nintendo ds|nds|ds'],
  ['GBA', 'game ?boy advance|gba'], ['GBC', 'game ?boy colou?r|gbc'], ['Game Boy', 'game ?boy'],
  ['Xbox Series', 'xbox series( x| s| x\\|s)?'], ['Xbox One', 'xbox one'], ['Xbox 360', 'xbox 360'], ['Xbox', 'xbox'],
  ['Dreamcast', 'sega dreamcast|dreamcast'], ['Saturn', 'sega saturn|saturn'], ['Mega Drive', 'sega mega ?drive|mega ?drive|sega genesis|genesis'],
  ['Master System', 'sega master system|master system'], ['Game Gear', 'sega game gear|game gear'],
  ['PC', 'pc|windows|cd-?rom|dvd-?rom']
];
const ALLE_MUSTER = PLATTFORM_MUSTER.map(([, m]) => m).join('|');

/** Bringt einen Barcode in eine einheitliche Form: nur Ziffern, 12-stelliger UPC als EAN-13. */
export function normCode(roh) {
  const c = String(roh || '').replace(/\D/g, '');
  return c.length === 12 ? '0' + c : c;
}

/** Erkennt die Plattform aus einem Produkttitel, leer wenn keine erkennbar ist. */
export function erkennePlattform(text) {
  const t = String(text || '').toLowerCase();
  const treffer = PLATTFORM_MUSTER.find(([, m]) => new RegExp(`(^|[^a-z0-9])(${m})($|[^a-z0-9])`).test(t));
  return treffer ? treffer[0] : '';
}

/** Macht aus einem Shop-Produkttitel einen Suchbegriff fuer RAWG. */
export function saeubereTitel(roh) {
  let t = String(roh || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ');
  t = t.split(/\s[-–|]\s|\s\|\s/)[0];
  t = t.replace(/\sby\s.*$/i, '');
  // Ab Zustands- und Verkaufswoertern abschneiden (nicht am Anfang, z. B. "Game of Thrones")
  t = t.replace(/\s(boxed|cib|ovp|sealed|complete|komplett|vollständig|condition|brand new|pre-?owned|used|gebraucht|neuwertig|neu|new|pal|ntsc|anleitung|zustand|spiel|spiele|game|videospiel|deutsch|deutsche|versand|sammlung|rar|selten)\b.*$/i, '');
  // Ab dem ersten Plattform- oder Herstellernamen abschneiden, z. B. "The Quarry PS4 …"
  const plattform = new RegExp(`\\s(${ALLE_MUSTER}|nintendo|sony|microsoft|sega)(?![a-z0-9]).*$`, 'i');
  t = t.replace(plattform, '');
  // Plattform am Anfang entfernen, z. B. "PS4 The Quarry"; Wii und DS bleiben (Wii Sports, DS Lite …)
  t = t.replace(/^(playstation ?[1-5]|ps[1-5]|xbox( one| 360| series [xs])?|nintendo switch|switch|pc)\s+/i, '');
  t = t.replace(/[\s,;:/-]+$/, '');
  return t.replace(/\s+/g, ' ').trim();
}

/** Leitet aus mehreren Angebotstiteln den Spieltitel ab: die Woerter, die in den meisten Angeboten vorkommen. */
export function gemeinsamerTitel(titel) {
  const saubere = titel.map(saeubereTitel).filter(Boolean);
  if (saubere.length < 3) return saubere[0] || '';
  const woerter = t => t.toLowerCase().split(/\s+/).map(w => w.replace(/[^a-z0-9äöüß]/g, '')).filter(Boolean);
  const mengen = saubere.map(t => new Set(woerter(t)));
  const anteil = w => mengen.filter(m => m.has(w)).length / mengen.length;
  // Haeufige Woerter zaehlen positiv, seltene (z. B. "Anleitung", "Top") negativ
  let bester = '', besteWertung = -Infinity;
  for (const t of saubere) {
    const wertung = woerter(t).reduce((s, w) => s + anteil(w) - 0.5, 0);
    if (wertung > besteWertung || (wertung === besteWertung && t.length < bester.length)) { bester = t; besteWertung = wertung; }
  }
  return bester;
}

// Haeufigste erkannte Plattform in mehreren Angeboten
function haeufigstePlattform(treffer) {
  const zaehler = {};
  for (const t of treffer) {
    // eBay-Kategorie "PC- & Videospiele" sagt nichts ueber die Plattform
    const kategorie = (t.kategorie || '').replace(/pc-\s*&\s*videospiele/gi, '');
    const p = erkennePlattform(`${t.titel} ${kategorie}`);
    if (p) zaehler[p] = (zaehler[p] || 0) + 1;
  }
  return Object.entries(zaehler).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/** true, wenn das Geraet Barcodes per Kamera lesen kann (Chrome auf Android). */
export const kannScannen = () => 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

/** Oeffnet die Kamera und liefert den gelesenen Barcode; null bei Abbruch. Eintippen geht immer. */
export function scanneBarcode() {
  return new Promise(aufloesen => {
    const ebene = document.createElement('div');
    ebene.className = 'scanner';
    ebene.innerHTML = `<video playsinline muted></video><div class="rahmen"></div>
      <button class="scanzu" aria-label="Abbrechen">✕</button>
      <div class="scanunten"><p class="scanhinweis">Barcode in den Rahmen halten</p>
        <form class="scanleiste"><input class="eingabe" inputmode="numeric" autocomplete="off" placeholder="oder Nummer eintippen" aria-label="Barcode-Nummer"><button class="primaer">OK</button></form></div>`;
    document.body.append(ebene);
    const hinweis = text => { ebene.querySelector('.scanhinweis').textContent = text; };
    let strom = null, aktiv = true, timer = null;

    // Zurueck-Geste des Handys schliesst nur den Scanner, nicht das Fenster darunter
    history.pushState({ sheet: true, scanner: true }, '');
    const zurueck = () => ende(null, true);
    window.addEventListener('popstate', zurueck);

    function ende(code, ueberZurueck = false) {
      if (!aktiv) return;
      aktiv = false; clearTimeout(timer);
      strom?.getTracks().forEach(t => t.stop());
      window.removeEventListener('popstate', zurueck);
      if (!ueberZurueck) history.back();
      ebene.remove();
      aufloesen(code ? normCode(code) : null);
    }
    ebene.querySelector('.scanzu').onclick = () => ende(null);
    ebene.querySelector('form').onsubmit = ev => {
      ev.preventDefault();
      const code = normCode(ebene.querySelector('input').value);
      if (code.length >= 8) ende(code); else hinweis('Bitte die ganze Nummer unter dem Barcode eintippen.');
    };

    if (!kannScannen()) { hinweis('Dieses Gerät kann Barcodes nicht mit der Kamera lesen. Tippe die Nummer unter dem Barcode ein.'); return; }
    (async () => {
      try {
        const formate = (await BarcodeDetector.getSupportedFormats()).filter(f => FORMATE.includes(f));
        const erkenner = new BarcodeDetector({ formats: formate.length ? formate : FORMATE });
        strom = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!aktiv) { strom.getTracks().forEach(t => t.stop()); return; }
        const video = ebene.querySelector('video');
        video.srcObject = strom;
        await video.play();
        const runde = async () => {
          if (!aktiv) return;
          try {
            const gefunden = await erkenner.detect(video);
            if (gefunden.length) { navigator.vibrate?.(60); ende(gefunden[0].rawValue); return; }
          } catch {}
          timer = setTimeout(runde, 150);
        };
        runde();
      } catch {
        hinweis('Kein Zugriff auf die Kamera. Erlaube ihn in den Browser-Einstellungen oder tippe die Nummer ein.');
      }
    })();
  });
}

/** Fragt den Barcode-Vermittler; liefert { titel, plattform, roh } oder null, wenn der Barcode unbekannt ist. */
export async function sucheBarcode(code, dienst, signal) {
  const url = new URL(dienst.trim());
  url.searchParams.set('ean', code);
  let antwort;
  try {
    antwort = await fetch(url, { signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('Keine Verbindung zum Barcode-Dienst.');
  }
  if (antwort.status === 429) throw new Error('Das Tageslimit für Barcode-Abfragen ist erreicht (100 pro Tag).');
  if (!antwort.ok) throw new Error(`Der Barcode-Dienst meldet Fehler ${antwort.status}.`);
  const daten = await antwort.json();
  const treffer = (daten.treffer || []).filter(x => x.titel);
  if (!treffer.length) return null;
  return { titel: gemeinsamerTitel(treffer.map(x => x.titel)), plattform: haeufigstePlattform(treffer), roh: treffer[0].titel };
}
