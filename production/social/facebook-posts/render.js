// Renders the first Facebook post image to marketing/facebook-posts/, auto-versioned (_v01, _v02...),
// plus a guide copy with the safe box outlined (preview only). Uses playwright-core + the installed Chrome.
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const out = path.resolve(__dirname, '../../../marketing/facebook-posts');
fs.mkdirSync(out, { recursive: true });
const n = fs.readdirSync(out).filter((f) => /^ma-fb-post-01-first_v\d+\.png$/.test(f)).length + 1;
const v = String(n).padStart(2, '0');
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  const url = pathToFileURL(path.join(__dirname, 'first-post.html')).href;
  await p.goto(url); await p.evaluate(() => document.fonts.ready);
  await p.locator('#post').screenshot({ path: path.join(out, `ma-fb-post-01-first_v${v}.png`) });
  await p.goto(url + '#guide'); await p.reload(); await p.evaluate(() => document.fonts.ready);
  await p.locator('#post').screenshot({ path: path.join(out, `_guide-post-01_v${v}.png`) });
  await b.close();
  console.log(path.join(out, `ma-fb-post-01-first_v${v}.png`));
})().catch((e) => { console.error(e); process.exit(1); });
