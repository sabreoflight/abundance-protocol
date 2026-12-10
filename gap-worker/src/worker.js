// ma-gap: a pass-through for missionabundance.ca that hides Render's deploy gap from visitors. See wrangler.toml.
const RETRY_MS = 15000;                 // keep trying this long before showing the "one moment" page
const STEP_MS = 1500;
const DOWN = new Set([502, 503, 520, 521, 522, 523, 530]);   // the app never got the request: safe to send again
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const page = (retry) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${retry ? '<meta http-equiv="refresh" content="5">' : ''}<meta name="robots" content="noindex"><title>One moment · Mission Abundance</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 50% 30%,#22306a,#0b1024 70%);color:#ece8e0;font:17px/1.6 Georgia,serif;text-align:center;padding:24px}
.s{width:56px;height:56px;margin:0 auto 18px;background:#f2c46d;clip-path:polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%);animation:p 2.4s ease-in-out infinite}
@keyframes p{50%{opacity:.45;transform:scale(.9)}}@media(prefers-reduced-motion:reduce){.s{animation:none}}
h1{font-weight:400;font-size:30px;margin:0 0 8px}p{margin:0 auto;max-width:30em;color:#b9bdd4;font-family:Helvetica,Arial,sans-serif;font-size:16px}a{color:#f2c46d}</style></head>
<body><main><div class="s" aria-hidden="true"></div><h1>One moment.</h1>
${retry ? '<p>Mission Abundance is updating and will be back in a few seconds. This page reloads by itself.</p>'
  : '<p>Mission Abundance was updating, so that didn’t go through, and nothing was charged. Go back and press the button again in a few seconds.</p><p style="margin-top:14px"><a href="javascript:history.back()">Go back</a></p>'}
</main></body></html>`;

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/stripe/webhook') return fetch(request);       // Stripe retries by itself
    const m = request.method;
    if (m !== 'GET' && m !== 'HEAD' && m !== 'POST') return fetch(request);
    let body;
    if (m === 'POST') {
      body = await request.arrayBuffer();
      if (body.byteLength > 256 * 1024) return fetch(new Request(request, { body }));
    }
    const start = Date.now();
    let res;
    for (;;) {
      try { res = await fetch(body === undefined ? new Request(request) : new Request(request, { body })); } catch { res = null; }
      if (res && !DOWN.has(res.status)) return res;
      if (Date.now() - start + STEP_MS > RETRY_MS) break;
      await sleep(STEP_MS);
    }
    const wantsPage = (request.headers.get('accept') || '').includes('text/html');
    if (!wantsPage) return res || new Response('Updating, back in a moment.', { status: 503, headers: { 'retry-after': '10' } });
    return new Response(m === 'HEAD' ? null : page(m !== 'POST'), { status: 503,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '10' } });
  },
};
