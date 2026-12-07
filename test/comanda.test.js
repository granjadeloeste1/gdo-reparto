/* LA COMANDA: lo que hay que preparar, sumado entre todos los pedidos del día.
   Si esto suma mal, el local prepara de más o de menos. */
const test = require('node:test');
const assert = require('node:assert');
const { panelConLista, plano } = require('./_panel');

const { GDO } = panelConLista({ extra: ['js/views/produccion.js'] });
const L = GDO.Lista, C = GDO._comanda;
const op = (re) => { const o = L.opciones('mayorista').find((x) => re.test(x.nombre)); assert.ok(o, 'no está en la lista de ejemplo: ' + re); return o; };
const r = (re, cant, mas) => Object.assign(L.renglon(op(re), cant), mas || {});
const comanda = (pedidos) => plano(C.consolidar(pedidos));
const fila = (com, nombre, frac) => {
  const f = com.filter((x) => x.nombre === nombre && (frac === undefined || x.frac === frac));
  assert.strictEqual(f.length, 1, 'esperaba una sola fila de ' + nombre + (frac !== undefined ? ' / ' + frac : '') + ' y hay ' + f.length);
  return f[0];
};

test('el mismo producto de varios pedidos se suma en una sola fila', () => {
  const com = comanda([
    { lista: 'mayorista', items: [r(/^SUPREMAS$/, 10), r(/POLLO FRESCO DON EDGARDO/, 2)] },
    { lista: 'mayorista', items: [r(/^SUPREMAS$/, 5), r(/POLLO FRESCO DON EDGARDO/, 1)] },
  ]);
  assert.strictEqual(com.length, 2);
  const sup = fila(com, 'SUPREMAS');
  assert.strictEqual(sup.total, 15); assert.strictEqual(sup.totUni, 'kg'); assert.strictEqual(sup.pedidos, 2); assert.strictEqual(sup.kg, 15);
  const pollo = fila(com, 'POLLO FRESCO DON EDGARDO (MADERA)');
  assert.strictEqual(pollo.total, 3); assert.strictEqual(pollo.totUni, 'cajón'); assert.strictEqual(pollo.cant, 3);
});

test('no se mezclan unidades: cajas y paquetes del mismo producto van en filas separadas', () => {
  const com = comanda([
    { lista: 'mayorista', items: [r(/^PAPA BASTON TRADICIONAL \(MCCAIN\) · /, 2)] },   // 2 paquetes de 2,5 kg
    { lista: 'mayorista', items: [r(/^PAPA BASTON TRADICIONAL \(MCCAIN\) X 15/, 1)] }, // 1 caja de 15 kg
  ]);
  const nombre = 'PAPA BASTON TRADICIONAL (MCCAIN) X 15 KG (6 X 2,5 KG)';
  const paq = fila(com, nombre, 'paquete'), caja = fila(com, nombre, 'caja');
  assert.deepStrictEqual([paq.total, paq.totUni, paq.cant], [5, 'kg', 2]);
  assert.deepStrictEqual([caja.total, caja.totUni, caja.cant], [15, 'kg', 1]);
});

test('la pieza suelta es una pieza: 3 bondiolas son 9 kg en 3 piezas, no 3 cajas', () => {
  const com = comanda([{ lista: 'mayorista', items: [r(/^BONDIOLA IMPORTADA · PIEZA/, 3)] }]);
  const b = fila(com, 'BONDIOLA IMPORTADA');
  assert.deepStrictEqual([b.total, b.totUni, b.frac, b.cant], [9, 'kg', 'pieza de 3 kg', 3]);
  assert.strictEqual(b.cat, 'BONDIOLA CONGELADA');
});

test('la caja con el peso en el nombre: total en kilos y cantidad de cajas', () => {
  const com = comanda([
    { lista: 'mayorista', items: [r(/^SUPREMA CONGELADA BELLO/, 2)] },
    // La página de la suprema guarda "(1 caja)" pegado al nombre: es el mismo producto.
    { lista: 'minorista', items: [{ producto: 'SUPREMA CONGELADA BELLO - IQF X 10 KG (1 caja)', cantidad: 1, unidad: 'unidad', precio: 80000 }] },
  ]);
  const filas = com.filter((f) => f.nombre === 'SUPREMA CONGELADA BELLO - IQF X 10 KG');
  assert.strictEqual(filas.length, com.length);                       // un solo producto
  assert.strictEqual(filas.reduce((a, f) => a + f.total, 0), 30);     // 30 kg
  assert.strictEqual(filas.reduce((a, f) => a + f.cant, 0), 3);       // 3 cajas
  assert.ok(filas.every((f) => f.totUni === 'kg' && f.fk === 10));
});

/* PENDIENTE (encontrado al armar estas pruebas, 6-dic-2026): hoy esas 3 cajas salen en DOS renglones
   — "caja de 10 kg × 2" (pedido cargado en el panel, que guarda los kilos) y "caja × 1" (pedido de la
   página, que no los guarda). Es el mismo producto y la misma caja: debería ser un renglón de 3.
   Queda marcada "por hacer" hasta que Matías diga si se corrige. */
