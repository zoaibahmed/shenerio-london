// Checks a deployed SHENERIO test store from outside the server.
// Usage: SHENERIO_TEST_USER=... SHENERIO_TEST_PASSWORD=... node deploy/vps/smoke-test-store.mjs https://test.your-domain.com
import assert from 'node:assert/strict';

const site = new URL(process.argv[2] ?? '');
assert.equal(site.protocol, 'https:', 'Use the HTTPS origin, e.g. https://test.your-domain.com');
const user = process.env.SHENERIO_TEST_USER, password = process.env.SHENERIO_TEST_PASSWORD;
assert.ok(user && password, 'Set SHENERIO_TEST_USER and SHENERIO_TEST_PASSWORD (the site-access login).');
const auth = { authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64') };

const get = (path, headers = {}) => fetch(new URL(path, site), { headers, redirect: 'manual', signal: AbortSignal.timeout(20000) });
const results = [];
async function check(name, fn) {
  try { await fn(); results.push('PASS ' + name); }
  catch (error) { results.push('FAIL ' + name + ': ' + error.message); process.exitCode = 1; }
}
async function json(response, status) {
  assert.equal(response.status, status, 'status ' + response.status);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/i, 'not JSON (' + response.headers.get('content-type') + ')');
  return response.json();
}

await check('storefront requires the site-access login', async () => assert.equal((await get('/')).status, 401));
await check('storefront loads for testers with HTTPS security headers', async () => {
  const home = await get('/', auth);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /<title[^>]*>[^<]*SHENERIO/i);
  assert.ok(home.headers.get('strict-transport-security'), 'missing HSTS');
});
await check('health is the real API (JSON), database connected, hosted test store', async () => {
  const health = await json(await get('/api/v1/health'), 200);
  assert.equal(health.database, 'connected');
  assert.equal(health.hostedTest, true);
  assert.equal(health.clientReview, false);
});
await check('products load from the database', async () => {
  const products = await json(await get('/api/v1/products', auth), 200);
  assert.ok(products.total >= 1, 'no products');
});
await check('account route is protected', async () => { await json(await get('/api/v1/users/me', auth), 401); });
await check('Admin Stripe settings are protected', async () => { await json(await get('/api/v1/admin/stripe/test', auth), 401); });
await check('live card checkout is closed in both markets', async () => {
  for (const market of ['GB', 'BD']) {
    const options = await json(await get('/api/v1/checkout/options?country=' + market, auth), 200);
    assert.equal(options.liveCardAvailable, false, market + ' exposes live card checkout');
  }
});
await check('Stripe test webhook is reachable without the site login and rejects unsigned events', async () => {
  const response = await fetch(new URL('/api/v1/payment-events/GB/stripe/test', site), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(20000),
  });
  // The API answers an unsigned event with a JSON 401; the site login would answer with a Basic challenge.
  assert.doesNotMatch(response.headers.get('www-authenticate') ?? '', /basic/i, 'blocked by the site login');
  assert.equal(response.status, 401, 'unsigned event was not rejected (' + response.status + ')');
  assert.match(response.headers.get('content-type') ?? '', /application\/json/i, 'not answered by the API');
});
await check('unknown API paths return JSON 404, not the storefront page', async () => {
  const response = await get('/api/v1/does-not-exist', auth);
  assert.equal(response.status, 404);
  assert.doesNotMatch(await response.text(), /<!doctype html/i);
});

console.log(results.join('\n'));
