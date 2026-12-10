// The library: free, plain-language guides to the public-domain books behind the Protocol, for search.
// Content lives in content/library/<slug>.js; tools/check_library_quotes.js checks every quote against the source.
//   /library                               the index of guides
//   /library/the-science-of-getting-rich   Wattles, 1910
//   /library/the-law-of-success            Napoleon Hill, 1928 (same template as the Wattles guide)
//   /library/the-secret-of-the-ages        Robert Collier, 1926 (same template; health chapters carry a note, no quote)
//   /library/wallace-wattles-quotes        48 quotes, each checked to its book and chapter
//   /abundance-frequencies                 528, 432, 888 Hz and binaural beats, honestly (meditations read from the catalog)
const config = require('./config');
const { layout, esc, md } = require('./views');

const GUIDES = {
  'the-science-of-getting-rich': require('../content/library/the-science-of-getting-rich'),
  'the-law-of-success': require('../content/library/the-law-of-success'),
  'the-secret-of-the-ages': require('../content/library/the-secret-of-the-ages'),
};
const guideSlugs = () => Object.keys(GUIDES);
const FREQ = require('../content/library/abundance-frequencies');
const QUOTES = require('../content/library/wallace-wattles-quotes');
// Every page in the library, for the index and the sitemap: [path, title, one line].
const PAGES = [
  ['/library/the-science-of-getting-rich', 'The Science of Getting Rich, explained', 'Wallace D. Wattles’ 1910 book in plain language, chapter by chapter: the Certain Way, the book behind The Secret, and what still holds up.'],
  ['/library/the-law-of-success', 'The Law of Success, explained', 'Napoleon Hill’s 1928 course in plain language, lesson by lesson: the Master Mind, the Carnegie question, and what still holds up.'],
  ['/library/the-secret-of-the-ages', 'The Secret of the Ages, explained', 'Robert Collier’s 1926 classic in plain language, chapter by chapter: his four-step method, his law of attraction, and what holds up.'],
  [`/library/${QUOTES.slug}`, 'Wallace Wattles quotes, checked', 'Quotes on gratitude, vision and action from three of his books, each with its book and chapter. Plus the popular lines we couldn’t find in them.'],
  [FREQ.path, 'Abundance frequencies, honestly', 'What 528 Hz, 432 Hz, 888 Hz and binaural beats really are, where the claims come from, and what research has found.'],
];
const pagePaths = () => ['/library', ...PAGES.map(([p]) => p)];
const more = (here) => `<ul class="lib-more">${PAGES.filter(([p]) => p !== here).map(([p, t]) => `<li><a href="${p}">${esc(t)}</a></li>`).join('')}<li><a href="/meditations">Three free one-hour meditations</a></li><li><a href="/library">The library</a></li></ul>`;

const q = (s) => `“${esc(s)}”`;
// The course, for the guide's "In the course" lines (titles stay in step with content/course.json).
const LESSONS = require('../content/course.json').lessons;
const courseLine = (g, n) => {
  const link = g.courseLinks && g.courseLinks[n];
  if (!link) return '';
  const l = LESSONS.find((x) => x.n === link[0]);
  return `<p class="lib-course"><span class="eyebrow">In the course</span> <a href="/how-it-works?via=${esc(g.via)}-ch#lessons">Lesson ${l.n}, ${esc(l.title)}</a>, ${esc(link[1])}</p>`;
};
const list = (items) => `<ul>${items.map((x) => `<li>${md(x)}</li>`).join('')}</ul>`;

