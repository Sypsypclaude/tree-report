// 店名・施設名・住所から場所を探す（厳密版）
// 1) OpenStreetMap の Nominatim：店・施設そのものの位置（建物の中心）を使う。道路・通路は除外。
//    入力した言葉がすべて「名前＋住所」に含まれる候補だけを残す。
// 2) 見つからなければ国土地理院の住所検索（住所の入力向け）
// 送るのは入力した文字（と、近くを優先するための範囲）だけ。写真は送らない。
let lastAt = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));

const PREF = ['', '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

// 比べるための正規化（全角半角・大文字小文字・空白・中黒の違いをなくす）
export const norm = s => (s || '').normalize('NFKC').toLowerCase().replace(/[\s・･\-‐ー－]/g, '');

// 道路・通路・階段・駐車場の出入口などは「店の場所」ではないので除く
const SKIP_CLASS = new Set(['highway', 'railway', 'waterway', 'route']);

export function osmToCandidate(x) {
  const a = x.address || {};
  const name = x.name || (x.display_name || '').split(',')[0];
  const lvl4 = a['ISO3166-2-lvl4'] || '';
  const pref = a.province || a.state || (/^JP-(\d\d)$/.test(lvl4) ? PREF[+lvl4.slice(3)] : '');
  const city = [a.city, a.town, a.village, a.city_district].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join('');
  const chome = a.neighbourhood || a.administrative || a.suburb || a.quarter || '';
  const house = a.house_number || '';
  const addr = [pref + city + chome, house].filter(Boolean).join('');
  return { name, addr, house, lat: +x.lat, lon: +x.lon, kind: x.category || x.class || '', source: 'osm' };
}

export function matches(c, q) {
  const hay = norm(c.name + c.addr);
  return q.split(/[\s　]+/).map(norm).filter(Boolean).every(t => hay.includes(t));
}

async function nominatim(q, near) {
  const gap = Date.now() - lastAt; if (gap < 1100) await wait(1100 - gap); // 1秒に1回まで（利用ルール）
  lastAt = Date.now();
  const u = new URL('https://nominatim.openstreetmap.org/search');
  u.search = new URLSearchParams({ format: 'jsonv2', q, 'accept-language': 'ja', limit: '15', addressdetails: '1' });
  if (near) { const d = 0.6; u.searchParams.set('viewbox', `${near.lon - d},${near.lat + d},${near.lon + d},${near.lat - d}`); }
  const r = await fetch(u); if (!r.ok) throw new Error('search ' + r.status);
  const seen = new Set();
  return (await r.json())
    .filter(x => !SKIP_CLASS.has(x.category || x.class))
    .map(osmToCandidate)
    .filter(c => matches(c, q))
    .filter(c => { const k = norm(c.name + c.addr); if (seen.has(k)) return false; seen.add(k); return true; });
}

async function gsi(q) {
  const r = await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('search ' + r.status);
  return (await r.json()).filter(f => matches({ name: f.properties.title, addr: '' }, q)).slice(0, 8)
    .map(f => ({ name: f.properties.title, addr: f.properties.title, house: '', lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], kind: 'address', source: 'gsi' }));
}

export async function searchPlaces(q, near) {
  q = q.trim(); if (!q) return [];
  if (!navigator.onLine) throw new Error('オフラインのため検索できません');
  let list = [];
  try { list = await nominatim(q, near); } catch {}
  if (!list.length) { try { list = await gsi(q); } catch {} }
  if (near && list.length > 1) {
    const d = c => (c.lat - near.lat) ** 2 + ((c.lon - near.lon) * Math.cos(near.lat * Math.PI / 180)) ** 2;
    list.sort((a, b) => d(a) - d(b));
  }
  return list;
}
