import { TIPI, tipoValido, LAVORO, ORE_SERVIZIO, serializza, intervalli } from './model.js';
import { pad, sec, parseIso, fh, mk } from './util.js';
import { nome as festa } from './festivi.js';
import { lavorati } from './calc.js';
import { cifrato, decifra } from './crypto.js';

export const LIMITE_FILE = 25_000_000, LIMITE_PAGINE_PDF = 60;
const reDmy = /(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/, reIso = /\d{4}-\d{2}-\d{2}/, reOra = /\b(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/g;
const validaData = d => { const x = parseIso(d); return !isNaN(x) && `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}` === d; };
const ora = s => { const p = s.split(':'); return `${pad(+p[0])}:${p[1]}:${p[2] || '00'}`; };
const tipoDa = s => Object.keys(TIPI).find(k => k.toLowerCase() === String(s || '').toLowerCase()) || 'PRESENZA';
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const riconosce = (testo, etichetta) => { const l = etichetta.toLowerCase().split(' (')[0]; return l.length <= 4 ? new RegExp('\\b' + escRe(l) + '\\b').test(testo) : testo.includes(l); };
const G = (data, tipo, timbrature = '', ore104 = 0, nota = '', figlio = '') => ({ data, tipo, timbrature, ore104, nota, figlio });

/** Legge vecchie timbrature da CSV/TXT (una o più righe per giorno) o da backup JSON. */
export function parse(testo) {
  const t = String(testo).replace(/^\uFEFF/, '').trim();
  if (t.startsWith('[') || t.startsWith('{')) return parseJson(t);
  const tipi = new Map(), orari = new Map();
  for (const l of t.split(/\r?\n/)) {
    const m = reDmy.exec(l); let d, resto;
    if (m) { d = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`; resto = l.replace(m[0], ''); }
    else { const i = reIso.exec(l); if (!i) continue; d = i[0]; resto = l.replace(i[0], ''); }
    if (!validaData(d)) continue;
    const low = resto.toLowerCase();
    let tipo = 'PRESENZA';
    for (const [k, label] of Object.entries(TIPI)) if (k !== 'PRESENZA' && riconosce(low, label)) tipo = k;
    if (tipo !== 'PRESENZA' || !tipi.has(d)) tipi.set(d, tipo);
    if (!orari.has(d)) orari.set(d, []);
    orari.get(d).push(...(resto.match(reOra) || []).map(ora));
  }
  const out = [];
  for (const [d, tipo] of tipi) {
    const ts = orari.get(d) || [], ints = [];
    if (tipo === 'PRESENZA' || tipo === 'P104H') for (let i = 0; i < ts.length; i += 2) ints.push([ts[i], ts[i + 1] || '']);
    if (tipo === 'PRESENZA' && ints.length === 0) continue;
    out.push(G(d, tipo, serializza(ints)));
  }
  return out;
}
function parseJson(t) {
  const res = [];
  try {
    const o = JSON.parse(t);
    const arr = Array.isArray(o) ? o : (Array.isArray(o.giornate) ? o.giornate : null);
    if (arr) {
      for (const x of arr) if (x && validaData(x.data)) res.push(G(x.data, tipoDa(x.tipo), x.timbrature || '', Number(x.ore104) || 0, x.nota || '', x.figlio || ''));
    } else if (o && o.e) {                                  // vecchio backup della versione web 1.5: {v, p, e}
      for (const k of Object.keys(o.e)) {
        if (!reIso.test(k) || !validaData(k)) continue;
        const x = o.e[k], ints = (x.p || []).filter(a => a && a[0]).map(a => [a[0], a[1] || '']);
        res.push(G(k, tipoDa(x.t), serializza(ints), Number(x.hr) || 0, x.n || ''));
      }
    }
  } catch (e) { }
  return res;
}
/** Backup completo della versione web: { ata:2, profilo, giornate }. */
export function backupCompleto(testo) {
  try { const o = JSON.parse(String(testo).replace(/^\uFEFF/, '').trim()); return (o && !Array.isArray(o) && o.ata && o.profilo) ? o : null; } catch (e) { return null; }
}

// ---------------- PDF "Cronologia timbrature" del portale presenze
const riga = /^\s*(?:\d+\s+)?(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\s+(?:(?:Lun|Mar|Mer|Gio|Ven|Sab|Dom)\w*\s+)?(\d{1,2}:\d{2}(?::\d{2})?)\s+(.*)$/i;
const rePon = /\bpon\b/;
/** Associa la causale del portale presenze (testo della riga) al tipo dell'app. */
export function tipoAssenza(low) {
  const c = x => low.includes(x);
  if (c('ferie anno precedente')) return 'FERIE_PREC';
  if (c('ferie')) return 'FERIE';
  if (c('104')) return 'P104';
  if (c('assemblea')) return 'ASSEMBLEA';
  if (c('studio') && c('diritto')) return 'DIRITTO_STUDIO';
  if (c('breve')) return 'PBREVE';
  if (c('per servizio')) return 'PERM_SERVIZIO';
  if (c('visite specialistiche')) return 'VISITE';
  if (c('ata visite')) return 'PERM_VISITE';
  if (c('per progetti')) return 'PERM_PROGETTI';
  if (c('programmazione')) return 'PERM_PROGRAMMAZIONE';
  if (c('formazione') || c('corsi')) return 'FORMAZIONE';
  if (c('motivi personali')) return 'PERMESSO';
  if (c('esami') || c('concors')) return 'CONCORSI';
  if (c('esenzione')) return 'ESENZIONE';
  if (c('sciopero')) return 'SCIOPERO';
  if (c('straordinario')) return 'STRAORDINARIO';
  if (c('sostituzione assistente')) return 'SOST_AT';
  if (c('sostituzione collaboratore')) return 'SOST_CS';
  if (c('pnrr')) return 'PNRR';
  if (rePon.test(low)) return 'PON';
  if (c('progetti')) return 'PROGETTI';
  if (c('malattia') && c('figlio')) return 'MALFIGLIO';
  if (c('malattia')) return 'MALATTIA';
  if (c('sangue') || c('donazion')) return 'DONAZIONE';
  if (c('maternit')) return 'MATERNITA';
  if (c('paternit')) return 'PATERNITA';
  if (c('lutto')) return 'LUTTO';
  if (c('matrimon')) return 'MATRIMONIO';
  if (c('allattamento') || c('riposi')) return 'RIPOSI';
  if (c('riposo compens') || c('recupero')) return 'RECUPERO';
  if (c('festivit')) return 'FEST';
  if (c('congedo') || c('congedi')) return 'CONG';
  return 'ASSENZA';
}
const reOre = /(\d+)h\s*(\d{1,2})\D{0,3}\s*(\d{1,2})/;
function oreDa(testo, chiave) {
  for (const l of testo.split(/\r?\n/)) { if (!l.includes(chiave)) continue; const m = reOre.exec(l); if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3]; }
  return null;
}
/** attesi(Date) -> secondi attesi nel giorno. */
export const chiaveCausale = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
export function parsePortale(testo, attesi, mappa = {}) {
  const sconosciute = new Map(), avvisi = [], giorni = new Map(), descr = {}, errate = new Map();
  let inErrate = false;
  for (const l of String(testo).split(/\r?\n/)) {
    if (l.toLowerCase().includes('report timbrature errate')) inErrate = true;
    const m = riga.exec(l.trim()); if (!m) continue;
    if (inErrate) {   // elenco in fondo al file: sono le stesse timbrature sbagliate della cronologia, non nuove
      const dd = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`, t = m[4].split(':'), oo = `${pad(+t[0])}:${t[1]}:${t[2] || '00'}`, low2 = m[5].trim().toLowerCase();
      if (!errate.has(dd)) errate.set(dd, []);
      errate.get(dd).push([oo, low2.startsWith('entrata') ? 'entrata' : low2.startsWith('uscita') ? 'uscita' : 'timbratura']);
      continue;
    }
    const d = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`, t = m[4].split(':'), o = `${pad(+t[0])}:${t[1]}:${t[2] || '00'}`, resto = m[5].trim().replace(/^(?:(?:\d{1,2}:\d{2}(?::\d{2})?|-)\s+)+/, ''), low = resto.toLowerCase();   // nuovo formato: colonna "Tot gg" (ore del giorno) tra l'ora e la causale
    if (!giorni.has(d)) giorni.set(d, { punti: [], assenza: null, durata: 0 });
    const g = giorni.get(d);
    if (low.startsWith('entrata')) g.punti.push([o, true]);
    else if (low.startsWith('uscita')) g.punti.push([o, false]);
    else {
      let t = mappa[chiaveCausale(resto)] || tipoAssenza(low);
      if (t === 'ASSENZA' && !low.includes('assenza') && !mappa[chiaveCausale(resto)] && !festa(parseIso(d))) {   // causale mai vista: la si chiede all'utente
        const k = chiaveCausale(resto); if (!sconosciute.has(k)) sconosciute.set(k, { descr: resto, date: [] }); sconosciute.get(k).date.push(d);
      }
      g.assenza = t; g.durata = sec(o); descr[d] = resto;
    }
  }
  const out = [], rientri = [];
  for (const d of [...giorni.keys()].sort()) {
    const g = giorni.get(d), data = parseIso(d); if (isNaN(data)) continue;
    const et = `${pad(data.getDate())}/${pad(data.getMonth() + 1)}`, ints = [];
    const sbagl = errate.get(d) || [], ePunti = new Set(sbagl.map(x => x[0]));
    for (const [o, entrata] of [...g.punti].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (entrata) ints.push([o, '']);
      else if (ints.length && !ints[ints.length - 1][1]) ints[ints.length - 1][1] = o;
      else avvisi.push(`${et}: uscita alle ${o} senza entrata (segnalata dal portale come errata): controlla la giornata`);
    }
    if (ints.some(i => !i[1])) avvisi.push(`${et}: entrata senza uscita (segnalata dal portale come errata): controlla la giornata`);
    const notaErr = sbagl.length ? 'Timbratura errata del portale: ' + sbagl.map(x => `${x[1]} ${x[0]}`).join(', ') : '';
    // la timbratura errata non va conteggiata come orario: si toglie dagli intervalli e si lascia una nota
    for (let i = ints.length - 1; i >= 0; i--) if (!ints[i][1] && ePunti.has(ints[i][0])) ints.splice(i, 1);
    const ass = g.assenza;
    if (ass) {
      let tipo = ass, ore = 0;
      if (festa(data) && ints.length === 0 && (ass === 'ASSENZA' || ass === 'FEST')) tipo = 'FESTIVO';   // festività nazionale: non assenza
      const att = attesi(data);
      if (ass === 'P104' && att > 0 && g.durata < att - 60) { tipo = 'P104H'; ore = g.durata / 3600; }
      if (ORE_SERVIZIO.has(ass) || LAVORO.has(ass) || ass === 'PBREVE') ore = g.durata / 3600;
      out.push(G(d, tipo, serializza(ints), ore, ass === 'PERMESSO' ? (descr[d] || '').slice(0, 60) : ''));
    } else if (ints.length || notaErr) out.push(G(d, 'PRESENZA', serializza(ints), 0, notaErr));
    if (ints.length >= 2 && !ass) rientri.push(`${et} (${fh(ints.reduce((x, i) => x + (i[1] ? sec(i[1]) - sec(i[0]) : 0), 0))})`);
  }
  const confronto = [], p104 = oreDa(testo, 'Permessi L. 104');
  if (rientri.length) confronto.push(`🔁 Rientri pomeridiani (due o più entrate nel giorno): ${rientri.join(', ')}. La pausa non è conteggiata; le ore oltre l’orario previsto vanno in credito.`);
  if (p104 !== null) {
    const app = out.reduce((s, g) => s + (g.tipo === 'P104' ? attesi(parseIso(g.data)) : g.tipo === 'P104H' ? Math.trunc(g.ore104 * 3600) : 0), 0);
    confronto.push(Math.abs(app - p104) <= 60 ? `✅ Permessi L. 104: ${fh(app)}, come il portale` : `⚠️ Permessi L. 104: il portale indica ${fh(p104)}, importati ${fh(app)}`);
  }
  const lavP = oreDa(testo, 'Entrate/Uscite');
  if (lavP !== null) {
    const app = out.reduce((s, g) => s + lavorati(g), 0);
    const inaff = String(testo).toLowerCase().includes('non attendibile') || lavP > 2000 * 3600;
    confronto.push(inaff ? `ℹ️ Il portale segnala timbrature errate: il suo totale ore non è confrontabile (importate ${fh(app)})`
      : Math.abs(app - lavP) <= 60 ? `✅ Ore lavorate: ${fh(app)}, come il portale` : `⚠️ Ore lavorate: il portale indica ${fh(lavP)}, importate ${fh(app)}`);
  }
  // totale del periodo: ore da recuperare / eccedenti come le calcola il portale
  const per = /dal\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\s+al\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(String(testo)), rec = oreDa(testo, 'Totale Ore Da Recuperare'), ecc = oreDa(testo, 'Totale Ore Eccedenti');
  if (per && (rec !== null || ecc !== null)) {
    const mp = new Map(out.map(g => [g.data, g])); let netto = 0;
    for (let d = mk(+per[3], +per[2], +per[1]), fine = mk(+per[6], +per[5], +per[4]); d <= fine; d = mk(d.getFullYear(), d.getMonth() + 1, d.getDate() + 1)) {
      const att = attesi(d), g = mp.get(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
      if (!g) { netto -= att; continue; }
      const lav = lavorati(g);
      netto += g.tipo === 'PRESENZA' ? lav - att : g.tipo === 'ASSENZA' ? -att : g.tipo === 'P104H' ? lav + Math.trunc(g.ore104 * 3600) - att : (lav ? lav - att : 0);
    }
    const pf = (rec || 0) - (ecc || 0), ok = Math.abs(netto + pf) <= 60;
    confronto.push(ok ? `✅ Ore da recuperare/eccedenti: ${netto < 0 ? 'da recuperare ' + fh(-netto) : 'eccedenti ' + fh(netto)}, come il portale`
      : `⚠️ Recuperi/eccedenze: il portale indica ${pf > 0 ? 'da recuperare ' + fh(pf) : 'eccedenti ' + fh(-pf)}, importate ${netto < 0 ? 'da recuperare ' + fh(-netto) : 'eccedenti ' + fh(netto)}`);
  }
  return { giornate: out, avvisi, confronto, sconosciute: [...sconosciute.values()] };
}

/** Testo del PDF riga per riga (le voci con la stessa quota verticale formano una riga). pdfjs = libreria pdf.js. */
export async function testoDaPdf(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), useSystemFonts: true, isEvalSupported: false }).promise;
  if (doc.numPages > LIMITE_PAGINE_PDF) return null;
  let testo = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent();
    const righe = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let r = righe.find(q => Math.abs(q.y - y) < Math.max(3, 0.6 * (it.height || 0)));
      if (!r) { r = { y, v: [] }; righe.push(r); }
      r.v.push([x, it.str]);
    }
    righe.sort((a, b) => b.y - a.y);
    for (const r of righe) testo += r.v.sort((a, b) => a[0] - b[0]).map(v => v[1].trim()).join(' ').replace(/\s+/g, ' ') + '\n';
  }
  return testo;
}
/** Controlli di buon senso sugli orari letti (utili soprattutto dopo il riconoscimento del testo da una scansione). */
export function controlliOrari(giornate) {
  const out = [];
  for (const g of giornate) {
    const et = `${g.data.slice(8, 10)}/${g.data.slice(5, 7)}`, ints = intervalli(g);
    for (const [e, u] of ints) {
      if (e && sec(e) < 4 * 3600) out.push(`${et}: entrata alle ${e}, controlla`);
      if (u && sec(u) <= sec(e)) out.push(`${et}: uscita ${u} non dopo l’entrata ${e}`);
      else if (u && sec(u) - sec(e) > 14 * 3600) out.push(`${et}: oltre 14 ore di fila, controlla`);
    }
    for (let k = 1; k < ints.length; k++) if (ints[k - 1][1] && sec(ints[k][0]) < sec(ints[k - 1][1])) { out.push(`${et}: intervalli sovrapposti`); break; }
  }
  return out;
}
const AVVISO_OCR = 'Letto con il riconoscimento del testo da una scansione o foto: controlla gli orari prima di importare.';

/**
 * Legge un file scelto dall'utente: PDF del portale (con testo o scansionato), foto/screenshot, CSV/TXT, backup JSON o .ata cifrato.
 * ocr = { pdf(buf) -> testo|null, img(file) -> testo } per i file senza testo. Lancia {codice:'PASSWORD'|'ERRATA'}.
 */
export async function leggiFile(file, { attesi, pdfjs, password = null, ocr = null, mappa = {} }) {
  if (file.size > LIMITE_FILE) return { giornate: [], avvisi: ['File troppo grande (massimo 25 MB).'], confronto: [] };
  const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
  const finale = (r, daOcr) => {
    const extra = controlliOrari(r.giornate);
    if (!r.giornate.length && daOcr) return { ...r, daOcr, avvisi: ['Non sono riuscito a riconoscere timbrature in questo file. Se è un PDF del portale controlla che il periodo (“Dal” e “Al”) sia stato scelto; se è una foto, riprovala più nitida e senza ombre, oppure usa il PDF o uno screenshot della pagina.'] };
    return { ...r, avvisi: [...(daOcr ? [AVVISO_OCR] : []), ...r.avvisi, ...extra], daOcr };
  };
  const pdf = b.length > 4 && String.fromCharCode(b[0], b[1], b[2], b[3]) === '%PDF';
  const immagine = /^image\//.test(file.type || '') || (b.length > 3 && ((b[0] === 0xFF && b[1] === 0xD8) || (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E)));
  if (pdf) {
    if (!pdfjs) return { giornate: [], avvisi: ['Lettore PDF non disponibile.'], confronto: [] };
    const testo = await testoDaPdf(pdfjs, buf);
    if (testo === null) return { giornate: [], avvisi: [`Il PDF ha troppe pagine (massimo ${LIMITE_PAGINE_PDF}).`], confronto: [] };
    let r = parsePortale(testo, attesi, mappa);
    if (r.giornate.length) return finale(r, false);
    const csv = parse(testo);
    if (csv.length) return finale({ giornate: csv, avvisi: [], confronto: [] }, false);
    if (/Descrizione/i.test(testo) && /Causale/i.test(testo) && testo.length > 300)   // report del portale ma senza righe: periodo non scelto
      return { giornate: [], avvisi: ['Il PDF è del portale ma non contiene timbrature: nel portale scegli il periodo (campi “Dal” e “Al”) e rigenera il PDF.'], confronto: [], testo };
    if (!ocr) return { giornate: [], avvisi: ['Nel PDF non c’è testo leggibile.'], confronto: [], testo };
    const t2 = await ocr.pdf(buf);                                  // scansione: riconoscimento del testo sul dispositivo
    if (t2 === null) return { giornate: [], avvisi: [`Il PDF ha troppe pagine (massimo ${LIMITE_PAGINE_PDF}).`], confronto: [] };
    r = parsePortale(t2, attesi, mappa);
    return { ...(r.giornate.length ? finale(r, true) : finale({ giornate: parse(t2), avvisi: [], confronto: [] }, true)), testo: t2 };
  }
  if (immagine) {
    if (!ocr) return { giornate: [], avvisi: ['Lettura delle immagini non disponibile.'], confronto: [] };
    const t2 = await ocr.img(file);
    const r = parsePortale(t2, attesi, mappa);
    return { ...(r.giornate.length ? finale(r, true) : finale({ giornate: parse(t2), avvisi: [], confronto: [] }, true)), testo: t2 };
  }
  let t = new TextDecoder('utf-8').decode(b);
  if (cifrato(t)) {
    if (password == null) throw { codice: 'PASSWORD' };
    const chiaro = await decifra(t, password);
    if (chiaro == null) throw { codice: 'ERRATA' };
    t = chiaro;
  }
  return { ...finale({ giornate: parse(t), avvisi: [], confronto: [] }, false), testo: t };
}
