// Teléfono del pedido (30-dic-2026): formato único para los avisos.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'extras.js'), 'utf8');
const normalizar = vm.runInNewContext('(' + src.match(/function normalizar\(raw\) \{[\s\S]*?\n  \}/)[0] + ')');

test('normaliza el teléfono a 11 + 8 números', () => {
  for (const t of ['11 5000 1099', '15 5000-1099', '+54 9 11 5000-1099', '011 15 5000 1099', '01150001099', '50001099', '5491150001099']) assert.strictEqual(normalizar(t), '1150001099', t);
});
test('otra característica y otro país sirven; lo incompleto no', () => {
  for (const [t, n] of [['0220 412 1136', '2204121136'], ['220 15 4121136', '2204121136'], ['02324 15 412113', '2324412113'], ['+598 99 123 456', '+59899123456'], ['59899123456', '+59899123456'], ['+34 612 345 678', '+34612345678'], ['+1 305 555 0123', '+13055550123']]) assert.strictEqual(normalizar(t), n, t);
  for (const t of ['', '5000109', '115000109', '11500010999', 'abc']) assert.strictEqual(normalizar(t), '', t);
});
