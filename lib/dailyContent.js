// Loads the Daily Mission content from plain files (content/daily/*.md; format in content/daily/README.md).
// Bad entries are left out and reported, never fatal: the site keeps running on what is valid.
const fs = require('fs');
const path = require('path');

const THEME_FILES = ['vision', 'gratitude', 'release', 'work', 'give', 'unhurried', 'lookback'];
const FIELDS = new Set(['quote', 'source', 'where', 'checked', 'reflection', 'mission', 'prompt', 'by',
  'author', 'work', 'year', 'use', 'status', 'text', 'note']);

// "## id" starts a block; "key: value" lines fill it; other non-blank lines continue the last value.
function parseBlocks(text) {
  const blocks = [];
  let cur = null, last = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const head = line.match(/^##\s+(\S+)\s*$/);
    if (head) { cur = { id: head[1], fields: {}, unknown: [] }; blocks.push(cur); last = null; continue; }
    if (!cur) continue; // file header and notes above the first entry
    if (!line.trim()) { last = null; continue; }
    const kv = line.match(/^([a-z_]+):\s?(.*)$/);
    if (kv && FIELDS.has(kv[1])) { cur.fields[kv[1]] = kv[2].trim(); last = kv[1]; continue; }
    if (kv) { cur.unknown.push(kv[1]); last = null; continue; }
    if (last) cur.fields[last] = `${cur.fields[last]} ${line.trim()}`.trim();
  }
  return blocks;
}

function loadSources(dir) {
  const file = path.join(dir, 'sources.md');
  const sources = {};
  if (!fs.existsSync(file)) return sources;
  for (const b of parseBlocks(fs.readFileSync(file, 'utf8'))) {
    const f = b.fields;
    sources[b.id] = { id: b.id, author: f.author || '', work: f.work || '', year: f.year || '', use: f.use || 'ideas',
      by: `${f.author}, ${f.work}${f.year ? ` (${f.year})` : ''}` };
  }
  return sources;
}

// Returns { pools: {theme: [entry]}, reserve: [entry], byId, sources, errors: [string] }.
function load(dir) {
  const errors = [];
  const sources = loadSources(dir);
  const seen = new Set();
  const read = (name, { light = false } = {}) => {
    const file = path.join(dir, `${name}.md`);
    if (!fs.existsSync(file)) { errors.push(`${name}.md is missing`); return []; }
    const out = [];
    for (const b of parseBlocks(fs.readFileSync(file, 'utf8'))) {
      const f = b.fields, where = `${name}.md ${b.id}`;
      const problems = [];
      if (seen.has(b.id)) problems.push('duplicate id');
      if (!b.id.startsWith(`${name}-`)) problems.push(`id must start with "${name}-"`);
      if (b.unknown.length) problems.push(`unknown field(s): ${b.unknown.join(', ')}`);
      if (!f.quote) problems.push('no quote');
      if (!f.mission) problems.push('no mission');
      const src = sources[f.source];
      if (!f.source) problems.push('no source');
      else if (!src) problems.push(`source "${f.source}" is not in sources.md`);
      else if (src.use !== 'quote') problems.push(`source "${f.source}" is ideas-only: its words can't be quoted`);
      if (!f.checked) problems.push('quote not checked against the original (no "checked:")');
      if (light && (f.reflection || f.prompt)) problems.push('reserve entries are light days: quote + mission only');
      seen.add(b.id);
      if (problems.length) { errors.push(`${where}: ${problems.join('; ')}`); continue; }
      out.push({ id: b.id, theme: name, quote: f.quote, by: src.by, author: src.author, work: src.work, year: src.year,
        where: f.where || '', reflection: f.reflection || '', mission: f.mission, prompt: f.prompt || '',
        light: !f.reflection && !f.prompt });
    }
    return out;
  };
  const pools = Object.fromEntries(THEME_FILES.map((t) => [t, read(t)]));
  const reserve = read('reserve', { light: true });
  const byId = new Map([...Object.values(pools).flat(), ...reserve].map((e) => [e.id, e]));
  return { pools, reserve, byId, sources, errors };
}

module.exports = { load, parseBlocks, THEME_FILES };
