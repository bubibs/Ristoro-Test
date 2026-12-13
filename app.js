// Ristoro — copia di prova collegata ai dati reali (work/hotels/restaurants)
(function () {
  'use strict';
  var L = window.RistoroLogic;
  var TYPES = {
    work: { label: 'Lavoro', singular: 'Luogo di lavoro', icon: '💼' },
    hotels: { label: 'Hotel', singular: 'Hotel', icon: '🏨' },
    restaurants: { label: 'Ristoranti & Mense', singular: 'Ristorante', icon: '🍽️' }
  };
  var DEMO = /[?&]demo=1\b/.test(location.search);
  var CACHE_KEY = 'ristoro_cache_v2';
  var GEO_CACHE_KEY = 'ristoro_geo_cache_v1';

  var state = {
    view: 'home',
    places: { work: [], hotels: [], restaurants: [] },
    loaded: false,
    loadError: null,
    location: null,
    target: null, // {lat,lng,name} centro ricerca diverso da GPS
    radius: '30',
    sort: 'distance',
    groupCity: false,
    filter: 'all',
    search: '',
    map: null,
    markers: [],
    pendingDelete: null,
    user: null,
    authReady: false, // login verificato (o demo)
    role: null, // owner | editor | viewer | null
    sharing: null,
    authError: ''
  };
  function canEdit() { return DEMO || L.canEdit(state.role); }

  var DEMO_PLACES = {
    work: [
      { id: 'demo-w1', name: 'Stabilimento Esempio (finto)', address: 'Via Industria 10', city: 'Brescia', country: 'Italia', lat: 45.5416, lng: 10.2118, phone: '', notes: 'Ingresso merci sul retro. Chiedere di Marco.', tags: ['cliente'], favorite: true, visitCount: 6, lastVisitedAt: '2026-12-10T09:00:00.000Z' }
    ],
    hotels: [
      { id: 'demo-h1', name: 'Hotel Esempio (finto)', address: 'Via Roma 1', city: 'Brescia', country: 'Italia', lat: 45.5398, lng: 10.2205, phone: '+39 030 000000', rating: 4, price: 78, favorite: true, tags: ['comodo'], amenities: { parking: true, dinner: true, elevator: true }, notes: 'Camera silenziosa lato cortile. Colazione dalle 6:30.', openHours: '00:00-23:59', visitCount: 4, lastVisitedAt: '2026-12-09T21:00:00.000Z' },
      { id: 'demo-h2', name: 'Motel Da Provare (finto)', address: 'Strada Statale 11', city: 'Rezzato', country: 'Italia', lat: 45.5167, lng: 10.3333, rating: 0, price: 62, tags: ['da provare'], amenities: { parking: true }, notes: 'Consigliato da un collega.', visitCount: 0 }
    ],
    restaurants: [
      { id: 'demo-r1', name: 'Trattoria Esempio (finta)', address: 'Piazza Duomo 3', city: 'Brescia', country: 'Italia', lat: 45.5390, lng: 10.2210, phone: '+39 030 111111', rating: 5, price: 18, favorite: true, tags: ['menu operai'], notes: 'Menu del giorno ottimo, arrivare prima delle 12:30.', openHours: '11:30-14:30, 18:30-22:30', visitCount: 8, lastVisitedAt: '2026-12-11T12:15:00.000Z' }
    ]
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function esc(v) { return L.escapeHtml(v); }
  function allPlaces() {
    var out = [];
    Object.keys(TYPES).forEach(function (type) {
      state.places[type].forEach(function (p) { out.push(Object.assign({ _type: type }, p)); });
    });
    return out;
  }
  function targetPoint() { return state.target || state.location; }
  function driveEstimate(km) {
    if (km === null || km === undefined) return '';
    var minutes = Math.max(2, Math.round(km * 1.35 / 55 * 60));
    if (minutes < 60) return '≈ ' + minutes + ' min in auto';
    return '≈ ' + Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0') + ' in auto';
  }
  function isOpenNow(place, now) {
    if (!place.openHours) return null;
    var ranges = String(place.openHours).split(/[,;]/);
    var mins = now.getHours() * 60 + now.getMinutes();
    var parsed = false;
    for (var i = 0; i < ranges.length; i++) {
      var m = ranges[i].trim().match(/^(\d{1,2})[:.](\d{2})\s*-\s*(\d{1,2})[:.](\d{2})$/);
      if (!m) continue;
      parsed = true;
      var start = Number(m[1]) * 60 + Number(m[2]);
      var end = Number(m[3]) * 60 + Number(m[4]);
      if (end <= start) end += 24 * 60;
      var cur = mins < start && end > 24 * 60 ? mins + 24 * 60 : mins;
      if (cur >= start && cur <= end) return true;
    }
    return parsed ? false : null;
  }
  function tagsOf(place) {
    if (Array.isArray(place.tags)) return place.tags.filter(Boolean);
    if (typeof place.tags === 'string') return place.tags.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    return [];
  }
  function isToTry(place) {
    return !place.lastVisitedAt && !(place.visitCount > 0);
  }

  // ---------- dati ----------
  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.places)); } catch (e) {}
  }
  function loadCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return false;
      var data = JSON.parse(raw);
      ['work', 'hotels', 'restaurants'].forEach(function (t) {
        if (Array.isArray(data[t])) state.places[t] = data[t];
      });
      return true;
    } catch (e) { return false; }
  }

  async function loadAll() {
    if (DEMO) {
      state.places = JSON.parse(JSON.stringify(DEMO_PLACES));
      state.loaded = true;
      return;
    }
    var hadCache = loadCache();
    if (hadCache) { applyCachedGeo(); render(); }
    try {
      var results = await Promise.all(['work', 'hotels', 'restaurants'].map(function (t) {
        return window.DB.getPlaces(t);
      }));
      state.places = { work: results[0], hotels: results[1], restaurants: results[2] };
      applyCachedGeo();
      state.loaded = true;
      state.loadError = null;
      saveCache();
    } catch (err) {
      console.error(err);
      state.loaded = true;
      state.loadError = hadCache
        ? 'Cloud non raggiungibile: stai vedendo i dati salvati sul telefono.'
        : 'Cloud non raggiungibile e nessuna copia sul telefono. Controlla la connessione e riprova.';
    }
  }



  // Citta'/paese dei posti vecchi: derivati in lettura, mai scritti su Firestore.
  // 1) dall'indirizzo se contiene la citta'; 2) reverse-geocoding dalle
  // coordinate con cache locale permanente (una volta sola per zona).
  var enrichingGeo = false;
  function loadGeoCache() {
    try { return L.sanitizeGeoCache(JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}')); }
    catch (e) { return {}; }
  }
  function saveGeoCache(cache) {
    try { localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache)); } catch (e) {}
  }
  // Citta'/paese da indirizzo + cache locale, subito e anche offline.
  function applyCachedGeo() {
    if (DEMO) return false;
    // Riferimenti veri (non le copie di allPlaces): la citta'/paese
    // devono restare sui posti in stato e nella cache locale.
    var refs = [];
    Object.keys(TYPES).forEach(function (t) { refs = refs.concat(state.places[t]); });
    return L.applyGeoCache(refs, loadGeoCache()) > 0;
  }
  function updateStatsStrip() {
    var old = document.querySelector('.stats');
    if (old && old.parentNode) old.parentNode.replaceChild(statsStrip(), old);
  }
  async function enrichGeo() {
    if (DEMO || enrichingGeo) return;
    enrichingGeo = true;
    try {
      var cache = loadGeoCache();
      saveGeoCache(cache); // rimuove eventuali esiti vuoti salvati in passato
      if (applyCachedGeo()) { saveCache(); updateStatsStrip(); }
      // Una richiesta per zona (chiave), non per posto.
      var todo = {};
      allPlaces().forEach(function (place) {
        if (L.needsGeoFetch(place, cache)) {
          var key = L.geoCacheKey(place.lat, place.lng);
          if (key && !todo[key]) todo[key] = place;
        }
      });
      var keys = Object.keys(todo);
      for (var i = 0; i < keys.length; i++) {
        var place = todo[keys[i]];
        var info = await reverseGeocode(place.lat, place.lng);
        if (info && (info.city || info.country)) {
          var prev = cache[keys[i]] || {};
          cache[keys[i]] = {
            city: info.city || prev.city || '',
            country: info.country || prev.country || ''
          };
          saveGeoCache(cache);
          if (applyCachedGeo()) { saveCache(); updateStatsStrip(); }
        }
        // Esito vuoto/non riuscito: NON si salva in cache, si riprova
        // alla prossima apertura o al ritorno della connessione.
        if (i < keys.length - 1) {
          await new Promise(function (r) { setTimeout(r, 1100); }); // limiti Nominatim
        }
      }
    } catch (e) { console.warn('Arricchimento citta/paese non riuscito', e); }
    enrichingGeo = false;
  }

  async function persistUpdate(type, place, patch) {
    if (!canEdit()) return; // sola lettura: nessuna modifica
    Object.assign(place, patch);
    saveCache();
    if (DEMO || String(place.id).indexOf('demo-') === 0) return;
    try { await window.DB.updatePlace(type, place.id, patch); }
    catch (err) { console.warn('Aggiornamento in coda offline', err); }
  }

  async function markVisited(type, place) {
    var now = new Date().toISOString();
    var patch = {
      lastVisitedAt: now,
      visitCount: (Number(place.visitCount) || 0) + 1,
      updatedAt: now
    };
    await persistUpdate(type, place, patch);
  }

  // ---------- navigazione ----------
  function setView(view) {
    state.view = view;
    state.search = '';
    state.filter = 'all';
    document.querySelectorAll('.nav-item').forEach(function (b) {
      b.classList.toggle('active', b.dataset.view === view);
    });
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderLogin(main) {
    var box = el('div', 'login-box');
    box.appendChild(el('div', 'login-pin', '📍'));
    box.appendChild(el('h2', '', 'Accedi per vedere i tuoi posti'));
    if (!state.authReady) {
      box.appendChild(el('p', 'muted', 'Verifica accesso in corso…'));
    } else if (state.user && !state.role) {
      box.appendChild(el('p', 'muted',
        'Sei entrato come ' + (state.user.email || '') + ', ma questo account non è autorizzato. ' +
        'Chiedi a Fabio di aggiungerti dalla condivisione, oppure esci e accedi con l’account giusto.'));
      var out = el('button', 'btn', 'Esci e cambia account');
      out.onclick = async function () { await window.DB.signOut(); };
      box.appendChild(out);
    } else {
      box.appendChild(el('p', 'muted',
        'Hotel, ristoranti e luoghi di intervento sono protetti: entra con il tuo account Google.'));
      var btn = el('button', 'btn btn-gold login-btn', '🔐 Accedi con Google');
      btn.onclick = async function () {
        btn.disabled = true; btn.textContent = 'Accesso in corso…';
        state.authError = '';
        try { await window.DB.signInGoogle(); }
        catch (e) {
          btn.disabled = false; btn.textContent = '🔐 Accedi con Google';
          state.authError = loginErrorText(e);
          render();
        }
      };
      box.appendChild(btn);
      if (state.authError) box.appendChild(el('p', 'login-error', state.authError));
    }
    main.appendChild(box);
  }

  function loginErrorText(e) {
    var code = e && e.code;
    if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
      return 'Accesso Google non ancora attivo: va abilitato in Firebase Console → Authentication → Sign-in method → Google. ' +
        'Finché non è attivo, nessuno può entrare (i dati restano al sicuro).';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'Dominio non autorizzato: in Firebase Console → Authentication → Settings → Authorized domains va aggiunto bubibs.github.io.';
    }
    if (code === 'auth/popup-closed-by-user') return 'Accesso annullato: riprova quando vuoi.';
    if (code === 'auth/network-request-failed') return 'Nessuna connessione: riprova quando torna la rete.';
    return 'Accesso non riuscito (' + (code || 'errore sconosciuto') + '). Riprova; se continua, controlla la configurazione in Firebase Console.';
  }

  function render() {
    var main = $('#app-content');
    main.innerHTML = '';
    if (!DEMO && (!state.authReady || !state.user || !state.role)) {
      renderLogin(main);
      return;
    }
    if (!state.loaded) {
      main.appendChild(el('div', 'skeleton'));
      var s2 = el('div', 'skeleton'); s2.style.marginTop = '13px'; main.appendChild(s2);
      return;
    }
    if (state.loadError) {
      var warn = el('div', 'empty', state.loadError);
      var retry = el('button', 'btn btn-gold', 'Riprova');
      retry.style.marginTop = '14px';
      retry.onclick = async function () { state.loaded = false; render(); await loadAll(); render(); enrichGeo(); };
      warn.appendChild(document.createElement('br'));
      warn.appendChild(retry);
      main.appendChild(warn);
      if (!allPlaces().length) return;
    }
    if (state.view === 'home') renderHome(main);
    else renderList(main, state.view);
  }

  function statsStrip() {
    var st = L.computeStats(allPlaces());
    var wrap = el('div', 'stats');
    [
      [st.total, 'posti'],
      [st.cities.length, 'città'],
      [st.countries.length || '—', 'paesi']
    ].forEach(function (pair) {
      var box = el('div', 'stat');
      box.appendChild(el('b', '', String(pair[0])));
      box.appendChild(el('span', '', pair[1]));
      wrap.appendChild(box);
    });
    return wrap;
  }

  // ---------- home ----------
  function renderHome(main) {
    var head = el('div', 'view-head');
    var titleBox = el('div');
    titleBox.appendChild(el('h2', '', 'Dove sei, cosa c’è vicino'));
    titleBox.appendChild(el('div', 'muted small', 'Dormire, mangiare e interventi, sempre a portata.'));
    head.appendChild(titleBox);
    main.appendChild(head);

    var segna = el('button', 'segna-qui');
    segna.innerHTML = '<span class="pin">📍</span><span><b>Segna qui</b><span>GPS automatico · solo il nome · 10 secondi</span></span>';
    segna.onclick = openQuickAdd;
    if (canEdit()) main.appendChild(segna);

    main.appendChild(statsStrip());

    var searchRow = el('div', 'search-row');
    var search = el('input', 'search-bar');
    search.type = 'search';
    search.placeholder = 'Cerca ovunque: nome, città, tag, nota…';
    search.value = state.search;
    search.oninput = function () {
      state.search = search.value;
      renderHomeResults();
    };
    var cityBtn = el('button', 'btn', 'Città');
    cityBtn.title = 'Sposta il centro ricerca su una città (anche estero)';
    cityBtn.onclick = openCitySearch;
    searchRow.appendChild(search);
    searchRow.appendChild(cityBtn);
    main.appendChild(searchRow);

    if (state.target) {
      var targetBar = el('div', 'small');
      targetBar.style.margin = '2px 2px 10px';
      targetBar.innerHTML = 'Centro ricerca: <b style="color:var(--gold)">' + esc(state.target.name) + '</b> ';
      var reset = el('button', 'btn btn-ghost', 'Torna al GPS');
      reset.style.padding = '6px 10px'; reset.style.minHeight = '36px';
      reset.onclick = function () { state.target = null; render(); };
      targetBar.appendChild(reset);
      main.appendChild(targetBar);
    }

    var mapWrap = el('div', 'map-wrap');
    var mapDiv = el('div'); mapDiv.id = 'main-map';
    mapWrap.appendChild(mapDiv);
    main.appendChild(mapWrap);
    var addr = el('div', 'address-box', state.location ? 'Posizione GPS attiva' : 'Cerco la posizione GPS…');
    addr.id = 'current-address';
    main.appendChild(addr);

    var controls = el('div', 'controls');
    controls.innerHTML =
      '<label>Raggio vicinanze<select id="radius-sel">' +
      '<option value="10">Entro 10 km</option><option value="30">Entro 30 km</option>' +
      '<option value="100">Entro 100 km</option><option value="all">Mostra tutti</option></select></label>' +
      '<label>Ordina per<select id="sort-sel">' +
      '<option value="distance">Distanza</option><option value="rating">Voto</option>' +
      '<option value="price">Prezzo</option><option value="name">Nome</option></select></label>';
    main.appendChild(controls);
    $('#radius-sel', controls).value = state.radius;
    $('#sort-sel', controls).value = state.sort;
    $('#radius-sel', controls).onchange = function (e) { state.radius = e.target.value; renderHomeResults(); };
    $('#sort-sel', controls).onchange = function (e) { state.sort = e.target.value; renderHomeResults(); };

    var results = el('div'); results.id = 'home-results';
    main.appendChild(results);

    initMap();
    renderHomeResults();
    if (!state.location && !state.target) locate(false);
  }

  function renderHomeResults() {
    var box = $('#home-results');
    if (!box) return;
    box.innerHTML = '';
    var target = targetPoint();
    var places = L.withDistance(allPlaces(), target);

    if (state.search.trim()) {
      var found = L.sortPlaces(places.filter(function (p) { return L.matchesSearch(p, state.search); }), state.sort);
      box.appendChild(el('h3', '', 'Risultati ricerca (' + found.length + ')'));
      box.appendChild(cardList(found, 'Nessun posto trovato. Prova con un’altra parola.'));
      return;
    }

    // Il più vicino per categoria (stile "nearby saved")
    if (target) {
      var nearest = [];
      ['hotels', 'restaurants', 'work'].forEach(function (type) {
        var list = L.sortPlaces(places.filter(function (p) { return p._type === type && p._dist !== null; }), 'distance');
        if (list.length) nearest.push(list[0]);
      });
      if (nearest.length) {
        box.appendChild(el('h3', '', '⭐ Il più vicino a te'));
        box.appendChild(cardList(nearest, ''));
      }
    }

    var nearby = L.filterRadius(places, state.radius);
    nearby = L.sortPlaces(nearby, state.sort);
    var title = state.radius === 'all' ? 'Tutti i posti' : 'Vicinanze entro ' + state.radius + ' km';
    box.appendChild(el('h3', '', title + ' (' + nearby.length + ')'));
    if (!target) {
      box.appendChild(el('div', 'empty', 'Attiva la posizione per vedere distanze e vicinanze. Intanto trovi tutto nelle schede qui sotto.'));
    }
    box.appendChild(cardList(nearby, 'Nessun posto in questo raggio. Allarga il raggio o segna il primo con “Segna qui”.'));

    var toTry = L.sortPlaces(places.filter(isToTry), 'distance').slice(0, 5);
    if (toTry.length) {
      box.appendChild(el('h3', '', '🔖 Da provare'));
      box.appendChild(cardList(toTry, ''));
    }
    var recent = places.filter(function (p) { return p.lastVisitedAt; })
      .sort(function (a, b) { return String(b.lastVisitedAt).localeCompare(String(a.lastVisitedAt)); })
      .slice(0, 5);
    if (recent.length) {
      box.appendChild(el('h3', '', '🕘 Ultime visite'));
      box.appendChild(cardList(recent, ''));
    }
  }

  // ---------- liste ----------
  var FILTERS = [
    ['all', 'Tutti'], ['favorite', '★ Preferiti'], ['parking', '🅿 Parcheggio'],
    ['dinner', '🍽 Cena'], ['open', '🟢 Aperto ora'], ['totry', '🔖 Da provare']
  ];

  function applyFilter(places) {
    var now = new Date();
    return places.filter(function (p) {
      if (state.filter === 'favorite') return !!p.favorite;
      if (state.filter === 'parking') return !!(p.amenities && p.amenities.parking);
      if (state.filter === 'dinner') return !!(p.amenities && p.amenities.dinner);
      if (state.filter === 'open') return isOpenNow(p, now) === true;
      if (state.filter === 'totry') return isToTry(p);
      return true;
    });
  }

  function renderList(main, type) {
    var head = el('div', 'view-head');
    head.appendChild(el('h2', '', TYPES[type].icon + ' ' + TYPES[type].label));
    var add = el('button', 'btn btn-gold', '+ Aggiungi');
    add.onclick = function () { openForm(type, null); };
    if (canEdit()) head.appendChild(add);
    main.appendChild(head);

    var search = el('input', 'search-bar');
    search.type = 'search';
    search.placeholder = 'Cerca nome, città, tag o nota…';
    search.value = state.search;
    main.appendChild(search);

    var chips = el('div', 'chips');
    FILTERS.forEach(function (pair) {
      var chip = el('button', 'chip' + (state.filter === pair[0] ? ' active' : ''), pair[1]);
      chip.onclick = function () { state.filter = pair[0]; render(); };
      chips.appendChild(chip);
    });
    // Tag presenti in questa categoria
    var tagSet = {};
    state.places[type].forEach(function (p) { tagsOf(p).forEach(function (t) { tagSet[t] = true; }); });
    Object.keys(tagSet).sort().slice(0, 12).forEach(function (tag) {
      var key = 'tag:' + tag;
      var chip = el('button', 'chip' + (state.filter === key ? ' active' : ''), '#' + tag);
      chip.onclick = function () { state.filter = key; render(); };
      chips.appendChild(chip);
    });
    main.appendChild(chips);

    var controls = el('div', 'controls');
    controls.innerHTML =
      '<label>Ordina per<select id="list-sort">' +
      '<option value="distance">Distanza</option><option value="rating">Voto</option>' +
      '<option value="price">Prezzo</option><option value="name">Nome</option></select></label>' +
      '<label>Vista<select id="list-group">' +
      '<option value="list">Lista</option><option value="city">Raggruppa per città</option></select></label>';
    main.appendChild(controls);
    $('#list-sort', controls).value = state.sort;
    $('#list-group', controls).value = state.groupCity ? 'city' : 'list';
    $('#list-sort', controls).onchange = function (e) { state.sort = e.target.value; draw(); };
    $('#list-group', controls).onchange = function (e) { state.groupCity = e.target.value === 'city'; draw(); };

    var box = el('div'); box.id = 'list-results';
    main.appendChild(box);
    search.oninput = function () { state.search = search.value; draw(); };

    function draw() {
      box.innerHTML = '';
      var places = L.withDistance(state.places[type].map(function (p) {
        return Object.assign({ _type: type }, p);
      }), targetPoint());
      if (state.filter.indexOf('tag:') === 0) {
        var tag = state.filter.slice(4);
        places = places.filter(function (p) { return tagsOf(p).indexOf(tag) !== -1; });
      } else {
        places = applyFilter(places);
      }
      places = places.filter(function (p) { return L.matchesSearch(p, state.search); });
      places = L.sortPlaces(places, state.sort);

      if (!places.length) {
        box.appendChild(el('div', 'empty', 'Nessun posto qui. Aggiungine uno con “+ Aggiungi” o “Segna qui” dalla Home.'));
        return;
      }
      if (!state.groupCity) {
        box.appendChild(cardList(places, ''));
        return;
      }
      var groups = {};
      places.forEach(function (p) {
        var city = (p.city || 'Senza città').trim() || 'Senza città';
        (groups[city] = groups[city] || []).push(p);
      });
      Object.keys(groups).sort(function (a, b) { return a.localeCompare(b, 'it'); }).forEach(function (city) {
        box.appendChild(el('div', 'city-head', '📍 ' + city + ' · ' + groups[city].length));
        box.appendChild(cardList(groups[city], ''));
      });
    }
    draw();
    if (!state.location) locate(true);
  }

  // ---------- schede posto ----------
  function cardList(places, emptyText) {
    var wrap = el('div', 'cards');
    if (!places.length) {
      if (emptyText) wrap.appendChild(el('div', 'empty', emptyText));
      return wrap;
    }
    places.forEach(function (p) { wrap.appendChild(placeCard(p)); });
    return wrap;
  }

  function navUrl(p) {
    var dest = (p.lat != null && p.lng != null) ? p.lat + ',' + p.lng
      : encodeURIComponent([p.name, p.address, p.city].filter(Boolean).join(', '));
    return 'https://maps.apple.com/?daddr=' + dest;
  }

  function placeCard(p) {
    var type = p._type;
    var card = el('article', 'card');
    if (p.photo) {
      var img = el('img', 'card-hero');
      img.src = p.photo;
      img.alt = '';
      img.loading = 'lazy';
      card.appendChild(img);
    }
    var body = el('div', 'card-body');
    var top = el('div', 'card-top');
    var ico = el('div', 'cat-ico cat-' + type, TYPES[type].icon);
    top.appendChild(ico);
    var titleBox = el('div');
    titleBox.style.flex = '1';
    titleBox.appendChild(el('div', 'card-title', p.name || 'Senza nome'));
    var addr = [p.address, p.city, p.country].filter(Boolean).join(', ');
    titleBox.appendChild(el('div', 'card-addr', addr || 'Posizione GPS'));
    top.appendChild(titleBox);
    var fav = el('button', 'fav-btn' + (p.favorite ? ' on' : ''), p.favorite ? '★' : '☆');
    fav.title = 'Preferito';
    fav.disabled = !canEdit();
    fav.onclick = async function (e) {
      e.stopPropagation();
      await persistUpdate(type, findPlace(type, p.id), { favorite: !p.favorite, updatedAt: new Date().toISOString() });
      render();
    };
    top.appendChild(fav);
    body.appendChild(top);

    var badges = el('div', 'badges');
    function badge(text, cls) { if (text) badges.appendChild(el('span', 'badge ' + (cls || ''), text)); }
    if (p._dist !== null && p._dist !== undefined) badge('🚗 ' + L.formatDistance(p._dist) + ' · ' + driveEstimate(p._dist), 'gold');
    if (p.rating) badge('★'.repeat(Math.min(5, p.rating)) + '☆'.repeat(Math.max(0, 5 - p.rating)), 'gold');
    badge(L.formatPrice(p.price, type), 'gold');
    var open = isOpenNow(p, new Date());
    if (open === true) badge('🟢 Aperto ora', 'green');
    if (open === false) badge('🔴 Chiuso ora', 'red');
    if (isToTry(p)) badge('🔖 Da provare');
    if (p.example) badge('Esempio finto');
    if (p.amenities) {
      if (p.amenities.parking) badge('🅿 Parcheggio');
      if (p.amenities.dinner) badge('🍽 Cena');
      if (p.amenities.pool) badge('🏊 Piscina');
      if (p.amenities.gym) badge('🏋 Palestra');
      if (p.amenities.bar) badge('🍸 Bar');
      if (p.amenities.elevator) badge('🛗 Ascensore');
    }
    tagsOf(p).forEach(function (t) { badge('#' + t); });
    if (badges.children.length) body.appendChild(badges);

    if (p.lastVisitedAt) {
      body.appendChild(el('div', 'muted small', 'Ultima visita: ' + L.formatDateIt(p.lastVisitedAt) +
        (p.visitCount ? ' · ' + p.visitCount + ' volte' : '')));
    }
    if (p.notes) body.appendChild(el('div', 'notes', p.notes));

    var actions = el('div', 'actions');
    var nav = el('a', 'btn btn-primary', '📍 Naviga');
    nav.href = navUrl(p); nav.target = '_blank'; nav.rel = 'noopener';
    nav.onclick = function () { markVisited(type, findPlace(type, p.id)); };
    actions.appendChild(nav);
    if (p.phone) {
      var call = el('a', 'btn', '📞 Chiama');
      call.href = 'tel:' + String(p.phone).replace(/[^+\d]/g, '');
      actions.appendChild(call);
    } else {
      var noCall = el('button', 'btn', '📞 —'); noCall.disabled = true; noCall.style.opacity = '.45';
      actions.appendChild(noCall);
    }
    var share = el('button', 'btn', '↗ Condividi');
    share.onclick = function (e) { e.stopPropagation(); sharePlace(p); };
    actions.appendChild(share);
    var more = el('button', 'btn', '•••');
    more.onclick = function (e) { e.stopPropagation(); openDetail(type, findPlace(type, p.id)); };
    actions.appendChild(more);
    body.appendChild(actions);

    card.appendChild(body);
    card.onclick = function () { openDetail(type, findPlace(type, p.id)); };
    return card;
  }

  function findPlace(type, id) {
    return state.places[type].find(function (p) { return String(p.id) === String(id); }) || {};
  }

  async function sharePlace(p) {
    var lines = [
      TYPES[p._type].icon + ' ' + (p.name || ''),
      [p.address, p.city, p.country].filter(Boolean).join(', '),
      p.phone ? 'Tel: ' + p.phone : '',
      p.price ? 'Prezzo: ' + L.formatPrice(p.price, p._type) : '',
      p.rating ? 'Voto: ' + '★'.repeat(Math.min(5, p.rating)) : '',
      p.notes ? 'Note: ' + p.notes : '',
      'Apri in Maps: ' + L.shareUrl(p)
    ].filter(Boolean);
    var text = lines.join('\n');
    if (navigator.share) {
      try { await navigator.share({ title: p.name, text: text }); return; } catch (e) {}
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }

  // ---------- mappa MapLibre + OpenFreeMap ----------
  function initMap() {
    var mapEl = $('#main-map');
    if (!mapEl || typeof maplibregl === 'undefined') {
      if (mapEl) mapEl.innerHTML = '<div class="empty" style="margin:16px">Mappa non caricata (rete?). Le liste qui sotto funzionano comunque.</div>';
      return;
    }
    if (state.map) { try { state.map.remove(); } catch (e) {} state.map = null; state.markers = []; }
    var center = targetPoint() || { lat: 45.5416, lng: 10.2118 };
    state.map = new maplibregl.Map({
      container: mapEl,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [center.lng, center.lat],
      zoom: state.target || state.location ? 12 : 6,
      attributionControl: { compact: true }
    });
    state.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    state.map.on('load', drawMarkers);
    state.map.on('error', function () { /* tile offline: resta lo sfondo */ });
  }

  function drawMarkers() {
    if (!state.map) return;
    state.markers.forEach(function (m) { m.remove(); });
    state.markers = [];
    var target = targetPoint();
    if (target) {
      var me = el('div', 'marker-me');
      state.markers.push(new maplibregl.Marker({ element: me })
        .setLngLat([target.lng, target.lat])
        .setPopup(new maplibregl.Popup({ offset: 14 }).setText(state.target ? 'Centro ricerca: ' + state.target.name : 'La tua posizione'))
        .addTo(state.map));
    }
    L.withDistance(allPlaces(), target).forEach(function (p) {
      if (p.lat == null || p.lng == null) return;
      var node = el('div', 'map-marker marker-' + p._type);
      node.innerHTML = '<i>' + TYPES[p._type].icon + '</i>';
      var popup = el('div');
      popup.appendChild(el('b', '', p.name || ''));
      popup.appendChild(el('div', 'muted small',
        [p.city, p._dist !== null ? L.formatDistance(p._dist) + ' · ' + driveEstimate(p._dist) : '']
          .filter(Boolean).join(' · ')));
      var row = el('div'); row.style.display = 'flex'; row.style.gap = '8px'; row.style.marginTop = '10px';
      var nav = el('a', 'btn btn-primary', '📍 Naviga');
      nav.href = navUrl(p); nav.target = '_blank'; nav.rel = 'noopener';
      nav.style.padding = '9px 12px'; nav.style.minHeight = '40px';
      row.appendChild(nav);
      if (p.phone) {
        var call = el('a', 'btn', '📞');
        call.href = 'tel:' + String(p.phone).replace(/[^+\d]/g, '');
        call.style.padding = '9px 12px'; call.style.minHeight = '40px';
        row.appendChild(call);
      }
      popup.appendChild(row);
      state.markers.push(new maplibregl.Marker({ element: node })
        .setLngLat([p.lng, p.lat])
        .setPopup(new maplibregl.Popup({ offset: 24 }).setDOMContent(popup))
        .addTo(state.map));
    });
  }

  function locate(quiet) {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function (pos) {
      state.location = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      var addr = $('#current-address');
      if (addr) addr.textContent = 'Posizione GPS attiva · ' +
        state.location.lat.toFixed(4) + ', ' + state.location.lng.toFixed(4);
      reverseGeocode(state.location.lat, state.location.lng).then(function (info) {
        var a = $('#current-address');
        if (a && info && info.label) a.textContent = '📍 ' + info.label;
      });
      if (state.view === 'home' && !state.target) {
        if (state.map) state.map.flyTo({ center: [state.location.lng, state.location.lat], zoom: 12 });
        drawMarkers();
        renderHomeResults();
      } else if (!quiet) {
        render();
      }
    }, function () {
      var addr = $('#current-address');
      if (addr) addr.textContent = 'GPS non disponibile: usa “Città” per spostare il centro ricerca.';
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  }

  async function reverseGeocode(lat, lng) {
    var out = null;
    try {
      var res = await fetch('https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&accept-language=it&lat=' +
        encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng));
      var data = await res.json();
      var a = data.address || {};
      out = {
        label: [a.road, a.house_number, a.city || a.town || a.village].filter(Boolean).join(', ') ||
          (data.display_name || '').split(',').slice(0, 2).join(', '),
        address: [a.road, a.house_number].filter(Boolean).join(' '),
        city: a.city || a.town || a.village || a.municipality || '',
        country: a.country || ''
      };
    } catch (e) { out = null; }
    if (!out || !out.country) {
      // Fallback gratuito senza chiave: se Nominatim e' irraggiungibile o
      // incompleto, il paese deve comunque arrivare.
      try {
        var res2 = await fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' +
          encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lng) + '&localityLanguage=it');
        var d2 = await res2.json();
        var city2 = d2.city || d2.locality || '';
        var country2 = d2.countryName || '';
        if (city2 || country2) {
          out = {
            label: (out && out.label) || [city2, country2].filter(Boolean).join(', '),
            address: (out && out.address) || '',
            city: (out && out.city) || city2,
            country: country2
          };
        }
      } catch (e) { /* resta out (anche null): il chiamante riprovera' */ }
    }
    return out;
  }

  async function geocode(query) {
    var res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=5&addressdetails=1&accept-language=it&q=' +
      encodeURIComponent(query));
    return res.json();
  }

  // ---------- fogli (sheet) ----------
  function openSheet(build) {
    closeSheet();
    var backdrop = el('div', 'sheet-backdrop');
    var sheet = el('div', 'sheet');
    sheet.appendChild(el('div', 'sheet-grip'));
    build(sheet);
    backdrop.appendChild(sheet);
    backdrop.onclick = function (e) { if (e.target === backdrop) closeSheet(); };
    $('#sheet-root').appendChild(backdrop);
    return sheet;
  }
  function closeSheet() { $('#sheet-root').innerHTML = ''; maybeShowUpdateBanner(); }

  function field(labelText, input) {
    var wrap = el('div', 'field');
    wrap.appendChild(el('label', '', labelText));
    wrap.appendChild(input);
    return wrap;
  }
  function textInput(value, placeholder, type) {
    var input = el('input');
    input.type = type || 'text';
    input.value = value || '';
    input.placeholder = placeholder || '';
    return input;
  }

  // Segna qui: GPS automatico, categoria, solo nome obbligatorio.
  function openQuickAdd() {
    if (!canEdit()) return;
    var chosen = 'hotels';
    var coords = state.location ? Object.assign({}, state.location) : null;
    var geoInfo = null;
    openSheet(function (sheet) {
      sheet.appendChild(el('h2', '', '📍 Segna qui'));
      sheet.appendChild(el('div', 'muted small', 'Sei sul posto? Nome e via: il resto lo completi dopo con calma.'));
      var seg = el('div', 'segmented');
      Object.keys(TYPES).forEach(function (type) {
        var b = el('button', type === chosen ? 'active' : '', TYPES[type].icon + ' ' + TYPES[type].label.split(' ')[0]);
        b.onclick = function () {
          chosen = type;
          seg.querySelectorAll('button').forEach(function (x) { x.classList.remove('active'); });
          b.classList.add('active');
        };
        seg.appendChild(b);
      });
      sheet.appendChild(seg);
      var name = textInput('', 'Nome del posto (obbligatorio)');
      name.autocomplete = 'off';
      sheet.appendChild(field('Nome', name));
      var gpsLine = el('div', 'muted small', coords ? 'GPS già agganciato ✓' : 'Cerco il GPS…');
      sheet.appendChild(gpsLine);
      var save = el('button', 'btn btn-gold btn-big btn-block', 'Salva subito');
      save.style.marginTop = '16px';
      save.onclick = async function () {
        var value = name.value.trim();
        if (!value) { name.focus(); name.style.borderColor = 'var(--red)'; return; }
        save.disabled = true; save.textContent = 'Salvo…';
        var now = new Date().toISOString();
        var data = {
          name: value,
          address: geoInfo ? geoInfo.address : '',
          city: geoInfo ? geoInfo.city : '',
          country: geoInfo ? geoInfo.country : '',
          phone: '', notes: '', tags: [], favorite: false,
          lat: coords ? coords.lat : null,
          lng: coords ? coords.lng : null,
          createdAt: now, updatedAt: now,
          lastVisitedAt: now, visitCount: 1
        };
        try {
          if (DEMO) data.id = 'demo-' + Date.now();
          else data.id = await window.DB.addPlace(chosen, data);
          state.places[chosen].unshift(data);
          saveCache();
          closeSheet();
          setView(chosen);
        } catch (err) {
          save.disabled = false; save.textContent = 'Salva subito';
          gpsLine.textContent = 'Salvataggio non riuscito: controlla la connessione e riprova.';
          gpsLine.style.color = 'var(--red)';
        }
      };
      sheet.appendChild(save);
      setTimeout(function () { name.focus(); }, 250);

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(async function (pos) {
          coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          state.location = coords;
          gpsLine.textContent = 'GPS agganciato ✓ · cerco indirizzo…';
          geoInfo = await reverseGeocode(coords.lat, coords.lng);
          gpsLine.textContent = geoInfo && geoInfo.label
            ? '📍 ' + geoInfo.label
            : 'GPS agganciato ✓';
        }, function () {
          gpsLine.textContent = 'GPS non disponibile: il posto si salva senza coordinate, le aggiungi dopo.';
        }, { enableHighAccuracy: true, timeout: 9000 });
      }
    });
  }

  function openCitySearch() {
    openSheet(function (sheet) {
      sheet.appendChild(el('h2', '', 'Sposta il centro ricerca'));
      sheet.appendChild(el('div', 'muted small', 'Qualsiasi città del mondo, anche estero. Le vicinanze si ricalcolano da lì.'));
      var input = textInput('', 'Es. Monaco, New York, Verona…', 'search');
      sheet.appendChild(field('Città o luogo', input));
      var results = el('div', 'menu-list');
      sheet.appendChild(results);
      var go = el('button', 'btn btn-gold btn-block', 'Cerca');
      go.onclick = async function () {
        results.innerHTML = '';
        results.appendChild(el('div', 'muted small', 'Cerco…'));
        try {
          var data = await geocode(input.value.trim());
          results.innerHTML = '';
          if (!data.length) { results.appendChild(el('div', 'empty', 'Nessun risultato.')); return; }
          data.forEach(function (item) {
            var b = el('button', 'btn', '📍 ' + item.display_name.split(',').slice(0, 3).join(', '));
            b.onclick = function () {
              state.target = {
                lat: parseFloat(item.lat), lng: parseFloat(item.lon),
                name: item.display_name.split(',')[0]
              };
              closeSheet();
              render();
            };
            results.appendChild(b);
          });
        } catch (e) {
          results.innerHTML = '';
          results.appendChild(el('div', 'empty', 'Errore di rete nella ricerca.'));
        }
      };
      sheet.appendChild(go);
      setTimeout(function () { input.focus(); }, 250);
    });
  }

  function openDetail(type, place) {
    if (!place || !place.id) return;
    var p = Object.assign({ _type: type }, place);
    var target = targetPoint();
    p._dist = target ? L.distanceKm(target.lat, target.lng, p.lat, p.lng) : null;
    openSheet(function (sheet) {
      if (p.photo) {
        var img = el('img', 'detail-hero'); img.src = p.photo; img.alt = '';
        sheet.appendChild(img);
      }
      sheet.appendChild(el('h2', '', TYPES[type].icon + ' ' + (p.name || '')));
      var badges = el('div', 'badges');
      function badge(t, c) { if (t) badges.appendChild(el('span', 'badge ' + (c || ''), t)); }
      if (p._dist !== null) badge('🚗 ' + L.formatDistance(p._dist) + ' · ' + driveEstimate(p._dist), 'gold');
      if (p.rating) badge('★'.repeat(Math.min(5, p.rating)), 'gold');
      badge(L.formatPrice(p.price, type), 'gold');
      var open = isOpenNow(p, new Date());
      if (open === true) badge('🟢 Aperto ora', 'green');
      if (open === false) badge('🔴 Chiuso ora', 'red');
      tagsOf(p).forEach(function (t) { badge('#' + t); });
      sheet.appendChild(badges);

      var dl = el('dl', 'kv');
      function row(k, v) {
        if (!v) return;
        dl.appendChild(el('dt', '', k));
        dl.appendChild(el('dd', '', v));
      }
      row('Indirizzo', [p.address, p.city, p.country].filter(Boolean).join(', '));
      row('Telefono', p.phone);
      row('Orari', p.openHours);
      row('Ultima visita', p.lastVisitedAt ? L.formatDateIt(p.lastVisitedAt) + (p.visitCount ? ' · ' + p.visitCount + ' volte' : '') : 'Mai segnato come visitato');
      row('Note', p.notes);
      sheet.appendChild(dl);

      var actions = el('div', 'actions');
      var nav = el('a', 'btn btn-primary', '📍 Naviga');
      nav.href = navUrl(p); nav.target = '_blank'; nav.rel = 'noopener';
      nav.onclick = function () { markVisited(type, place); };
      actions.appendChild(nav);
      if (p.phone) {
        var call = el('a', 'btn', '📞 Chiama');
        call.href = 'tel:' + String(p.phone).replace(/[^+\d]/g, '');
        actions.appendChild(call);
      }
      var share = el('button', 'btn', '↗ Condividi');
      share.onclick = function () { sharePlace(p); };
      actions.appendChild(share);
      var fav = el('button', 'btn', p.favorite ? '★ Preferito' : '☆ Preferito');
      fav.onclick = async function () {
        await persistUpdate(type, place, { favorite: !place.favorite, updatedAt: new Date().toISOString() });
        closeSheet(); render();
      };
      if (canEdit()) actions.appendChild(fav);
      sheet.appendChild(actions);

      var row2 = el('div', 'grid2'); row2.style.marginTop = '10px';
      if (type === 'work' && p.lat != null && p.lng != null) {
        var near = el('button', 'btn', '🔎 Vicinanze');
        near.onclick = function () {
          state.target = { lat: p.lat, lng: p.lng, name: p.name };
          closeSheet(); setView('home');
        };
        row2.appendChild(near);
        sheet.appendChild(row2);
      }

      var row3 = el('div', 'grid2'); row3.style.marginTop = '10px';
      var edit = el('button', 'btn', '✏️ Modifica');
      edit.onclick = function () { openForm(type, place); };
      if (canEdit()) row3.appendChild(edit);
      var del = el('button', 'btn btn-danger', '🗑 Elimina');
      del.onclick = function () { closeSheet(); deleteWithUndo(type, place); };
      if (canEdit()) row3.appendChild(del);
      if (canEdit()) sheet.appendChild(row3);
    });
  }

  function deleteWithUndo(type, place) {
    if (!canEdit()) return;
    var index = state.places[type].indexOf(place);
    state.places[type] = state.places[type].filter(function (p) { return p !== place; });
    saveCache(); render();
    var root = $('#undo-root');
    root.innerHTML = '';
    var bar = el('div', 'undo-bar');
    bar.appendChild(el('span', '', 'Eliminato: ' + (place.name || 'posto')));
    var undo = el('button', '', 'Annulla');
    bar.appendChild(undo);
    root.appendChild(bar);
    var timer = setTimeout(async function () {
      root.innerHTML = '';
      if (!DEMO && String(place.id).indexOf('demo-') !== 0) {
        try { await window.DB.deletePlace(type, place.id); }
        catch (err) { console.warn('Eliminazione in coda offline', err); }
      }
    }, 6000);
    undo.onclick = function () {
      clearTimeout(timer);
      root.innerHTML = '';
      state.places[type].splice(Math.max(0, index), 0, place);
      saveCache(); render();
    };
  }

  // ---------- modulo completo ----------
  function openForm(type, place) {
    if (!canEdit()) return;
    var editing = !!place;
    var draft = Object.assign({
      name: '', address: '', city: '', country: '', phone: '', notes: '',
      rating: 0, price: '', tags: [], favorite: false, openHours: '',
      photo: '', website: '', lat: null, lng: null, amenities: {}
    }, place || {});
    var rating = Number(draft.rating) || 0;
    var photoData = draft.photo || '';

    openSheet(function (sheet) {
      sheet.appendChild(el('h2', '', (editing ? 'Modifica ' : 'Aggiungi ') + TYPES[type].singular));

      var name = textInput(draft.name, 'Nome del posto');
      sheet.appendChild(field('Nome *', name));

      var grid = el('div', 'grid2');
      var address = textInput(draft.address, 'Via e numero');
      var city = textInput(draft.city, 'Città');
      grid.appendChild(field('Via', address));
      grid.appendChild(field('Città', city));
      sheet.appendChild(grid);
      var country = textInput(draft.country, 'Paese (es. Italia, Germania)');
      sheet.appendChild(field('Paese', country));

      var gpsBtn = el('button', 'btn btn-block', draft.lat != null ? '📍 Coordinate salvate · aggiorna col GPS' : '📍 Usa la mia posizione GPS');
      gpsBtn.onclick = function () {
        gpsBtn.textContent = 'Cerco il GPS…';
        navigator.geolocation.getCurrentPosition(async function (pos) {
          draft.lat = pos.coords.latitude; draft.lng = pos.coords.longitude;
          state.location = { lat: draft.lat, lng: draft.lng };
          var info = await reverseGeocode(draft.lat, draft.lng);
          if (info) {
            if (!address.value && info.address) address.value = info.address;
            if (!city.value && info.city) city.value = info.city;
            if (!country.value && info.country) country.value = info.country;
          }
          gpsBtn.textContent = '✓ Posizione agganciata';
        }, function () { gpsBtn.textContent = 'GPS non disponibile'; },
        { enableHighAccuracy: true, timeout: 9000 });
      };
      sheet.appendChild(gpsBtn);

      var grid2 = el('div', 'grid2');
      var phone = textInput(draft.phone, '+39 …', 'tel');
      var price = textInput(draft.price, type === 'hotels' ? '€ a notte' : '€ menu', 'number');
      price.inputMode = 'decimal';
      grid2.appendChild(field('Telefono', phone));
      grid2.appendChild(field(type === 'hotels' ? 'Prezzo a notte (€)' : 'Prezzo (€)', price));
      sheet.appendChild(grid2);

      if (type !== 'work') {
        var starWrap = el('div', 'field');
        starWrap.appendChild(el('label', '', 'Voto'));
        var stars = el('div', 'star-input');
        for (var i = 1; i <= 5; i++) {
          (function (value) {
            var b = el('button', value <= rating ? 'on' : '', '★');
            b.type = 'button';
            b.onclick = function () {
              rating = rating === value ? 0 : value;
              stars.querySelectorAll('button').forEach(function (x, idx) {
                x.classList.toggle('on', idx < rating);
              });
            };
            stars.appendChild(b);
          })(i);
        }
        starWrap.appendChild(stars);
        sheet.appendChild(starWrap);
      }

      var grid3 = el('div', 'grid2');
      var tags = textInput(tagsOf(draft).join(', '), 'es. comodo, menu operai');
      var hours = textInput(draft.openHours, '11:30-14:30, 18:30-22:30');
      grid3.appendChild(field('Tag (separati da virgola)', tags));
      grid3.appendChild(field('Orari apertura', hours));
      sheet.appendChild(grid3);

      var amenityInputs = {};
      if (type === 'hotels') {
        var amWrap = el('div', 'field');
        amWrap.appendChild(el('label', '', 'Servizi'));
        var checks = el('div', 'check-grid');
        [['dinner', '🍽 Cena'], ['parking', '🅿 Parcheggio'], ['elevator', '🛗 Ascensore'],
         ['pool', '🏊 Piscina'], ['gym', '🏋 Palestra'], ['bar', '🍸 Bar']].forEach(function (pair) {
          var lab = el('label');
          var cb = el('input'); cb.type = 'checkbox';
          cb.checked = !!(draft.amenities && draft.amenities[pair[0]]);
          amenityInputs[pair[0]] = cb;
          lab.appendChild(cb);
          lab.appendChild(document.createTextNode(pair[1]));
          checks.appendChild(lab);
        });
        amWrap.appendChild(checks);
        sheet.appendChild(amWrap);
      }

      var photoWrap = el('div', 'field');
      photoWrap.appendChild(el('label', '', 'Foto (insegna, camera, menu)'));
      var preview = null;
      if (photoData) {
        preview = el('img', 'photo-preview'); preview.src = photoData; preview.alt = '';
        photoWrap.appendChild(preview);
      }
      var file = el('input'); file.type = 'file'; file.accept = 'image/*';
      file.onchange = function () {
        var f = file.files && file.files[0];
        if (!f) return;
        compressPhoto(f).then(function (dataUrl) {
          photoData = dataUrl;
          if (!preview) { preview = el('img', 'photo-preview'); photoWrap.insertBefore(preview, file); }
          preview.src = dataUrl;
        }).catch(function () { alert('Foto non leggibile, riprova con un’altra.'); });
      };
      photoWrap.appendChild(file);
      sheet.appendChild(photoWrap);

      var website = textInput(draft.website, 'https://… (opzionale)', 'url');
      sheet.appendChild(field('Sito web', website));
      var fetchBtn = el('button', 'btn btn-block', '✨ Recupera nome/telefono dal sito');
      fetchBtn.onclick = async function () {
        if (!website.value.trim()) { website.focus(); return; }
        fetchBtn.disabled = true; fetchBtn.textContent = 'Analizzo il sito…';
        var found = await fetchFromWebsite(website.value.trim());
        fetchBtn.disabled = false; fetchBtn.textContent = '✨ Recupera nome/telefono dal sito';
        if (!found) { alert('Il sito blocca l’accesso automatico. Inserisci i dati a mano.'); return; }
        if (found.name && !name.value) name.value = found.name;
        if (found.phone && !phone.value) phone.value = found.phone;
        if (found.address && !address.value) address.value = found.address;
        if (found.city && !city.value) city.value = found.city;
      };
      sheet.appendChild(fetchBtn);

      var notes = el('textarea');
      notes.value = draft.notes || '';
      notes.placeholder = 'Info utili: ingresso, camera silenziosa, piatto da provare…';
      sheet.appendChild(field('Note', notes));

      var favLabel = el('label');
      favLabel.style.cssText = 'display:flex;gap:10px;align-items:center;font-weight:800;margin:14px 0';
      var fav = el('input'); fav.type = 'checkbox'; fav.checked = !!draft.favorite;
      fav.style.cssText = 'width:22px;height:22px;accent-color:var(--gold)';
      favLabel.appendChild(fav);
      favLabel.appendChild(document.createTextNode('★ Preferito (in cima alle liste)'));
      sheet.appendChild(favLabel);

      var save = el('button', 'btn btn-gold btn-big btn-block', editing ? 'Salva modifiche' : 'Salva posto');
      save.onclick = async function () {
        if (!name.value.trim()) { name.focus(); name.style.borderColor = 'var(--red)'; return; }
        save.disabled = true; save.textContent = 'Salvo…';
        var now = new Date().toISOString();
        var data = {
          name: name.value.trim(),
          address: address.value.trim(),
          city: city.value.trim(),
          country: country.value.trim(),
          phone: phone.value.trim(),
          notes: notes.value.trim(),
          website: website.value.trim(),
          openHours: hours.value.trim(),
          tags: tags.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean),
          favorite: fav.checked,
          price: price.value === '' ? null : Number(String(price.value).replace(',', '.')),
          rating: type === 'work' ? 0 : rating,
          photo: photoData || '',
          lat: draft.lat, lng: draft.lng,
          updatedAt: now
        };
        if (type === 'hotels') {
          data.amenities = {};
          Object.keys(amenityInputs).forEach(function (k) { data.amenities[k] = amenityInputs[k].checked; });
        }
        // Geocodifica mondiale se mancano coordinate ma c'è un indirizzo.
        if ((data.lat == null || data.lng == null) && (data.address || data.city)) {
          try {
            var q = [data.address, data.city, data.country].filter(Boolean).join(', ');
            var found = await geocode(q);
            if (found.length) {
              data.lat = parseFloat(found[0].lat);
              data.lng = parseFloat(found[0].lon);
              if (!data.country && found[0].address) data.country = found[0].address.country || '';
            }
          } catch (e) {}
        }
        try {
          if (editing) {
            await persistUpdate(type, place, data);
          } else {
            data.createdAt = now;
            data.visitCount = 0;
            if (DEMO) data.id = 'demo-' + Date.now();
            else data.id = await window.DB.addPlace(type, data);
            state.places[type].unshift(data);
            saveCache();
          }
          closeSheet();
          setView(type);
        } catch (err) {
          save.disabled = false; save.textContent = 'Riprova a salvare';
          alert('Salvataggio non riuscito. Controlla la connessione: con la persistenza offline dovrebbe comunque accodarsi.');
        }
      };
      sheet.appendChild(save);
    });
  }

  function compressPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 900;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        var dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (dataUrl.length > 700000) dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        resolve(dataUrl);
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  async function fetchFromWebsite(rawUrl) {
    var url = /^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl;
    try {
      var res = await fetch('https://api.allorigins.win/get?url=' + encodeURIComponent(url));
      var json = await res.json();
      if (!json.contents) return null;
      var doc = new DOMParser().parseFromString(json.contents, 'text/html');
      function meta(sel) {
        var n = doc.querySelector(sel);
        return n ? (n.getAttribute('content') || n.textContent || '').trim() : '';
      }
      var tel = doc.querySelector('a[href^="tel:"]');
      return {
        name: (meta('meta[property="og:site_name"]') || meta('meta[property="og:title"]') || meta('title'))
          .split(/[|\-–—:]/)[0].trim(),
        phone: tel ? tel.getAttribute('href').replace('tel:', '').trim() : meta('[itemprop="telephone"]'),
        address: meta('[itemprop="streetAddress"]'),
        city: meta('[itemprop="addressLocality"]')
      };
    } catch (e) { return null; }
  }

  // ---------- menu / export / login ----------
  function openMenu() {
    openSheet(function (sheet) {
      sheet.appendChild(el('h2', '', 'Menu'));
      sheet.appendChild(el('div', 'muted small',
        'Copia di prova collegata ai tuoi dati veri: modifiche ed eliminazioni qui toccano i luoghi reali.'));
      var list = el('div', 'menu-list');

      var exportBtn = el('button', 'btn', '⬇ Esporta backup JSON');
      exportBtn.onclick = exportBackup;
      list.appendChild(exportBtn);

      var refresh = el('button', 'btn', '↻ Aggiorna dal cloud');
      refresh.onclick = async function () {
        closeSheet(); state.loaded = false; render();
        await loadAll(); render(); enrichGeo();
      };
      list.appendChild(refresh);

      if (state.role === 'owner') {
        var shareBtn = el('button', 'btn', '👥 Condivisione con i colleghi');
        shareBtn.onclick = openSharing;
        list.appendChild(shareBtn);
      }

      var login = el('button', 'btn', state.user
        ? '✓ ' + (state.user.email || 'Accesso attivo') +
          (state.role === 'viewer' ? ' · sola lettura' : state.role === 'editor' ? ' · può modificare' : '')
        : '🔐 Accedi con Google');
      login.onclick = async function () {
        if (state.user) {
          if (confirm('Vuoi uscire dall’account Google?')) {
            closeSheet(); await window.DB.signOut();
          }
          return;
        }
        try { await window.DB.signInGoogle(); closeSheet(); }
        catch (e) { alert(loginErrorText(e)); }
      };
      list.appendChild(login);

      var stats = el('button', 'btn', '📊 Le mie statistiche');
      stats.onclick = openStats;
      list.appendChild(stats);

      sheet.appendChild(list);
      sheet.appendChild(el('p', 'muted small',
        'Sicurezza: accesso Google obbligatorio. La protezione completa arriva pubblicando le regole Firestore chiuse in console (istruzioni nel report).'));
    });
  }

  // ---------- condivisione (solo proprietario) ----------
  function openSharing() {
    if (state.role !== 'owner') return;
    openSheet(function (sheet) {
      sheet.appendChild(el('h2', '', '👥 Condivisione con i colleghi'));
      sheet.appendChild(el('p', 'muted small',
        'Aggiungi l’email Google del collega: “Sola lettura” vede i posti senza modificarli, ' +
        '“Può modificare” aggiunge, cambia ed elimina. Il collega entra con quel account Google.'));
      var members = (state.sharing && state.sharing.members) || {};
      var listBox = el('div', 'menu-list');
      var emails = Object.keys(members).sort();
      if (!emails.length) listBox.appendChild(el('div', 'muted small', 'Nessun collega aggiunto: vedi i posti solo tu.'));
      emails.forEach(function (email) {
        var row = el('div', 'share-row');
        row.appendChild(el('span', 'share-email', email));
        row.appendChild(el('span', 'badge gold', members[email] === 'editor' ? 'Può modificare' : 'Sola lettura'));
        var del = el('button', 'btn btn-danger share-del', 'Rimuovi');
        del.onclick = async function () {
          if (!confirm('Togliere l’accesso a ' + email + '?')) return;
          var next = { owner: L.OWNER_EMAIL, members: Object.assign({}, members) };
          delete next.members[email];
          try {
            await window.DB.saveSharing(next);
            state.sharing = next; openSharing();
          } catch (e) { alert('Rimozione non riuscita. Controlla la connessione e riprova.'); }
        };
        row.appendChild(del);
        listBox.appendChild(row);
      });
      sheet.appendChild(listBox);

      var emailField = el('div', 'field');
      var emailInput = el('input');
      emailInput.type = 'email'; emailInput.placeholder = 'email.collega@gmail.com';
      emailInput.autocomplete = 'off';
      emailField.appendChild(emailInput);
      sheet.appendChild(emailField);
      var roleField = el('div', 'field');
      var roleSel = el('select');
      roleSel.innerHTML = '<option value="viewer">Sola lettura</option><option value="editor">Può modificare</option>';
      roleField.appendChild(roleSel);
      sheet.appendChild(roleField);
      var add = el('button', 'btn btn-gold', '+ Aggiungi collega');
      add.onclick = async function () {
        var email = L.normalizeEmail(emailInput.value);
        if (!L.isValidEmail(email)) { alert('Scrivi un’email valida.'); return; }
        if (email === L.OWNER_EMAIL) { alert('Questa è la tua email: sei già il proprietario.'); return; }
        var next = { owner: L.OWNER_EMAIL, members: Object.assign({}, members) };
        next.members[email] = roleSel.value;
        add.disabled = true;
        try {
          await window.DB.saveSharing(next);
          state.sharing = next; openSharing();
        } catch (e) {
          add.disabled = false;
          alert('Aggiunta non riuscita. Controlla la connessione e riprova.');
        }
      };
      sheet.appendChild(add);
    });
  }

  function openStats() {
    var places = allPlaces();
    var st = L.computeStats(places);
    var favorites = st.favorites, toTry = 0;
    var byType = { work: 0, hotels: 0, restaurants: 0 };
    places.forEach(function (p) {
      byType[p._type]++;
      if (isToTry(p)) toTry++;
    });
    openSheet(function (sheet) {
      sheet.appendChild(el('h2', '', '📊 Le mie trasferte in numeri'));
      sheet.appendChild(statsStrip());
      var dl = el('dl', 'kv');
      function row(k, v) { dl.appendChild(el('dt', '', k)); dl.appendChild(el('dd', '', String(v))); }
      row('Luoghi di lavoro', byType.work);
      row('Hotel', byType.hotels);
      row('Ristoranti', byType.restaurants);
      row('Preferiti', favorites);
      row('Da provare', toTry);
      row('Città', st.cities.join(', ') || '—');
      row('Paesi', st.countries.join(', ') || '—');
      sheet.appendChild(dl);
    });
  }

  function exportBackup() {
    var payload = {
      app: 'ristoro-test',
      exportedAt: new Date().toISOString(),
      places: state.places
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ristoro-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  // ---------- avvio ----------
  function updateOnline() {
    var offline = !navigator.onLine;
    $('#offline-bar').hidden = !offline;
    var pill = $('#sync-status');
    pill.textContent = offline ? 'Offline' : 'Cloud';
    pill.classList.toggle('off', offline);
  }

  document.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () { setView(btn.dataset.view); });
  });
  $('#menu-btn').onclick = openMenu;
  window.addEventListener('online', function () { updateOnline(); enrichGeo(); checkForUpdate(); });
  window.addEventListener('offline', updateOnline);

  // ---------- aggiornamento app (come Orari) ----------
  // Nuova versione: piccolo banner, ricarica SOLO al tocco di Fabio.
  // Mai ricarica forzata da sola (rischio perdere dati mentre compila).
  var updatePending = false;
  var updateDismissed = false;
  var swRegistration = null;
  function maybeShowUpdateBanner() {
    if (!updatePending || updateDismissed) return;
    if (document.querySelector('.update-banner')) return;
    var sheetRoot = $('#sheet-root');
    if (sheetRoot && sheetRoot.children.length) return; // sta compilando: aspetta
    var bar = el('div', 'update-banner');
    bar.setAttribute('role', 'button');
    bar.appendChild(el('span', '', 'Nuova versione disponibile — tocca per aggiornare'));
    var close = el('button', 'update-banner-close', '×');
    close.setAttribute('aria-label', 'Chiudi');
    close.onclick = function (e) {
      e.stopPropagation();
      updateDismissed = true;
      bar.remove();
    };
    bar.appendChild(close);
    bar.onclick = function () { window.location.reload(); };
    document.body.appendChild(bar);
  }
  function markUpdateReady() {
    updatePending = true;
    maybeShowUpdateBanner();
  }
  function checkForUpdate() {
    if (swRegistration) swRegistration.update().catch(function () {});
  }
  function setupServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol.indexOf('http') !== 0) return;
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController) markUpdateReady();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then(function (reg) {
        swRegistration = reg;
        if (reg.waiting && hadController) markUpdateReady();
        reg.addEventListener('updatefound', function () {
          var worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', function () {
            if (worker.state === 'installed' && hadController) markUpdateReady();
          });
        });
        checkForUpdate();
      })
      .catch(function (err) { console.warn('Service worker non registrato', err); });
    setInterval(checkForUpdate, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') checkForUpdate();
    });
    window.addEventListener('focus', checkForUpdate);
  }

  setupServiceWorker();
  updateOnline();
  render(); // schermata di accesso finche' il login non e' verificato

  var startedFor = null;
  async function onAuthUser(user) {
    state.user = user;
    state.authReady = true;
    if (!user) {
      // Uscito: via dati e cache dal telefono.
      state.role = null; state.sharing = null; startedFor = null;
      state.places = { work: [], hotels: [], restaurants: [] };
      state.loaded = false;
      try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
      render();
      return;
    }
    if (startedFor === user.uid) { render(); return; }
    startedFor = user.uid;
    try {
      state.sharing = await window.DB.getSharing();
    } catch (e) { state.sharing = null; }
    state.role = L.roleFor(user.email, state.sharing);
    if (state.role === 'owner' && !state.sharing) {
      // Prima volta: crea il documento di condivisione.
      state.sharing = { owner: L.OWNER_EMAIL, members: {} };
      try { await window.DB.saveSharing(state.sharing); } catch (e) {}
    }
    render();
    if (!state.role) return; // non autorizzato: nessun dato caricato
    await loadAll();
    render();
    locate(false);
    enrichGeo();
  }

  if (DEMO) {
    state.authReady = true; state.role = 'owner';
    loadAll().then(function () { render(); locate(false); enrichGeo(); });
  } else if (window.DB && window.DB.onAuth) {
    window.DB.onAuth(onAuthUser);
  } else {
    state.authReady = true;
    state.authError = 'Accesso non disponibile su questo browser.';
    render();
  }
})();
