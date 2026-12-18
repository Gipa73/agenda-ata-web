// Agenda ATA · Segreteria: conteggio delle ore del personale ATA dai PDF del portale presenze.
import { S, carica, salva, PROFILI, dipendenteVuoto, impostazioniVuote, dip, giornate, movimenti, nomeDi, ordinati, importa, eliminaDipendente, esporta, ripristina, azzera, applicaFeste, occupato, fascia } from './dati.js';
import { riepilogo, prof, descrAssenze, bancaOre } from './conti.js';
import { leggi, indovina } from './lettore.js';
import { attesi } from '../../web/js/calc.js';
import { TIPI, labelTipo, CON_ORE, intervalli, serializza } from '../../web/js/model.js';
import { MESI, GG, pad, iso, parseIso, mk, daysInMonth, oggi, fmtData, esc as h, nt, uid, parseNum, dow } from '../../web/js/util.js';
import { cifra, decifra, cifrato } from '../../web/js/crypto.js';
import { chiaveCausale } from '../../web/js/importer.js';

export const VERSIONE = '1.0';
const $ = id => document.getElementById(id);
const app = $('app');
const oggiD = oggi();
let vista = 'lista', dipSel = null, meseDip = [oggiD.getFullYear(), oggiD.getMonth() + 1], filtro = { q: '', prof: '', anom: false };
let periodo = (() => { const y = oggiD.getFullYear(), m = oggiD.getMonth() + 1; return { dal: iso(mk(y, m, 1)), al: iso(mk(y, m, daysInMonth(y, m))) }; })();
const coda = [];

