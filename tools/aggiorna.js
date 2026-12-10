// Aggiorna docs/punti.json con i punti dei corrieri.
// Uso (dalla cartella tools):  node aggiorna.js
// Fonti: GLS (file pubblico della loro mappa), BRT (pagina pubblica fermopoint.it), Poste (ricerca pubblica di poste.it, solo area di Genova),
//        più i punti OpenStreetMap già estratti (osm-nord-ovest.json) per Amazon, DHL, UPS, FedEx.
// Richieste anonime, poche e distanziate. Da rilanciare ogni tanto per avere punti e orari aggiornati.
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, '..', 'docs', 'punti.json'), OSM = path.join(__dirname, 'osm-nord-ovest.json');
const UA = { 'User-Agent': 'punti-spedizione/0.1 (app personale)' };
const BOX = { s: 43.7, n: 46.6, w: 6.6, e: 10.6 };                       // Nord-Ovest
const POSTE_BOX = { lat: 44.23, lon: 8.78, spanLat: 0.92, spanLon: 2.60 }; // Liguria
const inBox = (lat, lon) => lat >= BOX.s && lat <= BOX.n && lon >= BOX.w && lon <= BOX.e;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const title = s => String(s || '').toLowerCase().replace(/(^|[\s\-.'(/])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\s+/g, ' ').trim();
const mins = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + (m || 0); };
// days: 7 elenchi (0 = lunedì) di fasce [inizio, fine] in minuti -> testo compatto "540-1140;540-780,930-1140;;..."
const pack = days => days.some(d => d.length) ? days.map(d => d.sort((a, b) => a[0] - b[0]).map(x => x[0] + '-' + x[1]).join(',')).join(';') : '';
const allDay = days => days.every(d => d.length === 1 && d[0][0] <= 1 && d[0][1] >= 1439);
const row = (lat, lon, cid, name, kind, addr, days) => [+(+lat).toFixed(5), +(+lon).toFixed(5), cid, name, kind, addr, allDay(days) ? '24/7' : '', allDay(days) ? '' : pack(days)];

async function gls() {
  const j = await (await fetch('https://map.gls-hungary.com/data/deliveryPoints/it.json', { headers: UA })).json();
  return j.items.filter(i => inBox(i.location[0], i.location[1])).map(i => {
    const days = [[], [], [], [], [], [], []];
    (i.hours || []).forEach(h => { if (h[0] >= 1 && h[0] <= 7 && h[1] && h[2]) days[h[0] - 1].push([mins(h[1]), mins(h[2])]); });   // 1 = lunedì
    return row(i.location[0], i.location[1], 'gls', title(i.name), i.type === 'parcel-locker' ? 'L' : 'P', [title(i.contact.address), title(i.contact.city)].filter(Boolean).join(', '), days);
  });
}
async function brt() {
  const html = await (await fetch('https://www.fermopoint.it/punti-di-ritiro-e-di-spedizione-pacchi', { headers: UA })).text();
  const a = html.indexOf('var originalPoints'), s = html.indexOf('[', a);
  if (a < 0) throw new Error('pagina fermopoint cambiata');
  let depth = 0, e = s; for (; e < html.length; e++) { const c = html[e]; if (c === '[') depth++; else if (c === ']' && --depth === 0) break; }
  return JSON.parse(html.slice(s, e + 1)).filter(i => inBox(+i.lt, +i.ln)).map(i => {
    const days = [[], [], [], [], [], [], []];
    (i.o || []).forEach(d => (d.h || []).forEach(h => days[(d.d + 6) % 7].push([Math.round(h.o * 60), Math.round(h.c * 60)])));          // 0 = domenica
    return row(i.lt, i.ln, 'brt', i.n, 'P', [i.a?.s, i.a?.c].filter(Boolean).join(', '), days);
  });
}
const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
async function poste() {
  const out = [], seen = new Set(); let tries = 0;
  for (let offset = 0; offset < 8000; offset += 20) {
    const r = await fetch('https://mapcollection.poste.it/v2/map/geoList', { method: 'POST', headers: { ...UA, 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ ...POSTE_BOX, tipoPunto: ['PuntoPoste', 'PuntoPosteLocker', 'UfficioPostale'], limit: 20, offset }) });
    if (r.status === 429 && tries < 3) {       // troppe richieste: aspetto quanto chiede il sito e riprovo la stessa pagina
      tries++; await sleep(Math.min(120, +r.headers.get('retry-after') || 30 * tries) * 1000); offset -= 20; continue;
    }
    if (!r.ok) throw new Error('poste ' + r.status + ' alla richiesta ' + (offset / 20 + 1));
    tries = 0;
    const list = (await r.json()).data?.listaPunti || [];
    for (const p of list) {
      if (seen.has(p.id)) continue; seen.add(p.id);
      const days = [[], [], [], [], [], [], []];
      (p.orari || p.orariPuntoPoste || []).forEach(o => {
        const d = GIORNI.indexOf(String(o.giorno).slice(0, 3).toLowerCase()); if (d < 0) return;
        for (const m of String(o.orario).matchAll(/(\d{1,2}[:.]\d{2})\s*-\s*(\d{1,2}[:.]\d{2})/g)) days[d].push([mins(m[1].replace('.', ':')), mins(m[2].replace('.', ':')) || 1440]);
      });
      const kind = p.tipoPunto === 'UfficioPostale' ? 'U' : p.tipoPunto === 'PuntoPosteLocker' ? 'L' : 'P';
      const name = kind === 'U' ? 'Ufficio postale ' + p.nomePunto : kind === 'L' ? 'Locker Punto Poste' + (p.nomePunto ? ' · ' + p.nomePunto : '') : p.nomePunto;
      out.push(row(p.lat, p.lon, 'poste', name, kind, [p.indirizzoPunto, p.citta].filter(Boolean).join(', '), days));
    }
    if (list.length < 20) break;
    await sleep(1500);
  }
  return out;
}

(async () => {
  if (!fs.existsSync(OSM)) fs.copyFileSync(OUT, OSM);          // la prima volta metto da parte l'estratto OpenStreetMap
  const osm = JSON.parse(fs.readFileSync(OSM, 'utf8')).rows, got = {}, rows = [];
  let prev = []; try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')).rows; } catch {}
  let failed = 0;
  for (const [id, fn] of [['gls', gls], ['brt', brt], ['poste', poste]]) {
    const old = prev.filter(r => r[2] === id);
    try {
      const list = await fn();
      if (list.length < old.length * 0.5) throw new Error(`solo ${list.length} punti contro ${old.length} di prima`);
      got[id] = list; console.log(id, list.length, 'punti');
    } catch (e) {            // fonte non raggiungibile o risposta sospetta: tengo i punti che avevo
      failed++; console.log(id, 'NON RIUSCITO:', e.message, '- tengo i', old.length, 'punti precedenti');
      if (old.length) { got[id] = old; if (id === 'poste') got.posteOld = true; }
    }
  }
  const ext = (got.poste || []).reduce((b, r) => [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[0]), Math.max(b[3], r[1])], [90, 180, -90, -180]);
  console.log("area Poste coperta:", ext.join(", "));
  const inPoste = r => r[0] >= ext[0] && r[0] <= ext[2] && r[1] >= ext[1] && r[1] <= ext[3];   // area davvero restituita da Poste
  for (const r of osm) for (const cid of r[2].split(',')) {
    if (cid === 'inpost') continue;                                              // InPost arriva dal suo elenco ufficiale
    if (got[cid] && (cid !== 'poste' || got.posteOld || inPoste(r))) continue;   // sostituito dalla fonte del corriere
    rows.push([r[0], r[1], cid, r[3], r[4], r[5], r[6], '']);
  }
  for (const id of ['gls', 'brt', 'poste']) if (got[id]) rows.push(...got[id]);
  if (failed) process.exitCode = 2;        // segnalo l'aggiornamento parziale, ma scrivo comunque il file
  if (rows.length < 500) throw new Error('troppo pochi punti, non sovrascrivo');
  fs.writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), rows }));
  const c = {}; rows.forEach(r => c[r[2]] = (c[r[2]] || 0) + 1);
  console.log('scritti', rows.length, 'punti', c, (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB');
})();
