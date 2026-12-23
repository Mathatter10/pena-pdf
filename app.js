'use strict';
(() => {
const {
  PDFDocument, rgb, degrees, StandardFonts, LineCapStyle, BlendMode, PDFHexString, PDFString,
  pushGraphicsState, popGraphicsState, setTextRenderingMode, TextRenderingMode,
  PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFNumber, decodePDFRawStream,
} = PDFLib;
let lastMissingFonts = new Set();
const SVGNS = 'http://www.w3.org/2000/svg';
const LH = 1.2;
const RASTER_SCALE = 2.5;

// pdf.js worker: a real Worker over http(s); on file:// load the worker script on the main thread.
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
const workerReady = location.protocol === 'file:'
  ? new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'vendor/pdf.worker.min.js'; sc.onload = res; sc.onerror = rej; document.head.append(sc); })
  : Promise.resolve();

// ---------- tiny DOM helpers ----------
const $ = (q, r = document) => r.querySelector(q);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c);
  return e;
}
function sv(tag, attrs) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  return e;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clone = (o) => JSON.parse(JSON.stringify(o));
let uidc = 1;
const uid = () => 'a' + Date.now().toString(36) + (uidc++).toString(36);

const ICONS = {
  open: '<path d="M3 7h6l2 2h10v10H3z"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  select: '<path d="M5 3l14 8-6 2-3 6z"/>',
  hand: '<path d="M8 13V5a1.5 1.5 0 0 1 3 0v6M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-2-4a1.5 1.5 0 0 1 2.6-1.5L8 14"/>',
  zoomin: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.5-4.5M10.5 7.5v6M7.5 10.5h6"/>',
  zoomout: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.5-4.5M7.5 10.5h6"/>',
  fitw: '<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  fitp: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 9h6v6H9z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.5-4.5"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  edittext: '<path d="M4 6V4h10v2M9 4v12M7 16h4"/><path d="m14 20 1-3 5-5 2 2-5 5z"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  whiteout: '<rect x="3" y="7" width="18" height="10" rx="1.5"/><path d="M7 12h10" stroke-dasharray="2 2"/>',
  sign: '<path d="M3 17c3-6 5-10 7-10s-1 9 1 9 3-5 5-5 1 4 3 4 2-1 2-1"/><path d="M3 21h18"/>',
  highlight: '<path d="m9 15 7-11 4 2.5-7 11z"/><path d="M9 15l-2 3 3 1 1.5-2"/><path d="M3 21h18"/>',
  underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 21h14"/>',
  strike: '<path d="M16 7a4 3 0 0 0-8 .5c0 4 8 2.5 8 6.5a4 3 0 0 1-8 .5M4 12h16"/>',
  note: '<path d="M4 4h16v12l-4 4H4z"/><path d="M16 20v-4h4M8 9h8M8 13h5"/>',
  ink: '<path d="M3 18c4-1 3-8 7-8s2 7 6 6 3-8 5-9"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
  line: '<path d="M5 19 19 5"/>',
  arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
  stamp: '<path d="M9 3h6l-1 7h4l2 6H4l2-6h4z"/><path d="M4 20h16"/>',
  rotl: '<path d="M4 4v5h5"/><path d="M4.5 9A8 8 0 1 1 6 17"/>',
  rotr: '<path d="M20 4v5h-5"/><path d="M19.5 9A8 8 0 1 0 18 17"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  blank: '<path d="M6 3h8l4 4v14H6z"/><path d="M12 10v6M9 13h6"/>',
  merge: '<path d="M4 4h7v9H4zM13 11h7v9h-7z"/><path d="M11 8h4v3"/>',
  dup: '<rect x="8" y="8" width="12" height="13" rx="1"/><path d="M16 8V4H4v13h4"/>',
  extract: '<path d="M6 3h8l4 4v14H6z"/><path d="M12 9v8M9 14l3 3 3-3"/>',
  split: '<path d="M4 3h16v7H4zM4 14h16v7H4z"/><path d="M2 12h3M8 12h3M14 12h3M20 12h2"/>',
  redact: '<rect x="3" y="5" width="18" height="5" fill="currentColor"/><path d="M3 14h18M3 18h12"/>',
  redactsearch: '<rect x="3" y="5" width="11" height="5" fill="currentColor"/><circle cx="16.5" cy="15.5" r="3.5"/><path d="m21 20-2-2M3 15h7"/>',
  watermark: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  header: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M7 6h10M7 18h4M15 18h2"/>',
  form: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M7 9h10M7 13h6"/><rect x="14" y="12" width="3" height="3"/>',
  flatten: '<path d="M12 3 3 8l9 5 9-5z"/><path d="M3 16l9 5 9-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  png: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M12 8v8M8.5 12.5 12 16l3.5-3.5"/>',
  txt: '<path d="M6 3h8l4 4v14H6z"/><path d="M9 11h6M9 14h6M9 17h4"/>',
  crop: '<path d="M6 2v16h16"/><path d="M2 6h16v16"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  left: '<path d="M15 5 8 12l7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  compress: '<path d="M6 3h8l4 4v14H6z"/><path d="M12 7v4M10 9l2 2 2-2M12 18v-4M10 16l2-2 2 2"/>',
  comments: '<path d="M4 5h16v11H9l-5 4z"/>',
  ocr: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M8 9h8M8 12h8M8 15h5"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  insert: '<path d="M9 3h6l4 4v14H9"/><path d="M2 13h10M9 10l3 3-3 3"/>',
  move: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
  replace: '<path d="M4 8h12l-3-3M20 16H8l3 3"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

const TOOL_LABEL = {
  select: 'Pilih', hand: 'Geser', text: 'Tambah teks', edittext: 'Edit teks', image: 'Gambar', whiteout: 'Tutup putih',
  signature: 'Tanda tangan', highlight: 'Sorot', underline: 'Garis bawah', strike: 'Coret', note: 'Catatan',
  ink: 'Pena bebas', rect: 'Persegi', ellipse: 'Elips', line: 'Garis', arrow: 'Panah', stamp: 'Stempel', redact: 'Redaksi',
};
const TYPE_LABEL = { ...TOOL_LABEL, edittext: 'Teks hasil edit' };
const FONT_CSS = {
  helv: 'Helvetica, Arial, sans-serif', times: '"Times New Roman", Times, serif', courier: '"Courier New", Courier, monospace',
  arial: '"Pena Arial", Arial, Helvetica, sans-serif', bookman: '"Pena Bookman", "Bookman Old Style", Bookman, serif',
};
const FONT_STD = {
  helv: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold],
};
const FONT_OPTIONS = [['helv', 'Helvetica'], ['arial', 'Arial'], ['times', 'Times'], ['bookman', 'Bookman Old Style'], ['courier', 'Courier']];
// Fonts that are not among the 14 standard PDF fonts: their files come from the user's own system and are embedded on save.
const SYS_FONTS = {
  arial: { family: 'Arial', label: 'Arial', face: 'Pena Arial', files: ['arial.ttf', 'arialbd.ttf'], fallback: 'helv' },
  bookman: { family: 'Bookman Old Style', label: 'Bookman Old Style', face: 'Pena Bookman', files: ['BOOKOS.TTF', 'BOOKOSB.TTF'], fallback: 'times' },
};
const fontBytes = {}; // key -> [regular Uint8Array, bold Uint8Array|null]

function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('pena-pdf', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) {
  try { const db = await idbOpen(); return await new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
  catch { return null; }
}
async function idbSet(k, v) {
  try { const db = await idbOpen(); await new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
  catch { /* storage unavailable: font stays loaded for this session only */ }
}
function registerFace(key) {
  const fb = fontBytes[key]; const info = SYS_FONTS[key];
  const faces = [[fb[0], '400'], [fb[1] || fb[0], '700']];
  Promise.all(faces.map(([bytes, weight]) => new FontFace(info.face, bytes, { weight }).load().then((f) => document.fonts.add(f))))
    .then(() => S.pages.forEach((p) => renderOverlay(p))).catch(() => { /* the installed font is still used by name */ });
}
function isFontFile(b) {
  if (!b || b.length < 12) return false;
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  return tag === 'OTTO' || tag === 'true' || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0);
}
async function setFontBytes(key, reg, bold) {
  fontBytes[key] = [reg, bold || null];
  await idbSet('font:' + key, fontBytes[key]);
  registerFace(key);
}
async function ensureFontFiles(key, interactive) {
  if (fontBytes[key]) return true;
  const cached = await idbGet('font:' + key);
  if (cached && isFontFile(cached[0])) { fontBytes[key] = cached; registerFace(key); return true; }
  if (window.queryLocalFonts) {
    try {
      const fam = (await window.queryLocalFonts()).filter((f) => f.family === SYS_FONTS[key].family);
      const reg = fam.find((f) => /^(regular|normal|roman)$/i.test(f.style)) || fam.find((f) => !/bold|italic|oblique/i.test(f.style));
      const bold = fam.find((f) => /^bold$/i.test(f.style));
      if (reg) {
        const rb = new Uint8Array(await (await reg.blob()).arrayBuffer());
        const bb = bold ? new Uint8Array(await (await bold.blob()).arrayBuffer()) : null;
        if (isFontFile(rb)) { await setFontBytes(key, rb, isFontFile(bb) ? bb : null); return true; }
      }
    } catch (e) { console.warn('queryLocalFonts:', e); }
  }
  return interactive ? pickFontDialog(key) : false;
}
function pickFontDialog(key) {
  return new Promise((res) => {
    const info = SYS_FONTS[key]; const d = $('#dlg'); d.textContent = '';
    const reg = h('input', { type: 'file', accept: '.ttf,.otf' }); const bold = h('input', { type: 'file', accept: '.ttf,.otf' });
    const form = h('form', { class: 'dlg-form' },
      h('h2', {}, `Font ${info.label}`),
      h('p', {}, `Agar bisa disematkan ke PDF, Pena PDF membutuhkan file font ${info.label} yang terpasang di komputer Anda. Pilih file-nya: di kotak nama file, ketik C:\\Windows\\Fonts\\${info.files[0]}. File hanya dibaca di browser ini dan disimpan di cache lokal.`),
      h('label', { class: 'field' }, h('span', {}, `Reguler (${info.files[0]})`), reg),
      h('label', { class: 'field' }, h('span', {}, `Tebal, opsional (${info.files[1]})`), bold),
      h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => { d.close(); res(false); } }, 'Batal'),
        h('button', { type: 'submit', class: 'btn primary' }, 'Pakai font')));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const rb = reg.files[0] ? await readFile(reg.files[0]) : null; const bb = bold.files[0] ? await readFile(bold.files[0]) : null;
      if (!isFontFile(rb)) { toast('Pilih file font TrueType/OpenType (.ttf/.otf) untuk versi reguler.', 'error'); return; }
      if (bb && !isFontFile(bb)) { toast('File font tebal tidak valid.', 'error'); return; }
      await setFontBytes(key, rb, bb); d.close(); res(true);
    });
    d.addEventListener('cancel', () => res(false), { once: true });
    d.append(form); d.showModal();
  });
}
async function initFonts() {
  for (const key of Object.keys(SYS_FONTS)) {
    const cached = await idbGet('font:' + key);
    if (cached && isFontFile(cached[0])) { fontBytes[key] = cached; registerFace(key); }
  }
}
const STAMPS = ['DISETUJUI', 'DITOLAK', 'DRAF', 'RAHASIA', 'FINAL', 'SALINAN', 'LUNAS'];
const COLORS = ['#1d232a', '#c8322b', '#d9731a', '#2f7d32', '#1f5fbf', '#6b3fa0', '#ffffff'];
const HL_COLORS = ['#ffd84a', '#9be36d', '#7fd3ff', '#ff9ccf', '#ffb057'];
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

// ---------- state ----------
const S = {
  sources: [],   // {name, bytes, pdf, pages:Map, raster, ver}
  pages: [],     // {uid, src, idx, rot, blank:{w,h}|null, annots:[]}
  decor: { wm: null, hf: null },
  meta: { title: '', author: '', subject: '', keywords: '' },
  scale: 1, fit: 'width', tool: 'select', sel: null, selPages: new Set(), cur: 0,
  style: { color: '#c8322b', fill: '', width: 2, size: 14, font: 'helv', bold: false, opacity: 1, hl: '#ffd84a', stamp: 'DISETUJUI', textColor: '#1d232a' },
  undo: [], redo: [], fileName: '', dirty: false, pendingImage: null,
  hits: [], hitIdx: -1, query: '', inspTab: 'props', tab: 'home',
};
let lastSnap = null, structSig = '', editingId = null, editor = null, drag = null, tempBox = null, clipboard = null;
const pageEls = new Map();
const canvasCache = new Map();
const thumbCache = new Map();
const textCache = new Map();
let io = null;
const viewer = $('#viewer');

// ---------- toasts / busy ----------
let toastT = 0;
function toast(msg, kind) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (kind === 'error' ? ' error' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = 'toast'; }, kind === 'error' ? 5000 : 2600);
}
function busy(msg) { $('#busy').hidden = !msg; if (msg) $('#busyMsg').textContent = msg; }
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// ---------- geometry ----------
function pp(p) { return p.blank ? null : S.sources[p.src].pages.get(p.idx); }
async function getPdfPage(si, idx) {
  const s = S.sources[si]; let pg = s.pages.get(idx);
  if (!pg) { pg = await s.pdf.getPage(idx + 1); s.pages.set(idx, pg); }
  return pg;
}
async function ensurePages(list = S.pages) { for (const p of list) if (!p.blank) await getPdfPage(p.src, p.idx); }
function geom(p) {
  if (p.blank) return { view: [0, 0, p.blank.w, p.blank.h], rot: 0 };
  const pg = pp(p); return { view: pg.view, rot: pg.rotate || 0 };
}
function effRot(p) { return (((geom(p).rot + p.rot) % 360) + 360) % 360; }
function makeVp(view, scale, rotation) {
  const [x0, y0, x1, y1] = view; const cx = (x1 + x0) / 2, cy = (y1 + y0) / 2;
  let A, B, C, D;
  switch (rotation) {
    case 90: A = 0; B = 1; C = 1; D = 0; break;
    case 180: A = -1; B = 0; C = 0; D = 1; break;
    case 270: A = 0; B = -1; C = -1; D = 0; break;
    default: A = 1; B = 0; C = 0; D = -1;
  }
  let ox, oy, w, hgt;
  if (A === 0) { ox = Math.abs(cy - y0) * scale; oy = Math.abs(cx - x0) * scale; w = (y1 - y0) * scale; hgt = (x1 - x0) * scale; }
  else { ox = Math.abs(cx - x0) * scale; oy = Math.abs(cy - y0) * scale; w = (x1 - x0) * scale; hgt = (y1 - y0) * scale; }
  return { width: w, height: hgt, transform: [A * scale, B * scale, C * scale, D * scale, ox - A * scale * cx - C * scale * cy, oy - B * scale * cx - D * scale * cy] };
}
function viewport(p, scale) {
  const rotation = effRot(p);
  if (p.blank) return makeVp(geom(p).view, scale, rotation);
  return pp(p).getViewport({ scale, rotation });
}
function toUser(vp, sx, sy) {
  const [a, b, c, d, e, f] = vp.transform; const det = a * d - b * c;
  return { x: (d * (sx - e) - c * (sy - f)) / det, y: (-b * (sx - e) + a * (sy - f)) / det };
}
function toScreen(vp, x, y) { const [a, b, c, d, e, f] = vp.transform; return [a * x + c * y + e, b * x + d * y + f]; }
function normBox(p1, p2) { return { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), w: Math.abs(p1.x - p2.x), h: Math.abs(p1.y - p2.y) }; }
const measureCtx = document.createElement('canvas').getContext('2d');
function measure(text, font) { measureCtx.font = font; return measureCtx.measureText(text).width; }

// ---------- sources ----------
async function loadSource(name, bytes) {
  await workerReady;
  const task = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false });
  task.onPassword = (update, reason) => {
    const pw = prompt(reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
      ? 'Kata sandi salah. Coba lagi:' : `"${name}" dilindungi kata sandi. Masukkan kata sandi untuk membuka:`);
    if (pw === null) task.destroy(); else update(pw);
  };
  const pdf = await task.promise;
  let raster = false;
  try { await PDFDocument.load(bytes, { updateMetadata: false }); } catch { raster = true; }
  S.sources.push({ name, bytes, pdf, pages: new Map(), raster, ver: 1 });
  return S.sources.length - 1;
}
function entriesFor(si) {
  const n = S.sources[si].pdf.numPages;
  return Array.from({ length: n }, (_, i) => ({ uid: uid(), src: si, idx: i, rot: 0, blank: null, annots: [] }));
}
async function replaceSource(si, bytes) {
  const s = S.sources[si];
  try { await s.pdf.destroy(); } catch { /* already gone */ }
  s.bytes = new Uint8Array(bytes);
  s.pdf = await pdfjsLib.getDocument({ data: s.bytes.slice(), isEvalSupported: false }).promise;
  s.pages = new Map(); s.ver++;
}
async function readFile(file) { return new Uint8Array(await file.arrayBuffer()); }

async function resetDocState(keepSources = false) {
  if (!keepSources) {
    for (const s of S.sources) { try { await s.pdf.destroy(); } catch { /* ignore */ } }
    S.sources = [];
  }
  canvasCache.clear(); thumbCache.clear(); textCache.clear(); ocrStore.clear();
  S.decor = { wm: null, hf: null }; S.meta = { title: '', author: '', subject: '', keywords: '' };
  S.sel = null; S.selPages.clear(); S.cur = 0; S.hits = []; S.fit = 'width'; S.organizer = false;
  $('#organizer').hidden = true; $('#pages').hidden = false;
}
async function startDocument(name) {
  S.fileName = name; resetHistory(); S.dirty = false;
  await rebuild(false); viewer.scrollTop = 0; enableDocUi(true);
}
const PAGE_SIZES = { a4: [595.28, 841.89], f4: [609.45, 935.43], letter: [612, 792], legal: [612, 1008], a5: [419.53, 595.28] };
const blankEntry = (w, hh) => ({ uid: uid(), src: null, idx: 0, rot: 0, blank: { w, h: hh }, annots: [] });
const pageEntry = (si, idx) => ({ uid: uid(), src: si, idx, rot: 0, blank: null, annots: [] });
async function newDocument() {
  if (S.dirty && !confirm('Perubahan pada dokumen ini belum disimpan. Tetap buat dokumen baru?')) return;
  await resetDocState();
  S.pages = [blankEntry(...PAGE_SIZES.a4)];
  await startDocument('dokumen-baru.pdf');
  toast('Dokumen kosong dibuat. Tambahkan halaman lewat tab Halaman.');
}

async function openDocument(name, bytes) {
  busy('Membuka dokumen…');
  try {
    await resetDocState();
    const si = await loadSource(name, bytes);
    S.pages = entriesFor(si);
    const md = await S.sources[si].pdf.getMetadata().catch(() => null);
    const info = (md && md.info) || {};
    S.meta = { title: info.Title || '', author: info.Author || '', subject: info.Subject || '', keywords: info.Keywords || '' };
    await startDocument(name);
    if (S.sources[si].raster) toast('Dokumen terenkripsi: halaman akan disimpan sebagai gambar.', 'info');
    else suggestOcr();
  } catch (e) {
    console.error(e);
    toast('Gagal membuka PDF: ' + (e && e.message ? e.message : e), 'error');
  } finally { busy(false); }
}

async function insertDocuments(files) {
  if (!files.length) return;
  busy('Menyisipkan halaman…');
  try {
    let at = S.pages.length ? S.cur + 1 : 0; let added = 0;
    for (const f of files) {
      const si = await loadSource(f.name, await readFile(f));
      const ents = entriesFor(si);
      S.pages.splice(at, 0, ...ents); at += ents.length; added += ents.length;
    }
    pushHistory(); await rebuild(true);
    toast(`${added} halaman disisipkan.`);
  } catch (e) { console.error(e); toast('Gagal menyisipkan: ' + e.message, 'error'); }
  finally { busy(false); }
}

// ---------- history ----------
function snapshot() { return JSON.stringify({ pages: S.pages, decor: S.decor, meta: S.meta }); }
function resetHistory() { S.undo = []; S.redo = []; lastSnap = snapshot(); updateUndo(); }
function pushHistory() {
  const snap = snapshot(); if (snap === lastSnap) return;
  if (lastSnap != null) S.undo.push(lastSnap);
  if (S.undo.length > 80) S.undo.shift();
  S.redo = []; lastSnap = snap; S.dirty = true; updateUndo(); updateDocName();
}
async function restore(snap) {
  const o = JSON.parse(snap); S.pages = o.pages; S.decor = o.decor; S.meta = o.meta;
  S.sel = null; S.selPages = new Set([...S.selPages].filter((u) => S.pages.some((p) => p.uid === u)));
  S.cur = clamp(S.cur, 0, Math.max(0, S.pages.length - 1));
  await refresh();
}
async function undo() { commitEditor(); if (!S.undo.length) return; S.redo.push(lastSnap); lastSnap = S.undo.pop(); await restore(lastSnap); S.dirty = true; updateUndo(); }
async function redo() { commitEditor(); if (!S.redo.length) return; S.undo.push(lastSnap); lastSnap = S.redo.pop(); await restore(lastSnap); S.dirty = true; updateUndo(); }
function updateUndo() { $('#btnUndo').disabled = !S.undo.length; $('#btnRedo').disabled = !S.redo.length; }

