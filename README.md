# BetLog

Diario personale delle scommesse e gestione del bankroll. Pagina statica: HTML, CSS e JavaScript senza librerie, nessuna fase di build, nessun backend.
I dati restano nel browser (localStorage, chiave `betlog-v1`).

## Avvio

Non c'è niente da compilare. Servi questa cartella con un qualsiasi server statico, ad esempio:

```
npx serve .
```

Aprire `index.html` direttamente dal disco può non funzionare in alcuni browser (localStorage e richieste di rete da `file://`).
Per GitHub Pages basta pubblicare il contenuto di questa cartella.

## File

- `index.html`: la pagina
- `style.css`: il tema scuro
- `core.js`: calcoli (profitto, ROI, yield, importazione dei Consigli AI), senza DOM
- `app.js`: l'interfaccia
- `selfcheck.js`: l'autoverifica

## Autoverifica

- Con node: `node selfcheck.js`
- Nel browser, con l'app aperta, dalla console: `BetLogSelfCheck()`. In alternativa usa Strumenti → "Esegui autoverifica".

## Definizioni

- **Saldo**: budget iniziale più i profitti delle scommesse chiuse.
- **ROI**: profitto diviso il budget iniziale dei bankroll selezionati.
- **Yield**: profitto diviso il totale puntato sulle scommesse chiuse, escluse le annullate.
- **Win rate**: vinte diviso (vinte + perse).
- **Consigli AI**: la puntata è pct% del saldo attuale, arrotondata a 0,50 €.
  - L'id `mnp|giornata|nome|stat|linea` evita i doppioni.
  - Gli id dei consigli eliminati vengono ricordati, quindi non tornano.
