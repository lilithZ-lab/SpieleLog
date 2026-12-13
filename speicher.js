// Speicherung auf dem Geraet (localStorage). Die Daten verlassen das Handy nicht.
const EINTRAEGE = 'spielelog.v1';
const EINSTELLUNGEN = 'spielelog.einstellungen';
const STANDARD = { design: 'auto', apiSchluessel: '' };

export const STATUS = { offen: 'Nicht gespielt', aktiv: 'Am Spielen', fertig: 'Durchgespielt', abgebrochen: 'Abgebrochen' };
export const ARTEN = { physisch: 'Physisch', digital: 'Digital' };

/** Laedt die Sammlung; bei Fehlern eine leere Liste. */
export function ladeEintraege() {
  try {
    const daten = JSON.parse(localStorage.getItem(EINTRAEGE));
    return Array.isArray(daten) ? daten.map(bereinige).filter(Boolean) : [];
  } catch { return []; }
}

/** Speichert die Sammlung. */
export function speichereEintraege(liste) {
  localStorage.setItem(EINTRAEGE, JSON.stringify(liste));
}

/** Laedt die Einstellungen mit Standardwerten. */
export function ladeEinstellungen() {
  try { return { ...STANDARD, ...JSON.parse(localStorage.getItem(EINSTELLUNGEN) || '{}') }; }
  catch { return { ...STANDARD }; }
}

/** Speichert die Einstellungen. */
export function speichereEinstellungen(einstellungen) {
  localStorage.setItem(EINSTELLUNGEN, JSON.stringify(einstellungen));
}

// Bringt einen Eintrag (auch aus dem Prototyp-Backup) in die aktuelle Form
function bereinige(e) {
  if (!e || typeof e.titel !== 'string' || !e.titel.trim() || typeof e.plattform !== 'string') return null;
  return {
    id: String(e.id || 'e' + Date.now() + Math.random().toString(36).slice(2, 7)),
    rawgId: Number.isInteger(e.rawgId) ? e.rawgId : null,
    liste: e.liste === 'wunsch' ? 'wunsch' : 'sammlung',
    titel: e.titel.trim(),
    jahr: Number.isInteger(e.jahr) ? e.jahr : null,
    genre: typeof e.genre === 'string' ? e.genre : '',
    plattform: e.plattform,
    plattformen: Array.isArray(e.plattformen) ? e.plattformen.filter(p => typeof p === 'string') : [],
    bild: typeof e.bild === 'string' && e.bild.startsWith('https://') ? e.bild : '',
    farben: Array.isArray(e.farben) ? e.farben.slice(0, 2).map(String) : null,
    art: e.art in ARTEN ? e.art : 'physisch',
    edition: typeof e.edition === 'string' ? e.edition : '',
    barcode: typeof e.barcode === 'string' ? e.barcode.replace(/\D/g, '') : '',
    status: e.status in STATUS ? e.status : 'offen',
    rating: Math.max(0, Math.min(5, Math.round((Number(e.rating) || 0) * 2) / 2)),
    notiz: typeof e.notiz === 'string' ? e.notiz : '',
    hinzu: Number(e.hinzu) || Date.now()
  };
}

/** Prueft ein Backup (Liste oder {eintraege}) und liefert bereinigte Eintraege. */
export function pruefeBackup(daten) {
  const liste = Array.isArray(daten) ? daten : daten?.eintraege;
  if (!Array.isArray(liste)) throw new Error('kein Backup');
  const ergebnis = liste.map(bereinige);
  if (ergebnis.some(e => !e)) throw new Error('ungueltige Eintraege');
  return ergebnis;
}

/** Bittet den Browser, die Daten nicht automatisch zu loeschen. */
export function dauerhaftSpeichern() {
  navigator.storage?.persist?.().catch(() => {});
}
