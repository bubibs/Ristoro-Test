# Ristoro — copia di prova

Implementazione nuova, pronta per un unico push domattina con approvazione di Fabio.
Produzione `bubibs/ristoro` e dati reali non toccati.

## Dati

- La copia usa **solo** le collezioni Firestore `work_test`, `hotels_test`,
  `restaurants_test`.
- I dati reali **non** sono stati copiati: scelta prudente, così telefoni e note
  veri non vengono duplicati in collezioni di prova potenzialmente aperte.
- Al primo avvio, se le collezioni di prova sono vuote, vengono caricati 4 posti
  chiaramente finti con badge “Esempio finto”. Se le regole Firestore bloccano
  la scrittura, l'app mostra comunque gli esempi in memoria.
- Modalità anteprima senza cloud: aprire `index.html?demo=1`.

## Novità

- Mappa MapLibre GL con tile vettoriali OpenFreeMap (gratis, senza chiave),
  marker per categoria, popup con distanza, tempo in auto stimato, naviga/chiama.
- “Segna qui” dalla Home: GPS automatico, categoria, solo nome obbligatorio.
- Ricerca città mondiale (niente blocco Italia) e ricerca globale istantanea.
- Vicinanze con raggio 10/30/100 km o tutti; ordinamento distanza/voto/prezzo/nome;
  preferiti sempre in cima; raggruppamento per città.
- Filtri rapidi: preferiti, parcheggio, cena, aperto ora, da provare, tag.
- Scheda ricca: foto (upload compresso o esistente), prezzo notte/menu, voto,
  tag, orari, ultima visita, conteggio visite, note, servizi hotel.
- Statistiche: posti, città, paesi, visite; sezioni “Il più vicino a te”,
  “Da provare”, “Ultime visite”.
- Offline: persistenza Firestore, cache locale per apertura istantanea,
  barra offline chiara, service worker per l'interfaccia.
- Export backup JSON e annulla eliminazione per 6 secondi.
- Sicurezza client: rendering con `textContent`/escape HTML, niente nomi o note
  inseriti come HTML grezzo.
- Login Google predisposto (menu ⋯) ma non obbligatorio finché le regole
  Firestore non vengono chiuse.
- Restyling Orari: blu notte `#0f172a`, oro, Tricolore, THE ITALIAN JOB,
  pulsanti grandi, niente toast invasivi (solo barra “Annulla” per eliminazioni).

## Test

```bash
node tests/logic.test.js
node tests/smoke.test.js
node --check app.js && node --check logic.js && node --check firebase-db.js && node --check sw.js
```

## Push domattina (richiede approvazione Fabio)

1. Creare repo pubblico `bubibs/ristoro-test`.
2. Primo push dei file di questa cartella (esclusa eventualmente `tests/`).
3. Attivare GitHub Pages: Settings → Pages → Deploy from branch `main` / root.
4. Aprire `https://bubibs.github.io/ristoro-test/` e verificare Home, Segna qui,
   liste, mappa, offline.
5. Solo dopo l'ok di Fabio valutare migrazione dati veri e sostituzione produzione.

## Regole Firebase da verificare (Fabio, in console)

Progetto: `ristoro-99403` → Firestore Database → Regole.

Se oggi le regole contengono qualcosa come `allow read, write: if true;`,
chiunque conosca il progetto può leggere/modificare/cancellare i dati.

Obiettivo finale, dopo aver abilitato Google in Authentication e fatto il primo
login dall'app, regole chiuse sul suo account (sostituire l'email):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isFabio() {
      return request.auth != null
        && request.auth.token.email == 'LA_TUA_EMAIL_GOOGLE';
    }
    match /{collection}/{doc} {
      allow read, write: if isFabio();
    }
  }
}
```

Attenzione: chiudere le regole prima di aver verificato il login blocca anche
l'app attuale. Ordine sicuro:

1. Firebase Console → Authentication → Sign-in method → abilitare Google.
2. Authentication → Settings → Authorized domains: aggiungere
   `bubibs.github.io`.
3. Aprire la copia di prova, menu ⋯ → Accedi con Google, verificare che entri.
4. Solo dopo, pubblicare le regole chiuse qui sopra.
5. Riaprire copia di prova e app attuale: se l'app attuale non ha login,
   smetterà di leggere i dati finché non viene aggiornata. Valutare insieme
   il momento giusto per chiudere le regole.
