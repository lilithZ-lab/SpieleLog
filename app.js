import { ladeEintraege, speichereEintraege, ladeEinstellungen, speichereEinstellungen, dauerhaftSpeichern, STATUS, ARTEN } from './speicher.js';
import { sucheSpiele, holeSpiel, nachReihe, PLATTFORM_REIHE } from './rawg.js';
import { scanneBarcode, sucheBarcode, normCode } from './barcode.js';
import { leseDatei, rateZuordnung, zeilenZuEintraegen, FELDER, norm } from './import.js';

const STATUSREIHE = Object.keys(STATUS);
const MANUELL = ['PS5', 'PS4', 'Switch 2', 'Switch', 'Xbox Series', 'Xbox One', 'PC', 'PS3', 'Xbox 360', 'Wii U', 'Wii', '3DS'];
// Alle bekannten Plattformen, auch Retro-Konsolen, fuer "Alle anzeigen" und den Import
const ALLE_PLATTFORMEN = PLATTFORM_REIHE;
const EDITIONEN = ['Standard', 'Deluxe', 'Gold', "Collector's", 'GOTY', 'Steelbook'];

let eintraege = ladeEintraege();
let einst = ladeEinstellungen();
let filterStatus = 'alle', entwurf = null, entwurfNeu = false, letzteTreffer = [], erweitertGesucht = false, importDaten = null, anreicherung = null;
let suchTimer = null, suchAbbruch = null;
let gescannt = null; // { code, plattform } des zuletzt gescannten Barcodes im Hinzufuegen-Fenster
const SCAN_ICON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const neueId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const schlafe = ms => new Promise(r => setTimeout(r, ms));

function speichern() {
  try { speichereEintraege(eintraege); return true; }
  catch { toast('Speichern fehlgeschlagen. Ist der Speicher voll?'); return false; }
}
function einstSpeichern() { try { speichereEinstellungen(einst); } catch {} }

// ---------- Design ----------
function designAnwenden() {
  const wurzel = document.documentElement;
  if (einst.design === 'auto') delete wurzel.dataset.theme; else wurzel.dataset.theme = einst.design;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).backgroundColor;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', designAnwenden);

// ---------- Cover ----------
let coverNr = 0;
function farbenAus(titel) {
  let h = 0;
  for (const c of titel) h = (h * 31 + c.charCodeAt(0)) % 360;
  return [`hsl(${h} 40% 18%)`, `hsl(${(h + 40) % 360} 70% 58%)`];
}
function zeilenUmbruch(text, max) {
  const zeilen = []; let z = '';
  for (const w of text.split(' ')) {
    if ((z + ' ' + w).trim().length > max && z) { zeilen.push(z); z = w; } else z = (z + ' ' + w).trim();
  }
  if (z) zeilen.push(z);
  return zeilen.slice(0, 4);
}
// Ersatz-Cover, wenn RAWG kein Bild hat
function svgCover(e) {
  const n = ++coverNr, [a, b] = e.farben || farbenAus(e.titel);
  const h = [...e.titel].reduce((s, c) => s + c.charCodeAt(0), 0);
  const zeilen = zeilenUmbruch(e.titel, 12), y0 = 150 - zeilen.length * 14;
  const motiv = h % 3 === 0 ? `<circle cx="${60 + h % 40}" cy="46" r="30" fill="${b}" opacity=".85"/>`
    : h % 3 === 1 ? `<path d="M0 96 L34 58 L58 82 L86 44 L120 88 V160 H0Z" fill="${b}" opacity=".7"/>`
    : `<rect x="22" y="22" width="76" height="76" rx="38" fill="none" stroke="${b}" stroke-width="10" opacity=".8"/>`;
  return `<svg viewBox="0 0 120 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b}" stop-opacity=".35"/><stop offset=".55" stop-color="${a}"/></linearGradient><linearGradient id="s${n}" x1="0" y1="0" x2="0" y2="1"><stop offset=".4" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></linearGradient></defs><rect width="120" height="160" fill="${a}"/><rect width="120" height="160" fill="url(#g${n})"/>${motiv}<rect width="120" height="160" fill="url(#s${n})"/>${zeilen.map((z, i) => `<text x="9" y="${y0 + i * 14}" font-family="system-ui,sans-serif" font-weight="800" font-size="12.5" fill="#fff">${esc(z)}</text>`).join('')}</svg>`;
}
function coverHtml(e) {
  return `<div class="cover">${e.bild ? `<img src="${esc(e.bild)}" alt="" loading="lazy" decoding="async" data-titel="${esc(e.titel)}">` : svgCover(e)}</div>`;
}
document.addEventListener('error', ev => {
  const bild = ev.target;
  if (bild.tagName === 'IMG' && bild.dataset.titel !== undefined && bild.parentElement) bild.parentElement.innerHTML = svgCover({ titel: bild.dataset.titel });
}, true);
// Sterne als Text, halbe Sterne halb eingefaerbt; zahl zeigt 4,5 statt 4.5
function sterne(r) {
  if (!r) return '';
  const voll = Math.floor(r), halb = r - voll >= 0.5;
  return '★'.repeat(voll) + (halb ? '<b class="halb">★</b>' : '') + `<i>${'★'.repeat(5 - voll - (halb ? 1 : 0))}</i>`;
}
const zahl = r => String(r).replace('.', ',');
const sternKlasse = (i, r) => i <= r ? 'an' : i - 0.5 === r ? 'halb' : '';

// ---------- Reiter Sammlung / Wunschliste ----------
let reiter = einst.reiter === 'wunsch' ? 'wunsch' : 'sammlung';
const imReiter = (r = reiter) => eintraege.filter(e => (e.liste || 'sammlung') === r);
function reiterLeiste() {
  $('tabs').innerHTML = [['sammlung', 'Sammlung'], ['wunsch', 'Wunschliste']]
    .map(([w, t]) => `<button role="tab" data-reiter="${w}" aria-selected="${reiter === w}">${t}<small>${imReiter(w).length}</small></button>`).join('');
}