test('la misma caja pedida por el panel y por la página sale en UN renglón', { todo: 'hoy salen dos renglones' }, () => {
  const com = comanda([
    { lista: 'mayorista', items: [r(/^SUPREMA CONGELADA BELLO/, 2)] },
    { lista: 'minorista', items: [{ producto: 'SUPREMA CONGELADA BELLO - IQF X 10 KG (1 caja)', cantidad: 1, unidad: 'unidad', precio: 80000 }] },
  ]);
  assert.strictEqual(com.length, 1);
});

test('minorista: los kilos se arman con las bolsas de la lista (7 kg de milanesa = una de 5 y una de 2)', () => {
  const p = { lista: 'minorista', items: [{ producto: 'MILANESAS DE POLLO (Suprema)', cantidad: 7, unidad: 'kg', precio: 7000 }] };
  assert.deepStrictEqual(plano(C.partesLista(p.items[0], p)), [
    { total: 5, totUni: 'kg', frac: '5 kg', fk: 5, cant: 1 },
    { total: 2, totUni: 'kg', frac: '2 kg', fk: 2, cant: 1 },
  ]);
  const com = comanda([p, p]);
  assert.strictEqual(fila(com, 'MILANESAS DE POLLO (Suprema)', '5 kg').cant, 2);
  assert.strictEqual(fila(com, 'MILANESAS DE POLLO (Suprema)', '2 kg').cant, 2);
  // El mismo pedido en la mayorista va a granel: ahí 5 y 20 kg son escalones de precio, no bolsas.
  const may = { lista: 'mayorista', items: p.items };
  assert.deepStrictEqual(plano(C.partesLista(may.items[0], may)), [{ total: 7, totUni: 'kg', frac: '', fk: 0, cant: null }]);
});

test('un producto de la minorista y el mismo de la mayorista son el mismo producto en la comanda', () => {
  const com = comanda([
    { lista: 'mayorista', items: [r(/^SUPREMAS$/, 10)] },
    { lista: 'minorista', items: [{ producto: 'Suprema', cantidad: 3, unidad: 'kg', precio: 10300 }] },
  ]);
  assert.ok(com.every((f) => f.nombre === 'SUPREMAS'));
  assert.strictEqual(com.reduce((a, f) => a + f.total, 0), 13);
  assert.strictEqual(fila(com, 'SUPREMAS', '').total, 10);       // a granel, mayorista
  assert.strictEqual(fila(com, 'SUPREMAS', '3 kg').cant, 1);    // una bolsa de 3 kg, minorista
});

test('los cortes se suman por corte, y las aclaraciones llegan con su cantidad', () => {
  const com = comanda([
    { lista: 'mayorista', items: [r(/^SUPREMAS$/, 5, { preparacion: 'En cubos' })] },
    { lista: 'mayorista', items: [r(/^SUPREMAS$/, 3, { preparacion: 'En cubos' }), r(/^SUPREMAS$/, 4, { preparacion: 'Fileteada para milanesa', nota: 'bien finita' })] },
    { lista: 'mayorista', items: [r(/^SUPREMAS$/, 6)] },
  ]);
  const s = fila(com, 'SUPREMAS');
  assert.strictEqual(s.total, 18);
  assert.deepStrictEqual(Object.values(s.preps).map((x) => [x.prep, x.cant, x.unidad]).sort(), [['En cubos', 8, 'kg'], ['Fileteada para milanesa', 4, 'kg']]);
  assert.deepStrictEqual(s.notas, [{ texto: 'bien finita', cant: 4, unidad: 'kg' }]);
});

test('la comanda sale en el orden de la lista de precios, y lo que no está en la lista va al final', () => {
  const com = comanda([{ lista: 'mayorista', items: [
    { producto: 'Producto inventado', cantidad: 2, unidad: 'unidad' },
    r(/^TARTA INDIVIDUAL DE CAPRESE/, 4), r(/^SUPREMAS$/, 5), r(/POLLO FRESCO DON EDGARDO/, 1), r(/^RELLENA BROCOLI X 4 UNIDADES · /, 3),
  ] }]);
  assert.deepStrictEqual(com.map((f) => f.cat), ['CAJONES DE POLLO', 'TROZADO DE POLLO FRESCO', 'TARTAS INDIVIDUALES', 'MILANESA DE SOJA', 'OTROS PRODUCTOS']);
  // La milanesa de soja por paquete: 3 paquetes, no 3 cajas.
  const soja = com[3];
  assert.deepStrictEqual([soja.total, soja.totUni, soja.cant], [3, 'paquete', 3]);
});

test('hoja de armado: Villa Tesei, Hurlingham y William Morris van al final, en ese orden', () => {
  const o = (localidad) => plano(C.locOrden({ localidad }));
  assert.strictEqual(o('Villa Tesei').r, 1);
  assert.strictEqual(o('Hurlingham').r, 2);
  assert.strictEqual(o('William Morris (Hurlingham)').r, 3);
  assert.strictEqual(o('Haedo').r, 0);
  // "El Palomar" y "Palomar" son la misma localidad.
  assert.strictEqual(o('El Palomar').k, o('Palomar').k);
});
