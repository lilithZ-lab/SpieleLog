// Service Worker: haelt die App offline verfuegbar und speichert Cover-Bilder zwischen.
// Bei jeder Aenderung an App-Dateien VERSION erhoehen, damit Handys die neue Fassung laden.
const VERSION = 'spielelog-v14';
const BILDER = 'spielelog-bilder';
const SHELL = [
  './', './index.html', './style.css',
  './app.js', './rawg.js', './speicher.js', './import.js', './barcode.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png'
];

self.addEventListener('install', ereignis => {
  ereignis.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', ereignis => {
  ereignis.waitUntil(
    caches.keys()
      .then(namen => Promise.all(namen.filter(n => n !== VERSION && n !== BILDER).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', ereignis => {
  const anfrage = ereignis.request;
  if (anfrage.method !== 'GET') return;
  const url = new URL(anfrage.url);

  // Cover-Bilder: einmal laden, danach aus dem Zwischenspeicher
  if (url.hostname === 'media.rawg.io') {
    ereignis.respondWith(caches.open(BILDER).then(async c => {
      const treffer = await c.match(anfrage);
      if (treffer) return treffer;
      const antwort = await fetch(anfrage);
      if (antwort.ok || antwort.type === 'opaque') c.put(anfrage, antwort.clone());
      return antwort;
    }));
    return;
  }

  // App-Dateien: sofort aus dem Speicher, im Hintergrund aktualisieren
  if (url.origin === self.location.origin) {
    ereignis.respondWith(caches.open(VERSION).then(async c => {
      const treffer = await c.match(anfrage, { ignoreSearch: true });
      const netz = fetch(anfrage).then(antwort => {
        if (antwort.ok) c.put(anfrage, antwort.clone());
        return antwort;
      }).catch(() => treffer);
      return treffer || netz;
    }));
  }
  // Alles andere (RAWG-API) geht direkt ins Netz
});
