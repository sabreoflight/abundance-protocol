"""Readable YouTube thumbnails for the three free hour meditations (1280x720 JPG, same sky as the videos).
  python render_yt_thumbs.py
Writes ../youtube/<track>-yt-thumb_vNN.jpg (never overwrites). Title stays clear of the bottom-right
corner, where YouTube puts the 1:00:00 duration stamp.
"""
import base64, re
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "youtube"
OUT.mkdir(exist_ok=True)
THUMBS = {
    "theta": {"lines": [["An hour of", False], ["gratitude.", True]], "sub": "Guided meditation · 6 Hz theta binaural beat"},
    "delta": {"lines": [["Gratitude", False], ["for sleep.", True]], "sub": "Guided sleep meditation · 2.5 Hz delta binaural beat"},
    "alpha": {"lines": [["A grateful", False], ["morning.", True]], "sub": "Guided meditation · strings tuned to 432 Hz"},
}

DRAW = """c => {
  window.setup({ fmt: 'h', track: c.track, label: '', dur: 60, lines: [] });
  STARS = STARS.filter((s) => s.y < 150 || s.x < 150 || s.x > W - 150);
  scene(6);
  emblem(W / 2, 150, 0.95, 1.2, 1);
  ctx.save(); ctx.font = '600 38px Inter'; ctx.textAlign = 'center'; ctx.fillStyle = rgba(GOLD, 1);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '9px';
  ctx.fillText('MISSION ABUNDANCE', W / 2 + 4, 290); ctx.restore();
  let px = 250; const maxW = 1500;
  const widest = (p) => Math.max(...c.lines.map(([t, g]) => { ctx.font = `${g ? 'italic ' : ''}400 ${p}px Tinos`; return ctx.measureText(t).width; }));
  while (widest(px) > maxW) px -= 4;
  const lh = px * 0.98, y0 = 520;
  c.lines.forEach(([t, g], k) => centered(t, y0 + k * lh, `${g ? 'italic ' : ''}400 ${px}px Tinos`, g ? GOLD : CREAM, 1, g ? GOLD : null));
  centered(c.sub, y0 + lh + 150, '400 50px Inter', SOFT, 1);
  const o = document.createElement('canvas'); o.width = 1280; o.height = 720;
  const k = o.getContext('2d'); k.imageSmoothingQuality = 'high'; k.drawImage(cv, 0, 0, 1280, 720);
  return o.toDataURL('image/jpeg', 0.92);
}"""

with sync_playwright() as p:
    br = p.chromium.launch(channel="chrome", headless=True)
    pg = br.new_page(viewport={"width": 1920, "height": 1080})
    pg.goto((HERE / "short_visual.html").as_uri()); pg.evaluate("fontsReady()")
    pg.evaluate("document.fonts.load('600 40px Inter')"); pg.evaluate("document.fonts.load('400 50px Inter')")
    for track, c in THUMBS.items():
        url = pg.evaluate(DRAW, {"track": track, **c})
        nums = [int(m.group(1)) for q in OUT.glob(f"{track}-yt-thumb_v*.jpg") if (m := re.search(r"_v(\d+)\.jpg$", q.name))]
        out = OUT / f"{track}-yt-thumb_v{max(nums, default=0) + 1:02d}.jpg"
        out.write_bytes(base64.b64decode(url.split(",", 1)[1])); print(out, out.stat().st_size)
    br.close()
