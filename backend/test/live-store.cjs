// The live store from set-up to refund: settings file, clean database, owner set-up, a card order, delivery and a refund.
// Runs the real API in production mode on a disposable local MongoDB. Stripe and the mail server are stand-ins; no keys, emails or money are used.
// MONGODB_URI=mongodb://127.0.0.1:PORT/?replicaSet=... node test/live-store.cjs
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { parseEnv } = require('node:util');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const bcrypt = require('bcrypt');
const nodemailer = require('nodemailer');
const Stripe = require('stripe');
const { liveEnvironment } = require('../scripts/make-live-env.cjs');
const { prepareLiveStore } = require('../scripts/prepare-live-store.cjs');
const { setPasswordOnlyAdmin } = require('../scripts/set-password-only-admin.cjs');

const uri = process.env.MONGODB_URI, port = 4177, origin = 'https://store.shenerio-fixture.com', email = 'owner@shenerio-fixture.com';
const base = 'http://127.0.0.1:' + port + '/api/v1/';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run() {
  assert.match(uri ?? '', /^mongodb:\/\/127\.0\.0\.1:\d+\//, 'a disposable local MongoDB is required');
  const secret = () => randomBytes(32).toString('hex');
  const testEnv = ['NODE_ENV=staging', 'PORT=' + port, 'FRONTEND_ORIGIN=' + origin, 'MONGODB_URI=mongodb+srv://user:pass@cluster0.shenerio-fixture.com/shenerio_staging?retryWrites=true',
    'JWT_SECRET=' + secret(), 'STRIPE_SETTINGS_ENCRYPTION_KEY=' + secret(), 'QA_DATASET=true', 'SMTP_HOST=mail.shenerio-fixture.com', 'SMTP_PORT=587', 'SMTP_SECURE=false',
    'SMTP_USER=orders@shenerio-fixture.com', 'SMTP_APP_PASSWORD=ab cd ef', 'SMTP_FROM_NAME="SHENERIO London"', 'AUTH_RATE_LIMIT_MAX=500', 'RATE_LIMIT_MAX=2000'].join('\n');
  const live = parseEnv(liveEnvironment(testEnv, 'live-release-001'));
  assert.equal(live.MONGODB_URI, 'mongodb+srv://user:pass@cluster0.shenerio-fixture.com/shenerio_production?retryWrites=true');
  assert.equal(live.SMTP_APP_PASSWORD, 'ab cd ef');
  assert.ok(![live.JWT_SECRET, live.STRIPE_SETTINGS_ENCRYPTION_KEY].some(value => testEnv.includes(value)), 'live secrets are new');
  assert.equal(live.QA_DATASET, undefined);

  const mongo = await MongoClient.connect(uri), from = 'live_source_' + randomUUID().slice(0, 8);
  const source = mongo.db(from), db = mongo.db('shenerio_production');
  const password = 'Live store check ' + randomUUID().slice(0, 8);
  let app;
  try {
    // The test database as the owner left it, with a test order and test stock that must not carry over.
    await db.dropDatabase();
    const serum = new ObjectId(), cream = new ObjectId();
    await source.collection('users').insertMany([{ email, name: 'Owner', role: 'SUPER_ADMIN', password: await bcrypt.hash(password, 12), createdAt: new Date() },
      { email: 'tester@shenerio-fixture.com', role: 'CUSTOMER' }]);
    await source.collection('products').insertMany([[serum, 'lumiclear-target-serum', 'Serum', 2490], [cream, 'lumiclear-radiance-cream', 'Cream', 2990]].map(([_id, slug, name, pricePence]) =>
      ({ _id, slug, name, sku: 'SKU-' + name, pricePence, image: 'https://old-domain.com/api/v1/uploads/serum.jpeg', createdAt: new Date(), status: 'published', stock: 50, reserved: 3 })));
    await source.collection('orders').insertOne({ reference: 'TEST-1', sandbox: true });
    await source.collection('promotions').insertOne({ code: 'TEST100', status: 'approved' });
    await source.collection('market_settings').insertOne({ _id: 'GB', sandbox: true, delivery: { name: 'UK standard', rate: 295, estimate: '2-3 working days', courier: 'Royal Mail' }, policyRevision: 4 });
    await source.collection('commerce_settings').insertOne({ _id: 'operations-business', revision: 1, value: { address: '1 Test Street, London', supportEmail: 'help@shenerio-fixture.com', supportPhone: '+44 20 7946 0000' } });
    await source.collection('store_policies').insertMany(['terms', 'privacy', 'returns'].map(_id => ({ _id, body: _id, revision: 1, publishedAt: new Date() })));
    const copied = await prepareLiveStore(mongo, { from, website: origin });
    const moved = await mongo.db('shenerio_production').collection('products').findOne({ _id: serum });
    assert.equal(moved.image, origin + '/api/v1/uploads/serum.jpeg');
    assert.ok(moved.createdAt instanceof Date, 'dates and IDs are copied unchanged');
    assert.deepEqual([copied.users, copied.products, await db.collection('orders').countDocuments(), await db.collection('promotions').countDocuments()], [1, 2, 0, 0]);
    assert.equal(await db.collection('products').countDocuments({ $or: [{ stock: { $ne: 0 } }, { reserved: { $ne: 0 } }] }), 0);
    await assert.rejects(prepareLiveStore(mongo, { from }), /already has records/);

    // Start the real API in production mode; only the database address, mail server and Stripe are replaced.
    process.chdir(mkdtempSync(join(tmpdir(), 'shenerio-live-')));
    for (const key of Object.keys(process.env)) if (/^(QA_|STRIPE_|SHENERIO_|ORDER_|OTP_|SMTP_|ENABLE_|LOCAL_|EDGE_|SSLCOMMERZ_)/.test(key)) delete process.env[key];
    Object.assign(process.env, live, { MONGODB_URI: uri });
    const configuration = require('../dist/production-configuration.js');
    configuration.assertProductionConfiguration = configuration.assertProductionRelease = () => {};
    const mails = [];
    nodemailer.createTransport = () => ({ sendMail: async message => { mails.push(message); return { accepted: [message.to].flat(), messageId: randomUUID() }; }, verify: async () => true, close() {} });
    const { StripeSettings } = require('../dist/commerce/stripe-settings.service.js');
    const account = { id: 'acct_WrongAccount1', name: 'Another business' }, sessions = new Map(), refunds = new Map(), events = new Map();
    const signing = 'whsec_' + randomBytes(16).toString('hex');
    async function notify(type, object, status = 200) {
      const event = { id: 'evt_' + randomUUID().replaceAll('-', ''), type, livemode: true, created: Math.floor(Date.now() / 1000), data: { object } };
      events.set(event.id, event);
      const body = JSON.stringify(event);
      const response = await fetch(base + 'payment-events/GB/stripe', { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https',
        'stripe-signature': Stripe.webhooks.generateTestHeaderString({ payload: body, secret: signing }) } });
      assert.equal(response.status, status, type + ': ' + await response.text());
    }
    StripeSettings.prototype.client = () => ({
      accounts: { retrieveCurrent: async () => ({ id: account.id, country: 'GB', charges_enabled: true, payouts_enabled: true, details_submitted: true, business_profile: { name: account.name } }) },
      events: { retrieve: async id => events.get(id) },
      checkout: { sessions: {
        create: async input => { const id = 'cs_live_' + randomBytes(12).toString('hex'); const row = { id, livemode: true, url: 'https://checkout.stripe.com/c/pay/' + id, mode: 'payment', currency: 'gbp', payment_status: 'unpaid', payment_intent: null,
          client_reference_id: input.client_reference_id ?? null, amount_total: input.line_items[0].price_data.unit_amount, metadata: {} }; sessions.set(id, row); return row; },
        retrieve: async id => sessions.get(id), expire: async id => { await notify('checkout.session.expired', sessions.get(id)); return sessions.get(id); } } },
      refunds: { create: async input => { const row = { id: 're_' + randomBytes(8).toString('hex'), status: 'pending', currency: 'gbp', amount: input.amount, metadata: input.metadata, payment_intent: input.payment_intent }; refunds.set(row.id, row); return row; }, retrieve: async id => refunds.get(id) },
    });
    const { NestFactory } = require('@nestjs/core'), create = NestFactory.create.bind(NestFactory);
    NestFactory.create = async (...input) => (app = await create(...input));
    require('@nestjs/common').Logger.overrideLogger(['error', 'warn']);
    require('../dist/main.js');
    for (let i = 0; i < 100 && !await fetch(base + 'health').then(r => r.ok, () => false); i++) await wait(200);

    let cookie;
    async function call(path, method = 'GET', body, { cart, status, guest } = {}) {
      const response = await fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https', origin,
        ...(cookie && !guest ? { cookie } : {}), ...(cart ? { 'x-cart-token': cart } : {}) } });
      const set = response.headers.getSetCookie().find(value => value.startsWith('__Host-'));
      if (set && !guest) cookie = set.split(';')[0];
      const result = await response.json();
      assert.equal(response.status, status ?? (method === 'POST' ? 201 : 200), method + ' ' + path + ': ' + JSON.stringify(result));
      return result;
    }
    const code = () => (mails.at(-1).text.match(/\b(\d{6})\b/) ?? [])[1];
    const live_ = 'admin/stripe/live';

    // Nothing can be bought yet, and test payments do not exist on the live store.
    let options = await call('checkout/options?country=GB');
    assert.deepEqual([options.sandbox, options.sandboxCard, options.stripeTestAvailable, options.liveCardAvailable], [false, false, false, false]);

    const login = await call('auth/login', 'POST', { email, password });
    await call('auth/otp/verify', 'POST', { challengeId: login.challengeId, code: code() });
    let status = await call(live_);

    // One chosen owner may sign in without a code. Everyone else still needs one, and removing the setting ends the session.
    const ownerCookie = cookie, quick = 'quick@shenerio-fixture.com';
    await assert.rejects(setPasswordOnlyAdmin(db, quick, 'plain'), /hash/);
    assert.equal(await setPasswordOnlyAdmin(db, quick, await bcrypt.hash(password, 12)), 'created');
    assert.ok((await call('auth/login', 'POST', { email: quick, password })).challengeId, 'a code is needed until the setting is added');
    process.env.OWNER_PASSWORD_ONLY_EMAIL = quick;
    await call('auth/login', 'POST', { email: quick, password: password + 'x' }, { status: 401 });
    cookie = undefined;
    assert.deepEqual(await call('auth/login', 'POST', { email: quick, password }), { signed_in: true, expires_in: 43200 });
    await call(live_);
    const quickCookie = cookie, check = await call('admin/markets/GB/launch-control', 'POST', { action: 'sendEmail', password });
    assert.equal(check.recipient, process.env.ORDER_MAIL_FROM);
    assert.equal(mails.at(-1).to, process.env.ORDER_MAIL_FROM);
    await db.collection('launch_mail_verification').deleteMany({});
    await db.collection('otp_controls').updateMany({}, { $set: { nextAllowedAt: new Date(0), requests: 0 } }); // skip the one-minute wait between codes
    assert.ok((await call('auth/login', 'POST', { email, password })).challengeId, 'other owners still need a code');
    delete process.env.OWNER_PASSWORD_ONLY_EMAIL;
    cookie = quickCookie;
    await call(live_, 'GET', undefined, { status: 401 });
    cookie = ownerCookie;
    status = await call(live_);
    assert.deepEqual([status.allowed, status.saved, status.canEnable, status.webhookUrl], [true, false, false, origin + '/api/v1/payment-events/GB/stripe']);

    // Live keys: test keys are refused, and saved keys never come back.
    const keys = { apiKey: 'sk_live_' + randomBytes(16).toString('hex'), signingSecret: signing, publishableKey: 'pk_live_' + randomBytes(16).toString('hex'), password };
    await call(live_, 'POST', { ...keys, apiKey: keys.apiKey.replace('live', 'test') }, { status: 400 });
    status = await call(live_, 'POST', keys);
    assert.ok(![keys.apiKey, signing, keys.publishableKey].some(value => JSON.stringify(status).includes(value)));
    const saved = JSON.stringify(await db.collection('stripe_credentials').findOne({ _id: 'live' }));
    assert.ok(![keys.apiKey, signing].some(value => saved.includes(value)), 'keys are encrypted');

    // The owner sees the account name. Keys from the wrong account can be replaced before confirming.
    status = await call(live_ + '/check', 'POST');
    assert.deepEqual([status.account.displayName, status.accountConfirmed], ['Another business', false]);
    await call(live_ + '/request-update', 'POST', {}, { status: 400 });
    account.id = 'acct_SHENERIOlive99'; account.name = 'SHENERIO';
    await call(live_, 'POST', keys);
    status = await call(live_ + '/check', 'POST');
    await call(live_ + '/confirm-account', 'POST', { reference: 'ount99', password }, { status: 409 });
    status = await call(live_ + '/confirm-account', 'POST', { reference: status.accountReference, password });
    assert.equal(status.accountConfirmed, true);
    status = await call(live_ + '/request-update', 'POST', {});
    assert.ok(status.webhookVerifiedAt, 'an unpaid Stripe page proves payment updates arrive');

    // The checklist: order emails, VAT and stock are still missing, so card payments cannot be turned on.
    const missing = value => Object.entries(value.launchChecks).filter(([, ready]) => !ready).map(([key]) => key).sort();
    assert.deepEqual(missing(status), ['notifications', 'stock', 'tax']);
    await call(live_ + '/connection', 'POST', { action: 'enable', password }, { status: 403 });
    await call('admin/markets/GB/launch-control', 'POST', { action: 'sendEmail', password });
    await call('admin/markets/GB/launch-control', 'POST', { action: 'verifyEmail', code: code(), password });
    const revision = async () => (await db.collection('market_settings').findOne({ _id: 'GB' })).policyRevision;
    await call('admin/markets/GB/settings/draft', 'PATCH', { sandbox: false, reason: 'VAT', policyRevision: await revision(), taxDraft: { rateBasisPoints: 0, treatment: 'inclusive', notes: '' } });
    await call('admin/markets/GB/tax/approve', 'POST', { policyRevision: await revision(), reference: 'Not VAT registered', ownerPassword: password });
    for (const productId of [serum, cream]) await call('admin/markets/GB/receipts', 'POST', { productId: String(productId), expiry: '2029-05-14', received: 10, verified: 10, damaged: 0 });
    status = await call(live_);
    assert.deepEqual([missing(status), status.canEnable, status.checkoutEnabled], [[], true, false]);

    // The owner turns cards on. A new release or restart must not turn them off again.
    status = await call(live_ + '/connection', 'POST', { action: 'enable', password });
    assert.equal(status.checkoutEnabled, true);
    process.env.SHENERIO_RELEASE_ID = 'live-release-002';
    options = await call('checkout/options?country=GB');
    assert.deepEqual([options.liveCardAvailable, options.sandbox, options.provider], [true, false, 'stripe']);

    // A customer pays by card.
    const guest = { guest: true }, cart = (await call('carts', 'POST', {}, guest)).token;
    await call('cart/items?country=GB', 'POST', { productId: String(serum), qty: 2, mode: 'add' }, { cart, guest: true });
    const quote = await call('checkout/quote', 'POST', { country: 'GB', postalCode: 'SW1A 1AA', paymentMethod: 'card' }, { cart, guest: true });
    assert.deepEqual([quote.totalPence, quote.sandbox, quote.deliveryMethods[0].name, quote.canPlace], [2490 * 2 + 295, false, 'UK standard', true]);
    const request = { email: 'customer@shenerio-fixture.com', country: 'GB', idempotencyKey: randomUUID(), shippingMethod: quote.shippingMethod, expectedTotalPence: quote.totalPence,
      deliveryAddress: { name: 'Customer', line1: '1 High Street', city: 'London', postalCode: 'SW1A 1AA', country: 'GB', phone: '+44 7700 900123' }, acknowledgedTerms: options.termsRevision };
    await call('checkout', 'POST', { ...request, paymentMethod: 'sandbox', paymentToken: 'sandbox_success' }, { cart, guest: true, status: 403 });
    const order = await call('checkout', 'POST', { ...request, paymentMethod: 'card' }, { cart, guest: true });
    assert.match(order.redirectUrl, /^https:\/\/checkout\.stripe\.com\//);
    assert.deepEqual([order.sandbox, order.reference.startsWith('SH-')], [false, true]);
    const find = () => db.collection('orders').findOne({ reference: order.reference });
    let row = await find();
    assert.equal(row.paymentStatus, 'pending');
    const session = sessions.get(row.payment.providerReference);
    Object.assign(session, { payment_status: 'paid', payment_intent: 'pi_live_fixture' });
    await notify('checkout.session.completed', session);
    row = await find();
    assert.deepEqual([row.paymentStatus, row.sandbox], ['paid', false]);

    // Pack it, deliver it, then refund one item.
    const path = 'admin/markets/GB/orders/' + row._id;
    await call(path + '/packing', 'POST', { action: 'start' });
    const picking = await call(path + '/picking');
    await call(path + '/packing', 'POST', { action: 'confirm', items: picking.items.map(item => ({ lotId: item.lotId, quantity: item.qty })) });
    const couriers = (await call('admin/markets/GB/dispatch?id=' + row._id)).couriers.map(item => item.id);
    assert.deepEqual(couriers, ['self', 'market-courier']);
    await call(path + '/shipment', 'POST', { action: 'book', serviceId: quote.shippingMethod, courierId: 'market-courier', trackingReference: 'RM123456785GB' });
    await call(path, 'PATCH', { status: 'dispatched', deliveryEvidence: 'Dropped off' });
    await call(path, 'PATCH', { status: 'delivered', deliveryState: 'delivered', deliveryEvidence: 'Royal Mail tracking' });
    await call('guest-orders/requests', 'POST', { reference: order.reference, accessCode: order.guestAccessCode, request: { type: 'return', productId: String(serum), quantity: 1, reason: 'Changed my mind' } }, guest);
    const step = await call('auth/verify-access', 'POST', { password });
    if (!step.sensitiveUntil) await call('auth/otp/verify', 'POST', { challengeId: step.challengeId, code: code() });
    const caseRow = () => db.collection('order_returns').findOne({ orderId: String(row._id) }), id = (await caseRow())._id;
    for (const extra of [{ action: 'authorise' }, { action: 'receive' }, { action: 'inspect', disposition: 'quarantine' }, { action: 'approveRefund', amountPence: 2490 }])
      await call('admin/markets/GB/returns/' + id + '/action', 'POST', { reason: 'Live check', ...extra });
    await call('admin/markets/GB/returns/' + id + '/submit-refund', 'POST', { password });
    const refund = refunds.get((await caseRow()).providerRefundReference);
    assert.equal(refund.amount, 2490);
    await notify('refund.updated', { ...refund, status: 'succeeded' });
    assert.equal((await caseRow()).status, 'settled');
    assert.equal((await find()).refundedPence, 2490);

    // Customer emails were queued for this real order, and the owner can stop new card payments at any time.
    const queued = await db.collection('order_notification_jobs').distinct('event', { orderId: String(row._id) });
    assert.ok(queued.includes('paymentConfirmed'), 'payment email queued: ' + queued);
    await db.collection('owner_confirmation_attempts').deleteMany({}); // this test confirms far more often than an owner would
    await call(live_ + '/connection', 'POST', { action: 'pause', password });
    assert.equal((await call('checkout/options?country=GB')).liveCardAvailable, false);
    console.log('PASS live store: settings file, clean database, live keys, account confirmation, payment updates, checklist, card order, delivery, refund, turning cards off. Stripe and email were stand-ins.');
  } finally {
    await app?.close();
    await source.dropDatabase();
    await db.dropDatabase();
    await mongo.close();
  }
}
run().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