// ---------- viewer ----------
function sig() { return S.scale + '|' + S.pages.map((p) => `${p.uid}:${p.rot}:${p.src}:${p.idx}:${p.src != null ? S.sources[p.src].ver : 0}`).join(','); }
function canvasKey(p) { return `${p.uid}|${p.src}:${p.idx}:${p.src != null ? S.sources[p.src].ver : 0}|${p.rot}|${S.scale}`; }
function computeFit(mode) {
  if (!S.pages.length) return 1;
  const W = viewer.clientWidth - 60, H = viewer.clientHeight - 48;
  let s = Infinity;
  for (const p of S.pages) { const vp = viewport(p, 1); s = Math.min(s, W / vp.width, mode === 'page' ? H / vp.height : Infinity); }
  return clamp(s, 0.25, 5);
}
async function refresh() {
  await ensurePages();
  if (sig() !== structSig) await rebuild(true);
  else { S.pages.forEach((p) => renderOverlay(p)); updateStatus(); }
  refreshInspector();
}
async function rebuild(keepScroll) {
  await ensurePages();
  if (S.fit) S.scale = computeFit(S.fit);
  const host = $('#pages');
  const ratio = keepScroll && viewer.scrollHeight ? viewer.scrollTop / viewer.scrollHeight : 0;
  host.textContent = ''; pageEls.clear();
  if (io) io.disconnect();
  io = new IntersectionObserver((ents) => { for (const en of ents) if (en.isIntersecting) renderCanvas(en.target.dataset.uid); }, { root: viewer, rootMargin: '900px 0px' });
  const used = new Set();
  S.pages.forEach((p, i) => {
    const vp = viewport(p, S.scale);
    const wrap = h('div', { class: 'page', 'data-uid': p.uid });
    wrap.style.width = vp.width + 'px'; wrap.style.height = vp.height + 'px';
    const key = canvasKey(p); used.add(key);
    let canvas = canvasCache.get(key);
    if (!canvas || canvas.isConnected) { canvas = h('canvas'); canvas.dataset.pending = '1'; }
    const svg = sv('svg', { class: 'overlay', width: vp.width, height: vp.height });
    wrap.append(canvas, svg, h('div', { class: 'page-no' }, String(i + 1)));
    host.append(wrap);
    pageEls.set(p.uid, { wrap, canvas, svg, vp, key, p });
    io.observe(wrap);
    renderOverlay(p);
  });
  for (const k of [...canvasCache.keys()]) if (!used.has(k)) canvasCache.delete(k);
  $('#empty').hidden = S.pages.length > 0;
  if (keepScroll) viewer.scrollTop = ratio * viewer.scrollHeight;
  structSig = sig();
  renderThumbs(); updateStatus(); refreshInspector();
}
async function renderCanvas(u) {
  const pe = pageEls.get(u); if (!pe || pe.canvas.dataset.pending !== '1') return;
  const { canvas, p, key } = pe; canvas.dataset.pending = '0'; canvasCache.set(key, canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vp = viewport(p, S.scale * dpr);
  canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (p.blank) return;
  try { await pp(p).render({ canvasContext: ctx, viewport: vp }).promise; }
  catch (e) { if (e && e.name !== 'RenderingCancelledException') { console.warn(e); canvas.dataset.pending = '1'; } }
}

function renderOverlay(p) {
  const pe = pageEls.get(p.uid); if (!pe) return;
  fillOverlay(pe.svg, p, pe.vp, false);
}
function fillOverlay(svg, p, vp, clean) {
  svg.textContent = '';
  const g = sv('g', { transform: `matrix(${vp.transform.join(' ')})` });
  svg.append(g);
  const n = S.pages.indexOf(p);
  for (const it of decorItems(p, n < 0 ? 0 : n, S.pages.length)) g.append(decorNode(it));
  for (const a of p.annots) { if (a.id === editingId) continue; const node = drawAnnot(a, clean); if (node) g.append(node); }
  if (clean) return;
  S.hits.forEach((hit, i) => { if (hit.uid === p.uid) g.append(sv('rect', { class: 'hit' + (i === S.hitIdx ? ' cur' : ''), x: hit.x, y: hit.y, width: hit.w, height: hit.h })); });
  if (tempBox && tempBox.uid === p.uid) g.append(sv('rect', { class: 'temp-box', x: tempBox.x, y: tempBox.y, width: tempBox.w, height: tempBox.h }));
  if (S.sel) {
    const node = g.querySelector(`[data-id="${S.sel}"]`);
    const a = p.annots.find((x) => x.id === S.sel);
    if (node && a) {
      const bb = node.getBBox(); const pad = 3 / S.scale;
      g.append(sv('rect', { class: 'sel-box', x: bb.x - pad, y: bb.y - pad, width: bb.width + pad * 2, height: bb.height + pad * 2 }));
      const hp = handlePoint(a);
      if (hp) { const hs = 9 / S.scale; g.append(sv('rect', { class: 'handle', x: hp.x - hs / 2, y: hp.y - hs / 2, width: hs, height: hs })); }
    }
  }
}
const BOX_TYPES = new Set(['rect', 'ellipse', 'whiteout', 'redact', 'image', 'stamp']);
function handlePoint(a) {
  if (BOX_TYPES.has(a.type)) return { x: a.x + a.w, y: a.y };
  if (a.type === 'line' || a.type === 'arrow') return { x: a.x2, y: a.y2 };
  return null;
}
function arrowHead(a) {
  const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1); const len = Math.max(9, a.width * 4);
  return [ang + Math.PI * 0.83, ang - Math.PI * 0.83].map((t) => [a.x2 + Math.cos(t) * len, a.y2 + Math.sin(t) * len]);
}
function drawAnnot(a, clean) {
  const g = sv('g', { class: 'annot', 'data-id': a.id });
  const op = a.opacity ?? 1;
  const hitStroke = (el) => { const c = el.cloneNode(); c.setAttribute('stroke', 'transparent'); c.setAttribute('stroke-width', Math.max(8 / S.scale, a.width || 1)); c.removeAttribute('opacity'); return c; };
  switch (a.type) {
    case 'rect':
      g.append(sv('rect', { x: a.x, y: a.y, width: a.w, height: a.h, fill: a.fill || 'none', stroke: a.width ? a.color : 'none', 'stroke-width': a.width, opacity: op })); break;
    case 'ellipse':
      g.append(sv('ellipse', { cx: a.x + a.w / 2, cy: a.y + a.h / 2, rx: a.w / 2, ry: a.h / 2, fill: a.fill || 'none', stroke: a.width ? a.color : 'none', 'stroke-width': a.width, opacity: op })); break;
    case 'whiteout':
      g.append(sv('rect', { x: a.x, y: a.y, width: a.w, height: a.h, fill: '#ffffff' })); break;
    case 'redact': {
      const r = sv('rect', { x: a.x, y: a.y, width: a.w, height: a.h, fill: '#000' });
      if (!clean) { r.setAttribute('stroke', '#e5484d'); r.setAttribute('stroke-dasharray', '4 2'); r.setAttribute('vector-effect', 'non-scaling-stroke'); r.setAttribute('fill-opacity', '0.82'); }
      g.append(r); break;
    }
    case 'line': case 'arrow': {
      const ln = sv('line', { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, stroke: a.color, 'stroke-width': a.width, 'stroke-linecap': 'round', opacity: op });
      g.append(hitStroke(ln), ln);
      if (a.type === 'arrow') {
        const pts = arrowHead(a).map(([x, y]) => `${x},${y}`);
        g.append(sv('polyline', { points: `${pts[0]} ${a.x2},${a.y2} ${pts[1]}`, fill: 'none', stroke: a.color, 'stroke-width': a.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: op }));
      }
      break;
    }
    case 'ink': {
      const pl = sv('polyline', { points: a.points.map((q) => q.join(',')).join(' '), fill: 'none', stroke: a.color, 'stroke-width': a.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: op });
      g.append(hitStroke(pl), pl); break;
    }
    case 'highlight':
      for (const r of a.rects) g.append(sv('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: a.color, opacity: 0.38, style: 'mix-blend-mode:multiply' }));
      break;
    case 'underline': case 'strike':
      for (const r of a.rects) {
        const y = r.y + r.h * (a.type === 'underline' ? 0.12 : 0.47);
        const ln = sv('line', { x1: r.x, y1: y, x2: r.x + r.w, y2: y, stroke: a.color, 'stroke-width': Math.max(0.8, r.h * 0.07) });
        g.append(hitStroke(ln), ln);
      }
      break;
    case 'text': {
      const t = sv('text', { transform: `translate(${a.x} ${a.y}) scale(1 -1)`, 'font-size': a.size, 'font-family': FONT_CSS[a.font] || FONT_CSS.helv, 'font-weight': a.bold ? 700 : 400, fill: a.color, opacity: op, style: 'white-space:pre' });
      a.text.split('\n').forEach((line, i) => { const ts = sv('tspan', { x: 0, y: i * a.size * LH }); ts.textContent = line || ' '; t.append(ts); });
      g.append(t); break;
    }
    case 'note': {
      const n = sv('g', { transform: `translate(${a.x} ${a.y}) scale(1 -1)` });
      n.append(sv('rect', { x: 0, y: 0, width: 18, height: 18, rx: 2, fill: '#ffd84a', stroke: '#8a6d00', 'stroke-width': 1 }),
        sv('path', { d: 'M4 6h10M4 10h10M4 14h6', stroke: '#6b5400', 'stroke-width': 1.3, fill: 'none' }));
      const ti = sv('title'); ti.textContent = a.text || '(catatan kosong)'; n.append(ti);
      g.append(n); break;
    }
    case 'image':
      g.append(sv('image', { href: a.src, x: 0, y: 0, width: a.w, height: a.h, preserveAspectRatio: 'none', opacity: op, transform: `translate(${a.x} ${a.y + a.h}) scale(1 -1)` })); break;
    case 'stamp': {
      const sz = a.h * 0.5;
      g.append(sv('rect', { x: a.x, y: a.y, width: a.w, height: a.h, rx: 4, fill: 'none', stroke: a.color, 'stroke-width': Math.max(1.5, a.h * 0.06), opacity: 0.9 }));
      const t = sv('text', { transform: `translate(${a.x + a.w / 2} ${a.y + a.h / 2}) scale(1 -1)`, y: sz * 0.36, 'text-anchor': 'middle', 'font-size': sz, 'font-family': FONT_CSS.helv, 'font-weight': 700, fill: a.color, opacity: 0.9 });
      t.textContent = a.text; g.append(t); break;
    }
    default: return null;
  }
  return g;
}
function decorItems(p, n, N) {
  const { view } = geom(p); const [x0, y0, x1, y1] = view; const W = x1 - x0, H = y1 - y0;
  const items = []; const wm = S.decor.wm, hf = S.decor.hf;
  if (wm && wm.text) items.push({ kind: 'wm', text: wm.text, size: wm.size, color: wm.color, opacity: wm.opacity, x: x0 + W / 2, y: y0 + H / 2, anchor: 'middle', rotate: wm.angle ?? 45 });
  if (hf) {
    const sz = hf.size || 10;
    const fill = (t) => t.replaceAll('{n}', String(n + 1)).replaceAll('{N}', String(N));
    if (hf.header) items.push({ text: fill(hf.header), size: sz, color: '#333333', x: x0 + W / 2, y: y1 - 28, anchor: 'middle' });
    if (hf.footer) items.push({ text: fill(hf.footer), size: sz, color: '#333333', x: x0 + W / 2, y: y0 + 22, anchor: 'middle' });
    if (hf.bates) items.push({ text: hf.bates + String((hf.batesStart || 1) + n).padStart(hf.batesDigits || 6, '0'), size: sz, color: '#333333', x: x1 - 28, y: y0 + 22, anchor: 'end' });
  }
  return items;
}
function decorNode(it) {
  const t = sv('text', {
    class: 'decor', transform: `translate(${it.x} ${it.y}) rotate(${it.rotate || 0}) scale(1 -1)`, y: it.kind === 'wm' ? it.size * 0.35 : 0,
    'text-anchor': it.anchor, 'font-size': it.size, 'font-family': FONT_CSS.helv, 'font-weight': it.kind === 'wm' ? 700 : 400, fill: it.color, opacity: it.opacity ?? 1,
  });
  t.textContent = it.text; return t;
}

// ---------- thumbnails ----------
let dragUid = null;
function thumbCanvas(p, width) {
  const key = `${width}|${p.src}:${p.idx}:${p.src != null ? S.sources[p.src].ver : 0}:${p.rot}:${p.blank ? p.blank.w + 'x' + p.blank.h : ''}`;
  let c = thumbCache.get(key);
  if (!c) { c = h('canvas'); thumbCache.set(key, c); drawThumb(p, c, width); }
  else if (c.isConnected) { const c2 = h('canvas'); c2.width = c.width; c2.height = c.height; c2.getContext('2d').drawImage(c, 0, 0); c2.style.width = c.style.width; c = c2; }
  return c;
}
function renderThumbs() {
  $('#pageCount').textContent = S.pages.length ? String(S.pages.length) : '';
  renderThumbList($('#thumbs'), 120, false);
  if (S.organizer) renderOrganizer();
}
function renderOrganizer() {
  const org = $('#organizer'); const keepFocus = document.activeElement && org.contains(document.activeElement) ? document.activeElement.dataset.uid : null;
  org.textContent = '';
  const n = S.selPages.size;
  org.append(h('div', { class: 'org-head' },
    h('div', {}, h('strong', {}, 'Atur halaman'), h('span', { class: 'muted' }, ` · ${S.pages.length} halaman${n ? ` · ${n} terpilih` : ''}`)),
    h('span', { class: 'muted org-tip' }, 'Seret untuk mengubah urutan. Ctrl/Shift+klik untuk memilih beberapa. Klik kanan untuk menu. Klik dua kali untuk membuka.'),
    h('button', { class: 'btn small', onclick: () => { S.selPages = new Set(S.pages.map((p) => p.uid)); renderThumbs(); } }, 'Pilih semua'),
    h('button', { class: 'btn small primary', onclick: () => toggleOrganizer(false) }, 'Selesai')));
  const grid = h('div', { class: 'org-grid', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Halaman dokumen' });
  org.append(grid);
  renderThumbList(grid, 168, true);
  if (keepFocus) { const t = grid.querySelector(`[data-uid="${keepFocus}"]`); if (t) t.focus(); }
}
function toolBtn(ic, label, fn) {
  const b = h('button', { type: 'button', class: 'tt', title: label, 'aria-label': label, html: icon(ic) });
  b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
  b.addEventListener('dblclick', (e) => e.stopPropagation());
  return b;
}
function renderThumbList(box, width, rich) {
  box.textContent = '';
  if (!rich) { box.setAttribute('role', 'listbox'); box.setAttribute('aria-multiselectable', 'true'); box.setAttribute('aria-label', 'Halaman'); }
  S.pages.forEach((p, i) => {
    const sel = S.selPages.has(p.uid);
    const t = h('div', {
      class: 'thumb' + (rich ? ' big' : '') + (i === S.cur ? ' current' : '') + (sel ? ' selected' : ''),
      draggable: 'true', 'data-uid': p.uid, role: 'option', tabindex: i === S.cur ? '0' : '-1', 'aria-selected': sel ? 'true' : 'false',
      'aria-label': `Halaman ${i + 1}${p.blank ? ', kosong' : ''}`,
    }, thumbCanvas(p, width), h('span', {}, String(i + 1), !p.blank && ocrStore.has(ocrKey(p)) ? h('b', { class: 'ocr-badge', title: 'Teks dikenali dengan OCR' }, 'OCR') : null));
    if (rich) {
      t.append(h('div', { class: 'thumb-tools' },
        toolBtn('rotl', 'Putar kiri', () => rotateOne(p, -90)), toolBtn('rotr', 'Putar kanan', () => rotateOne(p, 90)),
        toolBtn('insert', 'Sisipkan setelah halaman ini', () => insertPagesDialog(S.pages.indexOf(p))), toolBtn('trash', 'Hapus halaman ini', () => deleteOne(p))));
      t.addEventListener('dblclick', () => { toggleOrganizer(false); S.cur = S.pages.indexOf(p); scrollToPage(S.cur); });
    }
    t.addEventListener('click', (ev) => onThumbClick(ev, p, i, rich));
    t.addEventListener('contextmenu', (ev) => openPageMenu(ev, p));
    t.addEventListener('keydown', (ev) => onThumbKey(ev, i, rich));
    t.addEventListener('dragstart', (ev) => { dragUid = p.uid; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', p.uid); });
    t.addEventListener('dragover', (ev) => {
      if (!dragUid) return; ev.preventDefault();
      const r = t.getBoundingClientRect(); const after = rich ? ev.clientX > r.left + r.width / 2 : ev.clientY > r.top + r.height / 2;
      t.classList.toggle('drop-before', !after); t.classList.toggle('drop-after', after);
    });
    t.addEventListener('dragleave', () => t.classList.remove('drop-before', 'drop-after'));
    t.addEventListener('drop', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const after = t.classList.contains('drop-after'); t.classList.remove('drop-before', 'drop-after');
      if (!dragUid) return;
      const uids = S.selPages.has(dragUid) ? new Set(S.selPages) : new Set([dragUid]);
      dragUid = null; movePages(uids, p.uid, after);
    });
    t.addEventListener('dragend', () => { dragUid = null; });
    box.append(t);
  });
}
let lastThumbClick = 0;
function onThumbClick(ev, p, i, rich) {
  if (ev.ctrlKey || ev.metaKey) { S.selPages.has(p.uid) ? S.selPages.delete(p.uid) : S.selPages.add(p.uid); }
  else if (ev.shiftKey) { const a = Math.min(lastThumbClick, i), b = Math.max(lastThumbClick, i); for (let k = a; k <= b; k++) S.selPages.add(S.pages[k].uid); }
  else { S.selPages = rich ? new Set([p.uid]) : new Set(); lastThumbClick = i; if (!rich) scrollToPage(i); }
  if (!ev.shiftKey) lastThumbClick = i;
  S.cur = i; renderThumbs(); updateStatus();
  const list = rich ? $('#organizer') : $('#thumbs'); const t = list.querySelector(`[data-uid="${p.uid}"]`); if (t) t.focus();
}
function onThumbKey(ev, i, rich) {
  const cols = rich ? Math.max(1, Math.floor(($('#organizer .org-grid').clientWidth + 18) / (168 + 34))) : 1;
  const step = { ArrowDown: cols, ArrowUp: -cols, ArrowRight: rich ? 1 : 0, ArrowLeft: rich ? -1 : 0 }[ev.key];
  if (step) {
    ev.preventDefault(); const j = clamp(i + step, 0, S.pages.length - 1); if (j === i) return;
    if (ev.shiftKey) S.selPages.add(S.pages[i].uid), S.selPages.add(S.pages[j].uid);
    S.cur = j; if (!rich) scrollToPage(j); renderThumbs(); updateStatus();
    const list = rich ? $('#organizer') : $('#thumbs'); const t = list.querySelector(`[data-uid="${S.pages[j].uid}"]`); if (t) t.focus();
  } else if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault(); onThumbClick({ ctrlKey: ev.key === ' ', metaKey: false, shiftKey: false }, S.pages[i], i, rich);
  } else if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
    ev.preventDefault(); const r = ev.currentTarget.getBoundingClientRect();
    openPageMenu({ preventDefault() {}, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }, S.pages[i]);
  }
}
function toggleOrganizer(on = !S.organizer) {
  if (!S.pages.length) return;
  commitEditor(); closePageMenu();
  S.organizer = on;
  $('#organizer').hidden = !on; $('#pages').hidden = on;
  if (on) { setTool('select'); viewer.scrollTop = 0; renderOrganizer(); const t = $('#organizer .thumb.current'); if (t) t.focus(); }
  else { $('#organizer').textContent = ''; requestAnimationFrame(() => scrollToPage(S.cur)); }
  renderRibbon(); updateStatus();
}

// ---------- page context menu ----------
let pageMenu = null;
function closePageMenu() { if (pageMenu) { pageMenu.remove(); pageMenu = null; } }
function openPageMenu(ev, p) {
  ev.preventDefault(); closePageMenu();
  if (!S.selPages.has(p.uid)) S.selPages = new Set([p.uid]);
  S.cur = S.pages.indexOf(p); renderThumbs(); updateStatus();
  const n = S.selPages.size; const i = S.cur; const cnt = n > 1 ? ` (${n} halaman)` : '';
  const items = [
    ['Sisipkan halaman…', () => insertPagesDialog(i)],
    ['Sisipkan halaman kosong sebelum', () => insertBlankAt(i)],
    ['Sisipkan halaman kosong sesudah', () => insertBlankAt(i + 1)],
    null,
    ['Putar kiri' + cnt, () => rotatePages(-90)], ['Putar kanan' + cnt, () => rotatePages(90)],
    ['Duplikat' + cnt, duplicatePages], ['Pindahkan…', movePagesDialog],
    ['Ganti dengan halaman dari PDF…', replacePagesDialog], ['Ekstrak ke PDF baru…', extractPages],
    null,
    ['Hapus' + (n > 1 ? cnt : ' halaman'), deletePages, 'danger'],
  ];
  pageMenu = h('div', { class: 'ctx-menu', role: 'menu', 'aria-label': `Menu halaman ${i + 1}` }, items.map((it) => (it
    ? h('button', { type: 'button', role: 'menuitem', class: it[2] || '', onclick: () => { closePageMenu(); it[1](); } }, it[0])
    : h('div', { class: 'ctx-sep', role: 'separator' }))));
  document.body.append(pageMenu);
  const r = pageMenu.getBoundingClientRect();
  pageMenu.style.left = Math.max(8, Math.min(ev.clientX, innerWidth - r.width - 8)) + 'px';
  pageMenu.style.top = Math.max(8, Math.min(ev.clientY, innerHeight - r.height - 8)) + 'px';
  const btns = [...pageMenu.querySelectorAll('button')]; btns[0].focus();
  pageMenu.addEventListener('keydown', (e) => {
    const k = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(k + 1) % btns.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(k - 1 + btns.length) % btns.length].focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closePageMenu(); }
  });
}
document.addEventListener('pointerdown', (e) => { if (pageMenu && !pageMenu.contains(e.target)) closePageMenu(); });
window.addEventListener('blur', closePageMenu);
async function drawThumb(p, c, width = 120) {
  const vp1 = viewport(p, 1); const sc = width / vp1.width; const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vp = viewport(p, sc * dpr);
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); c.style.width = (vp.width / dpr) + 'px';
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  if (!p.blank) { try { await pp(p).render({ canvasContext: ctx, viewport: vp }).promise; } catch { /* thumb render cancelled */ } }
}
function movePages(uids, targetUid, after) {
  if (uids.has(targetUid)) return;
  const moving = S.pages.filter((x) => uids.has(x.uid)); const rest = S.pages.filter((x) => !uids.has(x.uid));
  const idx = rest.findIndex((x) => x.uid === targetUid) + (after ? 1 : 0);
  rest.splice(idx, 0, ...moving); S.pages = rest;
  S.cur = S.pages.indexOf(moving[0]);
  pushHistory(); rebuild(true);
}

// ---------- navigation / status ----------
function scrollToPage(i) { const p = S.pages[i]; const pe = p && pageEls.get(p.uid); if (pe) viewer.scrollTo({ top: pe.wrap.offsetTop - 16 }); }
let scrollRaf = 0;
viewer.addEventListener('scroll', () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    if (S.organizer) return;
    const line = viewer.scrollTop + viewer.clientHeight * 0.35; let cur = 0;
    S.pages.forEach((p, i) => { const pe = pageEls.get(p.uid); if (pe && pe.wrap.offsetTop <= line) cur = i; });
    if (cur !== S.cur) {
      S.cur = cur; updateStatus();
      document.querySelectorAll('.thumb').forEach((t, i) => t.classList.toggle('current', i === cur));
      const ct = document.querySelectorAll('.thumb')[cur]; if (ct) ct.scrollIntoView({ block: 'nearest' });
    }
  });
});
function updateStatus() {
  $('#pageInput').value = S.pages.length ? S.cur + 1 : 0; $('#pageInput').max = S.pages.length;
  $('#pageTotal').textContent = `/ ${S.pages.length}`;
  const zs = $('#zoomSel'); const pct = Math.round(S.scale * 100) + '%';
  zs.textContent = '';
  zs.append(h('option', { value: 'width', selected: S.fit === 'width' }, `Lebar penuh (${pct})`), h('option', { value: 'page', selected: S.fit === 'page' }, `Satu halaman (${pct})`));
  for (const z of ZOOMS) zs.append(h('option', { value: String(z), selected: !S.fit && Math.abs(z - S.scale) < 0.001 }, Math.round(z * 100) + '%'));
  if (!S.fit && !ZOOMS.some((z) => Math.abs(z - S.scale) < 0.001)) zs.append(h('option', { value: String(S.scale), selected: true }, pct));
  $('#statusTool').textContent = 'Alat: ' + (TOOL_LABEL[S.tool] || S.tool);
}
function updateDocName() {
  const d = $('#docName'); d.textContent = S.fileName || 'Belum ada dokumen';
  if (S.dirty && S.fileName) d.append(h('span', { class: 'dirty' }, ' • belum disimpan'));
}
function setZoom(scale, fit = null) {
  if (!S.pages.length) return;
  S.fit = fit; S.scale = fit ? computeFit(fit) : clamp(scale, 0.25, 5);
  rebuild(true);
}
function zoomStep(dir) {
  const cur = S.scale; let next = dir > 0 ? ZOOMS.find((z) => z > cur + 0.001) : [...ZOOMS].reverse().find((z) => z < cur - 0.001);
  if (next == null) next = cur; setZoom(next);
}

