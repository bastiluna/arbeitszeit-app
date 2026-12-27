// Speichert nur die App-Dateien, damit sie offline startet. Zeitdaten kommen hier nie an.
const CACHE = 'arbeitszeit-3';   // bei jeder Änderung der App hochzählen
const DATEIEN = ['./', 'app.js', 'parser.js', 'style.css', 'manifest.json', 'icon-180.png', 'icon-512.png', 'vendor/pdf.js', 'vendor/pdf.worker.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
