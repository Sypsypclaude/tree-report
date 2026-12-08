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

test('予備の地図タイル：大きな施設は少し遠くても選ぶ、案内板などは使わない', async () => {
  const { pickPoi } = await import('../src/facility.js');
  assert.deepEqual(pickPoi([
    { name: 'お化け灯籠', cls: 'monument', d: 45 },
    { name: '東照宮第一売店', cls: 'restaurant', d: 86 },
    { name: '上野公園', cls: 'park', d: 92 },
  ]), { name: '上野公園', near: true });
  assert.deepEqual(pickPoi([{ name: '西境内案内図', cls: 'information', d: 5 }, { name: 'モスバーガー', cls: 'fast_food', d: 30 }]), { name: 'モスバーガー', near: true });
  assert.equal(pickPoi([{ name: '青南幼稚園', cls: 'school', d: 106 }, { name: '店', cls: 'shop', d: 120 }]), null);
});

test('「本殿」のような名前は使わず、神社そのものの名前を選ぶ', async () => {
  const { pickPoi } = await import('../src/facility.js');
  assert.deepEqual(pickPoi([{ name: '本殿', cls: 'place_of_worship', d: 28 }, { name: '明治神宮', cls: 'place_of_worship', d: 154 }]), { name: '明治神宮', near: true });
});

import { photonToElements } from '../src/facility.js';
test('Photon：撮影地点を囲むタワーを、中の展望台より優先する', () => {
  const lat = 35.65858, lon = 139.74543;
  const feats = [
    { properties: { name: '大展望台', osm_key: 'building', osm_value: 'yes', extent: [139.7452, 35.6588, 139.7457, 35.6584] }, geometry: { coordinates: [139.74545, 35.6586] } },
    { properties: { name: 'Love', osm_key: 'tourism', osm_value: 'photopoint' }, geometry: { coordinates: [139.74544, 35.65859] } },
    { properties: { name: '東京タワー', osm_key: 'man_made', osm_value: 'tower', extent: [139.7448, 35.6590, 139.7460, 35.6582] }, geometry: { coordinates: [139.74543, 35.65858] } },
  ];
  assert.deepEqual(pickFacility(photonToElements(feats, lat, lon), lat, lon), { name: '東京タワー', near: false });
});
test('Photon：駅は「駅」を付け、囲まない面は「付近」扱い', () => {
  const lat = 35.6812, lon = 139.7671;
  const feats = [
    { properties: { name: '駅弁屋 祭', osm_key: 'shop', osm_value: 'convenience' }, geometry: { coordinates: [139.76712, 35.68121] } },
    { properties: { name: '東京', osm_key: 'railway', osm_value: 'station' }, geometry: { coordinates: [139.7671, 35.6812] } },
  ];
  assert.equal(pickFacility(photonToElements(feats, lat, lon), lat, lon).name, '東京駅');
});
