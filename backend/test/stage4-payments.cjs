const assert = require('node:assert/strict');
const { createHmac, randomBytes, randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const { ProviderPaymentEvents } = require('../dist/commerce/payments.service.js');
const { marketOrderFilter } = require('../dist/commerce/markets.js');

const providerOnly=process.argv.includes('--provider-only');
const base = providerOnly?'http://localhost:4087/api/v1':'http://localhost:4084/api/v1';
const uri = providerOnly?'mongodb://127.0.0.1:27139/shenario?replicaSet=settingsqa':'mongodb://127.0.0.1:27131/shenario?replicaSet=phase3qa';

async function run() {
  assert.equal((await fetch(base + '/health').then(response => response.json())).isolatedTest, true);
  const fixture = providerOnly?undefined:JSON.parse(await readFile(resolve(__dirname, '../../tmp/stage3-browser-fixture.json')));
  const connection = await MongoClient.connect(uri);
  const regular = connection.db('shenario');
  const db = connection.db('phase4_payment_probe');
  const reference = 'GBP-QA-' + randomUUID();
  const orderId = new ObjectId(), bagId = new ObjectId(), lotId = new ObjectId(), productId = new ObjectId(), caseId = new ObjectId();
  const key = randomBytes(32);
  const sign = packet => createHmac('sha256', key).update(packet).digest('hex');
  const sessionReference = 'cs_fixture_' + reference;
  const lines = [{ productId: String(productId), qty: 1 }];
  let failDatabaseWrite = true;
  let refundRequests=0;
  const provider = {
    id: 'stripe', market: 'GB', redirectOrigins: ['https://test-payment.example.invalid'],
    createHostedSession: async request => {
      assert.equal(request.currency, 'GBP');
      assert.equal(request.amountMinor, 3340);
      assert.equal(request.idempotencyKey, 'checkout:' + orderId);
      assert.ok(+request.expiresAt > Date.now());
      return { sessionId: sessionReference, providerReference: sessionReference, redirectUrl: 'https://test-payment.example.invalid/pay' };
    },
    requestRefund: async request => {
      refundRequests++;
      assert.equal(request.caseId, String(caseId));
      assert.equal(request.amountMinor, 3340);
      assert.equal(request.idempotencyKey, 'refund:' + caseId);
      return { providerRefundReference: 're_' + reference, status: 'pending' };
    },
    verifyPaymentEvent: async (body, signature) => sign(body) === signature ? JSON.parse(body) : null,
  };
  const payments = new ProviderPaymentEvents({ collection: name => db.collection(name), startSession: () => connection.startSession() }, {
    enqueue: async (order, event, session) => {
      if (failDatabaseWrite) throw new Error('Controlled transaction write failure');
      await db.collection('order_notification_jobs').insertOne({ orderId: order._id, event }, { session });
    },
  }, [provider]);
  const order = () => db.collection('orders').findOne({ _id: orderId });
  const lot = () => db.collection('market_stock_lots').findOne({ _id: lotId });
  const event = Buffer.from(JSON.stringify({ eventId: 'evt_' + reference, providerReference: sessionReference, orderReference: reference,
    currency: 'GBP', amountMinor: 3340, status: 'paid', transactionId: 'txn_' + reference }));
  const receive = () => payments.accept('GB', 'stripe', event, sign(event));

  async function request(path, token, body, status = 200) {
    const reply = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal(reply.status, status, path);
    return reply.json();
  }

  try {
    await db.collection('market_stock_lots').insertOne({ _id: lotId, marketCode: 'GB', productId: String(productId), verified: 2, reserved: 1 });
    await db.collection('carts').insertOne({ _id: bagId, lines });
    await db.collection('orders').insertOne({ _id: orderId, reference, marketCode: 'GB', currency: 'GBP', sandbox: false,
      inventoryScheme: 'market-lots', stockDisposition: 'reserved', paymentMethod: 'card', paymentStatus: 'pending', status: 'pending',
      totalPence: 3340, payment: { provider: 'stripe' }, checkoutBag: { collection: 'carts', id: bagId, lines } });
    await payments.hostedSession('GB', 'stripe', String(orderId));
    assert.equal((await order()).paymentStatus, 'pending');
    assert.equal((await order()).payment.providerReference, sessionReference);
    await assert.rejects(payments.accept('GB','stripe',event,'invalid'),{status:401});
    for(const invalid of [{amountMinor:3341},{currency:'BDT'}]){
      const packet=Buffer.from(JSON.stringify({...JSON.parse(event.toString()),...invalid}));
      await assert.rejects(payments.accept('GB','stripe',packet,sign(packet)),{status:400});
    }
    await assert.rejects(receive, /Controlled transaction write failure/);
    assert.equal((await order()).paymentStatus, 'pending');
    assert.equal(await db.collection('verified_payment_events').countDocuments({ _id: JSON.stringify(['GB', 'stripe', 'evt_' + reference]) }), 0);
    assert.deepEqual((await db.collection('carts').findOne({ _id: bagId })).lines, lines);
    const processing=Buffer.from(JSON.stringify({...JSON.parse(event.toString()),eventId:'evt_processing_'+reference,status:'processing'}));
    await payments.accept('GB','stripe',processing,sign(processing));
    assert.equal((await order()).paymentStatus,'processing');
    failDatabaseWrite = false;
    await Promise.all([receive(), receive(), receive()]);
    assert.equal((await order()).paymentStatus, 'paid');
    assert.equal((await order()).payment.transactionId, 'txn_' + reference);
    assert.equal(await db.collection('order_events').countDocuments({ orderId: String(orderId), action: 'verified_provider_payment_paid' }), 1);
    assert.deepEqual((await db.collection('carts').findOne({ _id: bagId })).lines, []);
    const stock = await lot();
    assert.deepEqual([stock.verified, stock.reserved], [2, 1]);

    await db.collection('orders').updateOne({ _id: orderId }, { $set: { returnRefundApprovedPence: 3340 } });
    await db.collection('order_returns').insertOne({ _id: caseId, orderId: String(orderId), marketCode: 'GB', currency: 'GBP',
      sandbox: false, status: 'refund_approved', refundPence: 3340 });
    assert.equal((await payments.submitApprovedRefund('GB', String(caseId))).status, 'awaiting_settlement');
    assert.equal((await payments.submitApprovedRefund('GB', String(caseId))).status, 'awaiting_settlement');
    assert.equal(refundRequests,1);
    assert.equal((await order()).refundedPence, undefined);
    const refund = { providerReference: sessionReference, orderReference: reference, currency: 'GBP', amountMinor: 3340,
      status: 'refunded', caseId: String(caseId), providerRefundReference: 're_' + reference };
    for (const eventId of ['refund-' + reference, 'refund-replay-' + reference]) {
      const packet = Buffer.from(JSON.stringify({ ...refund, eventId }));
      await payments.accept('GB', 'stripe', packet, sign(packet));
    }
    const refunded = await order(), afterRefund = await lot();
    assert.deepEqual([refunded.refundedPence, refunded.returnRefundApprovedPence, refunded.refundStatus], [3340, 0, 'refunded']);
    assert.deepEqual([afterRefund.verified, afterRefund.reserved], [2, 1]);

    if(!fixture){
      console.log('PASS isolated hosted checkout binding, transaction rollback, duplicate payment, full refund and unchanged stock');
      return;
    }
    await request('/auth/verify-access', fixture.owner, { password: fixture.password }, 201);
    for (const [market, currency] of [['GB', 'GBP'], ['BD', 'BDT']]) {
      const response = await request('/admin/markets/' + market + '/finance?dataset=test', fixture.owner);
      const scope = { ...marketOrderFilter(market), sandbox: true, currency };
      const ledger = await regular.collection('orders').find({ ...scope, paymentStatus: { $in: ['paid', 'sandbox_confirmed', 'sandbox_collected'] } }).toArray();
      assert.equal(response.currency, currency);
      assert.equal(response.gross, ledger.reduce((sum, item) => sum + (item.totalPence ?? 0), 0));
      assert.equal(response.verifiedRefunds, ledger.reduce((sum, item) => sum + (item.sandboxRefundedPence ?? 0), 0));
      assert.equal(response.counts.received, ledger.length);
      assert.equal(response.counts.waiting, await regular.collection('orders').countDocuments({ ...scope, status: { $ne: 'cancelled' },
        paymentStatus: { $in: ['pending', 'unpaid', 'processing'] }, paymentMethod: { $ne: 'CASH_ON_DELIVERY' } }));
      assert.equal(response.counts.cash, await regular.collection('orders').countDocuments({ ...scope, status: 'delivered',
        paymentMethod: 'CASH_ON_DELIVERY', paymentStatus: { $in: ['pending', 'unpaid'] } }));
      assert.equal(response.counts.refunds, await regular.collection('order_returns').countDocuments({ marketCode: market, sandbox: true, currency,
        type: 'return', status: { $in: ['inspected', 'refund_approved'] } }));
      const live = await request('/admin/markets/' + market + '/finance', fixture.owner);
      assert.equal(live.items.some(item => item.sandbox), false);
      const secondPage = await request('/admin/markets/' + market + '/finance?dataset=test&page=2', fixture.owner);
      assert.equal(secondPage.page, 2);
      const firstIds = new Set(response.items.map(item => item._id));
      assert.equal(secondPage.items.some(item => firstIds.has(item._id)), false);
    }
    console.log('PASS isolated UK adapter transaction rollback, callback replay, full refund and unchanged stock, both currencies’ KPI totals, pagination and test data isolation');
  } finally {
    await db.collection('orders').deleteOne({ _id: orderId });
    await db.collection('carts').deleteOne({ _id: bagId });
    await db.collection('market_stock_lots').deleteOne({ _id: lotId });
    await db.collection('verified_payment_events').deleteMany({ _id: { $in: ['evt_', 'evt_processing_', 'refund-', 'refund-replay-'].map(prefix => JSON.stringify(['GB', 'stripe', prefix + reference])) } });
    await db.collection('order_returns').deleteOne({ _id: caseId });
    await db.collection('verified_refund_receipts').deleteOne({ _id: JSON.stringify(['GB', 'stripe', 're_' + reference]) });
    await db.collection('audit_logs').deleteMany({ recordId: String(caseId) });
    await db.collection('order_events').deleteMany({ orderId: String(orderId) });
    await db.collection('order_notification_jobs').deleteMany({ orderId });
    await connection.close();
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
