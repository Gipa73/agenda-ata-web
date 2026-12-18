// Calcoli per dipendente e per periodo, con le stesse regole dell'Agenda ATA (saldo giornaliero, permessi brevi).
import { attesi, saldo, lavorati } from '../../web/js/calc.js';
import { LAVORO, ORE_SERVIZIO, intervalli, labelTipo } from '../../web/js/model.js';
import { iso, parseIso, addDays, plusMonths, sec, pad, oggi } from '../../web/js/util.js';
import { nome as festa } from '../../web/js/festivi.js';
import { S, giornate, movimenti, coperti, fascia } from './dati.js';

/** Profilo nel formato dei calcoli dell'Agenda. */
export const prof = d => ({ ore: +d.ore || 36, giorni: +d.giorni || 5, tipoOrario: d.tipoOrario || 'pieno', giorniLav: d.giorniLav || '1,2,3,4,5', oreGiorno: d.oreGiorno || '' });
const giorni = function* (dal, al) { for (let d = parseIso(dal), f = parseIso(al); d <= f; d = addDays(d, 1)) yield d; };
const inCopertura = (k, cop) => cop.some(([a, b]) => k >= a && k <= b);
const et = k => `${k.slice(8, 10)}/${k.slice(5, 7)}`;

/** Controlli sulla singola giornata: uscite mancanti, orari incoerenti, troppe ore, pausa. */
export function controlliGiorno(g, k, maxOre = 9) {
  const o = [], ints = intervalli(g);
  if (!(LAVORO.has(g.tipo) || ORE_SERVIZIO.has(g.tipo) || g.tipo === 'PBREVE')) return o;
  if (g.tipo === 'PRESENZA' && !ints.length) o.push(`${et(k)}: presenza senza orari`);
  if (ints.some(x => !x[1])) o.push(`${et(k)}: uscita mancante`);
  if (ints.some(x => x[1] && sec(x[1]) <= sec(x[0]))) o.push(`${et(k)}: uscita non successiva all’entrata`);
  for (let i = 1; i < ints.length; i++) if (ints[i - 1][1] && sec(ints[i][0]) < sec(ints[i - 1][1])) { o.push(`${et(k)}: orari sovrapposti`); break; }
  const lav = lavorati(g);
  if (lav > maxOre * 3600) o.push(`${et(k)}: ${fh2(lav)} lavorate (oltre ${maxOre} ore)`);
  // CCNL: oltre 7h12 continuative spetta, a richiesta, una pausa di almeno 30 minuti (si segnala solo oltre 7h42 di fila)
  const chiusi = ints.filter(x => x[1] && sec(x[1]) > sec(x[0]));
  if (chiusi.some(x => sec(x[1]) - sec(x[0]) > 7.7 * 3600)) o.push(`${et(k)}: più di 7h42 di fila senza pausa, verificare`);
  return o;
}
const fh2 = s => `${Math.floor(s / 3600)}h${pad(Math.floor(s % 3600 / 60))}`;

/** Saldo progressivo (banca ore) fino alla data "al" compresa. */
export function bancaOre(d, al) {
  const p = prof(d), m = giornate(d.id), cop = coperti(d.id), dopo = d.saldoAl || '0000-00-00';
  let s = Math.round((+d.saldoIniziale || 0) * 3600);
  for (const g of Object.values(m)) { if (g.data > dopo && g.data <= al) s += saldo(p, parseIso(g.data), g) ?? 0; }
  if (S.imp.mancantiDebito) {   // ogni giorno coperto dai PDF si conta una volta sola, anche se importato più volte
    const visti = new Set();
    for (const [a, b] of cop) for (const x of giorni(a > dopo ? a : iso(addDays(parseIso(dopo), 1)), b < al ? b : al)) {
      const k = iso(x); if (visti.has(k)) continue; visti.add(k); if (!m[k]) s -= attesi(p, x);
    }
  }
  for (const mv of movimenti(d.id)) if (mv.data > dopo && mv.data <= al) s += mv.tipo === 'pagate' ? -Math.round(mv.ore * 3600) : Math.round(mv.ore * 3600);
  return s;
}

