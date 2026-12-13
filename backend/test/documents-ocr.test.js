const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const X = require('../dist/documents/text-extract');
const { makeOcr } = require('../dist/documents/ocr');
const { DataStore } = require('../dist/data/store');
const { DocumentTextIndex } = require('../dist/documents/text-index');
const { makeTmpDir } = require('./helpers/tmp');

/** Reading images and scanned PDFs on the server (spec 2026-12-13). */

/** A reader that says what it was asked, without the real programs. */
const fakeOcr = (over = {}) => {
  const calls = [];
  return {
    calls,
    available: async () => over.available ?? true,
    image: async (buf) => { calls.push(['image', buf.length]); return over.image ?? 'عقد إيجار مكتب\nOffice lease'; },
    pdf: async (buf) => { calls.push(['pdf', buf.length]); return over.pdf ?? 'فاتورة رقم 12'; },
  };
};

/** A PDF with no text in it, as a scanner makes (just an empty page here). */
const blankPdf = () => {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
};

test('an image is read by OCR when the server has it, and marked as read from a scan', async () => {
  const ocr = fakeOcr();
  const read = await X.extractFileText({ fileName: 'lease.JPG', mimeType: 'image/jpeg', content: Buffer.from([1, 2, 3]) }, ocr);
  assert.equal(read.status, 'ok');
  assert.match(read.text, /عقد إيجار/);
  assert.equal(read.note, X.SCAN_NOTE);
  assert.deepEqual(ocr.calls, [['image', 3]]);
});

test('without OCR an image stays unsupported, as before', async () => {
  const none = await X.extractFileText({ fileName: 'a.png', mimeType: 'image/png', content: Buffer.from([1]) });
  assert.equal(none.status, 'unsupported');
  const off = await X.extractFileText({ fileName: 'a.png', content: Buffer.from([1]) }, fakeOcr({ available: false }));
  assert.equal(off.status, 'unsupported');
  assert.equal(off.note, X.NO_OCR_NOTE);
});

test('a PDF with text is not scanned; one without text is', async () => {
  const ocr = fakeOcr();
  const scan = await X.extractFileText({ fileName: 'bill.pdf', mimeType: 'application/pdf', content: blankPdf() }, ocr);
  assert.equal(scan.status, 'ok');
  assert.equal(scan.text, 'فاتورة رقم 12');
  assert.equal(scan.note, X.SCAN_NOTE);
  assert.equal(ocr.calls[0][0], 'pdf');
});

test('a scan with nothing in it is marked so it is not tried again; a failing reader is a failure, not a crash', async () => {
  const empty = await X.extractFileText({ fileName: 'p.png', content: Buffer.from([1]) }, fakeOcr({ image: '  \n ' }));
  assert.equal(empty.status, 'empty');
  assert.equal(empty.note, X.SCAN_EMPTY_NOTE);
  const broken = { available: async () => true, image: async () => { throw new Error('tesseract: bad image'); }, pdf: async () => '' };
  const failed = await X.extractFileText({ fileName: 'p.png', content: Buffer.from([1]) }, broken);
  assert.equal(failed.status, 'failed');
  assert.match(failed.note, /bad image/);
});

test('GIF and HEIC are not sent to the reader (tesseract cannot open them)', async () => {
  const ocr = fakeOcr();
  assert.equal((await X.extractFileText({ fileName: 'a.heic', content: Buffer.from([1]) }, ocr)).status, 'unsupported');
  assert.equal(ocr.calls.length, 0);
  assert.equal(X.isScannable('scan.pdf'), true);
  assert.equal(X.isScannable('x.tiff', 'image/tiff'), true);
  assert.equal(X.isScannable('x.gif'), false);
  assert.equal(X.isScannable('notes.docx'), false);
});

test('the reader is available only with both programs and both languages', async () => {
  const run = (langs, pdftoppm = true) => async (cmd) => {
    if (cmd === 'tesseract') return Buffer.from(langs);
    if (!pdftoppm) throw new Error('spawn pdftoppm ENOENT');
    throw new Error('pdftoppm: pdftoppm version 24.02.0');
  };
  assert.equal(await makeOcr(run('List of available languages (3):\nara\neng\nosd\n')).available(), true);
  assert.equal(await makeOcr(run('List of available languages (2):\neng\nosd\n')).available(), false, 'no Arabic');
  assert.equal(await makeOcr(run('ara\neng', false)).available(), false, 'no pdftoppm');
  assert.equal(await makeOcr(async () => { throw new Error('spawn tesseract ENOENT'); }).available(), false);
});

test('files read before the server could scan are read again once, and only images and PDFs', async () => {
  const dir = makeTmpDir();
  const store = new DataStore({ dbPath: path.join(dir, 'ocr.db'), seedOnEmpty: false });
  const company = store.listCompanies()[0] ?? store.createCompany({ name: 'Scan Co' });
  const add = (fileName, mimeType) => store.createRecordAttachment({ companyId: company.id, entityType: 'company', entityId: company.id, fileName, mimeType, content: Buffer.from([1, 2]) });
  const img = add('id-card.jpg', 'image/jpeg');
  const pdf = add('scan.pdf', 'application/pdf');
  const gif = add('anim.gif', 'image/gif');
  const before = new DocumentTextIndex(store, () => ({}), { warn() {} });
  await before.backfill();
  assert.equal(before.get('attachment', img.id).status, 'unsupported', 'no reader yet');

  const ocr = fakeOcr();
  const after = new DocumentTextIndex(store, () => ({}), { warn() {} }, ocr);
  await after.backfill();
  await after.idle();
  assert.equal(after.get('attachment', img.id).status, 'ok');
  assert.equal(after.get('attachment', gif.id).status, 'unsupported', 'gif left as it was');
  const pdfRead = after.get('attachment', pdf.id);
  assert.ok(['ok', 'failed'].includes(pdfRead.status), 'the broken test PDF is tried');
  const tried = ocr.calls.length;

  await after.backfill();
  await after.idle();
  assert.equal(ocr.calls.length, tried, 'nothing is scanned twice');
  store.close?.();
});

const haveTools = (() => {
  try {
    const langs = execFileSync('tesseract', ['--list-langs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return /\bara\b/.test(langs) && /\beng\b/.test(langs);
  } catch { return false; }
})();

test('the real reader reads an English and Arabic scan', { skip: !haveTools && 'tesseract with Arabic or pdftoppm not installed' }, async () => {
  const fixture = path.join(__dirname, 'fixtures', 'scan-ar-en.png');
  const ocr = makeOcr();
  assert.equal(await ocr.available(), true);
  const image = await X.extractFileText({ fileName: 'scan.png', mimeType: 'image/png', content: fs.readFileSync(fixture) }, ocr);
  assert.equal(image.status, 'ok');
  assert.match(image.text, /Invoice/i);
  assert.match(image.text, /البوابة الصناعية/);

  const pdfFixture = path.join(__dirname, 'fixtures', 'scan-ar-en.pdf');
  const scanned = await X.extractFileText({ fileName: 'scan.pdf', mimeType: 'application/pdf', content: fs.readFileSync(pdfFixture) }, ocr);
  assert.equal(scanned.note, X.SCAN_NOTE);
  assert.match(scanned.text, /Invoice/i);
  assert.equal(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('taskflow-scan-')).length, 0, 'pages rendered for reading are removed');
});
