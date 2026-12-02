// Which currency a visitor pays in, and the price labels the pages and emails show.
// Canada pays CAD, everyone else USD, at the same numbers ($19 first, then $9/year).
const config = require('./config');

const CODES = { usd: 'USD', cad: 'CAD' };
const money = (cents) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

// Cloudflare adds CF-IPCountry to every request it forwards. Outside production,
// ?cur=cad or ?cur=usd (remembered in a cookie) lets us preview either currency.
function currencyFor(req) {
  if (!config.PROD) {
    const o = String(req.query?.cur || req.cookies?.ma_cur || '').toLowerCase();
    if (CODES[o]) return o;
  }
  return String(req.headers['cf-ipcountry'] || '').toUpperCase() === 'CA' ? 'cad' : 'usd';
}

function labels(cur = 'usd') {
  if (!config.SUBSCRIPTIONS) return { subs: false, cur: 'usd', code: '', first: config.PRICE_LABEL, renew: null };
  return { subs: true, cur, code: CODES[cur] || 'USD', first: money(config.PRICE_FIRST_CENTS), renew: money(config.PRICE_RENEW_CENTS) };
}

const formatAmount = (cents, cur) => `${money(cents)} ${CODES[cur] || String(cur || '').toUpperCase()}`.trim();

module.exports = { currencyFor, labels, formatAmount, CODES };
