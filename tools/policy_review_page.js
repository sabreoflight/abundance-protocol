#!/usr/bin/env node
// Builds Kennon's review page for the policies (/refund, /terms, /disclaimer), exactly as members see
// them with the $19-then-$9/year pricing on, one section per card, with "Looks good" / "Change this"
// and a note saved to the artifact's db (collection "reviews", doc id = section id; "general" holds
// the "anything missing?" note). Claude's suggestions show under the sections they concern.
//   node tools/policy_review_page.js <out.html>
// Publish with capabilities {db:{}}; republish after edits (marks are kept; edited sections show it).
const crypto = require('crypto');
const fs = require('fs');
// Render as production would: subscriptions on, the real support address and site.
Object.assign(process.env, { STRIPE_PRICE_PROTOCOL_ONCE: 'price_review', STRIPE_PRICE_DAILY_YEARLY: 'price_review',
  SUPPORT_EMAIL: 'info@missionabundance.ca', SITE_URL: 'https://missionabundance.ca' });
const views = require('../lib/views');

const out = process.argv[2];
if (!out) { console.error('Usage: node tools/policy_review_page.js <out.html>'); process.exit(1); }
const html = (key) => views.legalPage(key, null).match(/<section class="wrap prose legal"><h1>(.*?)<\/h1>([\s\S]*?)<\/section>/);

// Claude's suggestions (2026-12-02). Not legal advice: things to decide, each fixable in a sentence.
const NOTES = {
  'terms-data': 'Suggestion: name who else handles member data. Payments go through Stripe, emails through SMTP2GO, and the site is hosted by Render. Canada\'s privacy law (PIPEDA) expects people to be told that. One added sentence would do it.',
  'terms-contact': 'Suggestion: the Terms never mention the morning email. One line could say members get a short morning email they can stop with one click, or change the time of, from their account.',
  general: 'Two optional additions to consider: which law applies (for example, "These terms are governed by the laws of Ontario, Canada"), and what happens if a payment is disputed with the bank (access pauses while it is open, and the subscription is cancelled). The copy plan also says to have the policies looked at for your situation before launch.',
};

const sections = [];
const [, refundTitle, refundBody] = html('refund');
sections.push({ id: 'refund', page: refundTitle, url: '/refund', label: 'The whole policy', html: refundBody });
const [, termsTitle, termsBody] = html('terms');
for (const li of termsBody.match(/<li>[\s\S]*?<\/li>/g)) {
  const label = (li.match(/<strong>(.*?):?<\/strong>/) || [])[1].replace(/:$/, '');
  const id = 'terms-' + label.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '').split('-').slice(-1)[0];
  sections.push({ id, page: termsTitle, url: '/terms', label, html: li.replace(/^<li>|<\/li>$/g, '') });
}
const [, discTitle, discBody] = html('disclaimer');
sections.push({ id: 'disclaimer', page: discTitle, url: '/disclaimer', label: 'The whole page', html: discBody });
for (const s of sections) { s.h = crypto.createHash('sha256').update(s.html).digest('hex').slice(0, 12); s.note = NOTES[s.id] || ''; }
const ids = sections.map((s) => s.id);
if (new Set(ids).size !== ids.length) throw new Error('duplicate section ids: ' + ids.join(', '));
const built = new Date().toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' });
const data = JSON.stringify({ sections, general: NOTES.general }).replace(/</g, '\\u003c');

