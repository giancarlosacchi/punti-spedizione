# Punti Spedizione

Web app personale per trovare i punti di spedizione e reso dei corrieri vicino a te o lungo un percorso.

- `docs/` — l'app (pagina unica, si aggiunge alla schermata Home dell'iPhone).
- `tools/aggiorna.js` — riscarica i punti di GLS, BRT e Poste e rigenera `docs/punti.json`.
- `tools/estrai.js` — estrae i punti da un file OpenStreetMap (`.osm.pbf`); serve solo per rifare `tools/osm-nord-ovest.json`.

## Da dove arrivano i punti

| Corriere | Fonte | Aggiornamento |
|---|---|---|
| InPost | elenco pubblico ufficiale | a ogni ricerca |
| GLS | file pubblico della mappa GLS | una volta al giorno |
| BRT | pagina pubblica fermopoint.it | una volta al giorno |
| Poste / SDA | ricerca pubblica di poste.it (Liguria e dintorni) | una volta al giorno |
| Amazon, DHL, UPS, FedEx | OpenStreetMap (parziale) | manuale |

GLS, BRT e Poste non offrono questi dati come servizio: se cambiano il sito, `aggiorna.js` va sistemato.
I loghi e i nomi dei corrieri sono marchi dei rispettivi proprietari. Mappa © OpenStreetMap, OpenFreeMap.

## Aggiornare a mano

```
node tools/aggiorna.js
```
