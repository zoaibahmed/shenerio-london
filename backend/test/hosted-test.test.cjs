// Hosted test store guards: run with `node --test test/hosted-test.test.cjs` after `npm run build`.
const test = require('node:test');
const assert = require('node:assert/strict');
const { assertHostedTestConfiguration, hostedTestWorkspace } = require('../dist/hosted-test.js');

const secret = (c) => c.repeat(40);
const base = () => ({
  SHENERIO_HOSTED_TEST: 'true', NODE_ENV: 'staging', SHENERIO_DATABASE_NAME: 'shenerio_staging',
  MONGODB_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/shenerio_staging',
  FRONTEND_ORIGIN: 'https://shenerio-london.pages.dev', API_PUBLIC_URL: 'https://shenerio-london.pages.dev', STOREFRONT_URL: 'https://shenerio-london.pages.dev',
  SHENERIO_COOKIE_SESSIONS: 'true', OTP_MAIL_TRANSPORT: 'smtp', QA_DATASET: 'true', ENABLE_SANDBOX_CHECKOUT: 'true',
  JWT_SECRET: secret('a'), OTP_SECRET: secret('b'), GUEST_ORDER_SECRET: secret('c'), EDGE_PROXY_SECRET: secret('d'),
  STRIPE_SETTINGS_ENCRYPTION_KEY: 'f'.repeat(64),
});

test('a complete hosted test configuration is accepted and opens the isolated workspace', () => {
  assert.doesNotThrow(() => assertHostedTestConfiguration(base()));
  assert.equal(hostedTestWorkspace(base()), true);
});

test('the VPS layout (Caddy on the same machine) is accepted without a gateway secret', () => {
  const env = { ...base(), EDGE_PROXY_SECRET: undefined, STRIPE_LOOPBACK_HTTPS_PROXY: 'true',
    FRONTEND_ORIGIN: 'https://test.shenerio.co.uk', API_PUBLIC_URL: 'https://test.shenerio.co.uk', STOREFRONT_URL: 'https://test.shenerio.co.uk' };
  assert.doesNotThrow(() => assertHostedTestConfiguration(env));
  assert.equal(hostedTestWorkspace(env), true);
});

test('hosted test mode refuses to start with neither a local proxy nor a gateway secret', () => {
  assert.throws(() => assertHostedTestConfiguration({ ...base(), EDGE_PROXY_SECRET: undefined }));
  assert.equal(hostedTestWorkspace({ ...base(), EDGE_PROXY_SECRET: undefined }), false);
});

test('hosted test mode is inert unless explicitly enabled', () => {
  const env = { ...base(), SHENERIO_HOSTED_TEST: 'false' };
  assert.doesNotThrow(() => assertHostedTestConfiguration(env));
  assert.equal(hostedTestWorkspace(env), false);
});

for (const [name, change] of [
  ['production', { NODE_ENV: 'production' }],
  ['another database', { SHENERIO_DATABASE_NAME: 'shenerio_production' }],
  ['a URI naming another database', { MONGODB_URI: 'mongodb+srv://u:p@cluster0.example.mongodb.net/shenerio_production' }],
  ['a non-Atlas URI', { MONGODB_URI: 'mongodb://127.0.0.1:27017/shenerio_staging' }],
  ['a short gateway secret without a local proxy', { EDGE_PROXY_SECRET: 'short' }],
  ['mismatched origins', { API_PUBLIC_URL: 'https://api.shenerio-london.pages.dev' }],
  ['a plain-HTTP origin', { FRONTEND_ORIGIN: 'http://shenerio-london.pages.dev' }],
  ['live checkout approval', { STRIPE_LIVE_CHECKOUT_APPROVED: 'true' }],
  ['live refund approval', { STRIPE_LIVE_REFUNDS_APPROVED: 'true' }],
  ['local owner sign-in', { LOCAL_OWNER_PASSWORD_LOGIN: 'true' }],
  ['captured email', { OTP_MAIL_TRANSPORT: 'isolated-test' }],
  ['reused secrets', { OTP_SECRET: secret('a') }],
  ['a non-hex encryption key', { STRIPE_SETTINGS_ENCRYPTION_KEY: 'z'.repeat(64) }],
  ['header sessions', { SHENERIO_COOKIE_SESSIONS: 'false' }],
]) {
  test('hosted test mode refuses ' + name, () => {
    assert.throws(() => assertHostedTestConfiguration({ ...base(), ...change }));
  });
}

test('the isolated workspace stays closed when live payments are approved', () => {
  assert.equal(hostedTestWorkspace({ ...base(), STRIPE_LIVE_CHECKOUT_APPROVED: 'true' }), false);
});