// ---------- tools ----------
function setTool(t) {
  commitEditor();
  S.tool = t; viewer.dataset.tool = t;
  if (t !== 'select') S.sel = null;
  document.querySelectorAll('.rbtn[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  S.pages.forEach((p) => renderOverlay(p));
  updateStatus(); if (S.inspTab !== 'props') S.inspTab = 'props';
  refreshInspector();
}
function select(id) {
  const prev = S.sel; S.sel = id;
  for (const p of S.pages) if (p.annots.some((a) => a.id === prev || a.id === id)) renderOverlay(p);
  refreshInspector();
}
function findAnnot(id) {
  for (const p of S.pages) { const i = p.annots.findIndex((a) => a.id === id); if (i >= 0) return { p, a: p.annots[i], i }; }
  return null;
}
function deleteAnnot(id) {
  const f = findAnnot(id); if (!f) return;
  f.p.annots.splice(f.i, 1);
  if (f.a.cover) { const c = f.p.annots.findIndex((x) => x.id === f.a.cover); if (c >= 0) f.p.annots.splice(c, 1); }
  for (const x of f.p.annots) if (x.cover === id) delete x.cover;
  if (S.sel === id) S.sel = null;
  renderOverlay(f.p); pushHistory(); refreshInspector();
}
function translateAnnot(a, o, dx, dy) {
  if ('x' in o) { a.x = o.x + dx; a.y = o.y + dy; }
  if ('x1' in o) { a.x1 = o.x1 + dx; a.y1 = o.y1 + dy; a.x2 = o.x2 + dx; a.y2 = o.y2 + dy; }
  if (o.points) a.points = o.points.map(([x, y]) => [x + dx, y + dy]);
  if (o.rects) a.rects = o.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy }));
}
function stampSize(text, hgt = 34) { return measure(text, `700 ${hgt * 0.5}px Helvetica, Arial, sans-serif`) + hgt * 0.9; }

function userPt(pe, e) { const r = pe.wrap.getBoundingClientRect(); return toUser(pe.vp, e.clientX - r.left, e.clientY - r.top); }

async function onPointerDown(e) {
  if (e.button !== 0) return;
  if (e.target.closest('.text-editor')) return;
  if (editor) commitEditor();
  const wrap = e.target.closest('.page'); if (!wrap) return;
  const pe = pageEls.get(wrap.dataset.uid); if (!pe) return;
  const p = pe.p; const pt = userPt(pe, e); const st = S.style; const tool = S.tool;
  const idx = S.pages.indexOf(p); if (idx !== S.cur) { S.cur = idx; updateStatus(); }

  if (tool === 'hand') { drag = { kind: 'pan', x: e.clientX, y: e.clientY, top: viewer.scrollTop, left: viewer.scrollLeft }; e.preventDefault(); return; }
  if (tool === 'select') {
    if (e.target.closest('.handle') && S.sel) { const f = findAnnot(S.sel); if (f) { drag = { kind: 'resize', pe, a: f.a, orig: clone(f.a), start: pt, moved: false }; e.preventDefault(); return; } }
    const ag = e.target.closest('.annot');
    if (ag) {
      const a = p.annots.find((x) => x.id === ag.dataset.id); if (!a) return;
      if (S.sel !== a.id) select(a.id);
      drag = { kind: 'move', pe, a, orig: clone(a), start: pt, moved: false }; e.preventDefault(); return;
    }
    if (S.sel) select(null);
    return;
  }
  e.preventDefault();
  const id = uid();
  switch (tool) {
    case 'rect': case 'ellipse': {
      const a = { id, type: tool, x: pt.x, y: pt.y, w: 0, h: 0, color: st.color, fill: st.fill, width: st.width, opacity: st.opacity };
      p.annots.push(a); drag = { kind: 'create', pe, a, start: pt }; break;
    }
    case 'whiteout': case 'redact': {
      const a = { id, type: tool, x: pt.x, y: pt.y, w: 0, h: 0 };
      p.annots.push(a); drag = { kind: 'create', pe, a, start: pt }; break;
    }
    case 'line': case 'arrow': {
      const a = { id, type: tool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, color: st.color, width: st.width, opacity: st.opacity };
      p.annots.push(a); drag = { kind: 'create', pe, a, start: pt }; break;
    }
    case 'ink': {
      const a = { id, type: 'ink', points: [[pt.x, pt.y]], color: st.color, width: st.width, opacity: st.opacity };
      p.annots.push(a); drag = { kind: 'create', pe, a, start: pt }; break;
    }
    case 'highlight': case 'underline': case 'strike':
      tempBox = { uid: p.uid, x: pt.x, y: pt.y, w: 0, h: 0 }; drag = { kind: 'markup', pe, start: pt, tool }; break;
    case 'text': {
      const a = { id, type: 'text', x: pt.x, y: pt.y - st.size * 0.8, text: '', size: st.size, font: st.font, bold: st.bold, color: st.textColor, opacity: 1 };
      p.annots.push(a); openEditor(p, a); return;
    }
    case 'edittext': await editExistingText(p, pt); return;
    case 'note': {
      const a = { id, type: 'note', x: pt.x - 9, y: pt.y + 9, text: '' };
      p.annots.push(a); renderOverlay(p);
      const txt = await noteDialog('');
      if (txt == null) { p.annots.splice(p.annots.indexOf(a), 1); renderOverlay(p); return; }
      a.text = txt; S.sel = a.id; setTool('select'); pushHistory(); return;
    }
    case 'stamp': {
      const hh = 34, w = stampSize(st.stamp, hh);
      const a = { id, type: 'stamp', x: pt.x - w / 2, y: pt.y - hh / 2, w, h: hh, text: st.stamp, color: st.color };
      p.annots.push(a); pushHistory(); renderOverlay(p); return;
    }
    case 'image': case 'signature': {
      const im = S.pendingImage; if (!im) { toast('Pilih gambar dulu.'); return; }
      const w = tool === 'signature' ? 150 : Math.min(im.w * 0.75, 260); const hh = w * im.h / im.w;
      const a = { id, type: 'image', x: pt.x - w / 2, y: pt.y - hh / 2, w, h: hh, src: im.src, opacity: 1, sig: tool === 'signature' };
      p.annots.push(a); S.sel = a.id; setTool('select'); pushHistory(); return;
    }
    case 'redact-none': return;
  }
  renderOverlay(p);
}
function onPointerMove(e) {
  if (!drag) return;
  if (drag.kind === 'pan') { viewer.scrollTop = drag.top - (e.clientY - drag.y); viewer.scrollLeft = drag.left - (e.clientX - drag.x); return; }
  const { pe } = drag; const pt = userPt(pe, e); const a = drag.a;
  if (drag.kind === 'move') {
    const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) * S.scale < 3) return;
    drag.moved = true; translateAnnot(a, drag.orig, dx, dy);
  } else if (drag.kind === 'resize') {
    drag.moved = true; const o = drag.orig;
    if (a.type === 'line' || a.type === 'arrow') { a.x2 = pt.x; a.y2 = pt.y; }
    else {
      const top = o.y + o.h; a.w = Math.max(4, pt.x - o.x);
      if (a.type === 'image' || a.type === 'stamp') a.h = a.w * o.h / o.w;
      else a.h = Math.max(4, top - pt.y);
      a.y = top - a.h;
    }
  } else if (drag.kind === 'create') {
    if (a.type === 'ink') { const last = a.points[a.points.length - 1]; if (Math.hypot(pt.x - last[0], pt.y - last[1]) * S.scale > 1.5) a.points.push([+pt.x.toFixed(2), +pt.y.toFixed(2)]); }
    else if (a.type === 'line' || a.type === 'arrow') { a.x2 = pt.x; a.y2 = pt.y; if (e.shiftKey) { if (Math.abs(a.x2 - a.x1) > Math.abs(a.y2 - a.y1)) a.y2 = a.y1; else a.x2 = a.x1; } }
    else { Object.assign(a, normBox(drag.start, pt)); }
  } else if (drag.kind === 'markup') {
    tempBox = { uid: pe.p.uid, ...normBox(drag.start, pt) };
  }
  renderOverlay(pe.p);
}
async function onPointerUp(e) {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.kind === 'pan') return;
  const p = d.pe.p;
  if (d.kind === 'move' || d.kind === 'resize') { if (d.moved) pushHistory(); renderOverlay(p); return; }
  if (d.kind === 'create') {
    const a = d.a; const sc = S.scale; let tiny = false;
    if (a.type === 'ink') tiny = a.points.length < 2;
    else if (a.type === 'line' || a.type === 'arrow') tiny = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) * sc < 4;
    else tiny = a.w * sc < 4 || a.h * sc < 4;
    if (tiny && a.type === 'ink') { a.points.push([a.points[0][0] + 0.1, a.points[0][1]]); tiny = false; }
    if (tiny) p.annots.splice(p.annots.indexOf(a), 1); else pushHistory();
    renderOverlay(p); return;
  }
  if (d.kind === 'markup') {
    const box = tempBox; tempBox = null;
    const pt = userPt(d.pe, e);
    const rects = await markupRects(p, box, pt);
    if (!rects.length) {
      if (d.tool === 'highlight' && box.w * S.scale > 4 && box.h * S.scale > 4) rects.push({ x: box.x, y: box.y, w: box.w, h: box.h });
      else { renderOverlay(p); toast('Tidak ada teks di area itu. Seret di atas teks.'); return; }
    }
    p.annots.push({ id: uid(), type: d.tool, rects, color: d.tool === 'highlight' ? S.style.hl : S.style.color });
    pushHistory(); renderOverlay(p);
  }
}

// ---------- text content ----------
async function nativeTextItems(p) {
  if (p.blank) return [];
  const key = `${p.src}:${p.idx}:${S.sources[p.src].ver}`;
  if (textCache.has(key)) return textCache.get(key);
  const pg = await getPdfPage(p.src, p.idx);
  const tc = await pg.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim() || !(it.width > 0)) continue;
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) continue;
    const size = Math.abs(d) || a;
    const fam = (tc.styles[it.fontName] && tc.styles[it.fontName].fontFamily) || '';
    let fontName = '';
    try { if (pg.commonObjs.has(it.fontName)) fontName = pg.commonObjs.get(it.fontName).name || ''; } catch { /* font not loaded yet */ }
    const font = /courier|mono/i.test(fontName + fam) ? 'courier' : (/times|serif/i.test(fontName + fam) && !/sans|helvetica|arial/i.test(fontName + fam)) ? 'times' : 'helv';
    items.push({ str: it.str, x: e, y: f, w: it.width, size, font, fname: fontName, bold: /bold|black|heavy|semibold/i.test(fontName) });
  }
  textCache.set(key, items); return items;
}
// Native text plus any OCR lines recognised on the same source page.
async function textItems(p) {
  const native = await nativeTextItems(p);
  const o = !p.blank && ocrStore.get(ocrKey(p));
  return o ? native.concat(o.lines) : native;
}
const itemRect = (it) => ({ x: it.x, y: it.y - it.size * 0.22, w: it.w, h: it.size * 1.12 });
async function markupRects(p, box, pt) {
  const items = await textItems(p); const out = [];
  const click = box.w * S.scale < 3 && box.h * S.scale < 3;
  for (const it of items) {
    const r = itemRect(it);
    if (click) { if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) out.push(r); continue; }
    if (r.x > box.x + box.w || r.x + r.w < box.x || r.y > box.y + box.h || r.y + r.h < box.y) continue;
    const x0 = Math.max(r.x, box.x), x1 = Math.min(r.x + r.w, box.x + box.w);
    if (x1 - x0 > 0.5) out.push({ x: x0, y: r.y, w: x1 - x0, h: r.h });
  }
  return out;
}
function matchFont(it) {
  const n = it.fname || '';
  if (/arial/i.test(n) && fontBytes.arial) return 'arial';
  if (/bookman/i.test(n) && fontBytes.bookman) return 'bookman';
  return it.font;
}
// The text colour is not part of pdf.js text content, so take the inkiest pixel under the glyphs on the rendered page.
function sampleTextColor(p, it) {
  const pe = pageEls.get(p.uid); if (!pe || pe.canvas.dataset.pending !== '0') return '#000000';
  try {
    const k = pe.canvas.width / pe.vp.width;
    const pts = [toScreen(pe.vp, it.x, it.y), toScreen(pe.vp, it.x + it.w, it.y + it.size * 0.7)];
    const x0 = Math.floor(Math.min(pts[0][0], pts[1][0]) * k), y0 = Math.floor(Math.min(pts[0][1], pts[1][1]) * k);
    const w = Math.max(1, Math.ceil(Math.abs(pts[1][0] - pts[0][0]) * k)), hh = Math.max(1, Math.ceil(Math.abs(pts[1][1] - pts[0][1]) * k));
    const data = pe.canvas.getContext('2d').getImageData(x0, y0, w, hh).data;
    let best = 0, col = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) { const d = 765 - data[i] - data[i + 1] - data[i + 2]; if (d > best) { best = d; col = [data[i], data[i + 1], data[i + 2]]; } }
    return '#' + col.map((v) => v.toString(16).padStart(2, '0')).join('');
  } catch { return '#000000'; }
}
async function editExistingText(p, pt) {
  const items = await textItems(p);
  const hit = items.find((it) => {
    const key = `${it.x.toFixed(1)},${it.y.toFixed(1)}`;
    return pt.x >= it.x - 1 && pt.x <= it.x + it.w + 1 && pt.y >= it.y - it.size * 0.3 && pt.y <= it.y + it.size * 0.95 && !p.annots.some((a) => a.itemKey === key);
  });
  if (!hit) {
    const own = p.annots.find((a) => a.type === 'text' && a.itemKey && pt.x >= a.x && pt.y >= a.y - a.size * 0.3 && pt.y <= a.y + a.size);
    if (own) { openEditor(p, own); return; }
    toast(p.blank || !items.length ? 'Halaman ini tidak memiliki teks yang bisa diedit (mungkin hasil pindai).' : 'Tidak ada teks di titik itu.');
    return;
  }
  const key = `${hit.x.toFixed(1)},${hit.y.toFixed(1)}`;
  const cover = { id: uid(), type: 'whiteout', x: hit.x - 1, y: hit.y - hit.size * 0.28, w: hit.w + 2, h: hit.size * 1.26, auto: true };
  const a = { id: uid(), type: 'text', x: hit.x, y: hit.y, text: hit.str, size: +hit.size.toFixed(2), font: matchFont(hit), bold: hit.bold, color: sampleTextColor(p, hit), opacity: 1, cover: cover.id, itemKey: key };
  p.annots.push(cover, a);
  openEditor(p, a);
}

// ---------- inline text editor ----------
function openEditor(p, a) {
  commitEditor();
  const pe = pageEls.get(p.uid); if (!pe) return;
  editingId = a.id; renderOverlay(p);
  const [sx, sy] = toScreen(pe.vp, a.x, a.y + a.size * 0.92);
  const ta = h('textarea', { class: 'text-editor', spellcheck: 'false', 'aria-label': 'Isi teks' });
  ta.value = a.text;
  const fs = a.size * S.scale;
  Object.assign(ta.style, { left: (sx - 1) + 'px', top: (sy - 1) + 'px', fontSize: fs + 'px', fontFamily: FONT_CSS[a.font], fontWeight: a.bold ? 700 : 400, color: a.color, lineHeight: String(LH) });
  const autosize = () => {
    const font = `${a.bold ? 700 : 400} ${fs}px ${FONT_CSS[a.font]}`;
    const w = Math.max(40, ...ta.value.split('\n').map((l) => measure(l, font))) + fs;
    ta.style.width = w + 'px'; ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px';
  };
  ta.addEventListener('input', autosize);
  ta.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) { ev.preventDefault(); commitEditor(); }
  });
  ta.addEventListener('blur', () => { if (editor && editor.ta === ta) commitEditor(); });
  pe.wrap.append(ta); autosize();
  editor = { p, a, ta };
  requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
}
function commitEditor() {
  if (!editor) return;
  const { p, a, ta } = editor; editor = null; editingId = null;
  a.text = ta.value.replace(/\r/g, ''); ta.remove();
  if (!a.text.trim()) { const i = p.annots.indexOf(a); if (i >= 0) p.annots.splice(i, 1); if (S.sel === a.id) S.sel = null; }
  renderOverlay(p); pushHistory(); refreshInspector();
}

// ---------- dialogs ----------
function formDialog(title, fields, ok = 'Terapkan', note) {
  return new Promise((res) => {
    const d = $('#dlg'); d.textContent = '';
    const form = h('form', { class: 'dlg-form' }, h('h2', {}, title), note ? h('p', {}, note) : null);
    const inputs = {};
    // fields with a numeric step use step="any" unless given, so typed decimals are never rejected
    fields.forEach((f) => { if (f.type === 'number' && f.step == null) f.step = 'any'; });
    for (const f of fields) {
      let inp;
      if (f.type === 'checkbox') { inp = h('input', { type: 'checkbox' }); inp.checked = !!f.value; form.append(h('label', { class: 'check' }, inp, f.label)); }
      else if (f.type === 'select') {
        inp = h('select', {}, f.options.map((o) => { const v = o.value ?? o; return h('option', { value: v, selected: String(v) === String(f.value) }, o.label ?? o); }));
        form.append(h('label', { class: 'field' }, h('span', {}, f.label), inp));
      } else if (f.type === 'textarea') { inp = h('textarea', { placeholder: f.placeholder }); inp.value = f.value ?? ''; form.append(h('label', { class: 'field' }, h('span', {}, f.label), inp)); }
      else {
        inp = h('input', { type: f.type || 'text', value: f.value ?? '', min: f.min, max: f.max, step: f.step, placeholder: f.placeholder });
        form.append(h('label', { class: f.type === 'color' ? 'field inline' : 'field' }, h('span', {}, f.label), inp));
      }
      if (f.help) form.append(h('p', { class: 'muted', style: 'margin:-6px 0 10px;font-size:12px' }, f.help));
      inputs[f.key] = inp;
    }
    form.append(h('div', { class: 'dlg-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => { d.close(); res(null); } }, 'Batal'),
      h('button', { type: 'submit', class: 'btn primary' }, ok)));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault(); const v = {};
      for (const [k, inp] of Object.entries(inputs)) v[k] = inp.type === 'checkbox' ? inp.checked : (inp.type === 'number' || inp.type === 'range') ? Number(inp.value) : inp.value;
      d.close(); res(v);
    });
    d.addEventListener('cancel', () => res(null), { once: true });
    d.append(form); d.showModal();
    const first = form.querySelector('input,select,textarea'); if (first) first.focus();
  });
}
async function noteDialog(text) {
  const v = await formDialog('Catatan', [{ key: 'text', label: 'Isi catatan', type: 'textarea', value: text }], 'Simpan');
  return v ? v.text : null;
}

