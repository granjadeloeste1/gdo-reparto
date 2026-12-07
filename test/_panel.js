/* Corredor de pruebas de Rutas.
   El panel son archivos de navegador (cuelgan todo de window.GDO). Acá se cargan TAL CUAL están
   publicados, dentro de una "ventana" de mentira, aislada: sin internet, sin Firebase y sin tocar
   ningún pedido real. Cada prueba arma su propio panel vacío con panel().

   Cómo se corren:  npm test   (o:  node --test test/)
   No hay nada que instalar: usa solo Node. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '..');
// El mismo orden que index.html (sin Firebase, sin las vistas que dibujan pantalla).
const BASE = ['js/data.js', 'js/ui.js', 'js/route.js', 'js/geo.js', 'js/lista.js', 'js/crm.js', 'js/descuentos.js'];

function almacen(inicial) {
  const m = new Map(Object.entries(inicial || {}));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    _m: m,
  };
}
// Un elemento de pantalla que acepta cualquier cosa y no hace nada.
function nodo() {
  const n = {
    style: {}, dataset: {}, children: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild: (x) => x, removeChild() {}, remove() {}, setAttribute() {}, getAttribute: () => null,
    addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    contains: () => false, focus() {}, click() {}, insertAdjacentHTML() {},
  };
  let texto = '';
  // esc() del panel escapa con textContent → innerHTML: acá se hace lo mismo a mano.
  Object.defineProperty(n, 'textContent', { get: () => texto, set: (v) => { texto = String(v == null ? '' : v); } });
  Object.defineProperty(n, 'innerHTML', {
    get: () => texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    set: (v) => { texto = String(v == null ? '' : v); },
  });
  return n;
}

/* Arma un panel nuevo.
   listas: { mayorista: <lo que devuelve la hoja>, minorista: <ídem> } — queda como "copia guardada",
           igual que cuando el panel ya bajó la lista ese día.
   extra:  más archivos para cargar después de la base (por ejemplo la vista de producción). */
function panel({ listas = {}, extra = [], ahora } = {}) {
  const guardado = {};
  if (listas.mayorista) guardado.gdo_lista_cache_v2 = JSON.stringify({ ts: Date.now(), data: listas.mayorista });
  if (listas.minorista) guardado.gdo_lista_cache_v2_min = JSON.stringify({ ts: Date.now(), data: listas.minorista });
  const w = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, URL, URLSearchParams, AbortController,
    TextEncoder, TextDecoder, Intl, JSON, Math, Promise,
    localStorage: almacen(guardado), sessionStorage: almacen(),
    location: { hash: '', href: 'https://rutas.granjadeloeste.com/', hostname: 'rutas.granjadeloeste.com', search: '', origin: 'https://rutas.granjadeloeste.com', protocol: 'https:' },
    navigator: { userAgent: 'pruebas', onLine: true, language: 'es-AR' },
    crypto: require('crypto').webcrypto,
    // Sin internet: lo que pida la red falla al instante, como un celular sin señal.
    fetch: () => Promise.reject(new Error('las pruebas no salen a internet')),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    alert() {}, confirm: () => true, prompt: () => null,
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
  };
  w.document = {
    createElement: () => nodo(), createTextNode: () => nodo(), getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
    body: nodo(), head: nodo(), documentElement: nodo(), visibilityState: 'visible', cookie: '',
  };
  w.window = w; w.self = w; w.globalThis = w;
  if (ahora) {
    // Reloj fijo, para las reglas que dependen del día y la hora.
    const fijo = new Date(ahora).getTime();
    const D = class extends Date { constructor(...a) { if (a.length) super(...a); else super(fijo); } static now() { return fijo; } };
    w.Date = D;
  }
  vm.createContext(w);
  BASE.concat(extra).forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(RAIZ, f), 'utf8'), w, { filename: f });
  });
  const GDO = w.GDO;
  // Panel vacío: sin los pedidos y rutas de muestra.
  const db = GDO.Store.raw();
  db.pedidos.length = 0; db.rutas.length = 0;
  // Las listas quedan "ya bajadas", como cuando la pantalla terminó de cargar.
  GDO.Lista.opciones('mayorista'); GDO.Lista.opciones('minorista');
  return { GDO, w, db };
}

// La lista de precios de ejemplo: una copia de la hoja real del 6-dic-2026 (test/ejemplos).
// Los precios de las pruebas salen de ahí; si cambia la hoja de verdad, las pruebas no se enteran.
const LISTAS = {
  get mayorista() { return JSON.parse(fs.readFileSync(path.join(__dirname, 'ejemplos', 'lista-mayorista.json'), 'utf8')); },
  get minorista() { return JSON.parse(fs.readFileSync(path.join(__dirname, 'ejemplos', 'lista-minorista.json'), 'utf8')); },
};
const panelConLista = (o) => panel(Object.assign({ listas: { mayorista: LISTAS.mayorista, minorista: LISTAS.minorista } }, o || {}));

// Los objetos que salen del panel son de "otra ventana": para compararlos se pasan a datos simples.
const plano = (x) => JSON.parse(JSON.stringify(x));

module.exports = { panel, panelConLista, plano, RAIZ };
