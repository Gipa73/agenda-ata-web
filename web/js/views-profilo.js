import { S, setP, importaGiornate, resetGiornate, salvaE, salvaP } from './store.js';
import { iso, oggi, parseNum, nt, hms, dec, pad, GG } from './util.js';
import { profiloVuoto, labelTipo, TIPI } from './model.js';
import { cardSync, applicaCalendario } from './v3.js';
import { h, on, opts, val, chk, modal, toast, conferma, chiediPassword, scarica, apri, applicaTema, TEMI, dialogo } from './ui.js';
import { N } from './nav.js';
import { cardAltro, offriSegnalazione, cardPrimaFascia } from './v32.js';
import * as C from './calc.js';
import * as IM from './importer.js';
import { cifra } from './crypto.js';
import { caricaPdfjs } from './pdfjs.js';
import { testoDaPdfScansionato, testoDaImmagine } from './ocr.js';
import { VERSIONE, EMAIL, COPYRIGHT, TESTO_PRIVACY, statAttive, STAT } from './config.js';

const RUOLI = ['Collaboratore Scolastico', 'Assistente Amministrativo', 'Assistente Tecnico', 'Cuoco', 'Guardarobiere', 'Infermiere', 'Addetto Azienda Agraria', 'Altro'];
const hv = x => h(x ?? '');
const campo = (id, et, v, extra = '') => `<label for="${id}">${et}</label><input id="${id}" value="${hv(v)}" ${extra}>`;
const num = (id, et, v) => campo(id, et, v === '' ? '' : String(v).replace('.', ','), 'inputmode="decimal"');
const sw = (id, et, v) => `<label class="ck"><input type="checkbox" id="${id}"${v ? ' checked' : ''}>${et}</label>`;
const gset = s => new Set(String(s || '').split(',').map(x => parseInt(x)).filter(x => x > 0));

