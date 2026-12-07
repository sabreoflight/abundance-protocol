// ma-media: serves the Mission Abundance meditation files from the private R2 bucket ma-meditations,
// at media.missionabundance.ca, only through links the site has signed.
//
//   GET|HEAD /m/<key>?exp=<unix seconds>&sig=<base64url HMAC-SHA256(SIGNING_KEY, "<key>\n<exp>")>[&dl=<filename>]
//     range requests supported (video seeking); 403 for a bad or expired link. The Node app (lib/meditations.js)
//     decides who may listen and hands out these links; free editions get long-lived ones, uninterrupted ones short.
//
//   /_up/*  multipart upload for files over Wrangler's 300 MiB limit (header X-Upload-Key = UPLOAD_KEY):
//     POST /_up/create?key=K -> {uploadId};  PUT /_up/part?key=K&uploadId=U&n=N (body = the part) -> {partNumber, etag}
//     POST /_up/complete?key=K&uploadId=U (body = JSON [{partNumber, etag}]);  POST /_up/abort?key=K&uploadId=U
//
// Secrets (wrangler secret put): SIGNING_KEY, UPLOAD_KEY. Binding: MEDIA -> ma-meditations.
const TYPES = { mp4: 'video/mp4', m4a: 'audio/mp4', mp3: 'audio/mpeg', jpg: 'image/jpeg' };
const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const keyOk = (k) => typeof k === 'string' && /^[a-z0-9][a-z0-9._-]{0,120}$/i.test(k);

function parseRange(h, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(h || '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') { const n = Math.min(Number(m[2]), size); return { offset: size - n, length: n }; }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return 'bad';
  return { offset: start, length: end - start + 1 };
}

async function serve(req, env, url) {
  const key = decodeURIComponent(url.pathname.slice(3));
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') || '';
  if (!keyOk(key) || !exp || exp < Date.now() / 1000 || !same(sig, await hmac(env.SIGNING_KEY, `${key}\n${exp}`))) {
    return new Response('This link has expired. Reload the page to get a fresh one.', { status: 403 });
  }
  const head = await env.MEDIA.head(key);
  if (!head) return new Response('Not found', { status: 404 });
  const size = head.size;
  const range = parseRange(req.headers.get('range'), size);
  if (range === 'bad') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const h = new Headers({
    'accept-ranges': 'bytes',
    'content-type': TYPES[key.split('.').pop()] || 'application/octet-stream',
    'cache-control': 'private, max-age=3600',
    etag: head.httpEtag,
  });
  const dl = url.searchParams.get('dl');
  if (dl) h.set('content-disposition', `attachment; filename="${dl.replace(/[^\w.\- ]+/g, '')}"`);
  if (req.method === 'HEAD') { h.set('content-length', String(size)); return new Response(null, { status: 200, headers: h }); }
  const obj = await env.MEDIA.get(key, range ? { range } : {});
  if (!obj) return new Response('Not found', { status: 404 });
  if (range) {
    h.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`);
    h.set('content-length', String(range.length));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(size));
  return new Response(obj.body, { status: 200, headers: h });
}

async function upload(req, env, url) {
  if (!env.UPLOAD_KEY || !same(req.headers.get('x-upload-key') || '', env.UPLOAD_KEY)) return new Response('Forbidden', { status: 403 });
  const key = url.searchParams.get('key');
  if (!keyOk(key)) return json({ error: 'bad key' }, 400);
  const op = url.pathname.slice(5);
  if (op === 'create' && req.method === 'POST') {
    const mpu = await env.MEDIA.createMultipartUpload(key, { httpMetadata: { contentType: TYPES[key.split('.').pop()] || 'application/octet-stream' } });
    return json({ uploadId: mpu.uploadId });
  }
  const mpu = env.MEDIA.resumeMultipartUpload(key, url.searchParams.get('uploadId') || '');
  if (op === 'part' && req.method === 'PUT') {
    const part = await mpu.uploadPart(Number(url.searchParams.get('n')), req.body);
    return json(part);
  }
  if (op === 'complete' && req.method === 'POST') {
    const obj = await mpu.complete(await req.json());
    return json({ key: obj.key, size: obj.size, etag: obj.httpEtag });
  }
  if (op === 'abort' && req.method === 'POST') { await mpu.abort(); return json({ aborted: true }); }
  return json({ error: 'unknown' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/m/') && (req.method === 'GET' || req.method === 'HEAD')) return await serve(req, env, url);
      if (url.pathname.startsWith('/_up/')) return await upload(req, env, url);
      return new Response('Mission Abundance media', { status: 404 });
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500);
    }
  },
};