function signatureDialog() {
  const d = $('#dlg'); d.textContent = '';
  const pad = h('canvas', { class: 'sig-pad', width: 1120, height: 400, 'aria-label': 'Area menggambar tanda tangan' });
  const ctx = pad.getContext('2d'); let color = '#1a2a6b';
  const setup = () => { ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color; };
  setup();
  let drawing = false, last = null, drawn = false;
  const pos = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * 560 / r.width, (e.clientY - r.top) * 200 / r.height]; };
  pad.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); pad.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.arc(last[0], last[1], 1.1, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); drawn = true; });
  pad.addEventListener('pointermove', (e) => { if (!drawing) return; const q = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); last = q; });
  pad.addEventListener('pointerup', () => { drawing = false; });
  const saved = JSON.parse(localStorage.getItem('pena.sigs') || '[]');
  const use = (src) => { d.close(); setPendingImage(src, 'signature'); };
  const colorSel = h('select', { 'aria-label': 'Warna tinta' }, h('option', { value: '#1a2a6b' }, 'Biru tua'), h('option', { value: '#111111' }, 'Hitam'));
  colorSel.addEventListener('change', () => { color = colorSel.value; setup(); });
  const form = h('form', { class: 'dlg-form' },
    h('h2', {}, 'Tanda tangan'),
    h('p', {}, 'Gambar tanda tangan dengan mouse, pena, atau jari. Tanda tangan tersimpan di browser ini untuk dipakai lagi.'),
    pad,
    h('div', { class: 'btn-row' }, colorSel, h('button', { type: 'button', class: 'btn', onclick: () => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, pad.width, pad.height); setup(); drawn = false; } }, 'Bersihkan')),
    saved.length ? h('div', {}, h('h4', {}, 'Tersimpan'), h('div', { class: 'sig-saved' }, saved.map((src, i) => h('button', { type: 'button', 'aria-label': `Pakai tanda tangan ${i + 1}`, onclick: () => use(src) }, h('img', { src, alt: '' }))))) : null,
    h('div', { class: 'dlg-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Batal'),
      h('button', { type: 'submit', class: 'btn primary' }, 'Pakai tanda tangan')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!drawn) { toast('Gambar tanda tangan dulu.'); return; }
    const src = trimCanvas(pad); if (!src) return;
    const list = [src, ...saved.filter((s) => s !== src)].slice(0, 5);
    try { localStorage.setItem('pena.sigs', JSON.stringify(list)); } catch { /* storage full */ }
    use(src);
  });
  d.append(form); d.showModal();
}
function trimCanvas(c) {
  const ctx = c.getContext('2d'); const { width: w, height: hh } = c; const data = ctx.getImageData(0, 0, w, hh).data;
  let x0 = w, y0 = hh, x1 = -1, y1 = -1;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const pad = 6; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(hh - 1, y1 + pad);
  const out = h('canvas', { width: x1 - x0 + 1, height: y1 - y0 + 1 }); out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
async function setPendingImage(src, tool) {
  const img = new Image(); img.src = src; await img.decode();
  S.pendingImage = { src, w: img.naturalWidth, h: img.naturalHeight };
  setTool(tool);
  toast(tool === 'signature' ? 'Klik di halaman untuk menempatkan tanda tangan.' : 'Klik di halaman untuk menempatkan gambar.');
}
async function loadImageFile(file) {
  const src = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  const img = new Image(); img.src = src; await img.decode();
  const max = 2200; const big = Math.max(img.naturalWidth, img.naturalHeight) > max;
  if (!big && /^data:image\/(png|jpeg)/.test(src)) return src;
  const k = big ? max / Math.max(img.naturalWidth, img.naturalHeight) : 1;
  const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return /jpeg/.test(src) ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png');
}

// ---------- export ----------
function hexRgb(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const n = m ? parseInt(m[1], 16) : 0; return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); }
const charsets = new WeakMap();
function safeText(font, s) {
  let set = charsets.get(font); if (!set) { set = new Set(font.getCharacterSet()); charsets.set(font, set); }
  return [...s.replace(/\t/g, '    ')].map((ch) => (set.has(ch.codePointAt(0)) ? ch : '?')).join('');
}
function dataUrlBytes(url) {
  const [head, b64] = url.split(','); const mime = /data:([^;]+)/.exec(head)[1];
  const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime, bytes };
}
async function buildPdf(entries, progress) {
  await ensurePages(entries);
  const out = await PDFDocument.create({ updateMetadata: false });
  out.setCreationDate(new Date());
  const fonts = new Map(); const font = async (n) => { if (!fonts.has(n)) fonts.set(n, await out.embedFont(n)); return fonts.get(n); };
  const imgs = new Map(); const libDocs = new Map();
  lastMissingFonts = new Set();
  if (entries.some((p) => p.annots.some((a) => a.type === 'text' && SYS_FONTS[a.font]))) out.registerFontkit(fontkit);
  const fontFor = async (a) => {
    const sys = SYS_FONTS[a.font];
    if (!sys) return font((FONT_STD[a.font] || FONT_STD.helv)[a.bold ? 1 : 0]);
    const fb = fontBytes[a.font];
    if (!fb) { lastMissingFonts.add(sys.label); return font(FONT_STD[sys.fallback][a.bold ? 1 : 0]); }
    const useBold = a.bold && fb[1]; const key = a.font + (useBold ? ':b' : ':r');
    if (!fonts.has(key)) fonts.set(key, await out.embedFont(useBold ? fb[1] : fb[0], { subset: true }));
    return fonts.get(key);
  };
  const ctx = { font, fontFor, imgs };
  // Copy each source's pages in one call: one copier shares fonts and images between
  // pages instead of duplicating them for every page.
  const copied = new Map();
  const copyable = (p) => !p.blank && !S.sources[p.src].raster && !p.annots.some((a) => a.type === 'redact');
  for (const src of new Set(entries.filter(copyable).map((p) => p.src))) {
    const d = await PDFDocument.load(S.sources[src].bytes, { ignoreEncryption: true, updateMetadata: false }); libDocs.set(src, d);
    const idxs = [...new Set(entries.filter((p) => copyable(p) && p.src === src).map((p) => p.idx))];
    (await out.copyPages(d, idxs)).forEach((pg, i) => copied.set(src + ':' + idxs[i], pg));
  }
  for (let n = 0; n < entries.length; n++) {
    const p = entries[n]; if (progress) progress(n + 1, entries.length);
    const { view, rot } = geom(p);
    const redacts = p.annots.filter((a) => a.type === 'redact');
    let page;
    if (p.blank) page = out.addPage([p.blank.w, p.blank.h]);
    else if (redacts.length || S.sources[p.src].raster) page = await rasterPage(out, p, redacts, view);
    else {
      const key = p.src + ':' + p.idx; let cp = copied.get(key);
      if (cp) copied.delete(key); // a page used twice (duplicate) needs its own copy
      else [cp] = await out.copyPages(libDocs.get(p.src), [p.idx]);
      page = out.addPage(cp);
    }
    page.setRotation(degrees((((rot + p.rot) % 360) + 360) % 360));
    for (const a of p.annots) await drawAnnotPdf(out, page, a, ctx);
    await drawOcrLayer(page, p, font);
    await drawDecorPdf(page, p, n, entries.length, font);
  }
  const m = S.meta;
  if (m.title) out.setTitle(m.title);
  if (m.author) out.setAuthor(m.author);
  if (m.subject) out.setSubject(m.subject);
  if (m.keywords) out.setKeywords(m.keywords.split(/[,;]/).map((k) => k.trim()).filter(Boolean));
  out.setProducer('Pena PDF (prototipe)'); out.setCreator('Pena PDF'); out.setModificationDate(new Date());
  return out.save();
}
async function rasterPage(out, p, redacts, view) {
  const pg = await getPdfPage(p.src, p.idx);
  const vp = pg.getViewport({ scale: RASTER_SCALE, rotation: 0 });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise;
  ctx.setTransform(...vp.transform); ctx.fillStyle = '#000';
  for (const r of redacts) ctx.fillRect(r.x, r.y, r.w, r.h);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
  const [x0, y0, x1, y1] = view;
  const page = out.addPage([x1 - x0, y1 - y0]);
  if (x0 || y0) page.setMediaBox(x0, y0, x1 - x0, y1 - y0);
  page.drawImage(img, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  return page;
}
async function drawOcrLayer(page, p, font) {
  const o = !p.blank && ocrStore.get(ocrKey(p)); if (!o || !o.words.length) return;
  const f = await font(StandardFonts.Helvetica);
  const blockers = p.annots.filter((a) => a.type === 'redact' || a.type === 'whiteout');
  const covered = (w) => blockers.some((b) => w.x < b.x + b.w && w.x + w.w > b.x && w.y + w.h * 0.6 > b.y && w.y < b.y + b.h);
  page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible));
  for (const w of o.words) {
    if (covered(w)) continue;
    const t = safeText(f, w.t); if (!t.trim()) continue;
    const unit = f.widthOfTextAtSize(t, 1);
    const size = unit > 0 ? clamp(w.w / unit, w.size * 0.5, w.size * 2) : w.size;
    page.drawText(t, { x: w.x, y: w.y, size, font: f });
  }
  page.pushOperators(popGraphicsState());
}
async function drawAnnotPdf(out, page, a, { font, fontFor, imgs }) {
  const op = a.opacity ?? 1;
  const seg = (x1, y1, x2, y2, th, color, o = op) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: th, color, opacity: o, lineCap: LineCapStyle.Round });
  switch (a.type) {
    case 'rect':
      page.drawRectangle({ x: a.x, y: a.y, width: a.w, height: a.h, borderColor: a.width ? hexRgb(a.color) : undefined, borderWidth: a.width || 0, color: a.fill ? hexRgb(a.fill) : undefined, opacity: op, borderOpacity: op }); break;
    case 'ellipse':
      page.drawEllipse({ x: a.x + a.w / 2, y: a.y + a.h / 2, xScale: a.w / 2, yScale: a.h / 2, borderColor: a.width ? hexRgb(a.color) : undefined, borderWidth: a.width || 0, color: a.fill ? hexRgb(a.fill) : undefined, opacity: op, borderOpacity: op }); break;
    case 'whiteout':
      page.drawRectangle({ x: a.x, y: a.y, width: a.w, height: a.h, color: rgb(1, 1, 1) }); break;
    case 'line': case 'arrow': {
      const c = hexRgb(a.color); seg(a.x1, a.y1, a.x2, a.y2, a.width, c);
      if (a.type === 'arrow') for (const [hx, hy] of arrowHead(a)) seg(a.x2, a.y2, hx, hy, a.width, c);
      break;
    }
    case 'ink': { const c = hexRgb(a.color); for (let i = 1; i < a.points.length; i++) seg(a.points[i - 1][0], a.points[i - 1][1], a.points[i][0], a.points[i][1], a.width, c); break; }
    case 'highlight':
      for (const r of a.rects) page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color: hexRgb(a.color), opacity: 0.38, blendMode: BlendMode ? BlendMode.Multiply : undefined });
      break;
    case 'underline': case 'strike':
      for (const r of a.rects) { const y = r.y + r.h * (a.type === 'underline' ? 0.12 : 0.47); seg(r.x, y, r.x + r.w, y, Math.max(0.8, r.h * 0.07), hexRgb(a.color), 1); }
      break;
    case 'text': {
      const f = await fontFor(a);
      a.text.split('\n').forEach((ln, i) => { const t = safeText(f, ln); if (t.trim()) page.drawText(t, { x: a.x, y: a.y - i * a.size * LH, size: a.size, font: f, color: hexRgb(a.color), opacity: op }); });
      break;
    }
    case 'image': {
      let img = imgs.get(a.src);
      if (!img) { const { mime, bytes } = dataUrlBytes(a.src); img = mime === 'image/png' ? await out.embedPng(bytes) : await out.embedJpg(bytes); imgs.set(a.src, img); }
      page.drawImage(img, { x: a.x, y: a.y, width: a.w, height: a.h, opacity: op }); break;
    }
    case 'stamp': {
      const c = hexRgb(a.color); const f = await font(StandardFonts.HelveticaBold); const sz = a.h * 0.5; const t = safeText(f, a.text);
      page.drawRectangle({ x: a.x, y: a.y, width: a.w, height: a.h, borderColor: c, borderWidth: Math.max(1.5, a.h * 0.06), borderOpacity: 0.9 });
      page.drawText(t, { x: a.x + (a.w - f.widthOfTextAtSize(t, sz)) / 2, y: a.y + a.h / 2 - sz * 0.36, size: sz, font: f, color: c, opacity: 0.9 });
      break;
    }
    case 'note': {
      const ctx = out.context;
      const dict = ctx.obj({
        Type: 'Annot', Subtype: 'Text', Rect: [a.x, a.y - 18, a.x + 18, a.y], Contents: PDFHexString.fromText(a.text || ''),
        T: PDFHexString.fromText(S.meta.author || 'Pena PDF'), Name: 'Comment', C: [1, 0.85, 0.29], F: 4, M: PDFString.fromDate(new Date()),
      });
      page.node.addAnnot(ctx.register(dict)); break;
    }
    default: break;
  }
}
async function drawDecorPdf(page, p, n, N, font) {
  for (const it of decorItems(p, n, N)) {
    const f = await font(it.kind === 'wm' ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
    const t = safeText(f, it.text); const w = f.widthOfTextAtSize(t, it.size);
    const dx = it.anchor === 'middle' ? -w / 2 : it.anchor === 'end' ? -w : 0; const dy = it.kind === 'wm' ? -it.size * 0.35 : 0;
    const th = (it.rotate || 0) * Math.PI / 180;
    page.drawText(t, { x: it.x + dx * Math.cos(th) - dy * Math.sin(th), y: it.y + dx * Math.sin(th) + dy * Math.cos(th), size: it.size, font: f, color: hexRgb(it.color), opacity: it.opacity ?? 1, rotate: degrees(it.rotate || 0) });
  }
}
function download(data, name, mime = 'application/pdf') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }));
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const baseName = () => (S.fileName || 'dokumen.pdf').replace(/\.pdf$/i, '');
async function save() {
  if (!S.pages.length) return;
  commitEditor();
  const used = new Set(S.pages.flatMap((p) => p.annots.filter((a) => a.type === 'text' && SYS_FONTS[a.font]).map((a) => a.font)));
  for (const key of used) await ensureFontFiles(key, false);
  busy('Menyimpan PDF…'); await nextFrame();
  try {
    const bytes = await buildPdf(S.pages, (i, n) => { $('#busyMsg').textContent = `Menyimpan halaman ${i} dari ${n}…`; });
    download(bytes, baseName() + '-diedit.pdf');
    S.dirty = false; updateDocName();
    if (lastMissingFonts.size) toast(`PDF disimpan, tetapi font ${[...lastMissingFonts].join(', ')} tidak tersedia dan diganti font standar.`, 'error');
    else toast('PDF disimpan.');
  } catch (e) { console.error(e); toast('Gagal menyimpan: ' + e.message, 'error'); }
  finally { busy(false); }
}

// ---------- photos (camera / gallery) to PDF ----------
const PHOTO_MAX = 2400; // longest side kept from the camera image (~200 DPI on A4)
const PHOTO_MODES = [
  ['doc', 'Dokumen: latar putih, bayangan dihapus'],
  ['color', 'Warna asli'],
  ['gray', 'Abu-abu'],
  ['bw', 'Hitam-putih (teks paling tajam)'],
];
async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode(); // <img> applies the EXIF rotation of phone photos
    const k = Math.min(1, PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const ks = Math.min(1, 640 / Math.max(c.width, c.height)); // small copy for previews
    const small = h('canvas', { width: Math.round(c.width * ks), height: Math.round(c.height * ks) });
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    return { id: uid(), canvas: c, small, rot: 0, name: file.name, quad: findQuad(c) };
  } finally { URL.revokeObjectURL(url); }
}
// Corners are ordered top-left, top-right, bottom-right, bottom-left, in pixels of ph.canvas.
const fullQuad = (c) => [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]];
function isConvex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[i], q[(i + 1) % 4], q[(i + 2) % 4]];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) return false;
    if (sign && Math.sign(z) !== sign) return false; sign = Math.sign(z);
  }
  return true;
}
// The sheet of paper: the largest bright region after an Otsu threshold on a small copy. Its corners
// are the region's extreme points along the two diagonals. Null when no clear sheet stands out.
function findQuad(src) {
  const k = Math.min(1, 320 / Math.max(src.width, src.height)); const w = Math.max(1, Math.round(src.width * k)), ht = Math.max(1, Math.round(src.height * k));
  const c = h('canvas', { width: w, height: ht }); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, w, ht);
  const d = g.getImageData(0, 0, w, ht).data; const N = w * ht; const lum = new Uint8Array(N); const hist = new Array(256).fill(0);
  for (let i = 0; i < N; i++) { const l = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) | 0; lum[i] = l; hist[l]++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sb = 0, wb = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) { wb += hist[i]; if (!wb) continue; const wf = N - wb; if (!wf) break; sb += i * hist[i];
    const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) ** 2; if (v > best) { best = v; t = i; } }
  // largest 4-connected bright component
  const label = new Int32Array(N); const queue = new Int32Array(N); let bestId = 0, bestSize = 0, id = 0;
  for (let s = 0; s < N; s++) {
    if (label[s] || lum[s] <= t) continue;
    id++; let head = 0, tail = 0; queue[tail++] = s; label[s] = id;
    while (head < tail) {
      const p = queue[head++]; const x = p % w;
      for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) if (q >= 0 && q < N && !label[q] && lum[q] > t) { label[q] = id; queue[tail++] = q; }
    }
    if (tail > bestSize) { bestSize = tail; bestId = id; }
  }
  if (bestSize < N * 0.15 || bestSize > N * 0.97) return null;
  let tl = [0, 0, Infinity], tr = [0, 0, -Infinity], br = [0, 0, -Infinity], bl = [0, 0, Infinity], cx = 0, cy = 0;
  for (let p = 0; p < N; p++) {
    if (label[p] !== bestId) continue;
    const x = p % w, y = (p / w) | 0; cx += x; cy += y;
    if (x + y < tl[2]) tl = [x, y, x + y];
    if (x + y > br[2]) br = [x + 1, y + 1, x + y];
    if (x - y > tr[2]) tr = [x + 1, y, x - y];
    if (x - y < bl[2]) bl = [x, y + 1, x - y];
  }
  cx /= bestSize; cy /= bestSize;
  // pull each corner 0.6% toward the middle so no strip of table is left at the edge
  const q = [tl, tr, br, bl].map(([x, y]) => [(x + (cx - x) * 0.006) / k, (y + (cy - y) * 0.006) / k]);
  return isConvex(q) ? q : null;
}
// Projective map from the unit square to the quad (Heckbert): (u,v) in [0,1]² → (x,y).
function squareToQuad(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx3 = x0 - x1 + x2 - x3, dy3 = y0 - y1 + y2 - y3;
  let a, b, c, d, e, f, g = 0, hh = 0;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) { a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0; }
  else {
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2; const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den; hh = (dx1 * dy3 - dx3 * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + hh * x3; c = x0; d = y1 - y0 + g * y1; e = y3 - y0 + hh * y3; f = y0;
  }
  return (u, v) => { const z = g * u + hh * v + 1; return [(a * u + b * v + c) / z, (d * u + e * v + f) / z]; };
}
// The quad straightened into a rectangle as wide as its longer horizontal edge and as tall as its
// longer vertical edge, scaled so the longest side is at most `max`. Bilinear sampling.
function warpQuad(src, q, max) {
  const dist = (p, r) => Math.hypot(p[0] - r[0], p[1] - r[1]);
  let W = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, max / Math.max(W, H)); W = Math.max(1, Math.round(W * k)); H = Math.max(1, Math.round(H * k));
  const sw = src.width, sh = src.height; const sd = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
  const map = squareToQuad(q); const out = new ImageData(W, H); const o = out.data;
  for (let j = 0; j < H; j++) {
    const v = (j + 0.5) / H;
    for (let i = 0; i < W; i++) {
      let [x, y] = map((i + 0.5) / W, v); x = clamp(x - 0.5, 0, sw - 1.001); y = clamp(y - 0.5, 0, sh - 1.001);
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0; const p = (y0 * sw + x0) * 4, pd = p + sw * 4; const t = (j * W + i) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = sd[p + ch] + (sd[p + 4 + ch] - sd[p + ch]) * fx, bot = sd[pd + ch] + (sd[pd + 4 + ch] - sd[pd + ch]) * fx;
        o[t + ch] = top + (bot - top) * fy;
      }
      o[t + 3] = 255;
    }
  }
  const c = h('canvas', { width: W, height: H }); c.getContext('2d').putImageData(out, 0, 0);
  return c;
}
// The photo straightened to its corners (when `crop`), rotated, scaled so its longest side is at most
// `max` pixels, with the colour mode applied. Previews read the small copy.
function renderPhoto(ph, mode, max, crop = true) {
  const src = max <= 700 ? ph.small : ph.canvas; const s = src.width / ph.canvas.width;
  let base;
  if (crop && ph.quad) base = warpQuad(src, ph.quad.map(([x, y]) => [x * s, y * s]), max);
  else {
    const k = Math.min(1, max / Math.max(src.width, src.height));
    base = h('canvas', { width: Math.round(src.width * k), height: Math.round(src.height * k) });
    base.getContext('2d').drawImage(src, 0, 0, base.width, base.height);
  }
  const turn = ph.rot % 180 !== 0;
  const c = h('canvas', { width: turn ? base.height : base.width, height: turn ? base.width : base.height });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.translate(c.width / 2, c.height / 2); g.rotate(ph.rot * Math.PI / 180); g.drawImage(base, -base.width / 2, -base.height / 2);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (mode !== 'color') enhancePhoto(c, mode);
  return c;
}
// Full-screen editor for the four paper corners. Resolves true when the user confirms.
function editCorners(ph) {
  return new Promise((res) => {
    const src = ph.canvas; const W = src.width, H = src.height;
    let quad = (ph.quad || fullQuad(src)).map((p) => p.slice());
    const NAMES = ['kiri atas', 'kanan atas', 'kanan bawah', 'kiri bawah'];
    const view = h('canvas', { class: 'corner-photo' });
    const svg = sv('svg', { class: 'corner-svg' });
    const shade = sv('path', { class: 'corner-shade', 'fill-rule': 'evenodd' });
    const poly = sv('polygon', { class: 'corner-poly' });
    svg.append(shade, poly);
    const handles = quad.map((_, i) => {
      const g = sv('g', { class: 'corner-handle', tabindex: '0', role: 'button', 'aria-label': `Sudut ${NAMES[i]}. Geser dengan tombol panah.` });
      g.append(sv('circle', { r: 26, class: 'hit' }), sv('circle', { r: 12, class: 'dot' }));
      svg.append(g); return g;
    });
    const loupe = h('canvas', { class: 'corner-loupe', width: 240, height: 240, hidden: true });
    const stage = h('div', { class: 'corner-stage' }, view, svg, loupe);
    const dlg = h('dialog', { class: 'corner-dlg', 'aria-label': 'Atur sudut kertas' });
    let s = 1;
    const msg = h('p', { class: 'corner-msg', role: 'alert' }); // toasts sit under this full-screen dialog
    const finish = (ok) => { dlg.close(); dlg.remove(); removeEventListener('resize', layout); res(ok); };
    const paint = () => {
      const P = quad.map(([x, y]) => [x * s, y * s]);
      const pts = P.map((p) => p.join(',')).join(' ');
      poly.setAttribute('points', pts);
      shade.setAttribute('d', `M0 0H${W * s}V${H * s}H0Z M${P.map((p) => p.join(' ')).join(' L')}Z`);
      handles.forEach((g, i) => g.setAttribute('transform', `translate(${P[i][0]} ${P[i][1]})`));
    };
    function layout() {
      const maxW = stage.parentElement.clientWidth, maxH = Math.max(200, innerHeight - 270);
      s = Math.min(maxW / W, maxH / H);
      const cw = Math.round(W * s), ch = Math.round(H * s); const dpr = devicePixelRatio || 1;
      view.width = Math.round(cw * dpr); view.height = Math.round(ch * dpr); view.style.width = cw + 'px'; view.style.height = ch + 'px';
      view.getContext('2d').drawImage(src, 0, 0, view.width, view.height);
      stage.style.width = cw + 'px'; stage.style.height = ch + 'px';
      svg.setAttribute('width', cw); svg.setAttribute('height', ch); svg.setAttribute('viewBox', `0 0 ${cw} ${ch}`);
      paint();
    }
    const showLoupe = (i) => {
      const [x, y] = quad[i]; const lg = loupe.getContext('2d');
      const side = 40 / s; // the loupe (120 CSS px) shows 40 CSS px around the corner: 3× zoom
      lg.fillStyle = '#222'; lg.fillRect(0, 0, 240, 240);
      lg.drawImage(src, x - side / 2, y - side / 2, side, side, 0, 0, 240, 240);
      lg.strokeStyle = '#c0461f'; lg.lineWidth = 3; lg.beginPath(); lg.moveTo(120, 96); lg.lineTo(120, 144); lg.moveTo(96, 120); lg.lineTo(144, 120); lg.stroke();
      loupe.hidden = false; loupe.classList.toggle('right', x * s < stage.clientWidth / 2 && y * s < 150);
    };
    let active = -1;
    stage.addEventListener('pointerdown', (e) => {
      const r = stage.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top;
      let best = -1, bd = 44;
      quad.forEach(([x, y], i) => { const dd = Math.hypot(x * s - px, y * s - py); if (dd < bd) { bd = dd; best = i; } });
      if (best < 0) return;
      active = best; stage.setPointerCapture(e.pointerId); handles[best].classList.add('active'); showLoupe(best);
    });
    stage.addEventListener('pointermove', (e) => {
      if (active < 0) return;
      const r = stage.getBoundingClientRect();
      quad[active] = [clamp((e.clientX - r.left) / s, 0, W), clamp((e.clientY - r.top) / s, 0, H)];
      paint(); showLoupe(active); msg.textContent = '';
    });
    const end = () => { if (active >= 0) handles[active].classList.remove('active'); active = -1; loupe.hidden = true; };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    handles.forEach((g, i) => g.addEventListener('keydown', (e) => {
      const step = Math.max(W, H) * (e.shiftKey ? 0.02 : 0.004);
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!dir) return;
      e.preventDefault(); quad[i] = [clamp(quad[i][0] + dir[0] * step, 0, W), clamp(quad[i][1] + dir[1] * step, 0, H)]; paint();
    }));
    dlg.append(h('div', { class: 'corner-body' },
      h('h2', {}, 'Atur sudut kertas'),
      h('p', { class: 'muted' }, 'Geser keempat titik ke sudut kertas. Foto akan diluruskan sehingga hanya kertasnya yang menjadi halaman.'),
      h('div', { class: 'corner-wrap' }, stage), msg,
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => { const q = findQuad(src); quad = q || fullQuad(src); paint(); msg.textContent = q ? '' : 'Tepi kertas tidak terdeteksi. Geser titik secara manual.'; } }, 'Deteksi otomatis'),
        h('button', { type: 'button', class: 'btn', onclick: () => { quad = fullQuad(src); paint(); msg.textContent = ''; } }, 'Seluruh foto')),
      h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => finish(false) }, 'Batal'),
        h('button', { type: 'button', class: 'btn primary', id: 'cornerDone', onclick: () => {
          if (!isConvex(quad)) { msg.textContent = 'Keempat titik harus membentuk segi empat: kiri atas, kanan atas, kanan bawah, kiri bawah.'; return; }
          ph.quad = quad; finish(true);
        } }, 'Selesai'))));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    document.body.append(dlg); dlg.showModal(); layout(); addEventListener('resize', layout);
  });
}
// Document clean-up: estimate the paper colour on a coarse grid (bright pixels of each block), smooth it,
// and divide every pixel by it. That removes shadows and uneven light and turns the paper white.
function enhancePhoto(c, mode) {
  const w = c.width, ht = c.height; const g = c.getContext('2d', { willReadFrequently: true });
  const im = g.getImageData(0, 0, w, ht); const d = im.data;
  if (mode === 'gray') {
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    g.putImageData(im, 0, 0); return;
  }
  const B = Math.max(8, Math.round(Math.max(w, ht) / 48)); const gw = Math.ceil(w / B), gh = Math.ceil(ht / B);
  let bg = new Float32Array(gw * gh * 3);
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
    const x0 = bx * B, y0 = by * B, x1 = Math.min(w, x0 + B), y1 = Math.min(ht, y0 + B);
    let sum = 0, n = 0;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * w + x) * 4; sum += d[i] + d[i + 1] + d[i + 2]; n++; }
    const mean = sum / n; let r = 0, gg = 0, b = 0, m = 0;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * w + x) * 4; if (d[i] + d[i + 1] + d[i + 2] >= mean) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; m++; } }
    const o = (by * gw + bx) * 3; bg[o] = r / m; bg[o + 1] = gg / m; bg[o + 2] = b / m;
  }
  const pass = (src, pick) => { // 3×3 neighbourhood: max (drops dark text blocks) or mean (smooths)
    const out = new Float32Array(src.length);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let ch = 0; ch < 3; ch++) {
      let acc = pick === 'max' ? 0 : 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= gh || xx >= gw) continue;
        const v = src[(yy * gw + xx) * 3 + ch]; if (pick === 'max') acc = Math.max(acc, v); else { acc += v; n++; }
      }
      out[(y * gw + x) * 3 + ch] = pick === 'max' ? acc : acc / n;
    }
    return out;
  };
  bg = pass(pass(pass(bg, 'max'), 'mean'), 'mean');
  const lo = 0.12, hi = 0.9;
  for (let y = 0; y < ht; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / B - 0.5)); const y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / B - 0.5)); const x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
      const i = (y * w + x) * 4; const v = [0, 0, 0];
      for (let ch = 0; ch < 3; ch++) {
        const a = bg[(y0 * gw + x0) * 3 + ch], b = bg[(y0 * gw + x1) * 3 + ch], cc = bg[(y1 * gw + x0) * 3 + ch], dd = bg[(y1 * gw + x1) * 3 + ch];
        const p = Math.max(24, (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + dd * tx) * ty);
        const n = Math.min(1.2, d[i + ch] / p); v[ch] = 255 * Math.min(1, Math.max(0, (n - lo) / (hi - lo)));
      }
      if (mode === 'bw') { const l = 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 175 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = l; }
      else { d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; }
    }
  }
  g.putImageData(im, 0, 0);
}
async function photosToPdf(photos, o, progress) {
  const d = await PDFDocument.create({ updateMetadata: false });
  d.setCreationDate(new Date()); d.setProducer('Pena PDF (prototipe)'); d.setCreator('Pena PDF');
  for (let i = 0; i < photos.length; i++) {
    if (progress) progress(i + 1, photos.length);
    const c = renderPhoto(photos[i], o.mode, 2200, o.crop);
    const png = o.mode === 'bw';
    const blob = await new Promise((r) => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.85));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const img = png ? await d.embedPng(bytes) : await d.embedJpg(bytes);
    let pw, ph;
    if (o.size === 'fit') { const k = 842 / Math.max(c.width, c.height); pw = c.width * k; ph = c.height * k; }
    else { [pw, ph] = PAGE_SIZES[o.size]; if (c.width > c.height) [pw, ph] = [ph, pw]; }
    const m = o.size === 'fit' ? 0 : o.margin;
    const k = Math.min((pw - 2 * m) / c.width, (ph - 2 * m) / c.height); const w = c.width * k, hh = c.height * k;
    d.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
    await nextFrame();
  }
  return d.save();
}
function photoInput(camera, cb) {
  const inp = h('input', { type: 'file', accept: 'image/*', multiple: camera ? null : true, capture: camera ? 'environment' : null, hidden: true });
  inp.addEventListener('change', () => { const fs = [...inp.files]; inp.remove(); if (fs.length) cb(fs); });
  document.body.append(inp); inp.click();
}
async function photoDialog() {
  const photos = [];
  const hasDoc = S.pages.length > 0;
  const v = await customDialog('Foto ke PDF', 'Ambil foto dokumen dengan kamera atau pilih dari galeri. Setiap foto menjadi satu halaman.', (body) => {
    const mode = h('select', {}, PHOTO_MODES.map(([k, l]) => opt(k, l)));
    const size = h('select', {}, opt('a4', 'A4'), opt('f4', 'F4 / Folio'), opt('letter', 'Letter'), opt('fit', 'Sesuai ukuran foto'));
    const margin = h('select', {}, opt('0', 'Tanpa margin'), opt('20', 'Margin kecil (7 mm)'));
    const target = h('select', {}, opt('new', 'Dokumen baru'), opt('append', 'Tambahkan di akhir dokumen ini'));
    const crop = h('input', { type: 'checkbox', checked: true }); crop.checked = true;
    const grid = h('ol', { class: 'photo-grid', 'aria-label': 'Foto' });
    const count = h('span', { class: 'muted' });
    const draw = () => {
      grid.textContent = '';
      count.textContent = photos.length ? `${photos.length} foto` : 'Belum ada foto';
      photos.forEach((ph, i) => {
        const prev = renderPhoto(ph, mode.value, 240, crop.checked); prev.setAttribute('aria-hidden', 'true');
        const corners = async () => { if (await editCorners(ph)) { crop.checked = true; draw(); } };
        const act = (label, ic, fn, dis) => h('button', { type: 'button', class: 'tt', title: label, 'aria-label': `${label} (foto ${i + 1})`, disabled: dis || null, html: icon(ic), onclick: async () => { await fn(); draw(); } });
        grid.append(h('li', {},
          h('button', { type: 'button', class: 'photo-prev', title: 'Atur sudut kertas', 'aria-label': `Atur sudut kertas foto ${i + 1}`, onclick: corners }, prev),
          h('span', { class: 'photo-no' }, String(i + 1)),
          h('div', { class: 'photo-tools' },
            act('Geser ke kiri', 'left', () => photos.splice(i - 1, 0, ...photos.splice(i, 1)), i === 0),
            act('Atur sudut', 'crop', corners),
            act('Putar', 'rotr', () => { ph.rot = (ph.rot + 90) % 360; }),
            act('Geser ke kanan', 'right', () => photos.splice(i + 1, 0, ...photos.splice(i, 1)), i === photos.length - 1),
            act('Hapus', 'trash', () => photos.splice(i, 1)))));
      });
    };
    const add = (camera) => photoInput(camera, async (files) => {
      count.textContent = 'Memuat foto…';
      for (const f of files) { try { photos.push(await loadPhoto(f)); } catch { toast(`${f.name} tidak bisa dibaca sebagai gambar.`, 'error'); } }
      draw();
    });
    mode.addEventListener('change', draw); crop.addEventListener('change', draw);
    body.append(
      h('div', { class: 'btn-row photo-add' },
        h('button', { type: 'button', class: 'btn primary', id: 'photoCamera', onclick: () => add(true), html: icon('camera') + '<span>Ambil foto</span>' }),
        h('button', { type: 'button', class: 'btn', id: 'photoGallery', onclick: () => add(false), html: icon('image') + '<span>Dari galeri</span>' }),
        count),
      grid,
      h('p', { class: 'muted photo-hint' }, 'Ketuk foto untuk menggeser titik sudut kertas.'),
      h('label', { class: 'check' }, crop, 'Luruskan & potong ke tepi kertas'),
      fld('Mode warna', mode),
      h('div', { class: 'grid2' }, fld('Ukuran kertas', size), fld('Margin', margin)),
      ...(hasDoc ? [fld('Hasil', target)] : []));
    draw();
    // On a phone, open the camera straight away: this click is still the user's tap.
    if (matchMedia('(pointer: coarse)').matches) add(true);
    return () => {
      if (!photos.length) throw new Error('Ambil atau pilih minimal satu foto.');
      return { mode: mode.value, crop: crop.checked, size: size.value, margin: Number(margin.value), target: hasDoc ? target.value : 'new' };
    };
  }, 'Buat PDF');
  if (!v) return;
  if (v.target === 'new' && S.dirty && !confirm('Perubahan pada dokumen ini belum disimpan. Tetap buat dokumen baru?')) return;
  busy('Memproses foto…'); await nextFrame();
  try {
    const bytes = await photosToPdf(photos, v, (i, n) => { $('#busyMsg').textContent = `Memproses foto ${i} dari ${n}…`; });
    const stamp = new Date(); const p2 = (n) => String(n).padStart(2, '0');
    const name = `pindaian-${stamp.getFullYear()}${p2(stamp.getMonth() + 1)}${p2(stamp.getDate())}-${p2(stamp.getHours())}${p2(stamp.getMinutes())}.pdf`;
    if (v.target === 'append') {
      const si = await loadSource(name, bytes); busy(false);
      await insertEntriesAt(entriesFor(si), S.pages.length, 'kamera');
    } else {
      busy(false); await openDocument(name, bytes); // also suggests OCR, since the pages are images
    }
  } catch (e) { console.error(e); toast('Gagal membuat PDF dari foto: ' + e.message, 'error'); }
  finally { busy(false); }
}

