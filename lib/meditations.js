// Free guided meditations: the lead magnet.
//   /meditations             public page: every track plays free, with a quiet spoken reminder every five minutes
//   POST /meditations        email in -> a sign-in link by email (no password, no account)
//   /meditations/unlock?t=   the link: confirms the email and remembers this device (signed cookie, ~13 months)
//   /meditations/:slug       one page per meditation (title, description and opening from catalog.json seo), for search
//   /meditations/library     the uninterrupted editions, to stream or download (listeners; members go to /app/meditations)
//   /app/meditations         members: every meditation, members-only ones included, uninterrupted, no ad
//   /meditations/play/:slug/:edition   the media, with range support; ?dl=1 downloads (each start is counted: lib/traffic.js plays)
//   POST /meditations/listened   the player's note that 5 min / 30 min / the end was heard (public/app.js)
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
const auth = require('./auth');
const pricing = require('./pricing');

const DIR = () => config.MEDITATIONS_DIR;   // read each time, so a test can point it elsewhere
const catalog = () => JSON.parse(fs.readFileSync(path.join(DIR(), 'catalog.json'), 'utf8')).tracks;
const has = (f) => Boolean(f) && fs.existsSync(path.join(DIR(), f));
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
const isMember = (req) => Boolean(req.user && req.user.access);
const canListen = (req) => Boolean(isMember(req) || listenerFrom(req));
// A track with "members": true in catalog.json is members-only: no free edition, playable only by members
// (Protocol access). Everyone else sees it as a locked card that offers the Protocol.
const membersOnly = (t) => Boolean(t.members);

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

