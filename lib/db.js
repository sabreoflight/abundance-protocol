// SQLite storage using Node's built-in node:sqlite (no native modules to compile).
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./config');

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  password_hash TEXT,
  access INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  purchased_at INTEGER
);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  stripe_session_id TEXT UNIQUE,
  payment_intent TEXT,
  amount INTEGER,
  currency TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS purchases_pi ON purchases(payment_intent);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER NOT NULL REFERENCES users(id),
  lesson_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);
CREATE TABLE IF NOT EXISTS email_log (
  user_id INTEGER NOT NULL REFERENCES users(id),
  email_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, email_id)
);
`);

// Columns added after launch. ALTER TABLE runs once per column, so an existing live database
// upgrades itself in place on the next start without losing anything.
const addColumn = (table, col, def) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};
// users.access stays "Protocol access, for life". The Daily Mission is paid through daily_until (ms).
addColumn('users', 'daily_until', 'INTEGER');
addColumn('users', 'stripe_customer_id', 'TEXT');
addColumn('users', 'stripe_subscription_id', 'TEXT');
addColumn('users', 'sub_status', 'TEXT');      // Stripe subscription status, as last reported
addColumn('users', 'sub_cancel_at', 'INTEGER'); // ms; set when the member has asked to cancel
addColumn('users', 'currency', 'TEXT');         // 'usd' or 'cad', from the first payment
// kind: 'legacy' ($9 one-time), 'first' ($19: Protocol + first Daily year), 'renewal', 'daily-start', 'gift'
addColumn('purchases', 'stripe_invoice_id', 'TEXT');
addColumn('purchases', 'kind', 'TEXT');
db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS purchases_invoice ON purchases(stripe_invoice_id);
CREATE INDEX IF NOT EXISTS users_customer ON users(stripe_customer_id);
CREATE INDEX IF NOT EXISTS users_subscription ON users(stripe_subscription_id);
`);
module.exports = db;