// Modelli di partenza: compilano solo i campi del Profilo, da verificare con la propria segreteria.
const MODELLI = [
  { k: 'pieno5', t: 'Tempo pieno · 36 ore su 5 giorni', tipo: 'pieno', ore: 36, giorni: 5, det: false },
  { k: 'pieno6', t: 'Tempo pieno · 36 ore su 6 giorni', tipo: 'pieno', ore: 36, giorni: 6, det: false },
  { k: 'oriz18', t: 'Part-time orizzontale · 18 ore su 5 giorni', tipo: 'orizz', ore: 18, giorni: 5, det: false },
  { k: 'vert18', t: 'Part-time verticale · 18 ore (lun, mer, ven)', tipo: 'vert', ore: 18, giorni: 5, gl: [1, 3, 5], det: false },
  { k: 'vert24', t: 'Part-time verticale · 24 ore (4 giorni)', tipo: 'vert', ore: 24, giorni: 5, gl: [1, 2, 4, 5], det: false },
  { k: 'supp36', t: 'Supplente a tempo determinato · 36 ore su 5 giorni', tipo: 'pieno', ore: 36, giorni: 5, det: true }
];
document.addEventListener('change', e => {
  if (!e.target || e.target.id !== 'f-modello') return;
  const m = MODELLI.find(x => x.k === e.target.value); if (!m) return;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set('f-tipo', m.tipo); set('f-ore', m.ore); set('f-giorni', m.giorni);
  const pos = document.getElementById('f-pos'); if (pos && m.det && pos.value === 'ruolo') { pos.value = 'terza'; pos.dispatchEvent(new Event('change', { bubbles: true })); }
  if (m.gl) document.querySelectorAll('.f-gl').forEach(c => { c.checked = m.gl.includes(+c.value); });
  document.getElementById('f-tipo') && document.getElementById('f-tipo').dispatchEvent(new Event('change', { bubbles: true }));
  toast('Campi compilati: controllali e premi Salva');
});
export function profilo(primo = false) {
  const p = S.p, pos = p.posizione || (p.determinato ? 'terza' : 'ruolo'), gl = gset(p.giorniLav), gr = gset(p.giorniRientro), og = String(p.oreGiorno || '').split(',');
  return `
  ${primo ? `<h1>👋 Il tuo profilo</h1><div class="card"><h2>📲 Hai già l’app Android?</h2><p class="mu sm">Nell’app Android: Profilo → Importa → “Crea backup”, lascia spuntato “Backup completo” e invia il file a questo telefono (mail, Drive, AirDrop…). Qui scegli il file: ritrovi profilo, turni, appuntamenti, contratti, attestati e timbrature.</p><input type="file" id="i-file" style="padding:8px"><div id="i-esito" class="mu sm"></div></div><p class="mu">Oppure inserisci pochi dati: puoi cambiarli quando vuoi.</p>` : '<h1>⚙️ Profilo</h1>'}
  <div class="card"><h2>Anagrafica</h2>
    ${campo('f-nome', 'Nome', p.nome, 'autocomplete="given-name"')}${campo('f-cognome', 'Cognome', p.cognome, 'autocomplete="family-name"')}
    <label>Profilo professionale</label><select id="f-ruolo">${opts(RUOLI.map(x => [x, x]), p.ruolo)}</select>
    ${campo('f-scuola', 'Scuola', p.scuola)}${campo('f-plesso', 'Plesso (facoltativo)', p.plesso)}${campo('f-patrono', 'Santo Patrono: giorno/mese (facoltativo, es. 04/04)', p.patrono || '')}
    ${primo ? '' : campo('f-email', 'E-mail della segreteria (per inviare il cartellino)', p.emailSegreteria, 'type="email" inputmode="email"')}</div>
  <div class="card"><h2>Orario di lavoro</h2>
    <label>Modello di contratto (compila i campi sotto, poi puoi modificarli)</label><select id="f-modello" data-a="">${opts([['', 'Scegli un modello…'], ...MODELLI.map(m => [m.k, m.t])], '')}</select>
    <label>Tipo di orario</label><select id="f-tipo">${opts([['pieno', 'Tempo pieno'], ['orizz', 'Part-time orizzontale'], ['vert', 'Part-time verticale'], ['pers', 'Personalizzato']], p.tipoOrario)}</select>
    ${num('f-ore', 'Ore settimanali', p.ore)}
    <label>Giorni di lavoro in settimana (tempo pieno / orizzontale)</label><select id="f-giorni">${opts([[5, '5 giorni (settimana corta)'], [6, '6 giorni']], p.giorni)}</select>
    <label>Giorni lavorati (part-time verticale)</label><div class="chips">${[1, 2, 3, 4, 5, 6].map(i => `<label><input type="checkbox" class="f-gl" value="${i}"${gl.has(i) ? ' checked' : ''}>${GG[i - 1]}</label>`).join('')}</div><div class="sp"></div>
    <label>Ore per giorno (personalizzato, da lunedì a sabato)</label><div class="chips">${[0, 1, 2, 3, 4, 5].map(i => `<input class="f-og" style="width:64px" inputmode="decimal" placeholder="${GG[i]}" value="${hv(og[i] || '')}">`).join('')}</div></div>
  <div class="card"><h2>Ferie e contratto</h2>
    ${sw('f-meno3', 'Meno di 3 anni di servizio (30 giorni di ferie invece di 32)', p.menoDi3Anni)}
    <label>La tua posizione</label><select id="f-pos">${opts([['ruolo', 'Di ruolo (tempo indeterminato)'], ['prima', 'Supplente · prima fascia (graduatoria 24 mesi)'], ['terza', 'Supplente · terza fascia']], pos)}</select>
    <div id="blk-contr" style="${pos === 'ruolo' ? 'display:none' : ''}">
    ${campo('f-inizioc', 'Inizio contratto (gg/mm/aaaa)', p.inizioContratto, 'inputmode="text" data-dt maxlength="10" placeholder="15/09/2026"')}
    <label>Scadenza del contratto</label><select id="f-scadc">${opts([['30giu', '30 giugno'], ['31ago', '31 agosto'], ['altra', 'Altra data']], p.scadenzaContratto)}</select>
    ${campo('f-finec', 'Fine contratto, se altra data (gg/mm/aaaa)', p.fineContratto, 'inputmode="text" data-dt maxlength="10" placeholder="30/06/2027"')}
    </div>
    <div id="blk-terza" style="${pos === 'terza' ? '' : 'display:none'}">${cardPrimaFascia(p)}</div>
    ${num('f-ferieman', 'Ferie spettanti manuali (vuoto = calcolo automatico)', p.ferieManuali >= 0 ? p.ferieManuali : '')}
    ${num('f-festsopp', 'Giorni di festività soppresse (CCNL: 4)', p.festSoppresse)}</div>
  <div class="card"><h2>Residui dell’anno precedente</h2>
    ${num('f-residue', 'Ferie residue anno precedente (giorni, mostrati come +N)', p.residue)}
    ${num('f-oreres', 'Ore residue anno precedente (banca ore, es. 12,5)', p.oreResidue || '')}
    ${campo('f-scadres', 'Scadenza ferie residue (gg/mm)', p.scadResidue)}
    ${num('f-bancamesi', 'Validità dei crediti orari in mesi (0 = senza scadenza)', p.bancaMesi)}</div>
  ${primo ? '' : `
  <div class="card"><h2>Permessi e familiari</h2>
    ${num('f-permmax', 'Permessi personali retribuiti (giorni all’anno scolastico)', p.permMax)}
    ${sw('f-104', 'Permessi L. 104', p.f104)}${sw('f-cong', 'Congedo parentale (figli fino a 14 anni)', p.cong)}${num('f-congmax', 'Giorni di congedo per figlio', p.congMax)}
    ${campo('f-figli', 'Figli (nomi separati da virgola)', p.figli)}</div>
  <div class="card"><h2>Avvisi nell’app</h2><p class="mu sm">Su iPhone un sito installato non può inviare notifiche ad app chiusa: gli avvisi compaiono in Home quando apri l’app.</p>
    ${sw('f-rem', 'Mostra gli avvisi di ingresso e uscita', p.rem)}
    <div class="grid2"><div><label>Ingresso</label><input id="f-remin" type="text" data-tm maxlength="8" placeholder="hh:mm:ss" autocomplete="off" value="${hv(p.remIn)}"></div><div><label>Uscita</label><input id="f-remout" type="text" data-tm maxlength="8" placeholder="hh:mm:ss" autocomplete="off" value="${hv(p.remOut)}"></div></div>
    <label>Giorni con rientro pomeridiano</label><div class="chips">${[1, 2, 3, 4, 5].map(i => `<label><input type="checkbox" class="f-gr" value="${i}"${gr.has(i) ? ' checked' : ''}>${GG[i - 1]}</label>`).join('')}</div><div class="sp"></div>
    <div class="grid2"><div><label>Rientro</label><input id="f-rin" type="text" data-tm maxlength="8" placeholder="hh:mm:ss" autocomplete="off" value="${hv(p.rientroIn)}"></div><div><label>Uscita finale</label><input id="f-rout" type="text" data-tm maxlength="8" placeholder="hh:mm:ss" autocomplete="off" value="${hv(p.rientroOut)}"></div></div></div>
  <div class="card"><h2>Aspetto</h2><label>Colori</label><input type="hidden" id="f-tema" value="${p.tema || 'viola'}"><div class="dots">${Object.entries(TEMI).map(([x, t]) => `<button type="button" class="${(p.tema || 'viola') === x ? 'on' : ''}" style="--c:${t[0]}" data-pick="f-tema" data-v="${x}" aria-label="${x}"></button>`).join('')}</div>
    <label>Modalità</label><input type="hidden" id="f-modo" value="${p.modoScuro || 'auto'}"><div class="chips">${[['auto', 'Automatico'], ['chiaro', 'Chiaro'], ['scuro', 'Scuro']].map(([k, t]) => `<label class="${(p.modoScuro || 'auto') === k ? 'sel' : ''}" data-pick="f-modo" data-v="${k}">${t}</label>`).join('')}</div></div>`}
  ${primo ? '' : cardAltro()}
  <button class="cta" data-a="salvaProfilo" data-primo="${primo ? 1 : 0}">${primo ? 'Inizia' : 'Salva'}</button>
  ${primo ? '' : `<div class="sp"></div><div class="card"><h2>Strumenti</h2><div class="lista">
    <div class="click" data-a="vai" data-v="turni" data-push="1"><span>🗓️ Turni di lavoro</span><b>›</b></div>
    <div class="click" data-a="vai" data-v="appuntamenti" data-push="1"><span>📌 Appuntamenti</span><b>›</b></div>
    <div class="click" data-a="vai" data-v="attestati" data-push="1"><span>🎓 Attestati e formazione</span><b>›</b></div>
    <div class="click" data-a="vai" data-v="contratti" data-push="1"><span>🏅 Contratti e punteggio</span><b>›</b></div>
    <div class="click" data-a="vai" data-v="import" data-push="1"><span>📂 Importa timbrature e backup</span><b>›</b></div>
    <div class="click" data-a="vai" data-v="info" data-push="1"><span>ℹ️ Informazioni</span><b>›</b></div></div></div>`}`;
}
on('salvaProfilo', el => {
  const primo = el.dataset.primo === '1', n = (id, d) => { const v = parseNum(val(id)); return v == null ? d : v; };
  if (primo && !val('f-nome').trim()) { toast('Inserisci almeno il nome'); return; }
  const patch = {
    patrono: val('f-patrono').trim(), nome: val('f-nome').trim(), cognome: val('f-cognome').trim(), ruolo: val('f-ruolo'), scuola: val('f-scuola').trim(), plesso: val('f-plesso').trim(),
    tipoOrario: val('f-tipo'), ore: Math.max(1, n('f-ore', 36)), giorni: +val('f-giorni') || 5,
    giorniLav: [...document.querySelectorAll('.f-gl:checked')].map(x => x.value).join(',') || '1,2,3,4,5',
    oreGiorno: [...document.querySelectorAll('.f-og')].map(x => x.value.trim().replace(',', '.')).join(','),
    menoDi3Anni: chk('f-meno3'), posizione: val('f-pos'), determinato: val('f-pos') !== 'ruolo', inizioContratto: val('f-pos') === 'ruolo' ? '' : val('f-inizioc').trim(), scadenzaContratto: val('f-scadc'), fineContratto: val('f-pos') === 'ruolo' ? '' : val('f-finec').trim(),
    ferieManuali: val('f-ferieman').trim() === '' ? -1 : Math.max(0, n('f-ferieman', -1)), festSoppresse: Math.max(0, Math.round(n('f-festsopp', 4))),
    residue: Math.max(0, Math.round(n('f-residue', 0))), oreResidue: n('f-oreres', 0), scadResidue: val('f-scadres').trim() || '30/04', bancaMesi: Math.max(0, Math.round(n('f-bancamesi', 0)))
  };
  if (!primo) Object.assign(patch, {
    emailSegreteria: val('f-email').trim(), fam: false, permMax: n('f-permmax', 3), f104: chk('f-104'), cong: chk('f-cong'), congMax: n('f-congmax', 10),
    figli: val('f-figli').trim(), rem: chk('f-rem'), remIn: nt(val('f-remin')) || '07:30:00', remOut: nt(val('f-remout')) || '14:00:00',
    giorniRientro: [...document.querySelectorAll('.f-gr:checked')].map(x => x.value).join(','), rientroIn: nt(val('f-rin')) || '14:30:00', rientroOut: nt(val('f-rout')) || '17:00:00',
    tema: val('f-tema'), modoScuro: val('f-modo')
  });
  setP(patch); applicaCalendario(); applicaTema(S.p); toast('Profilo salvato'); N.render();
});

