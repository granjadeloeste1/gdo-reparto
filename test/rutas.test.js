/* ARMAR UNA RUTA: el orden de las paradas, los horarios, los links para el chofer
   y lo que pasa con los pedidos cuando una ruta se borra, se cierra o un pedido cambia. */
const test = require('node:test');
const assert = require('node:assert');
const { panel, plano } = require('./_panel');

const DEP = { lat: -34.629221, lng: -58.629581 };   // el local, Acuña 1334
const largo = (R, orden) => {
  const geo = [DEP].concat(orden.filter((p) => p.lat != null), [DEP]);
  let km = 0; for (let i = 1; i < geo.length; i++) km += R.haversine(geo[i - 1], geo[i]);
  return km;
};

test('el orden de las paradas: recorre de corrido, sin ir y volver', () => {
  const { GDO } = panel();
  const R = GDO.Route;
  // Dos paradas hacia un lado y dos hacia el otro, cargadas salteadas.
  const paradas = [{ id: 'a', lat: -34.60, lng: -58.60 }, { id: 'b', lat: -34.64, lng: -58.66 }, { id: 'c', lat: -34.61, lng: -58.61 }, { id: 'd', lat: -34.65, lng: -58.67 }];
  const orden = R.optimizar(DEP, paradas, DEP);
  assert.deepStrictEqual(plano(orden.map((p) => p.id)), ['c', 'a', 'b', 'd']);
  assert.ok(largo(R, orden) < largo(R, paradas), 'el orden armado tiene que ser más corto que el orden de carga');
  // No pierde ni repite paradas.
  assert.deepStrictEqual(plano(orden.map((p) => p.id)).sort(), ['a', 'b', 'c', 'd']);
});

test('una parada sin ubicar no rompe la ruta: queda al final', () => {
  const { GDO } = panel();
  const orden = GDO.Route.optimizar(DEP, [{ id: 'sin' }, { id: 'a', lat: -34.60, lng: -58.60 }, { id: 'b', lat: -34.61, lng: -58.61 }], DEP);
  assert.strictEqual(orden.length, 3);
  assert.strictEqual(orden[orden.length - 1].id, 'sin');
  assert.strictEqual(GDO.Route.optimizar(DEP, [], DEP).length, 0);
});

test('horarios: sale 8:00, suma el viaje y la demora de cada parada', () => {
  const { GDO } = panel();
  const R = GDO.Route;
  const paradas = [{ id: 'a', lat: -34.61, lng: -58.61 }, { id: 'b', lat: -34.60, lng: -58.60 }];
  const c = plano(R.calcular(DEP, paradas, DEP, 10, { b: 20 }, null, null));
  assert.strictEqual(c.salidaMin, 480);
  const viaje1 = R.haversine(DEP, paradas[0]) / R.VEL_KMH * 60, viaje2 = R.haversine(paradas[0], paradas[1]) / R.VEL_KMH * 60;
  assert.ok(Math.abs(c.llegada[0] - (480 + viaje1)) < 1e-6);
  assert.ok(Math.abs(c.salida[0] - (c.llegada[0] + 10)) < 1e-6);          // demora general: 10 min
  assert.ok(Math.abs(c.llegada[1] - (c.salida[0] + viaje2)) < 1e-6);
  assert.ok(Math.abs(c.salida[1] - (c.llegada[1] + 20)) < 1e-6);          // esta parada demora 20
  assert.ok(c.regresoMin > c.salida[1]);
  assert.ok(Math.abs(c.totalKm - largo(R, paradas)) < 0.06);
  // Con otra hora de salida se corre todo.
  const c9 = plano(R.calcular(DEP, paradas, DEP, 10, { b: 20 }, 9 * 60, null));
  assert.ok(Math.abs(c9.llegada[0] - c.llegada[0] - 60) < 1e-6);
  assert.strictEqual(GDO.UI.fmtHora(8 * 60 + 5), '08:05');
});

