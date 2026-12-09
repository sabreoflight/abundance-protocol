// The library: free, plain-language guides to the public-domain books behind the Protocol, for search.
// Content lives in content/library/<slug>.js; tools/check_library_quotes.js checks every quote against the source.
//   /library                               the index of guides
//   /library/the-science-of-getting-rich   Wattles, 1910
//   /abundance-frequencies                 528, 432, 888 Hz and binaural beats, honestly (meditations read from the catalog)
const config = require('./config');
const { layout, esc, md } = require('./views');

const GUIDES = { 'the-science-of-getting-rich': require('../content/library/the-science-of-getting-rich') };
const guideSlugs = () => Object.keys(GUIDES);
const FREQ = require('../content/library/abundance-frequencies');
// Every page in the library, for the index and the sitemap: [path, title, one line].
const PAGES = [
  ['/library/the-science-of-getting-rich', 'The Science of Getting Rich, explained', 'Wallace D. Wattles’ 1910 book in plain language, chapter by chapter: the Certain Way, the book behind The Secret, and what still holds up.'],
  [FREQ.path, 'Abundance frequencies, honestly', 'What 528 Hz, 432 Hz, 888 Hz and binaural beats really are, where the claims come from, and what research has found.'],
];
const pagePaths = () => ['/library', ...PAGES.map(([p]) => p)];
const more = (here) => `<ul class="lib-more">${PAGES.filter(([p]) => p !== here).map(([p, t]) => `<li><a href="${p}">${esc(t)}</a></li>`).join('')}<li><a href="/meditations">Three free one-hour meditations</a></li><li><a href="/library">The library</a></li></ul>`;

const q = (s) => `“${esc(s)}”`;
const list = (items) => `<ul>${items.map((x) => `<li>${md(x)}</li>`).join('')}</ul>`;

