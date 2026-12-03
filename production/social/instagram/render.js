// Renders the Instagram carousel and Reel covers to marketing/instagram/, auto-versioned (_v01, _v02...),
// plus guide copies of the covers showing the part the profile grid displays. playwright-core + installed Chrome.
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const out = path.resolve(__dirname, '../../../marketing/instagram');
fs.mkdirSync(out, { recursive: true });
const n = fs.readdirSync(out).filter((f) => /^ma-ig-post-01-slide1_v\d+\.png$/.test(f)).length + 1;
const v = String(n).padStart(2, '0');
const shots = [['#s1', 'ma-ig-post-01-slide1'], ['#s2', 'ma-ig-post-01-slide2'], ['#s3', 'ma-ig-post-01-slide3'], ['#s4', 'ma-ig-post-01-slide4'],
  ['#s5', 'ma-ig-post-01-slide5'], ['#s6', 'ma-ig-post-01-slide6'], ['#rc-weight', 'ma-ig-reel-cover-the-weight'], ['#rc-right', 'ma-ig-reel-cover-right']];
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1200, height: 2000 }, deviceScaleFactor: 1 });
  const url = pathToFileURL(path.join(__dirname, 'ig-art.html')).href;
  await p.goto(url); await p.evaluate(() => document.fonts.ready);
  for (const [sel, name] of shots) await p.locator(sel).screenshot({ path: path.join(out, `${name}_v${v}.png`) });
  await p.goto(url + '#guide'); await p.reload(); await p.evaluate(() => document.fonts.ready);
  for (const [sel, name] of shots.slice(6)) await p.locator(sel).screenshot({ path: path.join(out, `_guide-${name}_v${v}.png`) });
  await b.close();
  console.log(`rendered ${shots.length} images, v${v}, into ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
