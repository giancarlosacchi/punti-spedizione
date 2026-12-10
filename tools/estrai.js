// Estrae dai dati OpenStreetMap (.osm.pbf) i punti di ritiro/spedizione e li salva in punti-spedizione/punti.json
// Uso: node estrai.js <file.osm.pbf> <output.json>
const fs = require('fs'), parser = require('osm-pbf-parser'), { Writable } = require('stream');
const [src, out] = process.argv.slice(2);

const CARRIERS = {
  inpost: /inpost/i,
  brt: /\bbrt\b|bartolini|fermopoint/i,
  poste: /poste italiane|punto ?poste|\bsda\b|poste ?delivery/i,
  ups: /\bups\b/i,
  dhl: /\bdhl\b/i,
  gls: /\bgls\b/i,
  amazon: /amazon/i,
  fedex: /fedex|\btnt\b/i,
};
// un elemento interessa se è un locker, un ufficio postale, o dichiara un servizio pacchi
function pick(t) {
  if (!t) return null;
  const locker = t.amenity === 'parcel_locker';
  const partnerKeys = Object.keys(t).filter(k => k.startsWith('post_office:') || k.startsWith('parcel_pickup') || k.startsWith('parcel_mail_in') || k === 'post_office');
  if (!locker && t.amenity !== 'post_office' && !partnerKeys.length) return null;
  const who = [t.brand, t.operator, t.network, t.name].filter(Boolean).join(' ');
  const partners = partnerKeys.map(k => k + ' ' + t[k]).join(' ');
  const ids = Object.keys(CARRIERS).filter(c => CARRIERS[c].test(who) || CARRIERS[c].test(partners));
  if (!ids.length) return null;
  const addr = [[t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ');
  return { c: ids, n: t.name || t.brand || t.operator || '', k: locker ? 'L' : t.amenity === 'post_office' ? 'U' : 'P', a: addr, h: t.opening_hours || '' };
}
function scan(onItem) {
  return new Promise((res, rej) => fs.createReadStream(src).pipe(parser()).pipe(new Writable({ objectMode: true, write(items, _, next) { items.forEach(onItem); next(); } }))
    .on('finish', res).on('error', rej));
}
(async () => {
  const pts = [], ways = [], need = new Map();
  await scan(it => {
    if (it.type === 'node') { const p = pick(it.tags); if (p) pts.push({ ...p, lat: it.lat, lon: it.lon }); }
    else if (it.type === 'way') { const p = pick(it.tags); if (p && it.refs.length) { ways.push({ p, ref: it.refs[0] }); need.set(it.refs[0], null); } }
  });
  if (ways.length) {
    await scan(it => { if (it.type === 'node' && need.has(it.id)) need.set(it.id, [it.lat, it.lon]); });
    for (const w of ways) { const ll = need.get(w.ref); if (ll) pts.push({ ...w.p, lat: ll[0], lon: ll[1] }); }
  }
  const rows = pts.map(p => [+p.lat.toFixed(5), +p.lon.toFixed(5), p.c.join(','), p.n, p.k, p.a, p.h]);
  fs.writeFileSync(out, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), rows }));
  const count = {}; pts.forEach(p => p.c.forEach(c => count[c] = (count[c] || 0) + 1));
  console.log(rows.length, 'punti', count, (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
})();
