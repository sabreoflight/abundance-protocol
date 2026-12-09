// Checks that every quotation in the library guides appears word for word in its public-domain source text.
// Usage: node tools/check_library_quotes.js   (exit 1 on any miss; the smoke test runs it too)
// For each guide: every chapter/lesson `quote` must sit in THAT chapter of the source; section quotes, the Certain Way
// quote and keepLeave.certainty must be in the book; every “curly-quoted” phrase in our own prose must be in the book,
// except NOT_QUOTES and the guide's `notQuotes` (other people's words); and every `absent` line must NOT be in it.
const fs = require('fs');
const path = require('path');
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII', 'XXIII', 'XXIV'];
const WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen'];
const GUIDES = [
  { file: 'the-science-of-getting-rich.js', source: 'the-science-of-getting-rich.gutenberg-59844.txt', split: /\nCHAPTER ([IVXL]+)\. / },
  // The 1928 scan is OCR: lesson headings sit alone on a line ("Lesson  Two"), keyed here by number.
  { file: 'the-law-of-success.js', source: 'the-law-of-success.archive-1928.txt',
    split: new RegExp(`\nLesson[ \t]+(${WORDS.join('|')})[ \t]*\n`), key: (w) => String(WORDS.indexOf(w) + 1) },
  // Chapter numerals sit alone on a line. The transcription is checked against OCR of the 1926 volumes 2-5 for III-XVIII.
  { file: 'the-secret-of-the-ages.js', source: 'the-secret-of-the-ages.archive-1926.txt',
    split: new RegExp(`\n[ \t]*(${ROMAN.slice(0, 24).join('|')})[ \t]*\n`),
    scans: { file: 'the-secret-of-the-ages.scans-1926-vols2-5.txt', chapters: ROMAN.slice(2, 18) } },
];
const NOT_QUOTES = new Set(['the book that inspired *The Secret*']);
// Matching ignores what OCR and typesetting vary: page-number lines, words broken across lines (¬), quote marks and
// apostrophes, the kind of dash, spaces before punctuation, case and spacing.
const norm = (s) => s.replace(/\r\n/g, '\n').replace(/^[ \t]*-[ \t]*[0-9ivxl]+[ \t]*-[ \t]*$/gim, ' ').replace(/¬\s*/g, '')
  .replace(/[_*]/g, '').replace(/["'‘’“”]/g, '').replace(/\s*(--|[—–-])\s*/g, '-').replace(/\s+([,.;:!?])/g, '$1')
  .replace(/\s+/g, ' ').trim().toLowerCase();
const clip = (q) => norm(q).replace(/[.,;:]$/, '');
// Raw page OCR also needs its running headers (“166”, “ALADDIN & COMPANY”, “400 THE MASTER OF YOUR FATE”) dropped and
// words hyphenated across lines rejoined.
const scanNorm = (raw) => norm(raw.replace(/\r\n/g, '\n').split('\n').filter((l) => { const s = l.trim();
  return !/^\d{1,3}$/.test(s) && !/^(\d{1,3}\s+)?[A-Z&'’ ,.-]{6,}(\s+\d{1,3})?$/.test(s); }).join('\n')
  .replace(/([a-z])-[ \t]*\n\s*([a-z])/g, '$1$2'));
function check() {
  const misses = [];
  for (const g of GUIDES) {
    const guide = require(path.join(__dirname, '..', 'content', 'library', g.file));
    const raw = fs.readFileSync(path.join(__dirname, '..', 'content', 'library', 'sources', g.source), 'utf8').replace(/\r\n/g, '\n');
    const src = norm(raw);
    // Chapter by chapter: each chapter quote must be inside its own chapter.
    const parts = raw.split(g.split); const chap = {};
    for (let i = 1; i < parts.length - 1; i += 2) { const k = g.key ? g.key(parts[i]) : parts[i]; chap[k] = (chap[k] || '') + ' ' + norm(parts[i + 1]); }
    for (const c of guide.chapters) if (c.quote && !(chap[c.n] || '').includes(clip(c.quote))) misses.push(`${g.file}: not in chapter ${c.n}: ${c.quote}`);
    if (g.scans) {
      const scan = scanNorm(fs.readFileSync(path.join(__dirname, '..', 'content', 'library', 'sources', g.scans.file), 'utf8'));
      for (const c of guide.chapters) if (c.quote && g.scans.chapters.includes(c.n) && !scan.includes(clip(c.quote)))
        misses.push(`${g.file}: chapter ${c.n} quote not in the 1926 scans: ${c.quote}`);
    }
    const quotes = [];
    if (guide.certainWay) quotes.push(guide.certainWay.quote.text);
    if (guide.keepLeave.certainty) quotes.push(guide.keepLeave.certainty);
    for (const s of guide.sections || []) if (s.quote) quotes.push(s.quote.text);
    const skip = new Set([...NOT_QUOTES, ...(guide.notQuotes || [])]);
    const prose = JSON.stringify([guide.intro, guide.oneParagraph, guide.certainWay, guide.secret, (guide.sections || []).map((s) => [s.h2, s.paras]),
      guide.chapters.map((c) => c.sum), guide.keepLeave, guide.faq, guide.living]);
    for (const m of prose.matchAll(/“([^”]+)”/g)) if (!skip.has(m[1])) quotes.push(m[1]);
    for (const q of quotes) if (!src.includes(clip(q))) misses.push(`${g.file}: ${q}`);
    for (const a of guide.absent || []) if (src.includes(clip(a))) misses.push(`${g.file}: marked absent, but it IS in the book: ${a}`);
  }
  return misses.concat(checkQuotesPage());
}

// The quotes page: every quote must sit in the book AND chapter it cites; the "Real" originals in the shared list
// must too; and a "Not in the books we checked" line must be absent from all of them.
const SPLIT = { sogr: /\nCHAPTER ([IVXL]+)\. /, sobw: /\nCHAPTER ([IVXL]+)\.\s/, wit: /\n {20,}([IVXL]+)\.[ \t]*\n/ };
function chaptersOf(key, file) {
  const parts = fs.readFileSync(path.join(__dirname, '..', 'content', 'library', 'sources', file), 'utf8').replace(/\r\n/g, '\n').split(SPLIT[key]);
  const out = {};
  for (let i = 1; i < parts.length - 1; i += 2) out[parts[i]] = (out[parts[i]] || '') + ' ' + norm(parts[i + 1]);
  return out;
}
function checkQuotesPage() {
  const misses = [];
  const page = require(path.join(__dirname, '..', 'content', 'library', 'wallace-wattles-quotes.js'));
  const books = {};
  for (const [k, b] of Object.entries(page.books)) books[k] = chaptersOf(k, b.source);
  const n = clip;
  const inChapter = (q, book, ch, label) => {
    if (!books[book]) return misses.push(`quotes page: unknown book ${book}: ${q}`);
    if (!page.chapterTitles[book] || !page.chapterTitles[book][ch]) misses.push(`quotes page: no chapter title for ${book} ${ch}`);
    if (!(books[book][ch] || '').includes(n(q))) misses.push(`quotes page (${label}): not in ${book} chapter ${ch}: ${q}`);
  };
  for (const t of page.themes) for (const q of t.quotes) inChapter(q.text, q.book, q.ch, t.id);
  for (const s of page.shared) {
    if (s.original) inChapter(s.original, s.book, s.ch, 'shared');
    else if (Object.values(books).some((chs) => Object.values(chs).some((txt) => txt.includes(n(s.text)))))
      misses.push(`quotes page: marked not found, but it IS in a book: ${s.text}`);
  }
  const fq = JSON.stringify(page.faq);
  for (const m of fq.matchAll(/“([^”]+)”/g)) {
    if (/^Wallace D\. Wattles|^a Certain Way$/.test(m[1])) continue;
    if (!Object.values(books).some((chs) => Object.values(chs).some((txt) => txt.includes(n(m[1]))))) misses.push(`quotes page faq: ${m[1]}`);
  }
  return misses;
}
if (require.main === module) {
  const misses = check();
  if (misses.length) { console.log(`${misses.length} quote(s) not found word for word in the source:\n  ${misses.join('\n  ')}`); process.exit(1); }
  console.log('All library quotes match their sources.');
}
module.exports = { check, checkQuotesPage };
