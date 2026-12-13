// Test logica pura: node tests/logic.test.js
'use strict';
const assert = require('node:assert');
const L = require('../logic.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

check('escapeHtml neutralizza markup e virgolette', () => {
  assert.strictEqual(
    L.escapeHtml('<img src=x onerror="alert(1)">\''),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;'
  );
  assert.strictEqual(L.escapeHtml(null), '');
});

check('distanza Brescia-Verona circa 55 km', () => {
  const d = L.distanceKm(45.5416, 10.2118, 45.4384, 10.9916);
  assert.ok(d > 58 && d < 66, 'distanza=' + d);
  assert.strictEqual(L.distanceKm(null, 10, 45, 10), null);
  assert.strictEqual(L.distanceKm('45,5', '10,2', 45.5, 10.2), 0);
});

check('raggio filtra e mostra tutti', () => {
  const places = L.withDistance([
    { name: 'Vicino', lat: 45.55, lng: 10.22 },
    { name: 'Lontano', lat: 41.90, lng: 12.49 },
    { name: 'Senza coordinate' }
  ], { lat: 45.5416, lng: 10.2118 });
  assert.deepStrictEqual(L.filterRadius(places, '30').map(p => p.name), ['Vicino']);
  assert.strictEqual(L.filterRadius(places, 'all').length, 3);
});

check('ordinamenti: preferiti sempre in cima', () => {
  const places = [
    { name: 'B', rating: 5, price: 50, _dist: 2 },
    { name: 'A', rating: 3, price: 90, _dist: 20, favorite: true },
    { name: 'C', rating: 4, price: 70, _dist: 1 }
  ];
  assert.deepStrictEqual(L.sortPlaces(places, 'distance').map(p => p.name), ['A', 'C', 'B']);
  assert.deepStrictEqual(L.sortPlaces(places, 'rating').map(p => p.name), ['A', 'B', 'C']);
  assert.deepStrictEqual(L.sortPlaces(places, 'price').map(p => p.name), ['A', 'B', 'C']);
  assert.deepStrictEqual(L.sortPlaces(places, 'name').map(p => p.name), ['A', 'B', 'C']);
});

check('prezzo senza valore va in fondo', () => {
  const places = [{ name: 'X', _dist: 1 }, { name: 'Y', price: 10, _dist: 9 }];
  assert.deepStrictEqual(L.sortPlaces(places, 'price').map(p => p.name), ['Y', 'X']);
});

check('formattazioni italiane', () => {
  assert.strictEqual(L.formatDistance(0.42), '420 m');
  assert.strictEqual(L.formatDistance(12.34), '12 km');
  assert.strictEqual(L.formatPrice(78, 'hotels'), '€ 78/notte');
  assert.strictEqual(L.formatPrice('18,50', 'restaurants'), '€ 18,50/menu');
  assert.strictEqual(L.formatPrice('', 'hotels'), '');
});

check('ricerca globale su nome città tag note', () => {
  const p = { name: 'Hotel Sole', city: 'Verona', tags: ['parcheggio'], notes: 'Camera silenziosa' };
  assert.ok(L.matchesSearch(p, 'sole verona'));
  assert.ok(L.matchesSearch(p, 'silenziosa'));
  assert.ok(!L.matchesSearch(p, 'milano'));
});

console.log(passed + '/' + passed + ' test superati');
