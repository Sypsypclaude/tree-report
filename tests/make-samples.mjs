// 位置がわかっている見本写真を evals/samples/ に作る（読み取り側とは別に書いた、EXIFの書き込み器）
// 使い方: node tests/make-samples.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const base = readFileSync(new URL('../evals/samples/_base.jpg', import.meta.url));

function tiff({ le, date, offset, gps }) {
  // エントリを集めて、値領域を後ろに並べる
  const parts = []; // {ifd, entries:[{tag,type,count,bytes}]}
  const w16 = v => { const b = Buffer.alloc(2); le ? b.writeUInt16LE(v) : b.writeUInt16BE(v); return b; };
  const w32 = v => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(v) : b.writeUInt32BE(v); return b; };
  const ascii = s => ({ type: 2, count: s.length + 1, bytes: Buffer.from(s + '\0', 'latin1') });
  const rats = arr => ({ type: 5, count: arr.length, bytes: Buffer.concat(arr.flatMap(([n, d]) => [w32(n), w32(d)])) });
  const byte = v => ({ type: 1, count: 1, bytes: Buffer.from([v]) });
  const long = v => ({ type: 4, count: 1, bytes: w32(v) });
  const toDms = v => { v = Math.abs(v); const d = Math.floor(v), mf = (v - d) * 60, m = Math.floor(mf), s = (mf - m) * 60; return [[d, 1], [m, 1], [Math.round(s * 1e6), 1e6]]; };

  const ifd0 = [{ tag: 0x10F, ...ascii('Apple') }, { tag: 0x110, ...ascii('iPhone 16') }];
  const exif = [];
  if (date) exif.push({ tag: 0x9003, ...ascii(date) });
  if (offset) exif.push({ tag: 0x9011, ...ascii(offset) });
  const gpsE = [];
  if (gps) {
    gpsE.push({ tag: 1, ...ascii(gps.lat < 0 ? 'S' : 'N') }, { tag: 2, ...rats(toDms(gps.lat)) },
      { tag: 3, ...ascii(gps.lon < 0 ? 'W' : 'E') }, { tag: 4, ...rats(toDms(gps.lon)) });
    if (gps.alt != null) gpsE.push({ tag: 5, ...byte(gps.alt < 0 ? 1 : 0) }, { tag: 6, ...rats([[Math.round(Math.abs(gps.alt) * 10), 10]]) });
    if (gps.errorM != null) gpsE.push({ tag: 0x1F, ...rats([[Math.round(gps.errorM * 10), 10]]) });
  }
  const ifdSize = n => 2 + n * 12 + 4;
  const n0 = ifd0.length + (exif.length ? 1 : 0) + (gpsE.length ? 1 : 0);
  let off = 8 + ifdSize(n0);
  const exifOff = exif.length ? off : 0; if (exif.length) off += ifdSize(exif.length);
  const gpsOff = gpsE.length ? off : 0; if (gpsE.length) off += ifdSize(gpsE.length);
  if (exif.length) ifd0.push({ tag: 0x8769, ...long(exifOff) });
  if (gpsE.length) ifd0.push({ tag: 0x8825, ...long(gpsOff) });
  let dataOff = off; const data = [];
  const build = list => {
    list.sort((a, b) => a.tag - b.tag);
    const bufs = [w16(list.length)];
    for (const e of list) {
      let v;
      if (e.bytes.length <= 4) { v = Buffer.alloc(4); e.bytes.copy(v); }
      else { v = w32(dataOff); data.push(e.bytes); dataOff += e.bytes.length; if (dataOff % 2) { data.push(Buffer.alloc(1)); dataOff++; } }
      bufs.push(w16(e.tag), w16(e.type), w32(e.count), v);
    }
    bufs.push(w32(0));
    return Buffer.concat(bufs);
  };
  const head = Buffer.concat([Buffer.from(le ? 'II' : 'MM', 'latin1'), w16(42), w32(8)]);
  const b0 = build(ifd0), b1 = exif.length ? build(exif) : Buffer.alloc(0), b2 = gpsE.length ? build(gpsE) : Buffer.alloc(0);
  return Buffer.concat([head, b0, b1, b2, ...data]);
}

function jpegWith(t) {
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]);
  const len = Buffer.alloc(2); len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([base.subarray(0, 2), Buffer.from([0xFF, 0xE1]), len, payload, base.subarray(2)]);
}

const cases = [
  { file: 'tokyo-tower_le.jpg', le: true, date: '2026:11:21 15:38:45', offset: '+09:00', gps: { lat: 35.6585805, lon: 139.7454329, alt: 45.3, errorM: 4.7 } },
  { file: 'tokyo-tower_be.jpg', le: false, date: '2026:11:21 15:38:45', offset: '+09:00', gps: { lat: 35.6585805, lon: 139.7454329, alt: 45.3, errorM: 4.7 } },
  { file: 'sydney_south.jpg', le: true, date: '2025:01:02 08:00:00', offset: '+11:00', gps: { lat: -33.8567844, lon: 151.2152967, alt: 3.0, errorM: 12.0 } },
  { file: 'newyork_west.jpg', le: false, date: '2025:06:30 12:34:56', offset: '-04:00', gps: { lat: 40.6892494, lon: -74.0445004, alt: null, errorM: null } },
  { file: 'deadsea_below.jpg', le: true, date: '2024:03:03 10:10:10', offset: null, gps: { lat: 31.5590, lon: 35.4732, alt: -430.5, errorM: 65.0 } },
  { file: 'no-gps.jpg', le: true, date: '2026:11:21 15:38:45', offset: '+09:00', gps: null },
];
const expected = {};
for (const c of cases) {
  writeFileSync(new URL('../evals/samples/' + c.file, import.meta.url), jpegWith(tiff(c)));
  expected[c.file] = { date: c.date, offset: c.offset, gps: c.gps };
}
writeFileSync(new URL('../evals/samples/no-exif.jpg', import.meta.url), base);
expected['no-exif.jpg'] = { exif: false };
writeFileSync(new URL('../evals/samples/expected.json', import.meta.url), JSON.stringify(expected, null, 1));
console.log('作成:', Object.keys(expected).join(', '));
