import { ladeEintraege, speichereEintraege, ladeEinstellungen, speichereEinstellungen, dauerhaftSpeichern, STATUS, ARTEN } from './speicher.js';
import { sucheSpiele, nachReihe } from './rawg.js';
import { leseDatei, rateZuordnung, zeilenZuEintraegen, FELDER, norm } from './import.js';

const STATUSREIHE = Object.keys(STATUS);
const MANUELL = ['PS5', 'PS4', 'Switch 2', 'Switch', 'Xbox Series', 'Xbox One', 'PC', 'PS3', 'Xbox 360', 'Wii U', 'Wii', '3DS'];

let eintraege = ladeEintraege();
let einst = ladeEinstellungen();
let filterStatus = 'alle', entwurf = null, letzteTreffer = [], importDaten = null, anreicherung = null;
let suchTimer = null, suchAbbruch = null;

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
const sterne = r => r ? '★'.repeat(r) + `<i>${'★'.repeat(5 - r)}</i>` : '';

// ---------- Liste ----------
function statistik() {
  const n = s => eintraege.filter(e => e.status === s).length;
  $('statistik').innerHTML = [[eintraege.length, 'Spiele'], [n('fertig'), 'durchgespielt'], [n('aktiv'), 'am Spielen'], [n('offen'), 'im Backlog']]
    .map(([z, t]) => `<div><b>${z}</b><span>${t}</span></div>`).join('');
}
function filterChips() {
  const zahl = s => s === 'alle' ? eintraege.length : eintraege.filter(e => e.status === s).length;
  $('filter').innerHTML = ['alle', ...STATUSREIHE].map(s => `<button class="chip" data-s="${s}" aria-pressed="${filterStatus === s}">${s === 'alle' ? 'Alle' : `<span class="punkt" style="background:var(--${s})"></span>${STATUS[s]}`} <small>${zahl(s)}</small></button>`).join('');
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
  if (!eintraege.length) {
    $('liste').innerHTML = `<div class="leer"><b>Noch keine Spiele</b>Tippe auf das blaue Plus, um dein erstes Spiel einzutragen, oder übernimm deine bisherige Sammlung aus einer CSV- oder JSON-Datei.<div class="aktionen" style="justify-content:center"><button class="zweit" style="flex:none" id="leerImport">Sammlung importieren</button></div></div>`;
    $('leerImport').onclick = dateiWaehlen;
    return;
  }
  const q = norm($('suche').value), gruppe = $('gruppe').value;
  const l = eintraege.filter(e => (filterStatus === 'alle' || e.status === filterStatus) && (!q || norm(`${e.titel} ${e.genre} ${e.plattform} ${e.notiz}`).includes(q)));
  l.sort(vergleich[$('sortierung').value]);
  if (!l.length) { $('liste').innerHTML = '<p class="leer">Keine Spiele passen zu Suche oder Filter.</p>'; return; }
  const schluessel = { plattform: e => e.plattform, genre: e => e.genre || 'Ohne Genre', status: e => STATUS[e.status], art: e => ARTEN[e.art], keine: () => 'Alle Spiele' }[gruppe];
  const gruppen = new Map();
  for (const e of l) { const k = schluessel(e); if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(e); }
  const statusNamen = STATUSREIHE.map(s => STATUS[s]);
  const keys = [...gruppen.keys()].sort(gruppe === 'plattform' ? nachReihe
    : gruppe === 'status' ? (a, b) => statusNamen.indexOf(a) - statusNamen.indexOf(b)
    : (a, b) => a.localeCompare(b, 'de'));
  $('liste').innerHTML = keys.map(k => `<section><h2>${esc(k)} <small>${gruppen.get(k).length}</small></h2><div class="raster">${gruppen.get(k).map(e => `<button class="karte" data-id="${esc(e.id)}">${coverHtml(e)}<span class="titel">${esc(e.titel)}</span><span class="meta"><span class="punkt" style="background:var(--${e.status})" title="${STATUS[e.status]}"></span>${gruppe === 'plattform' ? '' : esc(e.plattform) + ' · '}${ARTEN[e.art]}</span>${e.rating ? `<span class="sterne">${sterne(e.rating)}</span>` : ''}</button>`).join('')}</div></section>`).join('');
}
function alles() { statistik(); filterChips(); liste(); }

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
  entwurf = null; importDaten = null;
  suchAbbruch?.abort(); clearTimeout(suchTimer);
}
function schliessen() { if (history.state?.sheet) history.back(); else zu(); }
window.addEventListener('popstate', () => { if (!$('sheet').hidden) zu(); });

