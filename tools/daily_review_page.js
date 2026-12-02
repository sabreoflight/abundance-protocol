#!/usr/bin/env node
// Builds Kennon's review page for the Daily Mission content: every entry by weekday, with
// "Looks good" / "Change this" and a note, saved to the artifact's db (collection "reviews",
// one doc per entry id) so Claude can read the marks back. Each mark stores a hash of the entry's
// text; when an entry is edited later, its old mark shows "edited since your note".
//   node tools/daily_review_page.js <out.html>
// Publish with capabilities {db:{}}; republish after content edits (marks are kept in db).
const fs = require('fs');
const crypto = require('crypto');
const dailyContent = require('../lib/dailyContent');
const config = require('../lib/config');

const out = process.argv[2];
if (!out) { console.error('Usage: node tools/daily_review_page.js <out.html>'); process.exit(1); }
const C = dailyContent.load(config.DAILY_CONTENT_DIR);
const DAYS = [['vision', 'Monday', 'Vision'], ['gratitude', 'Tuesday', 'Gratitude'], ['release', 'Wednesday', 'Release the contest'],
  ['work', 'Thursday', 'The daily work'], ['give', 'Friday', 'Give first'], ['unhurried', 'Saturday', 'Unhurried'], ['lookback', 'Sunday', 'Look back']];
const pick = (e) => ({ id: e.id, quote: e.quote, by: e.by, where: e.where || '', reflection: e.reflection || '', mission: e.mission || '', prompt: e.prompt || '' });
const hash = (e) => crypto.createHash('sha256').update([e.quote, e.reflection, e.mission, e.prompt].join('\n')).digest('hex').slice(0, 12);
const groups = DAYS.map(([t, day, label]) => ({ key: t, day, label, entries: C.pools[t].map((e) => ({ ...pick(e), h: hash(e) })) }));
groups.push({ key: 'reserve', day: 'Reserve', label: 'Light days, used only if a weekday runs out', entries: C.reserve.map((e) => ({ ...pick(e), h: hash(e) })) });
const total = groups.reduce((n, g) => n + g.entries.length, 0);
const data = JSON.stringify(groups).replace(/</g, '\\u003c');
const built = new Date().toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' });