// ---------------- formati
const hh = s => { const sg = s < 0 ? '−' : ''; const a = Math.round(Math.abs(s) / 60); return `${sg}${Math.floor(a / 60)}h ${pad(a % 60)}m`; };
const hs = s => (s > 0 ? '+' : '') + hh(s);
const dec = s => (s / 3600).toFixed(2).replace('.', ',');
const euro = x => x.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const dataIt = k => k ? fmtData(parseIso(k)) : '';
const cls = s => s > 0 ? 'ok' : s < 0 ? 'ko' : '';
const toast = t => { const e = document.createElement('div'); e.className = 'toast'; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), 2600); };
const scarica = (nome, testo, tipo = 'text/plain') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([testo], { type: tipo })); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
const descrPeriodo = () => {
  const a = parseIso(periodo.dal), b = parseIso(periodo.al);
  if (a.getDate() === 1 && b.getDate() === daysInMonth(b.getFullYear(), b.getMonth() + 1) && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${MESI[a.getMonth()]} ${a.getFullYear()}`;
  return `dal ${fmtData(a)} al ${fmtData(b)}`;
};
const orarioDi = d => d.tipoOrario === 'pers' ? 'Personalizzato' : `${String(d.ore).replace('.', ',')} h · ${d.tipoOrario === 'vert' ? 'part-time verticale' : d.tipoOrario === 'orizz' ? 'part-time orizzontale' : (+d.giorni === 6 ? '6 giorni' : '5 giorni')}`;

// ---------------- navigazione
const TABS = [['lista', '📋', 'Lista ore'], ['carica', '📄', 'Carica PDF'], ['personale', '👥', 'Personale'], ['imp', '⚙️', 'Impostazioni']];
function render() {
  $('tabs').innerHTML = TABS.map(([k, ic, t]) => `<button class="${(vista === k || (vista === 'dip' && k === 'personale')) ? 'on' : ''}" data-a="vai" data-v="${k}"><span>${ic}</span>${t}</button>`).join('');
  app.innerHTML = vista === 'lista' ? vLista() : vista === 'carica' ? vCarica() : vista === 'personale' ? vPersonale() : vista === 'dip' ? vDip() : vImp();
  window.scrollTo(0, window._sy || 0); window._sy = 0;
}
const vai = v => { vista = v; window.scrollTo(0, 0); render(); };

// ---------------- LISTA PROVVISORIA
function righeLista() {
  return ordinati().filter(d => (!filtro.prof || fascia(d.profilo) === filtro.prof) && (!filtro.q || nomeDi(d).toLowerCase().includes(filtro.q.toLowerCase())))
    .map(d => ({ d, r: riepilogo(d, periodo.dal, periodo.al) })).filter(x => !filtro.anom || x.r.anomalie.length);
}
function vLista() {
  if (!S.dip.length) return `<h1>Lista ore provvisoria</h1><div class="card vuota"><div class="em">📄</div><h2>Inizia caricando i PDF</h2><p class="mu">Scarica dal portale presenze la “Cronologia timbrature” di ogni dipendente per il periodo che ti serve, poi caricala qui: i dipendenti vengono creati da soli.</p><button data-a="vai" data-v="carica" class="cta">📄 Carica i PDF</button><p class="mu sm" style="margin-top:12px">Puoi anche aggiungere il personale a mano da <b>Personale</b>.</p></div>`;
  const L = righeLista(), tot = k => L.reduce((s, x) => s + x.r[k], 0), anom = L.reduce((s, x) => s + x.r.anomalie.length, 0), senza = L.filter(x => !x.r.coperto).length;
  return `<div class="row wrap"><h1>Lista ore provvisoria</h1><div class="pill">PROVVISORIA · ${h(descrPeriodo())}</div></div>
  ${barraPeriodo()}
  <div class="kpi">
    <div class="card"><div class="mu">Dipendenti</div><div class="big">${L.length}</div>${senza ? `<div class="mu sm">${senza} senza PDF nel periodo</div>` : ''}</div>
    <div class="card"><div class="mu">Ore eccedenti</div><div class="big ok">${hh(tot('eccedenze'))}</div><div class="mu sm">somma dei giorni in credito</div></div>
    <div class="card"><div class="mu">Ore da recuperare</div><div class="big ko">${hh(tot('difetti'))}</div><div class="mu sm">somma dei giorni in debito</div></div>
    <div class="card"><div class="mu">Da controllare</div><div class="big ${anom ? 'warn' : ''}">${anom}</div><div class="mu sm">anomalie nelle timbrature</div></div>
  </div>
  <div class="card">
    <div class="row wrap filtri">
      <input id="fq" placeholder="🔎 Cerca dipendente" value="${h(filtro.q)}" data-c="filtroQ">
      <select data-c="filtroP"><option value="">Tutti i profili</option><option value="cs" ${filtro.prof === 'cs' ? 'selected' : ''}>Collaboratori / operatori</option><option value="ass" ${filtro.prof === 'ass' ? 'selected' : ''}>Assistenti e altri profili</option><option value="dsga" ${filtro.prof === 'dsga' ? 'selected' : ''}>DSGA</option></select>
      <label class="ck"><input type="checkbox" data-c="filtroA" ${filtro.anom ? 'checked' : ''}>Solo con anomalie</label>
    </div>
    <div class="sc"><table class="lista">
      <thead><tr><th>Dipendente</th><th class="r">Previste</th><th class="r">Lavorate</th><th class="r">Eccedenti</th><th class="r">Da recuperare</th><th class="r">Saldo periodo</th><th class="r">Banca ore al ${dataIt(periodo.al).slice(0, 5)}</th><th>Assenze</th><th class="r" title="Stima se le ore eccedenti nette venissero liquidate">Stima €</th><th></th></tr></thead>
      <tbody>${L.map(({ d, r }) => `<tr class="${r.coperto ? '' : 'spento'}" data-a="apriDip" data-v="${d.id}">
        <td><b>${h(nomeDi(d))}</b><div class="mu sm">${h(d.profilo)}${d.plesso ? ' · ' + h(d.plesso) : ''}</div>${r.coperto ? '' : '<div class="mu sm">nessun PDF caricato per il periodo</div>'}</td>
        <td class="r n">${hh(r.previste)}</td><td class="r n">${hh(r.lavorate + r.servizio)}</td>
        <td class="r n ok">${r.eccedenze ? hh(r.eccedenze) : '–'}</td><td class="r n ko">${r.difetti ? hh(r.difetti) : '–'}</td>
        <td class="r n"><b class="${cls(r.saldo)}">${hs(r.saldo)}</b></td><td class="r n"><b class="${cls(r.banca)}">${hs(r.banca)}</b></td>
        <td class="sm">${h(descrAssenze(r.assenze)) || '<span class="mu">–</span>'}${r.pbrevi.length ? `<div class="warn sm">⏱️ permessi brevi da recuperare: ${hh(r.pbrevi.reduce((s, o) => s + o.dovuto - o.recuperato, 0))}</div>` : ''}</td>
        <td class="r n">${r.importo ? euro(r.importo) : '–'}</td>
        <td>${r.anomalie.length ? `<span class="badge" title="${h(r.anomalie.slice(0, 8).join('\n'))}">⚠️ ${r.anomalie.length}</span>` : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td><b>Totale</b></td><td class="r n">${hh(tot('previste'))}</td><td class="r n">${hh(L.reduce((s, x) => s + x.r.lavorate + x.r.servizio, 0))}</td><td class="r n ok">${hh(tot('eccedenze'))}</td><td class="r n ko">${hh(tot('difetti'))}</td><td class="r n"><b class="${cls(tot('saldo'))}">${hs(tot('saldo'))}</b></td><td class="r n"><b>${hs(tot('banca'))}</b></td><td></td><td class="r n">${euro(tot('importo'))}</td><td></td></tr></tfoot>
    </table></div>
    <div class="azioni">
      <button data-a="csv">⬇️ Esporta per Excel</button><button class="sec" data-a="stampaLista">🖨️ Stampa la lista</button><button class="sec" data-a="stampaSingoli">🖨️ Riepiloghi individuali</button>
    </div>
    <p class="mu sm">Eccedenti e da recuperare sommano i singoli giorni; il <b>saldo del periodo</b> è la differenza. La <b>banca ore</b> parte dal saldo iniziale di ciascuno e toglie le ore già liquidate. La stima in euro applica il compenso orario delle Impostazioni al saldo positivo: è indicativa. ${S.imp.mancantiDebito ? 'I giorni lavorativi senza timbrature né causale, dentro il periodo del PDF, sono contati come ore da recuperare.' : 'I giorni lavorativi senza timbrature né causale non sono contati.'} Tocca un nome per il dettaglio.</p>
  </div>
  ${L.some(x => x.r.anomalie.length) ? `<div class="card"><h2>⚠️ Da controllare</h2>${L.filter(x => x.r.anomalie.length).map(({ d, r }) => `<details><summary><b>${h(nomeDi(d))}</b> · ${r.anomalie.length}</summary><ul>${r.anomalie.map(a => `<li>${h(a)}</li>`).join('')}</ul></details>`).join('')}</div>` : ''}`;
}
function barraPeriodo() {
  const a = parseIso(periodo.dal), mm = `${a.getFullYear()}-${pad(a.getMonth() + 1)}`;
  return `<div class="card periodo"><div class="row wrap">
    <div class="grp"><button class="sec pic" data-a="mese" data-v="-1">‹</button><input type="month" value="${mm}" data-c="meseSel" style="width:auto"><button class="sec pic" data-a="mese" data-v="1">›</button></div>
    <div class="grp"><label>Dal<input type="date" value="${periodo.dal}" data-c="dal"></label><label>Al<input type="date" value="${periodo.al}" data-c="al"></label></div>
    <div class="grp"><button class="sec pic" data-a="annoSc">Anno scolastico</button></div>
  </div></div>`;
}

// ---------------- CSV per Excel
function csv() {
  const L = righeLista(), q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const r0 = [['Lista ore PROVVISORIA', S.imp.scuola, descrPeriodo(), 'generata il ' + fmtData(oggiD)], [],
    ['Cognome', 'Nome', 'Profilo', 'Plesso', 'Ore previste', 'Ore lavorate', 'Ore eccedenti', 'Ore da recuperare', 'Saldo periodo (h)', 'Saldo periodo', 'Banca ore al ' + dataIt(periodo.al), 'Ore liquidate nel periodo', 'Permessi brevi da recuperare (h)', 'Giorni di presenza', 'Assenze', 'Giorni senza dati', 'Anomalie', 'Compenso orario', 'Stima importo']];
  const rr = L.map(({ d, r }) => [d.cognome, d.nome, d.profilo, d.plesso, dec(r.previste), dec(r.lavorate + r.servizio), dec(r.eccedenze), dec(r.difetti), dec(r.saldo), hs(r.saldo), dec(r.banca), dec(r.pagate), dec(r.pbrevi.reduce((s, o) => s + o.dovuto - o.recuperato, 0)), r.giorniPresenza, descrAssenze(r.assenze), r.mancanti.length, r.anomalie.join(' | '), String(r.tariffa).replace('.', ','), r.importo.toFixed(2).replace('.', ',')]);
  scarica(`Lista ore provvisoria ${descrPeriodo().replace(/\//g, '-')}.csv`, '\uFEFF' + [...r0, ...rr].map(r => r.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  toast('File pronto: si apre con Excel o LibreOffice');
}

// ---------------- STAMPA
function intestazione(titolo) {
  return `<div class="st-int"><div><b>${h(S.imp.scuola || 'Istituzione scolastica')}</b><div>${h(titolo)}</div></div><div class="st-prov">PROVVISORIO<br><small>${h(descrPeriodo())} · stampato il ${fmtData(oggiD)}</small></div></div>`;
}
const firma = () => `<div class="st-firma"><div>Il Direttore SGA<br><br>${h(S.imp.dsga || '_______________________')}</div><div>Per presa visione<br><br>_______________________</div></div>`;
function stampa(html) { $('stampa').innerHTML = html; setTimeout(() => window.print(), 50); }
function stampaLista() {
  const L = righeLista();
  stampa(intestazione('Riepilogo ore del personale ATA') + `<table class="st"><thead><tr><th>Dipendente</th><th>Profilo</th><th>Previste</th><th>Lavorate</th><th>Eccedenti</th><th>Da recuperare</th><th>Saldo periodo</th><th>Banca ore</th><th>Assenze</th><th>Stima €</th></tr></thead><tbody>${L.map(({ d, r }) => `<tr><td>${h(nomeDi(d))}</td><td>${h(d.profilo)}</td><td>${hh(r.previste)}</td><td>${hh(r.lavorate + r.servizio)}</td><td>${hh(r.eccedenze)}</td><td>${hh(r.difetti)}</td><td><b>${hs(r.saldo)}</b></td><td>${hs(r.banca)}</td><td>${h(descrAssenze(r.assenze))}</td><td>${r.importo ? euro(r.importo) : ''}</td></tr>`).join('')}</tbody></table><p class="st-nota">Conteggio provvisorio calcolato dai PDF del portale presenze. Da verificare prima di ogni uso ufficiale.</p>` + firma());
}
function schedaDip(d) {
  const r = riepilogo(d, periodo.dal, periodo.al);
  return `<section class="st-pag">${intestazione('Riepilogo individuale delle ore')}<h2>${h(nomeDi(d))} <small>· ${h(d.profilo)} · ${h(orarioDi(d))}</small></h2>
  <table class="st st-k"><tr><td>Ore previste<br><b>${hh(r.previste)}</b></td><td>Ore lavorate<br><b>${hh(r.lavorate + r.servizio)}</b></td><td>Eccedenti<br><b>${hh(r.eccedenze)}</b></td><td>Da recuperare<br><b>${hh(r.difetti)}</b></td><td>Saldo del periodo<br><b>${hs(r.saldo)}</b></td><td>Banca ore al ${dataIt(periodo.al)}<br><b>${hs(r.banca)}</b></td></tr></table>
  <table class="st"><thead><tr><th>Data</th><th>Causale</th><th>Timbrature</th><th>Previste</th><th>Saldo</th></tr></thead><tbody>${r.righe.filter(x => x.g || x.manca).map(x => `<tr><td>${GG[dow(parseIso(x.k)) - 1]} ${dataIt(x.k)}</td><td>${x.g ? h(labelTipo(x.g.tipo)) : 'Nessun dato'}${x.g && x.g.ore104 ? ` (${String(x.g.ore104).replace('.', ',')} h)` : ''}</td><td>${x.g ? h(intervalli(x.g).map(i => i[0].slice(0, 5) + '–' + (i[1] || '?').slice(0, 5)).join('  ')) : ''}</td><td>${hh(x.att)}</td><td>${x.s == null ? '' : hs(x.s)}</td></tr>`).join('')}</tbody></table>
  ${r.pbrevi.length ? `<p><b>Permessi brevi da recuperare:</b> ${r.pbrevi.map(o => `${dataIt(o.k)} ${hh(o.dovuto - o.recuperato)} entro il ${dataIt(o.scadenza)}`).join('; ')}</p>` : ''}
  ${r.anomalie.length ? `<p><b>Da verificare:</b> ${h(r.anomalie.join('; '))}</p>` : ''}${firma()}</section>`;
}

// ---------------- CARICA PDF
function vCarica() {
  return `<h1>Carica i PDF del portale</h1>
  <label class="drop" id="drop"><input type="file" id="file" multiple accept=".pdf,application/pdf,image/*,.csv,.txt" data-c="file"><div class="em">📄</div><b>Trascina qui i PDF o tocca per sceglierli</b><div class="mu">“Cronologia timbrature” di uno o più dipendenti · anche scansioni e foto</div></label>
  <p class="mu sm">Nel portale presenze scegli il periodo (“Dal” e “Al”) e scarica il PDF di ogni dipendente. I file vengono letti su questo computer: niente viene inviato. Se un giorno è già presente viene sostituito dal nuovo.</p>
  ${coda.length ? `<div class="row wrap" style="margin:6px 0 12px"><h2 style="margin:0">File letti (${coda.length})</h2><div class="grp">${coda.some(x => x.stato === 'pronto') ? '<button class="pic" data-a="importaTutti">✅ Importa tutti i pronti</button>' : ''}<button class="sec pic" data-a="svuota">Svuota</button></div></div>` : ''}
  ${coda.map(cardFile).join('')}`;
}
function cardFile(x, i) {
  const r = x.r;
  if (x.stato === 'lettura') return `<div class="card"><b>${h(x.file.name)}</b><div class="mu">⏳ ${h(x.msg || 'Lettura…')}</div></div>`;
  if (x.stato === 'errore') return `<div class="card err"><b>${h(x.file.name)}</b><div class="ko">${h(x.msg)}</div><button class="sec pic" data-a="togli" data-v="${i}">Togli</button></div>`;
  if (x.stato === 'fatto') return `<div class="card fatto"><b>✅ ${h(x.file.name)}</b><div class="mu">Importato per ${h(nomeDi(dip(x.scelta.id)))}: ${r.giornate.length} giornate${r.periodo ? `, dal ${dataIt(r.periodo[0])} al ${dataIt(r.periodo[1])}` : ''}.</div></div>`;
  const date = r.giornate.map(g => g.data).sort(), per = r.periodo || [date[0], date[date.length - 1]];
  const opz = ordinati(false).map(d => `<option value="${d.id}" ${x.scelta.id === d.id ? 'selected' : ''}>${h(nomeDi(d))}</option>`).join('');
  return `<div class="card">
    <div class="row wrap"><div><b>${h(x.file.name)}</b><div class="mu">${r.giornate.length} giornate${per[0] ? ` · dal ${dataIt(per[0])} al ${dataIt(per[1])}` : ''}${r.daOcr ? ' · letto da scansione' : ''}</div></div><button class="sec pic" data-a="togli" data-v="${i}">Togli</button></div>
    ${r.giornate.length ? `<div class="assegna"><label>Dipendente${x.come ? ` <span class="pill sm">${h(x.come)}</span>` : ''}<select data-c="assegna" data-v="${i}"><option value="">— Nuovo dipendente —</option>${opz}</select></label>
      ${x.scelta.id ? '' : `<div class="grid3"><label>Cognome<input data-c="nuovo" data-k="cognome" data-v="${i}" value="${h(x.scelta.cognome)}"></label><label>Nome<input data-c="nuovo" data-k="nome" data-v="${i}" value="${h(x.scelta.nome)}"></label><label>Profilo<select data-c="nuovo" data-k="profilo" data-v="${i}">${PROFILI.map(p => `<option ${x.scelta.profilo === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label></div><div class="mu sm">Orario di partenza ${String(x.scelta.ore || 36).replace('.', ',')} ore su ${x.scelta.giorni || 5} giorni${x.scelta.ore ? ' (dal PDF)' : ''}: lo cambi poi in Personale.</div>`}
    </div>` : ''}
    ${r.confronto && r.confronto.length ? `<div class="conf">${r.confronto.map(c => `<div class="sm">${h(c)}</div>`).join('')}</div>` : ''}
    ${r.sconosciute && r.sconosciute.length ? `<div class="banner warn"><div><b>Causali non riconosciute</b>: scegli a cosa corrispondono (vale anche per i prossimi file).${r.sconosciute.map((s, j) => `<label>${h(s.descr)} <span class="mu">(${s.date.length} giorni)</span><select data-c="mappa" data-v="${i}" data-k="${j}"><option value="">Altra assenza (nessun saldo)</option>${Object.keys(TIPI).filter(t => t !== 'PRESENZA').map(t => `<option value="${t}">${h(TIPI[t])}</option>`).join('')}</select></label>`).join('')}</div></div>` : ''}
    ${r.avvisi && r.avvisi.length ? `<details><summary class="warn">⚠️ ${r.avvisi.length} avvisi</summary><ul>${r.avvisi.map(a => `<li class="sm">${h(a)}</li>`).join('')}</ul></details>` : ''}
    ${r.giornate.length ? `<button data-a="importa" data-v="${i}" style="margin-top:10px">Importa ${r.giornate.length} giornate</button>` : '<div class="ko">Nessuna timbratura trovata in questo file.</div>'}
  </div>`;
}
async function aggiungiFile(files) {
  for (const f of files) coda.push({ file: f, stato: 'lettura', msg: 'In attesa…', scelta: { id: '', cognome: '', nome: '', profilo: PROFILI[0] } });
  render();
  for (const x of coda.filter(y => y.stato === 'lettura' && !y.avviato)) { x.avviato = true; await leggiVoce(x); }
}
async function leggiVoce(x, primaVolta = true) {
  try {
    x.stato = 'lettura'; x.msg = 'Lettura…'; if (vista === 'carica') render();
    const d0 = x.scelta.id ? dip(x.scelta.id) : null, p = prof(d0 || dipendenteVuoto());
    x.r = await leggi(x.file, d => attesi(p, d), S.imp.mappa, m => { x.msg = m; if (vista === 'carica') render(); });
    if (primaVolta) {
      const g = indovina(x.r.testo || '', x.file.name, S.dip);
      x.come = g.come;
      if (g.id) { x.scelta.id = g.id; if (prof(dip(g.id)).ore !== p.ore || prof(dip(g.id)).giorni !== p.giorni || dip(g.id).tipoOrario !== 'pieno') return leggiVoce(x, false); }
      else { x.scelta.cognome = g.cognome || ''; x.scelta.nome = g.nome || ''; x.scelta.ore = g.ore || 36; x.scelta.giorni = g.giorni || 5; if (x.scelta.ore !== p.ore || x.scelta.giorni !== p.giorni) { x.r = await leggi(x.file, d => attesi(prof({ ore: x.scelta.ore, giorni: x.scelta.giorni }), d), S.imp.mappa); } }
    }
    x.stato = 'pronto';
  } catch (e) { x.stato = 'errore'; x.msg = 'Non riesco a leggere il file: ' + ((e && e.message) || 'formato non riconosciuto'); }
  if (vista === 'carica') render();
}
function importaVoce(i) {
  const x = coda[i]; if (!x || x.stato !== 'pronto' || !x.r.giornate.length) return false;
  let id = x.scelta.id;
  if (!id) {
    if (!x.scelta.cognome.trim()) { toast('Scrivi almeno il cognome del nuovo dipendente'); return false; }
    const d = { ...dipendenteVuoto(), cognome: x.scelta.cognome.trim(), nome: x.scelta.nome.trim(), profilo: x.scelta.profilo, ore: x.scelta.ore || 36, giorni: x.scelta.giorni || 5 };
    S.dip.push(d); id = d.id; x.scelta.id = id;
  }
  importa(id, x.r.giornate, { file: x.file.name, periodo: x.r.periodo, confronto: x.r.confronto });
  x.stato = 'fatto'; return true;
}

// ---------------- PERSONALE
function vPersonale() {
  const L = ordinati(false), ok = iso(oggiD);
  return `<div class="row wrap"><h1>Personale</h1><button class="pic" data-a="nuovoDip">+ Aggiungi dipendente</button></div>
  ${L.length ? `<div class="card"><div class="sc"><table class="lista"><thead><tr><th>Dipendente</th><th>Orario</th><th class="r">Giornate</th><th>Ultimo dato</th><th class="r">Banca ore oggi</th></tr></thead><tbody>
  ${L.map(d => { const g = Object.keys(giornate(d.id)).sort(), b = bancaOre(d, ok); return `<tr data-a="apriDip" data-v="${d.id}" class="${d.attivo === false ? 'spento' : ''}"><td><b>${h(nomeDi(d))}</b><div class="mu sm">${h(d.profilo)}${d.plesso ? ' · ' + h(d.plesso) : ''}${d.attivo === false ? ' · non in servizio' : ''}</div></td><td class="sm">${h(orarioDi(d))}</td><td class="r n">${g.length}</td><td class="n sm">${g.length ? dataIt(g[g.length - 1]) : '–'}</td><td class="r n"><b class="${cls(b)}">${hs(b)}</b></td></tr>`; }).join('')}
  </tbody></table></div></div>` : '<div class="card"><p class="mu">Nessun dipendente. Caricando i PDF vengono creati da soli, oppure aggiungili a mano.</p></div>'}`;
}
function vDip() {
  const d = dip(dipSel); if (!d) { vista = 'personale'; return vPersonale(); }
  const [y, m] = meseDip, m0 = giornate(d.id), dal = iso(mk(y, m, 1)), al = iso(mk(y, m, daysInMonth(y, m))), r = riepilogo(d, dal, al);
  const o = (v, a, l) => `<option value="${v}" ${String(a) === String(v) ? 'selected' : ''}>${l}</option>`;
  const og = String(d.oreGiorno || '').split(','), gl = new Set(String(d.giorniLav || '').split(','));
  return `<button class="link" data-a="vai" data-v="personale">‹ Personale</button>
  <div class="row wrap"><h1>${h(nomeDi(d))}</h1><div class="grp"><button class="sec pic" data-a="stampaUno">🖨️ Riepilogo del mese</button></div></div>
  <div class="cols">
  <div>
    <div class="card"><div class="row wrap"><button class="sec pic" data-a="meseDip" data-v="-1">‹</button><h2 style="margin:0">${MESI[m - 1]} ${y}</h2><button class="sec pic" data-a="meseDip" data-v="1">›</button></div>
      <div class="kpi k3" style="margin-top:10px"><div><div class="mu">Saldo del mese</div><div class="big ${cls(r.saldo)}">${hs(r.saldo)}</div></div><div><div class="mu">Eccedenti / da recuperare</div><div class="mid"><span class="ok">${hh(r.eccedenze)}</span> / <span class="ko">${hh(r.difetti)}</span></div></div><div><div class="mu">Banca ore a fine mese</div><div class="big ${cls(r.banca)}">${hs(r.banca)}</div></div></div>
      <div class="sc"><table class="giorni"><thead><tr><th>Giorno</th><th>Causale</th><th>Timbrature</th><th class="r">Previste</th><th class="r">Saldo</th></tr></thead><tbody>
      ${r.righe.map(x => { const dd = parseIso(x.k); return `<tr class="${x.festa ? 'fest' : ''} ${x.manca ? 'manca' : ''}" data-a="giorno" data-v="${x.k}"><td class="n">${GG[dow(dd) - 1]} ${dd.getDate()}</td><td class="sm">${x.g ? h(labelTipo(x.g.tipo)) + (x.g.ore104 ? ` · ${String(x.g.ore104).replace('.', ',')} h` : '') : x.festa ? h(x.festa) : x.manca ? '<span class="ko">nessun dato</span>' : ''}${x.g && x.g.nota ? `<div class="mu sm">${h(x.g.nota)}</div>` : ''}</td><td class="sm n">${x.g ? h(intervalli(x.g).map(i => i[0].slice(0, 5) + '–' + (i[1] ? i[1].slice(0, 5) : '?')).join(' · ')) : ''}</td><td class="r n sm">${x.att ? hh(x.att) : ''}</td><td class="r n"><b class="${cls(x.s || 0)}">${x.s == null ? '' : hs(x.s)}</b></td></tr>`; }).join('')}
      </tbody></table></div><p class="mu sm">Tocca un giorno per correggerlo.</p>
      ${r.anomalie.length ? `<div class="banner warn"><div><b>Da controllare</b><ul>${r.anomalie.map(a => `<li class="sm">${h(a)}</li>`).join('')}</ul></div></div>` : ''}
      ${r.pbrevi.length ? `<div class="banner"><div><b>Permessi brevi da recuperare</b>${r.pbrevi.map(o => `<div class="sm">${dataIt(o.k)}: ${hh(o.dovuto - o.recuperato)} entro il ${dataIt(o.scadenza)}${o.scadenza < iso(oggiD) ? ' <b class="ko">scaduto</b>' : ''}</div>`).join('')}</div></div>` : ''}
    </div>
    <div class="card"><h2>💶 Ore liquidate e rettifiche</h2><p class="mu sm">Le ore pagate come straordinario (o rettifiche decise dall’ufficio) aggiornano la banca ore dalla data indicata.</p>
      ${movimenti(d.id).sort((a, b) => a.data.localeCompare(b.data)).map(mv => `<div class="row mov"><span class="sm">${dataIt(mv.data)} · ${mv.tipo === 'pagate' ? 'Liquidate' : 'Rettifica'} <b>${mv.tipo === 'pagate' ? '−' : (mv.ore >= 0 ? '+' : '')}${String(Math.abs(mv.ore)).replace('.', ',')} h</b>${mv.nota ? ' · ' + h(mv.nota) : ''}</span><button class="link" data-a="delMov" data-v="${mv.id}">Elimina</button></div>`).join('') || '<p class="mu sm">Nessun movimento.</p>'}
      <div class="grid4"><label>Data<input type="date" id="mvD" value="${iso(oggiD)}"></label><label>Tipo<select id="mvT"><option value="pagate">Ore liquidate (pagate)</option><option value="rettifica">Rettifica (+/−)</option></select></label><label>Ore<input id="mvO" inputmode="decimal" placeholder="es. 6,5"></label><label>Nota<input id="mvN" placeholder="es. FMOF a.s. 25/26"></label></div>
      <button class="sec" data-a="addMov">Aggiungi movimento</button></div>
  </div>
  <div>
    <div class="card"><h2>Dati e orario</h2>
      <div class="grid2"><label>Cognome<input id="d_cognome" value="${h(d.cognome)}"></label><label>Nome<input id="d_nome" value="${h(d.nome)}"></label></div>
      <label>Profilo<select id="d_profilo">${PROFILI.map(p => o(p, d.profilo, p)).join('')}</select></label>
      <label>Plesso / sede<input id="d_plesso" value="${h(d.plesso || '')}"></label>
      <label>Tipo di orario<select id="d_tipo" data-c="tipoOr">${o('pieno', d.tipoOrario, 'Tempo pieno')}${o('orizz', d.tipoOrario, 'Part-time orizzontale')}${o('vert', d.tipoOrario, 'Part-time verticale')}${o('pers', d.tipoOrario, 'Personalizzato (ore per giorno)')}</select></label>
      <div class="grid2" id="bxOre" style="${d.tipoOrario === 'pers' ? 'display:none' : ''}"><label>Ore settimanali<input id="d_ore" inputmode="decimal" value="${String(d.ore).replace('.', ',')}"></label><label id="bxSett" style="${d.tipoOrario === 'vert' ? 'display:none' : ''}">Settimana<select id="d_giorni">${o(5, d.giorni, '5 giorni (lun–ven)')}${o(6, d.giorni, '6 giorni (lun–sab)')}</select></label></div>
      <div id="bxVert" style="${d.tipoOrario === 'vert' ? '' : 'display:none'}"><label>Giorni lavorati</label><div class="giorniLav">${['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'].map((n, i) => `<label class="ck"><input type="checkbox" class="gl" value="${i + 1}" ${gl.has(String(i + 1)) ? 'checked' : ''}>${n}</label>`).join('')}</div></div>
      <div id="bxPers" style="${d.tipoOrario === 'pers' ? '' : 'display:none'}"><label>Ore per giorno (lun–sab)</label><div class="grid6">${['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'].map((n, i) => `<input class="og" inputmode="decimal" placeholder="${n}" value="${h((og[i] || '').replace('.', ','))}">`).join('')}</div></div>
      <div class="grid2"><label>Saldo iniziale (ore, + o −)<input id="d_saldo" inputmode="decimal" value="${String(d.saldoIniziale || 0).replace('.', ',')}"></label><label>Saldo alla data del<input id="d_saldoAl" type="date" value="${d.saldoAl || ''}"></label></div>
      <div class="mu sm" style="margin:-4px 0 10px">Il saldo iniziale è la banca ore già maturata: si contano solo i giorni dopo quella data.</div>
      <label>Note<textarea id="d_note">${h(d.note || '')}</textarea></label>
      <label class="ck"><input type="checkbox" id="d_attivo" ${d.attivo !== false ? 'checked' : ''}>In servizio (compare nella lista)</label>
      <button data-a="salvaDip">Salva</button>
    </div>
    <div class="card"><h2>📄 PDF importati</h2>${S.log.filter(x => x.dip === d.id).reverse().map(x => `<div class="sm mov"><b>${h(x.file)}</b><div class="mu">${dataIt(x.dal)} – ${dataIt(x.al)} · ${x.n} giornate · ${fmtData(new Date(x.quando))}</div>${(x.confronto || []).map(c => `<div class="mu">${h(c)}</div>`).join('')}</div>`).join('') || '<p class="mu sm">Nessuno.</p>'}</div>
    <button class="del" data-a="delDip">Elimina dipendente e tutti i suoi dati</button>
  </div></div>`;
}
function modaleGiorno(k) {
  const d = dip(dipSel), g = giornate(d.id)[k] || { data: k, tipo: 'PRESENZA', timbrature: '', ore104: 0, nota: '' }, dd = parseIso(k);
  const box = document.createElement('div'); box.className = 'modal'; box.id = 'modale';
  box.innerHTML = `<div class="sheet"><div class="row"><h2>${GG[dow(dd) - 1]} ${fmtData(dd)}</h2><button class="link" data-a="chiudi">✕</button></div>
    <div class="mu">Previste: ${hh(attesi(prof(d), dd))}</div>
    <label>Causale<select id="g_tipo">${Object.keys(TIPI).map(t => `<option value="${t}" ${g.tipo === t ? 'selected' : ''}>${h(TIPI[t])}</option>`).join('')}</select></label>
    <label>Timbrature (entrata–uscita, separate da spazio)<input id="g_timb" value="${h(intervalli(g).map(i => i[0].slice(0, 5) + '-' + (i[1] || '').slice(0, 5)).join(' '))}" placeholder="08:00-14:00 14:30-17:00"></label>
    <label>Ore della causale (permessi a ore, assemblee…)<input id="g_ore" inputmode="decimal" value="${String(g.ore104 || 0).replace('.', ',')}"></label>
    <label>Nota<input id="g_nota" value="${h(g.nota || '')}"></label>
    <div class="grid2"><button class="del" data-a="delGiorno" data-v="${k}">Cancella giorno</button><button data-a="salvaGiorno" data-v="${k}">Salva</button></div></div>`;
  document.body.appendChild(box);
}

// ---------------- IMPOSTAZIONI
function vImp() {
  const i = S.imp, kb = Math.round(occupato() / 1024);
  return `<h1>Impostazioni</h1><div class="cols"><div>
  <div class="card"><h2>🏫 Scuola</h2><label>Nome dell’istituzione scolastica<input id="i_scuola" value="${h(i.scuola)}"></label><label>Direttore SGA (per la firma nelle stampe)<input id="i_dsga" value="${h(i.dsga)}"></label>
    <label>Santo Patrono (gg/mm)<input id="i_patrono" value="${h(i.patrono)}" placeholder="es. 04/10"></label>
    <label>Altre feste locali, una per riga (gg/mm/aaaa Nome)<textarea id="i_feste" placeholder="es. 02/11/2026 Chiusura deliberata dalla Regione">${h(i.festeLocali)}</textarea></label>
    <div class="mu sm" style="margin:-4px 0 10px">Solo giorni non lavorativi per tutti. Le chiusure prefestive non vanno qui: il personale le copre con ferie o recuperi, e compaiono nel PDF come causale.</div></div>
  <div class="card"><h2>🧮 Regole di calcolo</h2>
    <label class="ck"><input type="checkbox" id="i_manc" ${i.mancantiDebito ? 'checked' : ''}>Conta come ore da recuperare i giorni lavorativi senza timbrature né causale (come fa il portale)</label>
    <div class="grid2"><label>Ore massime al giorno prima dell’avviso<input id="i_max" inputmode="decimal" value="${String(i.maxGiorno).replace('.', ',')}"></label><label>Mesi per recuperare i permessi brevi<input id="i_pb" inputmode="numeric" value="${i.scadPbrevi}"></label></div>
    <div class="mu sm">CCNL Scuola: l’orario giornaliero non supera di norma le 9 ore; oltre 7h12 continuative spetta una pausa di almeno 30 minuti; i permessi brevi si recuperano entro i due mesi successivi.</div></div>
  <div class="card"><h2>💶 Compenso orario ore aggiuntive (lordo dipendente)</h2>
    <div class="grid3"><label>Collaboratori / operatori<input id="t_cs" inputmode="decimal" value="${String(i.tariffe.cs).replace('.', ',')}"></label><label>Assistenti e altri profili<input id="t_ass" inputmode="decimal" value="${String(i.tariffe.ass).replace('.', ',')}"></label><label>DSGA / funzionario<input id="t_dsga" inputmode="decimal" value="${String(i.tariffe.dsga).replace('.', ',')}"></label></div>
    <div class="mu sm">Valori di partenza: tabella del CCNL 2006-09 aumentata del 10% dal 2024 (CCNL 2019-21). Verificali con la contrattazione d’istituto e le ultime tabelle: servono solo per la stima.</div></div>
  <button data-a="salvaImp">Salva le impostazioni</button>
  </div><div>
  <div class="card"><h2>💾 Backup</h2><p class="mu sm">I dati stanno solo in questo browser (${kb} KB). Fai spesso un backup: se cancelli i dati del browser o cambi computer, li recuperi da qui.</p>
    <label>Password del backup (consigliata: contiene dati personali)<input id="b_pw" type="password" autocomplete="new-password" placeholder="lascia vuoto per non cifrare"></label>
    <button data-a="backup">⬇️ Scarica il backup</button>
    <label class="btnfile sec" style="margin-top:8px">⬆️ Ripristina da un backup<input type="file" accept=".json,.ata,.txt" data-c="ripristina"></label></div>
  <div class="card"><h2>🔒 Privacy</h2><p class="sm">Questa app tratta dati personali dei dipendenti (presenze e assenze). Funziona tutta sul computer della segreteria: i PDF vengono letti localmente, non ci sono statistiche e nessun dato viene inviato. Usala su un computer dell’ufficio protetto da password e conserva i backup come gli altri documenti del personale.</p></div>
  <div class="card"><h2>ℹ️ Informazioni</h2><p class="sm">Agenda ATA · Segreteria, versione ${VERSIONE}. Usa lo stesso motore di lettura e di calcolo dell’Agenda ATA. I conteggi sono <b>provvisori</b>: non sostituiscono il portale presenze né le verifiche dell’ufficio.</p><p class="mu sm">© 2026 Papa Gianpaolo. Tutti i diritti riservati.</p></div>
  <button class="del" data-a="azzera">Cancella tutti i dati</button>
  </div></div>`;
}

// ---------------- eventi
const AZ = {
  vai: v => vai(v),
  apriDip: v => { dipSel = v; const a = parseIso(periodo.dal); meseDip = [a.getFullYear(), a.getMonth() + 1]; vai('dip'); },
  mese: v => { const a = parseIso(periodo.dal), y = a.getFullYear(), m = a.getMonth() + 1 + +v, d = mk(y, m, 1); periodo = { dal: iso(d), al: iso(mk(d.getFullYear(), d.getMonth() + 1, daysInMonth(d.getFullYear(), d.getMonth() + 1))) }; render(); },
  annoSc: () => { const a = oggiD, y = a.getMonth() + 1 >= 9 ? a.getFullYear() : a.getFullYear() - 1; periodo = { dal: `${y}-09-01`, al: `${y + 1}-08-31` }; render(); },
  csv, stampaLista,
  stampaSingoli: () => stampa(righeLista().map(x => schedaDip(x.d)).join('')),
  stampaUno: () => { const [y, m] = meseDip, vecchio = periodo; periodo = { dal: iso(mk(y, m, 1)), al: iso(mk(y, m, daysInMonth(y, m))) }; const t = schedaDip(dip(dipSel)); periodo = vecchio; stampa(t); },
  togli: v => { coda.splice(+v, 1); render(); },
  svuota: () => { coda.length = 0; render(); },
  importa: v => { if (importaVoce(+v)) { toast('Importato'); render(); } },
  importaTutti: () => { let n = 0; coda.forEach((x, i) => { if (x.stato === 'pronto' && importaVoce(i)) n++; }); toast(`${n} file importati`); render(); },
  nuovoDip: () => { const d = { ...dipendenteVuoto(), cognome: 'Nuovo', nome: 'dipendente' }; S.dip.push(d); salva(); dipSel = d.id; vai('dip'); },
  meseDip: v => { const d = mk(meseDip[0], meseDip[1] + +v, 1); meseDip = [d.getFullYear(), d.getMonth() + 1]; window._sy = window.scrollY; render(); },
  giorno: v => modaleGiorno(v),
  chiudi: () => $('modale') && $('modale').remove(),
  salvaGiorno: k => {
    const t = $('g_tipo').value, ore = parseNum($('g_ore').value) || 0, orari = ($('g_timb').value.match(/\b\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\b/g) || []).map(x => nt(x.replace(/\./g, ':')));
    const ints = []; for (let i = 0; i < orari.length; i += 2) ints.push([orari[i], orari[i + 1] || '']);
    giornate(dipSel)[k] = { data: k, tipo: t, timbrature: serializza(ints), ore104: CON_ORE.has(t) || ore ? ore : 0, nota: $('g_nota').value.trim(), figlio: '' };
    salva(); $('modale').remove(); window._sy = window.scrollY; render();
  },
  delGiorno: k => { delete giornate(dipSel)[k]; salva(); $('modale').remove(); window._sy = window.scrollY; render(); },
  salvaDip: () => {
    const d = dip(dipSel), v = id => $(id).value;
    Object.assign(d, { cognome: v('d_cognome').trim(), nome: v('d_nome').trim(), profilo: v('d_profilo'), plesso: v('d_plesso').trim(), tipoOrario: v('d_tipo'),
      ore: parseNum(v('d_ore')) || 36, giorni: +v('d_giorni'), giorniLav: [...document.querySelectorAll('.gl:checked')].map(x => x.value).join(','),
      oreGiorno: [...document.querySelectorAll('.og')].map(x => String(parseNum(x.value) || 0)).join(','), saldoIniziale: parseNum(v('d_saldo')) || 0, saldoAl: v('d_saldoAl'),
      note: v('d_note'), attivo: $('d_attivo').checked });
    if (d.tipoOrario === 'pers') d.ore = d.oreGiorno.split(',').reduce((s, x) => s + (+x || 0), 0) || 36;
    salva(); toast('Salvato'); render();
  },
  addMov: () => { const o = parseNum($('mvO').value); if (o == null || !$('mvD').value) { toast('Indica data e ore'); return; } movimenti(dipSel).push({ id: uid(), data: $('mvD').value, tipo: $('mvT').value, ore: $('mvT').value === 'pagate' ? Math.abs(o) : o, nota: $('mvN').value.trim() }); salva(); window._sy = window.scrollY; render(); },
  delMov: v => { S.mov[dipSel] = movimenti(dipSel).filter(m => m.id !== v); salva(); window._sy = window.scrollY; render(); },
  delDip: () => { const d = dip(dipSel); if (confirm(`Eliminare ${nomeDi(d)} con tutte le sue giornate? Non si può annullare.`)) { eliminaDipendente(d.id); vai('personale'); } },
  salvaImp: () => {
    const v = id => $(id).value, i = S.imp;
    Object.assign(i, { scuola: v('i_scuola').trim(), dsga: v('i_dsga').trim(), patrono: v('i_patrono').trim(), festeLocali: v('i_feste'), mancantiDebito: $('i_manc').checked,
      maxGiorno: parseNum(v('i_max')) || 9, scadPbrevi: parseInt(v('i_pb')) || 2, tariffe: { cs: parseNum(v('t_cs')) || 0, ass: parseNum(v('t_ass')) || 0, dsga: parseNum(v('t_dsga')) || 0 } });
    applicaFeste(); salva(); toast('Impostazioni salvate');
  },
  backup: async () => { const pw = $('b_pw').value; let t = esporta(); if (pw) t = await cifra(t, pw); scarica(`Backup segreteria ATA ${iso(oggiD)}.${pw ? 'ata' : 'json'}`, t, 'application/octet-stream'); toast('Backup scaricato'); },
  azzera: () => { if (confirm('Cancellare tutti i dipendenti, le giornate e le impostazioni da questo browser? Fai prima un backup.')) { azzera(); coda.length = 0; vai('lista'); } }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  if (el.tagName === 'TR' && e.target.closest('a,button,input,select,summary')) return;
  const f = AZ[el.dataset.a]; if (f) { e.preventDefault(); f(el.dataset.v); }
});
document.addEventListener('change', async e => {
  const el = e.target, c = el.dataset.c, i = +el.dataset.v; if (!c) return;
  if (c === 'meseSel' && el.value) { const [y, m] = el.value.split('-').map(Number); periodo = { dal: iso(mk(y, m, 1)), al: iso(mk(y, m, daysInMonth(y, m))) }; render(); }
  if (c === 'dal' || c === 'al') { if (el.value) { periodo[c] = el.value; if (periodo.dal > periodo.al) periodo[c === 'dal' ? 'al' : 'dal'] = el.value; render(); } }
  if (c === 'filtroP') { filtro.prof = el.value; render(); }
  if (c === 'filtroA') { filtro.anom = el.checked; render(); }
  if (c === 'file') { await aggiungiFile([...el.files]); el.value = ''; }
  if (c === 'assegna') { coda[i].scelta.id = el.value; if (el.value) await leggiVoce(coda[i], false); else render(); }
  if (c === 'nuovo') coda[i].scelta[el.dataset.k] = el.value;
  if (c === 'mappa') { const s = coda[i].r.sconosciute[+el.dataset.k]; if (el.value) S.imp.mappa[chiaveCausale(s.descr)] = el.value; else delete S.imp.mappa[chiaveCausale(s.descr)]; salva(); await leggiVoce(coda[i], false); }
  if (c === 'tipoOr') { const t = el.value; $('bxOre').style.display = t === 'pers' ? 'none' : ''; $('bxSett').style.display = t === 'vert' ? 'none' : ''; $('bxVert').style.display = t === 'vert' ? '' : 'none'; $('bxPers').style.display = t === 'pers' ? '' : 'none'; }
  if (c === 'ripristina') {
    const f = el.files[0]; el.value = ''; if (!f) return;
    try {
      let t = await f.text();
      if (cifrato(t)) { const pw = prompt('Password del backup'); if (pw == null) return; const ch = await decifra(t, pw); if (ch == null) { alert('Password errata'); return; } t = ch; }
      if (S.dip.length && !confirm('Il ripristino sostituisce tutti i dati attuali con quelli del backup. Continuare?')) return;
      ripristina(t); toast('Backup ripristinato'); vai('lista');
    } catch (x) { alert('Backup non valido: ' + (x.message || '')); }
  }
});
document.addEventListener('input', e => { if (e.target.dataset.c === 'filtroQ') { filtro.q = e.target.value; const p = e.target.selectionStart; render(); const q = $('fq'); q.focus(); q.setSelectionRange(p, p); } });
// trascinamento dei file sulla pagina
['dragover', 'drop'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); if (t === 'drop' && e.dataTransfer.files.length) { vista = 'carica'; aggiungiFile([...e.dataTransfer.files]); } }));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('modale')) $('modale').remove(); });

carica();
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
