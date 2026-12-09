// Checks that every quotation in the library guides appears word for word in its public-domain source text.
// Usage: node tools/check_library_quotes.js   (exit 1 on any miss; the smoke test runs it too)
// Checked: each chapter `quote`, the Certain Way quote, keepLeave.certainty, and every “curly-quoted” phrase in our
// own summaries, except the phrases in NOT_QUOTES (our words in quote marks, not Wattles').
const fs = require('fs');
const path = require('path');
const GUIDES = [{ file: 'the-science-of-getting-rich.js', source: 'the-science-of-getting-rich.gutenberg-59844.txt' }];
const NOT_QUOTES = new Set(['the book that inspired *The Secret*']);
const norm = (s) => s.replace(/[_*]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/--/g, '—').replace(/\s+/g, ' ').trim().toLowerCase();
function check() {
  const misses = [];
  for (const g of GUIDES) {
    const guide = require(path.join(__dirname, '..', 'content', 'library', g.file));
    const src = norm(fs.readFileSync(path.join(__dirname, '..', 'content', 'library', 'sources', g.source), 'utf8'));
    const quotes = [...guide.chapters.map((c) => c.quote), guide.certainWay.quote.text, guide.keepLeave.certainty];
    const prose = JSON.stringify([guide.intro, guide.oneParagraph, guide.certainWay, guide.secret, guide.chapters.map((c) => c.sum), guide.keepLeave, guide.faq]);
    for (const m of prose.matchAll(/“([^”]+)”/g)) if (!NOT_QUOTES.has(m[1])) quotes.push(m[1]);
    for (const q of quotes) {
      const n = norm(q).replace(/[.,;:]$/, '');
      if (!src.includes(n)) misses.push(`${g.file}: ${q}`);
    }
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
  const n = (q) => norm(q).replace(/[.,;:]$/, '');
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
