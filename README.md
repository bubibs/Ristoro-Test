# Ristoro — copia di prova

Implementazione nuova, pronta per un unico push domattina con approvazione di Fabio.
Produzione `bubibs/ristoro` e dati reali non toccati.

## Dati

- Dal 13 dic 2026, per decisione di Fabio, la copia è collegata alle
  collezioni Firestore **reali** `work`, `hotels`, `restaurants`: vede gli
  stessi luoghi dell'app attuale, senza duplicati.
- Nessun seeding: l'app non scrive mai posti di esempio. Se una collezione
  è vuota, resta vuota.
- Attenzione: modifiche ed eliminazioni nella copia di prova toccano i dati
  veri (eliminazione con annulla per 6 secondi).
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
- Login Google **obbligatorio**: senza accesso nessun dato è visibile.
  Condivisione dal menu (solo proprietario): colleghi per email con ruolo
  sola lettura o modifica, salvati in `config/sharing`.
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

## Sicurezza: login, condivisione, regole (13 dic 2026)

- Backup completo prima delle modifiche:
  `hidden_files/backup-ristoro-2026-12-13-0605.json` (41 posti: 14/5/22),
  copia per Fabio in `your_files/ristoro-backup/`.
- Città/paese salvati dentro tutti i 41 documenti (solo campi `city`/
  `country` aggiunti, nessun altro campo toccato; verificato contro backup).
- Login Google obbligatorio nella copia di prova; ruoli in
  `config/sharing` (owner `bubibs@gmail.com`, members email→viewer/editor).
- Regole Firestore chiuse pronte in `regole-firestore.txt`, **non ancora
  pubblicate**: pubblicarle spegne la vecchia app senza login. Istruzioni
  passo passo nel file stesso (prima abilitare Google in Authentication e
  autorizzare `bubibs.github.io`, verificare il login, poi pubblicare).