const page = `<title>Policy review</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
/* VOICE everyday: reading the small print once, carefully, on a phone
   IDEA a marked-up proof of the three policy pages, a tick or a note beside each clause
   PICTURE a row of ten squares, one per clause, lit by its mark
   COLOUR night navy ground (as the running list), cream ink, teal = looks good, gold = change or Claude's suggestion
   TYPE Georgia headings + system text at member reading size
   LAYOUT one reading column; the squares up top */
:root{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:#0b1024;color:#ece8dd;font:16px/1.6 system-ui,"Segoe UI",sans-serif;overflow-x:clip}
main{max-width:760px;margin:0 auto;padding-block:28px 100px;padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
h1{font:400 clamp(30px,5vw,42px)/1.1 Georgia,serif;margin:0 0 10px}
h2{font:400 clamp(22px,3vw,28px)/1.2 Georgia,serif;margin:34px 0 0;color:#f2c46d}
.sub{color:#8f98bb;margin:0 0 14px;font-size:15px}
.lead{color:#b3bbd6;margin:0 0 8px}
.map{display:flex;flex-wrap:wrap;gap:6px;margin:18px 0 6px}
.map button{width:40px;height:36px;border-radius:7px;border:1px solid #28325e;background:#161f42;color:#8f98bb;font:600 13px system-ui;cursor:pointer}
.map button.ok{background:#1f4a46;border-color:#2c6b64;color:#6fd3c8}
.map button.change{background:#5a4513;border-color:#8a6a1e;color:#f2c46d}
.map button.stale{outline:2px dashed #f2c46d;outline-offset:-4px}
.tally{font-size:15px;color:#b3bbd6;margin:4px 0 0}
.tally b{color:#ece8dd}
.save{font-size:14px;color:#8f98bb;min-height:1.5em;margin:4px 0 0}
.save.bad{color:#f3a5a5}
article{background:#161f42;border:1px solid #28325e;border-radius:12px;padding:18px;margin-top:14px;scroll-margin-top:20px}
article.ok{border-color:#2c6b64}
article.change{border-color:#8a6a1e}
.meta{display:flex;justify-content:space-between;gap:10px;font-size:14px;color:#8f98bb;margin:0 0 6px}
.meta b{color:#f2c46d;font-weight:600}
.body{color:#e1dccf}
.body p{margin:0}
.body strong{color:#ece8dd}
.claude{margin:12px 0 0;border-left:3px solid #f2c46d;padding:4px 0 4px 12px;color:#f2dca8;font-size:15px}
.claude b{display:block;font-size:13px;color:#f2c46d}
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
</style>
<main>
<h1>Policies: read and mark</h1>
<p class="sub">Refund Policy, Terms of Access and Disclaimer, as members will see them · built ${built}</p>
<p class="lead">Read each section. Tap <b>Looks good</b>, or <b>Change this</b> and say what you'd change in your own words. Where I'd suggest something, my note is in gold under that section. Take it or leave it. At the bottom, there's room for anything missing.</p>
<div class="map" id="map" aria-label="Review map: one square per section"></div>
<p class="tally" id="tally"></p>
<p class="save" id="save" role="status"></p>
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
const D = JSON.parse(document.getElementById('data').textContent);
const ALL = D.sections.concat([{ id: 'general', page: 'Anything missing?', url: '', label: 'Your overall notes', html: '', h: 'general', note: D.general }]);
const BY = Object.fromEntries(ALL.map((s) => [s.id, s]));
const marks = {};
let db = null, local = false;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stale = (s) => marks[s.id] && marks[s.id].h !== s.h;

function card(s) {
  const m = marks[s.id] || {};
  const general = s.id === 'general';
  return '<article id="e-' + esc(s.id) + '" class="' + (m.status || '') + '">' +
    '<p class="meta"><b>' + esc(s.label) + '</b><span>' + (s.url ? '<a href="https://missionabundance.ca' + esc(s.url) + '" style="color:#8fd3ff">missionabundance.ca' + esc(s.url) + '</a>' : '') + '</span></p>' +
    (s.html ? '<div class="body">' + s.html + '</div>' : '') +   // our own policy text, rendered by the site's code
    (s.note ? '<p class="claude"><b>Claude\\'s note</b>' + esc(s.note) + '</p>' : '') +
    '<div class="acts"><button type="button" class="g" data-act="ok" data-id="' + esc(s.id) + '" aria-pressed="' + (m.status === 'ok') + '">' + (general ? 'Nothing to add' : 'Looks good') + '</button>' +
    '<button type="button" class="c" data-act="change" data-id="' + esc(s.id) + '" aria-pressed="' + (m.status === 'change') + '">' + (general ? 'Add something' : 'Change this') + '</button>' +
    (m.status ? '<button type="button" class="x" data-act="clear" data-id="' + esc(s.id) + '">Clear</button>' : '') + '</div>' +
    (m.status === 'change' ? '<textarea id="n-' + esc(s.id) + '" data-id="' + esc(s.id) + '" placeholder="' + (s.note ? 'Say yes to my note, or what you\\'d change instead.' : 'What would you change? Your own words are fine.') + '">' + esc(m.note || '') + '</textarea>' : '') +
    (stale(s) ? '<p class="stale">Edited since your mark. Read it again.</p>' : '') +
    '</article>';
}
function renderMap() {
  $('map').innerHTML = ALL.map((s, i) => { const m = marks[s.id];
    return '<button type="button" data-jump="' + esc(s.id) + '" class="' + (m ? m.status : '') + (stale(s) ? ' stale' : '') + '" aria-label="' + esc(s.page + ': ' + s.label) + '">' + (s.id === 'general' ? '+' : i + 1) + '</button>'; }).join('');
  const ok = ALL.filter((s) => marks[s.id]?.status === 'ok').length, ch = ALL.filter((s) => marks[s.id]?.status === 'change').length;
  $('tally').innerHTML = '<b>' + (ok + ch) + ' of ' + ALL.length + '</b> marked · ' + ok + ' look good · ' + ch + ' to change';
}
function renderList() {
  let last = '';
  $('list').innerHTML = ALL.map((s) => { const h = s.page !== last ? '<h2>' + esc(s.page) + '</h2>' : ''; last = s.page; return h + card(s); }).join('');
}
function render() { renderMap(); renderList(); refreshCopy(); }
function rerenderCard(id) { const el = $('e-' + id); if (el) el.outerHTML = card(BY[id]); renderMap(); refreshCopy(); }
function refreshCopy() {
  if (!local) return;
  $('copytext').textContent = ALL.filter((s) => marks[s.id]).map((s) => s.id + ': ' + (marks[s.id].status === 'ok' ? 'looks good' : 'CHANGE: ' + (marks[s.id].note || '(no note)'))).join('\\n') || 'Nothing marked yet.';
}
function say(t, bad) { $('save').textContent = t; $('save').className = 'save' + (bad ? ' bad' : ''); }

const writing = {}, queued = {};
async function save(id) {
  const m = marks[id];
  if (local || !db) { try { localStorage.setItem('policy-review', JSON.stringify(marks)); } catch {} return; }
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
  if (j) { $('e-' + j.dataset.jump)?.scrollIntoView(); return; }
  if (ev.target.id === 'copybtn') { navigator.clipboard?.writeText($('copytext').textContent).then(() => say('Copied.'), () => say('Copy didn\\'t work here: select the text and copy it.', true)); return; }
  const b = ev.target.closest('[data-act]'); if (!b) return;
  const id = b.dataset.id, act = b.dataset.act;
  if (act === 'clear') delete marks[id];
  else marks[id] = { status: act, note: marks[id]?.note || '', h: BY[id].h };
  rerenderCard(id); save(id);
  if (act === 'change') $('n-' + id)?.focus();
});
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
  try { Object.assign(marks, JSON.parse(localStorage.getItem('policy-review') || '{}')); } catch {}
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
      if (document.activeElement?.dataset?.id === d.id && timers[d.id]) continue;
      const cur = marks[d.id];
      if (!cur || cur.status !== v.status || cur.note !== v.note || cur.h !== v.h) { marks[d.id] = { status: v.status, note: v.note || '', h: v.h }; changed = true; }
    }
    for (const id of Object.keys(marks)) if (!snap.docs.some((d) => d.id === id) && !writing[id]) { delete marks[id]; changed = true; }
    if (changed || $('save').textContent.startsWith('Loading')) { render(); say(snap.empty ? 'Nothing marked yet. Start anywhere.' : 'Your marks are loaded.'); }
  }, (err) => { clearTimeout(giveUp); say('Couldn\\'t load marks (' + (err?.code || 'error') + ').', true); });
})();
}
</script>`;
fs.writeFileSync(out, page);
console.log(`Wrote ${out}: ${sections.map((s) => s.id).join(', ')}, general`);
