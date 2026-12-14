// Novità della versione 3.0: calendario locale, simulatore, controlli automatici, sincronizzazione cifrata.
import { S, setP, importaGiornate } from './store.js';
import { iso, oggi, mk, fmtData, giorniStr, num, fh, daysInMonth } from './util.js';
import * as C from './calc.js';
import { intervalli } from './model.js';
import * as F from './festivi.js';
import { FIREBASE, VERSIONE } from './config.js';
import * as SY from './sync.js';
import { backupCompleto } from './importer.js';
import { h, on, val, toast, modal, applicaTema } from './ui.js';
import { N } from './nav.js';

// ---------------- calendario: Santo Patrono (dal Profilo) + calendario.json (aggiornabile dal repository)
let remote = [];
export function applicaCalendario() {
  const l = [...remote], pt = String(S.p.patrono || '').match(/^(\d{1,2})\/(\d{1,2})/);
  if (pt) l.push(['*' + (+pt[2]) + '-' + (+pt[1]), 'Santo Patrono']);
  F.impostaExtra(l);
}
export async function caricaCalendario() {
  try {
    const r = await fetch('calendario.json', { cache: 'no-cache' }); if (!r.ok) throw 0;
    const o = await r.json();
    remote = (o.festivita || []).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.data)).map(x => [x.data, String(x.nome || 'Giorno festivo')]);
    try { localStorage.setItem('ata2.cal', JSON.stringify(remote)); } catch (e) { }
  } catch (e) { try { remote = JSON.parse(localStorage.getItem('ata2.cal') || '[]'); } catch (x) { remote = []; } }
  applicaCalendario();
}

// ---------------- controlli automatici (ultimi 7 giorni) per la Home
export function controlliSettimana() {
  const od = oggi(), out = [], vistiMesi = new Set();
  for (let i = 1; i <= 7; i++) {
    const d = new Date(od.getFullYear(), od.getMonth(), od.getDate() - i, 12), k = d.getFullYear() * 100 + d.getMonth();
    if (vistiMesi.has(k)) continue; vistiMesi.add(k);
    for (const a of C.anomalie(S.p, S.m, d.getFullYear(), d.getMonth() + 1)) {
      const g = +a.slice(0, 2), mm = +a.slice(3, 5), dd = mk(d.getFullYear(), mm, g);
      if ((od - dd) / 864e5 <= 7 && dd < od) out.push(a);
    }
  }
  return out;
}
export const cardControlli = () => { const l = controlliSettimana(); return l.length ? `<div class="card click" data-a="vai" data-v="report"><h2>⚠️ Da controllare (ultimi 7 giorni)</h2>${l.slice(0, 4).map(a => `<div class="mu">${h(a)}</div>`).join('')}${l.length > 4 ? `<div class="mu sm">…e altre ${l.length - 4}. Tocca per l’elenco completo.</div>` : ''}</div>` : ''; };

// ---------------- simulatore "cosa succede se" (nella pagina Ferie)
export const cardSimulatore = () => `<div class="card"><h2>🔮 Cosa succede se…</h2><p class="mu sm">Prova senza registrare nulla: quanti giorni di ferie e quante ore ti restano?</p>
  <div class="grid2"><div><label for="sm-f">Prendo giorni di ferie</label><input id="sm-f" type="number" inputmode="decimal" min="0" step="1" placeholder="0"></div>
  <div><label for="sm-o">Recupero / permesso (ore)</label><input id="sm-o" type="number" inputmode="decimal" step="0.5" placeholder="0 (− se esco prima)"></div></div>
  <button class="sec" data-a="simula">Calcola</button><div id="sm-r" class="lista" style="margin-top:8px"></div></div>`;
