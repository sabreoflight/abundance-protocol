#!/usr/bin/env node
// Builds a review page of the Daily Mission content, week by week, from content/daily.
//   node tools/daily_preview.js <out.html>
// The page is plain HTML (no scripts) so it can be published as an artifact and read on a phone.
const fs = require('fs');
const path = require('path');
const dailyContent = require('../lib/dailyContent');
const config = require('../lib/config');

const out = process.argv[2];
if (!out) { console.error('Usage: node tools/daily_preview.js <out.html>'); process.exit(1); }
const C = dailyContent.load(config.DAILY_CONTENT_DIR);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = [['vision', 'Monday', 'Vision'], ['gratitude', 'Tuesday', 'Gratitude'], ['release', 'Wednesday', 'Release the contest'],
  ['work', 'Thursday', 'The daily work'], ['give', 'Friday', 'Give first'], ['unhurried', 'Saturday', 'Unhurried'], ['lookback', 'Sunday', 'Look back']];
const weeks = Math.max(...DAYS.map(([t]) => C.pools[t].length));
const raw = (id) => { // the "checked" note, read straight from the file
  for (const [t] of DAYS) {
    const m = fs.readFileSync(path.join(config.DAILY_CONTENT_DIR, `${t}.md`), 'utf8').match(new RegExp(`## ${id}\\n[\\s\\S]*?checked: (.*)`));
    if (m) return m[1];
  }
  return '';
};
const card = (e, day, label) => {
  const ocr = /OCR/.test(raw(e.id));
  return `<article class="card">
    <p class="day">${day} · ${esc(label)} <span class="id">${esc(e.id)}</span></p>
    <blockquote>“${esc(e.quote)}”</blockquote>
    <p class="by">${esc(e.by)}${e.where ? ` · ${esc(e.where)}` : ''}${ocr ? ' <span class="ocr">OCR text: spot-check against the scan</span>' : ''}</p>
    ${e.reflection ? `<p>${esc(e.reflection)}</p>` : ''}
    <p class="mission"><b>Today's mission</b>${esc(e.mission)}</p>
    ${e.prompt ? `<p class="prompt"><b>Journal prompt</b>${esc(e.prompt)}</p>` : ''}
  </article>`;
};
let body = '';
for (let w = 0; w < weeks; w++) {
  body += `<h2>Week ${w + 1}${w === 0 ? ': the roots (Wattles)' : ''}</h2><div class="grid">`;
  for (const [t, day, label] of DAYS) { const e = C.pools[t][w]; if (e) body += card(e, day, label); }
  body += '</div>';
}
const total = Object.values(C.pools).flat().length;
const html = `<title>Daily Mission · Content</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
/* VOICE everyday: calm reading of a month of morning pages
   IDEA the member's own daily page, laid out week by week like a printed devotional
   PICTURE the pages themselves: quote large, mission boxed
   COLOUR night navy ground, cream ink, gold for the day and mission
   TYPE Georgia display + system text
   LAYOUT laptop: two or three cards per row; phone: one column */
:root{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:#0b1024;color:#ece8dd;font:16px/1.55 system-ui,"Segoe UI",sans-serif;overflow-x:clip}
main{max-width:1240px;margin:0 auto;padding-block:28px 80px;padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
h1{font:400 clamp(30px,5vw,40px)/1.1 Georgia,serif;margin:0 0 10px}
h2{font:400 clamp(22px,3vw,28px)/1.2 Georgia,serif;margin:40px 0 12px;color:#f2c46d}
.lead{color:#b3bbd6;max-width:75ch}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:14px}
.card{background:#161f42;border:1px solid #28325e;border-radius:12px;padding:18px 18px 14px}
.card p{margin:0 0 10px;color:#b3bbd6}
.day{font-size:14px;color:#f2c46d !important;font-weight:600}
.id{float:right;color:#8f98bb;font-weight:400}
blockquote{margin:6px 0 8px;font:italic 400 20px/1.35 Georgia,serif;color:#ece8dd}
.by{font-size:13px;color:#8f98bb !important}
.ocr{display:inline-block;margin-top:4px;color:#f3c6a5;border:1px solid #6b5a2a;border-radius:6px;padding:1px 6px}
.mission,.prompt{background:#121a38;border:1px solid #28325e;border-radius:10px;padding:10px 12px}
.mission b,.prompt b{display:block;font-size:13px;color:#f2c46d}
.prompt b{color:#6fd3c8}
</style>
<main>
<h1>The Daily Mission: the first ${weeks} weeks</h1>
<p class="lead">${total} mornings, five per weekday. A member gets these in order on each weekday, starting from their own first morning, and never sees one twice. Every quote was checked word for word against a full text. Modern voices (Bob Proctor, Napoleon Hill's definite chief aim, Brian Tracy, James Clear) appear only in the reflections, in our own words. Reflections, missions and prompts are draft copy for your review.</p>
${body}
</main>`;
fs.writeFileSync(out, html);
console.log(`Wrote ${out} (${total} entries, ${weeks} weeks)`);
