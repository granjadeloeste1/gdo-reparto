// Teléfono del pedido (30-dic-2026): formato único de 10 números para los avisos.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'extras.js'), 'utf8');
const normalizar = vm.runInNewContext('(' + src.match(/function normalizar\(raw\) \{[\s\S]*?\n  \}/)[0] + ')');

test('normaliza el teléfono a 11 + 8 números', () => {
  for (const t of ['11 5000 1099', '15 5000-1099', '+54 9 11 5000-1099', '011 15 5000 1099', '01150001099', '50001099', '5491150001099']) assert.strictEqual(normalizar(t), '1150001099', t);
});
test('otra característica sirve; lo incompleto no', () => {
  assert.strictEqual(normalizar('0220 412 1136'), '2204121136');
  for (const t of ['', '5000109', '115000109', '11500010999', 'abc']) assert.strictEqual(normalizar(t), '', t);
});
