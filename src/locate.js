// 位置の決め方（R3・R4）。画面や端末に依存しない純粋な計算だけを置く。

export const GOOD_M = 20;       // これ以下なら即採用
export const WARN_M = 50;       // 超えたら黄色
export const BAD_M = 200;       // 超えたら赤
export const MAX_GAP_MIN = 10;  // 撮影と測位の差がこれを超えたら確認

// EXIF の "YYYY:MM:DD HH:MM:SS" と "+09:00" → ミリ秒。offset が無ければ端末の時刻帯とみなす。
export function exifDateToMs(date, offset) {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(date || '');
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const o = /^([+-])(\d{2}):?(\d{2})$/.exec(offset || '');
  if (o) {
    const sign = o[1] === '-' ? -1 : 1;
    return Date.UTC(y, mo - 1, d, h, mi, s) - sign * (Number(o[2]) * 60 + Number(o[3])) * 60000;
  }
  return new Date(y, mo - 1, d, h, mi, s).getTime();
}

// 誤差m → 'good' | 'warn' | 'bad' | 'unknown'
export function accuracyLevel(errorM) {
  if (errorM == null || !Number.isFinite(errorM)) return 'unknown';
  if (errorM > BAD_M) return 'bad';
  if (errorM > WARN_M) return 'warn';
  return 'good';
}

// 測位の一覧から、指定時刻以降で誤差が一番小さいものを選ぶ
export function bestFix(fixes, sinceMs = -Infinity) {
  let best = null;
  for (const f of fixes) {
    if (f.at < sinceMs || !Number.isFinite(f.acc)) continue;
    if (!best || f.acc < best.acc) best = f;
  }
  return best;
}

// 写真1枚の位置を決める
// exif: readExif() の結果 / fix: {lat,lon,acc,at} か null / fileTime: 取り込み時刻の代わり（ms）
export function decideLocation({ exif, fix, fileTime, now = Date.now() }) {
  const exifMs = exif?.exif ? exifDateToMs(exif.date, exif.offset) : null;
  const takenAt = exifMs ?? fileTime ?? now;
  const dateSource = exifMs != null ? 'photo' : 'import';

  if (exif?.gps) {
    const g = exif.gps;
    return {
      lat: g.lat, lon: g.lon, errorM: g.errorM, alt: g.alt,
      source: 'photo', takenAt, dateSource, fixAt: takenAt, gapMin: 0,
      level: accuracyLevel(g.errorM), needsConfirm: false,
    };
  }
  if (fix) {
    const gapMin = Math.abs(fix.at - takenAt) / 60000;
    const level = accuracyLevel(fix.acc);
    return {
      lat: fix.lat, lon: fix.lon, errorM: Math.round(fix.acc), alt: fix.alt ?? null,
      source: 'device', takenAt, dateSource, fixAt: fix.at, gapMin: Math.round(gapMin * 10) / 10,
      level, needsConfirm: gapMin > MAX_GAP_MIN,
    };
  }
  return {
    lat: null, lon: null, errorM: null, alt: null,
    source: 'none', takenAt, dateSource, fixAt: null, gapMin: null,
    level: 'unknown', needsConfirm: true,
  };
}
