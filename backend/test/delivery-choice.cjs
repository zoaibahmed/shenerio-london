// End-to-end check of "Who delivers this parcel?": the store itself, or any active delivery company.
// Requires the disposable local QA API and database with UK stock and the sandbox checkout (see simple-stock.cjs).
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const bcrypt = require('bcrypt');
const auth = require('./verified-auth-helper.cjs');
const base = auth.base(), uri = process.env.MONGODB_URI;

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
  const db = connection.db('shenario'), suffix = randomUUID().slice(0, 8);
  const password = 'Delivery choice QA ' + suffix, email = 'delivery-owner-' + suffix + '@example.invalid';
  const settings = await db.collection('market_settings').findOne({ _id: 'GB' });
  assert.ok(settings, 'UK settings exist');
  try {
    await db.collection('users').insertOne({ name: 'Delivery QA owner', email, role: 'SUPER_ADMIN', password: await bcrypt.hash(password, 12) });
    const owner = (await post('auth/login', { email, password })).access_token;
    const courier = (id, name, trackingTemplate, active) => ({ id, name, trackingTemplate, active });
    const save = async couriers => {
      const now = await db.collection('market_settings').findOne({ _id: settings._id });
      const policy = now.deliveryPolicy ?? { couriers: [], services: [], cod: null, freeDelivery: null };
      await patch('admin/markets/GB/settings', { ownerPassword: password, sandbox: true, reason: 'Delivery choice QA', policyRevision: now.policyRevision ?? 0,
        deliveryPolicy: { ...policy, couriers: [...policy.couriers.filter(row => !row.id.startsWith('qa-') && row.id !== 'self'), ...couriers],
          services: [...policy.services.filter(row => row.id !== 'qa-service'), { id: 'qa-service', name: 'QA tracked', courierId: 'qa-main', warehouseId: 'shop-stock', rate: 295, estimate: '2-3 working days', prefixes: [], active: true }] } }, owner);
    };
    const main = courier('qa-main', 'Assigned courier', '', true), evri = courier('qa-evri', 'Evri', 'https://www.evri.com/track/parcel/{tracking}', true);
    if (settings.delivery && !settings.deliveryPolicy) {
      // Adding only a company keeps the simple UK delivery price at checkout.
      await patch('admin/markets/GB/settings', { ownerPassword: password, sandbox: true, reason: 'Delivery choice QA', policyRevision: settings.policyRevision ?? 0,
        deliveryPolicy: { couriers: [evri], services: [], cod: null, freeDelivery: null } }, owner);
      const cart = (await post('carts', {})).token, item = (await call('products?country=GB')).items.find(row => row.stock > 0);
      await post('cart/items?country=GB', { productId: item._id, qty: 1, mode: 'add' }, undefined, cart);
      assert.equal((await post('checkout/quote', { country: 'GB', postalCode: 'SW1A 1AA' }, undefined, cart)).shippingPence, settings.delivery.rate);
    }
    await save([main, evri, courier('qa-off', 'Paused courier', '', false)]);

    async function packedOrder() {
      const item = (await call('products?country=GB')).items.find(row => row.stock > 0);
      const cart = (await post('carts', {})).token;
      await post('cart/items?country=GB', { productId: item._id, qty: 1, mode: 'add' }, undefined, cart);
      const quote = await post('checkout/quote', { country: 'GB', postalCode: 'SW1A 1AA' }, undefined, cart);
      const order = await post('checkout', { email: 'guest-' + randomUUID().slice(0, 8) + '@example.invalid', country: 'GB', idempotencyKey: randomUUID(),
        deliveryAddress: { name: 'QA guest', line1: '1 Test Street', city: 'London', postalCode: 'SW1A 1AA', country: 'GB', phone: '+44 7700 900123' },
        shippingMethod: quote.shippingMethod, paymentMethod: 'sandbox', paymentToken: 'sandbox_success', expectedTotalPence: quote.totalPence }, undefined, cart);
      const id = String((await db.collection('orders').findOne({ reference: order.reference }))._id), path = 'admin/markets/GB/orders/' + id;
      await post(path + '/packing', { action: 'start' }, owner);
      const picking = await call(path + '/picking', 'GET', undefined, owner);
      await post(path + '/packing', { action: 'confirm', items: picking.items.map(row => ({ lotId: row.lotId, quantity: row.qty })) }, owner);
      return { id, path, serviceId: quote.shippingMethod, access: { reference: order.reference, accessCode: order.guestAccessCode } };
    }
    const book = (order, body, status) => post(order.path + '/shipment', { action: 'book', serviceId: order.serviceId, ...body }, owner, undefined, status);
    const stored = order => db.collection('orders').findOne({ _id: new ObjectId(order.id) });
    const customer = order => post('guest-orders/access', order.access, undefined, undefined, 200);

    // 1. The store delivers: no courier details, straight to "Out for delivery".
    const own = await packedOrder();
    const choices = (await call('admin/markets/GB/dispatch?id=' + own.id, 'GET', undefined, owner)).couriers;
    assert.ok(choices.some(row => row.id === 'self') && choices.some(row => row.id === 'qa-evri'));
    assert.ok(!choices.some(row => row.id === 'qa-off'), 'inactive companies are not offered');
    await book(own, { courierId: 'self', trackingReference: 'NOTNEEDED' }, 400);
    await book(own, { courierId: 'qa-off', trackingReference: 'X1' }, 400);
    await book(own, { courierId: 'self' });
    await patch(own.path, { status: 'dispatched', courierId: 'qa-evri', deliveryEvidence: 'QA' }, owner, 400);
    await patch(own.path, { status: 'dispatched', deliveryEvidence: 'Sam delivers on Tuesday' }, owner);
    let row = await stored(own);
    assert.deepEqual([row.deliveryState, row.courierId, row.courierName, row.trackingReference, row.stockDisposition], ['out_for_delivery', 'self', 'SHENERIO', '', 'dispatched']);
    let seen = await customer(own);
    assert.equal(seen.selfDelivery, true);
    assert.equal(seen.timeline.at(-1).status, 'out_for_delivery');
    assert.ok(!JSON.stringify(seen).includes('Sam delivers'), 'the team note stays private');
    await patch(own.path, { trackingReference: 'LATER1' }, owner, 400);
    await patch(own.path, { status: 'delivered', deliveryState: 'delivered', deliveryEvidence: 'Handed to customer' }, owner);
    assert.equal((await customer(own)).timeline.at(-1).status, 'delivered');

    // 2. A delivery company: the number is required and the customer's link is made automatically. The choice can change before sending.
    const sent = await packedOrder();
    await book(sent, { courierId: 'self' });
    await book(sent, { courierId: 'qa-evri' }, 400);
    await book(sent, { courierId: 'qa-evri', trackingReference: 'H00ABC1234567890' });
    await patch(sent.path, { status: 'dispatched', deliveryEvidence: 'Dropped off' }, owner);
    row = await stored(sent);
    assert.deepEqual([row.deliveryState, row.courierName, row.trackingUrl], ['handed_to_courier', 'Evri', 'https://www.evri.com/track/parcel/H00ABC1234567890']);
    await patch(sent.path, { trackingReference: 'H00ABC1234567891' }, owner);
    assert.equal((await stored(sent)).trackingUrl, 'https://www.evri.com/track/parcel/H00ABC1234567891');
    seen = await customer(sent);
    assert.deepEqual([seen.selfDelivery, seen.timeline.some(event => event.status === 'handed_to_courier')], [false, true]);
    await patch(sent.path, { status: 'delivered', deliveryState: 'delivered', deliveryEvidence: 'Courier tracking' }, owner);

    // 3. Own delivery can be turned off.
    await save([main, evri, courier('self', 'SHENERIO', '', false)]);
    const off = await packedOrder();
    assert.ok(!(await call('admin/markets/GB/dispatch?id=' + off.id, 'GET', undefined, owner)).couriers.some(item => item.id === 'self'));
    await book(off, { courierId: 'self' }, 400);
    console.log('PASS delivery choice: own delivery, delivery company, automatic tracking link, changing the choice, turning own delivery off');
  } finally {
    // Put the delivery settings back as they were.
    await db.collection('market_settings').replaceOne({ _id: settings._id }, settings);
    await connection.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
