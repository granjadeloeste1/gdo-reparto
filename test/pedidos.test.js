/* CARGAR UN PEDIDO: precio según la cantidad, kilos, nombres y unidades.
   Cada prueba cuenta un caso que ya pasó o una regla del negocio; si una falla, alguien cambió esa regla. */
const test = require('node:test');
const assert = require('node:assert');
const { panelConLista, plano } = require('./_panel');

const { GDO } = panelConLista();
const L = GDO.Lista;
const op = (re, lista) => {
  const o = L.opciones(lista || 'mayorista').find((x) => re.test(x.nombre));
  assert.ok(o, 'no está en la lista de ejemplo: ' + re);
  return o;
};
const renglon = (re, cant) => plano(L.renglon(op(re), cant));

test('la lista de ejemplo se lee entera, mayorista y minorista', () => {
  assert.strictEqual(L.opciones('mayorista').length, 145);
  assert.strictEqual(L.opciones('minorista').length, 110);
  // Ningún producto queda sin precio ni sin unidad.
  for (const l of ['mayorista', 'minorista']) for (const o of L.opciones(l)) {
    assert.ok(o.unidad, o.nombre + ' sin unidad');
    assert.ok(o.tiers.length && o.tiers.every((t) => t.price > 0 && t.min > 0), o.nombre + ' sin precio');
  }
});

test('el precio baja por escalón: se cobra el del mayor escalón que la cantidad alcanza', () => {
  // Suprema fresca mayorista: 5 kg $8.500 · 20 kg $8.300 · 100 kg $8.000
  assert.strictEqual(renglon(/^SUPREMAS$/, 5).precio, 8500);
  assert.strictEqual(renglon(/^SUPREMAS$/, 19).precio, 8500);
  assert.strictEqual(renglon(/^SUPREMAS$/, 20).precio, 8300);
  assert.strictEqual(renglon(/^SUPREMAS$/, 99).precio, 8300);
  assert.strictEqual(renglon(/^SUPREMAS$/, 100).precio, 8000);
  // Cajón de pollo: 1 $56.000 · 15 $55.000 · 30 $54.000
  assert.strictEqual(renglon(/POLLO FRESCO DON EDGARDO/, 1).precio, 56000);
  assert.strictEqual(renglon(/POLLO FRESCO DON EDGARDO/, 15).precio, 55000);
  assert.strictEqual(renglon(/POLLO FRESCO DON EDGARDO/, 30).precio, 54000);
  // Por debajo del primer escalón se cobra el primero (no queda en $0).
  assert.strictEqual(renglon(/^SUPREMAS$/, 2).precio, 8500);
});

test('un renglón guarda cantidad × precio = total, y los kilos cuando se pueden saber', () => {
  const sup = renglon(/^SUPREMAS$/, 20);
  assert.deepStrictEqual(sup, { producto: 'SUPREMAS', cantidad: 20, unidad: 'kg', precio: 8300, kg: 20 });
  assert.strictEqual(L.montoItem(sup), 166000);
  // Un cajón de pollo no declara kilos: depende de las aves.
  const caj = renglon(/POLLO FRESCO DON EDGARDO/, 15);
  assert.strictEqual(caj.unidad, 'cajón'); assert.strictEqual(caj.kg, null);
  assert.strictEqual(L.montoItem(caj), 825000);
  // La caja que dice su peso en el nombre: 6 cajas de 10 kg = 60 kg.
  const cong = renglon(/^SUPREMA CONGELADA BELLO/, 6);
  assert.strictEqual(cong.unidad, 'caja'); assert.strictEqual(cong.kg, 60);
});

test('la CAJA es un precio entero, nunca se multiplica por los kilos', () => {
  const caja = renglon(/^BONDIOLA IMPORTADA X CAJA/, 1);
  assert.strictEqual(caja.precio, 200000);
  assert.strictEqual(L.montoItem(caja), 200000);
  assert.strictEqual(caja.kg, 25);
});

test('lo que se pide por PIEZA: la planilla cotiza por kilo, el renglón guarda el precio de la pieza', () => {
  const r = renglon(/^BONDIOLA IMPORTADA · PIEZA/, 3);
  assert.deepStrictEqual(r, { producto: 'BONDIOLA IMPORTADA · PIEZA SUELTA (~3 KG)', cantidad: 3, unidad: 'pieza', precio: 24900, precioKg: 8300, kg: 9 });
  assert.strictEqual(L.montoItem(r), 74700);
  // Pedidos guardados antes del 10-sep-2026: traían el precio del kilo y daban $19.200 en vez de $57.600.
  assert.strictEqual(L.montoItem({ producto: 'BONDIOLA IMPORTADA X CAJA DE 20 KG', cantidad: 3, unidad: 'pieza', precio: 6400, kg: 9 }), 57600);
});

