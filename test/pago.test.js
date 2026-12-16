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
