// E1: 見本写真の位置を正しく読めるか。 node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readExif } from '../src/exif.js';

const dir = new URL('../evals/samples/', import.meta.url);
const expected = JSON.parse(readFileSync(new URL('expected.json', dir)));
const TOL = 0.00001; // 約1m

for (const [file, exp] of Object.entries(expected)) {
  test(file, () => {
    const buf = readFileSync(new URL(file, dir));
    const r = readExif(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    if (exp.exif === false) { assert.equal(r.exif, false); assert.equal(r.gps, null); return; }
    assert.equal(r.exif, true);
    assert.equal(r.date, exp.date);
    assert.equal(r.offset, exp.offset);
    if (!exp.gps) { assert.equal(r.gps, null); return; }
    assert.ok(Math.abs(r.gps.lat - exp.gps.lat) <= TOL, `lat ${r.gps.lat} vs ${exp.gps.lat}`);
    assert.ok(Math.abs(r.gps.lon - exp.gps.lon) <= TOL, `lon ${r.gps.lon} vs ${exp.gps.lon}`);
    assert.equal(r.gps.alt, exp.gps.alt);
    assert.equal(r.gps.errorM, exp.gps.errorM);
  });
}

test('壊れたデータでも落ちない', () => {
  const u8 = new Uint8Array(200); u8.set([0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2A, 0, 0xFF, 0xFF, 0xFF, 0x7F], 0);
  assert.doesNotThrow(() => readExif(u8.buffer));
});
