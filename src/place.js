// 緯度経度 → 「港区 芝公園四丁目」のような おおまかな地名にする
// 国土地理院の逆ジオコーダーを使う（地図タイルと同じ国土地理院。送るのは座標だけで、写真は送らない）
let muni = null;
async function loadMuni() {
  if (!muni) muni = fetch(new URL('./muni.json', import.meta.url)).then(r => r.json()).catch(() => { muni = null; return {}; });
  return muni;
}

export const rough = (lat, lon) =>
  `${lat >= 0 ? '北緯' : '南緯'}${Math.abs(lat).toFixed(1)}° ${lon >= 0 ? '東経' : '西経'}${Math.abs(lon).toFixed(1)}°`;

const cache = new Map();
export async function lookupPlace(lat, lon) {
  if (lat == null || lon == null || !navigator.onLine) return null;
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lon}`, { signal: ctl.signal });
      const j = await r.json();
      const res = j?.results;
      if (!res) { const s = rough(lat, lon); return { pref: '', city: '', town: '', short: s, full: s }; } // 日本の外など、地名が出ない場所
      const m = (await loadMuni())[String(Number(res.muniCd))];
      const pref = m?.[0] || '', city = m?.[1] || '', town = (res.lv01Nm || '').replace(/^－$/, '');
      if (!pref && !town) return null;
      return { pref, city, town, short: [city || pref, town].filter(Boolean).join(' '), full: pref + city + (town ? ' ' + town : '') };
    } catch { return null; } finally { clearTimeout(t); }
  })();
  cache.set(key, p);
  const v = await p; if (!v) cache.delete(key);
  return v;
}