// ---------- compress ----------
const COMPRESS_LEVELS = {
  lossless: { label: 'Tanpa kehilangan kualitas: rapikan struktur saja', dpi: 0 },
  medium: { label: 'Seimbang: gambar maks. 150 DPI, JPEG 75%', dpi: 150, q: 0.75 },
  strong: { label: 'Ukuran terkecil: gambar maks. 96 DPI, JPEG 55%', dpi: 96, q: 0.55 },
};
const PN = (n) => PDFName.of(n);
const DECODABLE = new Set(['FlateDecode', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode']);
const fmtBytes = (n) => n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' MB';
const nameOf = (o) => (o instanceof PDFName ? o.decodeText() : '');
const numOf = (d, k, def) => { const v = d && d.lookup(PN(k)); return v instanceof PDFNumber ? v.asNumber() : def; };
function filtersOf(dict) {
  const f = dict.lookup(PN('Filter'));
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) return f.asArray().map(nameOf);
  return [];
}
function lastDecodeParms(dict) {
  const p = dict.lookup(PN('DecodeParms'));
  if (p instanceof PDFDict) return p;
  if (p instanceof PDFArray) { for (let i = p.size() - 1; i >= 0; i--) { const v = p.lookup(i); if (v instanceof PDFDict) return v; } }
  return null;
}
function colorComps(cs) {
  if (cs instanceof PDFName) return { DeviceRGB: 3, DeviceGray: 1, CalRGB: 3, CalGray: 1 }[cs.decodeText()] || 0;
  if (cs instanceof PDFArray) {
    const k = nameOf(cs.lookup(0));
    if (k === 'CalRGB') return 3;
    if (k === 'CalGray') return 1;
    if (k === 'ICCBased') { const st = cs.lookup(1); const n = st && st.dict ? numOf(st.dict, 'N', 0) : 0; return n === 1 || n === 3 ? n : 0; }
  }
  return 0; // CMYK, Indexed, Separation, Lab…: left unchanged
}
// Undo PNG predictors (Predictor 10–15) of a decoded Flate/LZW stream.
function unpredictPng(data, colors, bpc, cols) {
  const bpp = Math.max(1, Math.ceil(colors * bpc / 8)), row = Math.ceil(colors * bpc * cols / 8);
  const rows = Math.floor(data.length / (row + 1)); const out = new Uint8Array(rows * row);
  let prev = new Uint8Array(row);
  for (let r = 0; r < rows; r++) {
    const t = data[r * (row + 1)], src = data.subarray(r * (row + 1) + 1, (r + 1) * (row + 1)), cur = out.subarray(r * row, (r + 1) * row);
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0; let x = src[i];
      if (t === 1) x += a; else if (t === 2) x += b; else if (t === 3) x += (a + b) >> 1;
      else if (t === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); x += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } else if (t !== 0) return null;
      cur[i] = x & 255;
    }
    prev = cur;
  }
  return out;
}
async function deflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
// Image XObjects used by each page (also inside form XObjects), with the page's longest side in inches.
function collectImages(doc) {
  const ctx = doc.context, found = new Map();
  const walk = (res, inches, depth, seen) => {
    if (!(res instanceof PDFDict) || depth > 5) return;
    const xo = res.lookup(PN('XObject')); if (!(xo instanceof PDFDict)) return;
    for (const [, ref] of xo.entries()) {
      if (!(ref instanceof PDFRef)) continue;
      const obj = ctx.lookup(ref); if (!(obj instanceof PDFRawStream)) continue;
      const sub = nameOf(obj.dict.lookup(PN('Subtype')));
      if (sub === 'Image') found.set(ref, Math.max(found.get(ref) || 0, inches));
      else if (sub === 'Form' && !seen.has(ref)) { seen.add(ref); walk(obj.dict.lookup(PN('Resources')), inches, depth + 1, seen); }
    }
  };
  for (const page of doc.getPages()) { const { width, height } = page.getSize(); walk(page.node.Resources(), Math.max(width, height) / 72, 0, new Set()); }
  return found;
}
// Re-encode one image as a JPEG no larger than `dpi` at full-page size. Returns bytes saved (0 = unchanged).
async function recompressImage(ctx, ref, inches, lv) {
  const s = ctx.lookup(ref); const d = s.dict;
  const im = d.lookup(PN('ImageMask'));
  if ((im && im.asBoolean && im.asBoolean()) || d.lookup(PN('Mask')) || d.lookup(PN('Decode'))) return 0;
  const w = numOf(d, 'Width', 0), ht = numOf(d, 'Height', 0), bpc = numOf(d, 'BitsPerComponent', 8);
  const comps = colorComps(d.lookup(PN('ColorSpace')));
  if (!comps || !w || !ht || w * ht > 30e6) return 0;
  const filters = filtersOf(d);
  const scale = Math.min(1, Math.round(inches * lv.dpi) / Math.max(w, ht));
  const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(ht * scale));
  const opts = { resizeWidth: tw, resizeHeight: th, resizeQuality: 'high' };
  let bmp;
  if (filters.length === 1 && filters[0] === 'DCTDecode') {
    bmp = await createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' }), opts);
  } else if (filters.every((f) => DECODABLE.has(f)) && bpc === 8) {
    let raw = filters.length ? decodePDFRawStream(s).decode() : s.contents;
    const parms = lastDecodeParms(d); const pred = numOf(parms, 'Predictor', 1);
    if (pred >= 10) raw = unpredictPng(raw, numOf(parms, 'Colors', 1), numOf(parms, 'BitsPerComponent', 8), numOf(parms, 'Columns', 1));
    else if (pred !== 1) return 0;
    if (!raw || raw.length < w * ht * comps) return 0;
    const id = new ImageData(w, ht); const px = id.data;
    for (let i = 0, j = 0, o = 0; i < w * ht; i++, j += comps, o += 4) {
      if (comps === 1) px[o] = px[o + 1] = px[o + 2] = raw[j]; else { px[o] = raw[j]; px[o + 1] = raw[j + 1]; px[o + 2] = raw[j + 2]; }
      px[o + 3] = 255;
    }
    bmp = await createImageBitmap(id, opts);
  } else return 0;
  const c = document.createElement('canvas'); c.width = tw; c.height = th;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, tw, th); g.drawImage(bmp, 0, 0); bmp.close();
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', lv.q));
  const jpg = new Uint8Array(await blob.arrayBuffer());
  if (jpg.length >= s.contents.length * 0.9) return 0; // not worth the quality loss
  const ns = ctx.stream(jpg, { Type: 'XObject', Subtype: 'Image', Width: tw, Height: th, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' });
  for (const k of ['SMask', 'Intent', 'Interpolate']) { const v = d.get(PN(k)); if (v) ns.dict.set(PN(k), v); }
  ctx.assign(ref, ns);
  return s.contents.length - jpg.length;
}
function replaceRefs(o, map) {
  if (o instanceof PDFRef) return map.get(o) || o;
  if (o instanceof PDFDict) { for (const [k, v] of o.entries()) { const n = replaceRefs(v, map); if (n !== v) o.set(k, n); } }
  else if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) { const v = o.get(i), n = replaceRefs(v, map); if (n !== v) o.set(i, n); } }
  else if (o instanceof PDFRawStream) replaceRefs(o.dict, map);
  return o;
}
// Merge byte-identical streams (fonts, images, … repeated across merged files).
function dedupeStreams(ctx) {
  let merged = 0;
  for (let pass = 0; pass < 3; pass++) {
    const seen = new Map(), map = new Map();
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream) || obj.contents.length < 64) continue;
      const b = obj.contents; let hsh = 2166136261;
      for (let i = 0; i < b.length; i += 7) hsh = Math.imul(hsh ^ b[i], 16777619);
      const key = obj.dict.toString() + '|' + b.length + '|' + hsh;
      const prev = seen.get(key);
      if (prev && ctx.lookup(prev).contents.every((x, i) => x === b[i])) map.set(ref, prev); else if (!prev) seen.set(key, ref);
    }
    if (!map.size) break;
    for (const [, obj] of ctx.enumerateIndirectObjects()) replaceRefs(obj, map);
    for (const v of Object.values(ctx.trailerInfo)) if (v) replaceRefs(v, map);
    for (const r of map.keys()) ctx.delete(r);
    merged += map.size;
  }
  return merged;
}
// Delete objects not reachable from the trailer.
function dropUnreachable(ctx) {
  const live = new Set(), stack = Object.values(ctx.trailerInfo).filter(Boolean);
  while (stack.length) {
    let o = stack.pop();
    if (o instanceof PDFRef) { if (live.has(o)) continue; live.add(o); o = ctx.lookup(o); }
    if (o instanceof PDFRawStream) o = o.dict;
    if (o instanceof PDFDict) for (const [, v] of o.entries()) stack.push(v);
    else if (o instanceof PDFArray) stack.push(...o.asArray());
  }
  let n = 0; for (const [ref] of ctx.enumerateIndirectObjects()) if (!live.has(ref)) { ctx.delete(ref); n++; }
  return n;
}
async function compressPdf(bytes, lv, progress) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  for (const page of doc.getPages()) for (const k of ['Thumb', 'PieceInfo']) page.node.delete(PN(k));
  let images = 0;
  if (lv.dpi) {
    const found = [...collectImages(doc)];
    for (let i = 0; i < found.length; i++) {
      if (progress) progress(`Mengompres gambar ${i + 1} dari ${found.length}…`);
      try { if (await recompressImage(ctx, found[i][0], found[i][1], lv)) images++; } catch (e) { console.warn('gambar dilewati', e); }
    }
  }
  if (progress) progress('Merapikan struktur…');
  const dups = dedupeStreams(ctx);
  dropUnreachable(ctx);
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(PN('Filter')) || obj.contents.length < 256) continue;
    if (nameOf(obj.dict.lookup(PN('Type'))) === 'Metadata') continue;
    const z = await deflate(obj.contents);
    if (z.length < obj.contents.length * 0.95) { obj.dict.set(PN('Filter'), PN('FlateDecode')); ctx.assign(ref, PDFRawStream.of(obj.dict, z)); }
  }
  return { bytes: await doc.save({ useObjectStreams: true }), images, dups };
}
async function compressDialog() {
  if (!S.pages.length) return;
  commitEditor();
  const v = await formDialog('Kompres PDF', [
    { key: 'level', label: 'Tingkat kompresi', type: 'select', value: 'medium', options: Object.entries(COMPRESS_LEVELS).map(([value, l]) => ({ value, label: l.label })) },
  ], 'Kompres & simpan', 'Hasilnya diunduh sebagai file baru. Dokumen yang sedang dibuka tidak berubah. Teks, anotasi, dan hasil OCR tetap utuh; yang dikecilkan hanya gambar.');
  if (!v) return;
  const lv = COMPRESS_LEVELS[v.level];
  const used = new Set(S.pages.flatMap((p) => p.annots.filter((a) => a.type === 'text' && SYS_FONTS[a.font]).map((a) => a.font)));
  for (const key of used) await ensureFontFiles(key, false);
  busy('Menyiapkan dokumen…'); await nextFrame();
  try {
    const built = await buildPdf(S.pages, (i, n) => { $('#busyMsg').textContent = `Menyiapkan halaman ${i} dari ${n}…`; });
    const { bytes, images } = await compressPdf(built, lv, (m) => { $('#busyMsg').textContent = m; });
    const srcs = [...new Set(S.pages.filter((p) => !p.blank).map((p) => p.src))];
    const before = srcs.length === 1 && S.pages.every((p) => !p.blank) ? S.sources[srcs[0]].bytes.length : built.length;
    const best = bytes.length < built.length ? bytes : built;
    const pct = Math.round((1 - best.length / before) * 100);
    const msg = pct > 0
      ? `${fmtBytes(before)} → ${fmtBytes(best.length)}: ${pct}% lebih kecil${images ? `, ${images} gambar dikecilkan` : ''}.`
      : `Hasil ${fmtBytes(best.length)}. File ini sudah ringkas, tidak bisa dikecilkan lagi${lv.dpi ? '' : '; coba tingkat Seimbang'}.`;
    busy(false);
    // Download from a fresh click: after a long task the browser no longer counts the first click
    // and may block the file as an unrequested download.
    if (await formDialog('Kompresi selesai', [], 'Unduh PDF', msg)) { download(best, baseName() + '-kompres.pdf'); toast('PDF terkompres diunduh: ' + msg); }
  } catch (e) { console.error(e); toast('Gagal mengompres: ' + e.message, 'error'); }
  finally { busy(false); }
}

// ---------- page operations ----------
function targetPages() { return S.selPages.size ? S.pages.filter((p) => S.selPages.has(p.uid)) : (S.pages[S.cur] ? [S.pages[S.cur]] : []); }
function rotatePages(delta) { for (const p of targetPages()) p.rot = (((p.rot + delta) % 360) + 360) % 360; pushHistory(); rebuild(true); }
function rotateOne(p, delta) { p.rot = (((p.rot + delta) % 360) + 360) % 360; pushHistory(); rebuild(true); }
function removePageIndices(idxs) {
  const del = new Set(idxs.map((i) => S.pages[i].uid));
  if (!del.size) return;
  if (del.size >= S.pages.length) { toast('Dokumen harus menyisakan minimal satu halaman.', 'error'); return; }
  S.pages = S.pages.filter((p) => !del.has(p.uid)); S.selPages.clear();
  S.cur = clamp(Math.min(...idxs), 0, S.pages.length - 1);
  pushHistory(); rebuild(true); toast(`${del.size} halaman dihapus. Tekan Ctrl+Z untuk membatalkan.`);
}
function deletePages() { removePageIndices(targetPages().map((p) => S.pages.indexOf(p))); }
function deleteOne(p) { removePageIndices([S.pages.indexOf(p)]); }
function currentPageSize() {
  const ref = S.pages[S.cur]; if (!ref) return PAGE_SIZES.a4.slice();
  const vp = viewport(ref, 1); return [vp.width, vp.height];
}
function insertBlankAt(at) { insertEntriesAt([blankEntry(...currentPageSize())], at); }
function insertBlank() { insertBlankAt(S.cur + 1); }
async function insertEntriesAt(entries, at, from) {
  S.pages.splice(at, 0, ...entries);
  S.selPages = new Set(entries.map((e) => e.uid)); S.cur = at;
  pushHistory(); await rebuild(true);
  if (!S.organizer) scrollToPage(at);
  toast(`${entries.length} halaman disisipkan${from ? ` dari ${from}` : ''} di posisi ${at + 1}.`);
}

