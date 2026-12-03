// Renders the YouTube banner and thumbnail to marketing/youtube/, auto-versioned (_v01, _v02...),
// plus guide copies showing the banner's all-device safe area and the thumbnail's timestamp corner.
// Also reports whether every text box sits inside the banner safe area. playwright-core + installed Chrome.
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const out = path.resolve(__dirname, '../../../marketing/youtube');
fs.mkdirSync(out, { recursive: true });
const n = fs.readdirSync(out).filter((f) => /^ma-yt-banner-2560x1440_v\d+\.png$/.test(f)).length + 1;
const v = String(n).padStart(2, '0');
const shots = [['#banner', 'ma-yt-banner-2560x1440'], ['#thumb-weight', 'ma-yt-thumb-the-weight']];
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  if (process.argv[2] === 'watermark') {
    const wp = await b.newPage({ viewport: { width: 600, height: 600 }, deviceScaleFactor: 1 });
    await wp.goto(pathToFileURL(path.join(__dirname, 'yt-art.html')).href); await wp.evaluate(() => document.fonts.ready);
    await wp.evaluate(() => { document.documentElement.style.background = 'transparent'; document.body.style.background = 'transparent'; });
    const wn = String(fs.readdirSync(out).filter((f) => /^ma-yt-watermark-150_v\d+\.png$/.test(f)).length + 1).padStart(2, '0');
    await wp.locator('#watermark').screenshot({ path: path.join(out, `ma-yt-watermark-150_v${wn}.png`), omitBackground: true });
    await b.close(); console.log(`rendered watermark v${wn}`); return;
  }
  const p = await b.newPage({ viewport: { width: 2700, height: 1600 }, deviceScaleFactor: 1 });
  const url = pathToFileURL(path.join(__dirname, 'yt-art.html')).href;
  await p.goto(url); await p.evaluate(() => document.fonts.ready);
  const check = await p.evaluate(() => {
    const art = document.getElementById('banner').getBoundingClientRect();
    return [...document.querySelectorAll('#banner .eyebrow, #banner h1, #banner .url, #banner .mark')].map((el) => {
      const r = el.getBoundingClientRect();
      let x0 = r.left - art.left, x1 = r.right - art.left, y0 = r.top - art.top, y1 = r.bottom - art.top;
      if (el.tagName === 'H1') { const rg = document.createRange(); rg.selectNodeContents(el); const rr = rg.getBoundingClientRect(); x1 = rr.right - art.left; }
      return { el: el.className || el.tagName, x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y0), y1: Math.round(y1), inside: x0 >= 507 && x1 <= 2053 && y0 >= 508 && y1 <= 931 };
    });
  });
  console.log(JSON.stringify(check));
  for (const [sel, name] of shots) await p.locator(sel).screenshot({ path: path.join(out, `${name}_v${v}.png`) });
  await p.goto(url + '#guide'); await p.reload(); await p.evaluate(() => document.fonts.ready);
  for (const [sel, name] of shots) await p.locator(sel).screenshot({ path: path.join(out, `_guide-${name}_v${v}.png`) });
  await b.close();
  console.log(`rendered ${shots.length} images, v${v}, into ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
