// Re-renders the tail of a teaser animation (from 1 s before its last scene to the end) with fonts
// loaded from ./fonts, using the installed Chrome. Writes JPEG frames named by their absolute frame number.
//   node render_tail.js <anim.html> <outdir> [--probe t1,t2,...]   (--probe: only render those times, as probe_<t>.jpg)
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const [, , html, outdir] = process.argv;
const probe = process.argv.includes('--probe') ? process.argv[process.argv.indexOf('--probe') + 1].split(',').map(Number) : null;
const FPS = 24;
const FONTS = `<style>
@font-face{font-family:"Bitstream Charter";src:url("fonts/charter_regular.woff2");font-weight:400;font-style:normal}
@font-face{font-family:"Bitstream Charter";src:url("fonts/charter_bold.woff2");font-weight:700;font-style:normal}
@font-face{font-family:"Bitstream Charter";src:url("fonts/charter_italic.woff2");font-weight:400;font-style:italic}
@font-face{font-family:"Bitstream Charter";src:url("fonts/charter_bold_italic.woff2");font-weight:700;font-style:italic}
@font-face{font-family:"Inter";src:url("fonts/inter-latin.woff2");font-weight:100 900;font-style:normal}
</style>`;

(async () => {
  fs.mkdirSync(outdir, { recursive: true });
  const src = fs.readFileSync(html, 'utf8');
  const tmp = path.join(path.dirname(path.resolve(html)), '_render_' + path.basename(html));
  fs.writeFileSync(tmp, src.replace(/<head>/i, '<head>' + FONTS).replace(/^(?![\s\S]*<head>)/, FONTS));
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.goto('file:///' + tmp.replace(/\\/g, '/'));
  await p.evaluate(async () => {
    for (const f of ['400 40px "Bitstream Charter"', '700 40px "Bitstream Charter"', '400 40px Inter', '500 40px Inter', '700 40px Inter']) await document.fonts.load(f);
    await document.fonts.ready;
  });
  const ok = await p.evaluate(() => [document.fonts.check('700 40px "Bitstream Charter"'), document.fonts.check('500 40px Inter')]);
  const { last, dur } = await p.evaluate(() => ({ last: SC[SC.length - 1].start, dur: DUR }));
  console.log(`fonts loaded: ${ok} · last scene starts ${last}s · total ${dur}s`);
  const grab = (t) => p.evaluate((t) => { render(t); return document.getElementById('c').toDataURL('image/jpeg', 0.93); }, t);
  if (probe) {
    for (const t of probe) fs.writeFileSync(path.join(outdir, `probe_${t}.jpg`), Buffer.from((await grab(t)).split(',')[1], 'base64'));
  } else {
    const f0 = Math.round((last - 1) * FPS), f1 = Math.round(dur * FPS);
    for (let f = f0; f < f1; f++) fs.writeFileSync(path.join(outdir, `f${String(f).padStart(6, '0')}.jpg`), Buffer.from((await grab(f / FPS)).split(',')[1], 'base64'));
    fs.writeFileSync(path.join(outdir, 'range.json'), JSON.stringify({ f0, f1, last, dur }));
    console.log(`rendered frames ${f0}..${f1 - 1}`);
  }
  await b.close();
  fs.unlinkSync(tmp);
})().catch((e) => { console.error(e); process.exit(1); });
