/* LOS ARCHIVOS DEL PANEL: que estén todos cargados, en orden, y que lo que se partió siga conectado.
   Al partir un archivo grande es fácil olvidarse de sumarlo a index.html o a la copia sin conexión (sw.js):
   en ese caso el panel abre, pero un botón deja de andar o no funciona sin señal. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { panelConLista, RAIZ } = require('./_panel');

const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const enDisco = ['js', 'js/views'].flatMap((d) => fs.readdirSync(path.join(RAIZ, d)).filter((f) => f.endsWith('.js')).map((f) => d + '/' + f));
const enIndex = [...leer('index.html').matchAll(/<script src="(js\/[^"]+)"/g)].map((m) => m[1]);
const enSW = [...leer('sw.js').matchAll(/'(js\/[^']+\.js)'/g)].map((m) => m[1]);

test('todo archivo de js/ está en index.html y en la copia sin conexión (sw.js)', () => {
  assert.deepStrictEqual(enDisco.filter((f) => !enIndex.includes(f)), [], 'falta en index.html');
  assert.deepStrictEqual(enDisco.filter((f) => !enSW.includes(f)), [], 'falta en sw.js');
  assert.deepStrictEqual(enIndex.filter((f) => !enDisco.includes(f)), [], 'index.html pide un archivo que no existe');
  assert.deepStrictEqual(enSW.filter((f) => !enDisco.includes(f)), [], 'sw.js guarda un archivo que no existe');
});

test('admin.js va antes que sus partes (admin-*.js), y el formulario de pedido antes que importar', () => {
  const pos = (f) => enIndex.indexOf('js/views/' + f);
  for (const f of ['admin-pedido.js', 'admin-acciones.js', 'admin-importar.js', 'admin-usuarios.js']) assert.ok(pos(f) > pos('admin.js'), f + ' tiene que ir después de admin.js');
  assert.ok(pos('admin-importar.js') > pos('admin-pedido.js'));
  assert.ok(pos('app.js') === -1 && enIndex.indexOf('js/app.js') > pos('admin-usuarios.js'), 'app.js va al final');
});

test('las pantallas y ventanas de Pedidos siguen todas en su lugar después de partir admin.js', () => {
  // Se cargan en el mismo orden que index.html.
  const admin = enIndex.filter((f) => /^js\/views\/admin/.test(f));
  const { GDO } = panelConLista({ extra: admin });
  const V = GDO.Views;
  for (const n of ['dashboard', 'pedidos', 'usuarios', 'vehiculos', 'pedidoModal', 'importModal', 'ocrPedidoModal', 'reprogramarRetiroModal',
    'renderRetirosTabla', 'asignacionModal', 'retiradoModal', 'cerrarManualModal', 'modalidadModal', 'podModal', 'wppModal']) {
    assert.strictEqual(typeof V[n], 'function', 'falta GDO.Views.' + n);
  }
  for (const n of ['pedidoModal', 'isoHoy', 'noRetirado']) assert.strictEqual(typeof GDO[n], 'function', 'falta GDO.' + n);
  // El puente entre las partes: nada quedó sin definir.
  for (const [n, v] of Object.entries(GDO._adm)) assert.notStrictEqual(v, undefined, 'GDO._adm.' + n + ' quedó vacío');
  for (const n of ['go', 'efFechaEntrega', 'isoHoy', 'FRANJAS', 'vendedoresConocidos', 'bloqueadoVend', 'montarLinkVendedor',
    'pedidoModal', 'importModal', 'ocrPedidoModal', 'retiradoModal', 'cerrarManualModal', 'modalidadModal', 'asignacionModal', 'podModal', 'wppModal']) {
    assert.ok(GDO._adm[n], 'falta GDO._adm.' + n);
  }
  assert.strictEqual(GDO.isoHoy(new Date(2026, 11, 7, 23, 30)), '2026-12-07');
  assert.strictEqual(GDO.FRANJAS_RETIRO.length, 7);
});
