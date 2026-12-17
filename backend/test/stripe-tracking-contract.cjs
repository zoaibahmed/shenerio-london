const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const Stripe = require('stripe');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const { StripeSettings } = require('../dist/commerce/stripe-settings.service.js');
const { ProviderPaymentEvents } = require('../dist/commerce/payments.service.js');

async function run() {
  const uri = process.env.MONGODB_URI;
  assert.ok(uri?.startsWith('mongodb://127.0.0.1:'), 'Use only a disposable loopback replica.');
  assert.equal(process.env.QA_DATASET, 'true');
  Object.assign(process.env, {
    NODE_ENV: 'development', SHENERIO_CLIENT_REVIEW: 'false',
    ENABLE_SANDBOX_CHECKOUT: 'true', STRIPE_TEST_CHECKOUT_ENABLED: 'true',
    FRONTEND_ORIGIN: 'http://localhost:3392',
    STRIPE_SETTINGS_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  });
  const mongo = await MongoClient.connect(uri);
  const db = mongo.db('stripe_tracking_probe_' + randomUUID().slice(0,8));
  const connection = {
    host:'127.0.0.1',
    collection: name=>db.collection(name),
    startSession:()=>mongo.startSession(),
    transaction:async action=>{
      const session=mongo.startSession();
      try{return await session.withTransaction(()=>action(session));}
      finally{await session.endSession();}
    },
  };
  const settings = new StripeSettings(connection);
  const key = 'sk_test_ISOLATED_FIXTURE_' + randomBytes(12).toString('hex');
  const signing = 'whsec_ISOLATED_FIXTURE_' + randomBytes(12).toString('hex');
  const publishable = 'pk_test_ISOLATED_FIXTURE_' + randomBytes(12).toString('hex');
  const id = new ObjectId();
  const lotId = new ObjectId();
  const caseId = new ObjectId();
  const orderReference = 'TEST-STRIPE-GB-CONTRACT';
  const stripeReference='cs_test_contract_fixture';
  const intentId='pi_contract_fixture';
  const refundId='re_contract_fixture';
  let hostedCalls=0;
  let refundCalls=0;
  let refundDuringRequest;
  let accountError;
  let merchantId='acct_contract';
  const realClient=settings.client.bind(settings);
  const currency='gbp';
  const checkout={id:stripeReference, client_reference_id:orderReference, amount_total:3500, currency,
    livemode:false, mode:'payment', payment_intent:intentId, payment_status:'unpaid', url:'https://checkout.stripe.com/c/pay/contract-fixture'};
  // The external Stripe SDK calls are stubbed. Signature verification, credential storage, data mutations and filtering are real.
  settings.client = () => ({
    accounts:{ retrieveCurrent:async()=>{
      if(accountError)throw accountError;
      return {id:merchantId,country:'GB',charges_enabled:true,payouts_enabled:true,details_submitted:true};
    } },
    checkout:{sessions:{
      create:async(params, options)=>{
        hostedCalls++;
        assert.deepEqual(params.allowed_payment_method_types,['card']);
        assert.equal(params.billing_address_collection,'required');
        assert.equal(params.adaptive_pricing.enabled,false);
        assert.equal(params.payment_intent_data.metadata.order_reference,orderReference);
        assert.equal(params.client_reference_id,orderReference);
        assert.equal(params.line_items[0].price_data.unit_amount,3500);
        assert.equal(options.idempotencyKey,'checkout:'+String(id));
        return checkout;
      },
      list:async filter=>{assert.equal(filter.payment_intent,intentId);return {data:[checkout]};},
      retrieve:async reference=>{assert.equal(reference,stripeReference);return {...checkout,payment_status:'paid'};},
    }},
    refunds:{ create:async(params,options)=>{
      refundCalls++;
      assert.equal(params.payment_intent,intentId);
      if(refundDuringRequest)return refundDuringRequest(params,options);
      assert.equal(params.amount,900);
      assert.equal(options.idempotencyKey,'refund:'+caseId);
      return {id:refundId,status:'pending'};
    }},
  });
  const notifications = {enqueue:(order,event,session)=>db.collection('notifications').insertOne({orderId:order._id,event},{session})};
  const payments=new ProviderPaymentEvents(connection,notifications,[settings.provider('test')]);
  const sign=(body,secret=signing)=>Stripe.webhooks.generateTestHeaderString({payload:body.toString(),secret});
  const packet=(type,object,label=type,livemode=false)=>Buffer.from(JSON.stringify({
    id:'evt_'+label,type,livemode,created:Math.floor(Date.now()/1000),data:{object},
  }));
  const receive=(type,object,tag)=>{const body=packet(type,object,tag);return payments.accept('GB','stripe_test',body,sign(body));};
  try {
    await assert.rejects(settings.save('live',key,signing,'isolated'),{status:403});
    await assert.rejects(settings.save('test',key+key,signing,'isolated'),{status:400});
    await assert.rejects(settings.save('test',key,signing+signing,'isolated'),{status:400});
    await assert.rejects(settings.save('test',key,signing,'isolated',publishable+publishable),{status:400});
    const saved=await settings.save('test',key,signing,'isolated',publishable);
    assert.ok(saved.saved&&!saved.account&&!saved.testCheckoutReady);
    const row=await db.collection('stripe_credentials').findOne({_id:'test'});
    for(const value of [key,signing,publishable])assert.ok(!JSON.stringify(row).includes(value)&&!JSON.stringify(saved).includes(value));
    assert.ok(realClient(row));
    await settings.checkAccount('test','isolated');
    const errors=Stripe.errors;
    for(const [reason,status,code] of [
      [new errors.StripeConnectionError({message:key}),503,'STRIPE_NETWORK'],
      [new errors.StripeRateLimitError({message:key}),429,'STRIPE_RATE_LIMITED'],
      [new errors.StripeAPIError({message:key}),502,'STRIPE_UPSTREAM'],
      [new Error(key),500,'STRIPE_CHECK_FAILED'],
      [new errors.StripeAuthenticationError({message:key,code:'api_key_expired'}),422,'STRIPE_KEY_EXPIRED'],
      [new errors.StripeAuthenticationError({message:key}),422,'STRIPE_KEY_REJECTED'],
      [new errors.StripePermissionError({message:key}),403,'STRIPE_KEY_PERMISSION'],
    ]) {
      accountError=reason;
      await assert.rejects(settings.checkAccount('test','isolated'),error=>{
        const response=error.getResponse();
        return error.getStatus()===status&&response.code===code&&!JSON.stringify(response).includes(key);
      });
      const current=await settings.status('test');
      assert.equal(Boolean(current.account),status!==422&&status!==403);
    }
    const audit=await db.collection('audit_logs').find({action:'stripe_connection_verification_failed'}).toArray();
    assert.equal(audit.length,7);
    assert.ok(!JSON.stringify(audit).includes(key));
    accountError=undefined;
    await settings.checkAccount('test','isolated');
    const setup=packet('account.updated',{});
    await assert.rejects(payments.accept('GB','stripe_test',setup,'invalid'),{status:401});
    const live=packet('account.updated',{},'wrong_mode',true);
    await assert.rejects(payments.accept('GB','stripe_test',live,sign(live)),{status:401});
    await payments.accept('GB','stripe_test',setup,sign(setup));
    assert.equal(await settings.testAvailable(),true);

    await db.collection('orders').insertOne({
      _id:id, reference:orderReference, marketCode:'GB', currency:'GBP', sandbox:true, totalPence:3500,
      createdAt:new Date(), paymentStatus:'pending', paymentMethod:'card', status:'pending', inventoryScheme:'market-lots',
      activeHostedCheckout:true, stockDisposition:'reserved', payment:{provider:'stripe_test',status:'pending'},
    });
    await db.collection('market_stock_lots').insertOne({_id:lotId,verified:4,reserved:1,dispatched:0});
    const stored=()=>db.collection('orders').findOne({_id:id});
    const lot=()=>db.collection('market_stock_lots').findOne({_id:lotId});
    assert.ok((await payments.hostedSession('GB','stripe_test',String(id))).redirectUrl.startsWith('https://checkout.stripe.com'));
    assert.equal(hostedCalls,1);
    const intent={id:intentId,currency,amount:3500,metadata:{shenerio_checkout:'test',order_reference:orderReference},last_payment_error:{code:'card_declined'}};
    await receive('payment_intent.payment_failed',intent,'decline');
    assert.equal((await stored()).paymentStatus,'pending');
    assert.equal((await stored()).payment.failureCode,'card_declined');
    await assert.rejects(receive('checkout.session.completed',{...checkout,payment_status:'paid',amount_total:3501},'wrong_amount'),{status:400});
    await assert.rejects(receive('checkout.session.completed',{...checkout,payment_status:'paid',currency:'bdt'},'wrong_currency'),{status:400});
    const paid={...checkout,payment_status:'paid'};
    await Promise.all([receive('checkout.session.completed',paid,'paid'),receive('checkout.session.completed',paid,'paid')]);
    await receive('payment_intent.payment_failed',intent,'delayed_decline');
    assert.equal((await stored()).paymentStatus,'paid');
    assert.equal((await stored()).payment.merchantAccountId,'acct_contract');
    assert.equal((await stored()).activeHostedCheckout,false);
    assert.equal(await db.collection('order_events').countDocuments({action:'verified_provider_payment_paid'}),1);
    assert.equal(await db.collection('notifications').countDocuments({event:'paymentConfirmed'}),1);
    let stock=await lot();
    assert.deepEqual([stock.verified,stock.reserved,stock.dispatched],[4,1,0]);

    await db.collection('orders').updateOne({_id:id},{$set:{returnRefundApprovedPence:900}});
    await db.collection('order_returns').insertOne({_id:caseId,orderId:String(id),sandbox:true,marketCode:'GB',currency:'GBP',status:'refund_approved',refundPence:900});
    assert.equal((await payments.submitApprovedRefund('GB',String(caseId))).status,'awaiting_settlement');
    assert.equal((await payments.submitApprovedRefund('GB',String(caseId))).status,'awaiting_settlement');
    assert.equal(refundCalls,1);
    assert.equal((await stored()).sandboxRefundedPence,undefined);
    const refund={id:refundId,amount:900,currency,status:'succeeded',metadata:{caseId:String(caseId),orderReference,sessionId:stripeReference}};
    await receive('refund.updated',refund,'refund_confirmed');
    await receive('refund.updated',refund,'refund_replayed_with_another_event_id');
    assert.equal((await stored()).sandboxRefundedPence,900);
    assert.equal((await stored()).returnRefundApprovedPence,0);
    assert.equal((await db.collection('order_returns').findOne({_id:caseId})).status,'settled');
    stock=await lot();
    assert.deepEqual([stock.verified,stock.reserved,stock.dispatched],[4,1,0]);

    const failedCase=new ObjectId();
    const remainingCase=new ObjectId();
    await db.collection('orders').updateOne({_id:id},{$set:{returnRefundApprovedPence:2600}});
    await db.collection('order_returns').insertOne({_id:failedCase,orderId:String(id),sandbox:true,marketCode:'GB',currency:'GBP',status:'refund_approved',refundPence:2600});
    await assert.rejects(receive('refund.updated',{...refund,id:'re_unrequested',amount:2600,metadata:{...refund.metadata,caseId:String(failedCase)}},'unrequested_refund'),{status:400});
    refundDuringRequest=async(params,options)=>{
      assert.equal(params.amount,2600);
      assert.equal(options.idempotencyKey,'refund:'+failedCase);
      await receive('refund.failed',{...refund,id:'re_failed',amount:2600,status:'failed',metadata:{...refund.metadata,caseId:String(failedCase)}},'failure_before_provider_reply');
      return {id:'re_failed',status:'pending'};
    };
    assert.equal((await payments.submitApprovedRefund('GB',String(failedCase))).status,'failed');
    assert.equal((await payments.submitApprovedRefund('GB',String(failedCase))).status,'failed');
    assert.equal(refundCalls,2);
    assert.equal((await stored()).sandboxRefundedPence,900);
    assert.equal((await db.collection('order_returns').findOne({_id:failedCase})).refundProcessingStatus,'failed');

    // Set up a separately reviewed replacement case in the isolated fixture.
    await db.collection('order_returns').updateOne({_id:failedCase},{$set:{status:'closed'}});
    await db.collection('order_returns').insertOne({_id:remainingCase,orderId:String(id),sandbox:true,marketCode:'GB',currency:'GBP',status:'refund_approved',refundPence:2600});
    refundDuringRequest=async(params,options)=>{
      assert.equal(params.amount,2600);
      assert.equal(options.idempotencyKey,'refund:'+remainingCase);
      await receive('refund.updated',{...refund,id:'re_full_remaining',amount:2600,metadata:{...refund.metadata,caseId:String(remainingCase)}},'success_before_provider_reply');
      return {id:'re_full_remaining',status:'pending'};
    };
    await payments.submitApprovedRefund('GB',String(remainingCase));
    assert.equal((await stored()).sandboxRefundedPence,3500);
    assert.equal((await stored()).refundStatus,'refunded');
    assert.equal((await stored()).returnRefundApprovedPence,0);
    assert.equal((await db.collection('order_returns').findOne({_id:remainingCase})).refundProcessingStatus,'confirmed');
    stock=await lot();
    assert.deepEqual([stock.verified,stock.reserved,stock.dispatched],[4,1,0]);

    const lateId=new ObjectId();
    await db.collection('orders').insertOne({_id:lateId,reference:'TEST-STRIPE-GB-LATE',marketCode:'GB',currency:'GBP',
      sandbox:true,paymentMethod:'card',paymentStatus:'failed',totalPence:3500,status:'cancelled',stockDisposition:'released',
      createdAt:new Date(Date.now()-60000),payment:{provider:'stripe_test',providerReference:'cs_test_contract_late'}});
    await receive('checkout.session.completed',{...paid,id:'cs_test_contract_late',client_reference_id:'TEST-STRIPE-GB-LATE'},'late_paid');
    const late=await db.collection('orders').findOne({_id:lateId});
    assert.equal(late.paymentReviewRequired,true);
    assert.equal(late.paymentStatus,'failed');

    const replacementSecret='whsec_REPLACEMENT_'+randomBytes(12).toString('hex');
    await assert.rejects(settings.replaceTestAccount(key,replacementSecret,'isolated'),{status:403});
    process.env.STRIPE_TEST_CHECKOUT_ENABLED='false';
    merchantId='acct_replacement';
    const openId=await db.collection('orders').insertOne({marketCode:'GB',sandbox:true,payment:{provider:'stripe_test'},status:'pending',paymentStatus:'pending'});
    await assert.rejects(settings.replaceTestAccount(key,replacementSecret,'isolated'),{status:409});
    await db.collection('orders').updateOne({_id:openId.insertedId},{$set:{status:'cancelled'}});
    const replacement=await settings.replaceTestAccount(key,replacementSecret,'isolated');
    assert.ok(replacement.account&&!replacement.webhookVerifiedAt&&!replacement.testCheckoutReady&&!replacement.enabledByOwner);
    assert.equal((await db.collection('orders').findOne({_id:lateId})).payment.merchantAccountId,'acct_contract');
    assert.equal((await db.collection('stripe_credentials').findOne({_id:'test'})).accountId,'acct_replacement');
    assert.equal(await db.collection('stripe_credentials').countDocuments({_id:'live'}),0);
    await assert.rejects(payments.accept('GB','stripe_test',setup,sign(setup)),{status:401});
    await assert.rejects(settings.provider('test').validateMerchant('acct_contract'),{status:409});
    await payments.accept('GB','stripe_test',setup,sign(setup,replacementSecret));
    process.env.STRIPE_TEST_CHECKOUT_ENABLED='true';
    const crossed=packet('checkout.session.completed',paid,'wrong_merchant_history');
    await assert.rejects(payments.accept('GB','stripe_test',crossed,sign(crossed,replacementSecret)),{status:400});
    assert.equal((await stored()).sandboxRefundedPence,3500);
    console.log('PASS Stripe connection errors, signed events, payment transitions, partial/full/failed refunds, and isolated Test account replacement. Provider requests were stubbed.');
  } finally {
    await db.dropDatabase();
    await mongo.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
