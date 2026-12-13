// Spielelog-Barcode-Vermittler fuer Cloudflare Workers.
// Sucht einen Barcode zuerst in eBay-Angeboten (eBay.de), sonst in der Datenbank UPCitemdb,
// und erlaubt den Abruf aus der Spielelog-App. Aufruf: https://<dein-worker>.workers.dev/?ean=5030932074492
// Die eBay-Schluessel liegen als Secrets EBAY_ID und EBAY_SECRET in den Worker-Einstellungen, nie im Code.

// Nur diese Adresse darf die Antworten im Browser lesen (deine App auf GitHub Pages)
const ERLAUBT = 'https://lilithz-lab.github.io';

let token = '', tokenBis = 0;

async function ebayToken(env) {
  if (token && Date.now() < tokenBis) return token;
  const antwort = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + btoa(`${env.EBAY_ID}:${env.EBAY_SECRET}`)
    },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope')
  });
  if (!antwort.ok) throw new Error(`Anmeldung bei eBay fehlgeschlagen (${antwort.status})`);
  const daten = await antwort.json();
  token = daten.access_token;
  tokenBis = Date.now() + (daten.expires_in - 300) * 1000;
  return token;
}

async function ebaySuche(code, env) {
  // 13-stellige Nummern mit fuehrender 0 sind bei eBay oft als 12-stelliger UPC hinterlegt
  const varianten = code.length === 13 && code.startsWith('0') ? [code, code.slice(1)] : [code];
  for (const gtin of varianten) {
    const antwort = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?gtin=${gtin}&limit=20`, {
      headers: { Authorization: `Bearer ${await ebayToken(env)}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_DE' }
    });
    if (!antwort.ok) throw new Error(`eBay-Suche fehlgeschlagen (${antwort.status})`);
    const daten = await antwort.json();
    const treffer = (daten.itemSummaries || []).map(i => ({
      titel: i.title || '',
      kategorie: (i.categories || []).map(k => k.categoryName).join(' ')
    }));
    if (treffer.length) return treffer;
  }
  return [];
}

async function upcSuche(code) {
  const antwort = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${code}`, { headers: { Accept: 'application/json' } });
  if (antwort.status === 429) return { limit: true, treffer: [] };
  if (!antwort.ok) return { treffer: [] };
  const daten = await antwort.json();
  return { treffer: (daten.items || []).map(i => ({ titel: i.title || '', kategorie: i.category || '' })) };
}

export default {
  async fetch(anfrage, env) {
    const cors = { 'Access-Control-Allow-Origin': ERLAUBT, 'Access-Control-Allow-Methods': 'GET' };
    if (anfrage.method === 'OPTIONS') return new Response(null, { headers: cors });

    const code = (new URL(anfrage.url).searchParams.get('ean') || '').replace(/\D/g, '');
    if (!/^\d{8,14}$/.test(code)) return Response.json({ fehler: 'ungueltig' }, { status: 400, headers: cors });

    // "ebay" zeigt beim Testen im Browser, ob die eBay-Anbindung klappt
    let ebay = 'keine Schluessel eingetragen', treffer = [];
    if (env.EBAY_ID && env.EBAY_SECRET) {
      try { treffer = await ebaySuche(code, env); ebay = 'ok'; } catch (e) { ebay = e.message; }
    }
    if (treffer.length) return Response.json({ quelle: 'ebay', ebay, treffer }, { headers: cors });

    const upc = await upcSuche(code);
    if (upc.limit) return Response.json({ fehler: 'limit', ebay }, { status: 429, headers: cors });
    return Response.json({ quelle: 'upcitemdb', ebay, treffer: upc.treffer }, { headers: cors });
  }
};
