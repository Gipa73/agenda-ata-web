// Archivio locale della segreteria: tutto resta nel browser di questo computer (nessun invio di dati).
import { uid } from '../../web/js/util.js';
import { impostaExtra } from '../../web/js/festivi.js';

const CHIAVE = 'segreteria_ata_v1';
export const PROFILI = ['Collaboratore Scolastico', 'Operatore Scolastico', 'Assistente Amministrativo', 'Assistente Tecnico', 'Cuoco', 'Infermiere', 'Guardarobiere', 'Addetto azienda agraria', 'DSGA / Funzionario EQ'];
/** Fascia del compenso orario per le ore aggiuntive. */
export const fascia = profilo => /collaboratore|operatore/i.test(profilo) ? 'cs' : /dsga|funzionario/i.test(profilo) ? 'dsga' : 'ass';

export const impostazioniVuote = () => ({
  scuola: '', dsga: '', patrono: '', festeLocali: '',
  tariffe: { cs: 13.75, ass: 15.95, dsga: 20.35 },
  mancantiDebito: true, maxGiorno: 9, scadPbrevi: 2, mappa: {}
});
export const dipendenteVuoto = () => ({
  id: uid(), cognome: '', nome: '', profilo: PROFILI[0], plesso: '', tipoOrario: 'pieno', ore: 36, giorni: 5,
  giorniLav: '1,2,3,4,5', oreGiorno: '', saldoIniziale: 0, saldoAl: '', note: '', attivo: true
});

export const S = { imp: impostazioniVuote(), dip: [], g: {}, mov: {}, log: [] };

export function carica() {
  try {
    const o = JSON.parse(localStorage.getItem(CHIAVE) || 'null');
    if (o) { Object.assign(S, o); S.imp = { ...impostazioniVuote(), ...o.imp, tariffe: { ...impostazioniVuote().tariffe, ...(o.imp && o.imp.tariffe) } }; }
  } catch (e) { }
  applicaFeste();
}
export function salva() {
  try { localStorage.setItem(CHIAVE, JSON.stringify(S)); return true; }
  catch (e) { alert('Spazio del browser esaurito: fai un backup ed elimina i dati dei periodi vecchi.'); return false; }
}
export const occupato = () => { try { return (localStorage.getItem(CHIAVE) || '').length; } catch (e) { return 0; } };

/** Santo Patrono (gg/mm) e altre feste locali "gg/mm/aaaa Nome" o "gg/mm Nome", una per riga. */
export function applicaFeste() {
  const l = [], p2 = n => String(n).padStart(2, '0');
  const pt = /^(\d{1,2})\/(\d{1,2})$/.exec(String(S.imp.patrono || '').trim());
  if (pt) l.push(['*' + (+pt[2]) + '-' + (+pt[1]), 'Santo Patrono']);
  for (const r of String(S.imp.festeLocali || '').split(/\r?\n/)) {
    const m = /^\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s*(.*)$/.exec(r); if (!m) continue;
    l.push([m[3] ? `${m[3]}-${p2(m[2])}-${p2(m[1])}` : '*' + (+m[2]) + '-' + (+m[1]), m[4].trim() || 'Festa locale']);
  }
  impostaExtra(l);
}

export const dip = id => S.dip.find(d => d.id === id);
export const giornate = id => (S.g[id] = S.g[id] || {});
export const movimenti = id => (S.mov[id] = S.mov[id] || []);
export const nomeDi = d => d ? `${d.cognome} ${d.nome}`.trim() || 'Senza nome' : '—';
export const ordinati = (soloAttivi = true) => S.dip.filter(d => !soloAttivi || d.attivo !== false).sort((a, b) => nomeDi(a).localeCompare(nomeDi(b), 'it'));

/** Unisce le giornate importate: quelle nelle stesse date vengono sostituite. Registra il periodo coperto dal file. */
export function importa(id, lista, info) {
  const m = giornate(id);
  for (const g of lista) m[g.data] = g;
  const date = lista.map(g => g.data).sort();
  // come il portale: il periodo coperto inizia dal primo giorno con dati (i giorni iniziali vuoti, es. prima della presa di servizio, non contano)
  const p0 = info.periodo && info.periodo[0], dal = p0 && p0 > date[0] ? p0 : date[0], al = (info.periodo && info.periodo[1]) || date[date.length - 1];
  S.log.push({ id: uid(), dip: id, file: info.file, dal, al, n: lista.length, quando: new Date().toISOString(), confronto: info.confronto || [] });
  salva();
}
/** Periodi coperti dai PDF importati per un dipendente (servono a riconoscere i giorni senza dati). */
export const coperti = id => S.log.filter(x => x.dip === id && x.dal && x.al).map(x => [x.dal, x.al]);

export function eliminaDipendente(id) {
  S.dip = S.dip.filter(d => d.id !== id); delete S.g[id]; delete S.mov[id]; S.log = S.log.filter(x => x.dip !== id); salva();
}
export const esporta = () => JSON.stringify({ segreteriaAta: 1, salvato: new Date().toISOString(), ...S });
export function ripristina(testo) {
  const o = JSON.parse(testo);
  if (!o || o.segreteriaAta !== 1 || !Array.isArray(o.dip)) throw new Error('Non è un backup della Segreteria');
  S.imp = { ...impostazioniVuote(), ...o.imp }; S.dip = o.dip; S.g = o.g || {}; S.mov = o.mov || {}; S.log = o.log || [];
  applicaFeste(); salva();
}
export function azzera() { S.imp = impostazioniVuote(); S.dip = []; S.g = {}; S.mov = {}; S.log = []; applicaFeste(); salva(); }
