const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const game = process.argv[2] || path.join(__dirname, '../Game');
const context = vm.createContext({ window: { locales: {} } });
for (const script of ['Locales/zh-Hans.js', 'Locales/zh-Hant.js', 'portraits.js']) {
  vm.runInContext(fs.readFileSync(path.join(game, script), 'utf8'), context);
}
const names = context.window.locales['zh-Hans'].names;
assert.equal(names.length, 352);
assert.equal(names.length, context.window.locales['zh-Hant'].names.length);
const sheets = vm.runInContext('sheets', context);
const portrait = vm.runInContext('portrait', context);
const used = new Set();
for (const [page, ids] of Object.entries(sheets)) {
  assert(Number.isInteger(Math.sqrt(ids.length)), 'square atlas ' + page);
  const image = fs.readFileSync(path.join(game, 'Art', 'a' + page + '.jpg'));
  assert.equal(image.readUInt16BE(0), 0xffd8);
  for (const id of ids.filter((id) => id >= 0)) {
    assert(!used.has(id), 'duplicate portrait for officer ' + id);
    used.add(id);
  }
}
const faces = names.map((name, id) => {
  assert(name && context.window.locales['zh-Hant'].names[id] && used.has(id));
  return portrait({ id });
});
assert.equal(used.size, faces.length);
assert.equal(new Set(faces).size, faces.length);
const hoof = fs.readFileSync(path.join(game, 'Audio', 'hooves.wav'));
assert.equal(hoof.toString('ascii', 0, 4), 'RIFF');
assert.equal(hoof.toString('ascii', 8, 12), 'WAVE');
assert.equal(hoof.readUInt32LE(24), 44100);
assert(hoof.length > 4410 && hoof.subarray(44).some((sample) => sample !== 0));
console.log('352 individual portraits across both languages and the hoofbeat audio verified.');
