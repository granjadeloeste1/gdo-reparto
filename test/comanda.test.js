/* LA COMANDA: lo que hay que preparar, sumado entre todos los pedidos del día.
   Si esto suma mal, el local prepara de más o de menos. */
const test = require('node:test');
const assert = require('node:assert');
const { panelConLista, plano } = require('./_panel');

const { GDO } = panelConLista({ extra: ['js/views/produccion.js'] });
const L = GDO.Lista, C = GDO._comanda;
const op = (re) => { const o = L.opciones('mayorista').find((x) => re.test(x.nombre)); assert.ok(o, 'no está en la lista de ejemplo: ' + re); return o; };
const r = (re, cant, mas) => Object.assign(L.renglon(op(re), cant), mas || {});
// Cada producto es UNA fila; sus presentaciones están en .partes.
const comanda = (pedidos) => {
  const com = plano(C.consolidar(pedidos));
  assert.strictEqual(new Set(com.map((f) => f.nombre)).size, com.length, 'hay un producto repetido en la comanda');
  return com;
};
const chata = (f, x) => Object.assign({}, f, x, { pedidos: f.pedidos, preps: f.preps, notas: f.notas });
const fila = (com, nombre, frac) => {
  const f = com.filter((x) => x.nombre === nombre);
  assert.strictEqual(f.length, 1, 'esperaba una sola fila de ' + nombre + ' y hay ' + f.length);
  const ps = f[0].partes.filter((x) => frac === undefined || x.frac === frac);
  assert.strictEqual(ps.length, 1, 'esperaba una sola presentación de ' + nombre);
  return chata(f[0], ps[0]);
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

test('no se mezclan unidades: cajas y paquetes del mismo producto, en una fila pero por separado', () => {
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
  // UN renglón (hasta el 6-dic-2026 salían dos: "caja de 10 kg × 2" del panel y "caja × 1" de la página).
  assert.strictEqual(com.length, 1);
  const s = fila(com, 'SUPREMA CONGELADA BELLO - IQF X 10 KG');
  assert.deepStrictEqual([s.total, s.totUni, s.frac, s.fk, s.cant, s.pedidos], [30, 'kg', 'caja', 10, 3, 2]);
});

test('si el peso de la pieza NO es el que dice el nombre, la fracción lo aclara', () => {
  // Una pieza de 3 kg de un producto cuyo nombre habla de 10 kg: no es "una pieza" a secas.
  const com = comanda([{ lista: 'mayorista', items: [{ producto: 'PRODUCTO DE PRUEBA X 10 KG', cantidad: 2, unidad: 'pieza', kg: 6 }] }]);
  const x = com[0].partes[0];
  assert.deepStrictEqual([x.total, x.frac, x.cant], [6, 'pieza de 3 kg', 2]);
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
  assert.strictEqual(com[0].totales[0].total, 13);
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
  const soja = com[3].partes[0];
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

// Regla de Matías (7-dic-2026): la bondiola congelada figura también en la categoría CERDO de la lista
// minorista. Está dos veces en la lista, pero es un solo producto: se pide y se suma una sola vez.
test('un producto repetido en dos categorías de la lista minorista cuenta una sola vez', () => {
  const fs = require('fs'), path = require('path');
  const { panel } = require('./_panel');
  const leer = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'ejemplos', f), 'utf8'));
  const min = leer('lista-minorista.json');
  const bondiolas = min.productos.filter((p) => /^BONDIOLA IMPORTADA/.test(p.nombre));
  assert.ok(bondiolas.length >= 2, 'la lista de ejemplo no trae la bondiola');
  min.productos = min.productos.concat(bondiolas.map((p) => Object.assign({}, p, { cat: 'CERDO', sub: 'CERDO' })));
  const P = panel({ listas: { mayorista: leer('lista-mayorista.json'), minorista: min }, extra: ['js/views/produccion.js'] }).GDO;
  const ops = P.Lista.opciones('minorista').filter((o) => /^BONDIOLA IMPORTADA/.test(o.nombre));
  assert.strictEqual(ops.length, bondiolas.length, 'la bondiola quedó repetida en el buscador de productos');
  const pieza = ops.find((o) => /PIEZA/.test(o.nombre));
  assert.strictEqual(pieza.tiers.length, 1);
  assert.match(pieza.seccion, /BONDIOLA CONGELADA/);
  const com = plano(P._comanda.consolidar([
    { lista: 'minorista', items: [P.Lista.renglon(pieza, 5)] },
    { lista: 'minorista', items: [P.Lista.renglon(pieza, 2.5)] },
  ]));
  assert.strictEqual(com.length, 1);
  assert.strictEqual(com[0].totales[0].total, 7.5);
});

