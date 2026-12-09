// The library: free, plain-language guides to the public-domain books behind the Protocol, for search.
// Content lives in content/library/<slug>.js; tools/check_library_quotes.js checks every quote against the source.
//   /library/the-science-of-getting-rich   Wattles, 1910
const config = require('./config');
const { layout, esc, md } = require('./views');

const GUIDES = { 'the-science-of-getting-rich': require('../content/library/the-science-of-getting-rich') };
const guideSlugs = () => Object.keys(GUIDES);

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

module.exports = { guidePage, guideSlugs };
