// Builds dist/: the static files to upload to any static host. Usage: node build.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = __dirname;
const dist = path.join(root, 'dist');

// Only what the app loads. OCR runs with OEM 1 (LSTM only), so only the -lstm cores are fetched.
const FILES = [
  'index.html', 'app.js', 'styles.css',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'vendor/pdf-lib.min.js', 'vendor/fontkit.umd.min.js',
  'vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js',
  'vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js', 'vendor/tesseract/core/tesseract-core-lstm.wasm.js',
  'vendor/tesseract/lang/ind.traineddata.gz', 'vendor/tesseract/lang/eng.traineddata.gz',
];

// No connect-src beyond 'self': the browser itself refuses to send anything to another server.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const THIRD_PARTY = [
  { name: 'PDF.js (pdfjs-dist)', pkg: 'pdfjs-dist', files: ['vendor/pdf.min.js', 'vendor/pdf.worker.min.js'], license: 'LICENSE' },
  { name: 'pdf-lib', pkg: 'pdf-lib', files: ['vendor/pdf-lib.min.js'], license: 'LICENSE.md' },
  { name: '@pdf-lib/fontkit', pkg: '@pdf-lib/fontkit', files: ['vendor/fontkit.umd.min.js'], license: null, holder: 'Devon Govett and contributors (fork maintained by Andrew Dillon)' },
  { name: 'Tesseract.js', pkg: 'tesseract.js', files: ['vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js'], license: 'LICENSE.md' },
  { name: 'Tesseract.js-core (Tesseract OCR compiled to WebAssembly)', pkg: 'tesseract.js-core', files: ['vendor/tesseract/core/*'], license: 'LICENSE' },
  {
    name: 'Tesseract trained data (ind, eng; tessdata_best int)', pkg: '@tesseract.js-data/eng', files: ['vendor/tesseract/lang/*'], license: null,
    note: 'Language models from the tesseract-ocr/tessdata_best project, licensed under the Apache License 2.0 (see the Tesseract.js-core section for the license text). npm packaging (@tesseract.js-data) is MIT licensed.',
  },
];

const MIT = (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

function hash(file) { return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex').slice(0, 10); }
function write(rel, content) { const p = path.join(dist, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content); }

fs.rmSync(dist, { recursive: true, force: true });
for (const f of FILES) {
  const src = path.join(root, f);
  if (!fs.existsSync(src)) throw new Error(`Missing ${f}. Run npm install and copy vendor files first.`);
  fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
  fs.copyFileSync(src, path.join(dist, f));
}

// index.html: CSP meta (for hosts without custom headers, e.g. GitHub Pages) and cache-busted app files.
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${CSP}">\n<meta name="referrer" content="no-referrer">`);
html = html.replace('href="styles.css"', `href="styles.css?v=${hash('styles.css')}"`).replace('src="app.js"', `src="app.js?v=${hash('app.js')}"`);
if (!html.includes('Content-Security-Policy')) throw new Error('CSP injection failed');
write('index.html', html);

// Netlify and Cloudflare Pages read _headers. frame-ancestors only works as a real header.
write('_headers', `/*
  Content-Security-Policy: ${CSP}; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), local-fonts=(self)

/index.html
  Cache-Control: no-cache

/
  Cache-Control: no-cache

/vendor/*
  Cache-Control: public, max-age=604800
`);
write('.nojekyll', ''); // GitHub Pages: serve files as they are

let notices = `Pena PDF memakai komponen pihak ketiga berikut. Lisensi masing-masing tercantum di bawah.
Pena PDF uses the following third-party components. Their licenses follow.\n`;
for (const t of THIRD_PARTY) {
  const pj = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', t.pkg, 'package.json'), 'utf8'));
  notices += `\n${'='.repeat(78)}\n${t.name} ${pj.version}\nLicense: ${pj.license}\nFiles: ${t.files.join(', ')}\nSource: ${typeof pj.repository === 'string' ? pj.repository : (pj.repository && pj.repository.url) || pj.homepage || ''}\n${'='.repeat(78)}\n\n`;
  if (t.note) notices += t.note + '\n';
  else if (t.license) notices += fs.readFileSync(path.join(root, 'node_modules', t.pkg, t.license), 'utf8').trim() + '\n';
  else notices += MIT(t.holder);
}
notices += `\n${'='.repeat(78)}\nFonts\n${'='.repeat(78)}\n\nArial and Bookman Old Style are NOT distributed with Pena PDF. When a user selects them, the
font files are read from that user's own computer (Local Font Access API or a file they pick),
cached only in that user's browser, and embedded in the PDFs that user creates.\n`;
write('THIRD_PARTY_LICENSES.txt', notices);

let total = 0;
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else total += fs.statSync(p).size; } })(dist);
console.log(`dist/ siap: ${(total / 1048576).toFixed(1)} MB`);