// Caso del 23-dic-2026: la misma suprema salía arriba y otra vez en "OTROS PRODUCTOS", en tres renglones.
test('la suprema Le Vida de 10 kg sale en un solo renglón, venga de donde venga', () => {
  const fs = require('fs'), path = require('path');
  const { panel } = require('./_panel');
  const leer = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'ejemplos', f), 'utf8'));
  const min = leer('lista-minorista.json');
  const base = min.productos[0];
  const alta = (nombre, cat, variedad) => min.productos.push(Object.assign({}, base, { nombre, cat, sub: cat, variedad }));
  alta('SUPREMA CONGELADA LE VIDA IQF X 10 KG', 'SUPREMA CONGELADA', '1 paquete');
  alta('SUPREMA CONGELADA LE VIDA - CAJA IQF X 15 KG', 'SUPREMA CONGELADA', '1 caja');
  alta('BOCADITOS DE PRUEBA X 5 KG', 'CONGELADOS GRANGYS', '1 kg');
  const P = panel({ listas: { mayorista: leer('lista-mayorista.json'), minorista: min }, extra: ['js/views/produccion.js'] }).GDO;
  const it = (producto, unidad, cantidad) => ({ lista: 'minorista', items: [{ producto, unidad, cantidad: cantidad || 1 }] });
  const com = plano(P._comanda.consolidar([
    it('Suprema congelada Le Vida 10 kg (dos bolsas de 5 kg)', 'unidad'),
    it('Suprema congelada Le Vida 10 kg (dos bolsas de 5 kg)', 'caja'),
    it('SUPREMA CONGELADA LE VIDA IQF X 10 KG (1 paquete)', 'unidad'),
    it('SUPREMA CONGELADA LE VIDA IQF X 10 KG', 'paquete', 2),
    it('Caja de suprema congelada Le Vida 15 kg', 'caja'),
    it('SUPREMA CONGELADA LE VIDA - CAJA IQF X 15 KG (1 caja)', 'unidad'),
    it('BOCADITOS DE PRUEBA', 'kg'),
  ]));
  assert.deepStrictEqual(com.map((f) => [f.nombre, f.cat, f.partes[0].total, f.partes[0].frac, f.partes[0].cant]).sort(), [
    ['BOCADITOS DE PRUEBA', 'CONGELADOS GRANGYS', 1, '', null],
    ['SUPREMA CONGELADA LE VIDA - CAJA IQF X 15 KG', 'SUPREMA CONGELADA', 30, 'caja', 2],
    ['SUPREMA CONGELADA LE VIDA IQF X 10 KG', 'SUPREMA CONGELADA', 50, 'paquete', 5],
  ]);
});

