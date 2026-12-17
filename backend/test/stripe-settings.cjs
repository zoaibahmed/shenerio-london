const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { randomUUID } = require('node:crypto');
const { MongoClient } = require('mongoose').mongo;
const Stripe = require('stripe');
const { StripeSettings } = require('../dist/commerce/stripe-settings.service.js');

const base = 'http://localhost:4084/api/v1';
const uri = 'mongodb://127.0.0.1:27131/shenario?replicaSet=phase3qa';

async function main() {
  assert.equal((await fetch(base + '/health').then(r => r.json())).isolatedTest, true);
  const { owner, password, bdFinance } = JSON.parse(await readFile(resolve(__dirname, '../../tmp/stage3-browser-fixture.json')));
  const mongo = await MongoClient.connect(uri);
  const db = mongo.db('shenario');
  const credentials = db.collection('stripe_credentials');
  const suffix = randomUUID().replaceAll('-', '');
  const apiKey = 'sk_test_' + suffix;
  const signingSecret = 'whsec_' + suffix;
  const replacement = { apiKey: 'rk_test_' + suffix, signingSecret: 'whsec_' + suffix + 'rotated', password };
  const original = { apiKey, signingSecret, password };
  const fakeLive = { apiKey: 'sk_live_' + suffix, signingSecret, password };
  const secretValues = [apiKey, signingSecret, replacement.apiKey, replacement.signingSecret, fakeLive.apiKey, password];
  const withoutSecrets = value => {
    const json = JSON.stringify(value);
    assert.ok(!secretValues.some(secret => json.includes(secret)), 'Stored record or API response contained secret text');
  };
  const versions = [];
  const sdk = new Stripe(apiKey);
  async function call(route, method = 'GET', body, status = 200, token = owner, headers = {}) {
    const reply = await fetch(base + route, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const value = await reply.json();
    assert.equal(reply.status, status, method + ' ' + route);
    withoutSecrets(value);
    return value;
  }
  const send = (body, secret, expected = 200, route = '/payment-events/GB/stripe/test', timestamp) => call(
    route, 'POST', body, expected, null, { 'stripe-signature': sdk.webhooks.generateTestHeaderString({ payload: body, secret, timestamp }) },
  );
  const event = JSON.stringify({ id: 'evt_qa_' + suffix, type: 'checkout.session.completed', livemode: false, data: { object: {} } });

  try {
    assert.equal(await credentials.countDocuments({}), 0, 'Use an isolated database without saved Stripe keys.');
    await call('/admin/stripe/test', 'GET', undefined, 401, null);
    await call('/admin/stripe/test', 'POST', original, 403, bdFinance);
    await call('/admin/stripe/test', 'POST', { ...original, password: 'wrong' }, 403);
    await call('/admin/stripe/test', 'POST', fakeLive, 400);
    await call('/admin/stripe/live', 'POST', fakeLive, 403);
    const locked = new StripeSettings({ collection: name => db.collection(name) });
    assert.equal((await locked.status('test')).storageReady, false);
    await assert.rejects(locked.save('test', apiKey, signingSecret, 'isolated-qa'), { status: 503 });
    assert.equal(await credentials.countDocuments({}), 0);

    await call('/admin/stripe/test', 'POST', original, 201);
    const document = await credentials.findOne({ _id: 'test' });
    versions.push(document.version);
    withoutSecrets(document);
    assert.ok(document.apiKey.tag && document.signingSecret.tag);
    assert.notEqual(document.apiKey.iv, document.signingSecret.iv);
    await call('/payment-events/GB/stripe/test', 'POST', event, 401, null);
    await send(event, signingSecret + 'invalid', 401);
    await send(event.replace('"livemode":false', '"livemode":true'), signingSecret, 401);
    await send(event, signingSecret, 401, '/payment-events/GB/stripe/test', Math.floor(Date.now() / 1000) - 600);
    await send(event, signingSecret, 401, '/payment-events/GB/stripe');
    await send(event, signingSecret);
    assert.ok((await call('/admin/stripe/test')).webhookVerifiedAt);

    await call('/admin/stripe/test', 'POST', replacement, 201);
    const rotated = await credentials.findOne({ _id: 'test' });
    versions.push(rotated.version);
    withoutSecrets(rotated);
    await send(event, signingSecret);
    assert.equal((await call('/admin/stripe/test')).webhookVerifiedAt, undefined);
    await send(event, replacement.signingSecret);
    assert.ok((await call('/admin/stripe/test')).webhookVerifiedAt);
    await call('/admin/stripe/test/connection', 'POST', { action: 'disconnect', password }, 201);
    const revoked = await credentials.findOne({ _id: 'test' });
    assert.equal(revoked.apiKey, undefined);
    assert.ok(revoked.revokedAt);
    await send(event, signingSecret, 401);
    assert.equal((await call('/checkout/options?country=GB')).liveCardAvailable, false);
    assert.equal((await call('/admin/markets/GB/launch-readiness')).liveCheckout, false);
    assert.equal((await call('/admin/stripe/live')).checkoutEnabled, false);
    console.log('PASS Stripe owner access, encryption lockout and storage, write-only credentials, signature checks, rotation, revocation and live safeguards. No real Stripe account was contacted.');
  } finally {
    await credentials.deleteMany({ version: { $in: versions } });
    await mongo.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