// ---------- Liste ----------
function statistik() {
  const basis = imReiter();
  if (reiter === 'wunsch') { $('statistik').innerHTML = `<div><b>${basis.length}</b><span>auf der Wunschliste</span></div>`; return; }
  const n = s => basis.filter(e => e.status === s).length;
  $('statistik').innerHTML = [[basis.length, 'Spiele'], [n('fertig'), 'durchgespielt'], [n('aktiv'), 'am Spielen'], [n('offen'), 'im Backlog']]
    .map(([z, t]) => `<div><b>${z}</b><span>${t}</span></div>`).join('');
}
function filterChips() {
  $('filter').hidden = reiter === 'wunsch';
  const basis = imReiter();
  const anzahl = s => s === 'alle' ? basis.length : basis.filter(e => e.status === s).length;
  $('filter').innerHTML = ['alle', ...STATUSREIHE].map(s => `<button class="chip" data-s="${s}" aria-pressed="${filterStatus === s}">${s === 'alle' ? 'Alle' : `<span class="punkt" style="background:var(--${s})"></span>${STATUS[s]}`} <small>${anzahl(s)}</small></button>`).join('');
}
const vergleich = {
  name: (a, b) => a.titel.localeCompare(b.titel, 'de'),
  rating: (a, b) => b.rating - a.rating || vergleich.name(a, b),
  status: (a, b) => STATUSREIHE.indexOf(a.status) - STATUSREIHE.indexOf(b.status) || vergleich.name(a, b),
  genre: (a, b) => (a.genre || '~').localeCompare(b.genre || '~', 'de') || vergleich.name(a, b),
  art: (a, b) => a.art.localeCompare(b.art) || vergleich.name(a, b),
  neu: (a, b) => b.hinzu - a.hinzu
};
function liste() {
  const basis = imReiter();
  if (!basis.length) {
    $('liste').innerHTML = reiter === 'wunsch'
      ? `<div class="leer"><b>Noch keine Wünsche</b>Tippe auf das blaue Plus, um ein Spiel auf deine Wunschliste zu setzen. Hast du es gekauft, verschiebst du es mit einem Tipp in die Sammlung.</div>`
      : `<div class="leer"><b>Noch keine Spiele</b>Tippe auf das blaue Plus, um dein erstes Spiel einzutragen, oder übernimm deine bisherige Sammlung aus einer CSV- oder JSON-Datei.<div class="aktionen" style="justify-content:center"><button class="zweit" style="flex:none" id="leerImport">Sammlung importieren</button></div></div>`;
    if ($('leerImport')) $('leerImport').onclick = dateiWaehlen;
    return;
  }
  const q = norm($('suche').value), gruppe = $('gruppe').value;
  const status = reiter === 'wunsch' ? 'alle' : filterStatus;
  const l = basis.filter(e => (status === 'alle' || e.status === status) && (!q || norm(`${e.titel} ${e.genre} ${e.plattform} ${e.edition} ${e.barcode} ${e.notiz}`).includes(q)));
  l.sort(vergleich[$('sortierung').value]);
  if (!l.length) { $('liste').innerHTML = '<p class="leer">Keine Spiele passen zu Suche oder Filter.</p>'; return; }
  const schluessel = { plattform: e => e.plattform, genre: e => e.genre || 'Ohne Genre', status: e => STATUS[e.status], art: e => ARTEN[e.art], keine: () => 'Alle Spiele' }[gruppe];
  const gruppen = new Map();
  for (const e of l) { const k = schluessel(e); if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(e); }
  const statusNamen = STATUSREIHE.map(s => STATUS[s]);
  const keys = [...gruppen.keys()].sort(gruppe === 'plattform' ? nachReihe
    : gruppe === 'status' ? (a, b) => statusNamen.indexOf(a) - statusNamen.indexOf(b)
    : (a, b) => a.localeCompare(b, 'de'));
  const ansicht = $('ansicht').value;
  const behaelter = { raster: 'raster', liste: 'zeilen', kompakt: 'zeilen' }[ansicht] || 'raster';
  $('liste').innerHTML = keys.map(k => `<section><h2>${esc(k)} <small>${gruppen.get(k).length}</small></h2><div class="${behaelter}">${gruppen.get(k).map(e => eintragHtml(e, gruppe, ansicht)).join('')}</div></section>`).join('');
}
// Ein Spiel in der gewaehlten Ansicht; die Plattform entfaellt, wenn schon nach Konsole gruppiert ist
function eintragHtml(e, gruppe, ansicht) {
  const id = esc(e.id);
  const plattform = gruppe === 'plattform' ? '' : esc(e.plattform);
  const wunsch = e.liste === 'wunsch';
  const punkt = wunsch ? '' : `<span class="punkt" style="background:var(--${e.status})" title="${STATUS[e.status]}"></span>`;
  if (ansicht === 'liste') {
    return `<button class="karte eintrag-liste" data-id="${id}">${coverHtml(e)}<span class="text">
      <span class="titel">${esc(e.titel)}</span>
      <span class="meta">${[plattform, ARTEN[e.art], esc(e.edition), esc(e.genre), e.jahr].filter(Boolean).join(' · ')}</span>
      ${wunsch ? (e.notiz ? `<span class="meta">${esc(e.notiz)}</span>` : '') : `<span class="meta">${punkt}${STATUS[e.status]}${e.rating ? ` <span class="sterne">${sterne(e.rating)}</span>` : ''}</span>`}
    </span></button>`;
  }
  if (ansicht === 'kompakt') {
    return `<button class="karte eintrag-kompakt" data-id="${id}">${punkt}<span class="titel">${esc(e.titel)}</span><span class="rechts">${plattform ? `<span>${plattform}</span>` : ''}${e.rating ? `<span class="sterne">★ ${zahl(e.rating)}</span>` : ''}</span></button>`;
  }
  return `<button class="karte" data-id="${id}">${coverHtml(e)}<span class="titel">${esc(e.titel)}</span><span class="meta">${punkt}${plattform ? plattform + ' · ' : ''}${ARTEN[e.art]}</span>${e.rating ? `<span class="sterne">${sterne(e.rating)}</span>` : ''}</button>`;
}
// In der Wunschliste gibt es weder Status noch Bewertung: diese Optionen ausblenden.
// Die gespeicherte Wahl fuer die Sammlung bleibt dabei erhalten.
function auswahlFuerReiter() {
  const wunsch = reiter === 'wunsch';
  const anpassen = (id, ohne, gespeichert, standard) => {
    const feld = $(id);
    for (const o of feld.options) o.hidden = o.disabled = wunsch && ohne.includes(o.value);
    const wert = gespeichert && !(wunsch && ohne.includes(gespeichert)) ? gespeichert : standard;
    feld.value = wert;
  };
  anpassen('gruppe', ['status'], einst.gruppe, 'plattform');
  anpassen('sortierung', ['status', 'rating'], einst.sortierung, 'name');
}
// Erinnert ans Backup: ab 5 Spielen, wenn noch nie oder vor ueber 30 Tagen gesichert; "Später" pausiert 7 Tage
const TAG = 864e5;
function backupHinweis() {
  const jetzt = Date.now(), letzte = einst.letztesBackup || 0;
  const faellig = eintraege.length >= 5 && jetzt - letzte > 30 * TAG && jetzt - (einst.backupSpaeter || 0) > 7 * TAG;
  $('erinnerung').hidden = !faellig;
  if (!faellig) return;
  const text = letzte ? `Dein letztes Backup ist ${Math.floor((jetzt - letzte) / TAG)} Tage her.` : `Du hast noch kein Backup deiner ${eintraege.length} Spiele.`;
  $('erinnerung').innerHTML = `<span>${text}</span><button class="primaer" id="backupJetzt">Jetzt sichern</button><button class="link" id="backupSpaeter">Später</button>`;
  $('backupJetzt').onclick = exportieren;
  $('backupSpaeter').onclick = () => { einst.backupSpaeter = jetzt; einstSpeichern(); backupHinweis(); };
}
function alles() {
  backupHinweis();
  $('suche').placeholder = reiter === 'wunsch' ? 'In meiner Wunschliste suchen' : 'In meiner Sammlung suchen';
  auswahlFuerReiter();
  reiterLeiste(); statistik(); filterChips(); liste();
}

