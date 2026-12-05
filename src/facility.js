// 撮影地点の施設名（公園・神社・学校・店など）を OpenStreetMap から探す
// 1) その地点を囲む施設（例：浅草寺、代々木公園）→ いちばん小さいもの
// 2) 囲む施設がなければ、40m 以内のいちばん近い施設 →「〇〇付近」
// Overpass API（予備で Nominatim）へ送るのは座標だけ。写真は送らない。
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
    return await nominatimFacility(lat, lon);   // Overpass が全部だめなときの予備（見つからなければ null＝あとで再挑戦）
  })();
  cache.set(key, p);
  const v = await p; if (!v) cache.delete(key);
  return v;
}

// 予備：Nominatim の逆ジオコーディングで いちばん近い施設（精度が落ちるので「付近」扱い）
let lastAt = 0;
export function fromNominatim(d) {
  if (!d || !d.name) return null;
  const t = { name: d.name, [d.category]: d.type };
  if (d.category === 'emergency' && d.type === 'assembly_point') return { name: d.name, near: true }; // 公園名がつくことが多い
  return facilityRank(t) === 2 ? { name: d.name, near: true } : null;
}
async function nominatimFacility(lat, lon) {
  const gap = Date.now() - lastAt; if (gap < 1100) await new Promise(r => setTimeout(r, 1100 - gap));
  lastAt = Date.now();
  try {
    const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=18&accept-language=ja`;
    const r = await fetch(u); if (!r.ok) return null;
    return fromNominatim(await r.json());
  } catch { return null; }
}
