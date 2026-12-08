// Free guided meditations: the lead magnet.
//   /meditations             public page: every track plays free, with a quiet spoken reminder every five minutes
//   POST /meditations        email in -> a sign-in link by email (no password, no account)
//   /meditations/unlock?t=   the link: confirms the email and remembers this device (signed cookie, ~13 months)
//   /meditations/library     the uninterrupted editions, to stream or download (listeners and members)
//   /meditations/play/:slug/:edition   the media, with range support; ?dl=1 downloads
//   /meditations/unsubscribe?u=   one-click unsubscribe (GET shows the button; POST, incl. List-Unsubscribe-Post, does it)
// Listeners are kept in their own table, apart from paying users.
// CASL: sending the form IS the express consent (CRTC 2012-549 accepts typing an email into a field when the form
// says plainly what the address is for). The statement sits beside the button and names the sender, the purpose,
// the mailing address and the right to unsubscribe; its exact wording is stored with each consent (CONSENT_V)
// as the record CASL asks the sender to keep. Every email carries the address and a one-click unsubscribe.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const db = require('./db');
const mail = require('./mail');
const traffic = require('./traffic');
const { layout, esc } = require('./views');
const { rateLimit } = require('./security');

const DIR = path.join(config.CONTENT_DIR, 'meditations');
const catalog = () => JSON.parse(fs.readFileSync(path.join(DIR, 'catalog.json'), 'utf8')).tracks;
const has = (f) => Boolean(f) && fs.existsSync(path.join(DIR, f));
// Big files live in Cloudflare R2 (bucket ma-meditations) behind the ma-media Worker when MEDIA_URL is set:
// the site checks who may listen, then redirects to a link the Worker will honour until it expires.
const remote = () => Boolean(config.MEDIA_URL && config.MEDIA_SIGNING_KEY);
const available = (f) => (remote() ? Boolean(f) : has(f));
function signedUrl(key, hours, dl) {
  const exp = Math.floor(Date.now() / 1000) + Math.round(hours * 3600);
  const sig = crypto.createHmac('sha256', config.MEDIA_SIGNING_KEY).update(`${key}
${exp}`).digest('base64url');
  return `${config.MEDIA_URL}/m/${encodeURIComponent(key)}?exp=${exp}&sig=${sig}${dl ? `&dl=${encodeURIComponent(dl)}` : ''}`;
}

