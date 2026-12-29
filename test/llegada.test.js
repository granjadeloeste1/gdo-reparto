/* LA HORA DE LLEGADA sale de dónde está el chofer, y es la MISMA en su celular, en la oficina,
   en el seguimiento del cliente y en el bot. Datos inventados. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { panel, plano } = require('./_panel');

const DEP = { lat: -34.6292, lng: -58.6295 }, MIN = 60000;
const T = new Date('2026-12-29T10:00:00').getTime();
const P = {
  a: { id: 'a', lat: -34.62, lng: -58.62, historia: [] }, b: { id: 'b', lat: -34.61, lng: -58.61, historia: [] },
  c: { id: 'c', lat: -34.60, lng: -58.60, historia: [] }, sin: { id: 'sin', historia: [] },
};
const ruta = (o) => Object.assign({ id: 'r', estado: 'en_curso', origen: DEP, destino: DEP, pedidoIds: ['a', 'b', 'c'], orden: ['a', 'b', 'c'], progreso: {}, demoraDefaultMin: 10, demoraPorId: {} }, o);
const de = (mas = {}) => (id) => mas[id] || P[id];
const min = (ms) => (ms - T) / MIN;
const R = () => panel().GDO.Route;

test('lejos tarda más, cerca menos, y se corren todas las que siguen', () => {
  const r = R(), lejos = r.medir(ruta(), de(), { pos: { lat: -34.66, lng: -58.67, ts: T }, ahora: T }), cerca = r.medir(ruta(), de(), { pos: { lat: -34.625, lng: -58.625, ts: T }, ahora: T });
  assert.ok(lejos.eta.a > cerca.eta.a + 5 * MIN);
  assert.ok(Math.abs((lejos.eta.b - lejos.eta.a) - (cerca.eta.b - cerca.eta.a)) < 5);
  assert.ok(lejos.eta.a < lejos.eta.b && lejos.eta.b < lejos.eta.c && lejos.eta.c < lejos.regreso);
  assert.ok(lejos.regreso > cerca.regreso + 5 * MIN);
});

test('en la puerta: la siguiente cuenta desde que llegó, y si se demora de más corre desde ahora', () => {
  const r = R(), rt = ruta(), viaje = r.haversine(P.a, P.b) / r.VEL_KMH * 60;
  rt.choferPos = r.medir(rt, de(), { pos: { lat: P.a.lat, lng: P.a.lng, ts: T }, ahora: T });
  assert.strictEqual(rt.choferPos.llego, T);
  assert.ok(Math.abs(min(rt.choferPos.eta.b) - (10 + viaje)) < 0.1);
  const a6 = r.medir(rt, de(), { pos: { lat: P.a.lat, lng: P.a.lng, ts: T + 6 * MIN }, ahora: T + 6 * MIN });
  assert.strictEqual(a6.llego, T, 'no se reinicia');
  assert.strictEqual(a6.eta.b, rt.choferPos.eta.b);
  const a25 = r.medir(rt, de(), { pos: { lat: P.a.lat, lng: P.a.lng, ts: T + 25 * MIN }, ahora: T + 25 * MIN });
  assert.ok(Math.abs(min(a25.eta.b) - (25 + viaje)) < 0.1);
});

test('la hora de Google (con tránsito) manda en la próxima y corre a las demás', () => {
  const r = R(), pos = { lat: -34.66, lng: -58.67, ts: T }, base = r.medir(ruta(), de(), { pos, ahora: T });
  const g = r.medir(ruta(), de(), { pos, ahora: T, google: { id: 'a', llega: T + 40 * MIN, ts: T } });
  assert.strictEqual(min(g.eta.a), 40);
  assert.ok(Math.abs((g.eta.b - g.eta.a) - (base.eta.b - base.eta.a)) < 5);
  assert.strictEqual(r.medir(ruta(), de(), { pos, ahora: T, google: { id: 'b', llega: T + 40 * MIN, ts: T } }).eta.a, base.eta.a, 'la de otra parada no sirve');
});

test('al marcar la entrega cuenta hacia la que sigue, aunque el GPS haya quedado viejo', () => {
  const r = R(), rt = ruta({ progreso: { a: 'entregado' }, choferPos: { lat: DEP.lat, lng: DEP.lng, ts: T - 9 * MIN } });
  const m = r.medir(rt, de({ a: { ...P.a, historia: [{ ts: T, est: 'entregado' }] } }), { ahora: T });
  assert.strictEqual(m.prox, 'b'); assert.strictEqual(m.eta.a, undefined);
  assert.ok(Math.abs(min(m.eta.b) - r.haversine(P.a, P.b) / r.VEL_KMH * 60) < 0.1);
});

test('la salteada queda para el final y una sin ubicar no rompe nada', () => {
  const r = R(), m = r.medir(ruta({ pedidoIds: ['a', 'b', 'c', 'sin'], orden: ['a', 'b', 'c', 'sin'], progreso: { a: 'salteado' } }), de(), { ahora: T });
  assert.strictEqual(m.prox, 'b');
  assert.ok(m.eta.b < m.eta.c && m.eta.c < m.eta.sin && m.eta.sin < m.eta.a);
  assert.ok(Number.isFinite(m.regreso));
});

test('sin GPS nunca sale una hora que ya pasó, y se corren todas parejo', () => {
  const r = R(), rt = ruta(); rt.choferPos = r.medir(rt, de(), { ahora: T });
  assert.strictEqual(rt.choferPos.lat, null);
  const antes = r.llegadas(rt, T), dsp = r.llegadas(rt, T + 60 * MIN);
  assert.strictEqual(dsp.gps, null);
  assert.strictEqual(dsp.eta.a, 11 * 60);
  assert.ok(Math.abs((dsp.eta.b - dsp.eta.a) - (antes.eta.b - antes.eta.a)) <= 1);
  assert.strictEqual(r.llegadas(rt, T + 200 * MIN), null, 'cuenta muy vieja: no se muestra');
  assert.strictEqual(r.llegadas({ ...rt, estado: 'asignada' }, T), null, 'todavía no salió: vale el plan');
});

test('si la oficina suma o mueve paradas, la cuenta se rehace', () => {
  const r = R(), rt = ruta(); rt.choferPos = r.medir(rt, de(), { ahora: T });
  assert.ok(r.alDia(rt));
  assert.ok(!r.alDia({ ...rt, orden: ['b', 'a', 'c'] }));
  assert.ok(!r.alDia({ ...rt, orden: ['a', 'b', 'c', 'sin'] }));
  assert.ok(!r.alDia(ruta()));
});

test('cliente: la página de seguimiento muestra la misma hora que el chofer', { skip: !fs.existsSync(__dirname + '/../../gdo-tienda/seguir.html') }, () => {
  const h = fs.readFileSync(__dirname + '/../../gdo-tienda/seguir.html', 'utf8').replace(/\r\n/g, '\n');
  const fn = h.slice(h.indexOf('function calcularEta('), h.indexOf('var STEPS'));
  const r = R(), rt = ruta(); rt.choferPos = r.medir(rt, de(), { pos: { lat: -34.66, lng: -58.67, ts: T }, ahora: T });
  for (const m of [0, 45]) {
    const D = class extends Date { constructor(...a) { if (a.length) super(...a); else super(T + m * MIN); } static now() { return T + m * MIN; } };
    const calc = new Function('Date', 'haversine', 'VEL_KMH', fn + '; return calcularEta;')(D, r.haversine, 24);
    for (const id of ['a', 'b', 'c']) assert.strictEqual(calc({ ...rt, _eta: rt.choferPos.eta }, id).eta, r.llegadas(rt, T + m * MIN).eta[id]);
  }
});

test('la copia pública lleva la hora y ningún id de pedido', () => {
  const src = fs.readFileSync(__dirname + '/../js/data.js', 'utf8');
  assert.match(src, /const cp = r\.estado !== 'finalizada'[\s\S]{0,120}\{ lat: Number\(r\.choferPos\.lat\), lng: Number\(r\.choferPos\.lng\), ts:/);
  assert.match(src, /eta: r\.estado !== 'finalizada'/);
});