test('link para el chofer: con ubicación va el punto; sin ubicación, la calle CON la localidad', () => {
  const { GDO } = panel();
  const R = GDO.Route;
  assert.strictEqual(R.navStop({ lat: -34.6, lng: -58.6 }), 'https://www.google.com/maps/dir/?api=1&destination=-34.6,-58.6&travelmode=driving');
  // 14-nov-2026: "Cosquín 1587" a secas llevó al chofer a CABA.
  assert.strictEqual(decodeURIComponent(R.locParam({ direccion: 'Cosquín 1587', localidad: 'Ituzaingó' })), 'Cosquín 1587, Ituzaingó, Provincia de Buenos Aires, Argentina');
  // El timbre no va en la búsqueda, y la localidad no se repite si la dirección ya la dice.
  assert.strictEqual(decodeURIComponent(R.locParam({ direccion: 'García Silva 434 - Timbre 6', localidad: 'Morón' })), 'García Silva 434, Morón, Provincia de Buenos Aires, Argentina');
  assert.strictEqual(decodeURIComponent(R.locParam({ direccion: 'Acuña 1334, Villa Tesei', localidad: 'Villa Tesei' })), 'Acuña 1334, Villa Tesei, Provincia de Buenos Aires, Argentina');
  assert.strictEqual(R.navStop(null), '#');
  assert.strictEqual(R.navStop({}), '#');
});

test('el timbre se guarda aparte de la dirección', () => {
  const { GDO } = panel();
  assert.deepStrictEqual(plano(GDO.partirTimbre('García Silva 434 - Timbre 6')), { direccion: 'García Silva 434', timbre: 'Timbre 6' });
  assert.deepStrictEqual(plano(GDO.partirTimbre('Av. Vergara 1200 - Dto B')), { direccion: 'Av. Vergara 1200', timbre: 'Dto B' });
  // Un guion que no es timbre no corta la dirección.
  assert.deepStrictEqual(plano(GDO.partirTimbre('Guido Spano - Casi esquina')), { direccion: 'Guido Spano - Casi esquina', timbre: '' });
  assert.strictEqual(GDO.timbreTxt({ timbre: '2A' }), 'Timbre/Dto 2A');
  assert.strictEqual(GDO.timbreTxt({ timbre: 'Fondo' }), 'Fondo');
  assert.strictEqual(GDO.timbreTxt({}), '');
});

// Un panel con tres pedidos ubicados y una ruta armada con ellos, como lo deja la pantalla.
function conRuta() {
  const x = panel();
  const S = x.GDO.Store;
  const ids = [[-34.60, -58.60], [-34.61, -58.61], [-34.64, -58.66]].map(([lat, lng], i) =>
    S.upsertPedido({ cliente: 'Cliente ' + (i + 1), telefono: '11 5555-000' + i, direccion: 'Calle ' + i, localidad: 'Hurlingham', fechaEntrega: '2026-12-09', lat, lng, items: [] }).id);
  const ruta = S.upsertRuta({ nombre: 'Ruta de prueba', pedidoIds: ids.slice(), orden: ids.slice(), estado: 'asignada', progreso: {} });
  ids.forEach((id) => { const p = S.pedido(id); p.rutaId = ruta.id; p.estado = 'asignado'; });
  return Object.assign(x, { S, ids, ruta });
}

test('cargar un pedido: nace pendiente, con fecha de carga y un código que no se puede adivinar', () => {
  const { GDO } = panel();
  const S = GDO.Store;
  const p = S.upsertPedido({ cliente: 'Ana', telefono: '11 5555-1111', direccion: 'Acuña 100', localidad: 'Villa Tesei', fechaEntrega: '2026-12-09', items: [] });
  assert.match(p.id, /^p_[0-9a-f]{32}$/);
  assert.strictEqual(p.estado, 'pendiente');
  assert.ok(p.creado > 0);
  assert.strictEqual(S.pedidos().length, 1);
  // Modificarlo no crea otro.
  S.upsertPedido({ id: p.id, direccion: 'Acuña 200' });
  assert.strictEqual(S.pedidos().length, 1);
  assert.strictEqual(S.pedido(p.id).direccion, 'Acuña 200');
  assert.strictEqual(S.pedido(p.id).cliente, 'Ana');
});

