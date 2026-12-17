// End-to-end check of the simple stock flow: stock added without a warehouse is sellable at once
// and an order runs through payment, packing, dispatch, delivery, return and refund.
// Requires a disposable local replica set and a local isolated QA API (see verified-auth-helper.cjs).
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { MongoClient } = require('mongoose').mongo;
const bcrypt = require('bcrypt');
const auth = require('./verified-auth-helper.cjs');

const base = auth.base();
const uri = process.env.MONGODB_URI;
async function call(path, method = 'GET', body, token, cart, expected = 200) {
  await auth.prepare(path, body);
  const response = await fetch(base + '/' + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(cart ? { 'x-cart-token': cart } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await auth.finish(path, { status: response.status, body: await response.json() });
  assert.equal(result.status, expected, method + ' ' + path + ': ' + JSON.stringify(result.body));
  return result.body;
}
const post = (path, body, token, cart, status = 201) => call(path, 'POST', body, token, cart, status);
const patch = (path, body, token, status = 200) => call(path, 'PATCH', body, token, undefined, status);

async function run() {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/shenario\?/);
  assert.equal((await fetch(base + '/health').then(r => r.json())).isolatedTest, true);
  const connection = await MongoClient.connect(uri);
  const db = connection.db('shenario');
  const suffix = randomUUID().slice(0, 8);
  const password = 'Simple stock QA password ' + suffix;
  const email = 'simple-stock-owner-' + suffix + '@example.invalid';
  try {
    await db.collection('users').insertOne({ name: 'Simple stock QA owner', email, role: 'SUPER_ADMIN', password: await bcrypt.hash(password, 12) });
    const owner = (await post('auth/login', { email, password })).access_token;
    await post('admin/markets/initialize', { ownerPassword: password }, owner);

    // The built-in shop stock location exists in every market and cannot be edited.
    for (const code of ['GB', 'BD']) {
      const shop = await db.collection('market_warehouses').findOne({ marketCode: code, code: 'shop-stock' });
      assert.ok(shop?.builtIn && shop.active && shop.dispatchEnabled, 'built-in shop stock for ' + code);
    }
    await post('admin/markets/GB/warehouses', { code: 'shop-stock', name: 'Renamed', active: false, reason: 'QA' }, owner, undefined, 400);

    const catalog = await call('products?country=GB');
    const serum = catalog.items.find(p => p.slug === 'lumiclear-target-serum');
    assert.equal(serum.stock, 0);

    // 1. Add stock without choosing a warehouse: sellable straight away.
    await post('admin/markets/GB/receipts', { productId: serum._id, expiry: '2029-05-14', received: 10, verified: 10, damaged: 0 }, owner);
    const lot = await db.collection('market_stock_lots').findOne({ marketCode: 'GB', productId: serum._id });
    assert.equal(lot.warehouseId, 'shop-stock');
    assert.deepEqual([lot.received, lot.verified, lot.quarantined], [10, 10, 0]);
    assert.equal(lot.batch, 'STOCK-2029-05-14');
    assert.equal(await db.collection('inventory_events').countDocuments({ type: 'receipt_pending' }), 0, 'no stock left waiting for a warehouse');
    // Expired stock is still refused; the same receipt reference is idempotent.
    await post('admin/markets/GB/receipts', { productId: serum._id, expiry: '2000-01-01', received: 1, verified: 1, damaged: 0 }, owner, undefined, 400);
    const key = randomUUID();
    await post('admin/markets/GB/receipts', { productId: serum._id, expiry: '2029-05-14', received: 2, verified: 2, damaged: 0, receiptKey: key }, owner);
    await post('admin/markets/GB/receipts', { productId: serum._id, expiry: '2029-05-14', received: 2, verified: 2, damaged: 0, receiptKey: key }, owner);
    assert.equal((await db.collection('market_stock_lots').findOne({ _id: lot._id })).verified, 12);

    // 2. A delivery service and sandbox checkout for the UK.
    await patch('admin/markets/GB/settings', { ownerPassword: password, sandbox: true, delivery: { name: 'UK standard', rate: 295, estimate: '2-3 working days', courier: 'Royal Mail', trackingUrl: 'https://www.royalmail.com' }, reason: 'Simple stock QA' }, owner);
    assert.equal((await call('products/' + serum._id + '?country=GB')).stock, 12, 'website shows the new stock');

    // 3. Customer buys two units.
    const cart = (await post('carts', {})).token;
    await post('cart/items?country=GB', { productId: serum._id, qty: 2, mode: 'add' }, undefined, cart);
    const quote = await post('checkout/quote', { country: 'GB' }, undefined, cart);
    assert.equal(quote.totalPence, 2490 * 2 + 295);
    const order = await post('checkout', { email: 'guest-' + suffix + '@example.invalid', country: 'GB', idempotencyKey: randomUUID(),
      deliveryAddress: { name: 'QA guest', line1: '1 Test Street', city: 'London', postalCode: 'SW1A 1AA', country: 'GB', phone: '+44 7700 900123' },
      shippingMethod: quote.shippingMethod, paymentMethod: 'sandbox', paymentToken: 'sandbox_success', expectedTotalPence: quote.totalPence }, undefined, cart);
    const stored = await db.collection('orders').findOne({ reference: order.reference });
    assert.equal(stored.warehouseId, 'shop-stock');
    assert.equal((await db.collection('market_stock_lots').findOne({ _id: lot._id })).reserved, 2);
    assert.equal((await call('products/' + serum._id + '?country=GB')).stock, 10, 'held units leave the website count');

    // 4. Pack, dispatch and deliver from shop stock.
    const path = 'admin/markets/GB/orders/' + stored._id;
    await post(path + '/packing', { action: 'start' }, owner);
    const picking = await call(path + '/picking', 'GET', undefined, owner);
    assert.equal(picking.warehouse, 'Shop stock');
    await post(path + '/packing', { action: 'confirm', items: picking.items.map(item => ({ lotId: item.lotId, quantity: item.qty })) }, owner);
    await post(path + '/shipment', { action: 'book', serviceId: quote.shippingMethod, bookingReference: 'QA booking ' + suffix, trackingReference: 'QA' + suffix }, owner);
    await post(path + '/shipment', { action: 'pickup' }, owner);
    await patch(path, { status: 'dispatched', courierId: 'market-courier', warehouseId: 'shop-stock', trackingReference: 'QA' + suffix, deliveryEvidence: 'QA courier pickup' }, owner);
    const sent = await db.collection('market_stock_lots').findOne({ _id: lot._id });
    assert.deepEqual([sent.verified, sent.reserved, sent.dispatched], [10, 0, 2]);
    await patch(path, { status: 'delivered', deliveryEvidence: 'QA delivered' }, owner);

    // 5. Customer returns one unit; it goes back to stock after inspection, then the refund is recorded.
    const access = { reference: order.reference, accessCode: order.guestAccessCode };
    const request = await post('guest-orders/requests', { ...access, request: { type: 'return', productId: serum._id, quantity: 1, reason: 'Changed my mind' } });
    assert.equal(request.status, 'requested');
    const returnCase = await db.collection('order_returns').findOne({ orderId: { $in: [stored._id, String(stored._id)] } });
    // Returns and refunds require a fresh password check, as in the Admin.
    const step = await post('auth/verify-access', { password }, owner);
    if (!step.sensitiveUntil) {
      const mail = readFileSync(resolve(__dirname, '../../tmp/auth-test-mail', createHash('sha256').update(step.challengeId).digest('hex') + '.eml'), 'utf8');
      await post('auth/otp/verify', { challengeId: step.challengeId, code: mail.match(/Your verification code is: (\d{6})/)[1] }, owner);
    }
    const act = (action, extra = {}) => post('admin/markets/GB/returns/' + returnCase._id + '/action', { action, reason: 'Simple stock QA', ...extra }, owner);
    await act('authorise'); await act('receive'); await act('inspect', { disposition: 'quarantine' });
    const returned = await db.collection('market_stock_lots').findOne({ marketCode: 'GB', batch: 'return-' + returnCase._id });
    assert.equal(returned.warehouseId, 'shop-stock');
    await post('admin/markets/GB/lots/' + returned._id + '/adjust', { action: 'verify_return', quantity: 1, targetLotId: String(lot._id), reason: 'Packaging intact' }, owner);
    assert.equal((await db.collection('market_stock_lots').findOne({ _id: lot._id })).verified, 11);
    await act('approveRefund', { amountPence: 2490 });
    await act('recordTestRefund', { reference: 'REFUND-' + suffix });
    assert.equal((await db.collection('order_returns').findOne({ _id: returnCase._id })).status, 'sandbox_refund_recorded');
    assert.equal((await call('products/' + serum._id + '?country=GB')).stock, 11);
    console.log('PASS simple stock: add stock without a warehouse, website stock, checkout hold, pack, dispatch, deliver, return to stock, refund');
  } finally { await connection.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
