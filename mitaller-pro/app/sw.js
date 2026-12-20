/* Funciona sin internet. Sirve la copia guardada y la renueva para la próxima vez. */
const CACHE = 'taller-v11';
const FILES = ['./', 'index.html', 'css/app.css', 'js/config.js', 'js/sync.js', 'js/licencia.js', 'js/calc.js', 'js/db.js', 'js/plantillas.js', 'js/core.js', 'js/equipos.js', 'js/gestion.js', 'js/app.js',
  'manifest.webmanifest', 'fonts/titulos.woff2', 'fonts/texto.woff2', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