on('simula', () => {
  const p = S.p, m = S.m, od = oggi(), y = od.getFullYear(), fat = C.fattoreFerie(p), spett = C.ferieSpettanti(p), g = C.ripartoFerie(p, m, y).g;
  const f = parseFloat(String(val('sm-f')).replace(',', '.')) || 0, o = parseFloat(String(val('sm-o')).replace(',', '.')) || 0;
  const rimOra = (spett - g * fat) / fat, rimDopo = (spett - (g + f) * fat) / fat;
  const banca = C.bancaOre(p, m, true), dopo = banca + Math.round(o * 3600);
  document.getElementById('sm-r').innerHTML = `<div><span>Ferie rimanenti ora</span><b>${giorniStr(rimOra)} gg</b></div><div><span>Ferie dopo</span><b class="${rimDopo < 0 ? 'ko' : 'ok'}">${giorniStr(rimDopo)} gg</b></div>
    <div><span>Banca ore ora</span><b>${C.fmt(banca)}</b></div><div><span>Banca ore dopo</span><b class="${dopo >= 0 ? 'ok' : 'ko'}">${C.fmt(dopo)}</b></div>
    ${rimDopo < 0 ? '<div class="mu sm ko">Attenzione: supereresti i giorni di ferie spettanti.</div>' : ''}`;
});

// ---------------- sincronizzazione cifrata
const SK = 'ata2.sync';
const leggiSync = () => { try { return JSON.parse(localStorage.getItem(SK) || '{}'); } catch (e) { return {}; } };
const salvaSync = o => { try { localStorage.setItem(SK, JSON.stringify(o)); } catch (e) { } };
export function cardSync() {
  if (!SY.attiva(FIREBASE)) return `<div class="card"><h2>☁️ Sincronizzazione</h2><p class="mu sm">Non ancora attiva in questa installazione. Per passare da un telefono all’altro usa “Crea backup” e “Importa”.</p></div>`;
  const s = leggiSync();
  return `<div class="card"><h2>☁️ Sincronizzazione tra dispositivi</h2>
    <p class="mu sm">Facoltativa. I dati vengono cifrati qui sul telefono con la tua password: il cloud conserva solo testo illeggibile. Sugli altri dispositivi inserisci lo stesso codice e la stessa password. Se dimentichi la password non si può recuperare.</p>
    <label for="sy-c">Codice di sincronizzazione</label><input id="sy-c" value="${h(s.codice || '')}" placeholder="premi “Nuovo codice” sul primo dispositivo" autocapitalize="characters">
    <label for="sy-p">Password</label><input id="sy-p" type="password" autocomplete="off">
    <div class="grid2"><button class="sec" data-a="syNuovo">Nuovo codice</button><button data-a="syInvia">⬆️ Invia</button></div><div class="sp"></div>
    <button class="sec" data-a="syRicevi">⬇️ Ricevi e unisci</button>
    <div class="mu sm" id="sy-st">${s.ultimo ? 'Ultimo invio: ' + new Date(s.ultimo).toLocaleString('it-IT') : ''}</div></div>`;
}
const credenziali = () => { const c = val('sy-c').trim(), pw = val('sy-p'); if (!c) { toast('Inserisci o crea il codice'); return null; } if (pw.length < 6) { toast('La password deve avere almeno 6 caratteri'); return null; } salvaSync({ ...leggiSync(), codice: c }); return [c, pw]; };
on('syNuovo', () => { document.getElementById('sy-c').value = SY.nuovoCodice(); toast('Annota il codice: serve sugli altri dispositivi'); });
const testoBackup = () => { const { idInstallazione, consensoStatistiche, ultimoPing, ...profilo } = S.p; return JSON.stringify({ ata: 2, versione: VERSIONE, profilo, giornate: Object.values(S.m) }); };
on('syInvia', async () => {
  const c = credenziali(); if (!c) return; toast('Invio in corso…');
  try { const t = await SY.invia(FIREBASE, c[0], c[1], testoBackup()); salvaSync({ ...leggiSync(), ultimo: t }); toast('Dati inviati ✓'); N.render(); } catch (e) { toast('Non riuscito: ' + (e.message || e)); }
});
on('syRicevi', async () => {
  const c = credenziali(); if (!c) return; toast('Ricezione in corso…');
  try {
    const r = await SY.ricevi(FIREBASE, c[0], c[1]); if (!r) { toast('Nel cloud non c’è ancora nulla per questo codice'); return; }
    const b = backupCompleto(r.testo); if (!b) { toast('Dati non riconosciuti'); return; }
    importaGiornate(b.giornate || []);
    // il profilo si prende dal cloud solo se questo dispositivo è ancora vuoto
    if (!S.p.nome) { const { idInstallazione, consensoStatistiche, ultimoPing, primoAvvio, ...r2 } = b.profilo; setP(r2); applicaTema(S.p); }
    toast('Dati uniti ✓'); N.render();
  } catch (e) { toast(e.codice === 'ERRATA' ? 'Password errata' : 'Non riuscito: ' + (e.message || e)); }
});

