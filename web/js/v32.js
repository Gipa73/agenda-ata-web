// Novità della versione 3.2: previsione, copia giorni, errori ricorrenti, confronto mesi, chiusure, più profili, guida, segnalazione PDF.
import { S, salvaGiornata, elencoProfili, slotAttivo, cambiaProfilo, nuovoProfilo, eliminaProfilo } from './store.js';
import { iso, oggi, mk, daysInMonth, fh, fmt, fmtC, pad, parseIso, fmtData, MESI, GG, dow } from './util.js';
import { intervalli, TIPI } from './model.js';
import * as C from './calc.js';
import * as F from './festivi.js';
import { EMAIL, VERSIONE } from './config.js';
import { h, on, val, toast, modal, conferma } from './ui.js';
import { N } from './nav.js';
import * as CT from './contratti.js';

const senza = x => fmtC(x).replace(/^[+−-]/, '');

// ---------------- 2. previsione di fine mese
export function cardPrevisione() {
  const p = S.p, od = oggi(), y = od.getFullYear(), mese = od.getMonth() + 1;
  const sm = C.saldoMese(p, S.m, y, mese, true);
  let giorni = 0, att = 0;
  for (let i = od.getDate() + 1; i <= daysInMonth(y, mese); i++) {
    const d = mk(y, mese, i), a = C.attesi(p, d);
    if (a > 0 && !F.comeFestivo(d, S.m[iso(d)]) && !S.m[iso(d)]) { giorni++; att += a; }
  }
  if (!giorni) return '';
  const per = Math.abs(sm) / giorni, min = Math.round(per / 60);
  const txt = Math.abs(sm) < 60 ? 'Sei in pari: se timbri l’orario previsto chiudi il mese in equilibrio.'
    : sm < 0 ? `Ti mancano ${senza(sm)}: per chiudere in pari basta restare circa <b>${min} min</b> in più in ognuno dei ${giorni} giorni lavorativi che restano.`
      : `Hai un credito di ${senza(sm)}: puoi uscire circa <b>${min} min</b> prima in ognuno dei ${giorni} giorni che restano e chiudi in pari.`;
  return `<div class="card"><h2>🔮 Previsione di fine mese</h2><div class="mu">${txt}</div><div class="mu sm">Giorni lavorativi rimasti: ${giorni} · ore previste ${fh(att)}</div></div>`;
}

// ---------------- 3. copia di una giornata su altri giorni
on('copiaGiornata', el => copiaGiornata(el.dataset.k));
export function copiaGiornata(k) {
  const g = S.m[k]; if (!g) { toast('Salva prima la giornata'); return; }
  const d0 = parseIso(k), fine = new Date(d0.getFullYear(), d0.getMonth() + 1, 0, 12);
  const m = modal(`<h2>📋 Copia su altri giorni</h2><p class="mu sm">Copia “${h(TIPI[g.tipo] || g.tipo)}” (orari, ore e nota) dal ${fmtData(d0)} fino alla data scelta. Salta festivi e giorni liberi; non tocca i giorni già compilati.</p>
    <label>Fino al</label><input type="date" id="cp-fino" value="${iso(fine)}" min="${iso(d0)}">
    <label>Giorni della settimana</label><div class="chips">${[1, 2, 3, 4, 5, 6, 7].map(n => `<label class="ck"><input type="checkbox" class="cp-g" value="${n}"${C.attesi(S.p, mk(2026, 3, 1 + n)) > 0 ? ' checked' : ''}>${GG[n - 1]}</label>`).join('')}</div>
    <div class="sp"></div><button id="cp-ok">Copia</button><div class="sp"></div><button class="sec" id="cp-no">Annulla</button>`);
  m.$('#cp-no').onclick = m.close;
  m.$('#cp-ok').onclick = () => {
    const fino = parseIso(m.$('#cp-fino').value), gs = new Set([...m.$$('.cp-g:checked')].map(x => +x.value)); let n = 0;
    for (let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 1, 12); d <= fino && n < 400; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
      const kk = iso(d);
      if (!gs.has(dow(d)) || S.m[kk] || C.attesi(S.p, d) <= 0 || F.comeFestivo(d, null)) continue;
      salvaGiornata({ ...g, data: kk }); n++;
    }
    m.close(); toast(n ? `Copiata su ${n} ${n === 1 ? 'giorno' : 'giorni'}` : 'Nessun giorno libero da compilare'); N.render();
  };
}