// ---------- Bottom-Sheet (Zurück-Geste des Handys schließt es) ----------
function oeffnen(html) {
  $('inhalt').innerHTML = html;
  if ($('sheet').hidden) history.pushState({ sheet: true }, '');
  $('sheet').hidden = false;
  document.body.style.overflow = 'hidden';
  $('sheet').querySelector('.panel').scrollTop = 0;
}
function zu() {
  $('sheet').hidden = true;
  document.body.style.overflow = '';
  entwurf = null; importDaten = null; gescannt = null;
  suchAbbruch?.abort(); clearTimeout(suchTimer);
}
function schliessen() { if (history.state?.sheet) history.back(); else zu(); }
// Rueckkehr vom Scanner landet wieder im Fenster (state.sheet) und schliesst es nicht
window.addEventListener('popstate', () => { if (!$('sheet').hidden && !history.state?.sheet) zu(); });

// ---------- Spiel suchen ----------
function suchSheet() {
  oeffnen(`<h3>${reiter === 'wunsch' ? 'Auf die Wunschliste' : 'Spiel hinzufügen'}</h3>
    <div class="suchreihe"><input class="suchfeld" id="dbSuche" type="search" placeholder="Titel eingeben, z. B. Until Dawn" autocomplete="off" enterkeyhint="search"><button class="scanknopf" id="scanKnopf" aria-label="Barcode scannen">${SCAN_ICON}</button></div>
    <div id="scanInfo"></div>
    <div class="hinweis" id="suchstatus"></div>
    <ul class="treffer" id="treffer"></ul>
    ${einst.apiSchluessel ? '' : '<div class="kasten">Für automatische Vorschläge fehlt noch dein kostenloser RAWG-Schlüssel. <button class="link" id="zuEinst">Jetzt eintragen</button><br>Ohne Schlüssel kannst du Spiele trotzdem selbst anlegen.</div>'}`);
  $('dbSuche').focus();
  $('dbSuche').oninput = suchEingabe;
  $('scanKnopf').onclick = barcodeScannen;
  if ($('zuEinst')) $('zuEinst').onclick = einstellungenSheet;
}

// ---------- Barcode ----------
const ortText = e => e.liste === 'wunsch' ? 'Wunschliste' : `${e.plattform}, ${ARTEN[e.art]}`;
function scanInfo(html) { if ($('scanInfo')) $('scanInfo').innerHTML = html ? `<div class="kasten">${html}</div>` : ''; }

// Scannt im Hinzufuegen-Fenster: erst in der eigenen Sammlung nachsehen, dann online erkennen
async function barcodeScannen() {
  const code = await scanneBarcode();
  if (!code || !$('dbSuche')) return;
  gescannt = { code, plattform: '' };
  const bekannt = eintraege.filter(e => e.barcode === code);
  if (!bekannt.length) { barcodeErkennen(code); return; }
  const wunsch = bekannt.every(e => e.liste === 'wunsch');
  scanInfo(`<b>${wunsch ? 'Steht auf deiner Wunschliste' : 'Hast du schon'}:</b>
    ${bekannt.map(e => `<div class="bekannt"><span>${esc(e.titel)} <small>(${esc(ortText(e))})</small></span><button class="link" data-oeffnen="${e.id}">Öffnen</button></div>`).join('')}
    <button class="link" data-trotzdem="1">Trotzdem neu hinzufügen</button>`);
}

async function barcodeErkennen(code) {
  const nr = `<small>Barcode ${code}</small><br>`;
  if (!einst.barcodeDienst) {
    scanInfo(`${nr}Gib jetzt den Titel ein, die App merkt sich den Barcode dazu. <button class="link" id="zuEinstBarcode">Automatische Erkennung einrichten</button>`);
    $('zuEinstBarcode').onclick = einstellungenSheet;
    $('dbSuche').focus();
    return;
  }
  scanInfo(`${nr}Barcode wird erkannt …`);
  try {
    const r = await sucheBarcode(code, einst.barcodeDienst);
    if (!$('dbSuche') || gescannt?.code !== code) return;
    if (!r || !r.titel) {
      scanInfo(`${nr}Diesen Barcode kennt die Datenbank nicht. Gib den Titel ein, die App merkt sich den Barcode dazu.`);
      $('dbSuche').focus();
      return;
    }
    gescannt.plattform = r.plattform;
    scanInfo(`${nr}Erkannt: <b>${esc(r.titel)}</b>${r.plattform ? ` · ${esc(r.plattform)}` : ''}. Tippe auf den passenden Treffer.`);
    $('dbSuche').value = r.titel;
    suchEingabe();
  } catch (e) {
    if (gescannt?.code !== code) return;
    scanInfo(`${nr}${esc(e.message)} Gib den Titel ein, die App merkt sich den Barcode dazu.`);
  }
}

// Uebernimmt Barcode und erkannte Plattform in einen neuen Eintrag
function mitScan(daten) {
  if (!gescannt) return daten;
  const passt = gescannt.plattform && (!daten.plattformen?.length || daten.plattformen.includes(gescannt.plattform));
  return { ...daten, barcode: gescannt.code, ...(passt ? { plattform: gescannt.plattform } : {}) };
}
// Sortierung der Suchtreffer; rang ist die Reihenfolge, in der RAWG sie liefert (Relevanz)
const SUCHSORTEN = {
  beliebt: ['Beliebtheit', (a, b) => b.beliebtheit - a.beliebtheit || a.rang - b.rang],
  relevanz: ['Relevanz', (a, b) => a.rang - b.rang],
  name: ['Alphabetisch', (a, b) => a.titel.localeCompare(b.titel, 'de') || a.rang - b.rang],
  neu: ['Jahr (neueste zuerst)', (a, b) => (b.erschienen || '').localeCompare(a.erschienen || '') || a.rang - b.rang],
  alt: ['Jahr (älteste zuerst)', (a, b) => (a.erschienen || '9999').localeCompare(b.erschienen || '9999') || a.rang - b.rang]
};
const suchSortierung = () => SUCHSORTEN[einst.suchSortierung] ? einst.suchSortierung : 'beliebt';

