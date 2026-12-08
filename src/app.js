import { readExif } from './exif.js';
import { decideLocation, accuracyLevel, MAX_GAP_MIN } from './locate.js';
import { GeoSampler } from './geo.js';
import { putRecord, getRecord, deleteRecord, listRecords, askPersist, newId } from './store.js';
import { makeImages } from './image.js';
import { exportFile, importFile } from './backup.js';
import { lookupPlace, rough } from './place.js';
import { searchPlaces } from './search.js';
import { lookupFacility } from './facility.js';

const $ = id => document.getElementById(id);
const geo = new GeoSampler();
let urls = [];          // 一覧のサムネイルURL（作り直すときに解放）
let current = null;     // 詳細で開いている記録
let detailUrl = null;
let map = null, marker = null, circle = null, layers = null, layerName = 'std';

// ---------- 表示用 ----------
const pad = n => String(n).padStart(2, '0');
function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fmtGap(min) {
  if (min == null) return '';
  if (min < 60) return `${Math.round(min)}分`;
  if (min < 60 * 24) return `約${Math.round(min / 60)}時間`;
  return `約${Math.round(min / 1440)}日`;
}
const fmtCoord = r => r.lat == null ? '位置なし' : `${r.lat.toFixed(6)}, ${r.lon.toFixed(6)}`;
const SRC = { photo: '写真の位置', device: '現在地（撮影時に測定）', manual: '手で指定', search: '店名・住所から指定', none: 'なし' };
const ACC = { good: '位置の精度 高', warn: '位置の精度 中', bad: '位置の精度 低' };
function errChip(r) {
  if (r.source === 'none') return { cls: 'bad', text: '場所なし' };
  if (r.source === 'manual') return { cls: 'good', text: '手で指定した場所' };
  if (r.source === 'search') return { cls: 'good', text: '入力した場所' };
  if (r.errorM == null) return { cls: 'unknown', text: '精度 不明' };
  const lv = accuracyLevel(r.errorM);
  return { cls: lv, text: ACC[lv] };
}
function dot(cls) { const i = document.createElement('i'); i.className = 'dot ' + cls; return i; }
const fmtShort = ms => { if (!ms) return '—'; const d = new Date(ms); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`; };
const placeText = r => r.source === 'none' || r.lat == null ? '場所なし'
  : r.placeName ? [r.place?.city || r.place?.pref, r.placeName].filter(Boolean).join(' ')
  : facName(r) ? [r.place?.city || r.place?.pref, facName(r)].filter(Boolean).join(' ') : (r.place?.short || rough(r.lat, r.lon));
// 自動で探した施設名（例：浅草寺／スターバックス付近）。手で選んだ店名があればそちらを優先
function facName(r) {
  const f = r.facility;
  if (!f || !f.name || f.key !== facKey(r)) return '';
  return f.near ? `${f.name}付近` : f.name;
}
// 正確な住所：国土地理院（撮影地点の町丁目）＋ 店の番地（分かるとき）
function fullAddress(r) {
  if (r.lat == null) return '';
  const p = r.place;
  const base = p && (p.pref || p.city) ? p.pref + p.city + (p.town || '') : (r.searchAddr || '');
  if (!base) return '';
  const house = r.house && !base.endsWith(r.house) ? r.house : '';
  return base + house;
}
// タイル用：上に小さく市区町村、下に町名（日本の外は 緯度／経度 の2行）
function placeLines(r) {
  if (r.source === 'none' || r.lat == null) return ['', '場所なし'];
  const p = r.place;
  if (r.placeName) return [p ? (p.city || p.pref) : '', r.placeName];
  if (facName(r)) return [p ? [p.city || p.pref, p.town].filter(Boolean).join(' ') : '', facName(r)];
  if (p && p.town) return [p.pref && p.city ? p.city : p.pref, p.town];
  if (p && p.city) return [p.pref, p.city];
  const [la, lo] = rough(r.lat, r.lon).split(' ');
  return [lo, la];
}

// 地名を調べて記録に入れる（座標が変わったら調べ直す）
const placeKey = r => r.lat == null ? null : `${r.lat.toFixed(4)},${r.lon.toFixed(4)}`;
const needsPlace = r => r.lat != null && (!r.place || r.place.key !== placeKey(r));
async function fillPlace(r) {
  if (!needsPlace(r)) return false;
  const p = await lookupPlace(r.lat, r.lon); if (!p) return false;
  const fresh = await getRecord(r.id); if (!fresh || placeKey(fresh) !== placeKey(r)) return false;
  fresh.place = { ...p, key: placeKey(fresh) };
  await putRecord(fresh);
  if (current && current.id === fresh.id) { current.place = fresh.place; $('dPlace').textContent = headText(current); $('dAddr').textContent = fullAddress(current); }
  return true;
}
const headText = r => r.placeName || facName(r) || placeText(r);

// 施設名を探して記録に入れる（座標が変わったら探し直す）
const facKey = r => r.lat == null ? null : `${r.lat.toFixed(5)},${r.lon.toFixed(5)}`;
const FAC_V = 4; // 探し方を変えたら上げる（既存の記録も探し直す）
const needsFacility = r => r.lat != null && !r.placeName && (!r.facility || r.facility.key !== facKey(r) || r.facility.v !== FAC_V
  || (!r.facility.name && Date.now() - (r.facility.at || 0) > 864e5)); // 見つからなかった記録は1日ごとに探し直す
async function fillFacility(r) {
  if (!needsFacility(r)) return false;
  const f = await lookupFacility(r.lat, r.lon); if (!f) return false;
  const fresh = await getRecord(r.id); if (!fresh || facKey(fresh) !== facKey(r)) return false;
  fresh.facility = { name: f.name, near: !!f.near, key: facKey(fresh), v: FAC_V, at: Date.now() };
  await putRecord(fresh);
  if (current && current.id === fresh.id) { current.facility = fresh.facility; $('dPlace').textContent = headText(current); }
  return !!f.name;
}
const fillAll = async r => { const a = await fillPlace(r); const b = await fillFacility(r); return a || b; };
let filling = false;
async function fillMissingPlaces(recs) {
  if (filling || !navigator.onLine) return; filling = true;
  let changed = false;
  try { for (const r of recs) if ((needsPlace(r) || needsFacility(r)) && await fillAll(r)) changed = true; } finally { filling = false; }
  if (changed) renderList({ skipFill: true });
}
addEventListener('online', () => renderList());

let toastTimer = null;
function toast(text, ms = 2200) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- 現在地の表示 ----------
function renderGps() {
  const el = $('gps');
  const d = $('gpsDot'), box = $('gpsBox');
  const set = (cls, text, label) => { d.className = 'dot ' + cls; el.textContent = text; box.setAttribute('aria-label', label); };
  if (!geo.supported) return set('bad', '使えません', '現在地はこの端末では使えません');
  if (geo.error?.code === 1) return set('bad', '許可なし', '現在地が許可されていません');
  const f = geo.latest();
  if (!f) return set('unknown', '測定中', '現在地を測定中');
  const lv = accuracyLevel(f.acc);
  const w = { good: '高', warn: '中', bad: '低' }[lv];
  set(lv, `精度 ${w}`, `現在地の精度 ${w}（誤差 約${Math.round(f.acc)}m）`);
}
geo.onChange(renderGps);

// ---------- 一覧 ----------
let view = localStorage.getItem('tr-view') === 'tiles' ? 'tiles' : 'photos'; // 最初は写真だけ
function applyView() {
  $('list').className = view === 'photos' ? 'grid photos' : 'grid';
  $('viewLbl').textContent = view === 'photos' ? 'カード' : '写真だけ';
  $('viewUse').setAttribute('href', view === 'photos' ? '#i-cards' : '#i-photos');
  $('viewBtn').setAttribute('aria-label', view === 'photos' ? 'カード表示にする' : '写真だけの表示にする');
}
$('viewBtn').addEventListener('click', () => { view = view === 'photos' ? 'tiles' : 'photos'; localStorage.setItem('tr-view', view); applyView(); });
applyView();

async function renderList(opt = {}) {
  const recs = await listRecords();
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  const list = $('list'); list.replaceChildren();
  $('empty').hidden = recs.length > 0;
  $('count').textContent = recs.length ? `${recs.length} 本の記録` : '';
  for (const r of recs) {
    const b = document.createElement('button');
    b.className = 'tile'; b.type = 'button'; b.dataset.id = r.id;
    const t = document.createElement('div'); t.className = 'tile-title';
    const [sub, main] = placeLines(r);
    const ts = document.createElement('span'); ts.className = 'tile-sub'; ts.textContent = sub || ' ';
    const tm = document.createElement('span'); tm.className = 'tile-main'; tm.textContent = main;
    t.append(ts, tm);
    const img = document.createElement('img'); img.className = 'thumb'; img.alt = ''; img.loading = 'lazy';
    if (r.thumb) { const u = URL.createObjectURL(r.thumb); urls.push(u); img.src = u; }
    const meta = document.createElement('div'); meta.className = 'tile-meta';
    const ec = errChip(r); meta.append(dot(ec.cls), document.createTextNode(fmtShort(r.takenAt)));
    b.append(t, img, meta);
    if (r.source === 'none') { const f = document.createElement('div'); f.className = 'tile-flag bad'; f.textContent = '場所を置いてください'; b.append(f); }
    else if (r.needsConfirm) { const f = document.createElement('div'); f.className = 'tile-flag'; f.textContent = '場所を確認してください'; b.append(f); }
    b.setAttribute('aria-label', `${placeText(r)}、${fmtDate(r.takenAt)}、${ec.text}`);
    b.addEventListener('click', () => openDetail(r.id));
    list.append(b);
  }
  if (!opt.skipFill) fillMissingPlaces(recs);
}

// ---------- 取り込み ----------
let tapAt = 0;
function pick(input) {
  tapAt = Date.now();
  geo.start();                 // カメラを開いている間も測り続ける
  input.value = '';
  input.click();
}
$('camBtn').addEventListener('click', () => pick($('camInput')));
$('libBtn').addEventListener('click', () => pick($('libInput')));
$('camInput').addEventListener('change', e => importFiles([...e.target.files], 'cam'));
$('libInput').addEventListener('change', e => importFiles([...e.target.files], 'lib'));

let busy = false;
async function importFiles(files, mode) {
  if (!files.length || busy) return;
  busy = true; $('camBtn').disabled = $('libBtn').disabled = true;
  let ok = 0, lastId = null;
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const head = files.length > 1 ? `${i + 1}/${files.length}枚目：` : '';
      toast(head + '写真を読んでいます…', 0);
      let exif = { exif: false, gps: null };
      try { exif = readExif(await f.arrayBuffer()); } catch {}
      let fix = null;
      if (!exif.gps && geo.supported && geo.error?.code !== 1) {
        const since = mode === 'cam' ? tapAt - 30000 : Date.now() - 30000;
        fix = await geo.waitBest(since, 15000, (b, t) => {
          const left = Math.max(0, Math.ceil((15000 - t) / 1000));
          toast(head + (b ? `場所を測定中… 誤差 ${Math.round(b.acc)}m（あと${left}秒）` : `場所を測定中…（あと${left}秒）`), 0);
        });
      }
      const loc = decideLocation({ exif, fix, fileTime: mode === 'cam' ? Date.now() : (f.lastModified || Date.now()) });
      toast(head + '保存しています…', 0);
      const imgs = await makeImages(f);
      const rec = { id: newId(), createdAt: Date.now(), memo: '', importMode: mode, cameraModel: exif.model || null, ...loc, ...imgs };
      await putRecord(rec);
      ok++; lastId = rec.id;
      fillAll(rec).then(ch => ch && renderList({ skipFill: true }));
    }
    await renderList();
    const one = ok === 1 ? await getRecord(lastId) : null;
    if (one && one.source === 'none') toast('写真に場所が入っていませんでした。店名や住所で場所を入れてください', 3500);
    else if (one && one.needsConfirm) toast(`撮影から${MAX_GAP_MIN}分以上たった現在地です。場所を確認してください`, 3500);
    else toast(`${ok}件 保存しました`);
    if (one && (one.source === 'none' || one.needsConfirm)) openDetail(one.id);
  } catch (err) {
    console.error(err);
    toast('保存できませんでした：' + (err?.message || err), 4000);
  } finally {
    busy = false; $('camBtn').disabled = $('libBtn').disabled = false;
  }
}

// ---------- 詳細 ----------
function ensureMap() {
  if (map || !window.L) return;
  map = L.map('map', { zoomControl: true, attributionControl: true });
  const attr = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>';
  layers = {
    // すっきりした日本語の地図（OpenStreetMap Japan の Basic）
    std: L.tileLayer('https://tile.openstreetmap.jp/styles/maptiler-basic-ja/{z}/{x}/{y}{r}.png', { maxZoom: 19, maxNativeZoom: 18, className: 'tiles-soft',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> &copy; <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>' }),
    photo: L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', { maxZoom: 19, maxNativeZoom: 18, tileSize: 512, zoomOffset: -1, attribution: attr }),
  };
  layers.std.addTo(map);
}
$('layerBtn').addEventListener('click', () => {
  if (!map) return;
  map.removeLayer(layers[layerName]);
  layerName = layerName === 'std' ? 'photo' : 'std';
  layers[layerName].addTo(map);
  $('layerBtn').textContent = layerName === 'std' ? '航空写真' : '地図';
});

function placeOnMap(r) {
  ensureMap(); if (!map) return;
  if (marker) { map.removeLayer(marker); marker = null; }
  if (circle) { map.removeLayer(circle); circle = null; }
  if (r.lat == null) {
    const f = geo.latest();
    if (f) map.setView([f.lat, f.lon], 14); else map.setView([36.2, 138.2], 5);
    return;
  }
  const ll = [r.lat, r.lon];
  if (r.errorM != null && r.source !== 'manual' && r.source !== 'search') {
    const lv = accuracyLevel(r.errorM);
    const col = getComputedStyle(document.documentElement).getPropertyValue(lv === 'bad' ? '--bad' : lv === 'warn' ? '--warn' : '--good').trim();
    circle = L.circle(ll, { radius: r.errorM, color: col, weight: 1, fillOpacity: 0.12 }).addTo(map);
  }
  marker = L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [26, 26], iconAnchor: [13, 31] }) }).addTo(map);
  map.setView(ll, r.errorM && r.errorM > 200 ? 12 : 13);
}

// ---------- 店名・住所で場所を入れる ----------
let searchSeq = 0;
const note = text => Object.assign(document.createElement('p'), { className: 'res-note', textContent: text });
async function runSearch() {
  if (!current) return;
  const q = $('placeQ').value.trim(); if (!q) { $('placeQ').focus(); return; }
  const seq = ++searchSeq;
  const box = $('placeResults'); box.hidden = false;
  box.replaceChildren(note('探しています…'));
  const f = geo.latest();
  const near = current.lat != null ? { lat: current.lat, lon: current.lon } : f ? { lat: f.lat, lon: f.lon } : null;
  let list = [];
  try { list = await searchPlaces(q, near); } catch (e) { if (seq === searchSeq) box.replaceChildren(note(e.message || '検索できませんでした')); return; }
  if (seq !== searchSeq) return;
  if (!list.length) { box.replaceChildren(note('見つかりませんでした。「店名 区名」や住所でも試してください')); return; }
  box.replaceChildren(...list.map(c => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'res';
    const n = document.createElement('span'); n.className = 'res-name'; n.textContent = c.name;
    const a = document.createElement('span'); a.className = 'res-addr'; a.textContent = c.addr;
    b.append(n, a);
    b.addEventListener('click', () => setFromSearch(c, q));
    return b;
  }));
}
$('placeForm').addEventListener('submit', e => { e.preventDefault(); $('placeQ').blur(); runSearch(); });

async function setFromSearch(c, q) {
  if (!current) return;
  Object.assign(current, { lat: Math.round(c.lat * 1e7) / 1e7, lon: Math.round(c.lon * 1e7) / 1e7, source: 'search',
    placeName: c.kind === 'address' ? null : c.name, searchQuery: q, house: c.house || '', searchAddr: c.addr || '',
    errorM: null, alt: null, level: 'unknown', needsConfirm: false, manualAt: Date.now() });
  await putRecord(current);
  $('placeResults').hidden = true; $('placeResults').replaceChildren(); $('placeQ').value = '';
  fillDetail(current); placeOnMap(current); renderList({ skipFill: true });
  toast(`「${c.name}」を場所にしました`);
  fillAll(current).then(ch => ch && renderList({ skipFill: true }));
}

function fillDetail(r) {
  $('dPlace').textContent = headText(r);
  $('dAddr').textContent = fullAddress(r);
  $('dTitle').textContent = fmtDate(r.takenAt);
  $('dCoord').textContent = fmtCoord(r);
  const ec = errChip(r); $('dErr').replaceChildren(dot(ec.cls), document.createTextNode(ec.text));
  $('dErrM').textContent = r.errorM == null ? '—' : `約${Math.round(r.errorM)}m`;
  $('dSrc').textContent = SRC[r.source] + (r.source === 'device' && r.gapMin != null ? `（撮影との差 ${fmtGap(r.gapMin)}）` : '');
  $('dDate').textContent = fmtDate(r.takenAt) + (r.dateSource === 'import' ? '（取り込んだ時刻）' : '');
  $('dAlt').textContent = r.alt == null ? '—' : `${r.alt}m`;
  const a = $('gmapLink');
  a.hidden = r.lat == null;
  if (r.lat != null) a.href = `https://www.google.com/maps/search/?api=1&query=${r.lat}%2C${r.lon}`;
  $('mapWrap').hidden = r.lat == null;
  $('placeLbl').textContent = r.lat == null ? '店名・施設名・住所を入れてください' : '場所がちがうときは、店名や住所で入れ直せます';
  $('copyBtn').disabled = r.lat == null;

  const w = $('dWarn'); w.replaceChildren(); w.hidden = true;
  const msg = (cls, text, withOk) => {
    w.className = 'warn-box ' + cls; w.hidden = false;
    const p = document.createElement('div'); p.textContent = text; w.append(p);
    if (withOk) {
      const b = document.createElement('button'); b.className = 'btn secondary small'; b.textContent = 'この場所で正しい';
      b.addEventListener('click', async () => { current.needsConfirm = false; await putRecord(current); fillDetail(current); renderList(); toast('確認しました'); });
      w.append(b);
    }
  };
  if (r.source === 'none') msg('bad', '写真に場所が入っていませんでした。下の欄に店名や住所を入れてください。');
  else if (r.needsConfirm) msg('warn', `撮影から${fmtGap(r.gapMin)}たってから測った現在地です。撮った場所と違うなら、下の欄に店名や住所を入れてください。`, true);
  else if (r.source !== 'manual' && r.source !== 'search' && accuracyLevel(r.errorM) === 'bad') msg('bad', `位置のずれが大きめです（約${Math.round(r.errorM)}m）。店名や住所で入れ直すことをおすすめします。`);
  $('memo').value = r.memo || '';
  $('memoState').textContent = '';
}

