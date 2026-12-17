require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { Module, Logger } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { ConfigModule } = require('@nestjs/config');
const { MongooseModule, getConnectionToken } = require('@nestjs/mongoose');
const { Types } = require('mongoose');
const { CommerceModule } = require('../dist/commerce/commerce.module');
const { AuthModule } = require('../dist/auth/auth.module');
const { UsersModule } = require('../dist/users/users.module');
const { Sslcommerz, sslcommerzTest } = require('../dist/commerce/sslcommerz.service');

async function run() {
  const uri = process.env.MONGODB_URI;
  assert.match(uri ?? '', /^mongodb:\/\/127\.0\.0\.1:\d+\//);
  assert.equal(process.env.QA_DATASET, 'true');
  const dbName = 'ssl_http_' + randomUUID().replaceAll('-', '');
  Object.assign(process.env, {
    NODE_ENV: 'development', SHENERIO_CLIENT_REVIEW: 'false', ENABLE_SANDBOX_CHECKOUT: 'true',
    FRONTEND_ORIGIN: 'http://localhost:3300', STRIPE_TEST_CHECKOUT_ENABLED: 'false',
    JWT_SECRET: randomBytes(32).toString('hex'), OTP_SECRET: randomBytes(32).toString('hex'),
    GUEST_ORDER_SECRET: randomBytes(32).toString('hex'), STRIPE_SETTINGS_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    ORDER_MAIL_TEST_CAPTURE: 'false', ORDER_MAIL_ENABLED: 'false',
  });
  class CheckoutRehearsalModule {}
  Module({ imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
    MongooseModule.forRoot(uri, { dbName }), AuthModule, UsersModule, CommerceModule,
  ] })(CheckoutRehearsalModule);
  Logger.overrideLogger(false);
  const app = await NestFactory.create(CheckoutRehearsalModule, { rawBody: true, logger: false, abortOnError: false });
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  process.env.API_PUBLIC_URL = origin;
  const originalFetch = global.fetch;
  const db = app.get(getConnectionToken());
  const gateway = app.get(Sslcommerz);
  let providerRequest;
  let hostedRequests = 0;
  global.fetch = async (url, init) => {
    assert.equal(new URL(url).origin, 'https://sandbox.sslcommerz.com');
    if (new URL(url).pathname === '/gwprocess/v4/api.php') {
      hostedRequests++;
      providerRequest = init.body;
      return Response.json({ status: 'SUCCESS', sessionkey: 'test-ssl-session', GatewayPageURL: 'https://sandbox.sslcommerz.com/test-checkout' });
    }
    const parsed = new URL(url);
    return Response.json({ status: 'VALID', val_id: parsed.searchParams.get('val_id'), tran_id: providerRequest.get('tran_id'),
      currency: 'BDT', risk_level: '0', amount: providerRequest.get('total_amount'), bank_tran_id: 'test-bank-reference' });
  };
  async function request(path, data, token, status = 200) {
    const result = await originalFetch(origin + '/api/v1/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'x-cart-token': token } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    const body = await result.json();
    assert.equal(result.status, status, path + ' ' + (body.message ?? ''));
    return body;
  }
  try {
    await gateway.save('test', { storeId: 'sandbox-fixture', storePassword: 'fixture-' + randomUUID() }, 'qa-owner');
    const id = new Types.ObjectId();
    const warehouse = 'QA-DHAKA';
    await db.collection('products').insertOne({
      _id: id, sku: 'QA-ONLY', slug: 'bd-sandbox-integration-fixture', name: 'Isolated test item', status: 'published', weightGrams: 100,
    });
    await db.collection('market_products').insertOne({ marketCode: 'BD', productId: String(id), price: 90000 });
    await db.collection('market_warehouses').insertOne({ marketCode: 'BD', code: warehouse, name: 'Isolated warehouse', active: true });
    await db.collection('market_stock_lots').insertOne({
      marketCode: 'BD', warehouseId: warehouse, productId: String(id), verified: 4, reserved: 0, dispatched: 0,
      batch: 'QA-ONLY', expiresAt: new Date(Date.now() + 86400000),
    });
    await db.collection('market_settings').insertOne({
      _id: 'BD', sandbox: true, deliveryPolicy: {
        couriers: [{ id: 'qa', name: 'Isolated carrier', active: true }],
        services: [{ id: 'qa-delivery', warehouseId: warehouse, courierId: 'qa', active: true,
          rate: 2500, prefixes: ['12'], name: 'Isolated delivery' }],
      },
    });
    assert.equal((await request('checkout/options?country=BD')).sslcommerzTestAvailable, true);
    assert.equal((await request('checkout/options?country=GB')).sslcommerzTestAvailable, false);
    assert.equal((await request('checkout/options?country=BD')).liveCardAvailable, false);
    const cart = (await request('carts', {}, undefined, 201)).token;
    await request('cart/items?country=BD', { productId: String(id), qty: 1 }, cart, 201);
    const quote = await request('checkout/quote', { country: 'BD', postalCode: '1200', paymentMethod: sslcommerzTest }, cart, 201);
    assert.equal(quote.totalPence, 92500);
    assert.equal(quote.canPlace, true);
    const form = {
      email: 'buyer@example.invalid', country: 'BD', paymentMethod: sslcommerzTest, expectedTotalPence: quote.totalPence,
      shippingMethod: quote.shippingMethod, idempotencyKey: randomUUID(),
      deliveryAddress: { name: 'Isolated Buyer', phone: '+8801712345678', line1: 'Test address', city: 'Dhaka', postalCode: '1200', country: 'BD' },
    };
    const receipt = await request('checkout', form, cart, 201);
    assert.ok(receipt.guestAccessCode);
    assert.equal(receipt.sandbox, true);
    assert.equal(receipt.paymentStatus, 'pending');
    assert.equal(receipt.redirectUrl, 'https://sandbox.sslcommerz.com/test-checkout');
    assert.equal(providerRequest.get('total_amount'), '925.00');
    const again = await request('checkout', form, cart, 201);
    assert.equal(again.reference, receipt.reference);
    assert.equal(hostedRequests, 1);
    const fields = new URLSearchParams({ tran_id: receipt.reference, val_id: 'test-ssl-ipn' });
    const preview = await originalFetch(providerRequest.get('success_url'), { method: 'POST', body: fields, redirect: 'manual' });
    assert.equal(preview.status, 303);
    assert.equal((await request('guest-orders/access', { reference: receipt.reference, accessCode: receipt.guestAccessCode })).paymentStatus, 'pending');
    const ipn = await originalFetch(providerRequest.get('ipn_url'), { method: 'POST', body: fields });
    assert.equal(ipn.status, 200);
    const tracked = await request('guest-orders/access', { reference: receipt.reference, accessCode: receipt.guestAccessCode });
    assert.equal(tracked.paymentStatus, 'paid');
    assert.equal(tracked.currency, 'BDT');
    const stock = await db.collection('market_stock_lots').findOne({ batch: 'QA-ONLY' });
    assert.deepEqual([stock.verified, stock.reserved, stock.dispatched], [4, 1, 0]);
    assert.equal((await request('cart?country=BD', undefined, cart)).lines.length, 0);
    console.log('PASS Bangladesh checkout HTTP routes, hosted return, verified form-encoded IPN, private tracking, bag clearing and stock hold. Gateway responses were simulated.');
  } finally {
    global.fetch = originalFetch;
    await db.dropDatabase();
    await app.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
