// 端末の現在地を測り続けて、誤差の小さい値を集める（R4）
import { GOOD_M, bestFix } from './locate.js';

export class GeoSampler {
  constructor() { this.fixes = []; this.watchId = null; this.error = null; this.listeners = new Set(); }

  get supported() { return 'geolocation' in navigator; }

  start() {
    if (!this.supported || this.watchId != null) return;
    this.error = null;
    this.watchId = navigator.geolocation.watchPosition(
      p => {
        const c = p.coords;
        this.fixes.push({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude, at: p.timestamp || Date.now() });
        if (this.fixes.length > 200) this.fixes.splice(0, this.fixes.length - 200);
        this.emit();
      },
      err => {
        this.error = err;
        if (err.code === 1) this.stop(); // 許可されていない：次に押したとき再挑戦できるよう止める
        this.emit();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
  }

  stop() {
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }

  latest() { return this.fixes[this.fixes.length - 1] || null; }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this); }

  // sinceMs 以降の測位から最良を返す。GOOD_M 以下が来るか maxWaitMs 経てば終了。
  waitBest(sinceMs, maxWaitMs = 15000, onProgress) {
    this.start();
    return new Promise(resolve => {
      const t0 = Date.now();
      const check = () => {
        const b = bestFix(this.fixes, sinceMs);
        onProgress?.(b, Date.now() - t0);
        if (b && b.acc <= GOOD_M) return finish();
        if (this.error && this.error.code === 1) return finish(); // 許可されていない
        if (Date.now() - t0 >= maxWaitMs) return finish();
      };
      const finish = () => { clearInterval(iv); off(); resolve(bestFix(this.fixes, sinceMs)); };
      const off = this.onChange(check);
      const iv = setInterval(check, 500);
      check();
    });
  }
}
