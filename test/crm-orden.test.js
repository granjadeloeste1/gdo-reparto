/* ORDEN DE LA AGENDA DEL CRM (pedido de Matías, 21-dic-2026): primero los que todavía no se
   contactaron, y entre ellos el que compró antes. Los recordatorios puestos a mano siguen arriba. */
const test = require('node:test');
const assert = require('node:assert');
const { panel } = require('./_panel');

const { GDO } = panel();
const DIA = 86400000;
const hace = (d) => Date.now() - d * DIA;
// Ficha mínima de un cliente que compró UNA vez hace `dias` (cae en "Compró una sola vez").
const ficha = (id, dias, extra) => Object.assign({
  id, nombre: 'Cliente ' + id, telefono: '1100000000', nCompras: 1, diasDesde: dias, ultima: hace(dias), primera: hace(dias),
  total: 0, productos: [], habituales: [], _compras: [], contactos: [], snooze: {},
}, extra || {});
const orden = (fs) => Array.from(GDO.CRM.agenda(fs), (s) => s.clienteId);

test('sin contactar va antes que contactado, y entre ellos el que compró antes', () => {
  const fs = [
    ficha('nuevo', 20),
    ficha('viejo', 60),
    ficha('yaEscrito', 80, { ultimoContactoTs: hace(5) }),
    ficha('medio', 40),
  ];
  assert.deepStrictEqual(orden(fs), ['viejo', 'medio', 'nuevo', 'yaEscrito']);
});

test('un contacto ANTERIOR a la última compra no cuenta: sigue como sin contactar', () => {
  const fs = [ficha('a', 30), ficha('b', 50, { ultimoContactoTs: hace(70) })];
  assert.deepStrictEqual(orden(fs), ['b', 'a']);
});

test('el que más plata deja ya no pasa adelante del que compró antes', () => {
  const fs = [ficha('grande', 20, { total: 900000 }), ficha('chico', 60, { total: 1000 })];
  assert.deepStrictEqual(orden(fs), ['chico', 'grande']);
});

test('el recordatorio puesto a mano sigue primero', () => {
  const fs = [ficha('viejo', 60), ficha('rec', 15, { ultimoContactoTs: hace(1), recordatorio: { fecha: '2020-01-01', motivo: 'Llamar' } })];
  assert.strictEqual(orden(fs)[0], 'rec');
});

test('pestaña Primeras compras: sin contactar primero, y el que recibió antes arriba del último entregado', () => {
  const nueva = (id, dias, extra) => ficha(id, dias, Object.assign({ _compras: [{ ts: hace(dias), p: { modalidad: 'envio' } }], enCurso: [] }, extra || {}));
  const fs = [
    nueva('ayerNo', 3),
    nueva('haceDiez', 10),
    nueva('yaEscrito', 12, { contactos: [{ ts: hace(1), resultado: 'enviado' }] }),
    nueva('haceSeis', 6),
  ];
  assert.deepStrictEqual(Array.from(GDO.CRM.primerasCompras(fs), (x) => x.ficha.id), ['haceDiez', 'haceSeis', 'ayerNo', 'yaEscrito']);
});

test('la flechita da vuelta el orden: primero el último que compró', () => {
  const fs = [ficha('nuevo', 20), ficha('viejo', 60), ficha('medio', 40)];
  GDO.CRM.setOrden('nuevo');
  assert.deepStrictEqual(orden(fs), ['nuevo', 'medio', 'viejo']);
  GDO.CRM.setOrden('viejo');
  assert.deepStrictEqual(orden(fs), ['viejo', 'medio', 'nuevo']);
});

test('al escribirle a un cliente nuevo deja de estar "para preguntar" (el contador de la pestaña baja)', () => {
  const nueva = (id, dias, extra) => ficha(id, dias, Object.assign({ _compras: [{ ts: hace(dias), p: { modalidad: 'envio' } }], enCurso: [] }, extra || {}));
  const pend = (fs) => GDO.CRM.primerasCompras(fs).filter((x) => x.seg.estado === 'toca').length;
  assert.strictEqual(pend([nueva('a', 5), nueva('b', 15)]), 2);
  assert.strictEqual(pend([nueva('a', 5), nueva('b', 15, { contactos: [{ ts: hace(0), resultado: 'enviado' }] })]), 1);
});
