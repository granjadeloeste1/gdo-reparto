/* ====== GDO Reparto — Service Worker ======
   Con internet siempre trae lo último publicado. Sin señal (o si la red no contesta en 4 segundos)
   abre con lo guardado en el celular, así el chofer puede seguir el reparto (29-dic-2026).
   · Archivos propios: se guardan TODOS JUNTOS al instalar cada versión y no se mezclan con otra: si una
     pantalla abrió con lo guardado, todo lo demás de esa pantalla también sale de lo guardado.
   · Programas de afuera (base de datos, mapa, letras): tienen la versión en la dirección y no cambian;
     se guardan una vez y se usan siempre de ahí. Antes no se guardaban: sin señal, Rutas abría sin la base.
   · Los DATOS (pedidos, rutas) no pasan por acá: los guarda y los manda Firestore.
   Subí CACHE de versión en cada publicación. */
const CACHE = 'gdo-reparto-v249';
const AFUERA = 'gdo-afuera-1';
const CORE = [
  './',
  'index.html',
  'css/styles.css',
  'js/config.js',
  'js/firebase.js', 'js/data.js', 'js/notify.js', 'js/ui.js',
  'js/route.js', 'js/geo.js', 'js/extras.js', 'js/lista.js', 'js/precios.js', 'js/crm.js', 'js/descuentos.js', 'js/referidos.js', 'js/app.js',
  'js/views/login.js', 'js/views/admin.js', 'js/views/admin-pedido.js', 'js/views/admin-acciones.js', 'js/views/admin-importar.js', 'js/views/admin-usuarios.js', 'js/views/rutas.js', 'js/views/ruta-estado.js', 'js/views/repartidor.js', 'js/views/club.js', 'js/views/clientes.js', 'js/views/metricas.js', 'js/views/produccion.js', 'js/views/descuentos.js', 'js/views/promos.js', 'js/views/precios.js', 'js/views/vendedores.js',
  'assets/logo-horizontal-color.svg', 'assets/logo-horizontal-blanco.svg',
  'assets/isotipo-color.svg', 'assets/icon-app.svg',
  'manifest.webmanifest',
];
// Los mismos que pide index.html (lo revisa test/sin-senal.test.js).
const DE_AFUERA = [
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Zilla+Slab:wght@500;600;700&display=swap',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
  'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check-compat.js',
];
const esDeAfuera = (u) => DE_AFUERA.includes(u.href) || u.origin === 'https://fonts.gstatic.com';
const ESPERA_MS = 4000;

const guardarAfuera = (dir) => fetch(new Request(dir, { mode: 'cors', credentials: 'omit' })).then((r) => {
  if (!r.ok) throw new Error('afuera ' + r.status);
  const copia = r.clone();
  return caches.open(AFUERA).then((c) => c.put(dir, copia)).catch(() => {}).then(() => r);
});

self.addEventListener('install', (e) => {
  // Si no baja completa, no se instala y sigue la versión anterior entera (se reintenta sola).
  e.waitUntil(Promise.all([
    caches.open(CACHE).then((c) => c.addAll(CORE.map((f) => new Request(f, { cache: 'reload' })))),
    caches.open(AFUERA).then((c) => Promise.all(DE_AFUERA.map((d) => c.match(d).then((ya) => ya || guardarAfuera(d)).catch(() => {})))),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== AFUERA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const deLoGuardado = (req) => caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true }));
const dormir = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
const pantallasSinRed = new Set();   // pantallas que abrieron con lo guardado

async function propio(e) {
  const req = e.request, abrir = req.mode === 'navigate';
  // 'reload' saltea la caché HTTP del navegador: con internet SIEMPRE baja lo último publicado.
  const red = () => fetch(req, { cache: 'reload' });
  const guardado = abrir ? await deLoGuardado('index.html') : await deLoGuardado(req);
  if (!guardado) return red();
  if (!abrir && e.clientId && pantallasSinRed.has(e.clientId)) return guardado;
  const intento = red().catch(() => null);
  const res = await Promise.race([intento, dormir(ESPERA_MS)]);
  if (res && (res.ok || !abrir)) return res;
  if (abrir && e.resultingClientId) { pantallasSinRed.add(e.resultingClientId); if (pantallasSinRed.size > 50) pantallasSinRed.delete(pantallasSinRed.values().next().value); }
  return guardado;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) { e.respondWith(propio(e)); return; }
  if (esDeAfuera(url)) e.respondWith(caches.open(AFUERA).then((c) => c.match(req.url)).then((r) => r || guardarAfuera(req.url)));
  // Lo demás (datos, mapas de Google, dibujo del mapa) va directo a la red.
});