test('la ruta lleva la ubicación de cada parada, y se actualiza si se corrige la dirección', () => {
  const { S, ids, ruta } = conRuta();
  assert.deepStrictEqual(plano(S.ruta(ruta.id).coords[ids[0]]), { lat: -34.60, lng: -58.60 });
  S.upsertPedido({ id: ids[0], lat: -34.62, lng: -58.62 });
  assert.deepStrictEqual(plano(S.ruta(ruta.id).coords[ids[0]]), { lat: -34.62, lng: -58.62 });
  // En la ruta no viajan datos de los clientes: solo los puntos.
  assert.deepStrictEqual(Object.keys(S.ruta(ruta.id).coords[ids[1]]).sort(), ['lat', 'lng']);
});

test('borrar una ruta devuelve sus pedidos a pendientes, salvo los ya entregados', () => {
  const { S, ids, ruta } = conRuta();
  S.pedido(ids[0]).estado = 'entregado';
  S.deleteRuta(ruta.id);
  assert.strictEqual(S.rutas().length, 0);
  assert.deepStrictEqual(ids.map((id) => S.pedido(id).estado), ['entregado', 'pendiente', 'pendiente']);
  assert.ok(ids.every((id) => S.pedido(id).rutaId === null));
});

test('cerrar una ruta: lo entregado queda como registro, lo que no se entregó vuelve a pendiente', () => {
  const { S, ids, ruta } = conRuta();
  S.ruta(ruta.id).progreso[ids[0]] = 'entregado'; S.pedido(ids[0]).estado = 'entregado';
  S.ruta(ruta.id).progreso[ids[1]] = 'no_entregado'; S.pedido(ids[1]).estado = 'no_entregado';
  S.finalizarRuta(ruta.id);
  assert.strictEqual(S.ruta(ruta.id).estado, 'finalizada');
  assert.deepStrictEqual(ids.map((id) => S.pedido(id).estado), ['entregado', 'no_entregado', 'pendiente']);
  assert.deepStrictEqual(ids.map((id) => S.pedido(id).rutaId), [ruta.id, ruta.id, null]);
});

test('un pedido cancelado o pasado a retiro sale de la ruta armada (no quedan paradas fantasma)', () => {
  const { S, ids, ruta } = conRuta();
  assert.strictEqual(S.deletePedidos([ids[0]]), 1);
  let r = S.ruta(ruta.id);
  assert.deepStrictEqual(plano(r.pedidoIds), [ids[1], ids[2]]);
  assert.deepStrictEqual(plano(r.orden), [ids[1], ids[2]]);
  assert.strictEqual(r.coords[ids[0]], undefined);
  S.setModalidad(ids[1], 'retiro');
  r = S.ruta(ruta.id);
  assert.deepStrictEqual(plano(r.pedidoIds), [ids[2]]);
  const p = S.pedido(ids[1]);
  assert.deepStrictEqual([p.modalidad, p.rutaId, p.estado], ['retiro', null, 'pendiente']);
  assert.strictEqual(p.historia[p.historia.length - 1].detalle, 'Pasó a retiro en sucursal');
});

test('reabrir un pedido no entregado lo deja listo para otra ruta', () => {
  const { S, ids, ruta } = conRuta();
  S.pedido(ids[2]).estado = 'no_entregado';
  S.reasignarPedido(ids[2]);
  const p = S.pedido(ids[2]);
  assert.deepStrictEqual([p.estado, p.rutaId], ['pendiente', null]);
  assert.ok(!S.ruta(ruta.id).pedidoIds.includes(ids[2]));
});

test('retiro en sucursal: se cierra desde el mostrador y queda como entregado', () => {
  const { GDO } = panel();
  const S = GDO.Store;
  const p = S.upsertPedido({ cliente: 'Luis', telefono: '11 4444-2222', modalidad: 'retiro', fechaEntrega: '2026-12-09', items: [] });
  S.marcarRetirado(p.id, 'la hija');
  assert.strictEqual(S.pedido(p.id).estado, 'entregado');
  assert.strictEqual(S.pedido(p.id).historia[0].detalle, 'Retirado en sucursal por la hija');
});