// ---------- pages ----------
const inside = (t) => `<ul class="med-inside">${t.inside.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const poster = (t) => (has(t.poster) ? ` poster="/meditations/poster/${esc(t.slug)}"` : '');

// The ad before the free editions only (only while sales are open: it sells the Protocol). Played by public/app.js
// in the same player, then the meditation; without JavaScript the meditation simply plays.
const preroll = () => Boolean(config.PREROLL_SRC && config.SALES_OPEN);
function player(t, edition) {
  const file = t[edition];
  if (!available(file)) return `<div class="med-soon">Being finished. Check back soon.</div>`;
  const video = `<video controls preload="none" playsinline${poster(t)} src="/meditations/play/${esc(t.slug)}/${edition}"></video>`;
  if (edition !== 'free' || !preroll()) return video;
  return `<div class="med-player" data-preroll="${esc(config.PREROLL_SRC)}" data-skip="${config.PREROLL_SKIP_AFTER}" data-card="${config.PREROLL_CARD}" data-price="${esc(pricing.labels().first)}">${video}</div>`;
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

// The short sign-up box (draft 2026-12-08): email only, the same consent words as the full form, counted apart as
// via=med-top. It sits right under the first player (2026-12-10): on a phone the player must be on the first screen,
// so the hero only carries a one-line note that pressing play is free.
const playNote = () => `<p class="small med-quick-or">Press play to listen free, right here${preroll() ? ', after a short message from us' : ''}.</p>`;
const quickForm = () => `<div class="med-quick">
      <p class="med-quick-title">Keep all three hours, free.</p>
      <p class="med-quick-sub">We'll email you a link to all three. Download them for bedtime or offline, with ${preroll() ? 'no ad and ' : ''}no reminders.</p>
      <form method="post" action="/meditations" class="med-quick-form">
        <input type="hidden" name="via" value="med-top">
        <label class="sr-only" for="q-email">Your email</label>
        <input id="q-email" name="email" type="email" autocomplete="email" required maxlength="200" placeholder="Your email">
        <button class="btn" type="submit">Email me all three</button>
      </form>
      <p class="small med-consent">${esc(consentText())}</p>
    </div>`;

const cardBody = (t, extra = '', href = '') => `<div class="med-body">
        <p class="eyebrow">${membersOnly(t) ? 'Members only · ' : ''}${esc(t.kind)} · ${esc(t.length)}</p>
        <h2>${href ? `<a href="${esc(href)}">${esc(t.title)}</a>` : esc(t.title)}</h2>
        <p class="med-when">${esc(t.when)}</p>
        <p>${esc(t.blurb)}</p>
        <p class="med-label">In the sound</p>${inside(t)}
        ${extra}
      </div>`;
const card = (t, edition, dl, href = '') => `<article class="med-card" id="${esc(t.slug)}">
      ${player(t, edition)}
      ${cardBody(t, dl ? downloads(t) : '', href)}</article>`;
// Members-only, seen by anyone else: the poster behind a lock, and the offer.
const lockedCard = (t, href = '') => `<article class="med-card med-locked" id="${esc(t.slug)}">
      <div class="med-lock">${has(t.poster) ? `<img src="/meditations/poster/${esc(t.slug)}" alt="" loading="lazy">` : ''}<span class="med-lock-badge"><span aria-hidden="true">🔒</span> Members only</span></div>
      ${cardBody(t, `<p class="med-lock-cta">${config.SALES_OPEN
        ? `<a class="btn" href="/?src=med-locked#price">Unlock it with the Protocol · ${esc(pricing.labels().first)}</a>`
        : '<a class="btn ghost" href="/how-it-works">See the Protocol</a>'}</p>`, href)}</article>`;

// Members: their dashboard page. Every meditation, uninterrupted, members-only ones first once there are any.
function memberPage(user) {
  const tracks = catalog(), own = tracks.filter(membersOnly), open = tracks.filter((t) => !membersOnly(t));
  const body = `<section class="hero med-hero"><div class="wrap prose">
      <p class="eyebrow">Your meditations</p>
      <h1>Every meditation, <em>uninterrupted.</em></h1>
      <p>No reminders, no ad, nothing to break the quiet. Stream them here or download them to keep. Put on headphones, press play, and let the hour be yours.</p>
      <p class="note">${own.length ? 'The members-only meditations are yours alone.' : 'Members-only meditations are on the way.'} New ones appear here as they're released.</p>
    </div></section>
    ${own.length ? `<section><div class="wrap"><h2 class="med-sect">Members only</h2><div class="med-grid">${own.map((t) => card(t, 'clean', true)).join('')}</div></div></section>` : ''}
    <section><div class="wrap">${own.length ? '<h2 class="med-sect">Gratitude hours</h2>' : ''}<div class="med-grid">${open.map((t) => card(t, 'clean', true)).join('')}</div></div></section>
    <section><div class="wrap prose med-fine">
      <h2>About the sound</h2>
      <p>Binaural beats need headphones. Each ear hears a slightly different low tone, and the gentle pulse between them forms in your hearing, not in the recording. On speakers you'll still hear the music, just not the beat.</p>
      <p>These are for rest and reflection; they are not medical treatment. Please don't listen while driving.</p>
    </div></section>`;
  return layout({ title: 'Your meditations · Mission Abundance', user, body, active: '/app/meditations' });
}

function page({ user, listening, error, email, name, via }) {
  const tracks = catalog();
  const open = tracks.filter((t) => !membersOnly(t)).map((t) => card(t, listening ? 'clean' : 'free', listening, `/meditations/${t.slug}`));
  if (!listening && open.length) open.splice(1, 0, quickForm());
  const cards = open.join('')
    + tracks.filter(membersOnly).map((t) => lockedCard(t, `/meditations/${t.slug}`)).join('');
  const body = `<section class="hero med-hero"><div class="wrap prose">
      <p class="eyebrow">Free guided meditations</p>
      <h1>It's time to <em>treat yourself.</em></h1>
      <p>Three hours of calm, one for each part of the day. Each begins with a few minutes of gentle guidance into gratitude, then leaves you to rest in slow, unbroken sound. Put on headphones, press play, and let the hour be yours.</p>
      ${listening ? `<p class="note">You're listening to the uninterrupted editions. Stream them here or download them to keep.</p>`
        : playNote()}
    </div></section>
    <section><div class="wrap med-grid">${cards}</div></section>
    ${listening ? '' : `<section class="band"><div class="wrap med-unlock">
      <div class="prose"><h2>Listen without the reminders.</h2>
      <p>Tell us where to send the link and you'll get all three meditations with nothing in the way: no reminders${preroll() ? ', no ad' : ''}, nothing to break the quiet. Stream them or download them to keep, on any device.</p></div>
      ${unlockForm({ error, email, name, via })}</div></section>`}
    <section><div class="wrap prose med-fine">
      <h2>About the sound</h2>
      <p>Binaural beats need headphones. Each ear hears a slightly different low tone, and the gentle pulse between them forms in your hearing, not in the recording. On speakers you'll still hear the music, just not the beat.</p>
      <p>We list what is actually in each recording. We don't promise what it will do for you. These are for rest and reflection; they are not medical treatment. Please don't listen while driving. <a href="/abundance-frequencies">What 528 Hz, 432 Hz and binaural beats really are</a>.</p>
    </div></section>`;
  const desc = 'Three free one-hour guided gratitude meditations with binaural beats: theta for the day, delta for sleep and alpha for the morning. Play free, or keep them by email.';
  return layout({ title: 'Free 1-Hour Guided Meditations: Sleep, Gratitude & Binaural Beats · Mission Abundance', user, body, desc,
    path: listening ? '' : '/meditations', noindex: listening, og: !listening, ogTitle: 'Three free one-hour guided meditations',
    schema: listening ? null : { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Free one-hour guided meditations',
      itemListElement: tracks.map((t, i) => ({ '@type': 'ListItem', position: i + 1, url: `${config.SITE_URL}/meditations/${t.slug}`, name: t.title })) } });
}

// ---------- one page per meditation (for search: "1 hour sleep meditation", "theta binaural beats", ...) ----------
// Everything said about the sound comes from the catalog's `inside` list; the bands paragraph names ranges, not effects.
const BANDS = {
  delta: 'Delta is the slowest band, below 4 Hz, the range of deep sleep.',
  theta: 'Theta runs from about 4 to 8 Hz, the range of drowsiness and deep rest.',
  alpha: 'Alpha runs from about 8 to 12 Hz, the range of a calm, awake mind.',
};
function trackPage({ user, t, listening }) {
  const others = catalog().filter((x) => x.slug !== t.slug);
  const locked = membersOnly(t);
  const tones = t.inside.join(' ').match(/\b(528|432|444) Hz/g) || [];
  const body = `<section class="hero med-hero"><div class="wrap prose">
      <p class="eyebrow">${locked ? 'Members only' : 'Free'} · ${esc(t.kind)} · ${esc(t.length)}</p>
      <h1>${esc(t.title)}</h1>
      <p>${esc(t.seo.lead)}</p>
      ${locked || listening ? '' : playNote()}
    </div></section>
    <section><div class="wrap med-grid">${locked ? lockedCard(t) : card(t, listening ? 'clean' : 'free', listening)}${locked || listening ? '' : quickForm()}</div></section>
    <section><div class="wrap prose med-fine">
      <h2>How to listen</h2>
      <p>Best time: ${esc(t.when.charAt(0).toLowerCase() + t.when.slice(1))}. Binaural beats need headphones. Each ear hears a slightly different low tone, and the gentle pulse between them forms in your hearing, not in the recording. On speakers you'll still hear the music, just not the beat. Please don't listen while driving.</p>
      <h2>About the frequencies</h2>
      <p>${esc(BANDS[t.band] || '')} ${esc(t.inside[0].replace(/:.*/, ''))} sits in that range. Brainwave bands are named by speed, and research on whether listening to a beat moves your own brainwaves is mixed and mostly small studies, so we don't promise that it will.${tones.length ? ` The ${esc([...new Set(tones)].join(' and '))} ${tones.length > 1 ? 'figures are' : 'figure is'} listed because ${tones.length > 1 ? 'they are' : 'it is'} in the recording, not because of any claim about what ${tones.length > 1 ? 'they do' : 'it does'}.` : ''} We list what is actually in each recording. These hours are for rest and reflection; they are not medical treatment. <a href="/abundance-frequencies">More on 528 Hz, 432 Hz and binaural beats</a>.</p>
      <h2>More hours</h2>
      <ul class="med-more">${others.map((x) => `<li><a href="/meditations/${esc(x.slug)}">${esc(x.title)}</a> · ${esc(x.kind)}${membersOnly(x) ? ' · members only' : ''}</li>`).join('')}
        <li><a href="/meditations">All the meditations</a></li></ul>
      <p>These hours come from <a href="/">Mission Abundance</a>, a daily practice of gratitude, creating and giving.</p>
    </div></section>`;
  const url = `${config.SITE_URL}/meditations/${t.slug}`;
  const video = locked ? null : { '@type': 'VideoObject', name: t.title, description: t.seo.desc,
    thumbnailUrl: [`${config.SITE_URL}/meditations/poster/${t.slug}`], uploadDate: t.published, duration: 'PT1H',
    contentUrl: `${config.SITE_URL}/meditations/play/${t.slug}/free`, isAccessibleForFree: true, inLanguage: 'en',
    publisher: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` } };
  return layout({ title: `${t.seo.title} · Mission Abundance`, user, body, desc: t.seo.desc, path: `/meditations/${t.slug}`,
    og: true, ogTitle: t.title, noindex: listening,
    schema: video ? { '@context': 'https://schema.org', ...video, url } : { '@context': 'https://schema.org', '@type': 'WebPage', name: t.seo.title, description: t.seo.desc, url } });
}