async function openDetail(id) {
  const r = await getRecord(id); if (!r) return;
  current = r;
  if (detailUrl) URL.revokeObjectURL(detailUrl);
  detailUrl = r.photo ? URL.createObjectURL(r.photo) : null;
  $('dPhoto').src = detailUrl || '';
  fillDetail(r);
  searchSeq++; $('placeResults').hidden = true; $('placeResults').replaceChildren(); $('placeQ').value = '';
  $('detail').hidden = false; $('detail').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  if (location.hash !== '#detail') history.pushState({ d: 1 }, '', '#detail');
  requestAnimationFrame(() => { ensureMap(); map?.invalidateSize(); placeOnMap(r); });
}
function closeDetail() {
  $('detail').hidden = true; document.body.style.overflow = ''; current = null;
}
$('backBtn').addEventListener('click', () => { if (location.hash === '#detail') history.back(); else closeDetail(); });
window.addEventListener('popstate', () => { if (!$('detail').hidden) closeDetail(); });

let memoTimer = null;
$('memo').addEventListener('input', () => {
  if (!current) return;
  $('memoState').textContent = '入力中…';
  clearTimeout(memoTimer);
  memoTimer = setTimeout(async () => {
    current.memo = $('memo').value; await putRecord(current);
    $('memoState').textContent = '保存しました'; renderList();
  }, 500);
});

