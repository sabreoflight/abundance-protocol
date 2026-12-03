// Small enhancements: discourage saving protected videos, confirm matching passwords,
// and show a slim buy bar on phones once the hero's button has scrolled away.
// After a tagged visit (missionabundance.ca/ig lands on /?src=ig), the server has already counted
// the source, so tidy the address bar back to the plain page.
if (/[?&](src|utm_[a-z]+)=/.test(location.search)) {
  const u = new URL(location.href);
  for (const k of [...u.searchParams.keys()]) if (k === 'src' || k.startsWith('utm_')) u.searchParams.delete(k);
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