const downloads = (t) => {
  const links = [];
  if (available(t.clean)) links.push(`<a class="btn ghost" href="/meditations/play/${esc(t.slug)}/clean?dl=1">Download video</a>`);
  if (available(t.audio)) links.push(`<a class="btn ghost" href="/meditations/play/${esc(t.slug)}/audio?dl=1">Download audio only</a>`);
  return links.length ? `<p class="med-dl">${links.join(' ')}</p>` : '';
};

const sentPage = (user, email) => layout({ title: 'Check your email · Mission Abundance', user, noindex: true, body: `<section class="authwrap"><div class="card">
  <h1>Check your email.</h1>
  <p class="sub">We've sent a link to <strong>${esc(email)}</strong>. Open it on the device you'll listen on and all three uninterrupted meditations are yours.</p>
  <p class="small">The link works for ${LINK_DAYS} days. Nothing there? Look in your spam or promotions folder, or <a href="/meditations#unlock">send it again</a>.</p>
  <p class="alt"><a href="/meditations">Back to the meditations</a></p></div></section>` });

const expiredPage = (user) => layout({ title: 'Link expired · Mission Abundance', user, noindex: true, body: `<section class="authwrap"><div class="card">
  <h1>This link has expired.</h1><p class="sub">No problem. Enter your email again and we'll send a fresh one.</p>
  ${unlockForm()}</div></section>` });

