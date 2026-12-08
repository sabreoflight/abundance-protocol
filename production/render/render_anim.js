// Renders a canvas animation (deterministic render(t), window.DUR) with the installed Chrome.
//   node render_anim.js <anim.html> <v|h> <out.mp4>            silent H.264, 24 fps, frames piped to ffmpeg
//   node render_anim.js <anim.html> <v|h> <out.jpg> --snap 3,10,25   one contact sheet of those moments
// Needs: npm i playwright-core (uses channel "chrome"), ffmpeg on PATH.
const { chromium } = require('playwright-core');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const path = require('path');
const [, , html, fmt, out] = process.argv;
const snap = process.argv.includes('--snap') ? process.argv[process.argv.indexOf('--snap') + 1].split(',').map(Number) : null;
const FPS = 24;

(async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--allow-file-access-from-files'] }); // local screenshots drawn on the canvas stay exportable
  const p = await b.newPage({ viewport: { width: 400, height: 400 } });
  await p.goto(pathToFileURL(path.resolve(html)).href + '#' + fmt);
  await p.evaluate(async () => { await document.fonts.ready; for (const f of ['400 60px Tinos', '700 60px Tinos', '300 40px Inter', '500 40px Inter', '600 40px Inter']) await document.fonts.load(f); });
  const info = await p.evaluate(() => ({ dur: window.DUR, w: document.getElementById('c').width, h: document.getElementById('c').height }));
  const grab = (t) => p.evaluate((t) => { render(t); return document.getElementById('c').toDataURL('image/jpeg', 0.95); }, t);
  if (snap) {
    // contact sheet: frames side by side at 1/3 size
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', '-', '-vf', `scale=iw/3:-1,tile=${snap.length}x1:padding=8:color=black`, '-frames:v', '1', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (const t of snap) ff.stdin.write(Buffer.from((await grab(t)).split(',')[1], 'base64'));
    ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  } else {
    const n = Math.round(info.dur * FPS);
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let f = 0; f < n; f++) {
      const ok = ff.stdin.write(Buffer.from((await grab(f / FPS)).split(',')[1], 'base64'));
      if (!ok) await new Promise((r) => ff.stdin.once('drain', r));
      if (f % 240 === 0) process.stdout.write(`  ${fmt} frame ${f}/${n}\n`);
    }
    ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  }
  console.log(`${out} (${info.w}x${info.h}, ${info.dur}s)`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