// ---------------- importa e backup
let pend = null;
export function importa() {
  return `
  <button class="link back" data-a="indietro">‹ Indietro</button><h1>📂 Importa e backup</h1>
  <div class="card"><h2>Importa timbrature</h2>
    <p class="mu sm">Scegli il PDF “Cronologia timbrature” del portale presenze (va bene anche una scansione o una foto/screenshot), un file CSV/TXT oppure un backup (.json o .ata). Le note già scritte restano.</p>
    <input type="file" id="i-file" style="padding:8px">
    <div id="i-esito" class="mu"></div></div>
  ${cardSync()}
  <div class="card"><h2>Crea un backup</h2>
    <p class="mu sm">Il backup contiene le tue timbrature e assenze. Proteggilo con una password: senza, chiunque abbia il file può leggerlo. Se dimentichi la password non si può recuperare.</p>
    ${sw('b-tutto', 'Includi profilo, turni, appuntamenti, contratti e attestati (solo per questa app)', true)}
    <label for="b-pw">Password (facoltativa, almeno 6 caratteri)</label><input type="password" id="b-pw" autocomplete="new-password">
    <button data-a="backup">💾 Crea backup</button></div>
  <div class="card"><h2>Cancella</h2><button class="del" data-a="resetE">Cancella tutte le timbrature</button><div class="sp"></div><button class="del" data-a="resetTutto">Cancella tutti i dati dell’app</button></div>`;
}
export async function leggiScelto(file, password = null) {
  const esito = document.getElementById('i-esito');
  esito.textContent = 'Lettura del file…';
  try {
    const pdfjs = (new Uint8Array(await file.slice(0, 4).arrayBuffer())).join(',') === '37,80,68,70' ? await caricaPdfjs() : null;
    const prog = (testo, f) => { esito.textContent = f == null ? testo : `${testo} ${Math.round(f * 100)}%`; };
    const ocr = {
      pdf: buf => { esito.textContent = 'È una scansione: la leggo con il riconoscimento del testo (può richiedere qualche istante)…'; return testoDaPdfScansionato(buf, prog); },
      img: f => testoDaImmagine(f, prog)
    };
    const r = await IM.leggiFile(file, { attesi: d => C.attesi(S.p, d), pdfjs, password, ocr, mappa: S.p.mappaCausali || {} });
    const completo = r.testo ? IM.backupCompleto(r.testo) : null;
    if (!r.giornate.length && !completo) { esito.textContent = r.avvisi[0] || 'Non ho trovato giornate nel file: serve il PDF del portale presenze (anche scansionato), una foto/screenshot oppure righe con data e orari.'; if (r.testo) offriSegnalazione(esito, r.testo); return; }
    esito.textContent = '';
    mostraAnteprima(r, completo);
  } catch (e) {
    if (e && e.codice) {
      const pw = await chiediPassword('Backup protetto', e.codice === 'ERRATA' ? 'Password errata: riprova.' : 'Questo backup è protetto: inserisci la password.', 'Apri');
      if (pw) return leggiScelto(file, pw);
      esito.textContent = ''; return;
    }
    console.warn('import', e); esito.textContent = 'Non sono riuscito a leggere il file (' + ((e && e.message) || e) + ').';
  }
}
function mostraAnteprima(r, completo) {
  const g = r.giornate, giorni = g.map(x => x.data).sort();
  const cambi = g.filter(x => S.m[x.data] && S.m[x.data].tipo !== x.tipo);
  const sconosc = r.sconosciute || [];
  const optTipi = (sel = 'ASSENZA') => Object.entries(TIPI).filter(([k]) => k !== 'PRESENZA' && k !== 'FESTIVO').map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${h(v)}</option>`).join('');
  const m = modal(`<h2>Importare ${g.length} giornate?</h2>
    <p class="mu">${g.length ? `Dal ${giorni[0].split('-').reverse().join('/')} al ${giorni[giorni.length - 1].split('-').reverse().join('/')}.` : ''} Le giornate già presenti negli stessi giorni vengono aggiornate, anche nella causale (vale quella del portale); le note restano.</p>
    ${sconosc.length ? `<div class="card"><b>❓ Causali nuove del portale</b><div class="mu sm">Dimmi di che tipo sono: la prossima volta le riconosco da sola.</div>${sconosc.map((c, i) => `<div class="sm" style="margin-top:6px">«${h(c.descr)}» (${c.date.length} gg)</div><select data-sc="${i}">${optTipi()}</select>`).join('')}</div>` : ''}
    ${cambi.length ? `<div class="card"><b>🔄 Causale diversa da quella inserita</b><div class="mu sm">Togli la spunta per tenere la tua.</div>${cambi.map(x => `<label class="ck"><input type="checkbox" data-cd="${x.data}" checked>${x.data.split('-').reverse().slice(0, 2).join('/')}: ${h(labelTipo(S.m[x.data].tipo))} → ${h(labelTipo(x.tipo))}</label>`).join('')}</div>` : ''}
    ${r.confronto.map(c => `<div class="sm">${h(c)}</div>`).join('')}
    ${r.avvisi.length ? `<div class="mu sm" style="margin-top:6px">${r.avvisi.slice(0, 6).map(a => '⚠️ ' + h(a)).join('<br>')}</div>` : ''}
    ${completo ? '<label class="ck"><input type="checkbox" id="i-prof" checked>Ripristina anche profilo, turni, appuntamenti, contratti e attestati</label>' : ''}
    <div class="sp"></div><button id="i-ok">Importa</button><div class="sp"></div><button class="sec" id="i-no">Annulla</button>`);
  m.$('#i-no').onclick = m.close;
  m.$('#i-ok').onclick = () => {
    if (completo && m.$('#i-prof') && m.$('#i-prof').checked) {
      const { idInstallazione, consensoStatistiche, ultimoPing, primoAvvio, ...resto } = completo.profilo;
      setP(resto);
    }
    const mappa = { ...(S.p.mappaCausali || {}) };
    sconosc.forEach((c, i) => { const t = m.$(`[data-sc="${i}"]`).value; mappa[IM.chiaveCausale(c.descr)] = t; c.date.forEach(d => { const x = g.find(y => y.data === d); if (x) x.tipo = t; }); });
    if (sconosc.length) setP({ mappaCausali: mappa });
    const tieni = new Set([...m.el.querySelectorAll('[data-cd]')].filter(i => !i.checked).map(i => i.dataset.cd));
    const da = g.filter(x => !tieni.has(x.data));
    importaGiornate(da); m.close(); toast(`Importate ${da.length} giornate`); applicaTema(S.p); N.render();
  };
}
on('backup', async () => {
  const pw = val('b-pw');
  if (pw && pw.length < 6) { toast('La password deve avere almeno 6 caratteri'); return; }
  const g = Object.values(S.m).sort((a, b) => a.data.localeCompare(b.data));
  const { idInstallazione, consensoStatistiche, ultimoPing, ...profilo } = S.p;
  const testo = chk('b-tutto') ? JSON.stringify({ ata: 2, versione: VERSIONE, profilo, giornate: g }) : JSON.stringify(g);
  const dt = iso(oggi());
  const nome = pw ? `ata_backup_${dt}.ata` : `ata_backup_${dt}.json`, dati = pw ? await cifra(testo, pw) : testo, mime = pw ? 'application/octet-stream' : 'application/json';
  // il passaggio finale richiede un tocco dell'utente (su iPhone la condivisione dopo un calcolo lungo viene rifiutata)
  const m = modal(`<h2>✅ Backup pronto</h2><p class="mu">${g.length} giornate${chk('b-tutto') ? ' più profilo e impostazioni' : ''}${pw ? ', protetto da password' : ' (senza password)'}.</p>
    <button id="bk-s">📤 Salva in File / Condividi</button><div class="sp"></div><button class="sec" id="bk-d">⬇️ Scarica il file</button><div class="sp"></div><button class="sec" id="bk-x">Chiudi</button>`);
  const file = () => new File([dati], nome, { type: mime });
  m.$('#bk-s').onclick = async () => { try { if (navigator.canShare && navigator.canShare({ files: [file()] })) await navigator.share({ files: [file()], title: nome }); else scarica(nome, dati, mime); } catch (e) { if (!e || e.name !== 'AbortError') scarica(nome, dati, mime); } };
  m.$('#bk-d').onclick = () => { const b = new Blob([dati], { type: mime }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); };
  m.$('#bk-x').onclick = m.close;
});
on('resetE', async () => { if (await conferma('Cancellare le timbrature?', 'Verranno cancellate tutte le giornate registrate. Il profilo resta. Non si può annullare.', 'Cancella')) { resetGiornate(); toast('Timbrature cancellate'); N.render(); } });
on('resetTutto', async () => {
  if (await conferma('Cancellare tutto?', 'Verranno cancellati profilo, timbrature, turni, appuntamenti e contratti. Non si può annullare.', 'Cancella tutto')) {
    const mantieni = { idInstallazione: S.p.idInstallazione, consensoStatistiche: S.p.consensoStatistiche };
    S.m = {}; salvaE(); S.p = { ...profiloVuoto(), ...mantieni, primoAvvio: iso(oggi()) }; salvaP(); location.reload();
  }
});
document.addEventListener('change', e => { if (e.target && e.target.id === 'i-file' && e.target.files[0]) { leggiScelto(e.target.files[0]); e.target.value = ''; } });

// ---------------- informazioni
export function info() {
  return `
  <button class="link back" data-a="indietro">‹ Indietro</button><h1>ℹ️ Informazioni</h1>
  <div class="card"><h2>Agenda ATA · versione web ${VERSIONE}</h2>
    <p class="mu">${COPYRIGHT}</p>
    <button class="sec" data-a="forzaAgg">🔄 Cerca e forza l’aggiornamento</button><div class="mu sm">Se l’app non passa alla versione nuova: scarica di nuovo tutti i file (i tuoi dati restano).</div>
    <p class="sm">Privacy: tutti i dati (timbrature, profilo, contratti, note) restano solo su questo dispositivo e non vengono inviati a nessun server; vengono condivisi solo quando esporti o invii tu un file. ${h(TESTO_PRIVACY)}</p>
    <p class="sm">Un grazie di cuore ai colleghi dell’IISS Majorana di Termoli per l’aiuto nel testare le prime versioni dell’app.</p>
    <p class="mu sm">Su iPhone i dati sono salvati nel browser: fai ogni tanto un backup (Profilo → Importa e backup). Notifiche a app chiusa, widget e blocco con Face ID non sono disponibili nella versione web: l’app Android li ha.</p></div>
  <div class="card caffe" data-a="caffe"><div style="font-size:30px">☕🍕</div><div><b>Offrimi un caffè o una pizza</b><span class="sm">Agenda ATA è gratuita e lo resterà. Un piccolo gesto la tiene viva.</span></div></div>
  <button class="sec" data-a="segnala">📨 Segnala un problema o un consiglio</button><div class="sp"></div>
  <button class="sec" data-a="guida">📖 Rivedi la guida</button><div class="sp"></div>
  <button class="sec" data-a="aggiorna">🔄 Cerca aggiornamenti</button>`;
}
on('segnala', () => {
  const corpo = encodeURIComponent(`Versione web: ${VERSIONE}\nDispositivo: ${navigator.userAgent}\n\nDescrivi il problema o il consiglio:\n`);
  location.href = `mailto:${EMAIL}?subject=${encodeURIComponent('Agenda ATA web ' + VERSIONE + ' - segnalazione')}&body=${corpo}`;
});
on('indietro', () => N.indietro());

on('forzaAgg', async () => {
  toast('Aggiorno…');
  try { if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); if (window.caches) for (const k of await caches.keys()) await caches.delete(k); } catch (e) { }
  location.href = location.pathname + '?agg=' + Date.now();
});

document.addEventListener('change', e => {
  if (!e.target || e.target.id !== 'f-pos') return;
  const b = document.getElementById('blk-contr'), t = document.getElementById('blk-terza');
  if (b) b.style.display = e.target.value === 'ruolo' ? 'none' : '';
  if (t) t.style.display = e.target.value === 'terza' ? '' : 'none';
});
