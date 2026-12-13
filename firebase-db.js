// Firebase per la COPIA DI PROVA Ristoro.
// Decisione di Fabio (13 dic 2026): collegata alle collezioni REALI
// (work, hotels, restaurants), gli stessi luoghi dell'app attuale.
// Nessun seeding: l'app non scrive mai posti di esempio.
(function () {
  'use strict';

  var firebaseConfig = {
    apiKey: 'AIzaSyBhxYec74MB6cd4rgMZe46boUajo5FiXlY',
    authDomain: 'ristoro-99403.firebaseapp.com',
    projectId: 'ristoro-99403',
    storageBucket: 'ristoro-99403.firebasestorage.app',
    messagingSenderId: '365616992371',
    appId: '1:365616992371:web:f56c94437dc0dcc5e99a06',
    measurementId: 'G-X2CRYNPEHQ'
  };

  var COLLECTIONS = {
    work: 'work',
    hotels: 'hotels',
    restaurants: 'restaurants'
  };

  var db = null;
  var auth = null;
  var persistenceReady = Promise.resolve(false);

  try {
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
    if (firebase.auth) auth = firebase.auth();
    // Offline vero: cache locale Firestore (dati disponibili senza rete,
    // scritture in coda e sincronizzate al ritorno della connessione).
    persistenceReady = db.enablePersistence({ synchronizeTabs: true })
      .then(function () { return true; })
      .catch(function (err) {
        console.warn('[Ristoro Test] Persistenza offline non attiva:', err && err.code);
        return false;
      });
  } catch (err) {
    console.error('[Ristoro Test] Firebase non inizializzato:', err);
  }

  function collectionFor(type) {
    var name = COLLECTIONS[type];
    if (!name) throw new Error('Tipo luogo sconosciuto: ' + type);
    return db.collection(name);
  }

  window.DB = {
    collections: COLLECTIONS,
    isTestCopy: true,
    persistenceReady: persistenceReady,

    async getPlaces(type) {
      var snap = await collectionFor(type).get();
      return snap.docs.map(function (doc) {
        return Object.assign({ id: doc.id }, doc.data());
      });
    },

    async addPlace(type, data) {
      var ref = await collectionFor(type).add(data);
      return ref.id;
    },

    async updatePlace(type, id, data) {
      await collectionFor(type).doc(id).update(data);
    },

    async deletePlace(type, id) {
      await collectionFor(type).doc(id).delete();
    },

    // Condivisione: documento config/sharing
    // { owner: 'bubibs@gmail.com', members: { email: 'viewer'|'editor' } }
    async getSharing() {
      var doc = await db.collection('config').doc('sharing').get();
      return doc.exists ? doc.data() : null;
    },
    async saveSharing(sharing) {
      await db.collection('config').doc('sharing').set(sharing);
    },

    // Login Google OBBLIGATORIO (decisione Fabio, 13 dic 2026):
    // senza accesso l'app non mostra nessun dato.
    authUser: function () { return auth ? auth.currentUser : null; },
    onAuth: function (cb) {
      if (!auth) { cb(null); return function () {}; }
      return auth.onAuthStateChanged(cb);
    },
    async signInGoogle() {
      if (!auth) throw new Error('Auth non disponibile');
      var provider = new firebase.auth.GoogleAuthProvider();
      try {
        return await auth.signInWithPopup(provider);
      } catch (err) {
        // Su iPhone (app Home) il popup puo' essere bloccato: redirect.
        if (err && (err.code === 'auth/popup-blocked' ||
                    err.code === 'auth/cancelled-popup-request' ||
                    err.code === 'auth/operation-not-supported-in-this-environment')) {
          return auth.signInWithRedirect(provider);
        }
        throw err;
      }
    },
    async signOut() {
      if (auth) await auth.signOut();
    }
  };
})();
