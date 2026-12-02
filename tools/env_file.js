// Read and update NAME=value env files (such as .env.live) without printing their contents.
const fs = require('fs');

const LINE = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/;

function read(file) {
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(LINE);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

// Set NAME=value lines, replacing an existing line for that name or adding it at the end.
function upsert(file, values) {
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => (l.match(LINE) || [])[1] === k);
    if (i > -1) lines[i] = `${k}=${v}`;
    else {
      while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
      lines.push(`${k}=${v}`);
    }
  }
  fs.writeFileSync(file, `${lines.join('\n').replace(/\n+$/, '')}\n`);
}

module.exports = { read, upsert };
