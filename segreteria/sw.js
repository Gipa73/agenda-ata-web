// Agenda ATA · Segreteria: funziona anche senza rete. Per pubblicare una nuova versione cambia VERSIONE_CACHE (e VERSIONE in js/app.js).
const VERSIONE_CACHE = 'segreteria-ata-1.0';
const W = '../web/';
const FILE = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png',
  'js/app.js', 'js/dati.js', 'js/conti.js', 'js/lettore.js',
  ...['js/importer.js', 'js/model.js', 'js/util.js', 'js/festivi.js', 'js/calc.js', 'js/turni.js', 'js/crypto.js',
    'vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'vendor/fonts/roboto-400.woff2', 'vendor/fonts/roboto-500.woff2', 'vendor/fonts/roboto-700.woff2'].map(f => W + f)];
// il riconoscimento delle scansioni (../web/vendor/tess, ~11 MB) si scarica la prima volta che serve e poi resta in cache
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSIONE_CACHE).then(c => Promise.all(FILE.map(f => c.add(new Request(f, { cache: 'reload' })))))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('segreteria-ata-') && n !== VERSIONE_CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
    if (res.ok) { const copia = res.clone(); caches.open(VERSIONE_CACHE).then(c => c.put(e.request, copia)); }
    return res;
  }).catch(() => e.request.mode === 'navigate' ? caches.match('index.html') : undefined)));
});
