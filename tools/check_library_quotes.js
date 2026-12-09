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
  return misses;
}
if (require.main === module) {
  const misses = check();
  if (misses.length) { console.log(`${misses.length} quote(s) not found word for word in the source:\n  ${misses.join('\n  ')}`); process.exit(1); }
  console.log('All library quotes match their sources.');
}
module.exports = { check };