// ---------------- 4. errori ricorrenti (ultimi 90 giorni)
export function erroriRicorrenti() {
  const od = oggi(), usc = {}, vuoti = {}, out = [];
  for (let i = 1; i <= 90; i++) {
    const d = new Date(od.getFullYear(), od.getMonth(), od.getDate() - i, 12), k = iso(d), g = S.m[k], w = dow(d);
    if (g && g.tipo === 'PRESENZA' && intervalli(g).some(x => x[0] && !x[1])) (usc[w] = usc[w] || []).push(k);
    else if (!g && C.attesi(S.p, d) > 0 && !F.comeFestivo(d, null)) (vuoti[w] = vuoti[w] || []).push(k);
  }
  const lista = l => l.slice(0, 4).map(k => k.slice(8) + '/' + k.slice(5, 7)).join(', ');
  for (const [w, l] of Object.entries(usc)) if (l.length >= 3) out.push(`Uscita dimenticata ${l.length} volte di ${GG[w - 1].toLowerCase()} (${lista(l)}…)`);
  for (const [w, l] of Object.entries(vuoti)) if (l.length >= 3) out.push(`Nessuna timbratura né assenza ${l.length} volte di ${GG[w - 1].toLowerCase()} (${lista(l)}…)`);
  return out;
}
export const cardRicorrenti = () => { const l = erroriRicorrenti(); return l.length ? `<div class="card"><h2>🔍 Errori che si ripetono</h2>${l.map(a => `<div class="mu">${h(a)}</div>`).join('')}<div class="mu sm">Ultimi 90 giorni: controlla il portale o correggi nell’Agenda.</div></div>` : ''; };

// ---------------- 5. confronto tra mesi
export function cardConfronto() {
  const p = S.p, { y, m } = N, righe = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1), yy = d.getFullYear(), mm = d.getMonth() + 1;
    let lav = 0; for (let j = 1; j <= daysInMonth(yy, mm); j++) { const g = S.m[iso(mk(yy, mm, j))]; if (g) lav += C.lavorati(g); }
    righe.push({ et: `${MESI[mm - 1].slice(0, 3)} ${String(yy).slice(2)}`, saldo: C.saldoMese(p, S.m, yy, mm), lav });
  }
  const ap = new Date(y - 1, m - 1, 1), sp = C.saldoMese(p, S.m, ap.getFullYear(), ap.getMonth() + 1), mx = Math.max(3600, ...righe.map(r => Math.abs(r.saldo)));
  return `<div class="card"><h2>🆚 Confronto tra mesi</h2>${righe.map(r => `<div class="bar2"><span style="min-width:78px">${h(r.et)}</span><span style="flex:1;height:18px;background:var(--bd);border-radius:9px;overflow:hidden;display:block"><i style="display:block;height:100%;width:${Math.max(2, Math.abs(r.saldo) / mx * 100)}%;background:${r.saldo >= 0 ? 'var(--ok,#16a870)' : 'var(--ko,#d93a4a)'}"></i></span><b class="${r.saldo >= 0 ? 'ok' : 'ko'}" style="min-width:92px;text-align:right">${fmt(r.saldo)}</b></div><div class="mu sm" style="margin:-2px 0 6px 78px">ore lavorate ${fh(r.lav)}</div>`).join('')}
    <div class="mu">Stesso mese dell’anno scorso (${MESI[ap.getMonth()]} ${ap.getFullYear()}): <b>${fmt(sp)}</b></div></div>`;
}

