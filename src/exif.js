// 写真の撮影情報（EXIF）から日時と位置を読む。JPEG / HEIC 共通。
// 「Exif\0\0」の直後にある TIFF 形式のデータを探して読む。
// 戻り値: { exif:boolean, make, model, date:"YYYY:MM:DD HH:MM:SS"|null, offset:"+09:00"|null,
//          gps: { lat, lon, errorM, alt } | null }

function findTiff(u8) {
  for (let i = 0; i < u8.length - 10; i++) {
    if (u8[i] === 0x45 && u8[i + 1] === 0x78 && u8[i + 2] === 0x69 && u8[i + 3] === 0x66 &&
        u8[i + 4] === 0 && u8[i + 5] === 0) {
      const t = i + 6;
      const le = u8[t] === 0x49 && u8[t + 1] === 0x49 && u8[t + 2] === 0x2A && u8[t + 3] === 0;
      const be = u8[t] === 0x4D && u8[t + 1] === 0x4D && u8[t + 2] === 0 && u8[t + 3] === 0x2A;
      if (le || be) return t;
    }
  }
  return -1;
}

export function readExif(buf) {
  const u8 = new Uint8Array(buf);
  const t = findTiff(u8);
  if (t < 0) return { exif: false, date: null, offset: null, gps: null };
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const le = u8[t] === 0x49;
  const ok = (o, n) => t + o >= 0 && t + o + n <= u8.length;
  const u16 = o => dv.getUint16(t + o, le);
  const u32 = o => dv.getUint32(t + o, le);

  function readIfd(off) {
    const out = {};
    if (!off || !ok(off, 2)) return out;
    const n = u16(off);
    for (let k = 0; k < n; k++) {
      const e = off + 2 + k * 12;
      if (!ok(e, 12)) break;
      const tag = u16(e), type = u16(e + 2), cnt = u32(e + 4), vo = e + 8;
      const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] || 0;
      const p = size * cnt > 4 ? u32(vo) : vo;
      if (!size || !ok(p, size * cnt)) continue;
      let val;
      if (type === 2) {
        let s = '';
        for (let j = 0; j < cnt; j++) { const c = u8[t + p + j]; if (!c) break; s += String.fromCharCode(c); }
        val = s.trim();
      } else if (type === 5) {
        val = [];
        for (let j = 0; j < cnt; j++) { const d = u32(p + j * 8 + 4); val.push(d ? u32(p + j * 8) / d : NaN); }
      } else if (type === 3) val = cnt === 1 ? u16(p) : Array.from({ length: cnt }, (_, j) => u16(p + j * 2));
      else if (type === 4) val = u32(p);
      else if (type === 1 || type === 7) val = cnt === 1 ? u8[t + p] : u8.slice(t + p, t + p + cnt);
      else continue;
      out[tag] = val;
    }
    return out;
  }

  const r = { exif: true, make: null, model: null, date: null, offset: null, gps: null };
  if (!ok(4, 4)) return r;
  const i0 = readIfd(u32(4));
  r.make = i0[0x10F] || null;
  r.model = i0[0x110] || null;
  r.date = i0[0x132] || null;
  if (i0[0x8769]) {
    const ex = readIfd(i0[0x8769]);
    r.date = ex[0x9003] || ex[0x9004] || r.date;
    r.offset = ex[0x9011] || ex[0x9010] || null;
  }
  if (i0[0x8825]) {
    const g = readIfd(i0[0x8825]);
    const dms = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? a[0] + a[1] / 60 + a[2] / 3600 : null;
    let lat = dms(g[2]), lon = dms(g[4]);
    if (lat != null && lon != null && lat <= 90 && lon <= 180 && !(lat === 0 && lon === 0)) {
      if (g[1] === 'S') lat = -lat;
      if (g[3] === 'W') lon = -lon;
      let alt = Array.isArray(g[6]) && Number.isFinite(g[6][0]) ? g[6][0] : null;
      if (alt != null && g[5] === 1) alt = -alt;
      const err = Array.isArray(g[0x1F]) && Number.isFinite(g[0x1F][0]) ? g[0x1F][0] : null;
      r.gps = { lat: round(lat, 7), lon: round(lon, 7), errorM: err == null ? null : round(err, 1), alt: alt == null ? null : round(alt, 1) };
    }
  }
  return r;
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
