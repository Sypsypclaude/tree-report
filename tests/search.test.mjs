import test from 'node:test';
import assert from 'node:assert/strict';
import { osmToCandidate, matches } from '../src/search.js';

const starbucks = { name: 'スターバックス', category: 'amenity', lat: '35.65', lon: '139.70',
  address: { amenity: 'スターバックス', house_number: '7', administrative: '渋谷三丁目', quarter: '渋谷', city: '渋谷区', 'ISO3166-2-lvl4': 'JP-13' } };

test('店の候補は都道府県から番地までの住所になる', () => {
  const c = osmToCandidate(starbucks);
  assert.equal(c.addr, '東京都渋谷区渋谷三丁目7');
  assert.equal(c.lat, 35.65);
});

test('入力した言葉がすべて名前か住所に含まれる候補だけ合う', () => {
  const c = osmToCandidate(starbucks);
  assert.ok(matches(c, 'スターバックス 渋谷'));
  assert.ok(matches(c, 'ｽﾀｰﾊﾞｯｸｽ'));            // 半角カナも同じに扱う
  assert.ok(!matches(c, 'スターバックス 新宿'));    // 地域が違えば外す
  assert.ok(!matches(c, 'ドトール 渋谷'));
});
