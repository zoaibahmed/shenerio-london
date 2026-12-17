const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { createConnection, Types } = require('mongoose');
const { Sslcommerz, sslcommerzTest } = require('../dist/commerce/sslcommerz.service');
const { ProviderPaymentEvents } = require('../dist/commerce/payments.service');

async function run() {
  const uri = process.env.MONGODB_URI;
  assert.match(uri ?? '', /^mongodb:\/\/127\.0\.0\.1:\d+\//);
  assert.equal(process.env.QA_DATASET, 'true');
  Object.assign(process.env, {
    NODE_ENV: 'development', SHENERIO_CLIENT_REVIEW: 'false', ENABLE_SANDBOX_CHECKOUT: 'true',
    FRONTEND_ORIGIN: 'http://localhost:3300', API_PUBLIC_URL: 'http://localhost:4300',
    STRIPE_SETTINGS_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  });
  const db = await createConnection(uri, { dbName: 'ssl_contract_' + randomUUID().replaceAll('-', '') }).asPromise();
  const orders = db.collection('orders');
  const gateway = new Sslcommerz(db);
  const payments = new ProviderPaymentEvents(db, { enqueue: async () => {} }, [gateway.testProvider()]);
  const password = 'sandbox-' + randomBytes(12).toString('hex');
  const storeId = 'contract-fixture';
  const reference = 'TEST-SSL-BD-001122334455667788';
  const sandbox = 'https://sandbox.sslcommerz.com';
  const providerId = 'BANK_FIXTURE_1';
  let transactionAmount = '1399.50';
  let risk = '0';
  let sessionCalls = 0;
  let refundCalls = 0;
  let settlement = 'processing';
  const originalFetch = global.fetch;

  global.fetch = async (request, init) => {
    const url = new URL(request);
    assert.equal(url.origin, sandbox);
    assert.equal(init?.redirect, 'error');
    if (url.pathname === '/gwprocess/v4/api.php') {
      sessionCalls++;
      assert.equal(init.body.get('store_passwd'), password);
      assert.equal(init.body.get('currency'), 'BDT');
      assert.equal(init.body.get('tran_id'), reference);
      assert.equal(init.body.get('total_amount'), '1399.50');
      assert.match(init.body.get('ipn_url'), /\/BD\/sslcommerz\/test$/);
      return Response.json({ status: 'SUCCESS', sessionkey: 'provider-session-1', GatewayPageURL: sandbox + '/fixture-checkout' });
    }
    assert.equal(url.searchParams.get('store_passwd'), password);
    if (url.pathname.endsWith('/validationserverAPI.php')) {
      assert.equal(url.searchParams.get('val_id'), 'validation-fixture-id');
      return Response.json({
        status: 'VALID', val_id: 'validation-fixture-id', tran_id: reference, currency: 'BDT',
        amount: transactionAmount, bank_tran_id: providerId, risk_level: risk,
      });
    }
    if (url.searchParams.has('refund_ref_id')) {
      assert.equal(url.searchParams.get('refund_ref_id'), 'refund-fixture');
      return Response.json({ APIConnect: 'DONE', bank_tran_id: providerId, tran_id: reference, refund_ref_id: 'refund-fixture', status: settlement });
    }
    refundCalls++;
    assert.match(url.searchParams.get('refund_trans_id'), /^[a-f0-9]{24}$/);
    assert.equal(url.searchParams.get('bank_tran_id'), providerId);
    assert.equal(url.searchParams.get('refund_amount'), '300.50');
    return Response.json({ APIConnect: 'DONE', bank_tran_id: providerId, trans_id: reference, refund_ref_id: 'refund-fixture' });
  };

  try {
    assert.equal(await gateway.testAvailable(), false);
    await assert.rejects(gateway.save('live', { storeId, storePassword: password }, 'test-owner'), { status: 403 });
    const settings = await gateway.save('test', { storeId, storePassword: password }, 'test-owner');
    assert.equal(settings.sandboxCheckoutAvailable, true);
    assert.equal(settings.liveCheckoutAvailable, false);
    assert.ok(!JSON.stringify(settings).includes(password));
    assert.ok(!JSON.stringify(await db.collection('sslcommerz_credentials').findOne()).includes(password));
    const { insertedId } = await orders.insertOne({
      marketCode: 'BD', sandbox: true, reference, currency: 'BDT', totalPence: 139950,
      paymentMethod: 'card', paymentStatus: 'pending', status: 'pending', activeHostedCheckout: true,
      email: 'test@example.invalid', inventoryScheme: 'market-lots', stockDisposition: 'reserved',
      deliveryAddress: {name: 'QA buyer', line1: 'Test street', city: 'Dhaka', postalCode: '1205', phone: '+8801700000000'},
      payment: { provider: sslcommerzTest }, createdAt: new Date(),
    });
    assert.equal((await payments.hostedSession('BD', sslcommerzTest, String(insertedId))).redirectUrl, sandbox + '/fixture-checkout');
    await payments.hostedSession('BD', sslcommerzTest, String(insertedId));
    assert.equal(sessionCalls, 1);
    const callback = Buffer.from('tran_id=' + reference + '&val_id=validation-fixture-id&amount=1&status=VALID');
    await assert.rejects(payments.accept('GB', sslcommerzTest, callback), { status: 404 });
    transactionAmount = '1';
    await assert.rejects(payments.accept('BD', sslcommerzTest, callback), { status: 401 });
    transactionAmount = '1399.50';
    risk = '1';
    await payments.accept('BD', sslcommerzTest, callback);
    assert.equal((await orders.findOne({_id: insertedId})).paymentReviewRequired, true);
    assert.equal((await orders.findOne({_id: insertedId})).paymentStatus, 'pending');
    risk = '0';
    await orders.updateOne({_id: insertedId}, {$unset: {paymentReviewRequired: ''}});
    await Promise.all([payments.accept('BD', sslcommerzTest, callback), payments.accept('BD', sslcommerzTest, callback)]);
    const paid = await orders.findOne({_id: insertedId});
    assert.equal(paid.paymentStatus, 'paid');
    assert.equal(paid.stockDisposition, 'reserved');
    assert.equal(paid.payment.transactionId, providerId);
    assert.equal(await db.collection('verified_payment_events').countDocuments(), 1);

    await orders.updateOne({_id: insertedId}, {$set: {returnRefundApprovedPence: 30050}});
    const caseId = new Types.ObjectId();
    await db.collection('order_returns').insertOne({
      _id: caseId, orderId: String(insertedId), marketCode:'BD', currency: 'BDT',
      status: 'refund_approved', sandbox: true, refundPence: 30050,
    });
    await payments.submitApprovedRefund('BD', String(caseId));
    await payments.submitApprovedRefund('BD', String(caseId));
    assert.equal(refundCalls, 1);
    assert.equal((await payments.reconcileApprovedRefund('BD', String(caseId))).status, 'refund_pending');
    assert.equal((await orders.findOne({_id: insertedId})).sandboxRefundedPence, undefined);
    settlement = 'refunded';
    await payments.reconcileApprovedRefund('BD', String(caseId));
    await payments.reconcileApprovedRefund('BD', String(caseId));
    assert.equal((await orders.findOne({_id: insertedId})).sandboxRefundedPence, 30050);
    assert.equal((await orders.findOne({_id: insertedId})).stockDisposition, 'reserved');
    assert.equal((await db.collection('order_returns').findOne({_id: caseId})).status, 'settled');
    process.env.NODE_ENV = 'production';
    await assert.rejects(payments.hostedSession('BD', sslcommerzTest, String(insertedId)), { status: 404 });
    assert.equal(await gateway.testAvailable(), false);
    console.log('PASS SSLCOMMERZ sandbox credential encryption, BDT hosted session reuse, provider validation, risk hold, replay, and confirmed refund. Gateway responses were simulated.');
  } finally {
    global.fetch = originalFetch;
    await db.dropDatabase();
    await db.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
