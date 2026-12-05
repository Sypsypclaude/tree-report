// 撮影地点の施設名（公園・神社・学校・店など）を OpenStreetMap から探す
// 1) その地点を囲む施設（例：浅草寺、代々木公園）→ いちばん小さいもの
// 2) 囲む施設がなければ、40m 以内のいちばん近い施設 →「〇〇付近」
// 3) Overpass が止まっているときは地図タイルの施設データで代わりに探す（「付近」）
// Overpass API へは座標だけ、予備の地図タイルはタイル番号だけを送る。写真は送らない。
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
export const NEAR_M = 40;

// 施設とみなさないもの
const JUNK_AMENITY = new Set(['parking', 'parking_space', 'parking_entrance', 'bicycle_parking', 'motorcycle_parking', 'bench', 'waste_basket',
  'waste_disposal', 'recycling', 'vending_machine', 'toilets', 'drinking_water', 'telephone', 'post_box', 'atm', 'shelter', 'fountain',
  'clock', 'photo_booth', 'charging_station', 'smoking_area', 'loading_dock', 'grit_bin', 'letter_box', 'water_point']);
const JUNK_TOURISM = new Set(['information', 'artwork', 'picnic_site', 'photopoint']);
const JUNK_HISTORIC = new Set(['memorial', 'boundary_stone', 'milestone', 'wayside_shrine', 'wayside_cross', 'marker']);
const JUNK_LANDUSE = new Set(['farmland', 'grass', 'meadow', 'forest', 'orchard', 'allotments']);

// 施設らしさ：2＝施設、1＝建物・団地など、0＝施設ではない
export function facilityRank(t = {}) {
  if (!t.name) return 0;
  if (t.boundary && !t.amenity && !t.leisure && !t.tourism) return 0;          // 行政区・時刻帯など
  if (t.place || t.highway || t.railway === 'platform' || t.public_transport === 'platform') return 0;
  if (t.amenity && !JUNK_AMENITY.has(t.amenity)) return 2;
  if (t.leisure || t.shop || t.office || t.healthcare || t.club) return 2;
  if (t.tourism && !JUNK_TOURISM.has(t.tourism)) return 2;
  if (t.historic && !JUNK_HISTORIC.has(t.historic)) return 2;
  if (t.railway === 'station' || t.public_transport === 'station' || t.aeroway === 'aerodrome') return 2;
  if (t.landuse === 'cemetery' || t.landuse === 'religious') return 2;
  if (t.landuse && !JUNK_LANDUSE.has(t.landuse)) return 1;
  if (t.building) return 1;
  return 0;
}

const nameOf = t => t['name:ja'] || t.name;
const bboxSize = b => (b.maxlat - b.minlat) * (b.maxlon - b.minlon);
function dist(lat, lon, la, lo) {
  const k = Math.cos(lat * Math.PI / 180);
  return Math.hypot((la - lat) * 111320, (lo - lon) * 111320 * k);
}

// Overpass の結果から施設名を1つ選ぶ。見つからなければ null
export function pickFacility(elements, lat, lon) {
  const inside = [], near = [];
  for (const e of elements || []) {
    const rank = facilityRank(e.tags);
    if (!rank) continue;
    if (e.bounds) inside.push({ name: nameOf(e.tags), rank, size: bboxSize(e.bounds) });
    else {
      const p = e.center || (e.lat != null ? { lat: e.lat, lon: e.lon } : null);
      if (!p) continue;
      const d = dist(lat, lon, p.lat, p.lon);
      if (d <= NEAR_M) near.push({ name: nameOf(e.tags), rank, d });
    }
  }
  inside.sort((a, b) => (b.rank - a.rank) || (a.size - b.size));
  if (inside[0] && inside[0].rank === 2) return { name: inside[0].name, near: false };
  near.sort((a, b) => (b.rank - a.rank) || (a.d - b.d));
  if (near[0] && near[0].rank === 2) return { name: near[0].name, near: true };
  if (inside[0]) return { name: inside[0].name, near: false };   // 建物・団地の名前
  return null;
}

export const buildQuery = (lat, lon) => `[out:json][timeout:20];
is_in(${lat},${lon})->.a;
(way(pivot.a)[name];rel(pivot.a)[name];)->.e;
.e out tags bb;
nwr(around:${NEAR_M},${lat},${lon})[name][~"^(amenity|leisure|tourism|shop|historic|office|healthcare|building|railway|public_transport|landuse)$"~"."];
out tags center;`;

