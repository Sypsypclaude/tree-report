// 店名・施設名・住所から場所を探す
// 1) OpenStreetMap の Nominatim（店名や施設に強い）  2) 見つからなければ国土地理院の住所検索
// 送るのは入力した文字（と、近くを優先するためのおおまかな範囲）だけ。写真は送らない。
let lastAt = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));

function shortAddr(display, name) {
  const skip = /^(日本|\d{3}-?\d{4}|\d+)$/;
  const parts = display.split(',').map(s => s.trim()).filter(s => s && s !== name && !skip.test(s));
  // 小さい順に並んでいるので、市区町村と町名だけ拾って大きい順に
  const city = parts.find(p => /[区市町村]$/.test(p) && !/丁目$/.test(p));
  const town = parts.find(p => /丁目$|町$/.test(p)) || parts[1];
  return [city, town && town !== city ? town : ''].filter(Boolean).join(' ') || parts.slice(0, 2).join(' ');
}

async function nominatim(q, near) {
  const gap = Date.now() - lastAt; if (gap < 1100) await wait(1100 - gap); // 1秒に1回まで（利用ルール）
  lastAt = Date.now();
  const u = new URL('https://nominatim.openstreetmap.org/search');
  u.search = new URLSearchParams({ format: 'jsonv2', q, 'accept-language': 'ja', limit: '8' });
  if (near) { const d = 0.6; u.searchParams.set('viewbox', `${near.lon - d},${near.lat + d},${near.lon + d},${near.lat - d}`); }
  const r = await fetch(u); if (!r.ok) throw new Error('search ' + r.status);
  const seen = new Set();
  return (await r.json()).map(x => {
    const name = x.name || x.display_name.split(',')[0];
    return { name, addr: shortAddr(x.display_name, name), lat: +x.lat, lon: +x.lon };
  }).filter(c => { const k = c.name + c.addr; if (seen.has(k)) return false; seen.add(k); return true; });
}

async function gsi(q) {
  const r = await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('search ' + r.status);
  return (await r.json()).slice(0, 8).map(f => ({ name: f.properties.title, addr: '', lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }));
}

export async function searchPlaces(q, near) {
  q = q.trim(); if (!q) return [];
  if (!navigator.onLine) throw new Error('オフラインのため検索できません');
  let list = [];
  try { list = await nominatim(q, near); } catch {}
  if (!list.length) { try { list = await gsi(q); } catch {} }
  // 近い順に並べる（場所の手がかりがあるとき）
  if (near && list.length > 1) {
    const d = c => (c.lat - near.lat) ** 2 + ((c.lon - near.lon) * Math.cos(near.lat * Math.PI / 180)) ** 2;
    list.sort((a, b) => d(a) - d(b));
  }
  return list;
}
