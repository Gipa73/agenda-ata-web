import { caricaPdfjs } from './pdfjs.js';
import { LIMITE_PAGINE_PDF } from './importer.js';

async function caricaTesseract() {
  if (window.Tesseract) return window.Tesseract;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/tess/tesseract.min.js'; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
  return window.Tesseract;
}
const url = p => new URL(p, document.baseURI).href;
const LARGHEZZA = 2300;

async function creaWorker() {
  const Tesseract = await caricaTesseract();
  const w = await Tesseract.createWorker('eng', 1, { workerPath: url('vendor/tess/worker.min.js'), corePath: url('vendor/tess/'), langPath: url('vendor/tess/lang'), gzip: true });
  await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
  return w;
}
/** Righe a sfondo grigio (come nel portale presenze) e ombre della foto diventano bianche: il testo scuro resta nero e si legge. */
function livelli(cv, cx) {
  const id = cx.getImageData(0, 0, cv.width, cv.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = l <= 50 ? 0 : l >= 150 ? 255 : (l - 50) * 2.55;
  }
  cx.putImageData(id, 0, 0);
}
function canvasDa(larghezza, altezza) {
  const cv = document.createElement('canvas'); cv.width = Math.round(larghezza); cv.height = Math.round(altezza);
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  return [cv, cx];
}

/**
 * Legge il testo di un PDF scansionato: ogni pagina viene disegnata e riconosciuta (OCR, tutto sul dispositivo).
 * onProgresso(testo, frazione 0..1). fermaDopo = espressione: dopo la pagina in cui compare, si smette di leggere.
 */
export async function testoDaPdfScansionato(buf, onProgresso = () => { }, fermaDopo = null) {
  const pdfjs = await caricaPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise;
  if (doc.numPages > LIMITE_PAGINE_PDF) return null;
  onProgresso('Preparo il lettore di testo…', 0.02);
  const worker = await creaWorker();
  try {
    let testo = '';
    for (let n = 1; n <= doc.numPages; n++) {
      onProgresso(`Leggo la pagina ${n} di ${doc.numPages}…`, 0.05 + 0.9 * (n - 1) / doc.numPages);
      const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 }), scala = Math.min(4, LARGHEZZA / Math.max(v1.width, 1));
      const vp = page.getViewport({ scale: scala }), [cv, cx] = canvasDa(vp.width, vp.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      livelli(cv, cx);
      const { data } = await worker.recognize(cv);
      testo += data.text + '\n';
      cv.width = cv.height = 0;
      if (fermaDopo && fermaDopo.test(data.text)) break;
    }
    onProgresso('Fatto', 1);
    return testo;
  } finally { await worker.terminate(); }
}

/** Legge il testo di una foto o di uno screenshot (JPG, PNG). */
export async function testoDaImmagine(file, onProgresso = () => { }) {
  onProgresso('Preparo il lettore di testo…', 0.05);
  const bmp = await createImageBitmap(file);
  const scala = Math.min(3, LARGHEZZA / Math.max(bmp.width, 1)), [cv, cx] = canvasDa(Math.max(bmp.width * scala, 1), Math.max(bmp.height * scala, 1));
  cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  livelli(cv, cx);
  const worker = await creaWorker();
  try {
    onProgresso('Leggo l’immagine…', 0.4);
    const { data } = await worker.recognize(cv);
    onProgresso('Fatto', 1);
    return data.text;
  } finally { await worker.terminate(); cv.width = cv.height = 0; }
}
