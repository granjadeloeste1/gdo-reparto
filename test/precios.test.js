/* LA LISTA DE PRECIOS que se carga en Rutas (js/precios.js).
   Lo que se cuida: que de un costo y sus márgenes salgan los precios correctos, y que las dos listas
   publicadas (mayorista y minorista) tengan la MISMA forma y los mismos redondeos que las de la planilla.
   Los productos y costos de acá son inventados: la lista real (con costos) no va al repositorio. */
const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/precios.js');

const fila = (id, nombre, costo, esc, extra) => Object.assign({ id, nombre, costo, esc, min: true, mano: '', pres: '', desc: '', oculta: false, sinStock: false }, extra || {});
function ejemplo() {
  return { recargo: 0.10, cats: [
    { id: 'c1', titulo: 'TROZADO DE POLLO FRESCO', marca: ['$ X KG', '$ X KG', '$ X KG', ''], oculta: false, tablas: [
      { id: 't1', a: 'Precios x KG', b: 'Precio', cols: ['100 KG', '20 KG', '5 KG - MINIMO', ''], oculta: false, filas: [
        fila('a1', 'PATA MUSLO', '3000', ['B/0.8', 'E-200', 'B/0.75', ''], { desc: 'Fresca' }),
        fila('a2', 'ALITAS', '2000', ['B/0.8', 'B/0.8', 'B/0.8', ''], { sinStock: true }),
        fila('a3', 'CARCASA', '500', ['B/0.5', 'B/0.5', 'B/0.5', ''], { oculta: true }),
        fila('a4', 'PECHUGA', '4000', ['B/0.8', 'B/0.8', 'B/0.8', ''], { min: false }),
      ] }] },
    { id: 'c2', titulo: 'ELABORADOS', marca: ['', '', '', ''], oculta: false, tablas: [
      { id: 't2', a: 'MILANESAS', b: 'Precio', cols: ['25 KG', '5 KG', '1 KG', ''], oculta: false, filas: [
        fila('e1', 'MILANESA DE POLLO', '5000', ['B+1000', 'B/0.8', '7000', '']),
        fila('e2', 'SAL DE CAMPO - PARA POLLO', '', ['', '', '', ''], { mano: '1100' }),
      ] }] },
    { id: 'c3', titulo: 'BONDIOLA CONGELADA', marca: ['$ X CAJA', '$ X CAJA', '$ X CAJA', '$ X PIEZA'], oculta: false, tablas: [
      { id: 't3', a: 'PRECIOS X CAJA', b: '', cols: ['10 CAJAS', '5 CAJAS', '1 CAJA', ' 3 KG C/U APROX'], oculta: false, filas: [
        fila('b1', 'BONDIOLA X CAJA DE 25 KG', '100000', ['B/0.9', 'B/0.85', 'B/0.8', '(E/25)+250'], { pres: 'Caja de 25 kg' }),
        fila('b2', 'BONDIOLA PIEZA ENTERA', '', ['', '', '', ''], { mano: 'CEILING(@b1.F*1.1,100)', pres: '2,5 kg' }),
      ] }] },
    { id: 'c4', titulo: 'COMBOS', marca: ['', '', '$ X 1', ''], oculta: true, tablas: [
      { id: 't4', a: 'Producto', b: '', cols: ['', '', 'X 1', ''], oculta: false, filas: [fila('k1', 'COMBO AHORRO', '', ['', '', '100000', ''])] }] },
  ] };
}

test('las cuentas: margen, suma, otra columna, otro producto y redondeos', () => {
  const v = P.calcularLista(ejemplo());
  assert.deepStrictEqual([v.a1.B, v.a1.C, v.a1.D, v.a1.E, v.a1.F], [3000, 3750, 3800, 4000, '']);
  assert.strictEqual(v.e1.C, 6000);
  assert.strictEqual(v.b1.F, 5250);
  assert.strictEqual(v.b2.H, 5800, 'la pieza copia el precio de la caja y redondea a $100');
  assert.strictEqual(P.calcular('(B/0.9)/6', () => 5400), 1000);
  assert.strictEqual(P.calcular('CEILING(CEILING(E,100)*1.1,500)', () => 12345), 14000);
  assert.strictEqual(P.calcular('=+B*1,21'.replace(',', '.'), () => 100), 121);
  assert.throws(() => P.calcular('B/', () => 1));
  assert.throws(() => P.calcular('B/0', () => 1), /no da un número/);
});

