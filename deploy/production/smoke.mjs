import assert from 'node:assert/strict';

async function run() {
  const site = new URL(process.argv[2] ?? '');
  assert.equal(site.protocol, 'https:', 'Use the approved HTTPS origin');
  assert.ok(!site.username && !site.password && site.pathname === '/' && !site.search && !site.hash, 'Provide the origin without credentials, query, or paths');

  function request(path) {
    return fetch(new URL(path, site), { redirect: 'error', signal: AbortSignal.timeout(10000) });
  }

  async function json(path, status = 200) {
    const result = await request(path);
    assert.equal(result.status, status, path + ' returned an unexpected status');
    assert.match(result.headers.get('content-type') ?? '', /application\/json/i, path + ' did not return JSON');
    return result.json();
  }

  const home = await request('/');
  assert.equal(home.status, 200, 'The storefront did not return HTTP 200');
  assert.match(await home.text(), /<title[^>]*>[^<]*SHENERIO/i, 'The storefront title did not identify SHENERIO');
  const health = await json('/api/v1/health');
  assert.equal(health.database, 'connected', 'The production API database is not available');
  assert.equal(health.isolatedTest, false, 'The API reports an isolated test environment');
  assert.equal(health.clientReview, false, 'The API reports a private review environment');
  assert.ok(home.headers.get('strict-transport-security'), 'The storefront did not advertise HSTS');
  await json('/api/v1/users/me', 401);
  for (const market of ['GB', 'BD']) {
    const options = await json('/api/v1/checkout/options?country=' + market);
    assert.equal(options.liveCardAvailable, false, market + ' card checkout must be closed before operational sign-off');
    assert.equal(options.sandbox, false, market + ' exposed sandbox checkout');
    assert.notEqual(options.cashOnDelivery?.enabled, true, market + ' exposed COD before operational sign-off');
  }
  console.log('PASS HTTPS storefront, production API and database, protected account route, and closed checkout in both markets.');
}

run().catch(error => {
  console.error('Pre-launch check failed. ' + error.message);
  process.exitCode = 1;
});