// Titelvergleich: Kleinschreibung, ohne Sonderzeichen, roemische Zahlen als Ziffern
const ROEMISCH = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9' };
const titelWoerter = s => norm(s).split(/[^a-z0-9]+/).filter(Boolean).map(w => ROEMISCH[w] || w);
const titelNorm = s => titelWoerter(s).join('');
const titelZahlen = s => titelWoerter(s).filter(w => /^\d+$/.test(w)).join(',');
function bigramme(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) { const b = s.slice(i, i + 2); m.set(b, (m.get(b) || 0) + 1); }
  return m;
}
// Aehnlichkeit 0..1 zwischen Suchbegriff und Titel; Titel mit Untertitel ("Name: Zusatz") zaehlen als fast gleich
function aehnlichkeit(begriff, titel) {
  const a = titelNorm(begriff), b = titelNorm(titel);
  if (!a || !b) return 0;
  if (a === b) return 1;
  let wert = 0;
  if (a.length > 1 && b.length > 1) {
    const A = bigramme(a), B = bigramme(b);
    let gemeinsam = 0;
    for (const [k, n] of A) gemeinsam += Math.min(n, B.get(k) || 0);
    wert = 2 * gemeinsam / (a.length + b.length - 2);
  }
  // Andere Teilnummer (Tycoon 3 statt 2) ist ein anderes Spiel
  const haupttitel = titel.split(/\s[-–]\s|:/)[0];
  if (titelZahlen(begriff) !== titelZahlen(haupttitel)) wert *= 0.6;
  if (titelNorm(haupttitel) === a) wert = Math.max(wert, 0.9);
  return wert;
}
// Treffer, die zu 75 % oder mehr dem eingegebenen Titel entsprechen, kommen vor die gewaehlte Sortierung
function sortiereTreffer() {
  const begriff = $('dbSuche')?.value.trim() || '';
  for (const t of letzteTreffer) t.passung = aehnlichkeit(begriff, t.titel);
  const sorte = SUCHSORTEN[suchSortierung()][1];
  letzteTreffer.sort((a, b) => {
    const ga = a.passung >= 0.75, gb = b.passung >= 0.75;
    if (ga !== gb) return ga ? -1 : 1;
    return (ga ? b.passung - a.passung : 0) || sorte(a, b);
  });
}

function suchEingabe() {
  clearTimeout(suchTimer); suchAbbruch?.abort();
  const roh = $('dbSuche').value.trim();
  letzteTreffer = []; erweitertGesucht = false;
  zeigeTreffer(roh);
  if (roh.length < 2 || !einst.apiSchluessel) { $('suchstatus').textContent = ''; return; }
  $('suchstatus').textContent = 'Suche …';
  suchTimer = setTimeout(async () => {
    suchAbbruch = new AbortController();
    try {
      const treffer = await sucheSpiele(roh, einst.apiSchluessel, suchAbbruch.signal);
      if ($('dbSuche')?.value.trim() !== roh) return;
      letzteTreffer = treffer.map((t, i) => ({ ...t, rang: i }));
      sortiereTreffer();
      $('suchstatus').textContent = treffer.length ? '' : 'Nichts gefunden. Du kannst das Spiel selbst anlegen.';
      zeigeTreffer(roh);
    } catch (e) {
      if (e.name === 'AbortError' || !$('suchstatus')) return;
      $('suchstatus').textContent = e.message + ' Du kannst das Spiel trotzdem selbst anlegen.';
    }
  }, 350);
}
function zeigeTreffer(roh) {
  $('treffer').innerHTML = letzteTreffer.map((g, i) => `<li><button data-treffer="${i}"><span class="mini">${coverHtml(g)}</span><div><b>${esc(g.titel)}</b><span>${[g.jahr, g.genre, g.plattformen.join(', ')].filter(Boolean).map(esc).join(' · ')}</span></div></button></li>`).join('')
    + (roh.length > 1 && einst.apiSchluessel && !erweitertGesucht ? `<li><button data-mehr="1"><div><b>Nicht dabei? Mehr Treffer anzeigen</b><span>Auch Remakes, Remaster, Editionen und ähnliche Titel</span></div></button></li>` : '')
    + (roh.length > 1 ? `<li><button data-manuell="1"><div><b>„${esc(roh)}“ selbst anlegen</b><span>Falls das Spiel nicht dabei ist</span></div></button></li>` : '');
}