$('copyBtn').addEventListener('click', async () => {
  if (!current || current.lat == null) return;
  const s = `${current.lat}, ${current.lon}`;
  try { await navigator.clipboard.writeText(s); toast('コピーしました'); } catch { toast(s, 5000); }
});

// 削除（R7）
$('delBtn').addEventListener('click', () => {
  if (!current) return;
  $('dlgTitle').textContent = 'この記録を削除しますか？';
  $('dlgText').textContent = `${placeText(current)}（${fmtDate(current.takenAt)}）の写真と場所・メモが消えます。元に戻せません。`;
  $('dialog').hidden = false; $('dlgNo').focus();
});
$('dlgNo').addEventListener('click', () => { $('dialog').hidden = true; });
$('dlgYes').addEventListener('click', async () => {
  $('dialog').hidden = true;
  if (!current) return;
  await deleteRecord(current.id);
  if (location.hash === '#detail') history.back(); else closeDetail();
  await renderList(); toast('削除しました');
});

// メニュー・バックアップ（R9）
$('menuBtn').addEventListener('click', () => { $('menu').hidden = false; });
$('menuClose').addEventListener('click', () => { $('menu').hidden = true; });
$('exportBtn').addEventListener('click', async () => {
  try {
    const { file, count } = await exportFile();
    if (!count) { toast('書き出す記録がありません'); return; }
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'ツリー報告 バックアップ' }); } catch (e) { if (e?.name !== 'AbortError') throw e; return; }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    toast(`${count}件を書き出しました`);
  } catch (err) { toast('書き出せませんでした：' + (err?.message || err), 4000); }
});
$('importBtn').addEventListener('click', () => { $('importInput').value = ''; $('importInput').click(); });
$('importInput').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const { added, skipped } = await importFile(f); await renderList(); $('menu').hidden = true; toast(`${added}件 読み込みました` + (skipped ? `（${skipped}件は登録済み）` : '')); }
  catch (err) { toast('読み込めませんでした：' + (err?.message || err), 4000); }
});

// ---------- 起動 ----------
renderGps();
geo.start();
askPersist();
renderList().catch(err => { console.error(err); toast('記録を読み込めませんでした', 4000); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (location.hash === '#detail') history.replaceState(null, '', location.pathname);