// ---------- page dialogs ----------
const opt = (v, l) => h('option', { value: v }, l);
const fld = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control);
function pickFiles(accept, multiple, cb) {
  const inp = h('input', { type: 'file', accept, multiple: multiple || null, hidden: true });
  inp.addEventListener('change', () => { const fs = [...inp.files]; inp.remove(); if (fs.length) cb(fs); });
  document.body.append(inp); inp.click();
}
// A modal whose build(body) returns collect(); collect returns the result or throws an Error shown to the user.
function customDialog(title, note, build, okLabel = 'Terapkan') {
  return new Promise((res) => {
    const d = $('#dlg'); d.textContent = '';
    const body = h('div');
    const form = h('form', { class: 'dlg-form' }, h('h2', {}, title), note ? h('p', {}, note) : null, body);
    const collect = build(body);
    form.append(h('div', { class: 'dlg-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => { d.close(); res(null); } }, 'Batal'),
      h('button', { type: 'submit', class: 'btn primary' }, okLabel)));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try { const v = await collect(); if (v == null) return; d.close(); res(v); } catch (e) { toast(e.message, 'error'); }
    });
    d.addEventListener('cancel', () => res(null), { once: true });
    d.append(form); d.showModal();
    const first = form.querySelector('select,input,button'); if (first) first.focus();
  });
}
function positionControls(defIdx = S.cur, defWhere = 'after') {
  const N = S.pages.length;
  const where = h('select', { 'aria-label': 'Posisi' }, opt('after', 'Setelah halaman'), opt('before', 'Sebelum halaman'), opt('start', 'Di awal dokumen'), opt('end', 'Di akhir dokumen'));
  where.value = defWhere;
  const num = h('input', { type: 'number', min: 1, max: Math.max(1, N), value: clamp(defIdx + 1, 1, Math.max(1, N)), 'aria-label': 'Nomor halaman' });
  const upd = () => { num.hidden = !(where.value === 'after' || where.value === 'before'); };
  where.addEventListener('change', upd); upd();
  return {
    el: h('div', { class: 'field' }, h('span', {}, 'Posisi'), h('div', { class: 'inline-row' }, where, num)),
    get: () => {
      if (where.value === 'start') return 0;
      if (where.value === 'end') return N;
      const n = Math.round(Number(num.value));
      if (!(n >= 1 && n <= N)) throw new Error(`Nomor halaman harus 1–${N}.`);
      return where.value === 'before' ? n - 1 : n;
    },
  };
}
function pageSelectControls(label = 'Halaman yang diambil') {
  const mode = h('select', { 'aria-label': label }, opt('all', 'Semua halaman'), opt('odd', 'Halaman ganjil'), opt('even', 'Halaman genap'), opt('range', 'Rentang…'));
  const range = h('input', { type: 'text', placeholder: 'mis. 1-3, 5', 'aria-label': 'Rentang halaman' });
  const upd = () => { range.hidden = mode.value !== 'range'; if (!range.hidden) range.focus(); };
  mode.addEventListener('change', upd); range.hidden = true;
  return {
    el: h('div', { class: 'field' }, h('span', {}, label), h('div', { class: 'inline-row' }, mode, range)),
    get: (N) => {
      const all = [...Array(N).keys()];
      if (mode.value === 'all') return all;
      if (mode.value === 'odd') return all.filter((i) => i % 2 === 0);
      if (mode.value === 'even') return all.filter((i) => i % 2 === 1);
      const r = parseRanges(range.value, N).flat(); if (!r.length) throw new Error('Isi rentang halaman.');
      return r;
    },
  };
}
function pdfPicker(onLoaded) {
  const info = h('span', { class: 'muted' }, 'Belum ada file dipilih');
  const btn = h('button', { type: 'button', class: 'btn' }, 'Pilih file PDF…');
  const state = { si: null };
  btn.addEventListener('click', () => pickFiles('application/pdf,.pdf', false, async ([f]) => {
    btn.disabled = true; info.textContent = 'Memuat…';
    try {
      state.si = await loadSource(f.name, await readFile(f));
      const n = S.sources[state.si].pdf.numPages;
      info.textContent = `${f.name} · ${n} halaman`;
      if (onLoaded) onLoaded(n);
    } catch (e) { state.si = null; info.textContent = 'Gagal memuat file'; toast(`${f.name}: ${e.message}`, 'error'); }
    finally { btn.disabled = false; }
  }));
  return { el: h('div', { class: 'field' }, h('span', {}, 'File PDF'), h('div', { class: 'inline-row' }, btn, info)), state };
}
function imagePageEntry(im, mode) {
  let pw, ph;
  if (mode === 'a4') { [pw, ph] = PAGE_SIZES.a4; if (im.w > im.h) [pw, ph] = [ph, pw]; }
  else { pw = im.w * 0.75; ph = im.h * 0.75; const k = Math.min(1, 1190 / Math.max(pw, ph)); pw *= k; ph *= k; }
  const m = mode === 'a4' ? 28 : 0; const k = Math.min((pw - 2 * m) / im.w, (ph - 2 * m) / im.h);
  const w = im.w * k, hh = im.h * k;
  const e = blankEntry(pw, ph);
  e.annots.push({ id: uid(), type: 'image', x: (pw - w) / 2, y: (ph - hh) / 2, w, h: hh, src: im.src, opacity: 1 });
  return e;
}
async function insertPagesDialog(afterIdx = S.cur) {
  const images = [];
  const v = await customDialog('Sisipkan halaman', null, (body) => {
    const kind = h('select', { 'aria-label': 'Jenis halaman' }, opt('blank', 'Halaman kosong'), opt('pdf', 'Halaman dari file PDF'), opt('image', 'Gambar sebagai halaman'));
    const [cw, ch] = currentPageSize();
    const size = h('select', {}, opt('same', 'Sama dengan halaman ini'), opt('a4', 'A4 (210 × 297 mm)'), opt('f4', 'F4 / Folio (215 × 330 mm)'), opt('letter', 'Letter (8,5 × 11 in)'), opt('legal', 'Legal (8,5 × 14 in)'), opt('a5', 'A5 (148 × 210 mm)'));
    const orient = h('select', {}, opt('portrait', 'Tegak'), opt('landscape', 'Mendatar')); orient.value = cw > ch ? 'landscape' : 'portrait';
    const count = h('input', { type: 'number', min: 1, max: 200, value: 1 });
    const blankBox = h('div', {}, fld('Ukuran kertas', size), h('div', { class: 'grid2' }, fld('Orientasi', orient), fld('Jumlah halaman', count)));
    const sel = pageSelectControls();
    const picker = pdfPicker();
    const pdfBox = h('div', { hidden: true }, picker.el, sel.el);
    const imgInfo = h('span', { class: 'muted' }, 'Belum ada gambar dipilih');
    const imgBtn = h('button', { type: 'button', class: 'btn' }, 'Pilih gambar…');
    imgBtn.addEventListener('click', () => pickFiles('image/*', true, async (files) => {
      imgInfo.textContent = 'Memuat…';
      for (const f of files) {
        try { const src = await loadImageFile(f); const img = new Image(); img.src = src; await img.decode(); images.push({ src, w: img.naturalWidth, h: img.naturalHeight }); }
        catch { toast(`${f.name} tidak bisa dibaca sebagai gambar.`, 'error'); }
      }
      imgInfo.textContent = `${images.length} gambar, masing-masing jadi satu halaman`;
    }));
    const imgFit = h('select', {}, opt('a4', 'A4, gambar dipaskan dengan margin'), opt('fit', 'Sesuai ukuran gambar'));
    const imgBox = h('div', { hidden: true }, h('div', { class: 'field' }, h('span', {}, 'Gambar (JPG, PNG, dll.)'), h('div', { class: 'inline-row' }, imgBtn, imgInfo)), fld('Ukuran halaman', imgFit));
    const pos = positionControls(afterIdx);
    kind.addEventListener('change', () => { blankBox.hidden = kind.value !== 'blank'; pdfBox.hidden = kind.value !== 'pdf'; imgBox.hidden = kind.value !== 'image'; });
    body.append(fld('Sisipkan', kind), blankBox, pdfBox, imgBox, pos.el);
    return () => {
      const at = pos.get();
      if (kind.value === 'blank') {
        let [w, hh] = size.value === 'same' ? [cw, ch] : PAGE_SIZES[size.value];
        if ((orient.value === 'landscape') !== (w > hh)) [w, hh] = [hh, w];
        const n = Math.round(Number(count.value)); if (!(n >= 1 && n <= 200)) throw new Error('Jumlah halaman harus 1–200.');
        return { at, entries: Array.from({ length: n }, () => blankEntry(w, hh)) };
      }
      if (kind.value === 'pdf') {
        const si = picker.state.si; if (si == null) throw new Error('Pilih file PDF dulu.');
        return { at, entries: sel.get(S.sources[si].pdf.numPages).map((k) => pageEntry(si, k)), from: S.sources[si].name };
      }
      if (!images.length) throw new Error('Pilih minimal satu gambar.');
      return { at, entries: images.map((im) => imagePageEntry(im, imgFit.value)) };
    };
  }, 'Sisipkan');
  if (v) await insertEntriesAt(v.entries, v.at, v.from);
}
async function mergeDialog() {
  const hasDoc = S.pages.length > 0;
  const rows = hasDoc ? [{ kind: 'current', name: S.fileName || 'Dokumen saat ini', n: S.pages.length }] : [];
  const v = await customDialog('Gabung PDF', 'Tambahkan file, atur urutannya dengan tombol naik/turun, lalu pilih halaman yang diambil dari tiap file. Kosongkan kolom halaman untuk mengambil semuanya.', (body) => {
    const list = h('ul', { class: 'merge-list', 'aria-label': 'Urutan file' });
    const status = h('p', { class: 'muted' });
    const addBtn = h('button', { type: 'button', class: 'btn' }, 'Tambah file PDF…');
    const draw = (focusSel) => {
      list.textContent = '';
      rows.forEach((r, i) => {
        const cur = r.kind === 'current';
        const range = h('input', { type: 'text', value: r.range || '', placeholder: 'Semua', 'aria-label': `Halaman dari ${r.name}` });
        range.addEventListener('input', () => { r.range = range.value; });
        const move = (d) => { [rows[i], rows[i + d]] = [rows[i + d], rows[i]]; draw(`[data-row="${i + d}"] .mv-${d < 0 ? 'up' : 'down'}`); };
        list.append(h('li', { 'data-row': i },
          h('span', { class: 'merge-no' }, String(i + 1)),
          h('div', { class: 'merge-name' }, h('strong', {}, cur ? `${r.name} (dokumen ini)` : r.name), h('small', { class: 'muted' }, `${r.n} halaman`)),
          cur ? h('span', { class: 'muted merge-range' }, 'semua') : range,
          h('button', { type: 'button', class: 'btn small mv-up', 'aria-label': `Naikkan ${r.name}`, title: 'Naik', disabled: i === 0, onclick: () => move(-1) }, '↑'),
          h('button', { type: 'button', class: 'btn small mv-down', 'aria-label': `Turunkan ${r.name}`, title: 'Turun', disabled: i === rows.length - 1, onclick: () => move(1) }, '↓'),
          h('button', { type: 'button', class: 'btn small danger', 'aria-label': `Keluarkan ${r.name} dari daftar`, title: 'Keluarkan dari daftar', disabled: cur, onclick: () => { rows.splice(i, 1); draw(); } }, '✕')));
      });
      const files = rows.filter((r) => r.kind === 'file').length;
      status.textContent = files ? `${files} file akan digabung.` : 'Belum ada file. Klik "Tambah file PDF…" (boleh pilih beberapa sekaligus).';
      if (focusSel) { const b = list.querySelector(focusSel); if (b && !b.disabled) b.focus(); }
    };
    addBtn.addEventListener('click', () => pickFiles('application/pdf,.pdf', true, async (files) => {
      addBtn.disabled = true; status.textContent = 'Memuat…';
      for (const f of files) {
        try { const si = await loadSource(f.name, await readFile(f)); rows.push({ kind: 'file', si, name: f.name, n: S.sources[si].pdf.numPages, range: '' }); }
        catch (e) { toast(`${f.name}: ${e.message}`, 'error'); }
      }
      addBtn.disabled = false; draw();
    }));
    draw();
    body.append(list, status, h('div', { class: 'btn-row' }, addBtn));
    return () => {
      const files = rows.filter((r) => r.kind === 'file');
      if (!files.length) throw new Error('Tambahkan minimal satu file PDF.');
      const out = []; let added = 0;
      for (const r of rows) {
        if (r.kind === 'current') { out.push(...S.pages); continue; }
        const idxs = (r.range || '').trim() ? parseRanges(r.range, r.n).flat() : [...Array(r.n).keys()];
        out.push(...idxs.map((k) => pageEntry(r.si, k))); added += idxs.length;
      }
      return { pages: out, added, files: files.length };
    };
  }, 'Gabungkan');
  if (!v) return;
  S.pages = v.pages; S.selPages.clear();
  if (!hasDoc) { await resetDocState(true); await startDocument('gabungan.pdf'); }
  else { pushHistory(); await rebuild(true); }
  toast(`${v.files} file digabung, ${v.added} halaman ditambahkan. Total ${S.pages.length} halaman.`);
}
async function deletePagesDialog() {
  const N = S.pages.length; const selCount = S.selPages.size;
  const v = await customDialog('Hapus halaman', null, (body) => {
    const mode = h('select', { 'aria-label': 'Halaman yang dihapus' }, selCount ? opt('sel', `Halaman terpilih (${selCount})`) : null, opt('cur', `Halaman ini (${S.cur + 1})`), opt('range', 'Rentang…'), opt('odd', 'Semua halaman ganjil'), opt('even', 'Semua halaman genap'));
    const range = h('input', { type: 'text', placeholder: 'mis. 2, 4-6', value: rangeLabel(targetPages().map((p) => S.pages.indexOf(p))) });
    const rangeF = fld(`Rentang (1–${N})`, range);
    const info = h('p', { class: 'hint', 'aria-live': 'polite' });
    const compute = () => {
      const all = [...Array(N).keys()];
      switch (mode.value) {
        case 'sel': return all.filter((i) => S.selPages.has(S.pages[i].uid));
        case 'cur': return [S.cur];
        case 'odd': return all.filter((i) => i % 2 === 0);
        case 'even': return all.filter((i) => i % 2 === 1);
        default: return [...new Set(parseRanges(range.value, N).flat())];
      }
    };
    const upd = () => {
      rangeF.hidden = mode.value !== 'range';
      try { const k = compute().length; info.textContent = `${k} dari ${N} halaman akan dihapus.${k >= N ? ' Minimal satu halaman harus tersisa.' : ''}`; }
      catch (e) { info.textContent = e.message; }
    };
    mode.addEventListener('change', upd); range.addEventListener('input', upd); upd();
    body.append(fld('Halaman yang dihapus', mode), rangeF, info);
    return () => {
      const idxs = compute();
      if (!idxs.length) throw new Error('Tidak ada halaman yang dipilih.');
      if (idxs.length >= N) throw new Error('Dokumen harus menyisakan minimal satu halaman.');
      return idxs;
    };
  }, 'Hapus');
  if (v) removePageIndices(v);
}
async function replacePagesDialog() {
  const N = S.pages.length;
  const v = await customDialog('Ganti halaman', 'Halaman yang diganti dihapus beserta anotasinya, lalu halaman dari file lain disisipkan di posisi halaman pertama yang diganti.', (body) => {
    const target = h('input', { type: 'text', value: rangeLabel(targetPages().map((p) => S.pages.indexOf(p))), placeholder: 'mis. 2-3' });
    const picker = pdfPicker(); const sel = pageSelectControls('Halaman pengganti dari file');
    body.append(fld(`Halaman di dokumen ini yang diganti (1–${N})`, target), picker.el, sel.el);
    return () => {
      const idxs = [...new Set(parseRanges(target.value, N).flat())].sort((a, b) => a - b);
      if (!idxs.length) throw new Error('Isi halaman yang akan diganti.');
      const si = picker.state.si; if (si == null) throw new Error('Pilih file PDF pengganti.');
      const take = sel.get(S.sources[si].pdf.numPages).map((k) => pageEntry(si, k));
      return { idxs, take, from: S.sources[si].name };
    };
  }, 'Ganti');
  if (!v) return;
  const del = new Set(v.idxs.map((i) => S.pages[i].uid)); const at = v.idxs[0];
  S.pages = S.pages.filter((p) => !del.has(p.uid)); S.pages.splice(at, 0, ...v.take);
  S.selPages = new Set(v.take.map((e) => e.uid)); S.cur = at;
  pushHistory(); await rebuild(true); if (!S.organizer) scrollToPage(at);
  toast(`${v.idxs.length} halaman diganti dengan ${v.take.length} halaman dari ${v.from}.`);
}
async function movePagesDialog() {
  const N = S.pages.length;
  const v = await customDialog('Pindahkan halaman', null, (body) => {
    const which = h('input', { type: 'text', value: rangeLabel(targetPages().map((p) => S.pages.indexOf(p))), placeholder: 'mis. 3, 5-6' });
    const pos = positionControls(N - 1, 'after');
    body.append(fld(`Halaman yang dipindah (1–${N})`, which), pos.el);
    return () => {
      const idxs = [...new Set(parseRanges(which.value, N).flat())].sort((a, b) => a - b);
      if (!idxs.length) throw new Error('Isi halaman yang akan dipindah.');
      return { idxs, at: pos.get() };
    };
  }, 'Pindahkan');
  if (!v) return;
  const moving = v.idxs.map((i) => S.pages[i]); const set = new Set(moving);
  const before = S.pages.slice(0, v.at).filter((p) => !set.has(p)).length;
  const rest = S.pages.filter((p) => !set.has(p)); rest.splice(before, 0, ...moving);
  S.pages = rest; S.selPages = new Set(moving.map((p) => p.uid)); S.cur = before;
  pushHistory(); await rebuild(true); if (!S.organizer) scrollToPage(before);
  toast(`${moving.length} halaman dipindahkan ke posisi ${before + 1}.`);
}
function duplicatePages() {
  const tps = targetPages();
  for (const p of tps) {
    const c = clone(p); c.uid = uid();
    const idMap = {}; c.annots.forEach((a) => { idMap[a.id] = uid(); });
    c.annots.forEach((a) => { a.id = idMap[a.id]; if (a.cover) a.cover = idMap[a.cover]; });
    S.pages.splice(S.pages.indexOf(p) + 1, 0, c);
  }
  pushHistory(); rebuild(true);
}
function parseRanges(str, N) {
  const groups = [];
  for (const part of str.split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part); if (!m) throw new Error(`Rentang "${part}" tidak valid.`);
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b > N || a > b) throw new Error(`Rentang "${part}" di luar 1–${N}.`);
    groups.push(Array.from({ length: b - a + 1 }, (_, k) => a - 1 + k));
  }
  return groups;
}
function rangeLabel(idxs) {
  const out = []; let s = null, prev = null;
  for (const i of [...idxs].sort((a, b) => a - b)) { if (s == null) { s = prev = i; } else if (i === prev + 1) prev = i; else { out.push(s === prev ? `${s + 1}` : `${s + 1}-${prev + 1}`); s = prev = i; } }
  if (s != null) out.push(s === prev ? `${s + 1}` : `${s + 1}-${prev + 1}`);
  return out.join(', ');
}
async function extractPages() {
  const def = rangeLabel(targetPages().map((p) => S.pages.indexOf(p)));
  const v = await formDialog('Ekstrak halaman', [{ key: 'r', label: 'Halaman yang diekstrak', value: def, placeholder: 'mis. 1-3, 5', help: 'Halaman disimpan sebagai PDF baru, dokumen ini tidak berubah.' }], 'Ekstrak');
  if (!v) return;
  try {
    const idxs = parseRanges(v.r, S.pages.length).flat();
    busy('Mengekstrak…'); await nextFrame();
    download(await buildPdf(idxs.map((i) => S.pages[i])), `${baseName()}-hal-${v.r.replace(/\s+/g, '')}.pdf`);
  } catch (e) { toast(e.message, 'error'); } finally { busy(false); }
}
async function splitDoc() {
  const N = S.pages.length;
  const v = await formDialog('Pisahkan dokumen', [
    { key: 'mode', label: 'Cara memisah', type: 'select', value: 'n', options: [{ value: 'n', label: 'Setiap N halaman' }, { value: 'r', label: 'Berdasarkan rentang' }] },
    { key: 'n', label: 'N (halaman per file)', type: 'number', value: 1, min: 1, max: N },
    { key: 'r', label: 'Rentang (untuk mode rentang)', value: N > 1 ? `1-${Math.ceil(N / 2)}, ${Math.ceil(N / 2) + 1}-${N}` : '1', placeholder: 'mis. 1-3, 4-8' },
  ], 'Pisahkan', 'Setiap bagian diunduh sebagai file PDF terpisah. Browser mungkin meminta izin untuk mengunduh beberapa file.');
  if (!v) return;
  try {
    let groups;
    if (v.mode === 'n') { const k = Math.max(1, Math.floor(v.n)); groups = []; for (let i = 0; i < N; i += k) groups.push(Array.from({ length: Math.min(k, N - i) }, (_, j) => i + j)); }
    else groups = parseRanges(v.r, N);
    for (let g = 0; g < groups.length; g++) {
      busy(`Membuat bagian ${g + 1} dari ${groups.length}…`); await nextFrame();
      download(await buildPdf(groups[g].map((i) => S.pages[i])), `${baseName()}-bagian-${g + 1}.pdf`);
      await new Promise((r) => setTimeout(r, 350));
    }
    toast(`${groups.length} file dibuat.`);
  } catch (e) { toast(e.message, 'error'); } finally { busy(false); }
}

