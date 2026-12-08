// Small enhancements: discourage saving protected videos, confirm matching passwords,
// and show a slim buy bar on phones once the hero's button has scrolled away.
// After a tagged visit (missionabundance.ca/ig lands on /?src=ig), the server has already counted
// the source, so tidy the address bar back to the plain page.
if (/[?&](src|via|utm_[a-z]+)=/.test(location.search)) {
  const u = new URL(location.href);
  for (const k of [...u.searchParams.keys()]) if (k === 'src' || k === 'via' || k.startsWith('utm_')) u.searchParams.delete(k);
  history.replaceState(history.state, '', u.pathname + u.search + u.hash);
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('video[data-protect]').forEach((v) => {
    v.addEventListener('contextmenu', (e) => e.preventDefault());
    v.setAttribute('disablepictureinpicture', '');
  });

  const pw = document.getElementById('password');
  const confirm = document.getElementById('confirm');
  if (pw && confirm) {
    const check = () => confirm.setCustomValidity(confirm.value && confirm.value !== pw.value ? "Passwords don't match." : '');
    pw.addEventListener('input', check);
    confirm.addEventListener('input', check);
  }

  // Daily Mission: until the member picks a time zone, use the browser's (so Day 1 and the
  // morning email follow their own clock). Runs once; the server then marks it as set.
  const probe = document.querySelector('[data-tz-auto]');
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* very old browser */ }
  if (probe && zone && zone !== probe.dataset.tzAuto && !sessionStorage.getItem('ma-tz-sent')) {
    sessionStorage.setItem('ma-tz-sent', '1');
    fetch('/app/tz', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ tz: zone }) })
      .then((r) => { if (r.ok) location.reload(); }).catch(() => {});
  }

  // One meditation at a time: starting one pauses any other on the page.
  document.addEventListener('play', (e) => {
    if (e.target.closest && e.target.closest('.med-card')) document.querySelectorAll('.med-card video').forEach((o) => { if (o !== e.target && !o.paused) o.pause(); });
  }, true);

  // The ad before the free meditations: its own video, played in the same player, then the meditation.
  // Once per page visit (the first meditation played); no skipping unless data-skip > 0. Begin opens the offer in a
  // new tab and pauses the ad; pressing play resumes it. If the ad can't load, the meditation plays straight away.
  let adSeen = false;
  const adNote = (m, where = '') => { const body = new URLSearchParams(where ? { m, where } : { m }); if (!(navigator.sendBeacon && navigator.sendBeacon('/meditations/ad', body))) fetch('/meditations/ad', { method: 'POST', body, keepalive: true }).catch(() => {}); };
  document.querySelectorAll('.med-player[data-preroll]').forEach((wrap) => {
    const v = wrap.querySelector('video');
    const medSrc = v.getAttribute('src'), adSrc = wrap.dataset.preroll, skipAfter = Number(wrap.dataset.skip || 0);
    v.controls = false;
    const cover = document.createElement('button');
    cover.type = 'button'; cover.className = 'pre-cover'; cover.setAttribute('aria-label', 'Play');
    cover.innerHTML = '<span class="pre-play" aria-hidden="true"></span>';
    wrap.appendChild(cover);
    let ui = null, running = false;
    const startMed = () => {
      running = false; delete v.dataset.ad;
      if (ui) { ui.remove(); ui = null; }
      cover.remove(); wrap.classList.remove('pre-on');
      v.src = medSrc; v.controls = true;
      v.play().catch(() => {});
    };
    const tick = () => {
      if (!ui || !v.duration) return;
      const left = Math.max(0, Math.ceil(v.duration - v.currentTime));
      ui.querySelector('.pre-time').textContent = `0:${String(left).padStart(2, '0')}`;
      ui.querySelector('.pre-bar i').style.transform = `scaleX(${Math.min(1, v.currentTime / v.duration)})`;
      // The ad's last 2.95 s is a split card whose lower half is painted gold (BEGIN · $19): that whole half becomes the link.
      const cta = ui.querySelector('.pre-cta'), onCard = v.currentTime >= v.duration - 2.95;
      cta.classList.toggle('card', onCard); cta.classList.toggle('pill', onCard && wrap.dataset.card === 'pill');
      const sk = ui.querySelector('.pre-skip');
      if (sk) { const w = Math.ceil(skipAfter - v.currentTime); sk.disabled = w > 0; sk.textContent = w > 0 ? `Skip in ${w}` : 'Skip ad ›'; }
    };
    const runAd = () => {
      adSeen = true; running = true; v.dataset.ad = '1'; wrap.classList.add('pre-on');
      ui = document.createElement('div'); ui.className = 'pre-ui';
      ui.innerHTML = `<span class="pre-badge">Ad · <span class="pre-time">0:17</span></span>
        <a class="pre-cta" href="/?src=med-ad#price" target="_blank" rel="noopener">Begin · ${wrap.dataset.price || '$19'} <span aria-hidden="true">↗</span></a>
        ${skipAfter > 0 ? '<button type="button" class="pre-skip" disabled>Skip</button>' : ''}
        <span class="pre-bar" aria-hidden="true"><i></i></span>`;
      wrap.appendChild(ui);
      ui.querySelector('.pre-cta').addEventListener('click', (e) => { adNote('click', e.currentTarget.classList.contains('card') ? 'card' : 'bar'); v.pause(); cover.hidden = false; });
      const sk = ui.querySelector('.pre-skip');
      if (sk) sk.addEventListener('click', () => { if (!sk.disabled) { adNote('skip'); startMed(); } });
      cover.hidden = true;
      v.src = adSrc;
      v.play().then(() => adNote('shown')).catch(startMed);
    };
    cover.addEventListener('click', () => {
      if (running) { cover.hidden = true; v.play().catch(() => {}); return; }   // resume a paused ad
      if (adSeen) startMed(); else runAd();
    });
    v.addEventListener('click', () => { if (running && !v.paused) { v.pause(); cover.hidden = false; } });   // tap pauses the ad, like any player
    v.addEventListener('timeupdate', () => { if (running) tick(); });
    v.addEventListener('ended', () => { if (running) { adNote('done'); startMed(); } });
    v.addEventListener('error', () => { if (running) startMed(); });
  });

  // Free meditations: tell the server how much of each hour was actually heard (5 min, 30 min, the end),
  // so the owner can see which one people listen to. Counts real playing time; skipping ahead adds nothing.
  // (While the ad plays in the same player, nothing is counted: data-ad is set.)
  document.querySelectorAll('video[src^="/meditations/play/"]').forEach((v) => {
    const [, , , t, e] = v.getAttribute('src').split('/');
    let heard = 0, last = null;
    const sent = new Set();
    const note = (m) => {
      if (sent.has(m)) return;
      sent.add(m);
      const body = new URLSearchParams({ t, e, m });
      if (!(navigator.sendBeacon && navigator.sendBeacon('/meditations/listened', body))) {
        fetch('/meditations/listened', { method: 'POST', body, keepalive: true }).catch(() => {});
      }
    };
    v.addEventListener('timeupdate', () => {
      if (v.dataset.ad) { last = null; return; }
      const now = v.currentTime;
      if (last !== null && !v.paused && now > last && now - last < 2) heard += now - last;
      last = now;
      if (heard >= 300) note('m5');
      if (heard >= 1800) note('m30');
    });
    v.addEventListener('seeking', () => { last = null; });
    v.addEventListener('ended', () => { if (!v.dataset.ad && v.duration && heard >= v.duration / 2) note('end'); });
  });

  const bar = document.getElementById('stickybar');
  const hero = document.getElementById('hero-cta');
  if (bar && hero && 'IntersectionObserver' in window) {
    const price = document.getElementById('price');
    let heroVisible = true;
    let priceVisible = false;
    const update = () => { bar.hidden = heroVisible || priceVisible; };
    new IntersectionObserver(([e]) => { heroVisible = e.isIntersecting; update(); }).observe(hero);
    if (price) new IntersectionObserver(([e]) => { priceVisible = e.isIntersecting; update(); }).observe(price);
  }
});