/** Riepilogo di un dipendente nel periodo [dal, al]. */
export function riepilogo(d, dal, al) {
  const p = prof(d), m = giornate(d.id), cop = coperti(d.id), oggiK = iso(oggi());
  const r = { previste: 0, lavorate: 0, servizio: 0, eccedenze: 0, difetti: 0, saldo: 0, recuperi: 0, mancanti: [], assenze: {}, anomalie: [], giorniPresenza: 0, pagate: 0, righe: [] };
  for (const x of giorni(dal, al)) {
    const k = iso(x), g = m[k], att = attesi(p, x);
    if (g || !cop.length || inCopertura(k, cop)) r.previste += att;   // come il portale: fuori dai periodi dei PDF non si contano ore previste
    if (!g) {
      const manca = att > 0 && inCopertura(k, cop);
      if (manca) { r.mancanti.push(k); if (S.imp.mancantiDebito) { r.difetti += att; r.saldo -= att; } }
      r.righe.push({ k, att, g: null, s: manca && S.imp.mancantiDebito ? -att : null, festa: festa(x), manca });
      continue;
    }
    const s = saldo(p, x, g), lav = lavorati(g);
    if (LAVORO.has(g.tipo)) { r.lavorate += lav + Math.round((g.ore104 || 0) * 3600); if (lav) r.giorniPresenza++; }
    else if (ORE_SERVIZIO.has(g.tipo)) { r.lavorate += lav; r.servizio += Math.round((g.ore104 || 0) * 3600); }
    else if (g.tipo === 'PBREVE') r.lavorate += lav;
    if (g.tipo !== 'PRESENZA' && g.tipo !== 'FESTIVO') r.assenze[g.tipo] = (r.assenze[g.tipo] || 0) + 1;
    if (g.tipo === 'RECUPERO') r.recuperi += att;
    if (s != null) { r.saldo += s; if (s > 0) r.eccedenze += s; else r.difetti -= s; }
    if (k !== oggiK) r.anomalie.push(...controlliGiorno(g, k, S.imp.maxGiorno || 9));
    r.righe.push({ k, att, g, s, festa: festa(x), manca: false });
  }
  for (const k of r.mancanti) r.anomalie.push(`${et(k)}: nessuna timbratura né causale`);
  for (const mv of movimenti(d.id)) if (mv.data >= dal && mv.data <= al && mv.tipo === 'pagate') r.pagate += Math.round(mv.ore * 3600);
  r.banca = bancaOre(d, al);
  r.pbrevi = permessiBrevi(d, al);
  r.tariffa = +S.imp.tariffe[fascia(d.profilo)] || 0;
  r.importo = Math.max(0, r.saldo) / 3600 * r.tariffa;
  r.coperto = cop.some(([a, b]) => a <= al && b >= dal);
  return r;
}

/** Permessi brevi (art. 16 CCNL 2007): vanno recuperati di norma entro i 2 mesi successivi; i crediti li coprono in ordine di data. */
export function permessiBrevi(d, al) {
  const p = prof(d), debiti = [], tutti = [], mesi = +S.imp.scadPbrevi || 2;
  for (const g of Object.values(giornate(d.id)).filter(g => g.data <= al).sort((a, b) => a.data.localeCompare(b.data))) {
    const x = parseIso(g.data);
    if (g.tipo === 'PBREVE' && g.ore104 > 0) { const o = { k: g.data, dovuto: Math.round(g.ore104 * 3600), recuperato: 0, scadenza: iso(plusMonths(x, mesi)) }; debiti.push(o); tutti.push(o); }
    else {
      let c = Math.max(0, saldo(p, x, g) ?? 0);
      while (c > 0 && debiti.length) { const o = debiti[0], u = Math.min(o.dovuto - o.recuperato, c); o.recuperato += u; c -= u; if (o.recuperato >= o.dovuto) debiti.shift(); }
    }
  }
  return tutti.filter(o => o.recuperato < o.dovuto);
}
export const descrAssenze = a => Object.entries(a).sort((x, y) => y[1] - x[1]).map(([t, n]) => `${labelTipo(t)} ${n}`).join(', ');