db.exec(`
CREATE TABLE IF NOT EXISTS listeners (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  consent INTEGER NOT NULL DEFAULT 0,
  consent_at INTEGER,
  src TEXT,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  link_hash TEXT,
  link_expires INTEGER,
  last_sent_at INTEGER,
  last_seen_at INTEGER
);
CREATE INDEX IF NOT EXISTS listeners_link ON listeners(link_hash);
`);
for (const [col, def] of [['consent_wording', 'TEXT'], ['unsub_token', 'TEXT'], ['unsubscribed_at', 'INTEGER'], ['via', 'TEXT']]) {
  if (!db.prepare('PRAGMA table_info(listeners)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE listeners ADD COLUMN ${col} ${def}`);
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS listeners_unsub ON listeners(unsub_token)');

// The consent statement (shown beside the button) and its version. Change the words -> bump the version.
const CONSENT_V = 'v1-2026-12-07';
const sender = () => `Mission Abundance${config.MAIL_ADDRESS ? `, ${config.MAIL_ADDRESS}` : ''}, ${config.SITE_URL.replace(/^https?:\/\//, '')}`;
const consentText = () => `By sending your email, you agree that Mission Abundance may email you this link and, from time to time, `
  + `notes, new meditations and offers, including the Abundance Protocol. Unsubscribe any time with one click. ${sender()}.`;

const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const secret = () => config.SESSION_SECRET || 'dev-only-secret';
const sign = (id) => `${id}.${crypto.createHmac('sha256', secret()).update(`listener:${id}`).digest('base64url')}`;
const COOKIE = 'ma_listen';
const LINK_DAYS = 7;

function listenerFrom(req) {
  const v = req.cookies?.[COOKIE];
  if (!v) return null;
  const id = Number(v.split('.')[0]);
  if (!id) return null;
  const good = sign(id);
  if (v.length !== good.length || !crypto.timingSafeEqual(Buffer.from(v), Buffer.from(good))) return null;
  return db.prepare('SELECT * FROM listeners WHERE id = ?').get(id) || null;
}
// Members (Protocol access) hear the uninterrupted editions without signing up again.
const canListen = (req) => Boolean((req.user && req.user.access) || listenerFrom(req));

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

// ---------- pages ----------
const inside = (t) => `<ul class="med-inside">${t.inside.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const poster = (t) => (has(t.poster) ? ` poster="/meditations/poster/${esc(t.slug)}"` : '');

function player(t, edition) {
  const file = t[edition];
  if (!available(file)) return `<div class="med-soon">Being finished. Check back soon.</div>`;
  return `<video controls preload="none" playsinline${poster(t)} src="/meditations/play/${esc(t.slug)}/${edition}"></video>`;
}

// Where on our own site the visitor came from (?via=home), kept apart from traffic.sourceOf (the outside source).
const viaOf = (v) => (/^[a-z0-9-]{1,20}$/.test(String(v || '')) ? String(v) : '');

function unlockForm({ error = '', email = '', name = '', via = '' } = {}) {
  return `<form method="post" action="/meditations" class="stack med-form" id="unlock">${via ? `
    <input type="hidden" name="via" value="${esc(via)}">` : ''}
    ${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
    <label for="m-name">First name <span class="hint">(optional)</span></label>
    <input id="m-name" name="name" autocomplete="given-name" maxlength="60" value="${esc(name)}">
    <label for="m-email">Email</label>
    <input id="m-email" name="email" type="email" autocomplete="email" required maxlength="200" value="${esc(email)}">
    <button class="btn" type="submit">Send me the uninterrupted editions</button>
    <p class="small med-consent">${esc(consentText())}</p>
    <p class="small">No password, no payment. Your email stays with us; we never sell or share it.</p>
  </form>`;
}

function page({ user, listening, error, email, name, via }) {
  const tracks = catalog();
  const cards = tracks.map((t) => `<article class="med-card" id="${esc(t.slug)}">
      ${player(t, listening ? 'clean' : 'free')}
      <div class="med-body">
        <p class="eyebrow">${esc(t.kind)} · ${esc(t.length)}</p>
        <h2>${esc(t.title)}</h2>
        <p class="med-when">${esc(t.when)}</p>
        <p>${esc(t.blurb)}</p>
        <p class="med-label">In the sound</p>${inside(t)}
        ${listening ? downloads(t) : ''}
      </div></article>`).join('');
  const body = `<section class="hero med-hero"><div class="wrap prose">
      <p class="eyebrow">Free guided meditations</p>
      <h1>It's time to <em>treat yourself.</em></h1>
      <p>Three hours of calm, one for each part of the day. Each begins with a few minutes of gentle guidance into gratitude, then leaves you to rest in slow, unbroken sound. Put on headphones, press play, and let the hour be yours.</p>
      ${listening ? `<p class="note">You're listening to the uninterrupted editions. Stream them here or download them to keep.</p>`
        : `<p class="note">These play free, right here. A quiet voice mentions every five minutes where to find the uninterrupted editions. Those are free too: <a href="#unlock">get them by email</a>.</p>`}
    </div></section>
    <section><div class="wrap med-grid">${cards}</div></section>
    ${listening ? '' : `<section class="band"><div class="wrap med-unlock">
      <div class="prose"><h2>Listen without the reminders.</h2>
      <p>Tell us where to send the link and you'll get all three meditations with nothing in the way: no reminders, nothing to break the quiet. Stream them or download them to keep, on any device.</p></div>
      ${unlockForm({ error, email, name, via })}</div></section>`}
    <section><div class="wrap prose med-fine">
      <h2>About the sound</h2>
      <p>Binaural beats need headphones. Each ear hears a slightly different low tone, and the gentle pulse between them forms in your hearing, not in the recording. On speakers you'll still hear the music, just not the beat.</p>
      <p>We list what is actually in each recording. We don't promise what it will do for you. These are for rest and reflection; they are not medical treatment. Please don't listen while driving.</p>
    </div></section>`;
  return layout({ title: 'Free guided meditations · Mission Abundance', user, body,
    desc: 'Three free one-hour guided gratitude meditations: theta, delta sleep and alpha morning, with binaural beats. Play them free, or get the uninterrupted editions by email.' });
}

const downloads = (t) => {
  const links = [];
  if (available(t.clean)) links.push(`<a class="btn ghost" href="/meditations/play/${esc(t.slug)}/clean?dl=1">Download video</a>`);
  if (available(t.audio)) links.push(`<a class="btn ghost" href="/meditations/play/${esc(t.slug)}/audio?dl=1">Download audio only</a>`);
  return links.length ? `<p class="med-dl">${links.join(' ')}</p>` : '';
};

const sentPage = (user, email) => layout({ title: 'Check your email · Mission Abundance', user, body: `<section class="authwrap"><div class="card">
  <h1>Check your email.</h1>
  <p class="sub">We've sent a link to <strong>${esc(email)}</strong>. Open it on the device you'll listen on and all three uninterrupted meditations are yours.</p>
  <p class="small">The link works for ${LINK_DAYS} days. Nothing there? Look in your spam or promotions folder, or <a href="/meditations#unlock">send it again</a>.</p>
  <p class="alt"><a href="/meditations">Back to the meditations</a></p></div></section>` });

const expiredPage = (user) => layout({ title: 'Link expired · Mission Abundance', user, body: `<section class="authwrap"><div class="card">
  <h1>This link has expired.</h1><p class="sub">No problem. Enter your email again and we'll send a fresh one.</p>
  ${unlockForm()}</div></section>` });

// ---------- email ----------
async function sendLink(l, link) {
  const hi = l.name ? `Hi ${l.name},` : 'Hi,';
  const unsub = `${config.SITE_URL}/meditations/unsubscribe?u=${l.unsub_token}`;
  const foot = `You're getting this because you asked for the free meditations at ${config.SITE_URL.replace(/^https?:\/\//, '')}/meditations.`;
  const text = `${hi}

Here are your uninterrupted meditations: all three, with no reminders, to stream or download, free.

${link}

Open it on the device you'll listen on; that device will remember you. The link works for ${LINK_DAYS} days.

Best with headphones. Enjoy the quiet.

Mission Abundance
${config.SITE_URL}/meditations

--
${foot}
${sender()}
Unsubscribe (one click): ${unsub}`;
  const html = `<div style="font-family:Georgia,serif;font-size:17px;line-height:1.6;color:#1b1f33;max-width:520px">
<p>${esc(hi)}</p>
<p>Here are your uninterrupted meditations: all three, with no reminders, to stream or download, free.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#f2c46d;color:#1a1405;padding:12px 22px;border-radius:8px;text-decoration:none;font-family:Arial,sans-serif;font-weight:bold">Open my meditations</a></p>
<p style="font-size:14px;color:#555">Open it on the device you'll listen on; that device will remember you. The link works for ${LINK_DAYS} days.</p>
<p>Best with headphones. Enjoy the quiet.</p><p>Mission Abundance</p>
<p style="font-family:Arial,sans-serif;font-size:12px;color:#777;border-top:1px solid #ddd;padding-top:10px">${esc(foot)}<br>${esc(sender())}<br><a href="${esc(unsub)}" style="color:#3d3a8f">Unsubscribe</a></p></div>`;
  return mail.sendMessage({ to: l.email, subject: 'Your uninterrupted meditations', text, html,
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
}

// ---------- routes ----------
const router = express.Router();
const formLimit = rateLimit({ windowMs: 15 * 60e3, max: 8 });

router.get('/meditations', (req, res) => {
  res.set('Cache-Control', 'no-store').send(page({ user: req.user, listening: canListen(req), via: viaOf(req.query.via) }));
});

router.post('/meditations', formLimit, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
    const name = String(req.body.name || '').trim().replace(/[\r\n<>]/g, '').slice(0, 60);
    if (!EMAIL_RE.test(email)) return res.status(400).send(page({ user: req.user, listening: false, error: 'Please check that email address.', email, name, via: viaOf(req.body.via) }));
    const now = Date.now();
    let l = db.prepare('SELECT * FROM listeners WHERE email = ?').get(email);
    if (!l) {
      db.prepare('INSERT INTO listeners (email, name, consent, consent_at, consent_wording, src, via, created_at, unsub_token) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)')
        .run(email, name || null, now, CONSENT_V, traffic.sourceOf(req), viaOf(req.body.via) || null, now, crypto.randomBytes(18).toString('base64url'));
      l = db.prepare('SELECT * FROM listeners WHERE email = ?').get(email);
    } else {
      if (name && !l.name) db.prepare('UPDATE listeners SET name = ? WHERE id = ?').run(name, l.id);
      // Sending the form again is a fresh consent, also after an unsubscribe.
      db.prepare('UPDATE listeners SET consent = 1, consent_at = ?, consent_wording = ?, unsubscribed_at = NULL, unsub_token = COALESCE(unsub_token, ?) WHERE id = ?')
        .run(now, CONSENT_V, crypto.randomBytes(18).toString('base64url'), l.id);
      l = db.prepare('SELECT * FROM listeners WHERE id = ?').get(l.id);
    }
    // One email per address every two minutes, however often the form is sent.
    if (!l.last_sent_at || now - l.last_sent_at > 2 * 60e3) {
      const token = crypto.randomBytes(24).toString('base64url');
      db.prepare('UPDATE listeners SET link_hash = ?, link_expires = ?, last_sent_at = ? WHERE id = ?').run(sha(token), now + LINK_DAYS * 864e5, now, l.id);
      await sendLink(l, `${config.SITE_URL}/meditations/unlock?t=${token}`);
    }
    res.redirect(303, `/meditations/sent?e=${encodeURIComponent(email)}`);
  } catch (e) { next(e); }
});

router.get('/meditations/sent', (req, res) => res.set('Cache-Control', 'no-store').send(sentPage(req.user, String(req.query.e || '').slice(0, 200))));

router.get('/meditations/unlock', (req, res) => {
  const t = String(req.query.t || '');
  const l = t && db.prepare('SELECT * FROM listeners WHERE link_hash = ?').get(sha(t));
  if (!l || l.link_expires < Date.now()) return res.status(410).send(expiredPage(req.user));
  db.prepare('UPDATE listeners SET confirmed_at = COALESCE(confirmed_at, ?), last_seen_at = ? WHERE id = ?').run(Date.now(), Date.now(), l.id);
  res.cookie(COOKIE, sign(l.id), { path: '/', httpOnly: true, sameSite: 'lax', secure: config.SECURE_COOKIES, maxAge: 400 * 864e5 });
  res.set('Cache-Control', 'no-store').redirect(303, '/meditations/library');
});

router.get('/meditations/library', (req, res) => {
  if (!canListen(req)) return res.redirect(303, '/meditations#unlock');
  res.set('Cache-Control', 'no-store').send(page({ user: req.user, listening: true }));
});

router.get('/meditations/poster/:slug', (req, res) => {
  const t = catalog().find((x) => x.slug === req.params.slug);
  if (!t || !has(t.poster)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=86400').sendFile(path.join(DIR, t.poster));
});

router.get('/meditations/play/:slug/:edition', (req, res) => {
  const t = catalog().find((x) => x.slug === req.params.slug);
  const ed = req.params.edition;
  if (!t || !['free', 'clean', 'audio'].includes(ed) || !available(t[ed])) return res.status(404).end();
  if (ed !== 'free' && !canListen(req)) return res.status(403).end();
  const nice = t.title.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-');
  const fname = `${nice}${ed === 'audio' ? '.m4a' : '.mp4'}`;
  // Free editions: a day-long link (they're public anyway). Uninterrupted: six hours, so a shared link soon dies.
  if (remote()) return res.set('Cache-Control', 'no-store').redirect(302, signedUrl(t[ed], ed === 'free' ? 24 : 6, req.query.dl ? fname : ''));
  res.set({ 'Cache-Control': ed === 'free' ? 'public, max-age=86400' : 'private, no-store',
    'Content-Disposition': `${req.query.dl ? 'attachment' : 'inline'}; filename="${fname}"` });
  res.sendFile(path.join(DIR, t[ed]), { acceptRanges: true }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

const unsubPage = (user, body) => layout({ title: 'Unsubscribe · Mission Abundance', user, body: `<section class="authwrap"><div class="card">${body}</div></section>` });
router.get('/meditations/unsubscribe', (req, res) => {
  const u = String(req.query.u || '');
  const l = u && db.prepare('SELECT * FROM listeners WHERE unsub_token = ?').get(u);
  if (!l) return res.status(404).send(unsubPage(req.user, '<h1>Link not recognised.</h1><p class="sub">Write to us and we\'ll take you off the list by hand.</p>'));
  if (l.unsubscribed_at) return res.send(unsubPage(req.user, '<h1>You\'re unsubscribed.</h1><p class="sub">You won\'t get any more emails from us. The meditations are still yours.</p>'));
  res.set('Cache-Control', 'no-store').send(unsubPage(req.user, `<h1>Unsubscribe?</h1><p class="sub">${esc(l.email)} will get no more emails from Mission Abundance. The meditations stay yours.</p>
    <form method="post" action="/meditations/unsubscribe?u=${esc(u)}" class="stack"><button class="btn" type="submit">Unsubscribe</button></form>`));
});
router.post('/meditations/unsubscribe', (req, res) => {
  const u = String(req.query.u || req.body.u || '');
  const l = u && db.prepare('SELECT * FROM listeners WHERE unsub_token = ?').get(u);
  if (l && !l.unsubscribed_at) db.prepare('UPDATE listeners SET consent = 0, unsubscribed_at = ? WHERE id = ?').run(Date.now(), l.id);
  res.send(unsubPage(req.user, '<h1>You\'re unsubscribed.</h1><p class="sub">You won\'t get any more emails from us. The meditations are still yours.</p><p class="alt"><a href="/meditations">Back to the meditations</a></p>'));
});

module.exports = router;
module.exports.listenerFrom = listenerFrom;
