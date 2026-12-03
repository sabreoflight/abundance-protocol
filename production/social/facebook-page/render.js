// Renders the Facebook Page profile + cover to marketing/facebook-page/, auto-versioned (_v01, _v02...).
// Usage: node production/social/facebook-page/render.js
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('url');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../../..');
const src = path.join(__dirname, 'page-art.html');
const out = path.join(root, 'marketing', 'facebook-page');

function nextVersion() {
  fs.mkdirSync(out, { recursive: true });
  let n = 0;
  for (const f of fs.readdirSync(out)) { const m = f.match(/_v(\d+)\.png$/); if (m) n = Math.max(n, +m[1]); }
  return String(n + 1).padStart(2, '0');
}

(async () => {
  const v = nextVersion();
  const b = await chromium.launch({ channel: 'chrome' });
  const page = await b.newPage({ viewport: { width: 1700, height: 1500 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(src).href);
  await page.evaluate(() => document.fonts.ready);
  const ok = await page.evaluate(() => ['400 20px Tinos', 'italic 400 20px Tinos', '700 20px Inter', '500 20px Inter'].map((f) => [f, document.fonts.check(f)]));
  console.log('fonts', JSON.stringify(ok));
  if (ok.some(([, y]) => !y)) throw new Error('font not loaded');
  const shots = [['#profile', `ma-fb-profile-720_v${v}.png`], ['#cover', `ma-fb-cover-1640x624_v${v}.png`]];
  for (const [sel, name] of shots) {
    await page.locator(sel).screenshot({ path: path.join(out, name) });
    console.log(path.join(out, name));
  }
  // preview with mobile-safe guide
  await page.evaluate(() => document.body.classList.add('guide'));
  await page.locator('#cover').screenshot({ path: path.join(out, `_guide-cover_v${v}.png`) });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