// ---------------- 6. chiusure dell'istituto
const STILE = '<style>.bar2{display:flex;align-items:center;gap:8px;margin:6px 0}</style>';
export const cardAltro = () => `${STILE}<div class="card"><h2>👥 Profili su questo telefono</h2><p class="mu sm">Per chi segue anche un familiare o un collega: ogni profilo ha i suoi dati separati.</p>
  ${elencoProfili().map(x => { const att = x.id === slotAttivo(); return `<div class="row" style="margin:6px 0"><span>${att ? '✅ ' : ''}<b>${h(att ? ([S.p.nome, S.p.cognome].filter(Boolean).join(' ') || 'Questo profilo') : (x.nome || 'Profilo ' + x.id))}</b></span><span>${att ? '' : `<button class="sec" data-a="pfVai" data-id="${x.id}" style="padding:8px 14px">Passa</button> `}${x.id !== '1' ? `<button class="link" data-a="pfDel" data-id="${x.id}" style="color:var(--ko)">🗑</button>` : ''}</span></div>`; }).join('')}
  <button class="sec" data-a="pfNuovo">+ Aggiungi un profilo</button></div>
  <div class="card"><h2>🏫 Chiusure dell’istituto</h2><p class="mu sm">Una data o un periodo per riga (gg/mm/aaaa oppure gg/mm/aaaa-gg/mm/aaaa). L’app le registra solo nei giorni di lavoro ancora vuoti.</p>
  <textarea id="ch-testo" placeholder="24/12/2026-31/12/2026&#10;02/01/2027"></textarea>
  <label>Come vanno trattate</label><select id="ch-tipo"><option value="CHIUSURA">Chiusura (non conta come assenza)</option><option value="RECUPERO">Recupero ore (riposo compensativo)</option><option value="FERIE">Ferie</option><option value="FEST">Festività soppressa</option></select>
  <div class="sp"></div><button class="sec" data-a="chiusure">Registra le chiusure</button></div>
  <div class="card"><h2>❓ Aiuto</h2><button class="sec" data-a="aiuto">Come faccio a…</button></div>`;
on('pfVai', el => { cambiaProfilo(el.dataset.id); N.vai('home'); toast('Profilo cambiato'); });
on('pfNuovo', () => { nuovoProfilo(); N.vai('profilo'); toast('Nuovo profilo: inserisci i dati'); });
on('pfDel', async el => { if (await conferma('Eliminare il profilo?', 'Verranno cancellati i dati di questo profilo. Non si può annullare.', 'Elimina')) { eliminaProfilo(el.dataset.id); N.render(); } });
const dmy = t => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t.trim()); return m ? mk(+m[3], +m[2], +m[1]) : null; };
on('chiusure', () => {
  const tipo = val('ch-tipo'); let n = 0;
  for (const r of String(val('ch-testo')).split(/\r?\n/)) {
    const [a, b] = r.split('-').length > 2 ? [r.split('-').slice(0, 3).join('-'), null] : r.split(/\s*-\s*/);
    const da = dmy(String(a || '')), fine = b ? dmy(b) : da; if (!da || !fine) continue;
    for (let d = da; d <= fine; d = mk(d.getFullYear(), d.getMonth() + 1, d.getDate() + 1)) {
      if (S.m[iso(d)] || C.attesi(S.p, d) <= 0 || F.comeFestivo(d, null)) continue;
      salvaGiornata({ data: iso(d), tipo, timbrature: '', ore104: 0, nota: 'Chiusura istituto', figlio: '' }); n++;
    }
  }
  toast(n ? `Registrati ${n} giorni` : 'Nessun giorno registrato (controlla le date o i giorni già compilati)'); N.render();
});

// ---------------- 8. guida "Come faccio a…"
const AIUTO = [
  ['Importare le timbrature dal portale', 'Profilo → Importa e backup → scegli il PDF “Cronologia timbrature” (va bene anche scansione o foto). Controlla l’anteprima e premi Importa.', 'import'],
  ['Correggere una timbratura', 'Agenda → tocca il giorno → cambia gli orari (anche i secondi) → Salva.', 'agenda'],
  ['Registrare ferie o permessi', 'Agenda → tocca il giorno → scegli la causale. Per più giorni uguali usa “Copia su altri giorni”.', 'agenda'],
  ['Cambiare tema o grandezza dei colori', 'Profilo → Aspetto: scegli il colore e Chiaro/Scuro/Automatico, poi Salva.', 'profilo'],
  ['Vedere quanti giorni di ferie restano', 'Home e pagina Ferie: lì c’è anche il simulatore “cosa succede se…”.', 'ferie'],
  ['Passare dall’app Android a questa', 'Nell’app Android: Passa alla versione web → crea il backup completo → qui in Profilo → Importa e backup scegli il file.', 'import'],
  ['Fare un backup', 'Profilo → Importa e backup → Crea un backup (meglio con password). Fallo ogni tanto: su iPhone i dati stanno nel browser.', 'import'],
  ['Il PDF non si legge', 'Se il portale ha cambiato formato, dopo l’errore compare “Invia la struttura del PDF”: arriva senza dati personali e posso adeguare l’app.', 'import']
];
on('aiuto', () => {
  const m = modal(`<h2>❓ Come faccio a…</h2>${AIUTO.map((a, i) => `<details style="margin:8px 0"><summary><b>${h(a[0])}</b></summary><p class="mu">${h(a[1])}</p><button class="sec" data-go="${a[2]}">Vai</button></details>`).join('')}<div class="sp"></div><button class="sec" id="ai-x">Chiudi</button>`);
  m.$('#ai-x').onclick = m.close; m.$$('[data-go]').forEach(b => b.onclick = () => { m.close(); N.vai(b.dataset.go, true); });
});