// ---------- Spiel-Formular ----------
function neuerEintrag(daten) {
  return { id: neueId(), rawgId: null, liste: reiter, titel: '', jahr: null, genre: '', plattform: '', plattformen: [], bild: '', farben: null, art: 'physisch', edition: '', barcode: '', status: 'offen', rating: 0, notiz: '', hinzu: Date.now(), ...daten };
}
async function mehrTreffer() {
  const roh = $('dbSuche').value.trim();
  suchAbbruch?.abort(); suchAbbruch = new AbortController();
  $('suchstatus').textContent = 'Suche weitere Treffer …';
  try {
    const weitere = await sucheSpiele(roh, einst.apiSchluessel, suchAbbruch.signal, 25, true);
    if ($('dbSuche')?.value.trim() !== roh) return;
    const bekannt = new Set(letzteTreffer.map(t => t.rawgId));
    const neue = weitere.filter(t => !bekannt.has(t.rawgId));
    letzteTreffer = [...letzteTreffer, ...neue.map((t, i) => ({ ...t, rang: letzteTreffer.length + i }))];
    sortiereTreffer();
    erweitertGesucht = true;
    $('suchstatus').textContent = neue.length ? `${neue.length} weitere Treffer` : 'Keine weiteren Treffer. Du kannst das Spiel selbst anlegen.';
    zeigeTreffer(roh);
  } catch (e) {
    if (e.name === 'AbortError' || !$('suchstatus')) return;
    $('suchstatus').textContent = e.message;
  }
}
function formular(e, neu) {
  entwurf = { ...e }; entwurfNeu = neu;
  let plattformen = entwurf.plattformen?.length ? [...entwurf.plattformen] : [...MANUELL];
  if (entwurf.plattform && !plattformen.includes(entwurf.plattform)) plattformen.unshift(entwurf.plattform);
  if (neu && plattformen.length === 1) entwurf.plattform = plattformen[0];
  const manuell = !entwurf.rawgId;
  const wunsch = entwurf.liste === 'wunsch';
  const doppelt = entwurf.rawgId ? eintraege.filter(x => x.rawgId === entwurf.rawgId && x.id !== entwurf.id) : [];
  const wahl = (feld, optionen) => `<div class="wahl" data-feld="${feld}">${optionen.map(([w, t]) => `<button class="chip" data-w="${esc(w)}" aria-pressed="${entwurf[feld] === w}">${esc(t)}</button>`).join('')}</div>`;
  oeffnen(`<div class="kopf"><div class="grosscover">${coverHtml(entwurf)}</div><div>
      <h3>${esc(entwurf.titel)}</h3>
      <div class="info">${entwurf.jahr || 'Jahr unbekannt'} · ${esc(entwurf.genre || 'Genre unbekannt')}</div>
      ${doppelt.length ? `<div class="doppelt">Schon vorhanden: ${doppelt.map(d => esc(d.plattform) + ' (' + (d.liste === 'wunsch' ? 'Wunschliste' : ARTEN[d.art]) + ')').join(', ')}</div>` : ''}
    </div></div>
    ${manuell ? `<div class="feld"><label for="fTitel">Titel</label><input class="eingabe" id="fTitel" value="${esc(entwurf.titel)}"></div>
      <div class="reihe"><label class="feld" style="flex:2">Genre<input class="eingabe" id="fGenre" value="${esc(entwurf.genre)}"></label><label class="feld" style="flex:1">Jahr<input class="eingabe" id="fJahr" inputmode="numeric" value="${entwurf.jahr || ''}"></label></div>` : ''}
    <div class="feld"><span>Plattform</span>${wahl('plattform', plattformen.map(p => [p, p]))}${ALLE_PLATTFORMEN.some(p => !plattformen.includes(p)) ? '<button class="link" data-andere="1">Plattform fehlt? Alle anzeigen</button>' : ''}</div>
    <div class="feld"><span>Art</span>${wahl('art', Object.entries(ARTEN))}</div>
    <div class="feld"><label for="fEdition">Edition</label><input class="eingabe" id="fEdition" autocomplete="off" value="${esc(entwurf.edition || '')}">
      <div class="wahl" id="editionWahl" style="margin-top:8px">${EDITIONEN.map(t => `<button class="chip" data-edition="${esc(t)}" aria-pressed="${(entwurf.edition || '') === t}">${esc(t)}</button>`).join('')}</div></div>
    <div class="feld"><label for="fBarcode">Barcode</label><div class="suchreihe"><input class="eingabe" id="fBarcode" inputmode="numeric" autocomplete="off" value="${esc(entwurf.barcode || '')}"><button class="scanknopf" id="fScan" aria-label="Barcode scannen">${SCAN_ICON}</button></div><div class="doppelt" id="barcodeDoppelt"></div></div>
    ${wunsch ? '' : `<div class="feld"><span>Status</span>${wahl('status', Object.entries(STATUS))}</div>
    <div class="feld"><span>Bewertung <small id="wertZahl">${entwurf.rating ? zahl(entwurf.rating) + ' von 5' : ''}</small></span><div class="bewertung" id="bewertung">${[1, 2, 3, 4, 5].map(i => `<button data-r="${i}" aria-label="${i} Sterne" class="${sternKlasse(i, entwurf.rating)}">★</button>`).join('')}</div></div>`}
    <div class="feld"><label for="notiz">Notizen</label><textarea id="notiz">${esc(entwurf.notiz)}</textarea></div>
    <div class="fehler" id="fehler"></div>
    <div class="aktionen">${neu ? '' : '<button class="gefahr" id="loeschen">Löschen</button>'}${wunsch && !neu ? '<button class="zweit" id="gekauft">In die Sammlung</button>' : ''}<button class="primaer" id="sichern">${neu ? (wunsch ? 'Auf die Wunschliste' : 'Zur Sammlung hinzufügen') : 'Speichern'}</button></div>`);
  $('fEdition').oninput = () => {
    const wert = $('fEdition').value.trim();
    $('editionWahl').querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.edition === wert));
  };
  // Barcode nachtraeglich scannen, z. B. fuer Spiele aus dem Import
  const barcodePruefen = () => {
    const code = normCode($('fBarcode').value);
    const andere = code ? eintraege.filter(x => x.barcode === code && x.id !== entwurf.id) : [];
    $('barcodeDoppelt').textContent = andere.length ? `Dieser Barcode gehört schon zu: ${andere.map(x => `${x.titel} (${ortText(x)})`).join(', ')}` : '';
  };
  $('fBarcode').oninput = barcodePruefen;
  $('fScan').onclick = async () => {
    const code = await scanneBarcode();
    if (code && $('fBarcode')) { $('fBarcode').value = code; barcodePruefen(); }
  };
  barcodePruefen();
  // Liest die Eingaben in den Entwurf und prueft sie; false bei fehlenden Angaben
  const eingabenPruefen = () => {
    if (manuell) {
      entwurf.titel = $('fTitel').value.trim();
      entwurf.genre = $('fGenre').value.trim();
      const jahr = parseInt($('fJahr').value, 10);
      entwurf.jahr = jahr > 1950 && jahr < 2100 ? jahr : null;
      if (!entwurf.titel) { $('fehler').textContent = 'Bitte einen Titel eingeben.'; return false; }
    }
    if (!entwurf.plattform) { $('fehler').textContent = 'Bitte eine Plattform wählen.'; return false; }
    entwurf.notiz = $('notiz').value.trim();
    entwurf.edition = $('fEdition').value.trim();
    entwurf.barcode = normCode($('fBarcode').value);
    return true;
  };
  const ablegen = () => {
    const i = eintraege.findIndex(x => x.id === entwurf.id);
    if (i < 0) eintraege.push(entwurf); else eintraege[i] = entwurf;
    speichern(); schliessen(); alles();
  };
  $('sichern').onclick = () => {
    if (!eingabenPruefen()) return;
    const titel = entwurf.titel;
    ablegen();
    toast(neu ? (wunsch ? `${titel} auf die Wunschliste gesetzt` : `${titel} hinzugefügt`) : 'Gespeichert');
  };
  if (wunsch && !neu) $('gekauft').onclick = () => {
    if (!eingabenPruefen()) return;
    const alt = eintraege.find(x => x.id === e.id);
    Object.assign(entwurf, { liste: 'sammlung', status: 'offen', rating: 0, hinzu: Date.now() });
    const titel = entwurf.titel;
    ablegen();
    toast(`${titel} ist jetzt in deiner Sammlung`, () => { const i = eintraege.findIndex(x => x.id === alt.id); eintraege[i] = alt; speichern(); alles(); });
  };
  if (!neu) $('loeschen').onclick = () => {
    const i = eintraege.findIndex(x => x.id === e.id), alt = eintraege[i];
    eintraege.splice(i, 1); speichern(); schliessen(); alles();
    toast(`${alt.titel} gelöscht`, () => { eintraege.splice(i, 0, alt); speichern(); alles(); });
  };
}