// ---------- Spiel suchen ----------
function suchSheet() {
  oeffnen(`<h3>Spiel hinzufügen</h3>
    <input class="suchfeld" id="dbSuche" type="search" placeholder="Titel eingeben, z. B. Until Dawn" autocomplete="off" enterkeyhint="search">
    <div class="hinweis" id="suchstatus"></div>
    <ul class="treffer" id="treffer"></ul>
    ${einst.apiSchluessel ? '' : '<div class="kasten">Für automatische Vorschläge fehlt noch dein kostenloser RAWG-Schlüssel. <button class="link" id="zuEinst">Jetzt eintragen</button><br>Ohne Schlüssel kannst du Spiele trotzdem selbst anlegen.</div>'}`);
  $('dbSuche').focus();
  $('dbSuche').oninput = suchEingabe;
  if ($('zuEinst')) $('zuEinst').onclick = einstellungenSheet;
}
function suchEingabe() {
  clearTimeout(suchTimer); suchAbbruch?.abort();
  const roh = $('dbSuche').value.trim();
  letzteTreffer = [];
  zeigeTreffer(roh);
  if (roh.length < 2 || !einst.apiSchluessel) { $('suchstatus').textContent = ''; return; }
  $('suchstatus').textContent = 'Suche …';
  suchTimer = setTimeout(async () => {
    suchAbbruch = new AbortController();
    try {
      const treffer = await sucheSpiele(roh, einst.apiSchluessel, suchAbbruch.signal);
      if ($('dbSuche')?.value.trim() !== roh) return;
      letzteTreffer = treffer;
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
    + (roh.length > 1 ? `<li><button data-manuell="1"><div><b>„${esc(roh)}“ selbst anlegen</b><span>Falls das Spiel nicht dabei ist</span></div></button></li>` : '');
}

// ---------- Spiel-Formular ----------
function neuerEintrag(daten) {
  return { id: neueId(), rawgId: null, titel: '', jahr: null, genre: '', plattform: '', plattformen: [], bild: '', farben: null, art: 'physisch', status: 'offen', rating: 0, notiz: '', hinzu: Date.now(), ...daten };
}
function formular(e, neu) {
  entwurf = { ...e };
  let plattformen = entwurf.plattformen?.length ? [...entwurf.plattformen] : [...MANUELL];
  if (entwurf.plattform && !plattformen.includes(entwurf.plattform)) plattformen.unshift(entwurf.plattform);
  if (neu && plattformen.length === 1) entwurf.plattform = plattformen[0];
  const manuell = !entwurf.rawgId;
  const doppelt = entwurf.rawgId ? eintraege.filter(x => x.rawgId === entwurf.rawgId && x.id !== entwurf.id) : [];
  const wahl = (feld, optionen) => `<div class="wahl" data-feld="${feld}">${optionen.map(([w, t]) => `<button class="chip" data-w="${esc(w)}" aria-pressed="${entwurf[feld] === w}">${esc(t)}</button>`).join('')}</div>`;
  oeffnen(`<div class="kopf"><div class="grosscover">${coverHtml(entwurf)}</div><div>
      <h3>${esc(entwurf.titel)}</h3>
      <div class="info">${entwurf.jahr || 'Jahr unbekannt'} · ${esc(entwurf.genre || 'Genre unbekannt')}</div>
      ${doppelt.length ? `<div class="doppelt">Schon in deiner Sammlung: ${doppelt.map(d => esc(d.plattform) + ' (' + ARTEN[d.art] + ')').join(', ')}</div>` : ''}
    </div></div>
    ${manuell ? `<div class="feld"><label for="fTitel">Titel</label><input class="eingabe" id="fTitel" value="${esc(entwurf.titel)}"></div>
      <div class="reihe"><label class="feld" style="flex:2">Genre<input class="eingabe" id="fGenre" value="${esc(entwurf.genre)}"></label><label class="feld" style="flex:1">Jahr<input class="eingabe" id="fJahr" inputmode="numeric" value="${entwurf.jahr || ''}"></label></div>` : ''}
    <div class="feld"><span>Plattform</span>${wahl('plattform', plattformen.map(p => [p, p]))}</div>
    <div class="feld"><span>Art</span>${wahl('art', Object.entries(ARTEN))}</div>
    <div class="feld"><span>Status</span>${wahl('status', Object.entries(STATUS))}</div>
    <div class="feld"><span>Bewertung</span><div class="bewertung" id="bewertung">${[1, 2, 3, 4, 5].map(i => `<button data-r="${i}" aria-label="${i} Sterne" class="${i <= entwurf.rating ? 'an' : ''}">★</button>`).join('')}</div></div>
    <div class="feld"><label for="notiz">Notizen</label><textarea id="notiz" placeholder="z. B. Platin geholt, mit Freunden gespielt">${esc(entwurf.notiz)}</textarea></div>
    <div class="fehler" id="fehler"></div>
    <div class="aktionen">${neu ? '' : '<button class="gefahr" id="loeschen">Löschen</button>'}<button class="primaer" id="sichern">${neu ? 'Zur Sammlung hinzufügen' : 'Speichern'}</button></div>`);
  $('sichern').onclick = () => {
    if (manuell) {
      entwurf.titel = $('fTitel').value.trim();
      entwurf.genre = $('fGenre').value.trim();
      const jahr = parseInt($('fJahr').value, 10);
      entwurf.jahr = jahr > 1950 && jahr < 2100 ? jahr : null;
      if (!entwurf.titel) { $('fehler').textContent = 'Bitte einen Titel eingeben.'; return; }
    }
    if (!entwurf.plattform) { $('fehler').textContent = 'Bitte eine Plattform wählen.'; return; }
    entwurf.notiz = $('notiz').value.trim();
    const i = eintraege.findIndex(x => x.id === entwurf.id);
    if (i < 0) eintraege.push(entwurf); else eintraege[i] = entwurf;
    const titel = entwurf.titel;
    speichern(); schliessen(); alles();
    toast(neu ? `${titel} hinzugefügt` : 'Gespeichert');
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
    <h4>Design</h4>
    <div class="wahl" id="designWahl">${[['auto', 'Wie das System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([w, t]) => `<button class="chip" data-design="${w}" aria-pressed="${einst.design === w}">${t}</button>`).join('')}</div>
    <h4>Importieren</h4>
    <p class="hinweis">CSV- oder JSON-Datei, zum Beispiel aus deiner bisherigen App, oder ein Spielelog-Backup.</p>
    <div class="aktionen"><button class="zweit" id="importKnopf">Datei auswählen</button></div>
    <details><summary>Text einfügen statt Datei (z. B. Backup aus dem Prototyp)</summary><textarea id="importText" placeholder="Text hier einfügen"></textarea><div class="aktionen"><button class="zweit" id="importTextKnopf">Text übernehmen</button></div></details>
    <h4>Backup</h4>
    <p class="hinweis">${eintraege.length} Spiele, nur auf diesem Gerät gespeichert. Lade ab und zu ein Backup herunter.</p>
    <div class="aktionen"><button class="zweit" id="exportKnopf">Backup herunterladen</button></div>
    ${ohneCover && einst.apiSchluessel ? `<h4>Cover ergänzen</h4><p class="hinweis">${ohneCover} Spiele haben noch kein Cover. Die App sucht sie in RAWG und ergänzt Cover, Genre und Jahr.</p><div class="aktionen"><button class="zweit" id="ergaenzenKnopf">Jetzt ergänzen</button></div>` : ''}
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
  $('designWahl').onclick = ev => {
    const b = ev.target.closest('[data-design]'); if (!b) return;
    einst.design = b.dataset.design; einstSpeichern(); designAnwenden();
    $('designWahl').querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === b));
  };
  $('importKnopf').onclick = dateiWaehlen;
  $('importTextKnopf').onclick = () => { const t = $('importText').value.trim(); if (t) importStarten(t, 'eingefuegt.txt'); };
  $('exportKnopf').onclick = exportieren;
  if ($('ergaenzenKnopf')) $('ergaenzenKnopf').onclick = () => { schliessen(); anreichern(eintraege.filter(e => !e.bild).map(e => e.id)); };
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
    <div class="feld"><label for="z_std">Plattform, wenn keine angegeben</label><select id="z_std" style="width:100%">${['Unbekannt', ...MANUELL].map(p => `<option>${p}</option>`).join('')}</select></div>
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
  const vorhanden = new Set(eintraege.map(e => norm(e.titel) + '|' + e.plattform));
  const wirklichNeu = neue.filter(e => { const k = norm(e.titel) + '|' + e.plattform; if (vorhanden.has(k)) return false; vorhanden.add(k); return true; });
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
async function anreichern(ids) {
  if (!einst.apiSchluessel || !ids.length || anreicherung) return;
  const abbruch = new AbortController(); anreicherung = abbruch;
  let erledigt = 0, gefunden = 0;
  toast(`Cover ergänzen: 0 von ${ids.length}`, () => abbruch.abort(), 'Stopp', 0);
  for (const id of ids) {
    if (abbruch.signal.aborted) break;
    const e = eintraege.find(x => x.id === id);
    if (e && !e.bild) {
      try {
        const t = besterTreffer(e, await sucheSpiele(e.titel, einst.apiSchluessel, abbruch.signal, 5));
        if (t) {
          Object.assign(e, { rawgId: t.rawgId, bild: t.bild, genre: e.genre || t.genre, jahr: e.jahr || t.jahr, plattformen: t.plattformen });
          gefunden++;
        }
      } catch (err) {
        if (err.name === 'AbortError') break;
        if (err.art !== 'server') { toast(err.message); anreicherung = null; speichern(); alles(); return; }
      }
      await schlafe(200);
    }
    erledigt++;
    toast(`Cover ergänzen: ${erledigt} von ${ids.length}`, () => abbruch.abort(), 'Stopp', 0);
    if (erledigt % 10 === 0) { speichern(); liste(); }
  }
  anreicherung = null; speichern(); alles();
  toast(`Bei ${gefunden} von ${ids.length} Spielen Cover ergänzt`);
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
$('filter').onclick = ev => { const b = ev.target.closest('[data-s]'); if (b) { filterStatus = b.dataset.s; filterChips(); liste(); } };
$('liste').onclick = ev => { const k = ev.target.closest('.karte'); if (k) { const e = eintraege.find(x => x.id === k.dataset.id); if (e) formular(e, false); } };
$('neu').onclick = suchSheet;
$('einstKnopf').onclick = einstellungenSheet;
$('sheet').onclick = ev => { if (ev.target === $('sheet')) schliessen(); };
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('sheet').hidden) schliessen(); });
$('inhalt').addEventListener('click', ev => {
  const t = ev.target.closest('[data-treffer]');
  if (t) { const g = letzteTreffer[+t.dataset.treffer]; formular(neuerEintrag({ rawgId: g.rawgId, titel: g.titel, jahr: g.jahr, genre: g.genre, plattformen: g.plattformen, bild: g.bild }), true); return; }
  if (ev.target.closest('[data-manuell]')) { formular(neuerEintrag({ titel: $('dbSuche').value.trim() }), true); return; }
  const w = ev.target.closest('.wahl[data-feld] [data-w]');
  if (w && entwurf) {
    entwurf[w.parentElement.dataset.feld] = w.dataset.w;
    w.parentElement.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === w));
    $('fehler').textContent = '';
    return;
  }
  const r = ev.target.closest('[data-r]');
  if (r && entwurf) {
    const n = +r.dataset.r;
    entwurf.rating = entwurf.rating === n ? 0 : n;
    $('bewertung').querySelectorAll('button').forEach(b => b.classList.toggle('an', +b.dataset.r <= entwurf.rating));
  }
});

// ---------- Start ----------
if (einst.gruppe) $('gruppe').value = einst.gruppe;
if (einst.sortierung) $('sortierung').value = einst.sortierung;
designAnwenden();
alles();
dauerhaftSpeichern();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