// Pedido de Matías (24-dic-2026): la comanda no puede tener productos repetidos de ningún tipo.
test('el mismo producto escrito de varias formas y en varias presentaciones es un solo renglón', () => {
  const it = (producto, unidad, cantidad, lista) => ({ lista: lista || 'minorista', items: [{ producto, unidad, cantidad }] });
  const com = comanda([
    it('ARROLLADOS CLASICOS DE POLLO', 'unidad', 15, 'mayorista'), it('ARROLLADOS CLASICOS DE POLLO (x1)', 'unidad', 1),
    it('ARROLLADOS CLASICOS DE POLLO (Precio x unidad (CONGELADO))', 'unidad', 4, 'mayorista'),
    it('MAPLE B1 X UNIDAD', 'maple', 1), it('MAPLE B1 X UNIDAD (1 maple)', 'unidad', 2),
    it('MILANESAS DE POLLO (Suprema)', 'kg', 7), it('MILANESAS DE POLLO (Suprema)', 'kg', 2, 'mayorista'),
    it('MILANESAS DE POLLO (Pata y Muslo)', 'kg', 1),
  ]);
  assert.deepStrictEqual(com.map((f) => [f.nombre, f.totales[0].total]).sort(), [
    ['ARROLLADOS CLASICOS DE POLLO', 20], ['MAPLE B1 X UNIDAD', 3], ['MILANESAS DE POLLO (Pata y Muslo)', 1], ['MILANESAS DE POLLO (Suprema)', 9]]);
  const mila = com.find((f) => /Suprema/.test(f.nombre));
  assert.deepStrictEqual(mila.partes.map((x) => [x.frac, x.total, x.cant]), [['5 kg', 5, 1], ['2 kg', 2, 1], ['', 2, null]]);
});
test('ponerse al día: suma lo que falta, saca lo borrado, no toca lo viejo', () => {
  const j = GDO.Store._juntarPedidos, p = (id, f, x) => Object.assign({ id, fechaEntrega: f, estado: 'pendiente' }, x);
  const loc = [p('viejo', '2026-12-20'), p('a', '2026-12-24'), p('b', '2026-12-24')];
  assert.strictEqual(j(loc, [p('a', '2026-12-24'), p('b', '2026-12-24')], '2026-12-24'), null);
  const out = plano(j(loc, [p('a', '2026-12-26'), p('c', '2026-12-26')], '2026-12-24'));
  assert.deepStrictEqual(out.map((x) => x.id + ' ' + x.fechaEntrega), ['viejo 2026-12-20', 'a 2026-12-26', 'c 2026-12-26']);
});

test('Excel de pedidos uno por uno: un renglón por producto y el total una sola vez', () => {
  const base = { lista: 'mayorista', fechaEntrega: '2026-12-30', modalidad: 'envio', historia: [] };
  const col = (f, t) => f[C.COLS_PEDIDOS.findIndex((c) => c[0] === t)];
  const f = plano(C.filasPedidos([
    Object.assign({}, base, { id: 'p1', cliente: 'Cliente uno', telefono: '1155550101', direccion: 'Calle de prueba 100', localidad: 'Hurlingham', timbre: '2A', formaPago: 'Efectivo al momento de la entrega',
      totalEstimado: 50000, totalTicket: 52300, especificaciones: 'MAYORISTA · Día de entrega: miércoles · Portón verde', items: [r(/^SUPREMAS$/, 10, { preparacion: 'Fileteada' }), r(/POLLO FRESCO DON EDGARDO/, 2), r(/^BONDIOLA IMPORTADA · PIEZA/, 3)] }),
    Object.assign({}, base, { id: 'p2', cliente: 'Cliente dos', modalidad: 'retiro', ventana: '11:30', direccion: 'no va', pagado: true, totalEstimado: 9000, items: [] }),
  ]));
  assert.strictEqual(f.length, 4);
  assert.ok(f.every((x) => x.length === C.COLS_PEDIDOS.length));
  assert.deepStrictEqual(f.map((x) => col(x, 'Número de pedido')), ['p1', 'p1', 'p1', 'p2']);
  assert.deepStrictEqual(f.map((x) => col(x, 'Total')), [52300, '', '', 9000], 'manda el ticket de balanza');
  assert.deepStrictEqual(f.map((x) => [col(x, 'Cantidad'), col(x, 'Unidad'), col(x, 'Presentación')]), [[10, 'kg', 'Fileteada'], [2, 'cajón', ''], [9, 'kg', '3 × pieza de 3 kg'], ['', '', '']]);
  assert.deepStrictEqual(['Fecha de entrega', 'Indicaciones', 'Pagado', 'Medio de pago', 'Notas'].map((t) => col(f[0], t)), ['30/12/2026', 'Timbre/Dto 2A', 'No', 'Efectivo', 'Portón verde']);
  assert.deepStrictEqual(['Forma de entrega', 'Dirección', 'Indicaciones', 'Pagado'].map((t) => col(f[3], t)), ['Retiro en sucursal', '', 'Retira: 11:30', 'Sí']);
});