test('la forma suelta lleva nombre propio: una pieza o un paquete no se confunden con la caja', () => {
  // Caso bondiola: la comanda decía "3 piezas · … X CAJA DE 20 KG" y se preparaban 3 cajas.
  assert.strictEqual(op(/^BONDIOLA IMPORTADA · /).nombre, 'BONDIOLA IMPORTADA · PIEZA SUELTA (~3 KG)');
  assert.strictEqual(op(/^PAPA BASTON TRADICIONAL \(MCCAIN\) · /).nombre, 'PAPA BASTON TRADICIONAL (MCCAIN) · PAQUETE DE 2,5 KG');
  // Un pedido viejo guardado con el nombre de la caja pero pedido por pieza se muestra como pieza.
  assert.strictEqual(L.nombreItem({ producto: 'BONDIOLA IMPORTADA X CAJA DE 25 KG', cantidad: 2, unidad: 'pieza' }), 'BONDIOLA IMPORTADA · PIEZA SUELTA (~3 KG)');
  assert.strictEqual(L.nombreItem({ producto: 'BONDIOLA IMPORTADA X CAJA DE 25 KG', cantidad: 2, unidad: 'caja' }), 'BONDIOLA IMPORTADA X CAJA DE 25 KG');
});

test('kilos de un renglón: lo suelto pesa lo suyo, no lo que dice la caja', () => {
  assert.strictEqual(renglon(/^PAPA BASTON TRADICIONAL \(MCCAIN\) · /, 2).kg, 5);     // 2 paquetes de 2,5 kg
  assert.strictEqual(renglon(/^PAPA BASTON TRADICIONAL \(MCCAIN\) X 15/, 2).kg, 30); // 2 cajas de 15 kg
  // "($7700 kg)" es un PRECIO, no un peso: 3 bondiolas de la minorista daban 23.100 kg.
  assert.strictEqual(L.kgDeItem({ producto: 'Bondiola Congelada ($7700 kg)', cantidad: 3, unidad: 'pieza' }), 0);
  // Si el pedido ya trae los kilos, esos mandan.
  assert.strictEqual(L.kgDeItem({ producto: 'BONDIOLA', cantidad: 3, unidad: 'pieza', kg: 9.4 }), 9.4);
  assert.strictEqual(L.kgDeItem({ producto: 'SUPREMAS', cantidad: 7.5, unidad: 'kg' }), 7.5);
});

test('el nombre dice QUÉ es aunque se lea suelto: soja, veganas y canelones llevan el rubro', () => {
  // 17-nov-2026: el local leyó "rellena" y armó milanesa de POLLO para una clienta que pidió de SOJA.
  assert.strictEqual(renglon(/^RELLENA BROCOLI X 4 UNIDADES$/, 1).producto, 'MILANESA DE SOJA RELLENA BROCOLI X 4 UNIDADES');
  assert.strictEqual(renglon(/^ZAPALLO AL CURRY/, 1).producto, 'HAMBURGUESA VEGANA ZAPALLO AL CURRY X 5 UNIDADES');
  assert.strictEqual(renglon(/^RICOTA Y VERDURA/, 1).producto, 'CANELONES RICOTA Y VERDURA (BANDEJA X 6 UNIDADES)');
  // Lo que ya lo dice no se repite.
  assert.strictEqual(renglon(/^SUPREMAS$/, 5).producto, 'SUPREMAS');
  // Pedidos viejos guardados sin el rubro: se les agrega al mostrarlos.
  assert.strictEqual(L.nombreItem({ producto: 'RELLENA CAPRESSE X 4 UNIDADES', cantidad: 1, unidad: 'paquete' }), 'MILANESA DE SOJA RELLENA CAPRESSE X 4 UNIDADES · POR PAQUETE');
  // Y uno ya guardado con el rubro no lo lleva dos veces.
  assert.strictEqual(L.nombreItem({ producto: 'MILANESA DE SOJA RELLENA BROCOLI X 4 UNIDADES', cantidad: 2, unidad: 'caja' }), 'MILANESA DE SOJA RELLENA BROCOLI X 4 UNIDADES');
});

test('unidades: se escriben de una sola forma y el envase del nombre cuenta', () => {
  assert.strictEqual(L.unidadDeItem({ producto: 'X', unidad: 'Kilos' }), 'kg');
  assert.strictEqual(L.unidadDeItem({ producto: 'X', unidad: 'cajones' }), 'cajón');
  // La página de la suprema guarda "(1 caja)" en el nombre y "unidad" en la unidad: es una caja.
  assert.strictEqual(L.unidadDeItem({ producto: 'SUPREMA CONGELADA BELLO - IQF X 10 KG (1 caja)', unidad: 'unidad' }), 'caja');
  // La caja de tequeños no son 80 "unidades".
  assert.strictEqual(L.unidadDeItem({ producto: 'TEQUEÑOS (1 Caja x 80 unidades)', unidad: '' }), 'caja');
  // Los canelones de la minorista se piden por sabor: la unidad es la bandeja.
  assert.strictEqual(L.unidadDeItem({ producto: 'Canelones x 6 (Jamon y Queso)', unidad: 'unidad' }), 'bandeja');
  assert.strictEqual(L.etiqueta('cajón', 1), 'cajón');
  assert.strictEqual(L.etiqueta('cajón', 3), 'cajones');
  assert.strictEqual(L.etiqueta('kg', 3), 'kg');
});