// ---------------- condivisione del riepilogo mensile
on('condividiRiepilogo', async () => {
  const p = S.p, { y, m } = N, sm = C.fmt(C.saldoMese(p, S.m, y, m)), nm = [p.nome, p.cognome].filter(Boolean).join(' ');
  const testo = `Riepilogo ${String(m).padStart(2, '0')}/${y} – ${nm}\nSaldo del mese: ${sm}\nBanca ore: ${C.fmt(C.bancaOre(p, S.m, true))}`;
  try { if (navigator.share) { await navigator.share({ title: 'Riepilogo mensile', text: testo }); return; } await navigator.clipboard.writeText(testo); toast('Riepilogo copiato'); } catch (e) { }
});

// ---------------- novità 3.1: uscita mancante, scadenze in Home, richiesta di recupero
export function giorniSenzaUscita() {
  const od = oggi(), out = [];
  for (let i = 1; i <= 7; i++) {
    const d = new Date(od.getFullYear(), od.getMonth(), od.getDate() - i, 12), g = S.m[iso(d)];
    if (g && g.tipo === 'PRESENZA' && intervalli(g).some(x => x[0] && !x[1])) out.push(`${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}
export const cardMancanti = () => { const l = giorniSenzaUscita(); return l.length ? `<div class="card click" data-a="vai" data-v="agenda"><h2>⏳ Uscita mancante</h2><div class="mu">Manca la timbratura di uscita il ${l.join(', ')}. Tocca per correggere nell’Agenda.</div></div>` : ''; };

export function scadenzeIncombenti() {
  const p = S.p, m = S.m, od = oggi(), y = od.getFullYear(), out = [];
  const res = C.residueRimaste(p, m, y);
  if (res > 0) {
    let sc = C.scadenzaResidue(p, y); if (sc < od) sc = C.scadenzaResidue(p, y + 1);
    const gg = Math.ceil((sc - od) / 864e5);
    if (gg <= 120) out.push(`🏖️ ${num(res)} giorni di ferie dell’anno precedente da usare entro il ${fmtData(sc)} (tra ${gg} giorni)`);
  }
  const fs = C.festSoppresse(p) - C.contaFestSoppresse(m, y);
  if (fs > 0 && od.getMonth() >= 8) out.push(`🗓️ ${fs} ${fs === 1 ? 'giorno' : 'giorni'} di festività soppresse non goduti nel ${y}`);
  if (p.f104) {
    const n = C.conta(m, 'P104', y, od.getMonth() + 1), h104 = C.ore104Mese(m, y, od.getMonth() + 1);
    if (n || h104) out.push(`♿ Permessi L. 104 questo mese: ${n} ${n === 1 ? 'giorno' : 'giorni'}${h104 ? ' + ' + fh(Math.round(h104 * 3600)) : ''} (massimo 3 giorni, o 36 ore)`);
  }
  return out;
}
export const cardScadenze = () => { const l = scadenzeIncombenti(); return l.length ? `<div class="card click" data-a="vai" data-v="ferie"><h2>📅 Cosa rischi di perdere</h2>${l.map(a => `<div class="mu">${h(a)}</div>`).join('')}</div>` : ''; };

on('richiestaRecupero', async () => {
  const p = S.p, banca = C.bancaOre(p, S.m, true), nm = [p.nome, p.cognome].filter(Boolean).join(' ') || '[nome e cognome]';
  const da = banca < 0 ? C.fmt(-banca).replace(/^[+−-]/, '') : '[ore]';
  const testo = `Al Dirigente Scolastico\n${p.scuola || ''}\n\nOggetto: richiesta di recupero ore\n\nIl/La sottoscritto/a ${nm}, in servizio come collaboratore scolastico, chiede di poter recuperare ${da} di ore da recuperare${banca < 0 ? '' : ' (indicare)'} nel giorno ____/____/______ dalle ore ______ alle ore ______.\n\nSi ringrazia.\n${fmtData(oggi())}\n\nFirma ______________________`;
  try { if (navigator.share) { await navigator.share({ title: 'Richiesta di recupero ore', text: testo }); return; } await navigator.clipboard.writeText(testo); toast('Richiesta copiata: incollala dove vuoi'); } catch (e) { }
});