// 戻り値：{ name, near } ／ 施設なしは { name: null } ／ 調べられなかったら null（あとでやり直す）
let downUntil = 0;
const cache = new Map();
export async function lookupFacility(lat, lon) {
  if (lat == null || lon == null || !navigator.onLine) return null;
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const body = 'data=' + encodeURIComponent(buildQuery(lat, lon));
    for (const url of Date.now() < downUntil ? [] : ENDPOINTS) {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
      try {
        const r = await fetch(url, { method: 'POST', body, signal: ctl.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        if (!r.ok) continue;
        const j = await r.json();
        if (!Array.isArray(j?.elements)) continue;
        return pickFacility(j.elements, lat, lon) || { name: null };
      } catch { /* 次のサーバーへ */ } finally { clearTimeout(t); }
    }
    downUntil = Date.now() + 5 * 60000;          // 全部だめなら5分は Overpass を使わない（待ち時間を減らす）
    return await tileFacility(lat, lon);          // 予備：地図タイルの施設データ（見つからなければ { name: null }、通信失敗は null）
  })();
  cache.set(key, p);
  const v = await p; if (!v) cache.delete(key);
  return v;
}

// ---------- 予備：地図タイル（OpenStreetMap Japan のベクトルタイル）の施設の点から探す ----------
// 施設は「点」でしか入っていないので、大きな施設（公園・寺社・学校など）は少し遠くまで見て「付近」で出す
const TILE_Z = 14;
export const POI_RADIUS = { park: 150, place_of_worship: 160, attraction: 120, zoo: 150, castle: 120, stadium: 120, museum: 60,
  campsite: 120, golf: 150, college: 100, school: 80, hospital: 60, cemetery: 120, garden: 120, theme_park: 150, library: 60, town_hall: 60 };
const SMALL_RADIUS = NEAR_M;
const SKIP_POI = new Set(['information', 'art_gallery', 'gate', 'bus', 'railway', 'parking', 'toilets', 'telephone', 'waste_basket', 'bollard',
  'drinking_water', 'shelter', 'post', 'bicycle_rental', 'monument', 'entrance', 'atm', 'vending_machine', 'bench', 'fountain', 'aerialway',
  'ferry_terminal', 'harbor', 'lighthouse', 'bicycle', 'fuel', 'charging_station', 'motorcycle_parking', 'bicycle_parking', 'dog_park', 'playground']);

// 寺社の中の建物など、それだけでは場所が分からない名前
const GENERIC = new Set(['本殿', '拝殿', '神楽殿', '社務所', '本堂', '山門', '鐘楼', '手水舎', '社殿', '神殿', '御朱印所', '授与所', '境内']);
// pois: [{ name, cls, d }] → 1つ選ぶ（大きな施設を優先、同じなら近い方）
export function pickPoi(pois) {
  let best = null, bestScore = Infinity;
  for (const p of pois) {
    if (!p.name || SKIP_POI.has(p.cls) || GENERIC.has(p.name)) continue;
    const big = POI_RADIUS[p.cls];
    const lim = big || SMALL_RADIUS;
    if (p.d > lim) continue;
    const score = p.d / lim - (big ? 0.5 : 0);   // 大きな施設は少し有利に
    if (score < bestScore) { best = p; bestScore = score; }
  }
  return best ? { name: best.name, near: true } : null;
}

const tiles = new Map();
async function tilePois(z, x, y) {
  const k = `${z}/${x}/${y}`;
  if (!tiles.has(k)) tiles.set(k, (async () => {
    const { readTile } = await import('./mvt.js');
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(`https://tile.openstreetmap.jp/data/planet/${k}.pbf`, { signal: ctl.signal });
      if (!r.ok) throw new Error('tile ' + r.status);
      const L = readTile(new Uint8Array(await r.arrayBuffer()), ['poi']).poi;
      if (!L) return { extent: 4096, list: [] };
      return { extent: L.extent, list: L.features.filter(f => f.props.name && f.rings[0]?.[0])
        .map(f => ({ name: f.props['name:ja'] || f.props.name, cls: f.props.class, x: f.rings[0][0][0], y: f.rings[0][0][1] })) };
    } finally { clearTimeout(t); }
  })().catch(e => { tiles.delete(k); throw e; }));
  return tiles.get(k);
}

async function tileFacility(lat, lon) {
  try {
    const N = 2 ** TILE_Z, la = lat * Math.PI / 180;
    const fx = (lon + 180) / 360 * N, fy = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * N;
    const x = Math.floor(fx), y = Math.floor(fy);
    const { extent, list } = await tilePois(TILE_Z, x, y);
    const mPer = 40075016.686 * Math.cos(la) / N / extent;
    const px = (fx - x) * extent, py = (fy - y) * extent;
    return pickPoi(list.map(p => ({ ...p, d: Math.hypot(p.x - px, p.y - py) * mPer }))) || { name: null };
  } catch { return null; }
}
