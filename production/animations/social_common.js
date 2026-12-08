/* Shared engine for Mission Abundance social videos (the "For the one who…" series and after).
   Same look as the teasers and "The Weight": gradient night ground, drifting dust, serif headlines (Tinos)
   with gold emphasis that glows and underlines, gold emblem end card, vignette.
   A video page sets window.VIDEO = {dur, bg:[[t,top,bottom],…], scenes:[…], visual(gt), dust(d,gt)?, endAt}
   before loading this file. Scenes: {start, dur, lines:[[vertical text, horizontal text, row 1|2, t0, t1|null, kind]], last?, brand?}
   Open with #v (1080x1920) or #h (1920x1080). render(seconds) is deterministic; window.DUR is the length. */
const FMT = location.hash.includes('h') ? 'h' : 'v';
const W = FMT === 'h' ? 1920 : 1080, H = FMT === 'h' ? 1080 : 1920, TAU = Math.PI * 2;
const cv = document.getElementById('c'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const eo = (x) => 1 - Math.pow(1 - clamp(x), 3);
const eio = (x) => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;
function mul(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, a)})`;
const GOLD = [242, 196, 109], BLUE = [143, 180, 255], WHITE = [232, 238, 255], GRAY = [128, 138, 165], STEEL = [104, 122, 158], ROSE = [222, 128, 140], WARM = [255, 226, 170];
function orb(x, y, r, c, a) { if (r <= 0 || a <= 0) return; const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(c, a)); g.addColorStop(.4, rgba(c, a * .33)); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
function ring(x, y, r, c, a, lw = 1.5) { if (r <= 0 || a <= 0) return; ctx.strokeStyle = rgba(c, a); ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); }
function dot(x, y, r, c, a) { if (r <= 0 || a <= 0) return; ctx.fillStyle = rgba(c, a); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
function star4(x, y, r, c, a, rot = 0) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = rgba(c, a); ctx.beginPath(); const k = r * .07; ctx.moveTo(0, -r); ctx.quadraticCurveTo(k, -k, r, 0); ctx.quadraticCurveTo(k, k, 0, r); ctx.quadraticCurveTo(-k, k, -r, 0); ctx.quadraticCurveTo(-k, -k, 0, -r); ctx.fill(); ctx.restore(); }

// layout per format: visual centre and scale, headline rows, brand label, end card
const L = FMT === 'v'
  ? { cx: 540, cy: 760, sc: 1.5, y1: 1290, hs: 78, gap: 150, brandY: 230, end: { cy: 700, sc: 1.55, mission: 1130, abund: 1260, url: 1430, asz: 118, usz: 50, msz: 40 } }
  : { cx: 960, cy: 400, sc: 1.02, y1: 800, hs: 72, gap: 100, brandY: 96, end: { cy: 330, sc: 1.0, mission: 640, abund: 762, url: 888, asz: 112, usz: 46, msz: 36 } };

const V = window.VIDEO; const DUR = V.dur; window.DUR = DUR;
const BGK = V.bg.map((k) => [k[0], hex(k[1]), hex(k[2])]);
function bgAt(t) { for (let i = 0; i < BGK.length - 1; i++) { const a = BGK[i], b = BGK[i + 1]; if (t <= b[0]) { const u = eio((t - a[0]) / (b[0] - a[0] || 1)); return [mix(a[1], b[1], u), mix(a[2], b[2], u)]; } } return [BGK[BGK.length - 1][1], BGK[BGK.length - 1][2]]; }
const dr = mul(11), DUST = Array.from({ length: FMT === 'v' ? 150 : 170 }, () => ({ x: dr() * W, y: dr() * H, r: .6 + dr() * 1.8, s: 3 + dr() * 9, ph: dr() * TAU, a: .15 + dr() * .45, dx: (dr() - .5) * 6 }));
function drawBG(gt) {
  const [top, bot] = bgAt(gt); const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, rgba(top, 1)); g.addColorStop(1, rgba(bot, 1)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const ox = W / 2 + Math.sin(gt * .05) * (W * .24), oy = H * .38 + Math.cos(gt * .04) * 80; orb(ox, oy, Math.max(W, H) * .42, mix(bot, [255, 255, 255], .18), .35);
  for (const d of DUST) { const y0 = V.dust ? V.dust(d, gt) : d.y - gt * d.s; const x = ((d.x + gt * d.dx) % W + W) % W, y = ((y0 % H) + H) % H; dot(x, y, d.r, WHITE, d.a * (.5 + .5 * Math.sin(gt * .6 + d.ph))); }
}
function vBrand(t) { const e = eo(t / 1.2); for (let k = 0; k < 6; k++) { const r = ((t * 42 + k * 60) % 340); ring(0, 0, r, GOLD, (1 - r / 340) * .55 * e, 1.6); } orb(0, 0, 230, GOLD, .55 * e); dot(0, 0, 12, [255, 244, 210], e); star4(0, 0, 90 * e, GOLD, .65 * e, t * .12); }

let LT = 0, A = 1;
const KCOL = { h: [246, 242, 232], s: [197, 205, 230] };
// Widest a caption line may be: TikTok's safe area is x 60-960 on 1080, so 840 centred keeps clear of its buttons.
const MAXW = FMT === 'v' ? 840 : 1680;
function T(str, y, size, t0, t1, kind = 'h', fadeIn = 1.8) {
  const p = eo((LT - t0) / fadeIn); const a = p * (t1 ? 1 - eo((LT - (t1 - 1.5)) / 1.5) : 1) * A; if (a <= .003) return;
  const dy = (1 - p) * 16; const lines = str.split('\n');
  const fam = kind === 'h' ? 'Tinos' : 'Inter'; const wt = kind === 's' ? 300 : kind === 'e' ? 500 : 400; const sp = kind === 's' ? .4 : 0;
  // Shrink the whole caption (all its lines alike) if any line would run past the safe width.
  const widest = Math.max(...lines.map((ln) => ln.split('*').reduce((w, s, i) => { ctx.font = `${i % 2 ? (kind === 's' ? 400 : 700) : wt} ${size}px ${fam}`; return w + ctx.measureText(s).width; }, 0)));
  if (widest > MAXW) size = Math.floor(size * MAXW / widest);
  lines.forEach((ln, li) => {
    const segs = ln.split('*'); ctx.save(); ctx.letterSpacing = sp + 'px'; ctx.textAlign = 'left';
    const ws = segs.map((s, i) => { ctx.font = `${i % 2 ? (kind === 's' ? 400 : 700) : wt} ${size}px ${fam}`; return ctx.measureText(s).width; });
    const tot = ws.reduce((a, b) => a + b, 0); let x = W / 2 - tot / 2; const yy = y + dy + li * (size * (kind === 's' ? 1.55 : 1.25));
    segs.forEach((s, i) => {
      ctx.font = `${i % 2 ? (kind === 's' ? 400 : 700) : wt} ${size}px ${fam}`;
      if (i % 2) {
        const pulse = .5 + .5 * Math.sin(LT * 1.6 + i);
        ctx.shadowColor = rgba(GOLD, .85 * a); ctx.shadowBlur = 10 + 12 * pulse * eo((LT - t0 - .6) / 1.2); ctx.fillStyle = rgba(GOLD, a); ctx.fillText(s, x, yy); ctx.shadowBlur = 0;
        const u = eo((LT - t0 - 1.1) / 1.6); if (u > 0) { ctx.strokeStyle = rgba(GOLD, .65 * a); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x, yy + size * .16); ctx.lineTo(x + ws[i] * u, yy + size * .16); ctx.stroke(); }
      } else { ctx.fillStyle = kind === 'e' ? rgba(GOLD, a) : rgba(KCOL[kind] || KCOL.h, a); ctx.fillText(s, x, yy); }
      x += ws[i];
    }); ctx.restore();
  });
}
function label(s, x, y, size, c, a, sp) { ctx.save(); ctx.font = `600 ${size}px Inter`; ctx.letterSpacing = sp + 'px'; ctx.textAlign = 'center'; ctx.fillStyle = rgba(c, a); ctx.fillText(s, x, y); ctx.restore(); }

function render(gt) {
  gt = clamp(gt, 0, DUR - .001); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  drawBG(gt);
  const s = V.scenes.find((s) => gt >= s.start && gt < s.start + s.dur) || V.scenes[V.scenes.length - 1];
  const sf = s.fade || .9; // scene fade; quick beats use a shorter one
  LT = gt - s.start; A = eo(LT / sf) * (s.last ? 1 : eo((s.dur - LT) / sf)) * (s.last ? 1 - eo((LT - (s.dur - 1.5)) / 1.5) : 1);
  const toBrand = eo((gt - V.endAt) / 1.4), out = s.last ? 1 - eo((LT - (s.dur - 1.5)) / 1.5) : 1;
  ctx.save(); ctx.translate(L.cx, lerp(L.cy, L.end.cy, toBrand)); const sc = lerp(L.sc, L.end.sc, toBrand); ctx.scale(sc, sc);
  ctx.globalAlpha = (1 - toBrand) * out; if (toBrand < 1) V.visual(gt); ctx.globalAlpha = toBrand * out; if (toBrand > 0) vBrand(gt - V.endAt); ctx.restore(); ctx.globalAlpha = 1;
  if (!s.brand) label('MISSION ABUNDANCE', W / 2 + 6, L.brandY, FMT === 'v' ? 26 : 22, GOLD, .85 * eo(gt / 1.5), 12);
  // Lines: [vertical, horizontal, row, t0, t1, kind, opts]. opts: {fade: seconds to fade in, size: {v, h}}.
  // A scene with stack:true places its lines one under another (multi-line captions push the next down),
  // starting at s.y?.[v|h] or the usual first row.
  let sy = s.stack ? ((s.y && s.y[FMT]) || L.y1) : 0;
  for (const l of s.lines) {
    const o = l[6] || {}, txt = FMT === 'v' ? l[0] : l[1], kind = l[5] || 'h', size = (o.size && o.size[FMT]) || L.hs;
    let y;
    if (s.stack) { y = sy; sy += txt.split('\n').length * size * (kind === 's' ? 1.55 : 1.25) + Math.max(L.gap - L.hs * 1.25, L.hs * .5); }
    else { const two = l[0].includes('\n') && FMT === 'v'; y = l[2] === 1 ? L.y1 : L.y1 + (two ? L.gap + 60 : L.gap); }
    T(txt, y, size, l[3], l[4], kind, o.fade || 1.8);
  }
  if (s.brand) { const E = L.end; T('M I S S I O N', E.mission, E.msz, .6, null, 'e'); T('*ABUNDANCE*', E.abund, E.asz, 1.1, null, 'h'); T('missionabundance.ca', E.url, E.usz, 2.4, null, 'e');
    if (V.endLine) T(V.endLine, E.url + (FMT === 'v' ? 100 : 80), E.usz, 3.2, null, 'h'); } // optional offer line under the link (e.g. the price)
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .46, W / 2, H / 2, Math.max(W, H) * .68); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  // Optional: V.overlay(gt) is drawn last, above the vignette, in screen pixels (the pre-roll ad's split end card).
  if (V.overlay) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.shadowBlur = 0; V.overlay(gt); }
}
window.render = render;
document.fonts.ready.then(() => render(location.hash.match(/t=([\d.]+)/) ? +RegExp.$1 : 5));
