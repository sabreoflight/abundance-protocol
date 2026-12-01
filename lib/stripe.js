// One shared Stripe client (null when no key is set). A single instance lets the smoke test
// stand in for Stripe's API without any network access.
const config = require('./config');

module.exports = config.STRIPE_SECRET_KEY ? require('stripe')(config.STRIPE_SECRET_KEY) : null;
