// 地図のベクトルタイル（Mapbox Vector Tile = protobuf）を読む最小限の部品
// 使うのは レイヤー名・地物の属性・形（点／面）だけ
function reader(buf) {
  let pos = 0;
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const varint = () => {
    let v = 0, mul = 1, b;
    do { b = u8[pos++]; v += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
    return v;
  };
  return {
    get end() { return pos >= u8.length; },
    get pos() { return pos; },
    varint,
    tag() { const t = varint(); return [t >>> 3, t & 7]; },
    bytes() { const n = varint(); const s = u8.subarray(pos, pos + n); pos += n; return s; },
    skip(w) {
      if (w === 0) varint();
      else if (w === 1) pos += 8;
      else if (w === 2) pos += varint();
      else if (w === 5) pos += 4;
      else throw new Error('mvt: wire ' + w);
    },
    f64() { const v = new DataView(u8.buffer, u8.byteOffset + pos, 8).getFloat64(0, true); pos += 8; return v; },
    f32() { const v = new DataView(u8.buffer, u8.byteOffset + pos, 4).getFloat32(0, true); pos += 4; return v; },
  };
}
const td = new TextDecoder();
const zz = n => (n >>> 1) ^ -(n & 1);

function readValue(b) {
  const r = reader(b); let v = null;
  while (!r.end) {
    const [f, w] = r.tag();
    if (f === 1) v = td.decode(r.bytes());
    else if (f === 2) v = r.f32();
    else if (f === 3) v = r.f64();
    else if (f === 4 || f === 5) v = r.varint();
    else if (f === 6) v = zz(r.varint());
    else if (f === 7) v = !!r.varint();
    else r.skip(w);
  }
  return v;
}

// 形を [[ [x,y], ... ], ...]（輪の並び）にする
function geometry(cmds) {
  const rings = []; let ring = null, x = 0, y = 0, i = 0;
  while (i < cmds.length) {
    const c = cmds[i++], id = c & 7, n = c >> 3;
    if (id === 7) { if (ring && ring.length) ring.push(ring[0]); continue; }
    for (let k = 0; k < n; k++) {
      x += zz(cmds[i++]); y += zz(cmds[i++]);
      if (id === 1) { ring = [[x, y]]; rings.push(ring); } else ring.push([x, y]);
    }
  }
  return rings;
}

// 必要なレイヤーだけ読む。戻り値 { レイヤー名: { extent, features: [{ type, props, rings }] } }
export function readTile(buf, want) {
  const r = reader(buf), out = {};
  while (!r.end) {
    const [f, w] = r.tag();
    if (f !== 3) { r.skip(w); continue; }
    const lr = reader(r.bytes());
    let name = '', extent = 4096; const keys = [], vals = [], feats = [];
    while (!lr.end) {
      const [lf, lw] = lr.tag();
      if (lf === 1) name = td.decode(lr.bytes());
      else if (lf === 2) feats.push(lr.bytes());
      else if (lf === 3) keys.push(td.decode(lr.bytes()));
      else if (lf === 4) vals.push(readValue(lr.bytes()));
      else if (lf === 5) extent = lr.varint();
      else lr.skip(lw);
    }
    if (want && !want.includes(name)) continue;
    out[name] = {
      extent,
      features: feats.map(fb => {
        const fr = reader(fb); let type = 0, tags = [], cmds = [];
        while (!fr.end) {
          const [ff, fw] = fr.tag();
          if (ff === 2 || ff === 4) {
            const pr = reader(fr.bytes()), arr = [];
            while (!pr.end) arr.push(pr.varint());
            if (ff === 2) tags = arr; else cmds = arr;
          } else if (ff === 3) type = fr.varint();
          else fr.skip(fw);
        }
        const props = {};
        for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
        return { type, props, rings: geometry(cmds) };
      }),
    };
  }
  return out;
}

// 点が面の中にあるか（偶奇規則。穴も正しく扱える）
export function inPolygon(rings, px, py) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
export function ringArea(rings) {
  let a = 0;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}