test('todo lo de las dos listas, repartido en pedidos, está en la comanda y suma lo mismo', () => {
  const peds = Array.from({ length: 20 }, () => ({ cliente: 'X', items: [] }));
  let i = 0;
  ['mayorista', 'minorista'].forEach((l) => L.opciones(l).forEach((o) => { const p = peds[i++ % 20]; p.lista = p.lista || l; p.items.push(plano(L.renglon(o, 2))); }));
  const com = comanda(peds);
  assert.deepStrictEqual(plano(C.controlar(peds, com)), []);
  const perdidos = com.filter((f) => f.cat === 'OTROS PRODUCTOS').map((f) => f.nombre);
  assert.deepStrictEqual(perdidos, [], 'productos de la lista sin su rubro');
});

test('el control avisa si a la comanda le falta un producto, una cantidad o un nombre', () => {
  const peds = [{ cliente: 'A', items: [r(/^SUPREMAS$/, 10), r(/POLLO FRESCO DON EDGARDO/, 2)] }];
  const com = comanda(peds);
  assert.deepStrictEqual(plano(C.controlar(peds, com)), []);
  assert.match(C.controlar(peds, com.slice(1)).join(), /Falta en la comanda/);
  const otra = JSON.parse(JSON.stringify(com)); otra[0].totales[0].total -= 1;
  assert.match(C.controlar(peds, otra).join(), /No coincide la cantidad/);
  const raro = [{ cliente: 'B', items: [{ producto: '', cantidad: 3, unidad: 'kg' }] }, { cliente: 'C', items: [] }];
  assert.strictEqual(comanda(raro).length, 1, 'un producto sin nombre no se saltea');
  assert.strictEqual(C.controlar(raro, comanda(raro)).length, 2);
});

test('los canelones dicen CANELONES y van con los canelones, los escriban como los escriban', () => {
  const it = (producto, unidad) => ({ producto, cantidad: 1, unidad });
  const com = comanda([
    { lista: 'minorista', items: [it('CANELONES RICOTA Y VERDURA (BANDEJA X 6 UNIDADES) (1 bandeja)', 'unidad')] },
    { lista: 'mayorista', items: [it('RICOTA Y VERDURA (BANDEJA X 6 UNIDADES)', 'bandeja')] },
    { items: [it('Canelones de ricota y verdura', 'unidad')] },
    { items: [it('Canelones de carne', 'unidad')] },
  ]);
  assert.ok(com.every((f) => /CANELONES/i.test(f.nombre)), com.map((f) => f.nombre).join());
  assert.ok(com.every((f) => f.cat === 'CANELONES CASEROS'), com.map((f) => f.cat).join());
  assert.strictEqual(com.length, 2);
  const rv = com.find((f) => /ricota y verdura/i.test(f.nombre));
  assert.deepStrictEqual(rv.totales, [{ total: 3, totUni: 'bandeja' }]);
});

test('la sección pegada al nombre no arma otro renglón, y "1 unidad" de maple es 1 maple', () => {
  const com = comanda([
    { items: [{ producto: 'TROZADO DE POLLO FRESCO › CUARTO TRASERO', cantidad: 1, unidad: 'kg' }, { producto: 'MAPLE B1 X UNIDAD (30 huevos grandes)', cantidad: 1, unidad: 'unidad' }] },
    { items: [{ producto: 'CUARTO TRASERO', cantidad: 3, unidad: 'kg' }, { producto: 'MAPLE B1 X UNIDAD (1 maple)', cantidad: 2, unidad: 'maple' }] },
  ]);
  assert.strictEqual(com.length, 2);
  assert.deepStrictEqual(com.map((f) => f.totales), [[{ total: 4, totUni: 'kg' }], [{ total: 3, totUni: 'maple' }]]);
});