// A guide to one public-domain book. The content file supplies everything book-specific; the older Science of
// Getting Rich file uses certainWay + secret instead of `sections`, and sectionsOf() turns those into sections.
function sectionsOf(g) {
  if (g.sections) return g.sections;
  return [
    { id: 'the-certain-way', h2: 'What is the Certain Way?', paras: [g.certainWay.lead],
      cols: [['Thinking in the Certain Way', g.certainWay.think], ['Acting in the Certain Way', g.certainWay.act]],
      quote: { text: g.certainWay.quote.text, cite: `Chapter ${g.certainWay.quote.ch}` } },
    { id: 'the-secret', h2: 'The book that inspired *The Secret*', paras: g.secret },
  ];
}
function guidePage(slug, user) {
  const g = GUIDES[slug];
  const url = `${config.SITE_URL}/library/${slug}`;
  const ch = g.chapters;
  const unit = g.unit || 'Chapter';
  const secs = sectionsOf(g);
  const kl = g.keepLeave;
  const body = `<section class="hero lib-hero"><div class="wrap prose">
      <p class="eyebrow">Free guide · The Mission Abundance library</p>
      <h1>${g.h1}</h1>
      ${g.intro.map((p) => `<p>${md(p)}</p>`).join('')}
      <dl class="lib-facts">${g.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <p class="small">Read the original free on <a href="${esc(g.source.url)}" rel="noopener">${esc(g.source.name)}</a>.</p>
    </div></section>

    <section><div class="wrap prose lib">
      <nav class="lib-toc" aria-label="On this page"><p class="eyebrow">On this page</p><ol>
        <li><a href="#in-one-paragraph">The book in one paragraph</a></li>
        ${secs.map((s) => `<li><a href="#${s.id}">${md(s.h2).replace(/<\/?em>/g, '')}</a></li>`).join('')}
        <li><a href="#chapters">${unit} by ${unit.toLowerCase()}</a></li>
        <li><a href="#keep-and-leave">What to keep, and what to leave</a></li>
        <li><a href="#living-it">From reading it to living it</a></li>
        <li><a href="#questions">Questions</a></li>
      </ol></nav>

      <h2 id="in-one-paragraph">The book in one paragraph</h2>
      <p>${md(g.oneParagraph)}</p>
      ${secs.map((s) => `
      <h2 id="${s.id}">${md(s.h2)}</h2>
      ${s.paras.map((p) => `<p>${md(p)}</p>`).join('')}
      ${s.cols ? `<div class="lib-cols">${s.cols.map(([h, items]) => `<div><h3>${esc(h)}</h3>${list(items)}</div>`).join('')}</div>` : ''}
      ${s.quote ? `<blockquote class="lib-quote"><p>${q(s.quote.text)}</p><cite>${esc(s.quote.cite)}</cite></blockquote>` : ''}`).join('')}

      <h2 id="chapters">${unit} by ${unit.toLowerCase()}</h2>
      <ol class="lib-chlist">${ch.map((c, i) => `<li><a href="#chapter-${i + 1}">${esc(c.title)}</a></li>`).join('')}</ol>
      ${ch.map((c, i) => `<article class="lib-ch" id="chapter-${i + 1}">
        <p class="eyebrow">${unit} ${esc(c.n)}</p>
        <h3>${esc(c.title)}</h3>
        <p>${md(c.sum)}</p>
        ${c.quote ? `<blockquote class="lib-quote"><p>${q(/^[a-z]/.test(c.quote) ? `…${c.quote}` : c.quote)}</p></blockquote>` : ''}
        ${c.note ? `<p class="note">${md(c.note)}</p>` : ''}
        ${courseLine(g, c.n)}
      </article>`).join('')}

      <h2 id="keep-and-leave">What to keep, and what to leave</h2>
      <p>${md(kl.lead || 'Wattles wrote in 1910, with a confidence no honest guide can repeat. Here is how we read him.')}</p>
      <div class="lib-cols">
        <div><h3>What we leave</h3>${list(kl.leave)}</div>
        <div><h3>What holds up</h3>${list(kl.keep)}</div>
      </div>
      <p>${md(kl.after || 'The second list is what Mission Abundance is built on.')}</p>

      <h2 id="living-it">From reading it to living it</h2>
      ${g.living.map((p) => `<p>${md(p)}</p>`).join('')}
      <ol class="lib-lessons">${LESSONS.map((l) => `<li>${esc(l.title)}</li>`).join('')}</ol>
      <p><a class="btn" href="/how-it-works?via=${esc(g.via)}-course#lessons">See the eight lessons</a></p>

      <h2 id="questions">Questions</h2>
      <div class="faq lib-faq">${g.faq.map(([qq, a]) => `<details><summary>${esc(qq)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
      ${g.sources ? `
      <h2>Sources</h2>
      <ul class="lib-sources">${g.sources.map(([t, u]) => `<li><a href="${esc(u)}" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>` : ''}

      <h2>Keep reading</h2>
      ${more(`/library/${slug}`)}
    </div></section>

    <section class="band"><div class="wrap prose lib-next">
      <h2>${esc(g.cta.h2)}</h2>
      <p>${md(g.cta.p)}</p>
      <p><a class="btn" href="/meditations?via=${esc(g.via)}">Play a free meditation</a> <a class="btn ghost" href="/how-it-works?via=${esc(g.via)}-course#lessons">See the eight lessons</a></p>
    </div></section>`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', headline: g.title, description: g.desc, url, mainEntityOfPage: url, datePublished: g.published, dateModified: g.modified || g.published, inLanguage: 'en',
      author: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      publisher: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      about: { '@type': 'Book', name: g.book.name, datePublished: g.book.year, url: g.source.url,
        author: { '@type': 'Person', name: g.book.author } } },
    { '@type': 'FAQPage', mainEntity: g.faq.map(([qq, a]) => ({ '@type': 'Question', name: qq, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ] };
  return layout({ title: `${g.title} · Mission Abundance`, user, body, desc: g.desc, path: `/library/${slug}`,
    og: true, ogTitle: g.ogTitle, schema });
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

// ---------- /library/wallace-wattles-quotes ----------
function quotesPage(user) {
  const w = QUOTES;
  const url = `${config.SITE_URL}/library/${w.slug}`;
  const total = w.themes.reduce((n, t) => n + t.quotes.length, 0);
  const bookLink = (k) => { const b = w.books[k]; return `<a href="${esc(b.guide || b.url)}"${b.guide ? '' : ' rel="noopener"'}>${esc(b.title)}</a>`; };
  const cite = (k, ch) => `${bookLink(k)} · Chapter ${esc(ch)}, ${esc(w.chapterTitles[k][ch])}`;
  const credit = (k) => `Wallace D. Wattles, ${w.books[k].title} (${w.books[k].year})`;
  const quote = (x) => `<blockquote class="lib-quote wq"><p>${q(x.text)}</p>
        <footer><cite>${cite(x.book, x.ch)}</cite><button type="button" class="q-copy" data-copy="${esc(`“${x.text}” — ${credit(x.book)}`)}" aria-label="Copy this quote">Copy</button></footer></blockquote>`;
  const body = `<section class="hero lib-hero"><div class="wrap prose">
      <p class="eyebrow">Free guide · The Mission Abundance library</p>
      <h1>Wallace Wattles quotes, <em>checked.</em></h1>
      ${w.intro.map((p) => `<p>${md(p)}</p>`).join('')}
      <p class="small">${total} quotes from ${Object.values(w.books).map((b) => `<em>${esc(b.title)}</em> (${esc(b.year)})`).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</p>
    </div></section>

    <section><div class="wrap prose lib">
      <nav class="lib-toc" aria-label="On this page"><p class="eyebrow">On this page</p><ol>
        ${w.themes.map((t) => `<li><a href="#${t.id}">${esc(t.name)}</a></li>`).join('')}
        <li><a href="#often-shared">Often shared, checked</a></li>
        <li><a href="#about">About Wallace D. Wattles</a></li>
        <li><a href="#questions">Questions</a></li>
      </ol></nav>

      ${w.themes.map((t) => `<article class="lib-ch" id="${t.id}">
        <h2>${esc(t.name)}</h2>
        <p>${md(t.intro)}</p>
        ${t.quotes.map(quote).join('')}
      </article>`).join('')}

      <h2 id="often-shared">Often shared, checked</h2>
      <p>Lines you’ll find under his name online, and what we found in the books.</p>
      ${w.shared.map((s) => `<article class="wq-check">
        <p class="wq-said">${q(s.text)}</p>
        <p class="wq-verdict ${s.original ? 'real' : 'missing'}">${esc(s.verdict)}</p>
        ${s.original ? `<p>He wrote: ${q(s.original)} <span class="wq-src">${cite(s.book, s.ch)}</span></p>` : ''}
        <p class="small">${md(s.note)}</p>
      </article>`).join('')}

      <h2 id="about">About Wallace D. Wattles</h2>
      ${w.about.map((p) => `<p>${md(p)}</p>`).join('')}
      <p>Read the chapter-by-chapter guide: <a href="/library/the-science-of-getting-rich">The Science of Getting Rich, explained</a>.</p>
      <p class="note">${md(w.healthNote)}</p>

      <h2 id="questions">Questions</h2>
      <div class="faq lib-faq">${w.faq.map(([qq, a]) => `<details><summary>${esc(qq)}</summary><p>${esc(a)}</p></details>`).join('')}</div>

      <h2>Read the books free</h2>
      <ul class="lib-sources">${Object.values(w.books).map((b) => `<li><a href="${esc(b.url)}" rel="noopener">${esc(b.title)} (${esc(b.year)}) on Project Gutenberg</a></li>`).join('')}</ul>

      <h2>Keep reading</h2>
      ${more(`/library/${w.slug}`)}
    </div></section>

    <section class="band"><div class="wrap prose lib-next">
      <h2>One line a day, actually lived.</h2>
      <p>Mission Abundance gives you a short daily mission built on lines like these: gratitude first, a clear picture of what you want, and one small action. Start with an hour of calm, free.</p>
      <p><a class="btn" href="/meditations?via=lib-quotes">Play a free meditation</a> <a class="btn ghost" href="/how-it-works?via=lib-quotes-course#lessons">See the eight lessons</a></p>
    </div></section>`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', headline: w.title, description: w.desc, url, mainEntityOfPage: url, datePublished: w.published, dateModified: w.published, inLanguage: 'en',
      author: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      publisher: { '@type': 'Organization', name: 'Mission Abundance', url: `${config.SITE_URL}/` },
      about: { '@type': 'Person', name: 'Wallace D. Wattles', birthDate: '1860', deathDate: '1911' },
      citation: Object.values(w.books).map((b) => ({ '@type': 'Book', name: b.title, datePublished: b.year, url: b.url, author: { '@type': 'Person', name: 'Wallace D. Wattles' } })) },
    { '@type': 'FAQPage', mainEntity: w.faq.map(([qq, a]) => ({ '@type': 'Question', name: qq, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ] };
  return layout({ title: `${w.title} · Mission Abundance`, user, body, desc: w.desc, path: `/library/${w.slug}`,
    og: true, ogTitle: 'Wallace Wattles quotes, checked', schema });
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
    desc: 'Free, honest guides to the books and ideas behind abundance: The Science of Getting Rich, The Law of Success and The Secret of the Ages explained, Wallace Wattles quotes checked against the books, abundance frequencies explained, and free meditations.',
    schema: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'The Mission Abundance library', url: `${config.SITE_URL}/library`,
      hasPart: PAGES.map(([p, t]) => ({ '@type': 'Article', name: t, url: `${config.SITE_URL}${p}` })) } });
}

module.exports = { guidePage, guideSlugs, quotesPage, quotesSlug: QUOTES.slug, frequenciesPage, indexPage, pagePaths };
