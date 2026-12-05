import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFacility, facilityRank } from '../src/facility.js';

const B = (a, b, c, d) => ({ minlat: a, minlon: b, maxlat: c, maxlon: d });
const LAT = 35.7148, LON = 139.7967;

test('囲んでいる施設のうち いちばん小さいものを選ぶ（行政区・建物名は使わない）', () => {
  const els = [
    { type: 'relation', tags: { name: '台東区', boundary: 'administrative', admin_level: '7' }, bounds: B(35.6, 139.7, 35.8, 139.9) },
    { type: 'way', tags: { name: '金龍山 浅草寺', amenity: 'place_of_worship', boundary: 'religious_administration' }, bounds: B(35.712, 139.794, 35.716, 139.798) },
    { type: 'way', tags: { name: '浅草神社', amenity: 'place_of_worship' }, bounds: B(35.7146, 139.7965, 35.7150, 139.7970) },
    { type: 'way', tags: { name: '本殿', building: 'shrine' }, bounds: B(35.71475, 139.79665, 35.71485, 139.79675) },
    { type: 'node', tags: { name: '西境内案内図', tourism: 'information' }, lat: LAT, lon: LON },
  ];
  assert.deepEqual(pickFacility(els, LAT, LON), { name: '浅草神社', near: false });
});

test('囲む施設がなければ 40m 以内の近い施設を「付近」で返す', () => {
  const els = [
    { type: 'node', tags: { name: 'ベンチ', amenity: 'bench' }, lat: LAT, lon: LON },
    { type: 'node', tags: { name: '遠いカフェ', amenity: 'cafe' }, lat: LAT + 0.001, lon: LON },   // 約111m
    { type: 'node', tags: { name: 'スターバックス', amenity: 'cafe' }, lat: LAT + 0.0002, lon: LON }, // 約22m
  ];
  assert.deepEqual(pickFacility(els, LAT, LON), { name: 'スターバックス', near: true });
});

test('施設がなければ null', () => {
  assert.equal(pickFacility([{ type: 'way', tags: { name: '東京タワー通り', highway: 'primary' }, center: { lat: LAT, lon: LON } }], LAT, LON), null);
  assert.equal(facilityRank({ name: '代々木公園', leisure: 'park' }), 2);
});

test('予備の Nominatim：施設なら「付近」、案内板・ホームは使わない', async () => {
  const { fromNominatim } = await import('../src/facility.js');
  assert.deepEqual(fromNominatim({ name: '新宿御苑', category: 'emergency', type: 'assembly_point' }), { name: '新宿御苑', near: true });
  assert.deepEqual(fromNominatim({ name: '明治神宮', category: 'amenity', type: 'place_of_worship' }), { name: '明治神宮', near: true });
  assert.equal(fromNominatim({ name: '西境内案内図', category: 'information', type: 'map' }), null);
  assert.equal(fromNominatim({ name: '渋谷', category: 'railway', type: 'platform' }), null);
});
