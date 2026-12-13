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
  t = t.replace(/\b(boxed|cib|ovp|sealed|complete|komplett|condition|brand new|pre-?owned|used|gebraucht|neuwertig|pal|ntsc)\b.*$/i, '');
  // Plattform- und Herstellernamen am Ende entfernen, z. B. "… Nintendo Wii"
  const ende = new RegExp(`(^|\\s)(${ALLE_MUSTER}|nintendo|sony|microsoft|sega|game|spiel)\\s*$`, 'i');
  let vorher;
  do { vorher = t; t = t.trim().replace(/[\s,;:/-]+$/, '').replace(ende, ''); } while (t !== vorher);
  return t.replace(/\s+/g, ' ').trim();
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
  const t = (daten.treffer || []).find(x => x.titel);
  if (!t) return null;
  return { titel: saeubereTitel(t.titel), plattform: erkennePlattform(`${t.titel} ${t.kategorie || ''}`), roh: t.titel };
}
