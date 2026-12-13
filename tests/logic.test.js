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


check('posti vecchi senza city/country: citta dall indirizzo, GPS ignorato', () => {
  assert.strictEqual(L.parseCityFromAddress('Via Roma 12, Verona'), 'Verona');
  assert.strictEqual(L.parseCityFromAddress('Via Roma 12, 37121 Verona'), 'Verona');
  assert.strictEqual(L.parseCityFromAddress('[GPS]: 45.4384, 10.9916'), '');
  assert.strictEqual(L.parseCityFromAddress(''), '');
  assert.strictEqual(L.parseCityFromAddress('Solo nome'), '');
  assert.deepStrictEqual(
    L.deriveGeo({ address: 'Via Roma 12, Verona', lat: 45.44, lng: 10.99 }),
    { city: 'Verona', country: '' });
  assert.deepStrictEqual(
    L.deriveGeo({ city: 'Brescia', country: 'Italia', address: '[GPS]: 45.5, 10.2' }),
    { city: 'Brescia', country: 'Italia' });
});

check('statistiche con dati vecchi e arricchiti', () => {
  const st = L.computeStats([
    { address: '[GPS]: 45.54, 10.21', lat: 45.54, lng: 10.21 },
    { address: 'Via Roma 12, Verona', lat: 45.44, lng: 10.99 },
    { city: 'Brescia', country: 'Italia', visitCount: 3, favorite: true },
    { city: 'brescia', country: 'Italia' },
    { city: 'Monaco', country: 'Germania', visitCount: 2 }
  ]);
  assert.strictEqual(st.total, 5);
  assert.deepStrictEqual(st.cities, ['Brescia', 'Monaco', 'Verona']);
  assert.deepStrictEqual(st.countries, ['Germania', 'Italia']);
  assert.strictEqual(st.favorites, 1);
  assert.strictEqual(L.geoCacheKey(45.5416, 10.2118), '45.54,10.21');
  assert.strictEqual(L.geoCacheKey(null, 10), '');
});

check('cache geo: esiti vuoti rimossi, sola citta riprova per il paese', () => {
  const cache = L.sanitizeGeoCache({
    '45.54,10.21': { city: '', country: '' },          // fallimento salvato: da buttare
    '45.44,10.99': { city: 'Verona', country: '' },    // parziale: resta, ma si riprova
    '45.46,9.19': { city: 'Milano', country: 'Italia' }
  });
  assert.deepStrictEqual(Object.keys(cache).sort(), ['45.44,10.99', '45.46,9.19']);
  const old = { address: '[GPS]: 45.54, 10.21', lat: 45.54, lng: 10.21 };
  assert.strictEqual(L.needsGeoFetch(old, cache), true); // nessuna cache utile
  const partial = { address: '[GPS]: 45.44, 10.99', lat: 45.44, lng: 10.99 };
  assert.strictEqual(L.needsGeoFetch(partial, cache), true); // manca il paese
  const full = { address: '[GPS]: 45.46, 9.19', lat: 45.46, lng: 9.19 };
  assert.strictEqual(L.needsGeoFetch(full, cache), false); // cache completa
});

check('cache completa applicata subito: paesi = 1 anche offline', () => {
  const places = [
    { address: '[GPS]: 45.54, 10.21', lat: 45.5416, lng: 10.2118 },
    { address: 'Via Roma 12, Verona', lat: 45.4384, lng: 10.9916 }
  ];
  const cache = {
    '45.54,10.21': { city: 'Brescia', country: 'Italia' },
    '45.44,10.99': { city: 'Verona', country: 'Italia' }
  };
  L.applyGeoCache(places, cache);
  const st = L.computeStats(places);
  assert.deepStrictEqual(st.cities, ['Brescia', 'Verona']);
  assert.deepStrictEqual(st.countries, ['Italia']);
  assert.strictEqual(L.needsGeoFetch(places[0], cache), false);
});

check('cache con sola citta: citta visibile, paese ancora da risolvere', () => {
  const places = [{ address: '[GPS]: 45.44, 10.99', lat: 45.44, lng: 10.99 }];
  const cache = { '45.44,10.99': { city: 'Verona', country: '' } };
  L.applyGeoCache(places, cache);
  const st = L.computeStats(places);
  assert.deepStrictEqual(st.cities, ['Verona']);
  assert.deepStrictEqual(st.countries, []);
  assert.strictEqual(L.needsGeoFetch(places[0], cache), true);
});


check('ruoli: proprietario, editor, viewer, estraneo', () => {
  const sharing = { owner: L.OWNER_EMAIL, members: { 'collega@x.it': 'viewer', 'capo@x.it': 'editor' } };
  assert.strictEqual(L.roleFor(' Bubibs@Gmail.com ', sharing), 'owner');
  assert.strictEqual(L.roleFor('capo@x.it', sharing), 'editor');
  assert.strictEqual(L.roleFor('collega@x.it', sharing), 'viewer');
  assert.strictEqual(L.roleFor('estraneo@x.it', sharing), null);
  assert.strictEqual(L.roleFor('', sharing), null);
  assert.strictEqual(L.roleFor('collega@x.it', null), null);
  assert.strictEqual(L.canEdit('owner'), true);
  assert.strictEqual(L.canEdit('editor'), true);
  assert.strictEqual(L.canEdit('viewer'), false);
  assert.strictEqual(L.canEdit(null), false);
  assert.strictEqual(L.isValidEmail('a@b.it'), true);
  assert.strictEqual(L.isValidEmail('non-email'), false);
});

check('condivisione: link Google Maps universale (Android+iPhone)', () => {
  assert.strictEqual(
    L.shareUrl({ name: 'Hotel X', lat: 45.5416, lng: 10.2118 }),
    'https://www.google.com/maps/search/?api=1&query=45.5416%2C10.2118');
  assert.strictEqual(
    L.shareUrl({ name: 'Hotel X', address: 'Via Roma 1', city: 'Verona', country: 'Italia' }),
    'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Hotel X, Via Roma 1, Verona, Italia'));
});

console.log(passed + '/' + passed + ' test superati');