test('lista minorista: por kilo con sus bolsas, y lo demás por su envase', () => {
  const sup = op(/^SUPREMAS$/, 'minorista');
  assert.strictEqual(sup.unidad, 'kg');
  assert.deepStrictEqual(plano(sup.tiers.map((t) => [t.min, t.price])), [[1, 11400], [3, 10300], [5, 9400]]);
  assert.strictEqual(L.precioPorEscalon(sup.tiers, 4), 10300);
  // Las milanesas minoristas vienen en bolsas de 1, 2 y 5 kg.
  assert.deepStrictEqual(plano(op(/^MILANESAS DE POLLO \(Suprema\)$/, 'minorista').tiers.map((t) => t.min)), [1, 2, 5]);
  assert.strictEqual(op(/^SUPREMA CONGELADA BELLO/, 'minorista').unidad, 'caja');
  assert.strictEqual(op(/^POLLO \*SECO\* PAM/, 'minorista').unidad, 'cajón');
});

test('un mismo producto en las dos listas es UN producto (pedidos viejos de la minorista)', () => {
  assert.strictEqual(L.equivDe('Suprema').n, 'SUPREMAS');
  assert.strictEqual(L.equivDe('  alitas ').n, 'ALAS');
  assert.strictEqual(L.equivDe('Milanesa de Pollo (Pata y Muslo)').n, 'MILANESAS DE POLLO (Pata y Muslo)');
  assert.strictEqual(L.equivDe('Producto que no existe'), null);
  assert.strictEqual(L.nombreItem({ producto: 'Alitas', cantidad: 3, unidad: 'kg' }), 'ALAS');
});

test('buscar un producto del pedido en la lista (para ponerle precio a pedidos viejos)', () => {
  assert.strictEqual(L.opcionPara('SUPREMAS', 'mayorista').tiers[0].price, 8500);
  assert.strictEqual(L.opcionPara('supremas', 'minorista').tiers[0].price, 11400);
  // Con el rubro puesto también lo encuentra.
  assert.strictEqual(L.opcionPara('MILANESA DE SOJA RELLENA BROCOLI X 4 UNIDADES', 'mayorista').seccion, 'MILANESA DE SOJA');
  assert.strictEqual(L.opcionPara('algo que no vendemos', 'mayorista'), null);
});

test('cortes: filetear o trozar se cobra $500 el kilo en la mayorista; "entera" y la minorista, nada', () => {
  assert.strictEqual(L.prepDe('SUPREMAS').id, 'suprema');
  assert.strictEqual(L.prepDe('CUARTO TRASERO').id, 'cuarto');
  // Lo congelado y lo ya elaborado no se corta.
  assert.strictEqual(L.prepDe('SUPREMA CONGELADA BELLO - IQF X 10 KG'), null);
  assert.strictEqual(L.prepDe('MILANESAS DE POLLO (Suprema)'), null);
  assert.strictEqual(L.prepDe('HAMBURGUESAS DE POLLO FIT (100% SUPREMA)'), null);
  assert.strictEqual(L.prepRecargo('SUPREMAS', 'En cubos', 'mayorista'), 500);
  assert.strictEqual(L.prepRecargo('SUPREMAS', 'Entera', 'mayorista'), 0);
  assert.strictEqual(L.prepRecargo('SUPREMAS', 'En cubos', 'minorista'), 0);
  assert.strictEqual(L.prepRecargo('ALAS', 'En cubos', 'mayorista'), 0);
});

test('el chofer marca una entrega sin mandar los puntos ni el socio (la base se la rechazaría)', () => {
  const { GDO: G } = require('./_panel').panel();
  const escrito = [];
  G.FB = { enabled: true, db: { collection: (c) => ({ doc: (id) => ({ set: (o, op) => { escrito.push({ c, id, o: JSON.parse(JSON.stringify(o)), op }); return Promise.resolve(); } }) }) } };
  const db = G.Store.raw();
  const p = { id: 'x1', cliente: 'PRUEBA', estado: 'en_ruta', puntos: 120, clienteUid: 'u1', historia: [] };
  db.pedidos.push(p);
  db.session = { userId: 'r1', rolActivo: 'repartidor' };
  p.estado = 'entregado'; G.Store.upsertPedido(p);
  const w = escrito.filter((x) => x.c === 'pedidos').pop();
  assert.ok(w.op && w.op.merge);
  assert.strictEqual(w.o.estado, 'entregado');
  assert.ok(!('puntos' in w.o) && !('clienteUid' in w.o));
  assert.strictEqual(p.puntos, 120);            // en pantalla no se pierde
  db.session.rolActivo = 'admin'; G.Store.upsertPedido(p);
  assert.strictEqual(escrito.filter((x) => x.c === 'pedidos').pop().o.puntos, 120);
});