// ---------- document tools ----------
async function watermarkDialog() {
  const wm = S.decor.wm || { text: 'RAHASIA', size: 64, color: '#c8322b', opacity: 0.18, angle: 45 };
  const v = await formDialog('Tanda air', [
    { key: 'on', label: 'Tampilkan tanda air di setiap halaman', type: 'checkbox', value: !!S.decor.wm || true },
    { key: 'text', label: 'Teks', value: wm.text },
    { key: 'size', label: 'Ukuran huruf (pt)', type: 'number', value: wm.size, min: 8, max: 200 },
    { key: 'angle', label: 'Sudut (derajat)', type: 'number', value: wm.angle ?? 45, min: -90, max: 90 },
    { key: 'color', label: 'Warna', type: 'color', value: wm.color },
    { key: 'opacity', label: 'Transparansi (0,05–1)', type: 'number', value: wm.opacity, min: 0.05, max: 1, step: 0.01 },
  ]);
  if (!v) return;
  S.decor.wm = v.on && v.text.trim() ? { text: v.text, size: v.size, color: v.color, opacity: clamp(v.opacity, 0.05, 1), angle: v.angle } : null;
  pushHistory(); S.pages.forEach(renderOverlay);
}
async function headerFooterDialog() {
  const hf = S.decor.hf || { header: '', footer: 'Halaman {n} dari {N}', bates: '', batesStart: 1, batesDigits: 6, size: 10 };
  const v = await formDialog('Header, footer & penomoran Bates', [
    { key: 'header', label: 'Header (tengah atas)', value: hf.header, placeholder: 'mis. Laporan Internal' },
    { key: 'footer', label: 'Footer (tengah bawah)', value: hf.footer, help: '{n} = nomor halaman, {N} = jumlah halaman.' },
    { key: 'bates', label: 'Awalan Bates (kanan bawah, kosongkan untuk mematikan)', value: hf.bates, placeholder: 'mis. PRK-' },
    { key: 'batesStart', label: 'Nomor Bates awal', type: 'number', value: hf.batesStart, min: 0 },
    { key: 'batesDigits', label: 'Jumlah digit Bates', type: 'number', value: hf.batesDigits, min: 1, max: 12 },
    { key: 'size', label: 'Ukuran huruf (pt)', type: 'number', value: hf.size, min: 6, max: 36 },
  ]);
  if (!v) return;
  S.decor.hf = (v.header || v.footer || v.bates) ? v : null;
  pushHistory(); S.pages.forEach(renderOverlay);
}
async function propsDialog() {
  const m = S.meta;
  const v = await formDialog('Properti dokumen', [
    { key: 'title', label: 'Judul', value: m.title }, { key: 'author', label: 'Penulis', value: m.author },
    { key: 'subject', label: 'Subjek', value: m.subject }, { key: 'keywords', label: 'Kata kunci (pisahkan dengan koma)', value: m.keywords },
  ], 'Simpan', `${S.pages.length} halaman · ${S.sources.length} file sumber`);
  if (!v) return; S.meta = v; pushHistory();
}
async function redactSearchDialog() {
  const v = await formDialog('Cari & tandai redaksi', [{ key: 'q', label: 'Kata atau frasa', value: S.query, placeholder: 'mis. nomor rekening' }], 'Tandai semua',
    'Setiap kemunculan ditandai sebagai area redaksi. Saat disimpan, halaman yang diredaksi diubah menjadi gambar sehingga teks di bawahnya benar-benar hilang.');
  if (!v || !v.q.trim()) return;
  await runSearch(v.q);
  let n = 0;
  for (const hit of S.hits) { const p = S.pages.find((x) => x.uid === hit.uid); if (p) { p.annots.push({ id: uid(), type: 'redact', x: hit.x - 1, y: hit.y, w: hit.w + 2, h: hit.h }); n++; } }
  S.hits = []; S.hitIdx = -1;
  if (n) { pushHistory(); S.pages.forEach(renderOverlay); }
  toast(n ? `${n} area ditandai untuk redaksi.` : 'Teks tidak ditemukan.');
}
async function flattenForms() {
  busy('Meratakan formulir…');
  try {
    let n = 0;
    for (const [si, s] of S.sources.entries()) {
      if (s.raster) continue;
      const d = await PDFDocument.load(s.bytes); const form = d.getForm();
      if (!form.getFields().length) continue;
      form.flatten(); await replaceSource(si, await d.save()); n++;
    }
    if (n) { S.dirty = true; await rebuild(true); }
    toast(n ? 'Bidang formulir diratakan menjadi konten tetap.' : 'Tidak ada bidang formulir untuk diratakan.');
  } catch (e) { toast('Gagal meratakan: ' + e.message, 'error'); } finally { busy(false); }
}
async function exportPng() {
  const p = S.pages[S.cur]; if (!p) return;
  busy('Membuat gambar…');
  try {
    const vp = viewport(p, 2);
    const c = h('canvas', { width: Math.ceil(vp.width), height: Math.ceil(vp.height) }); const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    if (!p.blank) await pp(p).render({ canvasContext: ctx, viewport: vp }).promise;
    const svg = sv('svg', { width: c.width, height: c.height, viewBox: `0 0 ${vp.width} ${vp.height}` });
    fillOverlay(svg, p, vp, true);
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await img.decode(); ctx.drawImage(img, 0, 0, c.width, c.height);
    download(await new Promise((r) => c.toBlob(r, 'image/png')), `${baseName()}-hal-${S.cur + 1}.png`);
  } catch (e) { toast('Gagal: ' + e.message, 'error'); } finally { busy(false); }
}
async function exportTxt() {
  busy('Mengekstrak teks…');
  try {
    let out = '';
    for (let i = 0; i < S.pages.length; i++) {
      const p = S.pages[i]; out += `--- Halaman ${i + 1} ---\n`;
      if (!p.blank) { const tc = await (await getPdfPage(p.src, p.idx)).getTextContent(); out += tc.items.map((it) => it.str + (it.hasEOL ? '\n' : '')).join(''); }
      const o = !p.blank && ocrStore.get(ocrKey(p));
      if (o) out += o.lines.map((l) => l.str).join('\n');
      for (const a of p.annots) if (a.type === 'text') out += '\n' + a.text;
      out += '\n\n';
    }
    download(new Blob([out], { type: 'text/plain;charset=utf-8' }), baseName() + '.txt');
  } catch (e) { toast('Gagal: ' + e.message, 'error'); } finally { busy(false); }
}

// ---------- OCR ----------
// Results are kept per source page (not in undo history): lines feed search/edit/markup, words become an invisible text layer on save.
const ocrStore = new Map();
const ocrKey = (p) => `${p.src}:${p.idx}`;
let ocrWorker = null, ocrLang = null, ocrProgress = null, ocrCancel = false;
async function getOcrWorker(lang) {
  if (ocrWorker && ocrLang === lang) return ocrWorker;
  if (ocrWorker) { await ocrWorker.terminate(); ocrWorker = null; }
  const abs = (u) => new URL(u, location.href).href;
  ocrWorker = await Tesseract.createWorker(lang, 1, {
    workerPath: abs('vendor/tesseract/worker.min.js'), corePath: abs('vendor/tesseract/core'), langPath: abs('vendor/tesseract/lang'),
    gzip: true, workerBlobURL: false, logger: (m) => { if (ocrProgress) ocrProgress(m); },
  });
  await ocrWorker.setParameters({ tessedit_pageseg_mode: '3', preserve_interword_spaces: '1' });
  ocrLang = lang; return ocrWorker;
}
async function ocrPage(p, dpi, onProgress) {
  const pg = await getPdfPage(p.src, p.idx);
  const vp = pg.getViewport({ scale: dpi / 72, rotation: 0 });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise;
  ocrProgress = onProgress;
  const { data } = await ocrWorker.recognize(c, {}, { text: true, blocks: true, hocr: false, tsv: false });
  ocrProgress = null;
  const k = dpi / 72; const lines = [], words = [];
  const ux = (px) => toUser(vp, px, 0).x, uy = (py) => toUser(vp, 0, py).y;
  for (const block of data.blocks || []) for (const para of block.paragraphs) for (const line of para.lines) {
    const ws = line.words.filter((w) => w.text && w.text.trim() && w.confidence >= 25);
    if (!ws.length) continue;
    const bl = line.baseline && line.baseline.has_baseline ? (line.baseline.y0 + line.baseline.y1) / 2 : line.bbox.y1;
    const ra = line.rowAttributes;
    // row_height + descenders spans ascender to descender; for typical Latin fonts that is about 1.1 em in Tesseract's metrics
    let sizePx = ra && ra.row_height > 0 ? (ra.row_height + Math.max(0, ra.descenders)) / 1.11 : (line.bbox.y1 - line.bbox.y0) / 1.25;
    sizePx = clamp(sizePx, (line.bbox.y1 - line.bbox.y0) * 0.6, (line.bbox.y1 - line.bbox.y0) * 1.6);
    const size = +(sizePx / k).toFixed(2);
    const x0 = Math.min(...ws.map((w) => w.bbox.x0)), x1 = Math.max(...ws.map((w) => w.bbox.x1));
    const bold = ws.filter((w) => w.is_bold).length > ws.length / 2;
    const serif = ws.filter((w) => w.is_serif).length > ws.length / 2;
    lines.push({ str: ws.map((w) => w.text).join(' '), x: ux(x0), y: uy(bl), w: (x1 - x0) / k, size, font: serif ? 'times' : 'helv', bold, ocr: true });
    for (const w of ws) {
      const wb = w.baseline && w.baseline.has_baseline ? (w.baseline.y0 + w.baseline.y1) / 2 : bl;
      words.push({ t: w.text, x: ux(w.bbox.x0), y: uy(wb), w: (w.bbox.x1 - w.bbox.x0) / k, h: (w.bbox.y1 - w.bbox.y0) / k, size });
    }
  }
  return { lines, words, lang: ocrLang, dpi, conf: Math.round(data.confidence || 0) };
}
async function ocrDialog() {
  if (location.protocol === 'file:') {
    await formDialog('OCR membutuhkan server lokal', [], 'Mengerti',
      'Browser tidak mengizinkan mesin OCR berjalan dari file yang dibuka langsung. Tutup halaman ini, lalu jalankan start.bat di folder Pena PDF dan buka dokumen lagi dari sana.');
    return;
  }
  const v = await formDialog('OCR: kenali teks hasil pindai', [
    { key: 'pages', label: 'Halaman', type: 'select', value: 'all', options: [{ value: 'all', label: 'Semua halaman' }, { value: 'cur', label: `Halaman ini (${S.cur + 1})` }, { value: 'range', label: 'Rentang…' }] },
    { key: 'range', label: 'Rentang (jika memilih Rentang)', value: `${S.cur + 1}`, placeholder: 'mis. 1-3, 5' },
    { key: 'lang', label: 'Bahasa dokumen', type: 'select', value: 'ind+eng', options: [{ value: 'ind+eng', label: 'Indonesia + Inggris' }, { value: 'ind', label: 'Indonesia' }, { value: 'eng', label: 'Inggris' }] },
    { key: 'dpi', label: 'Resolusi', type: 'select', value: '300', options: [{ value: '200', label: '200 dpi (cepat)' }, { value: '300', label: '300 dpi (disarankan)' }, { value: '400', label: '400 dpi (teks kecil)' }] },
    { key: 'skip', label: 'Lewati halaman yang sudah memiliki teks', type: 'checkbox', value: true },
  ], 'Mulai OCR', 'Teks yang dikenali bisa dicari, disorot, disalin, dan diedit dengan Edit teks. Saat disimpan, teks ditambahkan sebagai lapisan tak terlihat di atas gambar pindaian.');
  if (!v) return;
  let targets;
  try {
    targets = v.pages === 'all' ? S.pages.slice() : v.pages === 'cur' ? [S.pages[S.cur]] : parseRanges(v.range, S.pages.length).flat().map((i) => S.pages[i]);
  } catch (e) { toast(e.message, 'error'); return; }
  const seen = new Set(); targets = targets.filter((p) => p && !p.blank && !seen.has(ocrKey(p)) && seen.add(ocrKey(p)));
  if (v.skip) { const keep = []; for (const p of targets) if (!(await nativeTextItems(p)).length) keep.push(p); targets = keep; }
  if (!targets.length) { toast('Tidak ada halaman yang perlu di-OCR (semua sudah memiliki teks).'); return; }
  ocrCancel = false; $('#busyCancel').hidden = false;
  busy('Menyiapkan mesin OCR…');
  let done = 0, wordCount = 0;
  try {
    await getOcrWorker(v.lang);
    for (const p of targets) {
      if (ocrCancel) break;
      const n = S.pages.indexOf(p) + 1; const label = `OCR halaman ${n} (${done + 1} dari ${targets.length})`;
      busy(label + '…');
      const res = await ocrPage(p, Number(v.dpi), (m) => { if (m.status === 'recognizing text') $('#busyMsg').textContent = `${label}: ${Math.round(m.progress * 100)}%`; });
      ocrStore.set(ocrKey(p), res); done++; wordCount += res.words.length;
      S.pages.filter((x) => ocrKey(x) === ocrKey(p)).forEach(renderOverlay);
    }
    S.dirty = true; updateDocName(); renderThumbs();
    toast(ocrCancel ? `OCR dihentikan setelah ${done} halaman.` : `OCR selesai: ${done} halaman, ${wordCount} kata dikenali. Teks kini bisa dicari dan diedit.`);
  } catch (e) { console.error(e); toast('OCR gagal: ' + (e && e.message ? e.message : e), 'error'); }
  finally { ocrProgress = null; $('#busyCancel').hidden = true; busy(false); }
}
async function suggestOcr() {
  const sample = S.pages.slice(0, 3).filter((p) => !p.blank);
  if (!sample.length) return;
  for (const p of sample) if ((await nativeTextItems(p)).length) return;
  toast('Dokumen ini tampaknya hasil pindai. Gunakan Edit → OCR agar teksnya bisa dicari dan diedit.');
}

// ---------- search ----------
async function runSearch(q) {
  S.query = q; S.hits = []; S.hitIdx = -1;
  const needle = q.trim().toLowerCase();
  if (needle) {
    for (const p of S.pages) {
      for (const it of await textItems(p)) {
        const low = it.str.toLowerCase(); const cw = it.w / it.str.length; let k = low.indexOf(needle);
        while (k >= 0) { S.hits.push({ uid: p.uid, x: it.x + cw * k, y: it.y - it.size * 0.22, w: cw * needle.length, h: it.size * 1.12, ctx: it.str }); k = low.indexOf(needle, k + needle.length); }
      }
    }
  }
  S.pages.forEach(renderOverlay);
}
function gotoHit(i) {
  if (!S.hits.length) return;
  S.hitIdx = ((i % S.hits.length) + S.hits.length) % S.hits.length;
  const hit = S.hits[S.hitIdx]; const pe = pageEls.get(hit.uid);
  S.pages.forEach(renderOverlay);
  if (pe) { const [, sy] = toScreen(pe.vp, hit.x, hit.y + hit.h); viewer.scrollTo({ top: pe.wrap.offsetTop + sy - viewer.clientHeight / 3 }); }
  refreshInspector();
}