test('pedidos repetidos: mismo teléfono y mismo día, del más viejo al más nuevo', () => {
  const { GDO } = panel();
  const S = GDO.Store;
  const nuevo = (o) => S.upsertPedido(Object.assign({ cliente: 'Lucía', direccion: 'Calle 1', localidad: 'Haedo', fechaEntrega: '2026-12-09', items: [] }, o));
  const a = nuevo({ telefono: '11 5000-1127', creado: 1000 });
  const b = nuevo({ telefono: '+54 9 11 5000-1127', creado: 2000 });        // el mismo teléfono escrito distinto
  nuevo({ telefono: '11 5000-1127', fechaEntrega: '2026-12-10' });          // otro día: no es repetido
  nuevo({ telefono: '11 9999-0000' });                                      // otro cliente
  const g = S.repetidos('2026-12-09');
  assert.strictEqual(g.length, 1);
  assert.deepStrictEqual(plano(g[0].map((p) => p.id)), [a.id, b.id]);
  // Si se marca que son pedidos distintos, deja de avisar.
  S.upsertPedido({ id: b.id, sonDistintos: true });
  assert.strictEqual(S.repetidos('2026-12-09').length, 0);
  // Los ya entregados no cuentan.
  S.upsertPedido({ id: b.id, sonDistintos: false, estado: 'entregado' });
  assert.strictEqual(S.repetidos('2026-12-09').length, 0);
});

test('tipo de pedido y fecha: de dónde sale cada uno', () => {
  const { GDO } = panel({ ahora: '2026-12-06T12:00:00-03:00' });   // domingo
  const U = GDO.UI;
  assert.strictEqual(U.tipoDe({ modalidad: 'retiro', lista: 'minorista' }), 'retiro');
  assert.strictEqual(U.tipoDe({ lista: 'minorista' }), 'rep_min');
  assert.strictEqual(U.tipoDe({}), 'rep_may');                      // un pedido viejo sin datos es de reparto
  assert.strictEqual(U.fechaEfectiva({ fechaEntrega: '2026-12-09', diaEntrega: 'Jueves' }), '2026-12-09');
  assert.strictEqual(U.fechaEfectiva({ diaEntrega: 'Jueves' }), '2026-12-10');
  // Si hoy ya es ese día, es el de la semana que viene.
  assert.strictEqual(U.fechaEfectiva({ diaEntrega: 'Domingo' }), '2026-12-13');
  assert.strictEqual(U.fechaEfectiva({}), '');
  assert.strictEqual(U.diaSemanaDe('2026-12-09'), 'Miércoles');
});

test('zona de reparto: al sur de las vías en Castelar e Ituzaingó no se entrega', () => {
  const { GDO } = panel();
  const G = GDO.Geo;
  assert.strictEqual(G.sinEntrega(-34.670, -58.650, 'Castelar'), 'Castelar Sur');
  assert.strictEqual(G.sinEntrega(-34.635, -58.645, 'Castelar'), '');
  assert.strictEqual(G.sinEntrega(-34.680, -58.680, 'Ituzaingó'), 'Ituzaingó Sur');
  // En otra localidad esa regla no corre.
  assert.strictEqual(G.sinEntrega(-34.670, -58.650, 'Hurlingham'), '');
  assert.match(G.avisoSinEntrega(-34.670, -58.650, 'Castelar'), /no entregamos en Castelar Sur/);
  // Pegar una ubicación: coordenadas sueltas o un link de Google Maps.
  assert.deepStrictEqual(plano(G.parseLatLng('-34.6037, -58.3816')), { lat: -34.6037, lng: -58.3816 });
  assert.deepStrictEqual(plano(G.parseLatLng('https://maps.google.com/?q=-34.6037,-58.3816')), { lat: -34.6037, lng: -58.3816 });
  assert.strictEqual(G.parseLatLng('Acuña 1334'), null);
});

test('un mismo cliente escrito distinto es el mismo cliente (teléfono, dirección, nombre)', () => {
  const { GDO } = panel();
  const K = GDO.CRM;
  assert.strictEqual(K.telKey('+54 9 11 5555-1111'), K.telKey('1155551111'));
  assert.strictEqual(K.nomKey('Kiosco Don José'), K.nomKey('kiosco don jose'));
  assert.strictEqual(K.prodKey('Milanesas de Pollo'), K.prodKey('milanesa de pollo'));
  assert.notStrictEqual(K.telKey('11 5555-1111'), K.telKey('11 5555-1112'));
});