// ---------- Einstellungen ----------
function einstellungenSheet() {
  const ohneCover = eintraege.filter(e => !e.bild).length;
  oeffnen(`<h3>Einstellungen</h3>
    <h4>Spieledatenbank (RAWG)</h4>
    <p class="hinweis">Für automatische Vorschläge und Cover. Den kostenlosen Schlüssel bekommst du nach der Anmeldung unter <a href="https://rawg.io/apidocs" target="_blank" rel="noopener">rawg.io/apidocs</a>. Er wird nur auf diesem Gerät gespeichert.</p>
    <div class="feld"><label for="schluessel">API-Schlüssel</label><input class="eingabe" id="schluessel" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(einst.apiSchluessel)}"></div>
    <div id="schluesselStatus"></div>
    <div class="aktionen"><button class="primaer" id="schluesselPruefen">Prüfen und speichern</button></div>
    <h4>Barcode-Erkennung</h4>
    <p class="hinweis">Adresse deines Barcode-Vermittlers bei Cloudflare. Ohne sie merkt sich die App gescannte Barcodes, erkennt aber keine neuen Spiele daran.</p>
    <div class="feld"><label for="dienst">Adresse</label><input class="eingabe" id="dienst" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://….workers.dev" value="${esc(einst.barcodeDienst || '')}"></div>
    <div id="dienstStatus"></div>
    <div class="aktionen"><button class="zweit" id="dienstPruefen">Prüfen und speichern</button></div>
    <h4>Suche sortieren nach</h4>
    <p class="hinweis">Reihenfolge der Vorschläge beim Hinzufügen eines Spiels. Beliebtheit zählt, wie viele RAWG-Nutzer das Spiel in ihrer Sammlung haben.</p>
    <div class="wahl" id="suchSortWahl">${Object.entries(SUCHSORTEN).map(([w, [t]]) => `<button class="chip" data-suchsort="${w}" aria-pressed="${suchSortierung() === w}">${t}</button>`).join('')}</div>
    <h4>Design</h4>
    <div class="wahl" id="designWahl">${[['auto', 'Wie das System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([w, t]) => `<button class="chip" data-design="${w}" aria-pressed="${einst.design === w}">${t}</button>`).join('')}</div>
    <h4>Importieren</h4>
    <p class="hinweis">CSV- oder JSON-Datei, zum Beispiel aus deiner bisherigen App, oder ein Spielelog-Backup.</p>
    <div class="aktionen"><button class="zweit" id="importKnopf">Datei auswählen</button></div>
    <details><summary>Text einfügen statt Datei (z. B. Backup aus dem Prototyp)</summary><textarea id="importText" placeholder="Text hier einfügen"></textarea><div class="aktionen"><button class="zweit" id="importTextKnopf">Text übernehmen</button></div></details>
    <h4>Backup</h4>
    <p class="hinweis">${eintraege.length} Spiele, nur auf diesem Gerät gespeichert. Lade ab und zu ein Backup herunter.</p>
    <div class="aktionen"><button class="zweit" id="exportKnopf">Backup herunterladen</button></div>
    ${eintraege.length && einst.apiSchluessel ? `<h4>Daten von RAWG aktualisieren</h4><p class="hinweis">Holt Cover, Genre, Jahr und Plattformen neu${ohneCover ? ` und sucht für ${ohneCover} Spiele ohne Cover passende Einträge` : ''}. Deine eigenen Angaben wie Plattform, Status, Bewertung, Edition und Notizen bleiben unverändert.</p><div class="aktionen"><button class="zweit" id="ergaenzenKnopf">Jetzt aktualisieren</button></div>` : ''}
    <p class="quelle">Spieldaten und Bilder von <a href="https://rawg.io" target="_blank" rel="noopener">RAWG</a>.</p>`);
  $('schluesselPruefen').onclick = async () => {
    const wert = $('schluessel').value.trim(), status = $('schluesselStatus');
    if (!wert) { einst.apiSchluessel = ''; einstSpeichern(); status.className = 'hinweis'; status.textContent = 'Schlüssel entfernt.'; return; }
    status.className = 'hinweis'; status.textContent = 'Prüfe …';
    try {
      await sucheSpiele('zelda', wert, undefined, 1);
      einst.apiSchluessel = wert; einstSpeichern();
      status.className = 'ok'; status.textContent = 'Schlüssel funktioniert und ist gespeichert.';
    } catch (e) { status.className = 'fehler'; status.textContent = e.message; }
  };
  $('dienstPruefen').onclick = async () => {
    const wert = $('dienst').value.trim(), status = $('dienstStatus');
    status.className = 'hinweis';
    if (!wert) { einst.barcodeDienst = ''; einstSpeichern(); status.textContent = 'Adresse entfernt.'; return; }
    if (!/^https:\/\//.test(wert)) { status.className = 'fehler'; status.textContent = 'Die Adresse muss mit https:// beginnen.'; return; }
    status.textContent = 'Prüfe …';
    try {
      // Testabfrage mit einem bekannten Spiel (King of Dragons, SNES)
      await sucheBarcode('0013388130184', wert);
      einst.barcodeDienst = wert; einstSpeichern();
      status.className = 'ok'; status.textContent = 'Barcode-Dienst funktioniert und ist gespeichert.';
    } catch (e) { status.className = 'fehler'; status.textContent = e.message; }
  };
  $('designWahl').onclick = ev => {
    const b = ev.target.closest('[data-design]'); if (!b) return;
    einst.design = b.dataset.design; einstSpeichern(); designAnwenden();
    $('designWahl').querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === b));
  };
  $('importKnopf').onclick = dateiWaehlen;
  $('importTextKnopf').onclick = () => { const t = $('importText').value.trim(); if (t) importStarten(t, 'eingefuegt.txt'); };
  $('exportKnopf').onclick = exportieren;
  if ($('ergaenzenKnopf')) $('ergaenzenKnopf').onclick = () => { schliessen(); anreichern(eintraege.map(e => e.id), true); };
}

