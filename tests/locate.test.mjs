import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideLocation, accuracyLevel, exifDateToMs, bestFix } from '../src/locate.js';

const T = Date.UTC(2026, 10, 21, 6, 38, 45); // 15:38:45 +09:00

test('EXIFの日時を時刻帯つきで読む', () => {
  assert.equal(exifDateToMs('2026:11:21 15:38:45', '+09:00'), T);
  assert.equal(exifDateToMs('2025:06:30 12:34:56', '-04:00'), Date.UTC(2025, 5, 30, 16, 34, 56));
  assert.equal(exifDateToMs('bad', null), null);
});

test('E3 誤差の色分け', () => {
  assert.equal(accuracyLevel(8), 'good');
  assert.equal(accuracyLevel(50), 'good');
  assert.equal(accuracyLevel(50.1), 'warn');
  assert.equal(accuracyLevel(200), 'warn');
  assert.equal(accuracyLevel(201), 'bad');
  assert.equal(accuracyLevel(null), 'unknown');
});

test('E1 写真の位置が最優先', () => {
  const exif = { exif: true, date: '2026:11:21 15:38:45', offset: '+09:00', gps: { lat: 35.6585805, lon: 139.7454329, errorM: 4.7, alt: 45.3 } };
  const r = decideLocation({ exif, fix: { lat: 0, lon: 0, acc: 3, at: T }, fileTime: 0 });
  assert.equal(r.source, 'photo');
  assert.equal(r.lat, 35.6585805);
  assert.equal(r.takenAt, T);
  assert.equal(r.needsConfirm, false);
});

test('E2 写真に位置が無ければ現在地', () => {
  const exif = { exif: true, date: '2026:11:21 15:38:45', offset: '+09:00', gps: null };
  const r = decideLocation({ exif, fix: { lat: 35.1, lon: 139.1, acc: 12.4, at: T + 30000 }, fileTime: 0 });
  assert.equal(r.source, 'device');
  assert.equal(r.errorM, 12);
  assert.equal(r.level, 'good');
  assert.equal(r.needsConfirm, false);
});

test('E4 撮影と測位が10分超離れたら確認', () => {
  const exif = { exif: true, date: '2026:11:21 15:38:45', offset: '+09:00', gps: null };
  const ok = decideLocation({ exif, fix: { lat: 1, lon: 1, acc: 5, at: T + 10 * 60000 }, fileTime: 0 });
  const ng = decideLocation({ exif, fix: { lat: 1, lon: 1, acc: 5, at: T + 10 * 60000 + 1000 }, fileTime: 0 });
  assert.equal(ok.needsConfirm, false);
  assert.equal(ng.needsConfirm, true);
});

test('撮影情報なしは取り込み時刻を使う', () => {
  const r = decideLocation({ exif: { exif: false }, fix: { lat: 1, lon: 1, acc: 300, at: 1000 }, fileTime: 1000 });
  assert.equal(r.dateSource, 'import');
  assert.equal(r.level, 'bad');
});

test('位置がどこからも取れないとき', () => {
  const r = decideLocation({ exif: { exif: false }, fix: null, fileTime: 1000 });
  assert.equal(r.source, 'none');
  assert.equal(r.needsConfirm, true);
});

test('最良の測位を選ぶ', () => {
  const f = [{ acc: 30, at: 1 }, { acc: 8, at: 2 }, { acc: 15, at: 3 }];
  assert.equal(bestFix(f).acc, 8);
  assert.equal(bestFix(f, 3).acc, 15);
  assert.equal(bestFix([], 0), null);
});