test('descuentos: el porcentaje se aplica sobre el subtotal y redondea al peso', () => {
  const { GDO } = panel();
  assert.deepStrictEqual(plano(GDO.Desc.aplicar(85000, { pct: 10 })), { subtotal: 85000, pct: 10, monto: 8500, total: 76500 });
  assert.deepStrictEqual(plano(GDO.Desc.aplicar(33333, { pct: 15 })), { subtotal: 33333, pct: 15, monto: 5000, total: 28333 });
  assert.strictEqual(GDO.Desc.normCodigo(' volvé-10 '), 'VOLVE-10');
});

test('armando una ruta: lo elegido se conserva y se respeta lo que cambió en la nube', () => {
  const { GDO } = panel({ extra: ['js/views/rutas.js'] });
  const base = { id: 'r1', estado: 'asignada', repartidorId: 'ana', pedidoIds: ['a', 'b', 'c'], orden: ['a', 'b', 'c'], progreso: {} };
  // En pantalla: se cambió el chofer, se sacó el c y se tildó el d.
  const mia = Object.assign(plano(base), { repartidorId: 'beto', pedidoIds: ['a', 'b', 'd'] });
  // Mientras tanto: el chofer entregó el a, el bot canceló el b y otra persona sumó el e.
  const nube = { id: 'r1', estado: 'en_curso', repartidorId: 'ana', pedidoIds: ['a', 'c', 'e'], orden: ['a', 'c', 'e'], progreso: { a: 'entregado' }, choferPos: { lat: 1, lng: 2 } };
  const r = plano(GDO.unirRuta(mia, base, nube));
  assert.deepStrictEqual(r, { quitados: ['b'], sumados: ['e'] });
  assert.strictEqual(mia.repartidorId, 'beto');
  assert.deepStrictEqual(plano(mia.pedidoIds), ['a', 'd', 'e']);
  assert.strictEqual(mia.estado, 'en_curso');
  assert.deepStrictEqual(plano(mia.progreso), { a: 'entregado' });
  assert.deepStrictEqual(plano(mia.choferPos), { lat: 1, lng: 2 });
  // Sin cambios en la nube no se toca nada de lo elegido.
  const igual = Object.assign(plano(base), { pedidoIds: ['a'], orden: ['a'] });
  GDO.unirRuta(igual, base, plano(base));
  assert.deepStrictEqual([plano(igual.pedidoIds), plano(igual.orden)], [['a'], ['a']]);
});

test('no entregado confirmado por la oficina: sale de activos; el del chofer sigue a la vista', () => {
  const { GDO, S, ids } = conRuta();
  const { activo, noEntregaConfirmada } = GDO.UI;
  // Lo marca el chofer: la oficina todavía tiene que decidir.
  Object.assign(S.pedido(ids[0]), { estado: 'no_entregado', historia: [{ est: 'no_entregado', detalle: 'No había nadie' }] });
  assert.deepStrictEqual([activo(S.pedido(ids[0])), noEntregaConfirmada(S.pedido(ids[0]))], [true, false]);
  // La oficina lo confirma.
  S.cerrarPedidoManual(ids[0], { estado: 'no_entregado', fecha: '2026-12-09' });
  assert.deepStrictEqual([activo(S.pedido(ids[0])), noEntregaConfirmada(S.pedido(ids[0]))], [false, true]);
  // Se cerró por error: al reabrirlo vuelve, y si el chofer lo marca otra vez queda a la vista.
  S.reasignarPedido(ids[0]);
  assert.strictEqual(activo(S.pedido(ids[0])), true);
  const p = S.pedido(ids[0]); p.estado = 'no_entregado'; p.historia.push({ est: 'no_entregado', detalle: '' });
  assert.strictEqual(activo(p), true);
  S.cerrarPedidoManual(ids[1], { estado: 'entregado' });
  assert.strictEqual(activo(S.pedido(ids[1])), false);
});
