/* EL CHOFER SIGUE SIN SEÑAL: lo que marca queda guardado, se cuenta, se manda solo al volver, y no pisa
   lo que la oficina cambió mientras tanto. Base de mentira y datos inventados. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { panel, plano, RAIZ } = require('./_panel');

const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const pausa = (ms = 20) => new Promise((r) => setTimeout(r, ms));

// Base que anota cada escritura y no la confirma hasta que "vuelve la señal".
function conBase(rol = 'repartidor') {
  const x = panel(), { GDO, w, db } = x, cola = [];
  const anotar = (tipo, coll, id, datos, op) => { let ok, no; const pr = new Promise((a, b) => { ok = a; no = b; }); cola.push({ tipo, coll, id, datos: plano(datos === undefined ? null : datos), op, ok, no }); return pr; };
  w.firebase = { firestore: { FieldValue: { delete: () => 'BORRAR' } } };
  GDO.FB = { enabled: true, db: { collection: (c) => ({ doc: (id) => ({
    set: (d, op) => anotar('set', c, id, d, op), update: (d) => anotar('update', c, id, d), delete: () => anotar('delete', c, id) }) }) } };
  const carteles = []; GDO.UI.avisoSenal = (e) => carteles.push(e && plano(e));
  db.session = { userId: 'u_chof1', rolActivo: rol };
  db.pedidos.push({ id: 'p1', cliente: 'Uno', estado: 'en_ruta', rutaId: 'r1', totalTicket: 100, direccion: 'Vieja 1', historia: [], puntos: 5, lat: 1, lng: 1 });
  db.rutas.push({ id: 'r1', nombre: 'R', estado: 'en_curso', pedidoIds: ['p1', 'p2'], orden: ['p1', 'p2'], progreso: {}, coords: { p1: { lat: 1, lng: 1 } }, origen: { lat: 1, lng: 1 } });
  return Object.assign(x, { cola, carteles, de: (c) => cola.filter((e) => e.coll === c) });
}

test('marcar una entrega manda solo lo del chofer, no el total ni la dirección ni los puntos', () => {
  const { GDO, db, de } = conBase(), p = db.pedidos[0], r = db.rutas[0];
  p.estado = 'entregado'; p.cobro = { medio: 'efectivo' }; r.progreso.p1 = 'entregado';
  GDO.Store.avanceRuta(r, { parada: 'p1' }); GDO.Store.upsertPedido(p);
  assert.deepStrictEqual(de('pedidos').map((e) => [e.datos, e.op.merge]), [[{ id: 'p1', estado: 'entregado', historia: [], cobro: { medio: 'efectivo' } }, true]]);
  assert.deepStrictEqual(de('rutas').map((e) => [e.tipo, e.datos]), [['update', { 'progreso.p1': 'entregado' }]]);
});

test('si el pedido se refrescó con el comprobante abierto, tampoco pisa lo de la oficina', () => {
  const { GDO, db, de } = conBase(), viejo = Object.assign({}, db.pedidos[0]);
  db.pedidos[0].totalTicket = 250; db.pedidos[0].direccion = 'Nueva 2';
  viejo.estado = 'entregado';
  GDO.Store.upsertPedido(viejo);
  const d = de('pedidos')[0].datos;
  assert.strictEqual(d.estado, 'entregado');
  assert.ok(!('totalTicket' in d) && !('direccion' in d));
});

test('reabrir borra la marca de esa parada y no toca las otras', () => {
  const { GDO, db, de } = conBase(), r = db.rutas[0];
  GDO.Store.avanceRuta(r, { parada: 'p1' });
  assert.deepStrictEqual(de('rutas')[0].datos, { 'progreso.p1': 'BORRAR' });
});

test('cuenta los pedidos por mandar y los descuenta cuando se mandan', async () => {
  const { GDO, w, db, cola, carteles } = conBase(), p = db.pedidos[0];
  w.navigator.onLine = false;
  p.estado = 'entregado'; GDO.Store.upsertPedido(p); GDO.Store.upsertPedido(p);
  assert.strictEqual(GDO.Store.porMandar(), 1);          // el mismo pedido cuenta una vez
  assert.deepStrictEqual(carteles.at(-1), { sin: true, faltan: 1 });
  assert.strictEqual(w.localStorage.getItem('gdo_por_mandar'), '["p1"]');
  w.navigator.onLine = true; cola.forEach((e) => e.ok()); await pausa();
  assert.strictEqual(GDO.Store.porMandar(), 0);
  assert.deepStrictEqual(carteles.at(-1), { sin: false, faltan: 0 });
  assert.strictEqual(w.localStorage.getItem('gdo_por_mandar'), null);
});

test('la posición no se amontona sin señal: al volver sale solo la última', async () => {
  const { GDO, de } = conBase();
  for (let i = 1; i <= 10; i++) GDO.Store.setChoferPos('r1', { lat: i, lng: i, ts: i });
  assert.strictEqual(de('rutas').length, 1);
  de('rutas')[0].ok(); await pausa();
  assert.deepStrictEqual(de('rutas').map((e) => e.datos.choferPos.lat), [1, 10]);
});

test('terminada la ruta, la posición del chofer no vuelve a publicarse después', async () => {
  const { GDO, db, de } = conBase(), r = db.rutas[0];
  for (let i = 1; i <= 3; i++) { GDO.Store.setChoferPos('r1', { lat: i, lng: i, ts: i }); await pausa(); }
  r.estado = 'finalizada'; GDO.Store.avanceRuta(r, { estado: true }); await pausa();
  de('seguimiento').concat(de('rutas')).forEach((e) => e.ok()); await pausa();
  const ult = de('seguimiento').at(-1).datos;
  assert.strictEqual(ult.estado, 'finalizada'); assert.strictEqual(ult.choferPos, null);
});

test('la oficina no ve el cartel del chofer y guarda como siempre', () => {
  const { GDO, w, db, de, carteles } = conBase('admin');
  w.navigator.onLine = false;
  GDO.Store.upsertPedido({ id: 'p1', totalTicket: 300 });
  assert.deepStrictEqual(de('pedidos')[0].datos, { id: 'p1', totalTicket: 300 });
  assert.strictEqual(GDO.Store.porMandar(), 0);
  assert.ok(carteles.every((c) => c === null));
  assert.strictEqual(db.pedidos[0].totalTicket, 300);
});

test('todo lo de afuera que pide index.html queda guardado en el celular', () => {
  const sw = leer('sw.js');
  const pide = [...leer('index.html').matchAll(/(?:src|rel="stylesheet" href|href)="(https:[^"]+)"/g)].map((m) => m[1]).filter((u) => new URL(u).pathname !== '/');
  assert.ok(pide.length >= 8);
  assert.deepStrictEqual(pide.filter((u) => !sw.includes("'" + u + "'")), []);
});
