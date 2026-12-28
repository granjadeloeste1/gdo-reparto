/* CARTEL DE PAGO DEL CHOFER (pedido de Matías, 15-dic-2026): en la tarjeta de cada parada el chofer ve
   bien grande si el cliente ya pagó, o si tiene que cobrar en efectivo, o si dijo transferencia y todavía
   no está confirmada. `pagado` lo pone solo el bot (👍 al comprobante en el grupo de pagos). */
const test = require('node:test');
const assert = require('node:assert');
const { panel } = require('./_panel');

const { GDO } = panel();
const info = (p) => GDO.UI.pagoInfo(p);

test('pagado por transferencia (👍 del grupo de pagos): PAGADO, no se cobra', () => {
  const i = info({ pagado: true, pago: { medio: 'transferencia' }, formaPago: 'Transferencia previo a la entrega', totalEstimado: 45000 });
  assert.strictEqual(i.cls, 'pagado');
  assert.match(i.txt, /PAGADO/);
  assert.match(i.sub, /transferencia/);
  assert.match(i.sub, /No hay que cobrarle/);
});

test('efectivo: COBRAR EN EFECTIVO con el total', () => {
  const i = info({ formaPago: 'Efectivo al momento de la entrega', totalEstimado: 115000 });
  assert.strictEqual(i.cls, 'efectivo');
  assert.match(i.txt, /COBRAR EN EFECTIVO \$115\.000/);
});

test('transferencia sin 👍: avisa que no está confirmada y cuánto cobrar si no pagó', () => {
  const i = info({ formaPago: 'Transferencia previo a la entrega', totalEstimado: 30500 });
  assert.strictEqual(i.cls, 'transf');
  assert.match(i.txt, /SIN CONFIRMAR/);
  assert.match(i.sub, /\$30\.500/);
});

test('sin forma de pago: lo dice, no inventa', () => {
  assert.strictEqual(info({ totalEstimado: 0 }).cls, 'sindato');
});

test('el cartel escapa el texto y lleva la clase de color', () => {
  const h = GDO.UI.pagoBox({ pagado: true });
  assert.match(h, /class="pago-box pagado"/);
  assert.match(h, /PAGADO/);
});

test('con ticket: se cobra el total del ticket, no el estimado (Venta 20444: $113.644)', () => {
  const i = info({ formaPago: 'Efectivo al momento de la entrega', totalEstimado: 108000, totalTicket: 113644, ticketNro: '20444' });
  assert.match(i.txt, /COBRAR EN EFECTIVO \$113\.644/);
  assert.match(i.sub, /ticket N° 20444/);
  const t = info({ formaPago: 'Transferencia previo a la entrega', totalEstimado: 108000, totalTicket: 113644 });
  assert.match(t.sub, /\$113\.644/);
  assert.match(info({ formaPago: 'Efectivo', totalEstimado: 108000 }).sub, /estimado/);
});

/* EFECTIVO PARA RENDIR (28-dic-2026): siempre con el total del ticket de balanza, nunca con el estimado. */
const armar = (peds, progreso) => {
  const { GDO: G, db } = panel();
  peds.forEach((p) => db.pedidos.push(p));
  return { G, r: { pedidoIds: peds.map((p) => p.id), progreso } };
};
const EF = 'Efectivo al momento de la entrega', TR = 'Transferencia previo a la entrega';

test('rendir: suma los tickets de lo entregado en efectivo y nada más', () => {
  const { G, r } = armar([
    { id: 'a', cliente: 'Ana', formaPago: EF, totalEstimado: 100000, totalTicket: 103450 },
    { id: 'b', cliente: 'Beto', formaPago: EF, totalEstimado: 20000, totalTicket: 21300 },
    { id: 'c', cliente: 'Caro', formaPago: TR, totalTicket: 50000 },
    { id: 'd', cliente: 'Dani', formaPago: EF, totalTicket: 70000, pagado: true },
    { id: 'e', cliente: 'Eva', formaPago: EF, totalTicket: 9000 },
    { id: 'f', cliente: 'Fede', formaPago: EF, totalTicket: 8000 },
  ], { a: 'entregado', b: 'entregado', c: 'entregado', d: 'entregado', e: 'no_entregado' });
  assert.strictEqual(G.UI.efectivoRuta(r).total, 124750);
  assert.match(G.UI.efectivoBox(r), /RENDIR \$124\.750/);
});

test('rendir: sin ticket no usa el estimado, lo avisa aparte', () => {
  const { G, r } = armar([{ id: 'a', cliente: 'Ana <b>', formaPago: EF, totalEstimado: 100000 }], { a: 'entregado' });
  const e = G.UI.efectivoRuta(r);
  assert.strictEqual(e.total, 0);
  assert.strictEqual(e.sinTicket.length, 1);
  const h = G.UI.efectivoBox(r);
  assert.match(h, /Sin ticket, no está sumado/);
  assert.ok(!h.includes('100.000') && !h.includes('Ana <b>'));
});

test('rendir: manda lo que marcó el chofer en la puerta', () => {
  const { G, r } = armar([
    { id: 'a', formaPago: TR, totalTicket: 40000, cobro: { medio: 'efectivo' } },
    { id: 'b', formaPago: EF, totalTicket: 30000, cobro: { medio: 'transferencia' } },
    { id: 'c', formaPago: EF, totalTicket: 20000, cobro: { medio: 'no' } },
    { id: 'd', formaPago: '', totalTicket: 10000 },
  ], { a: 'entregado', b: 'entregado', c: 'entregado', d: 'entregado' });
  const e = G.UI.efectivoRuta(r);
  assert.strictEqual(e.total, 40000);
  assert.strictEqual(e.sinDato.length, 1);
  assert.strictEqual(G.UI.efectivoBox({ pedidoIds: [], progreso: {} }), '');
});
