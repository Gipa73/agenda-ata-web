// Sincronizzazione facoltativa tra dispositivi: i dati sono cifrati (AES-256-GCM) con una password che resta solo a te.
// Sul cloud (Firestore) finisce solo testo cifrato, in un documento il cui nome è l'impronta del tuo codice di sincronizzazione.
import { cifra, decifra } from './crypto.js';

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const idDocumento = async codice => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ata-sync-v1:' + String(codice).trim().toUpperCase())));
export const nuovoCodice = () => { const a = crypto.getRandomValues(new Uint8Array(10)), A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return [...a].map(x => A[x % A.length]).join('').replace(/(.{5})(.{5})/, '$1-$2'); };
export const attiva = cfg => !!(cfg && cfg.apiKey && cfg.projectId);

async function accedi(cfg, f) {
  const r = await f(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(cfg.apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) });
  if (!r.ok) throw new Error('accesso al servizio non riuscito (' + r.status + ')');
  return (await r.json()).idToken;
}
const url = (cfg, id) => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/sync/${id}`;

/** Invia (sostituisce) la copia cifrata nel cloud. */
export async function invia(cfg, codice, password, testo, f = fetch) {
  if (!attiva(cfg)) throw new Error('sincronizzazione non attiva');
  const tok = await accedi(cfg, f), dati = await cifra(testo, password);
  if (dati.length > 900000) throw new Error('dati troppo grandi per la sincronizzazione');
  const r = await f(url(cfg, await idDocumento(codice)) + '?updateMask.fieldPaths=dati&updateMask.fieldPaths=agg', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify({ fields: { dati: { stringValue: dati }, agg: { integerValue: String(Date.now()) } } })
  });
  if (!r.ok) throw new Error('invio non riuscito (' + r.status + ')');
  return Date.now();
}
/** Scarica e decifra: restituisce { testo, agg } oppure null se non c'è nulla; lancia 'ERRATA' se la password non è giusta. */
export async function ricevi(cfg, codice, password, f = fetch) {
  if (!attiva(cfg)) throw new Error('sincronizzazione non attiva');
  const tok = await accedi(cfg, f);
  const r = await f(url(cfg, await idDocumento(codice)), { headers: { Authorization: 'Bearer ' + tok } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('lettura non riuscita (' + r.status + ')');
  const o = await r.json(), dati = o.fields && o.fields.dati && o.fields.dati.stringValue;
  if (!dati) return null;
  const testo = await decifra(dati, password);
  if (testo === null) { const e = new Error('Password errata'); e.codice = 'ERRATA'; throw e; }
  return { testo, agg: Number(o.fields.agg && o.fields.agg.integerValue) || 0 };
}