// ---------------- 9. il PDF non si legge: invio della sola struttura (lettere e cifre mascherate)
export const strutturaTesto = t => String(t || '').split(/\r?\n/).filter(l => l.trim()).slice(0, 40).map(l => l.replace(/[A-Za-zÀ-ÿ]+/g, w => w.length > 2 && /^(Entrata|Uscita|Dal|al|Badge|Data|Giorno|Ora|Tot|gg|Causale|Descrizione|Ferie|Assenza|Mar|Mer|Gio|Ven|Sab|Dom|Lun)$/i.test(w) ? w : 'a'.repeat(Math.min(w.length, 8))).replace(/\d/g, '9')).join('\n');
export function offriSegnalazione(box, testo) {
  const b = document.createElement('button'); b.className = 'sec'; b.style.marginTop = '8px'; b.textContent = '📨 Invia la struttura del PDF (senza dati personali)';
  b.onclick = () => { location.href = `mailto:${EMAIL}?subject=${encodeURIComponent('Agenda ATA web ' + VERSIONE + ' - PDF non letto')}&body=${encodeURIComponent('Struttura del file (lettere e cifre sostituite, nessun dato personale):\n\n' + strutturaTesto(testo))}`; };
  box.appendChild(b);
}

// ---------------- da terza a prima fascia (graduatoria ATA 24 mesi): servono 24 mesi, cioè 23 mesi e 16 giorni di servizio statale
export const GIORNI_PRIMA_FASCIA = 23 * 30 + 16;
export function primaFascia(p = S.p) {
  const od = oggi(), g = CT.carica(p.contratti).filter(c => c.statale && c.profilo === 'stesso').reduce((s, c) => s + CT.giorni(c, od), 0);
  const manca = Math.max(0, GIORNI_PRIMA_FASCIA - g), prevista = new Date(od.getFullYear(), od.getMonth(), od.getDate() + manca, 12);
  return { g, manca, prevista, ok: manca === 0, perc: Math.min(100, Math.round(g / GIORNI_PRIMA_FASCIA * 100)) };
}
const mg = d => `${Math.floor(d / 30)} ${Math.floor(d / 30) === 1 ? 'mese' : 'mesi'} e ${d % 30} ${d % 30 === 1 ? 'giorno' : 'giorni'}`;
export function cardPrimaFascia(p = S.p) {
  const r = primaFascia(p);
  return `<div class="card"><h2>🎯 Verso la prima fascia (24 mesi)</h2>
    <div style="height:14px;background:var(--bd);border-radius:7px;overflow:hidden;margin:8px 0"><i style="display:block;height:100%;width:${r.perc}%;background:var(--pr,#7c5cff)"></i></div>
    ${r.ok ? '<div class="ok"><b>Hai raggiunto i requisiti di servizio</b> (23 mesi e 16 giorni): puoi presentare domanda nel prossimo bando delle graduatorie 24 mesi.</div>'
      : `<div>Servizio contato: <b>${mg(r.g)}</b>. Mancano <b>${mg(r.manca)}</b>${r.g ? ` · se continui senza interruzioni li raggiungi il <b>${fmtData(r.prevista)}</b>` : ''}.</div>`}
    <div class="mu sm">Conta il servizio statale con “Stesso profilo” inserito in Contratti (compreso quello in corso). Calcolo indicativo: valgono le regole del bando.</div>
    <button class="sec" data-a="vai" data-v="contratti" data-push="1" style="margin-top:8px">Apri i contratti</button></div>`;
}
export const cardPrimaFasciaHome = () => { const p = S.p; if ((p.posizione || (p.determinato ? 'terza' : 'ruolo')) !== 'terza') return ''; const r = primaFascia(p); return `<div class="card click" data-a="vai" data-v="contratti" data-push="1"><div class="mu">🎯 Verso la prima fascia</div><b>${r.ok ? 'Requisiti raggiunti: 24 mesi' : 'Mancano ' + mg(r.manca)}</b><div class="mu sm">${r.perc}% di 23 mesi e 16 giorni</div></div>`; };