const html = `<title>Daily Mission review</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
/* VOICE everyday: reading a month of morning pages and marking them, on a phone between errands
   IDEA an editor's proof: each morning page as the member sees it, with a tick or a note in the margin
   PICTURE the review map: 7 weekdays by 5 weeks, every square lit by its mark, tap to jump
   COLOUR night navy ground (as the running list), cream ink, teal = looks good, gold = change
   TYPE Georgia for quotes and headings + system text
   LAYOUT one reading column of cards; the map up top; sticky weekday chips on scroll */
:root{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:#0b1024;color:#ece8dd;font:16px/1.55 system-ui,"Segoe UI",sans-serif;overflow-x:clip}
main{max-width:860px;margin:0 auto;padding-block:28px 100px;padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
h1{font:400 clamp(30px,5vw,42px)/1.1 Georgia,serif;margin:0 0 10px}
h2{font:400 clamp(22px,3vw,28px)/1.2 Georgia,serif;margin:36px 0 4px;color:#f2c46d;scroll-margin-top:70px}
.sub{color:#8f98bb;margin:0 0 14px;font-size:15px}
.lead{color:#b3bbd6;margin:0 0 8px}
.map{display:grid;grid-template-columns:auto repeat(5,minmax(0,1fr));gap:5px;margin:20px 0 8px;max-width:520px}
.map .lbl{font-size:13px;color:#8f98bb;align-self:center;padding-right:6px;white-space:nowrap}
.map button{height:34px;border-radius:7px;border:1px solid #28325e;background:#161f42;color:#8f98bb;font:600 13px system-ui;cursor:pointer}
.map button.ok{background:#1f4a46;border-color:#2c6b64;color:#6fd3c8}
.map button.change{background:#5a4513;border-color:#8a6a1e;color:#f2c46d}
.map button.stale{outline:2px dashed #f2c46d;outline-offset:-4px}
.tally{font-size:15px;color:#b3bbd6;margin:6px 0 0}
.tally b{color:#ece8dd}
.save{font-size:14px;color:#8f98bb;min-height:1.5em;margin:4px 0 0}
.save.bad{color:#f3a5a5}
nav{position:sticky;top:env(safe-area-inset-top,0px);z-index:2;background:#0b1024;display:flex;gap:6px;overflow-x:auto;padding:10px 0;margin-top:18px;border-bottom:1px solid #28325e}
body::before{content:"";position:fixed;top:0;left:0;right:0;height:env(safe-area-inset-top,0px);background:#0b1024;z-index:3}
nav a{flex:none;color:#ece8dd;text-decoration:none;font-size:14px;border:1px solid #28325e;border-radius:999px;padding:5px 12px;background:#161f42}
.filter{flex:none;margin-left:auto;font-size:14px;color:#b3bbd6;display:flex;align-items:center;gap:6px;white-space:nowrap}
.filter input{width:18px;height:18px}
article{background:#161f42;border:1px solid #28325e;border-radius:12px;padding:18px;margin-top:14px;scroll-margin-top:70px}
article.ok{border-color:#2c6b64}
article.change{border-color:#8a6a1e}
.meta{display:flex;justify-content:space-between;gap:10px;font-size:14px;color:#8f98bb;margin:0 0 6px}
.meta b{color:#f2c46d;font-weight:600}
blockquote{margin:4px 0 8px;font:italic 400 21px/1.4 Georgia,serif;color:#ece8dd}
.by{font-size:14px;color:#8f98bb;margin:0 0 12px}
.refl{color:#c9cfe4;margin:0 0 12px}
.box{background:#121a38;border:1px solid #28325e;border-radius:10px;padding:10px 12px;margin:0 0 10px;color:#c9cfe4}
.box b{display:block;font-size:13px;color:#f2c46d}
.box.p b{color:#6fd3c8}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.acts button{min-height:44px;padding:0 16px;border-radius:10px;border:1px solid #3a4677;background:#0b1024;color:#ece8dd;font:600 15px system-ui;cursor:pointer}
.acts button[aria-pressed=true].g{background:#1f4a46;border-color:#6fd3c8;color:#6fd3c8}
.acts button[aria-pressed=true].c{background:#5a4513;border-color:#f2c46d;color:#f2c46d}
.acts button.x{border-color:transparent;background:none;color:#8f98bb;font-weight:400}
textarea{display:block;width:100%;margin-top:10px;min-height:88px;padding:10px 12px;border-radius:10px;border:1px solid #3a4677;background:#0b1024;color:#ece8dd;font:16px/1.45 system-ui;resize:vertical}
.stale{color:#f2c46d;font-size:14px;margin:8px 0 0}
.copy{margin-top:40px;background:#161f42;border:1px solid #8a6a1e;border-radius:12px;padding:16px}
.copy pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 ui-monospace,Consolas,monospace;color:#c9cfe4;margin:10px 0 0}
.copy button{min-height:44px;padding:0 16px;border-radius:10px;border:1px solid #f2c46d;background:#0b1024;color:#f2c46d;font:600 15px system-ui;cursor:pointer}
@media(prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
</style>
<main>
<h1>Daily Mission: read and mark</h1>
<p class="sub">${total} mornings · built ${built}</p>
<p class="lead">Read each morning as a member would. Tap <b>Looks good</b>, or <b>Change this</b> and say what you'd change in your own words. Your marks save as you go, and I read them from here and make the edits.</p>
<div class="map" id="map" aria-label="Review map: weekdays by week"></div>
<p class="tally" id="tally"></p>
<p class="save" id="save" role="status"></p>
<nav id="nav"></nav>
<div id="list"></div>
<div class="copy" id="copy" hidden>
  <b>Your marks are only on this device.</b> Saving to the page isn't available here. Copy this and paste it to Claude:
  <pre id="copytext"></pre>
  <button type="button" id="copybtn">Copy</button>
</div>
</main>
<script type="application/json" id="data">${data}</script>
<script>
{
const G = JSON.parse(document.getElementById('data').textContent);
const ALL = G.flatMap((g) => g.entries.map((e, i) => ({ ...e, g, week: i + 1 })));
const BY = Object.fromEntries(ALL.map((e) => [e.id, e]));
const marks = {};          // id -> {status, note, h, at}
let db = null, local = false, onlyOpen = false;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stale = (e) => marks[e.id] && marks[e.id].h !== e.h;

function card(e) {
  const m = marks[e.id] || {};
  return '<article id="e-' + esc(e.id) + '" class="' + (m.status || '') + '">' +
    '<p class="meta"><b>' + esc(e.g.day) + (e.g.key === 'reserve' ? '' : ' · week ' + e.week) + '</b><span>' + esc(e.id) + '</span></p>' +
    '<blockquote>“' + esc(e.quote) + '”</blockquote>' +
    '<p class="by">' + esc(e.by) + (e.where ? ' · ' + esc(e.where) : '') + '</p>' +
    (e.reflection ? '<p class="refl">' + esc(e.reflection) + '</p>' : '') +
    '<p class="box"><b>Today\\'s mission</b>' + esc(e.mission) + '</p>' +
    (e.prompt ? '<p class="box p"><b>Journal prompt</b>' + esc(e.prompt) + '</p>' : '') +
    '<div class="acts"><button type="button" class="g" data-act="ok" data-id="' + esc(e.id) + '" aria-pressed="' + (m.status === 'ok') + '">Looks good</button>' +
    '<button type="button" class="c" data-act="change" data-id="' + esc(e.id) + '" aria-pressed="' + (m.status === 'change') + '">Change this</button>' +
    (m.status ? '<button type="button" class="x" data-act="clear" data-id="' + esc(e.id) + '">Clear</button>' : '') + '</div>' +
    (m.status === 'change' ? '<textarea id="n-' + esc(e.id) + '" data-id="' + esc(e.id) + '" placeholder="What would you change? Your own words are fine.">' + esc(m.note || '') + '</textarea>' : '') +
    (stale(e) ? '<p class="stale">Edited since your mark. Read it again.</p>' : '') +
    '</article>';
}

function renderMap() {
  const rows = G.filter((g) => g.key !== 'reserve').map((g) => '<span class="lbl">' + esc(g.day.slice(0, 3)) + '</span>' +
    [0, 1, 2, 3, 4].map((i) => { const e = g.entries[i]; if (!e) return '<span></span>';
      const m = marks[e.id]; return '<button type="button" data-jump="' + esc(e.id) + '" class="' + (m ? m.status : '') + (stale(e) ? ' stale' : '') + '" aria-label="' + esc(g.day + ' week ' + (i + 1)) + '">' + (i + 1) + '</button>'; }).join(''));
  $('map').innerHTML = rows.join('');
  const ok = ALL.filter((e) => marks[e.id]?.status === 'ok').length, ch = ALL.filter((e) => marks[e.id]?.status === 'change').length;
  $('tally').innerHTML = '<b>' + (ok + ch) + ' of ' + ALL.length + '</b> marked · ' + ok + ' look good · ' + ch + ' to change';
}

function renderList() {
  $('list').innerHTML = G.map((g) => {
    const es = g.entries.map((e) => BY[e.id]).filter((e) => !onlyOpen || !marks[e.id] || marks[e.id].status === 'change' || stale(e));
    return '<h2 id="g-' + g.key + '">' + esc(g.day) + '</h2><p class="sub">' + esc(g.label) + '</p>' + (es.length ? es.map(card).join('') : '<p class="sub">All marked.</p>');
  }).join('');
}

function renderNav() {
  $('nav').innerHTML = G.map((g) => '<a href="#g-' + g.key + '">' + esc(g.key === 'reserve' ? 'Reserve' : g.day.slice(0, 3)) + '</a>').join('') +
    '<label class="filter"><input type="checkbox" id="only"' + (onlyOpen ? ' checked' : '') + '> Only unmarked and changes</label>';
}

function render() { renderMap(); renderList(); renderNav(); refreshCopy(); }
function rerenderCard(id) { const el = $('e-' + id); if (el) el.outerHTML = card(BY[id]); renderMap(); refreshCopy(); }

function refreshCopy() {
  if (!local) return;
  const lines = ALL.filter((e) => marks[e.id]).map((e) => e.id + ': ' + (marks[e.id].status === 'ok' ? 'looks good' : 'CHANGE: ' + (marks[e.id].note || '(no note)')));
  $('copytext').textContent = lines.join('\\n') || 'Nothing marked yet.';
}

function say(t, bad) { $('save').textContent = t; $('save').className = 'save' + (bad ? ' bad' : ''); }

const writing = {}, queued = {};
async function save(id) {
  const m = marks[id];
  if (local || !db) { try { localStorage.setItem('dm-review', JSON.stringify(marks)); } catch {} return; }
  if (writing[id]) { queued[id] = true; return; }
  writing[id] = true; say('Saving…');
  try {
    if (m) await db.collection('reviews').doc(id).set({ status: m.status, note: m.note || '', h: m.h, at: Date.now() });
    else await db.collection('reviews').doc(id).delete();
    say('Saved.');
  } catch (err) { say('Couldn\\'t save that one (' + (err?.code || 'error') + '). Try again in a moment.', true); }
  writing[id] = false;
  if (queued[id]) { queued[id] = false; save(id); }
}

document.addEventListener('click', (ev) => {
  const j = ev.target.closest('[data-jump]');
  if (j) { const e = BY[j.dataset.jump]; if (onlyOpen) { onlyOpen = false; renderList(); renderNav(); } $('e-' + e.id)?.scrollIntoView(); return; }
  if (ev.target.id === 'copybtn') { navigator.clipboard?.writeText($('copytext').textContent).then(() => say('Copied.'), () => say('Copy didn\\'t work here: select the text and copy it.', true)); return; }
  const b = ev.target.closest('[data-act]'); if (!b) return;
  const id = b.dataset.id, e = BY[id], act = b.dataset.act;
  if (act === 'clear') delete marks[id];
  else marks[id] = { status: act, note: marks[id]?.note || '', h: e.h };
  rerenderCard(id); save(id);
  if (act === 'change') $('n-' + id)?.focus();
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'only') { onlyOpen = ev.target.checked; renderList(); } });
const timers = {};
document.addEventListener('input', (ev) => {
  const t = ev.target; if (t.tagName !== 'TEXTAREA') return;
  const id = t.dataset.id; marks[id] = { ...marks[id], note: t.value, h: BY[id].h };
  refreshCopy(); clearTimeout(timers[id]); say('Typing…');
  timers[id] = setTimeout(() => save(id), 900);
});
document.addEventListener('focusout', (ev) => { const t = ev.target; if (t.tagName === 'TEXTAREA' && timers[t.dataset.id]) { clearTimeout(timers[t.dataset.id]); timers[t.dataset.id] = null; save(t.dataset.id); } });

function goLocal() {
  local = true; $('copy').hidden = false;
  try { Object.assign(marks, JSON.parse(localStorage.getItem('dm-review') || '{}')); } catch {}
  say('Saving to the page isn\\'t available here, so marks stay on this device. See the box at the bottom.', true);
  render();
}

render();
say('Loading your marks…');
const giveUp = setTimeout(goLocal, 10000);
(async () => {
  try { db = await window.claude?.use?.('db'); } catch { db = null; }
  if (!db) { clearTimeout(giveUp); goLocal(); return; }
  db.collection('reviews').onSnapshot((snap) => {
    clearTimeout(giveUp);
    if (local) return;
    let changed = false;
    for (const d of snap.docs) {
      const v = d.data(); if (!v || !BY[d.id]) continue;
      if (document.activeElement?.dataset?.id === d.id && timers[d.id]) continue; // don't fight the box being typed in
      const cur = marks[d.id];
      if (!cur || cur.status !== v.status || cur.note !== v.note || cur.h !== v.h) { marks[d.id] = { status: v.status, note: v.note || '', h: v.h }; changed = true; }
    }
    for (const id of Object.keys(marks)) if (!snap.docs.some((d) => d.id === id) && !writing[id]) { delete marks[id]; changed = true; }
    if (changed || $('save').textContent.startsWith('Loading')) { render(); say(snap.empty ? 'Nothing marked yet. Start anywhere.' : 'Your marks are loaded.'); }
  }, (err) => { clearTimeout(giveUp); say('Couldn\\'t load marks (' + (err?.code || 'error') + ').', true); });
})();
}
</script>`;
fs.writeFileSync(out, html);
console.log(`Wrote ${out} (${total} entries)`);