// ---------- email ----------
// Send, then (while MAIL_COPY_TO is set) a labelled copy to the owner. The copy is a separate email, not a BCC: it
// has no List-Unsubscribe header and the listener's unsubscribe link is taken out, so a tap in the owner's inbox
// can never unsubscribe the listener.
async function sendWithCopy(msg) {
  const r = await mail.sendMessage(msg);
  if (config.MAIL_COPY_TO && config.MAIL_COPY_TO.toLowerCase() !== String(msg.to).toLowerCase()) {
    const scrub = (s) => String(s).replace(/https?:\/\/[^\s"<]*\/meditations\/unsubscribe\?u=[^\s"<]*/g, '#their-unsubscribe-link-removed');
    const note = `Copy for you: this email went to ${msg.to}. (Their unsubscribe link is removed from this copy.)`;
    mail.sendMessage({ to: config.MAIL_COPY_TO, subject: `[Copy to ${msg.to}] ${msg.subject}`, text: `${note}

${scrub(msg.text)}`,
      html: `<p style="font-family:Arial,sans-serif;font-size:13px;color:#555;background:#f3f1ea;padding:8px 12px;border-radius:6px">${esc(note)}</p>${scrub(msg.html || '')}` })
      .catch((e) => console.error('[mail copy]', e.message));
  }
  return r;
}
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
  return sendWithCopy({ to: l.email, subject: 'Your uninterrupted meditations', text, html,
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
}

// ---------- routes ----------
const router = express.Router();
const formLimit = rateLimit({ windowMs: 15 * 60e3, max: 8 });

router.get('/app/meditations', auth.requireAccess, (req, res) => res.set('Cache-Control', 'no-store').send(memberPage(req.user)));

router.get('/meditations', (req, res) => {
  const via = viaOf(req.query.via);
  if (['home-hero', 'home-card', 'home-price', 'home-play'].includes(via)) traffic.recordClick(req, via);   // a homepage button brought them here
  if (isMember(req)) return res.redirect(303, '/app/meditations');                       // members: their own page, no ad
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
  if (isMember(req)) return res.redirect(303, '/app/meditations');
  if (!canListen(req)) return res.redirect(303, '/meditations#unlock');
  res.set('Cache-Control', 'no-store').send(page({ user: req.user, listening: true }));
});

router.get('/meditations/poster/:slug', (req, res) => {
  const t = catalog().find((x) => x.slug === req.params.slug);
  if (!t || !has(t.poster)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=86400').sendFile(path.join(DIR(), t.poster));
});

router.get('/meditations/play/:slug/:edition', (req, res) => {
  const t = catalog().find((x) => x.slug === req.params.slug);
  const ed = req.params.edition;
  if (!t || !['free', 'clean', 'audio'].includes(ed) || !available(t[ed])) return res.status(404).end();
  if (membersOnly(t) ? !isMember(req) : (ed !== 'free' && !canListen(req))) return res.status(403).end();
  // Count a play (or a download) when the media is asked for from the beginning; seeks and resumes ask mid-file.
  if (!/^bytes=(?!0-)/i.test(String(req.headers.range || ''))) traffic.recordPlay(req, t.slug, ed, req.query.dl ? 'dl' : 'start');
  const nice = t.title.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-');
  const fname = `${nice}${ed === 'audio' ? '.m4a' : '.mp4'}`;
  // Free editions: a day-long link (they're public anyway). Uninterrupted: six hours, so a shared link soon dies.
  if (remote()) return res.set('Cache-Control', 'no-store').redirect(302, signedUrl(t[ed], ed === 'free' ? 24 : 6, req.query.dl ? fname : ''));
  res.set({ 'Cache-Control': ed === 'free' ? 'public, max-age=86400' : 'private, no-store',
    'Content-Disposition': `${req.query.dl ? 'attachment' : 'inline'}; filename="${fname}"` });
  res.sendFile(path.join(DIR(), t[ed]), { acceptRanges: true }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

const listenLimit = rateLimit({ windowMs: 60 * 60e3, max: 60 });
router.post('/meditations/listened', listenLimit, (req, res) => {
  const t = catalog().find((x) => x.slug === String(req.body.t || ''));
  const ed = String(req.body.e || ''), m = String(req.body.m || '');
  if (t && ['free', 'clean'].includes(ed) && ['m5', 'm30', 'end'].includes(m)) traffic.recordPlay(req, t.slug, ed, m);
  res.status(204).end();
});

// The player's notes about the ad: shown, watched to the end, Begin clicked (and skipped, if skipping is on).
const AD_KINDS = { shown: 'ad_shown', done: 'ad_done', click: 'ad_click', skip: 'ad_skip' };
router.post('/meditations/ad', listenLimit, (req, res) => {
  const kind = AD_KINDS[String(req.body.m || '')];
  if (kind) traffic.recordPlay(req, 'preroll', 'ad', kind);
  if (kind === 'ad_click') traffic.recordClick(req, req.body.where === 'card' ? 'ad-card' : 'ad-bar');
  res.status(204).end();
});

const unsubPage = (user, body) => layout({ title: 'Unsubscribe · Mission Abundance', user, noindex: true, body: `<section class="authwrap"><div class="card">${body}</div></section>` });
router.get('/meditations/unsubscribe', (req, res) => {
  const u = String(req.query.u || '');
  const l = u && db.prepare('SELECT * FROM listeners WHERE unsub_token = ?').get(u);
  if (!l) return res.status(404).send(unsubPage(req.user, '<h1>Link not recognised.</h1><p class="sub">Write to us and we\'ll take you off the list by hand.</p>'));
  if (l.unsubscribed_at) return res.send(unsubPage(req.user, '<h1>You\'re unsubscribed.</h1><p class="sub">You won\'t get any more emails from us. The meditations are still yours.</p>'));
  res.set('Cache-Control', 'no-store').send(unsubPage(req.user, `<h1>Unsubscribe?</h1><p class="sub">${esc(l.email)} will get no more emails from Mission Abundance. The meditations stay yours.</p>
    <form method="post" action="/meditations/unsubscribe?u=${esc(u)}" class="stack"><button class="btn" type="submit">Unsubscribe</button></form>`));
});
// One page per meditation. Kept after the fixed /meditations/<word> routes so those win.
router.get('/meditations/:slug', (req, res, next) => {
  const t = catalog().find((x) => x.slug === req.params.slug && x.seo);
  if (!t) return next();
  if (isMember(req)) return res.redirect(303, `/app/meditations#${t.slug}`);
  res.set('Cache-Control', 'no-store').send(trackPage({ user: req.user, t, listening: canListen(req) }));
});

router.post('/meditations/unsubscribe', (req, res) => {
  const u = String(req.query.u || req.body.u || '');
  const l = u && db.prepare('SELECT * FROM listeners WHERE unsub_token = ?').get(u);
  if (l && !l.unsubscribed_at) db.prepare('UPDATE listeners SET consent = 0, unsubscribed_at = ? WHERE id = ?').run(Date.now(), l.id);
  res.send(unsubPage(req.user, '<h1>You\'re unsubscribed.</h1><p class="sub">You won\'t get any more emails from us. The meditations are still yours.</p><p class="alt"><a href="/meditations">Back to the meditations</a></p>'));
});

// ---------- follow-up emails (after the link email) ----------
// Four gentle emails: ~40 h, day 4, day 7, day 12 after sign-up. Approved copy: production/meditation/emails/listener-followups.html.
// Stops for anyone who unsubscribes or buys. Never two in a row (20 h apart at least); a step missed by more than
// 3 days (server down) is skipped, never sent late. Checked hourly from server.js.
for (const [col, def] of [['fu_step', 'INTEGER'], ['fu_at', 'INTEGER']]) {
  if (!db.prepare('PRAGMA table_info(listeners)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE listeners ADD COLUMN ${col} ${def}`);
}
const H = 3600e3;
const BUY = () => `${config.SITE_URL}/?src=med-email#price`;
const FOLLOW = [
  { after: 40 * H, subject: 'Which one did you try?', body: (n) => `Hi ${n},

A couple of days ago you asked for the uninterrupted meditations. We hope one of them has already found its way into your day, or your night.

If you haven't pressed play yet, here's where each one fits:

Theta, gratitude: any time you need to soften. Sit or lie down, and let the hour carry you.

Delta, sleep: in bed, lights off, volume low. Falling asleep before the hour ends is the whole idea.

Alpha, morning: before your phone, with your first cup of coffee or tea.

Headphones help. Each one has a gentle beat between the left and right ears that you only hear with headphones.

One question: which one did you try, and how did it feel? Just reply with a sentence. We read every one.

Your meditations: ${config.SITE_URL}/meditations

Choose abundance,
Mission Abundance` },
  { after: 4 * 24 * H, subject: 'Carry the thank-you into the day', body: (n) => `Hi ${n},

Gratitude is easy inside a meditation. It's harder at three in the afternoon, when the bill arrives or someone else's good news lands and the old "not enough" hums back in.

So here's a small practice for that moment. When you notice the hum, name three things you already have. Then give thanks for one more thing that's on its way.

That's it. A few seconds. It changes the whole room.

That small turn is the heart of Lesson 2 of the Abundance Protocol, "Choosing Abundance". It's free to watch, no sign-up, about five minutes:
${config.SITE_URL}/?src=med-email#preview

Choose abundance,
Mission Abundance` },
  { after: 7 * 24 * H, subject: 'An hour now and then, or five minutes every morning', body: (n) => `Hi ${n},

The meditations give you an hour, when you can find one. Mission Abundance is made for the mornings you can't: five quiet minutes, every day.

Learn it: eight calm lessons of about five minutes each, with worksheets. Yours for life.

Live it: the Daily Mission. A fresh page every morning, with a line worth keeping, a short reflection and one small mission, and an email at the time you choose.

Keep it: a private journal, and a night sky that lights a star for every morning you show up. Miss a morning and nothing breaks.

It's $19 to begin, then $9 a year to keep the mornings coming. Not sure yet? Lesson 2 is free to watch on the page first.

Begin here: ${BUY()}

Choose abundance,
Mission Abundance

P.S. Keep the meditations either way. They're yours.` },
  { after: 12 * 24 * H, subject: 'One word', body: (n) => `Hi ${n},

One small question, and one word is enough.

What would help you most right now: sleep, calm, or mornings?

Hit reply and tell us. We're choosing which meditations to make next, and your word decides.

Choose abundance,
Mission Abundance

P.S. If mornings is your word, that's what Mission Abundance is for: five minutes a day, $19 to begin, then $9 a year. ${BUY()}` },
];
const LATE = 3 * 24 * H, GAP = 20 * H;

function followupMessage(l, i) {
  const f = FOLLOW[i];
  const name = (l.name || '').split(' ')[0] || 'there';
  const unsub = `${config.SITE_URL}/meditations/unsubscribe?u=${l.unsub_token}`;
  const foot = `You're getting this because you asked for the free meditations at ${config.SITE_URL.replace(/^https?:\/\//, '')}/meditations.`;
  const body = f.body(name);
  const text = `${body}\n\n--\n${foot}\n${sender()}\nUnsubscribe (one click): ${unsub}`;
  const link = (s) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#3d3a8f">${u.replace(/^https?:\/\//, '').replace(/\?src=med-email/, '').replace(/#\w+$/, '').replace(/\/$/, '')}</a>`);
  const html = `<div style="font-family:Georgia,serif;font-size:17px;line-height:1.6;color:#1b1f33;max-width:520px">
${body.split(/\n\n+/).map((p) => `<p>${link(p).replace(/\n/g, '<br>')}</p>`).join('\n')}
<p style="font-family:Arial,sans-serif;font-size:12px;color:#777;border-top:1px solid #ddd;padding-top:10px">${esc(foot)}<br>${esc(sender())}<br><a href="${esc(unsub)}" style="color:#3d3a8f">Unsubscribe</a></p></div>`;
  return { to: l.email, subject: f.subject, text, html,
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

async function runFollowups(now = Date.now()) {
  if (!mail.enabled()) return 0;
  let sent = 0;
  const rows = db.prepare(`SELECT * FROM listeners WHERE consent = 1 AND unsubscribed_at IS NULL AND unsub_token IS NOT NULL
    AND COALESCE(fu_step, 0) < ?`).all(FOLLOW.length);
  for (const l of rows) {
    const done = l.fu_step || 0;
    if (db.prepare('SELECT 1 FROM users WHERE lower(email) = ? AND access = 1').get(l.email)) {   // bought: the member emails take over
      db.prepare('UPDATE listeners SET fu_step = ? WHERE id = ?').run(FOLLOW.length, l.id); continue;
    }
    const age = now - l.created_at;
    let next = done;                                             // index of the next email to send
    while (next < FOLLOW.length && age > FOLLOW[next].after + LATE) next++;   // missed by days: skip, never send late
    if (next >= FOLLOW.length) { db.prepare('UPDATE listeners SET fu_step = ? WHERE id = ?').run(FOLLOW.length, l.id); continue; }
    if (next > done) db.prepare('UPDATE listeners SET fu_step = ? WHERE id = ?').run(next, l.id);
    if (age < FOLLOW[next].after || (l.fu_at && now - l.fu_at < GAP)) continue;
    db.prepare('UPDATE listeners SET fu_step = ?, fu_at = ? WHERE id = ?').run(next + 1, now, l.id);   // mark first: never twice
    try { await sendWithCopy(followupMessage(l, next)); sent++; } catch (e) { console.error('[med-followup]', l.id, e.message); }
  }
  return sent;
}

module.exports = router;
module.exports.listenerFrom = listenerFrom;
module.exports.runFollowups = runFollowups;
module.exports.followupMessage = followupMessage;
module.exports.catalog = catalog;
module.exports.consentText = consentText;   // the homepage's meditation box shows the same words
