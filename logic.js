// Logica pura Ristoro Test: usata da app.js e dai test Node.
(function (root) {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    var n = Number(String(value).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function distanceKm(lat1, lon1, lat2, lon2) {
    var a = [lat1, lon1, lat2, lon2].map(toNumber);
    if (a.some(function (v) { return v === null; })) return null;
    var rad = Math.PI / 180;
    var dLat = (a[2] - a[0]) * rad;
    var dLon = (a[3] - a[1]) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a[0] * rad) * Math.cos(a[2] * rad) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 6371 * 2 * Math.asin(Math.sqrt(h));
  }

  function withDistance(places, target) {
    return (places || []).map(function (place) {
      var copy = Object.assign({}, place);
      copy._dist = target ? distanceKm(target.lat, target.lng, place.lat, place.lng) : null;
      return copy;
    });
  }

  function filterRadius(places, radiusKm) {
    if (!radiusKm || radiusKm === 'all') return places.slice();
    var radius = Number(radiusKm);
    return places.filter(function (p) { return p._dist !== null && p._dist <= radius; });
  }

  function sortPlaces(places, mode) {
    var list = places.slice();
    function fav(p) { return p.favorite ? 0 : 1; }
    function dist(p) { return p._dist === null || p._dist === undefined ? Infinity : p._dist; }
    function price(p) {
      var n = toNumber(p.price);
      return n === null ? Infinity : n;
    }
    list.sort(function (a, b) {
      if (fav(a) !== fav(b)) return fav(a) - fav(b);
      if (mode === 'rating') {
        var r = (toNumber(b.rating) || 0) - (toNumber(a.rating) || 0);
        if (r) return r;
      } else if (mode === 'name') {
        var n = String(a.name || '').localeCompare(String(b.name || ''), 'it');
        if (n) return n;
      } else if (mode === 'price') {
        var p = price(a) - price(b);
        if (p) return p;
      }
      var d = dist(a) - dist(b);
      if (d) return d;
      return String(a.name || '').localeCompare(String(b.name || ''), 'it');
    });
    return list;
  }

  function formatDistance(km) {
    if (km === null || km === undefined || !Number.isFinite(km)) return '';
    if (km < 1) return Math.round(km * 1000) + ' m';
    return km.toFixed(km < 10 ? 1 : 0).replace('.', ',') + ' km';
  }

  function formatPrice(value, type) {
    var n = toNumber(value);
    if (n === null) return '';
    var label = type === 'hotels' ? '/notte' : (type === 'restaurants' ? '/menu' : '');
    return '€ ' + n.toFixed(n % 1 ? 2 : 0).replace('.', ',') + label;
  }

  function formatDateIt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function matchesSearch(place, term) {
    var q = String(term || '').trim().toLowerCase();
    if (!q) return true;
    var hay = [place.name, place.address, place.city, place.notes, place.phone]
      .join(' ').toLowerCase();
    return q.split(/\s+/).every(function (word) { return hay.indexOf(word) !== -1; });
  }


  // I posti salvati con la vecchia app non hanno city/country:
  // l'indirizzo e' spesso "[GPS]: lat, lng" oppure "Via X 9, Citta'".
  function parseCityFromAddress(address) {
    var a = String(address || '').trim();
    if (!a || /gps/i.test(a)) return '';
    var parts = a.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length < 2) return '';
    var last = parts[parts.length - 1].replace(/^\d{4,5}\s+/, '').trim();
    if (!last || /\d/.test(last)) return '';
    return last;
  }

  function deriveGeo(place) {
    place = place || {};
    return {
      city: String(place.city || '').trim() || parseCityFromAddress(place.address),
      country: String(place.country || '').trim()
    };
  }

  function geoCacheKey(lat, lng) {
    var a = toNumber(lat), b = toNumber(lng);
    if (a === null || b === null) return '';
    return a.toFixed(2) + ',' + b.toFixed(2);
  }

  // Cache reverse-geocoding: un esito vuoto (rete assente, servizio giu')
  // NON deve restare salvato per sempre, altrimenti citta'/paese non vengono
  // mai riprovati e la statistica Paesi resta vuota.
  function sanitizeGeoCache(cache) {
    var out = {};
    Object.keys(cache || {}).forEach(function (key) {
      var e = cache[key] || {};
      var city = String(e.city || '').trim();
      var country = String(e.country || '').trim();
      if (city || country) out[key] = { city: city, country: country };
    });
    return out;
  }

  function applyGeoEntry(place, entry) {
    if (!place || !entry) return false;
    var changed = false;
    if (!place.city && entry.city) { place.city = entry.city; changed = true; }
    if (!place.country && entry.country) { place.country = entry.country; changed = true; }
    return changed;
  }

  // Applica subito indirizzo + cache locale (anche offline): i numeri in
  // Home devono essere giusti appena la pagina si apre, senza aspettare rete.
  function applyGeoCache(places, cache) {
    var changed = 0;
    (places || []).forEach(function (place) {
      if (applyGeoEntry(place, deriveGeo(place))) changed++;
      var key = geoCacheKey(place.lat, place.lng);
      if (key && cache && applyGeoEntry(place, cache[key])) changed++;
    });
    return changed;
  }

  // Serve una nuova richiesta solo se manca ancora citta' o paese e la cache
  // non li fornisce (cache con sola citta' -> si riprova per il paese).
  function needsGeoFetch(place, cache) {
    if (!place || place.lat == null || place.lng == null) return false;
    var key = geoCacheKey(place.lat, place.lng);
    if (!key) return false;
    var entry = (cache && cache[key]) || {};
    var city = String(place.city || '').trim() || parseCityFromAddress(place.address) || entry.city;
    var country = String(place.country || '').trim() || entry.country;
    return !city || !country;
  }

  function computeStats(places) {
    var cities = {}, countries = {}, favorites = 0;
    (places || []).forEach(function (p) {
      var g = deriveGeo(p);
      if (g.city && !cities[g.city.toLowerCase()]) cities[g.city.toLowerCase()] = g.city;
      if (g.country && !countries[g.country.toLowerCase()]) countries[g.country.toLowerCase()] = g.country;
      if (p.favorite) favorites++;
    });
    return {
      total: (places || []).length,
      cities: Object.values(cities).sort(function (a, b) { return a.localeCompare(b, 'it'); }),
      countries: Object.values(countries).sort(function (a, b) { return a.localeCompare(b, 'it'); }),
      favorites: favorites
    };
  }

  // ---------- accesso e condivisione ----------
  var OWNER_EMAIL = 'bubibs@gmail.com';

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }
  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
  }
  // sharing = { owner, members: { 'email': 'viewer'|'editor' } }
  function roleFor(email, sharing) {
    var e = normalizeEmail(email);
    if (!e) return null;
    if (e === OWNER_EMAIL) return 'owner';
    var members = (sharing && sharing.members) || {};
    var role = members[e];
    return (role === 'viewer' || role === 'editor') ? role : null;
  }
  function canEdit(role) { return role === 'owner' || role === 'editor'; }

  // Link di condivisione universale (Android + iPhone): Google Maps.
  // Coordinate precise se ci sono (posti GPS), altrimenti nome+indirizzo.
  // La navigazione personale di Fabio resta Apple Maps (navUrl in app.js).
  function shareUrl(p) {
    p = p || {};
    var q = (p.lat != null && p.lng != null) ? p.lat + ',' + p.lng
      : [p.name, p.address, p.city, p.country].filter(Boolean).join(', ');
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
  }

  var api = {
    escapeHtml: escapeHtml,
    toNumber: toNumber,
    distanceKm: distanceKm,
    withDistance: withDistance,
    filterRadius: filterRadius,
    sortPlaces: sortPlaces,
    formatDistance: formatDistance,
    formatPrice: formatPrice,
    formatDateIt: formatDateIt,
    matchesSearch: matchesSearch,
    parseCityFromAddress: parseCityFromAddress,
    deriveGeo: deriveGeo,
    geoCacheKey: geoCacheKey,
    sanitizeGeoCache: sanitizeGeoCache,
    applyGeoEntry: applyGeoEntry,
    applyGeoCache: applyGeoCache,
    needsGeoFetch: needsGeoFetch,
    computeStats: computeStats,
    OWNER_EMAIL: OWNER_EMAIL,
    normalizeEmail: normalizeEmail,
    isValidEmail: isValidEmail,
    roleFor: roleFor,
    canEdit: canEdit,
    shareUrl: shareUrl
  };

  root.RistoroLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
