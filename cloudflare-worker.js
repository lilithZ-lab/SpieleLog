// Spielelog-Barcode-Vermittler fuer Cloudflare Workers.
// Fragt die Barcode-Datenbank UPCitemdb ab und erlaubt den Abruf aus der Spielelog-App,
// die selbst nicht direkt zugreifen darf. Aufruf: https://<dein-worker>.workers.dev/?ean=5030932074492

// Nur diese Adresse darf die Antworten im Browser lesen (deine App auf GitHub Pages)
const ERLAUBT = 'https://lilithz-lab.github.io';

export default {
  async fetch(anfrage) {
    const cors = { 'Access-Control-Allow-Origin': ERLAUBT, 'Access-Control-Allow-Methods': 'GET' };
    if (anfrage.method === 'OPTIONS') return new Response(null, { headers: cors });

    const code = (new URL(anfrage.url).searchParams.get('ean') || '').replace(/\D/g, '');
    if (!/^\d{8,14}$/.test(code)) return Response.json({ fehler: 'ungueltig' }, { status: 400, headers: cors });

    const antwort = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${code}`, { headers: { Accept: 'application/json' } });
    if (antwort.status === 429) return Response.json({ fehler: 'limit' }, { status: 429, headers: cors });
    // Ungueltige oder unbekannte Nummern zaehlen als "nicht gefunden"
    if (antwort.status === 400 || antwort.status === 404) return Response.json({ treffer: [] }, { headers: cors });
    if (!antwort.ok) return Response.json({ fehler: 'dienst', status: antwort.status }, { status: 502, headers: cors });

    const daten = await antwort.json();
    const treffer = (daten.items || []).map(i => ({ titel: i.title || '', kategorie: i.category || '' }));
    return Response.json({ treffer }, { headers: cors });
  }
};
