// Writes the live server settings file from the test one: same address, database server, mailbox and port, new secrets.
// Usage: node scripts/make-live-env.cjs /etc/shenerio/test-store.env /etc/shenerio/production.env RELEASE_ID [https://new-domain]
// Never prints a value. Refuses to replace an existing file, because the saved Stripe keys depend on its encryption key.
const { randomBytes } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { parseEnv } = require('node:util');
const { assertProductionConfiguration } = require('../dist/production-configuration.js');

function liveEnvironment(source, release, domain) {
  const test = parseEnv(source);
  const uri = new URL(test.MONGODB_URI);
  uri.pathname = '/shenerio_production';
  const origin = (domain || test.FRONTEND_ORIGIN || '').replace(/\/$/, '');
  const secret = () => randomBytes(32).toString('hex');
  const sender = test.SMTP_FROM_EMAIL || test.SMTP_USER;
  const values = {
    NODE_ENV: 'production', PORT: test.PORT || '4000',
    FRONTEND_ORIGIN: origin, API_PUBLIC_URL: origin, STOREFRONT_URL: origin, STRIPE_STOREFRONT_URL: origin,
    SHENERIO_COOKIE_SESSIONS: 'true', STRIPE_LOOPBACK_HTTPS_PROXY: 'true', MARKET_COMMERCE_ENABLED: 'true',
    SHENERIO_DATABASE_NAME: 'shenerio_production', MONGODB_URI: uri.href,
    JWT_SECRET: secret(), OTP_SECRET: secret(), GUEST_ORDER_SECRET: secret(), STRIPE_SETTINGS_ENCRYPTION_KEY: secret(),
    SHENERIO_RELEASE_ID: release,
    // These allow live payments. Cards stay off until the owner adds live keys and turns them on in Payment Setup.
    STRIPE_LIVE_CHECKOUT_APPROVED: 'true', STRIPE_LIVE_REFUNDS_APPROVED: 'true',
    OTP_MAIL_TRANSPORT: 'smtp', SMTP_HOST: test.SMTP_HOST, SMTP_PORT: test.SMTP_PORT, SMTP_SECURE: test.SMTP_SECURE || 'false',
    SMTP_USER: test.SMTP_USER, SMTP_APP_PASSWORD: test.SMTP_APP_PASSWORD, SMTP_FROM_EMAIL: sender, SMTP_FROM_NAME: test.SMTP_FROM_NAME || 'SHENERIO London',
    ORDER_MAIL_ENABLED: 'true', ORDER_MAIL_FROM: sender, ORDER_MAIL_DOMAIN_VERIFIED: 'true',
    ...(test.AUTH_RATE_LIMIT_MAX ? { AUTH_RATE_LIMIT_MAX: test.AUTH_RATE_LIMIT_MAX } : {}),
    ...(test.RATE_LIMIT_MAX ? { RATE_LIMIT_MAX: test.RATE_LIMIT_MAX } : {}),
  };
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_APP_PASSWORD'])
    if (!values[key]) throw new Error('The current settings file has no ' + key + '.');
  if (Object.values(values).some(value => /["\\\r\n]/.test(value))) throw new Error('A setting contains a character that cannot be copied safely.');
  assertProductionConfiguration(values);
  return Object.entries(values).map(([key, value]) => key + '="' + value + '"').join('\n') + '\n';
}
module.exports = { liveEnvironment };

if (require.main === module) {
  const [source, target, release, domain] = process.argv.slice(2);
  try {
    if (!source || !target || !release) throw new Error('Give the current settings file, the new file and the release ID.');
    writeFileSync(target, liveEnvironment(readFileSync(source, 'utf8'), release, domain), { flag: 'wx', mode: 0o640 });
    console.log('Live settings file created. No values were printed.');
  } catch (error) {
    // Parsing errors can quote the value they failed on, so only known messages are shown.
    console.error('Live settings were not created: ' + (error.code === 'EEXIST' ? 'the file already exists; keep it.'
      : error.code ? 'check the file paths and settings (' + error.code + ').' : error.message));
    process.exitCode = 1;
  }
}