// ---------- Backup ----------
function heute() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function exportieren() {
  const blob = new Blob([JSON.stringify({ app: 'spielelog', version: 1, exportiert: heute(), eintraege }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `spielelog-backup-${heute()}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  einst.letztesBackup = Date.now(); einstSpeichern(); backupHinweis();
  toast('Backup wird heruntergeladen');
}

// ---------- Import ----------
function dateiWaehlen() {
  const eingabe = document.createElement('input');
  eingabe.type = 'file'; eingabe.accept = '.csv,.json,.txt,text/csv,application/json';
  eingabe.onchange = async () => { const f = eingabe.files[0]; if (f) importStarten(await f.text(), f.name); };
  eingabe.click();
}
function importStarten(text, name) {
  let ergebnis;
  try { ergebnis = leseDatei(text, name); }
  catch { toast('Die Datei konnte nicht gelesen werden.'); return; }
  if (ergebnis.art === 'backup') backupFrage(ergebnis.eintraege); else zuordnungSheet(ergebnis);
}
function backupFrage(neue) {
  oeffnen(`<h3>Spielelog-Backup</h3><p>Das Backup enthält <b>${neue.length} Spiele</b>. Deine Sammlung hat gerade ${eintraege.length}.</p>
    <div class="aktionen"><button class="zweit" id="bErsetzen">Sammlung ersetzen</button><button class="primaer" id="bDazu">Hinzufügen</button></div>`);
  $('bErsetzen').onclick = () => {
    const alt = eintraege; eintraege = neue; speichern(); schliessen(); alles();
    toast(`${neue.length} Spiele übernommen`, () => { eintraege = alt; speichern(); alles(); });
  };
  $('bDazu').onclick = () => uebernehmen(neue, false);
}
function zuordnungSheet(tabelle) {
  importDaten = { ...tabelle, zuordnung: rateZuordnung(tabelle.spalten), standard: 'Unbekannt' };
  const optionen = wahl => `<option value="">– nicht vorhanden –</option>${tabelle.spalten.map(s => `<option value="${esc(s)}"${s === wahl ? ' selected' : ''}>${esc(s)}</option>`).join('')}`;
  oeffnen(`<h3>Import: ${tabelle.zeilen.length} Zeilen</h3>
    <p class="hinweis">Ordne die Spalten deiner Datei zu. Status, Art, Plattform und Bewertung werden automatisch übersetzt.</p>
    ${Object.entries(FELDER).map(([f, t]) => `<div class="feld"><label for="z_${f}">${t}${f === 'titel' ? ' (Pflicht)' : ''}</label><select id="z_${f}" data-zfeld="${f}" style="width:100%">${optionen(importDaten.zuordnung[f])}</select></div>`).join('')}
    <div class="feld"><label for="z_std">Plattform, wenn keine angegeben</label><select id="z_std" style="width:100%">${['Unbekannt', ...ALLE_PLATTFORMEN].map(p => `<option>${p}</option>`).join('')}</select></div>
    <h4>Vorschau</h4><div id="vorschau"></div>
    ${einst.apiSchluessel ? '<label class="haken"><input type="checkbox" id="z_rawg" checked> Cover, Genre und Jahr danach aus RAWG ergänzen</label>' : '<p class="hinweis">Tipp: Mit RAWG-Schlüssel kann die App die Cover danach automatisch ergänzen.</p>'}
    <div class="fehler" id="fehler"></div>
    <div class="aktionen"><button class="primaer" id="zImport">Importieren</button></div>`);
  vorschau();
  $('inhalt').onchange = ev => {
    if (!importDaten) return;
    const s = ev.target.closest('[data-zfeld]');
    if (s) importDaten.zuordnung[s.dataset.zfeld] = s.value;
    if (ev.target.id === 'z_std') importDaten.standard = ev.target.value;
    vorschau();
  };
  $('zImport').onclick = () => {
    const { eintraege: neue } = zeilenZuEintraegen(importDaten.zeilen, importDaten.zuordnung, importDaten.standard);
    if (!neue.length) { $('fehler').textContent = 'Keine Spiele erkannt. Ist die Titel-Spalte richtig zugeordnet?'; return; }
    uebernehmen(neue, !!$('z_rawg')?.checked);
  };
}
function vorschau() {
  const { eintraege: neue, uebersprungen } = zeilenZuEintraegen(importDaten.zeilen, importDaten.zuordnung, importDaten.standard);
  $('vorschau').innerHTML = `<p class="hinweis">${neue.length} Spiele erkannt${uebersprungen ? `, ${uebersprungen} Zeilen ohne Titel werden übersprungen` : ''}.</p>`
    + (neue.length ? `<div class="scroll"><table class="tabelle"><thead><tr><th>Titel</th><th>Plattform</th><th>Status</th><th>Art</th><th>Wertung</th></tr></thead><tbody>${neue.slice(0, 6).map(e => `<tr><td>${esc(e.titel)}</td><td>${esc(e.plattform)}</td><td>${STATUS[e.status]}</td><td>${ARTEN[e.art]}</td><td class="sterne">${sterne(e.rating) || '–'}</td></tr>`).join('')}</tbody></table></div>` : '');
}
function uebernehmen(neue, ergaenzen) {
  // CSV-Zeilen landen im offenen Reiter, Backups behalten ihre Liste
  neue = neue.map(e => ({ ...e, liste: e.liste || reiter }));
  const schluessel = e => norm(e.titel) + '|' + e.plattform + '|' + (e.liste || 'sammlung');
  const vorhanden = new Set(eintraege.map(schluessel));
  const wirklichNeu = neue.filter(e => { const k = schluessel(e); if (vorhanden.has(k)) return false; vorhanden.add(k); return true; });
  const doppelt = neue.length - wirklichNeu.length;
  const vorher = eintraege.slice();
  eintraege.push(...wirklichNeu); speichern(); schliessen(); alles();
  toast(`${wirklichNeu.length} Spiele importiert${doppelt ? `, ${doppelt} doppelte übersprungen` : ''}`, ergaenzen ? null : () => { eintraege = vorher; speichern(); alles(); });
  if (ergaenzen) setTimeout(() => anreichern(wirklichNeu.filter(e => !e.bild).map(e => e.id)), 1500);
}

// ---------- Cover nachträglich aus RAWG ergänzen ----------
function besterTreffer(e, treffer) {
  const n = norm(e.titel);
  const genau = treffer.filter(t => norm(t.titel) === n);
  const auswahl = genau.length ? genau : treffer.filter(t => { const m = norm(t.titel); return m.includes(n) || n.includes(m); });
  return auswahl.find(t => t.plattformen.includes(e.plattform)) || auswahl[0] || null;
}
// aktualisieren = true: Spiele mit RAWG-Verknuepfung werden neu abgerufen, die anderen gesucht.
// Eigene Angaben (Plattform, Status, Bewertung, Edition, Notizen) bleiben immer unveraendert.
async function anreichern(ids, aktualisieren = false) {
  if (!einst.apiSchluessel || !ids.length || anreicherung) return;
  const abbruch = new AbortController(); anreicherung = abbruch;
  const text = aktualisieren ? 'Aktualisiere' : 'Cover ergänzen';
  let erledigt = 0, gefunden = 0;
  toast(`${text}: 0 von ${ids.length}`, () => abbruch.abort(), 'Stopp', 0);
  for (const id of ids) {
    if (abbruch.signal.aborted) break;
    const e = eintraege.find(x => x.id === id);
    const abrufen = e && aktualisieren && e.rawgId;
    const suchen = e && !abrufen && (!e.bild || (aktualisieren && !e.rawgId));
    if (abrufen || suchen) {
      try {
        if (abrufen) {
          const t = await holeSpiel(e.rawgId, einst.apiSchluessel, abbruch.signal);
          if (t) {
            Object.assign(e, { bild: t.bild || e.bild, genre: t.genre || e.genre, jahr: t.jahr || e.jahr, plattformen: t.plattformen.length ? t.plattformen : e.plattformen });
            gefunden++;
          }
        } else {
          const t = besterTreffer(e, await sucheSpiele(e.titel, einst.apiSchluessel, abbruch.signal, 5));
          if (t) {
            Object.assign(e, { rawgId: t.rawgId, bild: t.bild || e.bild, genre: e.genre || t.genre, jahr: e.jahr || t.jahr, plattformen: t.plattformen });
            gefunden++;
          }
        }
      } catch (err) {
        if (err.name === 'AbortError') break;
        if (err.art !== 'server') { toast(err.message); anreicherung = null; speichern(); alles(); return; }
      }
      await schlafe(200);
    }
    erledigt++;
    toast(`${text}: ${erledigt} von ${ids.length}`, () => abbruch.abort(), 'Stopp', 0);
    if (erledigt % 10 === 0) { speichern(); liste(); }
  }
  anreicherung = null; speichern(); alles();
  toast(aktualisieren ? `${gefunden} von ${ids.length} Spielen aktualisiert` : `Bei ${gefunden} von ${ids.length} Spielen Cover ergänzt`);
}

// ---------- Hinweis unten ----------
let toastZeit;
function toast(text, aktion, knopfText = 'Rückgängig', dauer) {
  $('toastText').textContent = text;
  $('toastKnopf').hidden = !aktion;
  $('toastKnopf').textContent = knopfText;
  $('toastKnopf').onclick = () => { aktion?.(); $('toast').hidden = true; };
  $('toast').hidden = false;
  clearTimeout(toastZeit);
  const ms = dauer ?? (aktion ? 6000 : 2800);
  if (ms) toastZeit = setTimeout(() => { $('toast').hidden = true; }, ms);
}

// ---------- Ereignisse ----------
$('suche').oninput = liste;
$('gruppe').onchange = () => { einst.gruppe = $('gruppe').value; einstSpeichern(); liste(); };
$('sortierung').onchange = () => { einst.sortierung = $('sortierung').value; einstSpeichern(); liste(); };
$('ansicht').onchange = () => { einst.ansicht = $('ansicht').value; einstSpeichern(); liste(); };
$('filter').onclick = ev => { const b = ev.target.closest('[data-s]'); if (b) { filterStatus = b.dataset.s; filterChips(); liste(); } };
$('liste').onclick = ev => { const k = ev.target.closest('.karte'); if (k) { const e = eintraege.find(x => x.id === k.dataset.id); if (e) formular(e, false); } };
$('neu').onclick = suchSheet;
$('tabs').onclick = ev => {
  const b = ev.target.closest('[data-reiter]');
  if (!b || b.dataset.reiter === reiter) return;
  reiter = b.dataset.reiter; einst.reiter = reiter; einstSpeichern();
  window.scrollTo(0, 0); alles();
};
$('einstKnopf').onclick = einstellungenSheet;
$('sheet').onclick = ev => { if (ev.target === $('sheet')) schliessen(); };
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('sheet').hidden) schliessen(); });
$('inhalt').addEventListener('click', ev => {
  const t = ev.target.closest('[data-treffer]');
  if (t) { const g = letzteTreffer[+t.dataset.treffer]; formular(neuerEintrag(mitScan({ rawgId: g.rawgId, titel: g.titel, jahr: g.jahr, genre: g.genre, plattformen: g.plattformen, bild: g.bild })), true); return; }
  if (ev.target.closest('[data-manuell]')) { formular(neuerEintrag(mitScan({ titel: $('dbSuche').value.trim() })), true); return; }
  const oe = ev.target.closest('[data-oeffnen]');
  if (oe) { const e = eintraege.find(x => x.id === oe.dataset.oeffnen); if (e) formular(e, false); return; }
  if (ev.target.closest('[data-trotzdem]') && gescannt) { barcodeErkennen(gescannt.code); return; }
  if (ev.target.closest('[data-mehr]')) { mehrTreffer(); return; }
  const ed = ev.target.closest('[data-edition]');
  if (ed) {
    // Antippen setzt die Edition, nochmal antippen leert das Feld
    const an = ed.getAttribute('aria-pressed') !== 'true';
    $('fEdition').value = an ? ed.dataset.edition : '';
    $('editionWahl').querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', an && c === ed));
    return;
  }
  const so = ev.target.closest('[data-suchsort]');
  if (so) {
    einst.suchSortierung = so.dataset.suchsort; einstSpeichern();
    so.parentElement.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === so));
    return;
  }
  if (ev.target.closest('[data-andere]') && entwurf) {
    // Eingaben behalten, Plattformliste um alle gaengigen Konsolen erweitern
    entwurf.notiz = $('notiz').value;
    entwurf.edition = $('fEdition').value;
    entwurf.barcode = $('fBarcode').value;
    if ($('fTitel')) { entwurf.titel = $('fTitel').value; entwurf.genre = $('fGenre').value; }
    const basis = entwurf.plattformen?.length ? entwurf.plattformen : [];
    formular({ ...entwurf, plattformen: [...new Set([...basis, ...ALLE_PLATTFORMEN])].sort(nachReihe) }, entwurfNeu);
    return;
  }
  const w = ev.target.closest('.wahl[data-feld] [data-w]');
  if (w && entwurf) {
    entwurf[w.parentElement.dataset.feld] = w.dataset.w;
    w.parentElement.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === w));
    $('fehler').textContent = '';
    return;
  }
  const r = ev.target.closest('[data-r]');
  if (r && entwurf) {
    // Erster Tipp: ganzer Stern, zweiter Tipp auf denselben Stern: halber Stern, dritter: keine Bewertung
    const n = +r.dataset.r;
    entwurf.rating = entwurf.rating === n ? n - 0.5 : entwurf.rating === n - 0.5 ? 0 : n;
    $('bewertung').querySelectorAll('button').forEach(b => { b.className = sternKlasse(+b.dataset.r, entwurf.rating); });
    $('wertZahl').textContent = entwurf.rating ? zahl(entwurf.rating) + ' von 5' : '';
  }
});

// ---------- Start ----------
if (einst.gruppe) $('gruppe').value = einst.gruppe;
if (einst.sortierung) $('sortierung').value = einst.sortierung;
if (['raster', 'liste', 'kompakt'].includes(einst.ansicht)) $('ansicht').value = einst.ansicht;
designAnwenden();
alles();
dauerhaftSpeichern();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