// ---------- inspector ----------
const INSP_TABS = [['props', 'Properti'], ['search', 'Cari'], ['comments', 'Komentar'], ['forms', 'Formulir']];
function showInspector(tab) { S.inspTab = tab; $('.inspector').classList.add('open'); refreshInspector(); if (tab === 'search') setTimeout(() => { const i = $('#searchInput'); if (i) { i.focus(); i.select(); } }, 0); }
function refreshInspector() {
  // keep the focus (and the phone keyboard) on a field that is re-created by this refresh
  const act = document.activeElement; const keep = act && act.id && $('#inspBody').contains(act) ? { id: act.id, a: act.selectionStart, b: act.selectionEnd } : null;
  const tabs = $('#inspTabs'); tabs.textContent = '';
  for (const [k, l] of INSP_TABS) tabs.append(h('button', { role: 'tab', 'aria-selected': S.inspTab === k ? 'true' : 'false', onclick: () => { if (S.inspTab === k && $('.inspector').classList.contains('open')) { $('.inspector').classList.remove('open'); refreshInspector(); } else showInspector(k); } }, l));
  const body = $('#inspBody'); body.textContent = '';
  if (S.inspTab === 'props') propsPanel(body);
  else if (S.inspTab === 'search') searchPanel(body);
  else if (S.inspTab === 'comments') commentsPanel(body);
  else if (S.inspTab === 'forms') formsPanel(body);
  if (keep) { const el = document.getElementById(keep.id); if (el && el !== act) { el.focus({ preventScroll: true }); try { if (keep.a != null) el.setSelectionRange(keep.a, keep.b); } catch { /* not a text field */ } } }
}
const HINTS = {
  select: 'Klik objek untuk memilih, seret untuk memindah, tarik kotak kecil di sudut untuk mengubah ukuran. Klik dua kali teks untuk mengeditnya.',
  hand: 'Seret halaman untuk menggulir.',
  edittext: 'Klik baris teks pada halaman untuk mengganti isinya. Teks asli ditutup dan diganti teks baru dengan ukuran yang sama.',
  text: 'Klik di halaman lalu ketik. Ctrl+Enter atau klik di luar untuk selesai.',
  whiteout: 'Seret untuk menutup area dengan kotak putih.',
  redact: 'Seret untuk menandai area. Saat disimpan, halaman dengan redaksi diubah menjadi gambar sehingga konten di bawahnya benar-benar dihapus (teks halaman itu tidak lagi bisa dipilih).',
  highlight: 'Seret di atas teks untuk menyorot. Klik satu baris untuk menyorot baris itu.',
  underline: 'Seret di atas teks untuk memberi garis bawah.', strike: 'Seret di atas teks untuk mencoretnya.',
  note: 'Klik di halaman untuk menempel catatan. Catatan disimpan sebagai anotasi PDF asli.',
  ink: 'Gambar bebas dengan mouse atau pena.', rect: 'Seret untuk menggambar persegi.', ellipse: 'Seret untuk menggambar elips.',
  line: 'Seret untuk menggambar garis. Tahan Shift untuk garis lurus.', arrow: 'Seret untuk menggambar panah. Tahan Shift untuk garis lurus.',
  stamp: 'Pilih teks stempel, lalu klik di halaman.', image: 'Klik di halaman untuk menempatkan gambar.', signature: 'Klik di halaman untuk menempatkan tanda tangan.',
};
function propsPanel(body) {
  const f = S.sel ? findAnnot(S.sel) : null; const a = f ? f.a : null;
  const type = a ? (a.type === 'text' && a.itemKey ? 'edittext' : a.type) : S.tool;
  body.append(h('h3', {}, a ? `Objek: ${TYPE_LABEL[type] || type}` : `Alat: ${TOOL_LABEL[S.tool] || S.tool}`));
  if (!a && HINTS[S.tool]) body.append(h('div', { class: 'hint' }, HINTS[S.tool]));
  if (!S.pages.length) { body.append(h('p', { class: 'muted' }, 'Buka dokumen untuk mulai.')); return; }
  const val = (k, d) => (a ? (a[k] ?? d) : d);
  const set = (k, v, commit) => {
    if (a) {
      a[k] = v;
      if (a.type === 'stamp' && k === 'text') { const top = a.y + a.h; a.w = stampSize(v, a.h); a.y = top - a.h; }
      renderOverlay(f.p); if (commit) pushHistory();
    }
    const styleKey = (k === 'color' && type === 'highlight') ? 'hl' : (k === 'color' && (type === 'text' || type === 'edittext')) ? 'textColor' : (k === 'text' && type === 'stamp') ? 'stamp' : k;
    if (k !== 'text' || type === 'stamp') S.style[styleKey] = v;
  };
  const colorField = (label, k, cur, palette) => {
    const inp = h('input', { type: 'color', value: cur, 'aria-label': label });
    const sw = h('div', { class: 'swatches' }, palette.map((c) => h('button', { class: 'swatch', style: `background:${c}`, 'aria-label': c, 'aria-pressed': c.toLowerCase() === String(cur).toLowerCase() ? 'true' : 'false', onclick: () => { set(k, c, true); refreshInspector(); } })));
    inp.addEventListener('input', () => set(k, inp.value, false)); inp.addEventListener('change', () => { set(k, inp.value, true); refreshInspector(); });
    body.append(h('div', { class: 'field' }, h('span', {}, label), h('div', { style: 'display:flex;gap:8px;align-items:center' }, inp, sw)));
  };
  const rangeField = (label, k, cur, min, max, step, fmt) => {
    const out = h('span', { class: 'muted' }, fmt(cur));
    const inp = h('input', { type: 'range', min, max, step, value: cur, 'aria-label': label });
    inp.addEventListener('input', () => { set(k, Number(inp.value), false); out.textContent = fmt(Number(inp.value)); });
    inp.addEventListener('change', () => set(k, Number(inp.value), true));
    body.append(h('label', { class: 'field' }, h('span', {}, label, ' ', out), inp));
  };
  const st = S.style;
  if (['rect', 'ellipse', 'line', 'arrow', 'ink', 'underline', 'strike', 'stamp'].includes(type)) colorField('Warna garis', 'color', val('color', st.color), COLORS);
  if (type === 'highlight') colorField('Warna sorotan', 'color', val('color', st.hl), HL_COLORS);
  if (type === 'text' || type === 'edittext') colorField('Warna teks', 'color', val('color', st.textColor), COLORS);
  if (type === 'rect' || type === 'ellipse') {
    const cur = val('fill', st.fill);
    const cb = h('input', { type: 'checkbox' }); cb.checked = !!cur;
    const inp = h('input', { type: 'color', value: cur || '#ffe9a8', 'aria-label': 'Warna isi' });
    cb.addEventListener('change', () => { set('fill', cb.checked ? inp.value : '', true); });
    inp.addEventListener('input', () => { if (cb.checked) set('fill', inp.value, false); }); inp.addEventListener('change', () => { if (cb.checked) set('fill', inp.value, true); });
    body.append(h('div', { class: 'field inline' }, h('label', { class: 'check', style: 'margin:0' }, cb, 'Isi bentuk'), inp));
  }
  if (['rect', 'ellipse', 'line', 'arrow', 'ink'].includes(type)) rangeField('Tebal garis', 'width', val('width', st.width), 0, 16, 0.5, (v) => v + ' pt');
  if (type === 'text' || type === 'edittext') {
    rangeField('Ukuran huruf', 'size', val('size', st.size), 6, 72, 0.5, (v) => v + ' pt');
    const curFont = val('font', st.font);
    const sel = h('select', { 'aria-label': 'Jenis huruf' }, FONT_OPTIONS.map(([v, l]) => h('option', { value: v, selected: v === curFont, style: `font-family:${FONT_CSS[v]}` }, l)));
    sel.addEventListener('change', async () => {
      const v = sel.value;
      if (SYS_FONTS[v] && !(await ensureFontFiles(v, true))) {
        toast(`Font ${SYS_FONTS[v].label} tidak tersedia, pilihan dibatalkan.`, 'error'); sel.value = curFont; return;
      }
      set('font', v, true);
      if (editor && a && editor.a === a) openEditor(f.p, a);
    });
    body.append(h('label', { class: 'field' }, h('span', {}, 'Jenis huruf'), sel));
    const cb = h('input', { type: 'checkbox' }); cb.checked = !!val('bold', st.bold); cb.addEventListener('change', () => set('bold', cb.checked, true));
    body.append(h('label', { class: 'check' }, cb, 'Tebal'));
    if (a) body.append(h('button', { class: 'btn small', onclick: () => openEditor(f.p, a) }, 'Edit isi teks'));
  }
  if (['rect', 'ellipse', 'line', 'arrow', 'ink', 'text', 'edittext', 'image'].includes(type)) rangeField('Opasitas', 'opacity', val('opacity', st.opacity), 0.1, 1, 0.05, (v) => Math.round(v * 100) + '%');
  if (type === 'stamp') {
    const sel = h('select', { 'aria-label': 'Teks stempel' }, [...new Set([...STAMPS, val('text', st.stamp)])].map((s) => h('option', { value: s, selected: s === val('text', st.stamp) }, s)));
    sel.addEventListener('change', () => set('text', sel.value, true));
    const custom = h('input', { type: 'text', placeholder: 'Atau ketik teks sendiri' });
    custom.addEventListener('change', () => { if (custom.value.trim()) { set('text', custom.value.trim().toUpperCase(), true); refreshInspector(); } });
    body.append(h('label', { class: 'field' }, h('span', {}, 'Teks stempel'), sel), h('div', { class: 'field' }, custom));
  }
  if (type === 'note' && a) {
    const ta = h('textarea', { 'aria-label': 'Isi catatan' }); ta.value = a.text;
    ta.addEventListener('change', () => { a.text = ta.value; renderOverlay(f.p); pushHistory(); });
    body.append(h('label', { class: 'field' }, h('span', {}, 'Isi catatan'), ta));
  }
  if ((type === 'image' || type === 'signature') && !a && S.pendingImage) body.append(h('img', { class: 'preview-img', src: S.pendingImage.src, alt: 'Pratinjau' }));
  if (a) {
    body.append(h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', onclick: () => { copyAnnot(); pasteAnnot(); } }, 'Duplikat'),
      h('button', { class: 'btn small danger', onclick: () => deleteAnnot(a.id) }, 'Hapus')));
    if (a.type === 'whiteout' && a.auto) body.append(h('p', { class: 'muted', style: 'margin-top:10px' }, 'Kotak ini menutup teks asli yang diedit.'));
  }
}
function searchPanel(body) {
  const inp = h('input', { id: 'searchInput', type: 'search', value: S.query, placeholder: 'Cari di dokumen…', 'aria-label': 'Kata pencarian' });
  // On a phone, close the keyboard once a search runs so the results are visible.
  const go = async () => { if (matchMedia('(pointer: coarse)').matches) inp.blur(); await runSearch(inp.value); if (S.hits.length) gotoHit(0); else refreshInspector(); };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); if (S.hits.length && inp.value === S.query) gotoHit(S.hitIdx + (e.shiftKey ? -1 : 1)); else go(); } });
  body.append(h('div', { class: 'search-row' }, inp, h('button', { class: 'btn', onclick: go }, 'Cari')));
  if (S.query) {
    body.append(h('p', { class: 'muted', style: 'margin-top:10px' }, S.hits.length ? `${S.hits.length} hasil. Enter = berikutnya, Shift+Enter = sebelumnya.` : 'Tidak ditemukan.'));
    const ul = h('ul', { class: 'list' });
    S.hits.slice(0, 200).forEach((hit, i) => {
      const pn = S.pages.findIndex((p) => p.uid === hit.uid) + 1;
      ul.append(h('li', {}, h('button', { class: i === S.hitIdx ? 'cur' : '', onclick: () => gotoHit(i) }, h('small', {}, `Halaman ${pn}`), hit.ctx.length > 70 ? hit.ctx.slice(0, 70) + '…' : hit.ctx)));
    });
    body.append(ul);
  }
}
function commentsPanel(body) {
  const ul = h('ul', { class: 'list' }); let n = 0;
  S.pages.forEach((p, i) => p.annots.forEach((a) => {
    if (a.type === 'whiteout' && a.auto) return; n++;
    const label = a.type === 'text' && a.itemKey ? 'Teks hasil edit' : TYPE_LABEL[a.type] || a.type;
    const snippet = a.text ? (a.text.length > 60 ? a.text.slice(0, 60) + '…' : a.text) : '';
    ul.append(h('li', {}, h('div', { class: 'row' },
      h('button', { class: S.sel === a.id ? 'cur' : '', onclick: () => { setTool('select'); scrollToPage(i); select(a.id); } }, h('small', {}, `Halaman ${i + 1} · ${label}`), snippet || null),
      h('button', { class: 'btn small danger', 'aria-label': 'Hapus', onclick: () => deleteAnnot(a.id) }, '×'))));
  }));
  body.append(h('h3', {}, `Anotasi & perubahan (${n})`));
  body.append(n ? ul : h('p', { class: 'muted' }, 'Belum ada anotasi. Gunakan tab Tinjau atau Edit untuk menambah.'));
}
async function formsPanel(body) {
  if (!S.sources.length) { body.append(h('p', { class: 'muted' }, 'Buka dokumen untuk melihat formulir.')); return; }
  body.append(h('p', { class: 'muted' }, 'Memuat bidang formulir…'));
  const groups = [];
  for (const [si, s] of S.sources.entries()) {
    if (s.raster || !S.pages.some((p) => p.src === si)) continue;
    try { const d = await PDFDocument.load(s.bytes); const form = d.getForm(); const fields = form.getFields(); if (fields.length) groups.push({ si, d, form, fields }); } catch { /* unreadable form */ }
  }
  if (S.inspTab !== 'forms') return;
  body.textContent = '';
  body.append(h('h3', {}, 'Isi formulir'));
  if (!groups.length) { body.append(h('p', { class: 'muted' }, 'Dokumen ini tidak memiliki bidang formulir interaktif (AcroForm).')); return; }
  const apply = [];
  for (const g of groups) {
    if (groups.length > 1) body.append(h('h4', {}, S.sources[g.si].name));
    for (const fld of g.fields) {
      const name = fld.getName(); let ctl = null;
      if (fld instanceof PDFLib.PDFTextField) { ctl = h('input', { type: 'text', value: fld.getText() || '' }); apply.push(() => fld.setText(ctl.value)); }
      else if (fld instanceof PDFLib.PDFCheckBox) {
        const cb = h('input', { type: 'checkbox' }); cb.checked = fld.isChecked(); apply.push(() => (cb.checked ? fld.check() : fld.uncheck()));
        body.append(h('label', { class: 'check' }, cb, name)); continue;
      } else if (fld instanceof PDFLib.PDFDropdown || fld instanceof PDFLib.PDFOptionList || fld instanceof PDFLib.PDFRadioGroup) {
        const cur = fld instanceof PDFLib.PDFRadioGroup ? fld.getSelected() : fld.getSelected()[0];
        ctl = h('select', {}, h('option', { value: '' }, '—'), fld.getOptions().map((o) => h('option', { value: o, selected: o === cur }, o)));
        apply.push(() => (ctl.value ? fld.select(ctl.value) : fld.clear()));
      }
      body.append(ctl ? h('label', { class: 'field' }, h('span', {}, name), ctl) : h('div', { class: 'field muted' }, `${name} (jenis bidang belum didukung)`));
    }
  }
  const run = async (flatten) => {
    busy('Menerapkan formulir…');
    try {
      for (const fn of apply) fn();
      for (const g of groups) { if (flatten) g.form.flatten(); await replaceSource(g.si, await g.d.save()); }
      S.dirty = true; updateDocName(); await rebuild(true);
      toast(flatten ? 'Formulir diisi dan diratakan.' : 'Isian formulir diterapkan.');
    } catch (e) { toast('Gagal: ' + e.message, 'error'); } finally { busy(false); }
  };
  body.append(h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', onclick: () => run(false) }, 'Terapkan isian'), h('button', { class: 'btn', onclick: () => run(true) }, 'Terapkan & ratakan')));
}

// ---------- clipboard ----------
function copyAnnot() { const f = S.sel && findAnnot(S.sel); if (f) clipboard = clone(f.a); }
function pasteAnnot() {
  if (!clipboard) return; const p = S.pages[S.cur]; if (!p) return;
  const a = clone(clipboard); a.id = uid(); delete a.cover; delete a.itemKey; delete a.auto;
  translateAnnot(a, clone(a), 12, -12); p.annots.push(a); clipboard = clone(a);
  setTool('select'); S.sel = a.id; renderOverlay(p); pushHistory(); refreshInspector();
}

// ---------- ribbon ----------
const RIBBON = {
  home: [
    ['Alat', [{ t: 'select', l: 'Pilih', i: 'select' }, { t: 'hand', l: 'Geser', i: 'hand' }]],
    ['Tampilan', [{ a: 'zoomOut', l: 'Perkecil', i: 'zoomout' }, { a: 'zoomIn', l: 'Perbesar', i: 'zoomin' }, { a: 'fitWidth', l: 'Lebar penuh', i: 'fitw' }, { a: 'fitPage', l: 'Satu halaman', i: 'fitp' }]],
    ['Temukan', [{ a: 'find', l: 'Cari teks', i: 'search' }]],
    ['Ekspor', [{ a: 'exportPng', l: 'Halaman ke PNG', i: 'png' }, { a: 'exportTxt', l: 'Teks ke TXT', i: 'txt' }]],
    ['Ukuran', [{ a: 'compress', l: 'Kompres PDF', i: 'compress' }]],
    ['Buat', [{ a: 'photo', l: 'Foto ke PDF', i: 'camera', always: true }]],
  ],
  edit: [
    ['Konten', [{ t: 'edittext', l: 'Edit teks', i: 'edittext' }, { t: 'text', l: 'Tambah teks', i: 'text' }, { a: 'pickImage', l: 'Sisipkan gambar', i: 'image' }, { t: 'whiteout', l: 'Tutup putih', i: 'whiteout' }]],
    ['Tanda tangan', [{ a: 'signature', l: 'Tanda tangan', i: 'sign' }]],
    ['Pindaian', [{ a: 'ocr', l: 'OCR', i: 'ocr' }]],
  ],
  review: [
    ['Markah teks', [{ t: 'highlight', l: 'Sorot', i: 'highlight' }, { t: 'underline', l: 'Garis bawah', i: 'underline' }, { t: 'strike', l: 'Coret', i: 'strike' }]],
    ['Anotasi', [{ t: 'note', l: 'Catatan', i: 'note' }, { t: 'ink', l: 'Pena bebas', i: 'ink' }, { t: 'stamp', l: 'Stempel', i: 'stamp' }]],
    ['Bentuk', [{ t: 'rect', l: 'Persegi', i: 'rect' }, { t: 'ellipse', l: 'Elips', i: 'ellipse' }, { t: 'line', l: 'Garis', i: 'line' }, { t: 'arrow', l: 'Panah', i: 'arrow' }]],
    ['Daftar', [{ a: 'comments', l: 'Daftar komentar', i: 'comments' }]],
  ],
  pages: [
    ['Tampilan', [{ a: 'organizer', l: 'Atur halaman', i: 'grid', on: () => S.organizer }]],
    ['Sisipkan', [{ a: 'insertPages', l: 'Sisipkan…', i: 'insert' }, { a: 'blank', l: 'Halaman kosong', i: 'blank' }, { a: 'merge', l: 'Gabung PDF…', i: 'merge' }, { a: 'photo', l: 'Dari kamera', i: 'camera', always: true }]],
    ['Atur', [{ a: 'rotL', l: 'Putar kiri', i: 'rotl' }, { a: 'rotR', l: 'Putar kanan', i: 'rotr' }, { a: 'movePages', l: 'Pindahkan…', i: 'move' }, { a: 'dupPages', l: 'Duplikat', i: 'dup' }]],
    ['Hapus & ganti', [{ a: 'delPagesDlg', l: 'Hapus…', i: 'trash' }, { a: 'replacePages', l: 'Ganti…', i: 'replace' }]],
    ['Keluarkan', [{ a: 'extract', l: 'Ekstrak…', i: 'extract' }, { a: 'split', l: 'Pisahkan…', i: 'split' }]],
  ],
  protect: [
    ['Redaksi', [{ t: 'redact', l: 'Tandai redaksi', i: 'redact' }, { a: 'redactSearch', l: 'Cari & redaksi', i: 'redactsearch' }]],
    ['Penanda', [{ a: 'watermark', l: 'Tanda air', i: 'watermark' }, { a: 'headerFooter', l: 'Header & Bates', i: 'header' }]],
  ],
  doc: [
    ['Formulir', [{ a: 'forms', l: 'Isi formulir', i: 'form' }, { a: 'flatten', l: 'Ratakan formulir', i: 'flatten' }]],
    ['Info', [{ a: 'props', l: 'Properti', i: 'info' }, { a: 'compress', l: 'Kompres PDF', i: 'compress' }]],
  ],
};
const TABS = [['home', 'Beranda'], ['edit', 'Edit'], ['review', 'Tinjau'], ['pages', 'Halaman'], ['protect', 'Lindungi'], ['doc', 'Dokumen']];
const ACTIONS = {
  zoomOut: () => zoomStep(-1), zoomIn: () => zoomStep(1), fitWidth: () => setZoom(0, 'width'), fitPage: () => setZoom(0, 'page'),
  find: () => showInspector('search'), exportPng, exportTxt,
  pickImage: () => $('#fileImage').click(), signature: signatureDialog, comments: () => showInspector('comments'),
  rotL: () => rotatePages(-90), rotR: () => rotatePages(90), delPages: deletePages, dupPages: duplicatePages,
  blank: insertBlank, extract: extractPages, split: splitDoc,
  organizer: () => toggleOrganizer(), insertPages: () => insertPagesDialog(), merge: mergeDialog, movePages: movePagesDialog,
  delPagesDlg: deletePagesDialog, replacePages: replacePagesDialog,
  redactSearch: redactSearchDialog, watermark: watermarkDialog, headerFooter: headerFooterDialog,
  forms: () => showInspector('forms'), flatten: flattenForms, props: propsDialog, ocr: ocrDialog, compress: compressDialog, photo: photoDialog,
};
function renderRibbon() {
  const tabs = $('#tabs'); tabs.textContent = '';
  for (const [k, l] of TABS) tabs.append(h('button', { role: 'tab', 'aria-selected': S.tab === k ? 'true' : 'false', onclick: () => { S.tab = k; renderRibbon(); } }, l));
  const rb = $('#ribbon'); rb.textContent = '';
  const hasDoc = S.pages.length > 0;
  for (const [label, items] of RIBBON[S.tab]) {
    const g = h('div', { class: 'rgroup' }, h('div', { class: 'items' }, items.map((it) => {
      const active = (it.t && it.t === S.tool) || (it.on && it.on());
      const b = h('button', { class: 'rbtn' + (active ? ' active' : ''), title: it.l, disabled: !hasDoc && !it.always, 'aria-pressed': it.on ? String(!!active) : null, html: icon(it.i) });
      b.append(h('span', {}, it.l));
      if (it.t) { b.dataset.tool = it.t; b.addEventListener('click', () => setTool(it.t)); }
      else b.addEventListener('click', () => ACTIONS[it.a]());
      return b;
    })), h('div', { class: 'glabel' }, label));
    rb.append(g);
  }
}
function enableDocUi(on) { $('#btnSave').disabled = !on; renderRibbon(); updateDocName(); updateUndo(); }

// ---------- sample document ----------
function wrapText(font, text, size, maxW) {
  const words = text.split(' '); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (font.widthOfTextAtSize(t, size) > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line); return lines;
}
async function makeSample() {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica), fb = await d.embedFont(StandardFonts.HelveticaBold), ft = await d.embedFont(StandardFonts.TimesRoman);
  const W = 595.28, H = 841.89; const ink = rgb(0.11, 0.14, 0.17);
  const p1 = d.addPage([W, H]);
  p1.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: rgb(0.094, 0.133, 0.169) });
  p1.drawText('Laporan Kegiatan Triwulan III', { x: 50, y: H - 52, size: 22, font: fb, color: rgb(1, 1, 1) });
  p1.drawText('Divisi Layanan Pelanggan · Dokumen contoh Pena PDF', { x: 50, y: H - 74, size: 11, font: f, color: rgb(0.82, 0.84, 0.86) });
  let y = H - 135;
  const para = (txt, font = ft, size = 12) => { for (const ln of wrapText(font, txt, size, W - 100)) { p1.drawText(ln, { x: 50, y, size, font, color: ink }); y -= size * 1.45; } y -= 10; };
  const head = (txt) => { p1.drawText(txt, { x: 50, y, size: 14, font: fb, color: rgb(0.75, 0.27, 0.12) }); y -= 24; };
  head('Ringkasan');
  para('Dokumen ini dibuat otomatis untuk mencoba fitur Pena PDF. Pilih alat Edit teks di tab Edit, lalu klik salah satu baris di halaman ini untuk mengganti isinya.');
  para('Selama triwulan ketiga, tim menyelesaikan tiga proyek utama, menurunkan waktu respons layanan sebesar 18 persen, dan menambah dua anggota baru. Kepuasan pelanggan naik dari 4,1 menjadi 4,4 pada skala lima.');
  head('Anggaran');
  for (const [k, v] of [['Anggaran disetujui', 'Rp 300.000.000'], ['Anggaran terpakai', 'Rp 245.000.000'], ['Sisa anggaran', 'Rp 55.000.000'], ['Nomor rekening operasional', '1234-5678-9012']]) {
    p1.drawText(k, { x: 60, y, size: 12, font: f, color: ink }); p1.drawText(v, { x: 330, y, size: 12, font: fb, color: ink });
    p1.drawLine({ start: { x: 55, y: y - 6 }, end: { x: W - 55, y: y - 6 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) }); y -= 24;
  }
  y -= 12; head('Coba juga');
  para('Sorot kalimat ini dengan alat Sorot di tab Tinjau. Tandai nomor rekening di atas dengan alat Cari & redaksi di tab Lindungi, lalu simpan: teks yang diredaksi benar-benar terhapus dari file.');
  para('Seret gambar mini di panel kiri untuk mengubah urutan halaman, atau gunakan tab Halaman untuk memutar, menghapus, dan menggabungkan PDF lain.');
  const p2 = d.addPage([W, H]); const form = d.getForm();
  p2.drawText('Formulir Persetujuan', { x: 50, y: H - 70, size: 20, font: fb, color: ink });
  p2.drawText('Isi bidang di bawah melalui panel Formulir di sebelah kanan, lalu klik Terapkan.', { x: 50, y: H - 96, size: 11, font: f, color: rgb(0.36, 0.39, 0.42) });
  p2.drawText('Nama lengkap', { x: 50, y: H - 150, size: 12, font: f, color: ink });
  const tf = form.createTextField('nama_lengkap'); tf.addToPage(p2, { x: 180, y: H - 158, width: 300, height: 22 });
  p2.drawText('Divisi', { x: 50, y: H - 190, size: 12, font: f, color: ink });
  const dd = form.createDropdown('divisi'); dd.addOptions(['Layanan Pelanggan', 'Keuangan', 'Teknologi', 'Operasional']); dd.addToPage(p2, { x: 180, y: H - 198, width: 200, height: 22 });
  const cb = form.createCheckBox('setuju'); cb.addToPage(p2, { x: 50, y: H - 238, width: 14, height: 14 });
  p2.drawText('Saya menyetujui isi laporan ini.', { x: 72, y: H - 235, size: 12, font: f, color: ink });
  p2.drawText('Tanda tangan:', { x: 50, y: H - 300, size: 12, font: f, color: ink });
  p2.drawLine({ start: { x: 150, y: H - 302 }, end: { x: 380, y: H - 302 }, thickness: 0.8, color: ink });
  d.setTitle('Dokumen contoh Pena PDF'); d.setAuthor('Pena PDF');
  return d.save();
}

// ---------- wiring ----------
function wire() {
  $('#btnUndo').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.undo}</svg>`;
  $('#btnRedo').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.redo}</svg>`;
  $('#btnOpen').addEventListener('click', () => $('#fileOpen').click());
  $('#btnNew').addEventListener('click', newDocument);
  $('#emptyNew').addEventListener('click', newDocument);
  $('#emptyPhoto').addEventListener('click', photoDialog);
  $('#emptyMerge').addEventListener('click', mergeDialog);
  $('#emptyOpen').addEventListener('click', () => $('#fileOpen').click());
  $('#emptySample').addEventListener('click', async () => { busy('Membuat dokumen contoh…'); try { const b = await makeSample(); await openDocument('contoh-pena.pdf', new Uint8Array(b)); } catch (e) { busy(false); toast(e.message, 'error'); } });
  $('#btnSave').addEventListener('click', save);
  $('#busyCancel').addEventListener('click', () => { ocrCancel = true; $('#busyMsg').textContent = 'Menghentikan setelah halaman ini…'; });
  $('#btnUndo').addEventListener('click', undo); $('#btnRedo').addEventListener('click', redo);
  $('#fileOpen').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await openDocument(f.name, await readFile(f)); });
  $('#fileInsert').addEventListener('change', async (e) => { const fs = [...e.target.files]; e.target.value = ''; await insertDocuments(fs); });
  $('#fileImage').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await setPendingImage(await loadImageFile(f), 'image'); } catch { toast('Gambar tidak bisa dibaca.', 'error'); } });

  const pagesHost = $('#pages');
  pagesHost.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  pagesHost.addEventListener('dblclick', async (e) => {
    if (S.tool !== 'select') return;
    const ag = e.target.closest('.annot'); if (!ag) return;
    const f = findAnnot(ag.dataset.id); if (!f) return;
    if (f.a.type === 'text') openEditor(f.p, f.a);
    else if (f.a.type === 'note') { const t = await noteDialog(f.a.text); if (t != null) { f.a.text = t; renderOverlay(f.p); pushHistory(); refreshInspector(); } }
  });

  $('#pageInput').addEventListener('change', (e) => { const i = clamp(Number(e.target.value) - 1, 0, S.pages.length - 1); S.cur = i; scrollToPage(i); });
  $('#prevPage').addEventListener('click', () => scrollToPage(Math.max(0, S.cur - 1)));
  $('#nextPage').addEventListener('click', () => scrollToPage(Math.min(S.pages.length - 1, S.cur + 1)));
  $('#zoomSel').addEventListener('change', (e) => { const v = e.target.value; if (v === 'width' || v === 'page') setZoom(0, v); else setZoom(Number(v)); });
  $('#zoomInS').addEventListener('click', () => zoomStep(1)); $('#zoomOutS').addEventListener('click', () => zoomStep(-1));
  let wheelT = 0;
  viewer.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); const now = Date.now(); if (now - wheelT < 120) return; wheelT = now; zoomStep(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  // Refit on real size changes only. A phone keyboard shrinks the height; refitting then would rebuild
  // the side panel, replace the focused search box and close the keyboard again.
  let resizeT = 0, lastW = viewer.clientWidth, lastH = viewer.clientHeight;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => {
      const w = viewer.clientWidth, hh = viewer.clientHeight;
      const typing = document.activeElement && document.activeElement.matches('input, textarea, select, [contenteditable="true"]');
      const changed = w !== lastW || (hh !== lastH && !typing);
      if (w !== lastW || !typing) { lastW = w; lastH = hh; }
      if (changed && S.fit && S.pages.length) setZoom(0, S.fit);
    }, 200);
  });

  // drag & drop files
  const dz = $('#dropZone');
  viewer.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); dz.classList.add('drag'); } });
  viewer.addEventListener('dragleave', () => dz.classList.remove('drag'));
  viewer.addEventListener('drop', async (e) => {
    const files = [...e.dataTransfer.files].filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
    dz.classList.remove('drag'); if (!files.length) return; e.preventDefault();
    if (!S.pages.length) { await openDocument(files[0].name, await readFile(files[0])); if (files.length > 1) await insertDocuments(files.slice(1)); }
    else await insertDocuments(files);
  });

  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
    if (mod && k === 's') { e.preventDefault(); save(); return; }
    if (mod && k === 'o') { e.preventDefault(); $('#fileOpen').click(); return; }
    if (mod && k === 'f') { e.preventDefault(); if (S.pages.length) showInspector('search'); return; }
    if (typing || $('#dlg').open || !S.pages.length || pageMenu) return;
    const inThumbs = !!(e.target.closest && e.target.closest('#thumbs, #organizer'));
    if (inThumbs || S.organizer) {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deletePages(); return; }
      if (mod && k === 'a') { e.preventDefault(); S.selPages = new Set(S.pages.map((p) => p.uid)); renderThumbs(); return; }
      if (mod && k === 'd') { e.preventDefault(); duplicatePages(); return; }
      if (S.organizer && e.key === 'Escape') { e.preventDefault(); toggleOrganizer(false); return; }
    }
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 'c') { copyAnnot(); return; }
    if (mod && k === 'v') { e.preventDefault(); pasteAnnot(); return; }
    if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomStep(1); return; }
    if (mod && k === '-') { e.preventDefault(); zoomStep(-1); return; }
    if (mod && k === '0') { e.preventDefault(); setZoom(0, 'width'); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); deleteAnnot(S.sel); return; }
    if (e.key === 'Escape') { setTool('select'); select(null); return; }
    if (S.sel && e.key.startsWith('Arrow')) {
      e.preventDefault(); const f = findAnnot(S.sel); const st = e.shiftKey ? 10 : 1;
      const [dx, dy] = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[e.key];
      translateAnnot(f.a, clone(f.a), dx, dy); renderOverlay(f.p); pushHistory(); return;
    }
    if (mod || e.altKey) return;
    const map = { v: 'select', h: 'hand', t: 'text', e: 'edittext', n: 'note', p: 'ink', r: 'rect' };
    if (map[k]) setTool(map[k]);
  });
  window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
}

wire();
initFonts();
renderRibbon();
refreshInspector();
updateStatus();
updateUndo();
})();