test('una cuenta rota o que se llama a sí misma se avisa y no deja guardar', () => {
  const L = ejemplo();
  L.cats[0].tablas[0].filas[0].esc = ['D', 'C', 'B/(', ''];
  const v = P.calcularLista(L);
  assert.ok(v.a1.errores.C && v.a1.errores.E);
  assert.ok(P.validar(L).length >= 2);
  assert.deepStrictEqual(P.validar(ejemplo()), []);
  const M = ejemplo(); M.cats[0].tablas[0].filas[0].nombre = ' ';
  assert.match(P.validar(M)[0], /sin nombre/);
  const N = ejemplo(); N.cats[2].tablas[0].filas[1].mano = '@noexiste.F';
  assert.ok(P.validar(N).length === 1);
});

test('lo que se escribe a mano se entiende: miles con punto, coma decimal, signo $', () => {
  assert.strictEqual(P.normalizar('$ 4.700'), '4700');
  assert.strictEqual(P.normalizar('6.106,67'), '6106.67');
  assert.strictEqual(P.normalizar('12,5'), '12.5');
  assert.strictEqual(P.normalizar('=b / 0,75'), 'B/0.75');
  assert.strictEqual(P.normalizar(''), '');
  assert.deepStrictEqual(P.leerCuenta('B/0.75'), { tipo: 'margen', pct: 25 });
  assert.deepStrictEqual(P.leerCuenta('B/0.59'), { tipo: 'margen', pct: 41 });
  assert.deepStrictEqual(P.leerCuenta('B+5000'), { tipo: 'suma', valor: 5000 });
  assert.deepStrictEqual(P.leerCuenta('3000'), { tipo: 'mano', valor: 3000 });
  assert.strictEqual(P.leerCuenta('(E/0.9)/6').tipo, 'especial');
  for (const c of ['B/0.75', 'B/0.59', 'B/0.875', 'B+5000', '3000']) assert.strictEqual(P.armarCuenta(P.leerCuenta(c)), c, c);
  assert.throws(() => P.armarCuenta({ tipo: 'margen', pct: 100 }));
});

test('lista MAYORISTA publicada: misma forma que la de la planilla, sin costos, sin ocultos ni sin stock', () => {
  const may = P.feedMayorista(ejemplo());
  assert.deepStrictEqual(may.map((s) => s.title), ['TROZADO DE POLLO FRESCO', 'ELABORADOS', 'BONDIOLA CONGELADA']);
  assert.deepStrictEqual(may[0].tables[0], { brand: null, sub: null, headers: ['Precios x KG', '100 KG', '20 KG', '5 KG - MINIMO', ''],
    rows: [{ p: 'PATA MUSLO', v: [3800, 3800, 4000, null], d: 'Fresca' }, { p: 'PECHUGA', v: [5000, 5000, 5000, null] }] });
  assert.strictEqual(may[1].tables[0].sub, 'MILANESAS');
  assert.deepStrictEqual(may[1].tables[0].headers, ['PRECIOS X KILO', '25 KG', '5 KG', '1 KG', '']);
  assert.deepStrictEqual(may[1].tables[0].rows, [{ p: 'MILANESA DE POLLO', v: [6000, 6300, 7000, null] }]);
  assert.deepStrictEqual(may[2].tables[0].rows, [{ p: 'BONDIOLA X CAJA DE 25 KG', v: [111200, 117700, 125000, 5300] }]);
  assert.ok(!/costo|100000|"3000"/.test(JSON.stringify(may)), 'el costo no se publica nunca');
});

test('lista MINORISTA publicada: trozado 5/3/1 kg, elaborados 1/2/5 kg, precio a mano, sabores y formas', () => {
  const min = P.feedMinorista(ejemplo());
  const de = (n) => min.filter((p) => p.nombre === n).map((p) => p.variedad + ' ' + p.precio);
  assert.deepStrictEqual(de('PATA MUSLO'), ['5 kg 4400', '3 kg 4900', '1 kg 5400']);
  assert.deepStrictEqual(de('MILANESA DE POLLO'), ['1 kg 8000', '2 kg 7500', '5 kg 7000']);
  assert.deepStrictEqual(de('SAL DE CAMPO'), ['PARA POLLO 1100'], 'el guion separa el sabor solo con precio a mano');
  assert.deepStrictEqual(de('BONDIOLA X CAJA DE 25 KG'), ['Caja de 25 kg 137500'], 'la caja toma el precio de la columna de la caja, no el de la pieza');
  assert.deepStrictEqual(de('BONDIOLA PIEZA ENTERA'), ['2.5 kg 5800']);
  assert.deepStrictEqual(min.map((p) => p.nombre).filter((n) => /ALITAS|CARCASA|PECHUGA|COMBO/.test(n)), []);
  assert.deepStrictEqual(min[0], { cat: 'TROZADO DE POLLO FRESCO', sub: 'TROZADO DE POLLO FRESCO', nombre: 'PATA MUSLO', desc: 'Fresca', variedad: '5 kg', precio: 4400 });
  assert.strictEqual(min.filter((p) => p.nombre === 'MILANESA DE POLLO')[0].sub, 'MILANESAS');
  // Lo que muestra la pantalla por producto es lo mismo que se publica.
  const por = P.minoristaPorProducto(ejemplo());
  assert.deepStrictEqual(por.a1, [{ variedad: '5 kg', precio: 4400 }, { variedad: '3 kg', precio: 4900 }, { variedad: '1 kg', precio: 5400 }]);
  assert.strictEqual(por.a2, undefined);
  assert.deepStrictEqual(P.mayoristaPorProducto(ejemplo()).b1, [111200, 117700, 125000, 5300]);
});

