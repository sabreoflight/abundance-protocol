// Builds the 8 lesson worksheet PDFs into content/downloads/ from worksheets.json.
// Header reads "Lesson N · Step X", numbered to match the site (content/course.json).
// Run:  NODE_PATH=<folder with playwright-core> node production/worksheets/build_worksheets.js
// Uses the installed Google Chrome. Filenames stay the same (the site and emails link to them).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const W = JSON.parse(fs.readFileSync(path.join(__dirname, 'worksheets.json'), 'utf8'));
const course = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'course.json'), 'utf8'));
const lessons = course.lessons || course.modules || [];
const OUT = path.join(ROOT, 'content', 'downloads');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const SERIF = '"Bitstream Charter","Liberation Serif","Times New Roman",serif';
const CSS = `
@page{size:Letter;margin:0.55in 0.6in}
*{box-sizing:border-box}
body{font-family:"Inter",Arial,sans-serif;color:#1b2140;font-size:10.5pt;line-height:1.45;margin:0}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #1b2140;padding-bottom:8px;margin-bottom:12px}
.brand{font-size:8pt;letter-spacing:.35em;color:#a07a2c;font-weight:600}
h1{font-family:${SERIF};font-weight:400;font-size:26pt;margin:2px 0 0;line-height:1.05}
.ep{text-align:right;font-size:8.5pt;letter-spacing:.14em;color:#5a6286;text-transform:uppercase}
.ep b{display:block;font-size:13pt;color:#1b2140;letter-spacing:.04em}
.idea{font-family:${SERIF};font-size:12pt;font-style:italic;background:#f5f1e6;border-left:3px solid #c9a24c;padding:9px 12px;margin:0 0 14px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 22px}
h2{font-size:8.5pt;letter-spacing:.22em;color:#a07a2c;margin:0 0 5px;text-transform:uppercase}
ul{margin:0;padding:0;list-style:none}
.do li{padding-left:20px;position:relative;margin:4px 0}
.do li:before{content:"";position:absolute;left:0;top:3px;width:11px;height:11px;border:1.4px solid #1b2140;border-radius:2px}
.say li{font-family:${SERIF};font-size:11.5pt;margin:4px 0}
.say li:before{content:"\\201C";color:#c9a24c}.say li:after{content:"\\201D";color:#c9a24c}
.rem li{margin:4px 0;padding-left:12px;border-left:2px solid #d8dbe8}
.ref{margin-top:14px}
.ref .q{margin:8px 0 2px;font-weight:600}
.line{border-bottom:1px solid #b9bed3;height:20px}
.track{margin-top:14px}
.days{display:grid;gap:6px;margin-top:6px}
.d{border:1.2px solid #1b2140;border-radius:4px;height:30px;font-size:7pt;color:#5a6286;padding:2px 4px}
.foot{margin-top:14px;padding-top:6px;border-top:1px solid #d8dbe8;font-size:7.5pt;color:#5a6286;display:flex;justify-content:space-between}
`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const li = (xs) => xs.map((x) => `<li>${esc(x)}</li>`).join('');

function page(w, n) {
  const linesPer = w.reflect.length <= 3 ? 2 : 1;
  const ref = w.reflect.map((q) => `<div class="q">${esc(q)}</div>` + '<div class="line"></div>'.repeat(linesPer)).join('');
  const days = w.days || 7;
  const cols = days === 30 ? 10 : 7;
  const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const cells = Array.from({ length: days }, (_, i) => `<div class="d">${days === 30 ? 'Day ' + (i + 1) : week[i]}</div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=block" rel="stylesheet">
<style>${CSS}</style></head><body>
<div class="top"><div><div class="brand">MISSION ABUNDANCE · WORKSHEET</div><h1>${esc(w.title)}</h1></div><div class="ep">Lesson<b>${n} · ${esc(w.step)}</b></div></div>
<div class="idea">${esc(w.idea)}</div>
<div class="grid">
 <div><h2>Do</h2><ul class="do">${li(w.do)}</ul></div>
 <div><h2>Say</h2><ul class="say">${li(w.say)}</ul>
 <h2 style="margin-top:12px">Remember</h2><ul class="rem">${li(w.remember)}</ul></div>
</div>
<div class="ref"><h2>Reflect</h2>${ref}</div>
<div class="track"><h2>Track · ${esc(w.track)}</h2><div class="days" style="grid-template-columns:repeat(${cols},1fr)">${cells}</div></div>
<div class="foot"><span>The Abundance Protocol · Mission Abundance</span><span>A contemplative practice, not financial or professional advice.</span></div>
</body></html>`;
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  const p = await browser.newPage();
  for (const w of W) {
    const lesson = lessons.find((l) => l.title === w.title);
    if (!lesson) throw new Error(`No lesson in course.json titled "${w.title}"`);
    const file = lesson.worksheet;
    await p.setContent(page(w, lesson.n), { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    if (!(await p.evaluate(() => document.fonts.check('600 10pt Inter')))) throw new Error('Inter did not load');
    await p.pdf({ path: path.join(OUT, file), format: 'Letter', printBackground: true, preferCSSPageSize: true });
    console.log(`Lesson ${lesson.n} · ${w.step} -> ${file}`);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
