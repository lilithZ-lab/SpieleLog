# Spielelog

Eine App für die eigene Videospielsammlung, gebaut als installierbare Web-App (PWA) für das Android-Handy.

- Spiele per Titel suchen: Plattformen, Genre, Jahr und Cover kommen automatisch aus der Spieledatenbank [RAWG](https://rawg.io)
- Für jedes Spiel festhalten: Plattform, Art (physisch/digital), Status, Bewertung (1–5 Sterne) und Notizen
- Sammlung durchsuchen, nach Konsole, Genre, Status oder Art gruppieren und sortieren
- Import aus CSV- und JSON-Dateien anderer Apps, mit Spaltenzuordnung und Vorschau
- Backup als JSON-Datei herunterladen und wieder einspielen
- Hell- und Dunkelmodus (automatisch nach System oder fest eingestellt)
- Funktioniert offline; Internet braucht es nur für neue Vorschläge und Cover

## Wo die Daten liegen

Die Sammlung wird **nur auf dem Handy** gespeichert (im Browser-Speicher der App). Es gibt keinen Server mit deinen Daten.
Deshalb gilt: Ab und zu unter Einstellungen → **Backup herunterladen**. Ein Backup brauchst du auch für einen Handywechsel.

Der RAWG-Schlüssel wird ebenfalls nur auf dem Handy gespeichert, nicht im Code.

## 1. RAWG-Schlüssel holen (einmalig, kostenlos)

1. Auf [rawg.io](https://rawg.io) ein Konto anlegen.
2. [rawg.io/apidocs](https://rawg.io/apidocs) öffnen und auf „Get API Key“ gehen. Die Fragen zur Nutzung kurz beantworten (z. B. „persönliche Spielesammlung“).
3. Den Schlüssel später in der App unter Einstellungen → **API-Schlüssel** eintragen und auf „Prüfen und speichern“ tippen.

RAWG verlangt einen Hinweis auf die Datenquelle. Dieser Hinweis steht in der App unten in den Einstellungen.

## 2. App ins Internet stellen (GitHub Pages, kostenlos)

Für die Installation am Handy muss die App über HTTPS erreichbar sein. Am einfachsten geht das mit GitHub Pages über ein **privates** GitHub-Konto:

1. Ein neues Repository anlegen, z. B. `spielelog`.
2. Alle Dateien dieses Ordners hochladen (Add file → Upload files). Es gibt bewusst keine Unterordner, damit das auch am Handy in einem Schritt geht.
3. Im Repository unter **Settings → Pages** „Deploy from a branch“ wählen, Branch `main`, Ordner `/ (root)`.
4. Nach ein bis zwei Minuten ist die App erreichbar unter `https://<dein-name>.github.io/spielelog/`.

Hinweis: Bei einem kostenlosen GitHub-Konto muss das Repository für Pages **öffentlich** sein. Darin liegt nur der App-Code, keine Spieleliste und kein Schlüssel.
Eine Alternative ist Cloudflare Pages oder Netlify; dort reicht es, den Ordner hochzuladen.

## 3. Am Android-Handy installieren

1. Die Adresse in **Chrome** öffnen.
2. Menü (⋮) → **App installieren** bzw. **Zum Startbildschirm hinzufügen**.
3. Die App startet danach wie eine normale App vom Startbildschirm, im Vollbild und auch offline.

## Bisherige Sammlung übernehmen

Einstellungen → **Importieren** → CSV- oder JSON-Datei wählen.

- Die App rät, welche Spalte Titel, Plattform, Status usw. enthält. Die Zuordnung kannst du in der Vorschau ändern.
- Übersetzt werden zum Beispiel „PlayStation 5“ → PS5, „Completed/Beaten“ → Durchgespielt, „Disc“ → Physisch und „eShop/PSN“ → Digital. Bewertungen auf einer Skala von 10 oder 100 werden in 1–5 Sterne umgerechnet.
- Doppelte Spiele (gleicher Titel und gleiche Plattform) werden übersprungen.
- Mit RAWG-Schlüssel ergänzt die App danach automatisch Cover, Genre und Jahr.
- Ein Backup aus dem Prototyp kannst du unter „Text einfügen statt Datei“ einfügen.

## Barcode-Erkennung einrichten (optional, kostenlos)

Scannen und „Hast du schon“ funktionieren ohne Einrichtung. Damit die App neue Spiele am Barcode
erkennt, braucht sie einen kleinen Vermittler, weil die Barcode-Datenbank UPCitemdb keine Abfragen
direkt aus fremden Web-Apps erlaubt.

1. Kostenloses Konto auf [dash.cloudflare.com](https://dash.cloudflare.com) anlegen.
2. **Workers & Pages** → **Erstellen** → **Hello World**-Vorlage → Namen vergeben, z. B. `spielelog-barcode` → **Bereitstellen**.
3. **Code bearbeiten**, den gesamten Inhalt durch `cloudflare-worker.js` ersetzen → **Bereitstellen**.
4. Die Adresse des Workers (`https://spielelog-barcode.<name>.workers.dev`) in der App unter
   Einstellungen → Barcode-Erkennung eintragen und prüfen.

Grenzen: 100 Abfragen pro Tag; neuere europäische Spiele kennt die Datenbank oft nicht.
Die App merkt sich jeden gescannten Barcode trotzdem am Spiel.

## Lokal testen (am PC)

```powershell
python -m http.server 8765 --directory spielelog-app
```

Danach `http://localhost:8765` im Browser öffnen.

## Updates veröffentlichen

Nach einer Änderung an den App-Dateien in `sw.js` die Zeile `const VERSION = 'spielelog-v1'` hochzählen (z. B. `v2`) und alles erneut hochladen. Das Handy lädt die neue Fassung beim übernächsten Öffnen.

## Aufbau

| Datei | Inhalt |
|---|---|
| `index.html` | Grundgerüst der Seite |
| `style.css` | Aussehen, Hell- und Dunkelmodus |
| `app.js` | Oberfläche: Liste, Formulare, Einstellungen, Import-Ablauf |
| `rawg.js` | Abfrage der Spieledatenbank RAWG |
| `barcode.js` | Barcode per Kamera lesen, Abfrage des Vermittlers, Titel bereinigen |
| `cloudflare-worker.js` | Code für den Barcode-Vermittler bei Cloudflare (läuft nicht in der App) |
| `import.js` | Einlesen von CSV/JSON und Übersetzen der Werte |
| `speicher.js` | Speichern auf dem Gerät, Prüfen von Backups |
| `sw.js` | Service Worker für Offline-Betrieb und Cover-Zwischenspeicher |
| `manifest.webmanifest`, `icon-*.png` | Angaben und Icons für die Installation als App |

Später lässt sich derselbe Code mit Capacitor auch als Android-APK verpacken.