function guidePage(slug, user) {
  const g = GUIDES[slug];
  const url = `${config.SITE_URL}/library/${slug}`;
  const ch = g.chapters;
  const body = `<section class="hero lib-hero"><div class="wrap prose">
      <p class="eyebrow">Free guide · The Mission Abundance library</p>
      <h1>The Science of Getting Rich, <em>explained.</em></h1>
      ${g.intro.map((p) => `<p>${md(p)}</p>`).join('')}
      <dl class="lib-facts">${g.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <p class="small">Read the original free on <a href="${esc(g.gutenberg)}" rel="noopener">Project Gutenberg</a>.</p>
    </div></section>

    <section><div class="wrap prose lib">
      <nav class="lib-toc" aria-label="On this page"><p class="eyebrow">On this page</p><ol>
        <li><a href="#in-one-paragraph">The book in one paragraph</a></li>
        <li><a href="#the-certain-way">What is the Certain Way?</a></li>
        <li><a href="#the-secret">The book that inspired The Secret</a></li>
        <li><a href="#chapters">Chapter by chapter</a></li>
        <li><a href="#keep-and-leave">What to keep, and what to leave</a></li>
        <li><a href="#questions">Questions</a></li>
      </ol></nav>

      <h2 id="in-one-paragraph">The book in one paragraph</h2>
      <p>${md(g.oneParagraph)}</p>

      <h2 id="the-certain-way">What is the Certain Way?</h2>
      <p>${md(g.certainWay.lead)}</p>
      <div class="lib-cols">
        <div><h3>Thinking in the Certain Way</h3>${list(g.certainWay.think)}</div>
        <div><h3>Acting in the Certain Way</h3>${list(g.certainWay.act)}</div>
      </div>
      <blockquote class="lib-quote"><p>${q(g.certainWay.quote.text)}</p><cite>Chapter ${esc(g.certainWay.quote.ch)}</cite></blockquote>

      <h2 id="the-secret">The book that inspired <em>The Secret</em></h2>
      ${g.secret.map((p) => `<p>${md(p)}</p>`).join('')}

      <h2 id="chapters">Chapter by chapter</h2>
      <ol class="lib-chlist">${ch.map((c, i) => `<li><a href="#chapter-${i + 1}">${esc(c.title)}</a></li>`).join('')}</ol>
      ${ch.map((c, i) => `<article class="lib-ch" id="chapter-${i + 1}">
        <p class="eyebrow">Chapter ${esc(c.n)}</p>
        <h3>${esc(c.title)}</h3>
        <p>${md(c.sum)}</p>
        <blockquote class="lib-quote"><p>${q(i === ch.length - 1 ? `…${c.quote}` : c.quote)}</p></blockquote>
      </article>`).join('')}

      <h2 id="keep-and-leave">What to keep, and what to leave</h2>
      <p>Wattles wrote in 1910, with a confidence no honest guide can repeat. Here is how we read him.</p>
      <div class="lib-cols">
        <div><h3>What we leave</h3>${list(g.keepLeave.leave)}</div>
        <div><h3>What holds up</h3>${list(g.keepLeave.keep)}</div>
      </div>
      <p>The second list is what Mission Abundance is built on.</p>

      <h2 id="questions">Questions</h2>
      <div class="faq lib-faq">${g.faq.map(([qq, a]) => `<details><summary>${esc(qq)}</summary><p>${esc(a)}</p></details>`).join('')}</div>

      <h2>Keep reading</h2>
      ${more(`/library/${slug}`)}
    </div></section>

    <section class="band"><div class="wrap prose lib-next">
      <h2>Practise it, a few quiet minutes at a time.</h2>
      <p>Mission Abundance turns the part of Wattles that holds up into a daily practice: gratitude, a clear picture of what you want, and one small action, every morning. Start with an hour of calm, free.</p>
      <p><a class="btn" href="/meditations?via=lib-sogr">Play a free meditation</a> <a class="btn ghost" href="/">See the practice</a></p>
    </div></section>`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', headline: g.title, description: g.desc, url, mainEntityOfPage: url, datePublished: g.published, dateModified: g.published, inLanguage: 'en',
      author: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      publisher: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      about: { '@type': 'Book', name: 'The Science of Getting Rich', datePublished: '1910', url: g.gutenberg,
        author: { '@type': 'Person', name: 'Wallace D. Wattles' } } },
    { '@type': 'FAQPage', mainEntity: g.faq.map(([qq, a]) => ({ '@type': 'Question', name: qq, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ] };
  return layout({ title: `${g.title} · Mission Abundance`, user, body, desc: g.desc, path: `/library/${slug}`,
    og: true, ogTitle: 'The Science of Getting Rich, explained', schema });
}

// ---------- /abundance-frequencies ----------
function frequenciesPage(user, tracks) {
  const f = FREQ;
  const url = `${config.SITE_URL}${f.path}`;
  const body = `<section class="hero lib-hero"><div class="wrap prose">
      <p class="eyebrow">Free guide · The Mission Abundance library</p>
      <h1>Abundance frequencies, <em>honestly.</em></h1>
      ${f.intro.map((p) => `<p>${md(p)}</p>`).join('')}
    </div></section>

    <section><div class="wrap prose lib">
      <p class="note">${md(f.short)}</p>
      <nav class="lib-toc" aria-label="On this page"><p class="eyebrow">On this page</p><ol>
        ${f.items.map((it) => `<li><a href="#${it.id}">${esc(it.name)}</a></li>`).join('')}
        <li><a href="#brainwave-bands">Delta, theta, alpha: the bands</a></li>
        <li><a href="#our-meditations">What’s in our meditations</a></li>
        <li><a href="#questions">Questions</a></li>
      </ol></nav>
      ${f.items.map((it) => `<article class="lib-ch freq" id="${it.id}">
        <p class="eyebrow">${esc(it.kind)}</p>
        <h2>${esc(it.name)}</h2>
        <dl class="freq-dl">
          <dt>Also called</dt><dd>${md(it.called)}</dd>
          <dt>Where the claim comes from</dt><dd>${md(it.origin)}</dd>
          <dt>What research has found</dt><dd>${md(it.research)}</dd>
          <dt>In our meditations?</dt><dd>${md(it.ours)}</dd>
        </dl></article>`).join('')}

      <h2 id="brainwave-bands">Delta, theta, alpha: the bands</h2>
      <p>${md(f.bands.lead)}</p>
      <table class="freq-bands"><tr><th>Band</th><th>Speed</th><th>Associated with</th></tr>
        ${f.bands.rows.map(([b, hz, w]) => `<tr><td>${esc(b)}</td><td>${esc(hz)}</td><td>${esc(w)}</td></tr>`).join('')}</table>
      <p>${md(f.bands.after)}</p>

      <h2 id="our-meditations">What’s in our meditations</h2>
      <p>We list exactly what is in each recording, and nothing about what it will do for you.</p>
      <div class="lib-cols">${tracks.map((t) => `<div><p class="eyebrow">${t.members ? 'Members only · ' : 'Free · '}${esc(t.kind)}</p>
        <h3><a href="/meditations/${esc(t.slug)}">${esc(t.title)}</a></h3>
        <ul>${t.inside.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div>

      <h2>So where does abundance come from?</h2>
      ${f.bridge.map((p) => `<p>${md(p)}</p>`).join('')}
      <p><a href="/library/the-science-of-getting-rich">Read The Science of Getting Rich, explained</a></p>

      <h2 id="questions">Questions</h2>
      <div class="faq lib-faq">${f.faq.map(([qq, a]) => `<details><summary>${esc(qq)}</summary><p>${esc(a)}</p></details>`).join('')}</div>

      <h2>Sources</h2>
      <ul class="lib-sources">${f.sources.map(([t, u]) => `<li><a href="${esc(u)}" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>

      <h2>Keep reading</h2>
      ${more(f.path)}
    </div></section>

    <section class="band"><div class="wrap prose lib-next">
      <h2>Put on headphones. Take the hour.</h2>
      <p>Three free one-hour guided meditations, with every frequency in them listed.</p>
      <p><a class="btn" href="/meditations?via=lib-freq">Play a free meditation</a> <a class="btn ghost" href="/">See the practice</a></p>
    </div></section>`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', headline: f.title, description: f.desc, url, mainEntityOfPage: url, datePublished: f.published, dateModified: f.published, inLanguage: 'en',
      author: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      publisher: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      about: ['Binaural beats', '528 Hz', '432 Hz', 'Solfeggio frequencies', 'Sound meditation'] },
    { '@type': 'FAQPage', mainEntity: f.faq.map(([qq, a]) => ({ '@type': 'Question', name: qq, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ] };
  return layout({ title: `${f.title} · Mission Abundance`, user, body, desc: f.desc, path: f.path, og: true, ogTitle: 'Abundance frequencies, honestly', schema });
}

// ---------- /library ----------
function indexPage(user) {
  const body = `<section class="hero lib-hero"><div class="wrap prose">
      <p class="eyebrow">The Mission Abundance library</p>
      <h1>Free guides, <em>honestly written.</em></h1>
      <p>Plain-language guides to the old books and ideas behind abundance, with every quote checked against the original and no promises about money.</p>
    </div></section>
    <section><div class="wrap prose lib">
      ${PAGES.map(([p, t, line]) => `<article class="lib-ch"><h2><a href="${p}">${esc(t)}</a></h2><p>${esc(line)}</p></article>`).join('')}
      <article class="lib-ch"><h2><a href="/meditations">Three free one-hour meditations</a></h2><p>Gratitude for the day, for sleep and for the morning, with binaural beats. Every frequency in them is listed.</p></article>
    </div></section>`;
  return layout({ title: 'The Library: Free Guides to Abundance, Gratitude and the Classics · Mission Abundance', user, body, path: '/library', og: true, ogTitle: 'The Mission Abundance library',
    desc: 'Free, honest guides to the books and ideas behind abundance: The Science of Getting Rich chapter by chapter, abundance frequencies explained, and free meditations.',
    schema: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'The Mission Abundance library', url: `${config.SITE_URL}/library`,
      hasPart: PAGES.map(([p, t]) => ({ '@type': 'Article', name: t, url: `${config.SITE_URL}${p}` })) } });
}

module.exports = { guidePage, guideSlugs, frequenciesPage, indexPage, pagePaths };
