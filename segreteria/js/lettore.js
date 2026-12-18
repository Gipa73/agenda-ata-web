// Lettura dei file: usa le stesse librerie locali dell'Agenda (cartella ../web/vendor), tutto sul dispositivo.
import * as IM from '../../web/js/importer.js';

const BASE = new URL('../web/', document.baseURI).href;
const url = p => new URL(p, BASE).href;
const script = src => new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });

export async function caricaPdfjs() {
  if (!window.pdfjsLib) await script(url('vendor/pdf.min.js'));
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = url('vendor/pdf.worker.min.js');
  return window.pdfjsLib;
}
async function creaWorker() {
  if (!window.Tesseract) await script(url('vendor/tess/tesseract.min.js'));
  const w = await window.Tesseract.createWorker('eng', 1, { workerPath: url('vendor/tess/worker.min.js'), corePath: url('vendor/tess/'), langPath: url('vendor/tess/lang'), gzip: true });
  await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
  return w;
}
const LARGHEZZA = 2300;
function livelli(cv, cx) {   // sfondo grigio e ombre diventano bianchi, il testo resta nero
  const id = cx.getImageData(0, 0, cv.width, cv.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = l <= 50 ? 0 : l >= 150 ? 255 : (l - 50) * 2.55; }
  cx.putImageData(id, 0, 0);
}
function canvasDa(w, h) { const cv = document.createElement('canvas'); cv.width = Math.round(w); cv.height = Math.round(h); const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); return [cv, cx]; }

async function ocrPdf(buf, prog) {
  const pdfjs = await caricaPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise;
  if (doc.numPages > IM.LIMITE_PAGINE_PDF) return null;
  prog('Preparo il riconoscimento del testo…');
  const w = await creaWorker();
  try {
    let t = '';
    for (let n = 1; n <= doc.numPages; n++) {
      prog(`Scansione: leggo la pagina ${n} di ${doc.numPages}…`);
      const pg = await doc.getPage(n), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(4, LARGHEZZA / Math.max(v1.width, 1)) });
      const [cv, cx] = canvasDa(vp.width, vp.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise; livelli(cv, cx);
      t += (await w.recognize(cv)).data.text + '\n'; cv.width = cv.height = 0;
    }
    return t;
  } finally { await w.terminate(); }
}
async function ocrImg(file, prog) {
  prog('Leggo l’immagine…');
  const bmp = await createImageBitmap(file), sc = Math.min(3, LARGHEZZA / Math.max(bmp.width, 1));
  const [cv, cx] = canvasDa(Math.max(bmp.width * sc, 1), Math.max(bmp.height * sc, 1));
  cx.drawImage(bmp, 0, 0, cv.width, cv.height); livelli(cv, cx);
  const w = await creaWorker();
  try { return (await w.recognize(cv)).data.text; } finally { await w.terminate(); cv.width = cv.height = 0; }
}

/** Legge un file del portale: restituisce giornate, avvisi, confronto con i totali, causali sconosciute, testo e periodo. */
export async function leggi(file, attesi, mappa, prog = () => { }) {
  const pdfjs = await caricaPdfjs();
  const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
  let testo = '';
  if (b.length > 4 && String.fromCharCode(b[0], b[1], b[2], b[3]) === '%PDF') { try { testo = await IM.testoDaPdf(pdfjs, buf) || ''; } catch (e) { } }
  const r = await IM.leggiFile(file, { attesi, pdfjs, mappa, ocr: { pdf: x => ocrPdf(x, prog), img: f => ocrImg(f, prog) } });
  testo = r.testo || testo;
  const per = /dal\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\s+al\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(testo);
  const p2 = n => String(n).padStart(2, '0');
  const periodo = per ? [`${per[3]}-${p2(per[2])}-${p2(per[1])}`, `${per[6]}-${p2(per[5])}-${p2(per[4])}`] : null;
  return { ...r, testo, periodo };
}

// ---------------- riconoscimento del dipendente nel file
export const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const ETICHETTE = /(?:dipendente|nominativo|cognome\s+e\s+nome|nome\s+e\s+cognome|cognome\s*\/\s*nome|lavoratore|sig\.?\s*(?:ra)?)\s*[:\-]?\s*([A-Za-zÀ-ÖØ-öø-ÿ'’][A-Za-zÀ-ÖØ-öø-ÿ'’ ]{2,60})/i;
const PAROLE_STOP = /\b(matricola|codice|qualifica|profilo|periodo|dal|al|data|sede|scuola|reparto|ruolo|orario)\b.*$/i;

/** Indovina il dipendente: prima cerca nel testo i nomi già in elenco, poi un'etichetta "Dipendente:", poi il nome del file. */
export function indovina(testo, nomeFile, dipendenti) {
  const testa = intestazione(testo);
  const t = ' ' + norm(testo) + ' ', f = ' ' + norm(nomeFile.replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' ')) + ' ';
  for (const d of dipendenti) {
    const c = norm(d.cognome), n = norm(d.nome); if (!c) continue;
    if (t.includes(` ${c} ${n} `) || t.includes(` ${n} ${c} `)) return { id: d.id, come: 'nome trovato nel file' };
  }
  for (const d of dipendenti) {
    const c = norm(d.cognome), n = norm(d.nome); if (!c) continue;
    if (f.includes(` ${c} `) && (!n || f.includes(` ${n} `) || dipendenti.filter(x => norm(x.cognome) === c).length === 1)) return { id: d.id, come: 'dal nome del file' };
  }
  if (testa.cognome) return { id: null, ...testa, come: 'letto nel file: controlla' };
  const m = ETICHETTE.exec(testo);
  if (m) {
    const parti = m[1].replace(PAROLE_STOP, '').trim().split(/\s+/).filter(Boolean).slice(0, 4);
    if (parti.length >= 2) {
      const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
      return { id: null, cognome: parti[0].toUpperCase() === parti[0] ? cap(parti[0]) : cap(parti[0]), nome: parti.slice(1).map(cap).join(' '), come: 'letto nel file: controlla' };
    }
  }
  return { id: null, cognome: '', nome: '', come: '' };
}

/** Intestazione del PDF del portale: riga "Dipendente Data Stampa Periodo…" seguita da "COGNOME NOME gg/mm/aaaa Dal …";
 *  riga "Monte Ore Contratto …" seguita da "36 7h 12' 00'' …" (ore settimanali e giornaliere). */
export function intestazione(testo) {
  const r = String(testo || '').split(/\r?\n/).map(x => x.trim()), out = { cognome: '', nome: '', ore: null, giorni: null };
  const cap = s => s.toLowerCase().replace(/(^|[\s'’])([a-zà-ÿ])/g, (a, b, c) => b + c.toUpperCase());
  for (let i = 0; i < r.length - 1; i++) {
    if (/^dipendente\b/i.test(r[i]) && /data\s+stampa/i.test(r[i])) {
      const n = r[i + 1].split(/\s+\d{1,2}\/\d{1,2}\/\d{4}/)[0].trim().split(/\s+/).filter(Boolean);
      if (n.length >= 2) { out.cognome = cap(n[0]); out.nome = cap(n.slice(1).join(' ')); }
    }
    if (/monte\s+ore\s+contratto/i.test(r[i])) {
      const m = /^(\d+(?:[.,]\d+)?)\s+(\d+)h\s*(\d{1,2})/.exec(r[i + 1]);
      if (m) { const ore = parseFloat(m[1].replace(',', '.')), gg = +m[2] + +m[3] / 60; out.ore = ore; if (gg > 0) { const g = Math.round(ore / gg); if (g === 5 || g === 6) out.giorni = g; } }
    }
  }
  return out;
}
