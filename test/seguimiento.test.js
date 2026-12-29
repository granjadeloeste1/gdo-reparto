/* SEGUIMIENTO DE CHOFERES: qué falta (con hora), qué se entregó y qué rutas se ven. Datos inventados. */
const test = require('node:test');
const assert = require('node:assert');
const { panel, plano } = require('./_panel');

const T = new Date('2026-12-29T10:00:00').getTime(), MIN = 60000, HOY = '2026-12-29';
const armar = () => {
  const p = panel({ ahora: T, extra: ['js/views/rutas.js', 'js/views/seguimiento.js'] });
  ['a', 'b', 'c', 'd', 'e'].forEach((id) => p.db.pedidos.push({ id, cliente: 'Cliente ' + id, historia: [] }));
  const ped = (id) => p.GDO.Store.pedido(id);
  ped('a').historia.push({ est: 'entregado', ts: T - 40 * MIN });
  ped('b').historia.push({ est: 'entregado', ts: T - 10 * MIN });
  ped('e').historia.push({ est: 'no_entregado', ts: T - 5 * MIN, detalle: 'No había nadie' });
  return p;
};
const ruta = (o) => Object.assign({ id: 'r', nombre: 'Ruta', fecha: HOY, estado: 'en_curso', repartidorId: 'nadie', pedidoIds: ['a', 'b', 'c', 'd', 'e'], orden: ['a', 'b', 'c', 'd', 'e'],
  progreso: { a: 'entregado', b: 'entregado', c: 'salteado', e: 'no_entregado' } }, o);

test('separa lo que falta de lo hecho, y lo salteado queda para el final con su hora', () => {
  const { GDO } = armar(), S = GDO.Views.seguimiento;
  const r = ruta({ choferPos: { lat: 1, lng: 1, ts: T, medido: T, eta: { d: T + 12 * MIN, c: T + 40 * MIN }, regreso: T + 60 * MIN } });
  const s = plano(S.resumen(r, T));
  assert.deepStrictEqual(s.falta.map((x) => [x.id, x.num, x.eta]), [['d', 4, 612], ['c', 3, 640]]);
  assert.deepStrictEqual(s.entregados.map((x) => x.id), ['b', 'a'], 'el último entregado, arriba');
  assert.deepStrictEqual(s.noEntregados.map((x) => x.id), ['e']);
  assert.strictEqual(s.regreso, 660);
  assert.strictEqual(s.total, 5);
});

test('sin salir no inventa horas; un pedido borrado no rompe la pantalla', () => {
  const { GDO } = armar(), S = GDO.Views.seguimiento;
  const s = plano(S.resumen(ruta({ estado: 'asignada', progreso: {}, orden: ['a', 'zz'] }), T));
  assert.deepStrictEqual(s.falta.map((x) => x.eta), [null, null]);
  assert.strictEqual(s.falta[1].p.cliente, 'Pedido borrado');
  assert.strictEqual(s.enCalle, false);
});

test('rutas que se ven: en la calle primero, después por salir y las terminadas hoy', () => {
  const { GDO, db } = armar(), S = GDO.Views.seguimiento;
  [['fin', 'finalizada', HOY], ['ayer', 'finalizada', '2026-12-28'], ['asig', 'asignada', HOY], ['manana', 'asignada', '2026-12-30'], ['borr', 'borrador', HOY], ['calle', 'en_curso', HOY]]
    .forEach(([id, estado, fecha]) => db.rutas.push(ruta({ id, nombre: id, estado, fecha })));
  assert.deepStrictEqual(plano(S.rutasDelDia(HOY)).map((r) => r.id), ['calle', 'asig', 'fin']);
});

test('el pago: en lo entregado cómo pagó, en lo pendiente si está pago o qué cobrar', () => {
  const f = armar().GDO.Views.seguimiento.pagoDe;
  assert.strictEqual(f({ formaPago: 'Transferencia previo a la entrega' }, '').txt, '💳 TRANSFERENCIA · SIN CONFIRMAR');
  assert.strictEqual(f({ formaPago: 'Transferencia', pagado: true }, '').txt, '✅ PAGADO');
  assert.strictEqual(f({ formaPago: 'Efectivo', totalTicket: 25500 }, 'salteado').txt, '💵 COBRAR EN EFECTIVO $25.500');
  assert.strictEqual(f({}, '').txt, '❔ FORMA DE PAGO SIN DATO');
  assert.strictEqual(f({ cobro: { medio: 'efectivo' }, totalTicket: 25500 }, 'entregado').txt, '💵 Pagó en efectivo $25.500');
  assert.strictEqual(f({ cobro: { medio: 'transferencia' } }, 'entregado').txt, '💳 Transferencia · sin confirmar');
  assert.strictEqual(f({ cobro: { medio: 'transferencia' }, pagado: true }, 'entregado').txt, '✅ PAGADO · transferencia');
  assert.strictEqual(f({ cobro: { medio: 'no' }, formaPago: 'Efectivo' }, 'entregado').txt, '⚠️ NO PAGÓ');
  assert.strictEqual(f({}, 'entregado').txt, '❔ No dice cómo pagó');
});