test('sin stock: un toque lo saca de las dos listas y otro lo devuelve', () => {
  const L = ejemplo(), a1 = L.cats[0].tablas[0].filas[0];
  a1.sinStock = true;
  assert.ok(!JSON.stringify(P.feedMayorista(L)).includes('PATA MUSLO'));
  assert.ok(!JSON.stringify(P.feedMinorista(L)).includes('PATA MUSLO'));
  a1.sinStock = false;
  assert.deepStrictEqual(P.feedMayorista(L), P.feedMayorista(ejemplo()));
  assert.deepStrictEqual(P.feedMinorista(L), P.feedMinorista(ejemplo()));
});

test('comparar con la planilla: avisa precio distinto, producto que falta y cambio de orden', () => {
  const a = P.feedMayorista(ejemplo()), b = P.feedMayorista(ejemplo());
  assert.deepStrictEqual(P.compararMayorista(a, b), []);
  b[0].tables[0].rows[0].v[2] = 4100;
  assert.match(P.compararMayorista(a, b)[0], /PATA MUSLO: precios/);
  const L = ejemplo(); L.cats[1].tablas[0].filas.pop();
  const m1 = P.feedMinorista(ejemplo()), m2 = P.feedMinorista(L);
  assert.deepStrictEqual(P.compararMinorista(m1, m2), ['Solo en Rutas: ELABORADOS › MILANESAS › SAL DE CAMPO › PARA POLLO']);
  assert.deepStrictEqual(P.compararMinorista(m1, m1.slice().reverse()), ['Los productos son los mismos pero cambia el orden']);
});

test('no se puede borrar un producto del que depende el precio de otro', () => {
  assert.deepStrictEqual(P.usadoPor(ejemplo(), 'b1'), ['BONDIOLA PIEZA ENTERA']);
  assert.deepStrictEqual(P.usadoPor(ejemplo(), 'a1'), []);
});

test('margen de la tabla: un % por columna mueve toda la línea; cada categoría el suyo', () => {
  const l = ejemplo();
  l.cats[0].tablas[0].margen = ['20', '30', '40', ''];
  l.cats[0].tablas[0].filas[3].esc = ['%', '%', '%', ''];        // PECHUGA, costo 4000
  l.cats[1].tablas[0].margen = ['', '', '50', ''];
  l.cats[1].tablas[0].filas[0].esc[2] = '%';                     // MILANESA, costo 5000
  const v = P.calcularLista(l);
  assert.deepStrictEqual([v.a4.C, Math.round(v.a4.D), Math.round(v.a4.E)], [5000, 5714, 6667]);
  assert.strictEqual(v.e1.E, 10000);
  assert.deepStrictEqual([v.a1.C, v.a1.E], [3750, 4000], 'el que tiene su propia cuenta no se mueve');
  assert.deepStrictEqual(P.validar(l), []);
  l.cats[0].tablas[0].margen[0] = '25';
  assert.strictEqual(Math.round(P.calcularLista(l).a4.C), 5333, 'cambia el margen de la tabla y cambia el precio');
  assert.strictEqual(P.leerCuenta('%').tipo, 'tabla');
  assert.strictEqual(P.armarCuenta({ tipo: 'tabla' }), '%');
  l.cats[0].tablas[0].margen[0] = '';
  assert.ok(P.validar(l).some((x) => /PECHUGA/.test(x)), 'sin margen en la tabla, el producto que lo usa no deja guardar');
  l.cats[0].tablas[0].margen[0] = '120';
  assert.ok(P.validar(l).some((x) => /entre 1 y 99/.test(x)));
});
