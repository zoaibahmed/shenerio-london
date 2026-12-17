const assert = require('node:assert/strict');
const { createHash, createHmac, randomBytes, randomUUID } = require('node:crypto');
const { readFile, writeFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');
const { MongoClient } = require('mongodb');
const bcrypt = require('bcrypt');
const auth = require('./verified-auth-helper.cjs');

const base = auth.base();
const uri = process.env.MONGODB_URI;
const mail = async id => readFile(resolve(__dirname, '../../tmp/auth-test-mail', createHash('sha256').update(id).digest('hex') + '.eml'), 'utf8');
async function request(path, { method = 'GET', body, token, bag, status = 200 } = {}) {
  const headers = { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(bag ? { 'x-cart-token': bag } : {}) };
  const reply = await fetch(base + '/' + path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  assert.equal(reply.status, status, method + ' ' + path + (reply.status !== status ? ' ' + await reply.text() : ''));
  return reply.json();
}
const post = (path, body, token, bag, status = 201) => request(path, { body, token, bag, status, method: 'POST' });
const patch = (path, body, token, status = 200) => request(path, { body, token, status, method: 'PATCH' });

async function verifyProviderContract(connection) {
  const { ProviderPaymentEvents } = require('../dist/commerce/payments.service.js');
  const { MarketService } = require('../dist/commerce/market.service.js');
  const { OrderManagementService } = require('../dist/commerce/order-management.service.js');
  const { OrderNotifications } = require('../dist/commerce/order-notifications.service.js');
  // A separate local database keeps the adapter fixture out of the commerce reporting dataset.
  const db = connection.db('phase3_provider_probe');
  const reference = 'PROBE-' + randomUUID();
  const key = randomBytes(32);
  const sign = body => createHmac('sha256', key).update(body).digest('hex');
  const provider = { id:'fixture-gateway', market:'BD', redirectOrigins:['https://payments.example.invalid'],
    createHostedSession:async payload=>{
      assert.ok(payload.idempotencyKey.startsWith('checkout:'));assert.equal(payload.currency,'BDT');
      return {sessionId:'hosted-'+payload.reference,providerReference:payload.reference,redirectUrl:'https://payments.example.invalid/session'};
    },
    requestRefund:async payload=>{
      assert.equal(payload.idempotencyKey,'refund:'+payload.caseId);assert.equal(payload.amountMinor,12500);
      return {providerRefundReference:'refund-'+reference};
    },
    verifyPaymentEvent:async (body,signature)=>{
      if(sign(body)!==signature)return null;
      const event=JSON.parse(body);
      if(event.status==='dispute')event.occurredAt=new Date(event.occurredAt);
      return event;
    } };
  const service = new ProviderPaymentEvents({
    collection:name=>db.collection(name),
    startSession:()=>connection.startSession(),
    transaction:async work=>{
      const session=connection.startSession();
      try{return await session.withTransaction(()=>work(session));}
      finally{await session.endSession();}
    },
  }, { enqueue:async()=>{} }, [provider]);
  const order = await db.collection('orders').insertOne({ marketCode:'BD',sandbox:false,reference,currency:'BDT',totalPence:249500,paymentMethod:'card',paymentStatus:'pending',status:'pending',payment:{provider:provider.id} });
  const redirect = await service.hostedSession('BD',provider.id,String(order.insertedId));
  assert.equal(redirect.redirectUrl,'https://payments.example.invalid/session');
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).paymentStatus,'pending');
  const event = {eventId:reference,providerReference:reference,orderReference:reference,status:'paid',currency:'BDT',amountMinor:249500,transactionId:'txn-'+reference};
  const packet = Buffer.from(JSON.stringify(event));
  await assert.rejects(service.accept('GB',provider.id,packet,sign(packet)),{status:404});
  await assert.rejects(service.accept('BD',provider.id,packet,'invalid'),{status:401});
  const wrongAmount = Buffer.from(JSON.stringify({...event,amountMinor:249501}));
  await assert.rejects(service.accept('BD',provider.id,wrongAmount,sign(wrongAmount)),{status:400});
  const wrongCurrency=Buffer.from(JSON.stringify({...event,currency:'GBP'}));
  await assert.rejects(service.accept('BD',provider.id,wrongCurrency,sign(wrongCurrency)),{status:400});
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).paymentStatus,'pending');
  const processing=Buffer.from(JSON.stringify({...event,eventId:reference+'-processing',status:'processing'}));
  await service.accept('BD',provider.id,processing,sign(processing));
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).paymentStatus,'processing');
  await Promise.all([service.accept('BD',provider.id,packet,sign(packet)),service.accept('BD',provider.id,packet,sign(packet))]);
  assert.equal(await db.collection('order_events').countDocuments({orderId:String(order.insertedId),action:'verified_provider_payment_paid'}),1);
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).paymentStatus,'paid');
  const lateFailure = Buffer.from(JSON.stringify({...event,eventId:reference+'-late',status:'failed'}));
  await service.accept('BD',provider.id,lateFailure,sign(lateFailure));
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).paymentStatus,'paid');
  await db.collection('orders').updateOne({_id:order.insertedId},{$set:{returnRefundApprovedPence:12500}});
  const approval=await db.collection('order_returns').insertOne({orderId:String(order.insertedId),currency:'BDT',marketCode:'BD',status:'refund_approved',sandbox:false,refundPence:12500});
  const caseId=String(approval.insertedId);
  assert.equal((await service.submitApprovedRefund('BD',caseId)).status,'awaiting_settlement');
  assert.equal((await db.collection('order_returns').findOne({_id:approval.insertedId})).status,'refund_approved');
  const refund = { ...event, eventId:reference+'-refund', status:'refunded', caseId, providerRefundReference:'refund-'+reference, amountMinor:12500 };
  const refundPending=Buffer.from(JSON.stringify({...refund,eventId:reference+'-refund-pending',status:'refund_pending'}));
  await service.accept('BD',provider.id,refundPending,sign(refundPending));
  assert.equal((await db.collection('order_returns').findOne({_id:approval.insertedId})).refundProcessingStatus,'pending');
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).refundPence,undefined);
  const wrong = Buffer.from(JSON.stringify({...refund,amountMinor:1}));
  await assert.rejects(service.accept('BD',provider.id,wrong,sign(wrong)),{status:400});
  for(const eventId of [refund.eventId,refund.eventId,refund.eventId+'-duplicate']){
    const signed=Buffer.from(JSON.stringify({...refund,eventId}));
    await service.accept('BD',provider.id,signed,sign(signed));
  }
  const settled=await db.collection('orders').findOne({_id:order.insertedId});
  assert.equal(settled.refundPence,12500);
  assert.equal(settled.returnRefundApprovedPence,0);
  assert.equal(settled.refundStatus,'partially_refunded');
  assert.equal((await db.collection('order_returns').findOne({_id:approval.insertedId})).status,'settled');
  const second=await db.collection('order_returns').insertOne({orderId:String(order.insertedId),currency:'BDT',marketCode:'BD',status:'refund_approved',sandbox:false,refundPence:2500,providerRefundReference:'second-'+reference});
  await db.collection('orders').updateOne({_id:order.insertedId},{$set:{returnRefundApprovedPence:2500}});
  const declined=Buffer.from(JSON.stringify({...refund,eventId:reference+'-refund-declined',status:'refund_failed',
    caseId:String(second.insertedId),providerRefundReference:'second-'+reference,amountMinor:2500}));
  await service.accept('BD',provider.id,declined,sign(declined));
  assert.equal((await db.collection('order_returns').findOne({_id:second.insertedId})).refundProcessingStatus,'failed');
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).refundPence,12500);
  const dispute={eventId:reference+'-dispute',status:'dispute',disputeStatus:'open',currency:'BDT',amountMinor:249500,
    transactionId:event.transactionId,disputeReference:'dispute-'+reference,occurredAt:new Date()};
  const disputed=Buffer.from(JSON.stringify(dispute));
  await service.accept('BD',provider.id,disputed,sign(disputed));
  assert.equal((await db.collection('orders').findOne({_id:order.insertedId})).paymentDispute.status,'open');
  const local={collection:name=>db.collection(name),startSession:()=>connection.startSession(),host:'127.0.0.1'};
  const mailSettings={get:async()=>({value:{events:['placed','dispatched'],replyTo:''}})};
  const outbox=new OrderNotifications(local,mailSettings,{isolated:()=>false});
  const orderMail={_id:order.insertedId, sandbox:false, email:'isolated-mail@example.invalid'};
  await db.collection('orders').updateOne({_id:order.insertedId},{$set:{email:orderMail.email}});
  const mailSession=connection.startSession();
  try {
    outbox.configured=()=>false;
    await mailSession.withTransaction(()=>outbox.enqueue(orderMail,'placed',mailSession));
    assert.equal((await db.collection('order_notification_jobs').findOne({_id:`${order.insertedId}:placed`})).status,'awaiting_provider');
    outbox.configured=()=>true;
    let attempts=0;
    outbox.transport={sendMail:async()=>{attempts++;throw new Error('Controlled sender failure');}};
    await mailSession.withTransaction(()=>outbox.enqueue(orderMail,'dispatched',mailSession));
    await outbox.work();await outbox.work();
    assert.equal((await db.collection('order_notification_jobs').findOne({_id:`${order.insertedId}:dispatched`})).status,'needs_review');
    assert.equal(attempts,1);
  }finally{await mailSession.endSession();}
  const notifications={enqueue:async()=>{}};
  const operations=new OrderManagementService(local,{},notifications,new MarketService(local,{},notifications));
  const {insertedId:product}=await db.collection('products').insertOne({sku:'PROBE-'+reference});
  const {insertedId:lot}=await db.collection('market_stock_lots').insertOne({marketCode:'BD',warehouseId:'probe',productId:String(product),batch:reference,verified:2,reserved:2});
  const expiringReference=reference+'-hold';
  const {insertedId:expiring}=await db.collection('orders').insertOne({marketCode:'BD',currency:'BDT',warehouseId:'probe',inventoryScheme:'market-lots',
    totalPence:249500,paymentMethod:'card',paymentStatus:'pending',status:'pending',sandbox:false,stockDisposition:'reserved',
    reference:expiringReference,payment:{provider:provider.id},lines:[{productId:String(product),allocations:[{lotId:lot,qty:2}]}]});
  await service.hostedSession('BD',provider.id,String(expiring));
  assert.ok((await db.collection('orders').findOne({_id:expiring})).paymentHoldExpiresAt>Date.now());
  await db.collection('orders').updateOne({_id:expiring},{$set:{paymentHoldExpiresAt:new Date(0)}});
  const late=Buffer.from(JSON.stringify({...event,eventId:expiringReference,orderReference:expiringReference,providerReference:expiringReference}));
  await service.accept('BD',provider.id,late,sign(late));
  const awaitingReview=await db.collection('orders').findOne({_id:expiring});
  assert.equal(awaitingReview.paymentReviewRequired,true);
  assert.equal(awaitingReview.paymentStatus,'pending');
  const failedHold=Buffer.from(JSON.stringify({...event,eventId:expiringReference+'-failed',orderReference:expiringReference,providerReference:expiringReference,status:'failed'}));
  await service.accept('BD',provider.id,failedHold,sign(failedHold));
  assert.equal((await db.collection('orders').findOne({_id:expiring})).paymentStatus,'failed');
  assert.equal((await db.collection('market_stock_lots').findOne({_id:lot})).reserved,2);
  assert.equal(await operations.expirePaymentHolds(),1);
  assert.equal(await operations.expirePaymentHolds(),0);
  assert.equal((await db.collection('orders').findOne({_id:expiring})).status,'cancelled');
  const released=await db.collection('market_stock_lots').findOne({_id:lot});
  assert.deepEqual([released.verified,released.reserved],[2,0]);
  return {expiredHold:{before:{onHand:2,reserved:2},after:{onHand:2,reserved:0},latePayment:'review required'},verifiedRefund:{approved:12500,settled:12500,duplicateApplied:false},notificationFailure:{unconfigured:'awaiting_provider',ambiguousFailure:'needs_review',sendAttempts:1}};
}

async function run() {
  const providerOnly=process.argv.includes('--provider-only');
  assert.match(uri, providerOnly?/^mongodb:\/\/127\.0\.0\.1:(?:27131|27139)\/shenario\?/:/^mongodb:\/\/127\.0\.0\.1:27131\/shenario\?/);
  assert.ok(base==='http://localhost:4084/api/v1'||providerOnly&&base==='http://localhost:4087/api/v1');
  assert.equal((await request('health')).isolatedTest, true);
  const connection = await MongoClient.connect(uri);
  if(providerOnly){
    try{console.log('PASS provider contract',JSON.stringify(await verifyProviderContract(connection)));}
    finally{await connection.close();}
    return;
  }
  const db = connection.db('shenario');
  const suffix = randomUUID();
  const password = 'Phase three isolated ' + suffix;
  const names = { GB: 'United Kingdom', BD: 'Bangladesh' };
  try {
    async function staff(label, role, assignments) {
      const email = 'p3-' + label + '-' + suffix + '@example.invalid';
      const { insertedId } = await db.collection('users').insertOne({ role, email, password: await bcrypt.hash(password, 12), name: label });
      if (assignments) await db.collection('market_staff').insertOne({ _id: insertedId, assignments });
      const challenge = await post('auth/login', { email, password });
      assert.ok(challenge.challengeId);
      assert.equal(challenge.access_token, undefined);
      const verified = await auth.finish('auth/login', { body: challenge, status: 201 });
      assert.ok(verified.body.access_token);
      return { email, token: verified.body.access_token };
    }
    const owner = await staff('owner', 'SUPER_ADMIN');
    const ukOrders = await staff('uk-orders', 'MARKET_STAFF', { GB: ['orders'] });
    const ukInventory = await staff('uk-inventory', 'MARKET_STAFF', { GB: ['inventory'] });
    const bdFinance = await staff('bd-finance', 'MARKET_STAFF', { BD: ['finance'] });
    const ukFinance = await staff('uk-finance', 'MARKET_STAFF', { GB: ['finance'] });
    const bdOrders = await staff('bd-orders', 'MARKET_STAFF', { BD: ['orders'] });
    const bdProducts = await staff('bd-products', 'MARKET_STAFF', { BD: ['products'] });
    const bdInventory = await staff('bd-inventory', 'MARKET_STAFF', { BD: ['inventory'] });
    const bdSupport = await staff('bd-support', 'MARKET_STAFF', { BD: ['support'] });
    const { sandboxCheckoutEnabled } = require('../dist/commerce/markets.js');
    const originalQa = process.env.QA_DATASET;
    process.env.QA_DATASET = 'true'; process.env.ENABLE_SANDBOX_CHECKOUT = 'true';
    assert.equal(sandboxCheckoutEnabled('unapproved-remote-database.example.invalid'),false);
    if(originalQa===undefined)delete process.env.QA_DATASET;
    else process.env.QA_DATASET=originalQa;
    const stepUp = async token => {
      const step = await post('auth/verify-access',{password},token);
      if(step.sensitiveUntil)return;
      assert.ok(step.challengeId);
      const proof = (await mail(step.challengeId)).match(/Your verification code is: (\d{6})/)[1];
      await post('auth/otp/verify',{challengeId:step.challengeId,code:proof},token);
    };
    await post('admin/markets/initialize', { ownerPassword: password }, owner.token);
    const products = (await request('products?country=GB&q=Lumiclear')).items;
    const serum = products.find(row => row.slug === 'lumiclear-target-serum');
    const cream = products.find(row => row.slug === 'lumiclear-radiance-cream');
    assert.deepEqual([serum.pricePence, cream.pricePence], [2490, 2990]);
    assert.equal((await request('products/' + serum._id + '?country=BD')).pricePence, null);
    const stockKeepingUnit = await post('admin/products', {
      name: 'Synthetic Bangladesh QA product', slug: 'p3-qa-' + suffix, sku: 'P3-' + suffix,
      pricePence: 1, stock: 0, status: 'published',
    }, owner.token);
    await patch('admin/markets/BD/products/' + stockKeepingUnit._id + '/price', {price: 240000, reason:'Synthetic BDT fixture only'}, owner.token);
    const listingPath='admin/markets/BD/products/'+stockKeepingUnit._id+'/listing';
    const baseListing=await request('products/'+stockKeepingUnit._id+'?country=BD');
    const draft={action:'draft',revision:0,description:'Isolated market listing verification',image:'/assets/serum-main.jpeg',reason:'Fixture content'};
    await patch(listingPath,{...draft,image:'javascript:alert(1)'},bdProducts.token,400);
    await patch(listingPath,draft,ukOrders.token,403);
    await patch(listingPath,draft,bdProducts.token);
    await patch(listingPath,draft,bdProducts.token,409);
    assert.equal((await request('products/'+stockKeepingUnit._id+'?country=BD')).description,baseListing.description);
    const publication={action:'publish',revision:1,ownerPassword:password,reason:'Synthetic review'};
    await patch(listingPath,publication,bdProducts.token,403);
    await patch(listingPath,publication,owner.token);
    assert.equal((await request('products/'+stockKeepingUnit._id+'?country=BD')).description,draft.description);
    assert.equal((await request('products/'+stockKeepingUnit._id+'?country=GB')).description,baseListing.description);
    await patch(listingPath,{...publication,action:'restore',revision:2},owner.token);
    assert.equal((await request('products/'+stockKeepingUnit._id+'?country=BD')).description,baseListing.description);
    await patch(listingPath,{...draft,revision:3,visible:false},bdProducts.token);
    await patch(listingPath,{...publication,revision:4},owner.token);
    await request('products/'+stockKeepingUnit._id+'?country=BD',{status:404});
    assert.ok(!(await request('products?country=BD&q='+stockKeepingUnit.slug)).items.some(item=>item._id===stockKeepingUnit._id));
    assert.equal((await request('products/'+stockKeepingUnit._id+'?country=GB'))._id,stockKeepingUnit._id);
    await patch(listingPath,{...publication,action:'restore',revision:5},owner.token);

    const locations = {};
    const batch = {};
    for (const market of ['GB', 'BD']) {
      const path = 'admin/markets/' + market;
      const locationInput={ name: names[market] + ' QA warehouse',locationCode:'QA-'+suffix.slice(0,12),
        addressDetails:{line1:'Synthetic operations address',city:market==='GB'?'London':'Dhaka',postalCode:market==='GB'?'SW1A 1AA':'1200'},
        stockLocation:'QA Rack',team:'QA test team', active:true, dispatchEnabled:true, returnsEnabled:true, developmentOnly:true, reason:'Isolated fulfilment fixture' };
      const location = await post(path + '/warehouses',locationInput,owner.token);
      await post(path+'/warehouses',locationInput,owner.token,undefined,409);
      assert.equal((await db.collection('market_warehouses').findOne({code:location.code})).addressDetails.city,locationInput.addressDetails.city);
      assert.equal((await request(path+'/launch-readiness',{token:owner.token})).checks.find(item=>item.id==='warehouse').state,'missing');
      locations[market] = location.code;
      const selected = market === 'GB' ? [serum, cream] : [stockKeepingUnit];
      for (const product of selected) {
        const batchCode = 'QA-' + market + '-' + suffix + '-' + product._id;
        batch[market] = batchCode;
        const receipt={receiptKey:randomUUID(),warehouseId:location.code,productId:product._id,batch:batchCode,expiry:'2029-05-13',received:12,verified:10,damaged:1,reason:'Synthetic receipt'};
        await post(path+'/receipts',receipt,owner.token);
        await post(path+'/receipts',receipt,owner.token);
        await post(path+'/receipts',{...receipt,verified:8},owner.token,undefined,409);
      }
      const courier = { id:'qa-courier', name:'Synthetic local courier', trackingTemplate:'https://carrier.example.invalid/track/{tracking}', active:true };
      const rate = market === 'GB' ? 350 : 7500;
      const service = { id:'qa-standard', name:'Local standard test service', courierId:courier.id, warehouseId:location.code, rate, estimate:'Sandbox estimate', prefixes:market==='GB'?['SW1']:[], active:true };
      const deliveryPolicy = { couriers:[courier], services:[service], freeDelivery:market==='GB'?{ threshold:5000, basis:'after_discount',serviceIds:[service.id] }:null,
        cod:market==='BD'?{ enabled:true, courierId:courier.id, partner:'Synthetic QA collection partner', reconciliation:'Isolated QA finance after delivery', terms:'Sandbox only. No payment will be collected.', prefixes:['12'], fee:2000, minimum:100000, maximum:800000 }:null };
      const snapshot = await request(path, { token:owner.token });
      const policyRevision = snapshot.settings?.policyRevision ?? 0;
      const body = { ownerPassword:password, sandbox:true, deliveryPolicy, policyRevision, reason:'Isolated Phase 3 scenario' };
      await patch(path + '/settings', { ...body, ownerPassword:'wrong' }, owner.token,403);
      await patch(path + '/settings', body, bdFinance.token,403);
      await patch(path + '/settings', body, owner.token);
      await patch(path + '/settings', body, owner.token,409);
    }
    const bag = async (market, ...ids) => {
      const created = await post('carts', {});
      for (const productId of ids) await post('cart/items?country=' + market, { productId, qty:1 }, undefined, created.token);
      return created.token;
    };
    const quote = (country, token, postalCode, paymentMethod = 'sandbox', status = 201) => post('checkout/quote', {country, postalCode, paymentMethod}, undefined, token,status);
    const orderForm = (country, postalCode, pricing, paymentMethod = 'sandbox') => ({
      email:'phase3-customer@example.invalid', country, deliveryAddress:{name:'Test recipient', line1:'Synthetic address',city:'Fixture city', postalCode, country, phone:'+44 7700 900123'},
      paymentMethod, idempotencyKey:randomUUID(), shippingMethod:pricing.shippingMethod, expectedTotalPence:pricing.totalPence,
    });
    const ukBag = await bag('GB', serum._id, cream._id);
    await quote('BD', ukBag, '1200', 'sandbox', 400);
    assert.equal((await quote('GB', ukBag, 'EC1 1AA')).canPlace, false);
    const ukPrice = await quote('GB', ukBag, 'SW1A 1AA');
    assert.deepEqual([ukPrice.currency, ukPrice.subtotalPence, ukPrice.shippingPence, ukPrice.totalPence], ['GBP',5480,0,5480]);
    const ukForm = orderForm('GB','SW1A 1AA',ukPrice);
    await post('checkout', {...ukForm,expectedTotalPence:1}, undefined,ukBag,400);
    await post('checkout', {...ukForm,paymentToken:'sandbox_declined'}, undefined,ukBag,400);
    const ukOrder = await post('checkout',ukForm,undefined,ukBag);
    assert.equal((await post('checkout',ukForm,undefined,ukBag))._id,ukOrder._id);
    assert.match(ukOrder.guestAccessCode,/^[\w-]{43}$/);
    assert.equal((await post('checkout',ukForm,undefined,ukBag)).guestAccessCode,ukOrder.guestAccessCode);
    const ukOrderPath = 'admin/markets/GB/orders/' + ukOrder._id;
    await request(ukOrderPath,{token:bdOrders.token,status:403});
    await request(ukOrderPath+'/delivery-address',{token:ukOrders.token,status:403});
    await patch(ukOrderPath,{status:'cancelled'},ukOrders.token);
    await patch(ukOrderPath,{status:'cancelled'},ukOrders.token);
    const ukStock = await db.collection('market_stock_lots').findOne({batch:batch.GB});
    assert.deepEqual([ukStock.verified,ukStock.reserved,ukStock.dispatched],[10,0,0]);
    const originalPrice=(await request('products/'+serum._id+'?country=GB')).pricePence;
    const priceRoute='admin/markets/GB/products/'+serum._id+'/price';
    await patch(priceRoute,{price:originalPrice+100,reason:'Isolated price update'},ukInventory.token,403);
    try {
      await patch(priceRoute,{price:originalPrice+100,reason:'Isolated price update'},owner.token);
      const repriced=await quote('GB',await bag('GB',serum._id,cream._id),'SW1A 1AA');
      assert.equal(repriced.totalPence,ukPrice.totalPence+100);
      assert.equal((await request(ukOrderPath,{token:owner.token})).totalPence,ukPrice.totalPence);
      assert.equal((await request('admin/markets/GB/products/'+serum._id+'/summary',{token:owner.token})).items[0].action,'market_price_changed');
    } finally {
      await patch(priceRoute,{price:originalPrice,reason:'Restore isolated fixture price'},owner.token);
    }
    const customerEmail = 'phase3-account-' + suffix + '@example.invalid';
    const account = await auth.finish('auth/register', { status:201, body:await post('auth/register',{ name:'Synthetic test customer',email:customerEmail,password}) });
    const customerToken = account.body.access_token;
    const accountBag = await bag('GB',serum._id);
    await post('cart/claim?country=GB',{},customerToken,accountBag);
    const accountQuote = await post('checkout/quote',{country:'GB',postalCode:'SW1A 1AA',paymentMethod:'sandbox'},customerToken,accountBag);
    const accountOrder = await post('checkout',{...orderForm('GB','SW1A 1AA',accountQuote),email:customerEmail},customerToken,accountBag);
    assert.ok((await request('orders',{token:customerToken})).some(row => row._id === accountOrder._id));
    await patch('admin/markets/GB/orders/'+accountOrder._id,{status:'cancelled'},ukOrders.token);

    const bankSetup='admin/markets/GB/bank-transfer';
    const bankOwner=await staff('bank-owner','SUPER_ADMIN');
    const bankSettings={password,enabled:true,holdHours:4,instructions:'Isolated QA instructions. Do not send money.'};
    await post(bankSetup,bankSettings,ukFinance.token,undefined,403);
    const bankProbe=await bag('GB',cream._id);
    const unconfigured=await quote('GB',bankProbe,'SW1A 1AA','BANK_TRANSFER');
    if(!unconfigured.paymentMethods.bank.enabled)assert.equal(unconfigured.canPlace,false);
    assert.equal((await post(bankSetup,bankSettings,bankOwner.token)).sandboxEnabled,true);
    const bankQuote=await quote('GB',bankProbe,'SW1A 1AA','BANK_TRANSFER');
    assert.equal(bankQuote.canPlace,true);
    assert.ok(!JSON.stringify(bankQuote).includes(bankSettings.instructions));
    const bankBody=orderForm('GB','SW1A 1AA',bankQuote,'BANK_TRANSFER');
    const bankOrder=await post('checkout',bankBody,undefined,bankProbe);
    assert.equal((await post('checkout',bankBody,undefined,bankProbe))._id,bankOrder._id);
    const bankLot=()=>db.collection('market_stock_lots').findOne({batch:batch.GB});
    const bankHeld=await bankLot();
    assert.deepEqual([bankHeld.verified,bankHeld.reserved,bankHeld.dispatched],[10,1,0]);
    assert.equal(bankOrder.paymentStatus,'pending');
    assert.equal(bankOrder.bankTransfer.instructions,bankSettings.instructions);
    const bankPath='admin/markets/GB/finance/'+bankOrder._id;
    await request(bankPath,{token:ukFinance.token,status:403});
    await stepUp(ukFinance.token);
    await request(bankPath,{token:ukOrders.token,status:403});
    await request(bankPath,{token:bdFinance.token,status:403});
    const bankReport={orderReference:bankOrder.reference,accessCode:bankOrder.guestAccessCode,bankReference:'Customer test '+suffix};
    await post('guest-orders/bank-transfer/report',{...bankReport,accessCode:'invalid'},undefined,undefined,404);
    await post('guest-orders/bank-transfer/report',bankReport);
    assert.equal((await request(bankPath,{token:ukFinance.token})).paymentStatus,'pending');
    const ukReceivedOn=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const bankReceipt={reference:'BANK-'+suffix,amountMinor:bankQuote.totalPence,receivedOn:ukReceivedOn};
    await post(bankPath+'/bank-receipt',{...bankReceipt,receivedOn:'2000-02-30'},ukFinance.token,undefined,400);
    assert.equal((await post(bankPath+'/bank-receipt',{...bankReceipt,reference:'SHORT-'+suffix,amountMinor:bankQuote.totalPence-1},ukFinance.token)).status,'mismatch');
    assert.equal((await request(bankPath,{token:ukFinance.token})).paymentStatus,'pending');
    assert.equal((await post(bankPath+'/bank-receipt',bankReceipt,ukFinance.token)).status,'confirmed');
    assert.equal((await post(bankPath+'/bank-receipt',bankReceipt,ukFinance.token)).status,'confirmed');
    assert.equal((await request(bankPath,{token:ukFinance.token})).paymentStatus,'sandbox_confirmed');
    const bankConfirmed=await bankLot();
    assert.deepEqual([bankConfirmed.verified,bankConfirmed.reserved,bankConfirmed.dispatched],[10,1,0]);
    assert.equal(await db.collection('audit_logs').countDocuments({recordId:bankOrder._id,action:'bank_transfer_confirmed'}),1);
    await patch('admin/markets/GB/orders/'+bankOrder._id,{status:'cancelled'},ukOrders.token);
    const lateBag=await bag('GB',cream._id);
    const lateQuote=await quote('GB',lateBag,'SW1A 1AA','BANK_TRANSFER');
    const lateBank=await post('checkout',orderForm('GB','SW1A 1AA',lateQuote,'BANK_TRANSFER'),undefined,lateBag);
    await patch('admin/markets/GB/orders/'+lateBank._id,{status:'cancelled'},ukOrders.token);
    assert.equal((await post('admin/markets/GB/finance/'+lateBank._id+'/bank-receipt',{...bankReceipt,reference:'LATE-'+suffix},ukFinance.token)).status,'late');
    const bankReleased=await bankLot();
    assert.deepEqual([bankReleased.verified,bankReleased.reserved,bankReleased.dispatched],[10,0,0]);
    const bankFinance=await request('admin/markets/GB/finance?dataset=test&method=BANK_TRANSFER&q='+bankOrder.reference,{token:ukFinance.token});
    assert.equal(bankFinance.currency,'GBP');
    assert.equal(bankFinance.items[0].reference,bankOrder.reference);
    assert.equal((await request('admin/markets/GB/finance?q='+bankOrder.reference,{token:ukFinance.token})).total,0);
    assert.equal((await request('admin/markets/GB/finance/payouts',{token:ukFinance.token})).available,false);

    const bdBag = await bag('BD', stockKeepingUnit._id);
    const badArea = await quote('BD',bdBag,'9000','sandbox_cod');
    assert.equal(badArea.paymentMethods.cod.eligible,false);
    const bdPrice = await quote('BD',bdBag,'1200','sandbox_cod');
    assert.deepEqual([bdPrice.currency,bdPrice.paymentFeePence,bdPrice.totalPence], ['BDT',2000,249500]);
    const bdOrder = await post('checkout',orderForm('BD','1200',bdPrice,'sandbox_cod'),undefined,bdBag);
    const heldBatch=await db.collection('market_stock_lots').findOne({batch:batch.BD});
    assert.deepEqual([heldBatch.verified,heldBatch.reserved,heldBatch.dispatched],[10,1,0]);
    await post('checkout',{...orderForm('BD','SW1A 1AA',bdPrice,'sandbox_cod')},undefined,await bag('BD',stockKeepingUnit._id),400);
    assert.equal(bdOrder.paymentStatus,'pending');
    const bdOrderPath = 'admin/markets/BD/orders/' + bdOrder._id;
    const picking=await request(bdOrderPath+'/picking',{token:bdInventory.token});
    assert.equal(picking.items[0].batch,batch.BD);
    assert.equal(picking.items[0].expired,false);
    await post('admin/markets/BD/lots/'+picking.items[0].lotId+'/adjust',{action:'quarantine',quantity:10,reason:'Isolated reservation constraint'},bdInventory.token,undefined,400);
    await request(bdOrderPath,{token:ukOrders.token,status:403});
    await post(bdOrderPath+'/collection',{reference:'QA-'+suffix},bdOrders.token,undefined,403);
    await post(bdOrderPath+'/collection',{reference:'QA-'+suffix},bdFinance.token,undefined,403);
    await stepUp(bdFinance.token);
    await post(bdOrderPath+'/collection',{reference:'QA-'+suffix},bdFinance.token,undefined,400);
    await post(bdOrderPath+'/packing',{action:'start'},bdInventory.token);
    await post(bdOrderPath+'/packing',{action:'confirm',items:[{lotId:picking.items[0].lotId,quantity:1}]},bdInventory.token);
    const bdPacked=await db.collection('market_stock_lots').findOne({batch:batch.BD});
    assert.deepEqual([bdPacked.verified,bdPacked.reserved,bdPacked.dispatched],[10,1,0]);
    await post(bdOrderPath+'/shipment',{action:'book',serviceId:bdPrice.shippingMethod,bookingReference:'P3 BD booking',trackingReference:'P3 TEST'},bdOrders.token);
    await patch(bdOrderPath,{status:'dispatched',warehouseId:locations.GB,courierId:'qa-courier',trackingReference:'P3 TEST'},bdOrders.token,400);
    await patch(bdOrderPath,{status:'dispatched',warehouseId:locations.BD,courierId:'qa-courier',deliveryEvidence:'Synthetic pickup docket'},bdOrders.token);
    assert.equal((await request(bdOrderPath,{token:bdOrders.token})).deliveryState,'handed_to_courier');
    assert.equal((await request('admin/markets/BD/orders?tab=handed_over&q='+bdOrder.reference,{token:bdOrders.token})).total,1);
    assert.equal((await request('admin/markets/BD/orders?tab=in_transit&q='+bdOrder.reference,{token:bdOrders.token})).total,0);
    await patch(bdOrderPath,{trackingReference:'P3 TEST UPDATE'},bdOrders.token);
    await patch(bdOrderPath,{deliveryState:'attempted'},bdOrders.token,400);
    await patch(bdOrderPath,{deliveryState:'attempted',deliveryEvidence:'Synthetic carrier attempted scan',deliveryLocation:'Recorded carrier sorting centre'},bdOrders.token);
    assert.equal((await request(bdOrderPath,{token:bdOrders.token})).deliveryState,'attempted');
    const delivered = await patch(bdOrderPath,{status:'delivered',deliveryEvidence:'Synthetic signed delivery record'},bdOrders.token);
    assert.equal(delivered.status,'saved');
    const detail = await request(bdOrderPath,{token:bdOrders.token});
    assert.equal(detail.paymentStatus,'pending');
    assert.equal(detail.codReconciliation,'awaiting_reconciliation');
    assert.equal(detail.totalPence,undefined);
    assert.match(detail.trackingUrl,/P3%20TEST%20UPDATE$/);
    const settledOn = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const report={reference:'QA-'+suffix,amountMinor:bdPrice.totalPence,settledOn};
    const financePath='admin/markets/BD/finance/'+bdOrder._id;
    await post(financePath+'/cash-receipt',report,bdFinance.token,undefined,400);
    const courierReport={reference:'COURIER-'+suffix,amountMinor:bdPrice.totalPence,reportedOn:settledOn};
    await post(financePath+'/courier-report',courierReport,ukFinance.token,undefined,403);
    await post(financePath+'/courier-report',{...courierReport,reference:'COURIER-SHORT-'+suffix,amountMinor:bdPrice.totalPence-1000},bdFinance.token);
    assert.equal((await request(financePath,{token:bdFinance.token})).courierCollection.difference,-1000);
    await post(financePath+'/cash-receipt',report,bdFinance.token,undefined,400);
    await post(financePath+'/courier-report',courierReport,bdFinance.token);
    await post(financePath+'/courier-report',courierReport,bdFinance.token);
    assert.equal((await request(bdOrderPath,{token:bdOrders.token})).paymentStatus,'pending');
    await post(bdOrderPath+'/collection',{...report,amountMinor:1},bdFinance.token,undefined,400);
    await post(bdOrderPath+'/collection',{...report,settledOn:'2000-01-01'},bdFinance.token,undefined,400);
    const discrepancy={...report,reference:report.reference+'-short',amountMinor:bdPrice.totalPence-1000,recordDiscrepancy:true};
    assert.equal((await post(bdOrderPath+'/collection',discrepancy,bdFinance.token)).status,'collection_exception');
    assert.equal((await post(bdOrderPath+'/collection',discrepancy,bdFinance.token)).status,'collection_exception');
    assert.equal((await request(bdOrderPath,{token:bdOrders.token})).paymentStatus,'pending');
    await post(financePath+'/cash-receipt',report,bdFinance.token);
    await post(financePath+'/cash-receipt',report,bdFinance.token);
    assert.equal((await db.collection('orders').findOne({reference:bdOrder.reference})).payment.status,'sandbox_collected');
    await post(bdOrderPath+'/collection',{...report,reference:'different'},bdFinance.token,undefined,409);
    const reconciliation=await request('admin/markets/BD/reconciliation',{token:bdFinance.token});
    assert.equal(reconciliation.items.find(item=>item._id===bdOrder._id).collection.amountMinor,bdPrice.totalPence);
    const localLot = await db.collection('market_stock_lots').findOne({batch:batch.BD});
    assert.deepEqual([localLot.verified,localLot.reserved,localLot.dispatched,localLot.damaged,localLot.quarantined],[9,0,1,1,1]);
    assert.deepEqual(await db.collection('market_stock_lots').findOne({batch:batch.GB}),ukStock);
    const concurrent = await Promise.all([post('carts',{}),post('carts',{})]);
    for (const entry of concurrent) await post('cart/items?country=BD',{productId:stockKeepingUnit._id,qty:9},undefined,entry.token);
    const raceQuotes = await Promise.all(concurrent.map(entry=>quote('BD',entry.token,'1200')));
    const race = await Promise.all(concurrent.map((entry,index)=>fetch(base+'/checkout',{
      method:'POST',headers:{'content-type':'application/json','x-cart-token':entry.token},
      body:JSON.stringify(orderForm('BD','1200',raceQuotes[index])),
    })));
    assert.deepEqual(race.map(result=>result.status).sort(),[201,400]);
    const accepted = await race.find(reply=>reply.status===201).json();
    await patch('admin/markets/BD/orders/'+accepted._id,{status:'cancelled'},bdOrders.token);
    assert.deepEqual(await db.collection('market_stock_lots').findOne({batch:batch.BD}),localLot);
    assert.equal((await request('admin/markets/BD',{token:owner.token})).metrics.revenue,0);
    await post('payment-events/BD/unconfigured',{},undefined,undefined,404);
    const providerEvidence=await verifyProviderContract(connection);
    const {insertedId:enquiryId}=await db.collection('enquiries').insertOne({marketCode:'BD',status:'new',email:bdOrder.email,name:'Synthetic contact',createdAt:new Date()});
    await stepUp(bdSupport.token);
    const linkPath='admin/markets/BD/enquiries/'+enquiryId+'/order-link';
    await patch(linkPath,{reference:ukOrder.reference},bdSupport.token,404);
    await patch(linkPath,{reference:bdOrder.reference},bdSupport.token);
    assert.equal((await request('admin/markets/BD/enquiries/'+enquiryId,{token:bdSupport.token})).linkedOrder.reference,bdOrder.reference);
    const jobs = db.collection('order_notification_jobs');
    for (let tries = 0; tries < 50 && await jobs.countDocuments({orderId:bdOrder._id,status:'captured_test_email'}) < 6; tries++) await pause(350);
    const captured = await jobs.find({orderId:bdOrder._id}).toArray();
    assert.deepEqual(captured.map(job=>job.event).sort(),['delivered','dispatched','paymentConfirmed','placed','trackingUpdated','trackingUpdated']);
    assert.ok(captured.every(job=>job.status==='captured_test_email'));
    assert.match(await mail('order-notification:'+captured.find(job=>job.event==='paymentConfirmed')._id), /Subject: .*Sandbox|Subject: =\?UTF-8/i);
    const guest={reference:bdOrder.reference,accessCode:bdOrder.guestAccessCode};
    const guestRecord=await post('guest-orders/access',guest,undefined,undefined,200);
    assert.equal(guestRecord.trackingReference,'P3 TEST UPDATE');
    assert.deepEqual(guestRecord.timeline.map(event=>event.status),['placed','payment_on_delivery','preparing','packed','handed_to_courier','attempted','delivered','payment_confirmed']);
    assert.deepEqual(guestRecord.timeline.filter(event=>event.location).map(event=>event.location),['Recorded carrier sorting centre']);
    const carrierAudit=await db.collection('order_events').findOne({orderId:bdOrder._id,action:'delivery_attempted'});
    assert.equal(carrierAudit.shipment.timeZone,'Asia/Dhaka');
    assert.equal(carrierAudit.shipment.evidenceState,'recorded');
    assert.ok(!JSON.stringify(guestRecord).includes(carrierAudit.evidence));
    assert.equal((await request('admin/markets/BD/analytics?days=7',{token:bdFinance.token})).sales.net,0);
    await request('admin/markets/GB/analytics',{token:bdFinance.token,status:403});
    for(const field of ['email','address','deliveryAddress','customerId','guestAccessCode','collection'])assert.equal(guestRecord[field],undefined);
    await post('guest-orders/access',{...guest,accessCode:ukOrder.guestAccessCode},undefined,undefined,404);
    const returnRequest={type:'return',productId:stockKeepingUnit._id,quantity:1,reason:'Test return for inspection'};
    await post('guest-orders/requests',{reference:guest.reference,accessCode:ukOrder.guestAccessCode,request:returnRequest},undefined,undefined,404);
    const returnCase = await post('guest-orders/requests',{...guest,request:returnRequest});
    await post('guest-orders/requests',{...guest,request:returnRequest},undefined,undefined,400);
    const listCase = async tab => (await request('admin/markets/BD/orders?tab='+tab,{token:bdOrders.token})).items.some(row=>row._id===bdOrder._id);
    assert.equal(await listCase('return_requested'),true);
    await stepUp(bdOrders.token);
    const changeCase = (action, options) => post('admin/markets/BD/returns/'+returnCase.id+'/action',{action,reason:'Controlled sandbox return',...options},bdOrders.token);
    await post('admin/markets/GB/returns/'+returnCase.id+'/action',{action:'authorise',reason:'Isolated fixture'},ukOrders.token,undefined,403);
    await changeCase('authorise');
    await changeCase('receive');
    const receivedInQuarantine=await db.collection('market_stock_lots').findOne({batch:'return-'+returnCase.id});
    assert.deepEqual([receivedInQuarantine.verified,receivedInQuarantine.quarantined],[0,1]);
    await changeCase('inspect',{disposition:'quarantine'});
    await post('admin/markets/BD/returns/'+returnCase.id+'/action',{action:'approveRefund',amountPence:1000,reason:'Sandbox test refund'},bdFinance.token);
    assert.equal(await listCase('refund_pending'),true);
    await post('admin/markets/BD/returns/'+returnCase.id+'/action',{action:'recordTestRefund',reference:'REFUND-'+suffix,reason:'Test settlement'},bdFinance.token);
    assert.equal(await listCase('refunded'),true);
    assert.equal((await post('guest-orders/access',guest,undefined,undefined,200)).requests[0].status,'sandbox_refund_recorded');
    const bdReadiness=await request('admin/markets/BD/launch-readiness',{token:bdOrders.token});
    assert.equal(bdReadiness.liveCheckout,false);
    assert.equal(bdReadiness.checks.find(item=>item.id==='prices').state,'missing');
    for(const check of ['warehouse','stock','shipping','cod'])assert.equal(bdReadiness.checks.find(item=>item.id===check).state,'missing');
    const completedReturns=await request('admin/markets/BD/returns?dataset=sandbox&queue=completed',{token:bdFinance.token});
    assert.ok(completedReturns.items.some(item=>item._id===returnCase.id));
    await request('admin/markets/GB/launch-readiness',{token:bdOrders.token,status:403});
    assert.equal((await db.collection('market_stock_lots').findOne({batch:batch.BD})).verified,9);
    const hold=await db.collection('market_stock_lots').findOne({batch:'return-'+returnCase.id});
    const restore='admin/markets/BD/lots/'+hold._id+'/adjust';
    const adjustment={action:'verify_return',quantity:1,targetLotId:String(localLot._id),reason:'Verified original batch and sealed packaging'};
    await post(restore,{...adjustment,targetLotId:String(ukStock._id)},bdInventory.token,undefined,400);
    await post(restore,adjustment,bdOrders.token,undefined,403);
    await post(restore,adjustment,bdInventory.token);
    await post(restore,adjustment,bdInventory.token,undefined,400);
    assert.equal((await db.collection('market_stock_lots').findOne({_id:hold._id})).quarantined,0);
    assert.equal((await db.collection('market_stock_lots').findOne({batch:batch.BD})).verified,10);
    const movements=await request('admin/markets/BD/inventory-history?productId='+stockKeepingUnit._id,{token:bdInventory.token});
    const lifecycle=movements.items.filter(item=>item.orderId===bdOrder._id);
    assert.deepEqual(lifecycle.map(row=>row.type).sort(),['dispatched','reserved','return_quarantined','return_released_from_quarantine','return_verified']);
    assert.ok(lifecycle.every(row=>row.sku && row.batch && row.warehouseId && row.actor && row.movementRef));
    await request('admin/markets/GB/inventory-history',{token:bdInventory.token,status:403});
    await request('admin/markets/BD/stock-batches?productId='+stockKeepingUnit._id,{token:ukInventory.token,status:403});
    await request('admin/markets/GB/stock-batches?productId='+serum._id,{token:bdInventory.token,status:403});

    const stage2='stage2-'+suffix.slice(0,8);
    const separateWarehouse=await post('admin/markets/GB/warehouses',{
      name:'UK Stage 2 isolated second warehouse',locationCode:'S2-'+suffix.slice(0,12),
      addressDetails:{line1:'Synthetic second location',city:'London',postalCode:'SW1A 1AA'},
      stockLocation:'Isolated rack',team:'Isolated QA',active:true,dispatchEnabled:true,developmentOnly:true,reason:stage2,
    },owner.token);
    const splitA=await post('admin/products',{name:'Isolated split bag A',sku:stage2+'-A',slug:stage2+'-a',pricePence:1000,status:'published',stock:999},owner.token);
    const splitB=await post('admin/products',{name:'Isolated split bag B',sku:stage2+'-B',slug:stage2+'-b',pricePence:1000,status:'published'},owner.token);
    assert.equal((await request('products/'+splitA._id+'?country=GB')).stock,0,'Shared stock is ignored by managed checkout');
    const receiveSplit=(productId,warehouseId,received,label,expiry='2029-05-13',status=201)=>post('admin/markets/GB/receipts',{
      productId,warehouseId,batch:stage2+label,expiry,received,verified:received,damaged:0,reason:stage2,
    },ukInventory.token,undefined,status);
    await receiveSplit(splitA._id,locations.GB,7,'-A', '2020-01-01',400);
    await receiveSplit(splitA._id,locations.GB,7,'-A');
    await receiveSplit(splitB._id,separateWarehouse.code,3,'-B');
    const splitBag=await bag('GB',splitA._id,splitB._id);
    await quote('GB',splitBag,'SW1A 1AA','sandbox',400);
    await receiveSplit(splitA._id,separateWarehouse.code,2,'-A2');
    const availability=(await request('admin/markets/GB',{token:owner.token})).products.find(row=>row._id===splitA._id);
    assert.deepEqual([availability.onHand,availability.available,availability.singleWarehouse],[9,9,7]);
    assert.deepEqual(availability.byWarehouse.map(row=>row.ready).sort((a,b)=>a-b),[2,7]);
    assert.equal((await request('products/'+splitA._id+'?country=GB')).stock,7);
    const twoBag=await post('carts',{});
    await post('cart/items?country=GB',{productId:splitA._id,qty:2},undefined,twoBag.token);
    const twoLot=await db.collection('market_stock_lots').findOne({productId:splitA._id,warehouseId:locations.GB});
    assert.deepEqual([twoLot.verified,twoLot.reserved],[7,0]);
    const twoQuote=await quote('GB',twoBag.token,'SW1A 1AA');
    const twoOrder=await post('checkout',orderForm('GB','SW1A 1AA',twoQuote),undefined,twoBag.token);
    const twoHeld=await db.collection('market_stock_lots').findOne({_id:twoLot._id});
    assert.deepEqual([twoHeld.verified,twoHeld.reserved],[7,2]);
    const splitOrderPath='admin/markets/GB/orders/'+twoOrder._id;
    await patch(splitOrderPath,{status:'cancelled'},ukOrders.token);
    await patch(splitOrderPath,{status:'cancelled'},ukOrders.token);
    const twoReleased=await db.collection('market_stock_lots').findOne({_id:twoLot._id});
    assert.deepEqual([twoReleased.verified,twoReleased.reserved],[7,0]);

    await db.collection('inventory_events').insertMany(Array.from({length:61},(_,index)=>({
      movementRef:stage2+'-page-'+index, marketCode:'GB',productId:splitA._id,warehouseId:locations.GB,
      sku:splitA.sku,batch:stage2+'-pagination',quantity:1,delta:0,type:'received',reason:stage2+' search '+index,createdAt:new Date(),
    })));
    const filter='admin/markets/GB/inventory-history?productId='+splitA._id+'&warehouseId='+locations.GB+'&type=received&batch='+stage2+'-pagination';
    const pages=await Promise.all([1,2,3].map(page=>request(filter+'&page='+page,{token:ukInventory.token})));
    assert.deepEqual(pages.map(page=>page.items.length),[25,25,11]);
    assert.equal(new Set(pages.flatMap(page=>page.items.map(item=>item._id))).size,61);
    assert.equal(pages[2].total,61);
    assert.equal((await request(filter+'&page=1&q=search%2060',{token:ukInventory.token})).total,1);
    await request(filter+'&page=1',{token:bdInventory.token,status:403});
    for (let tries=0; tries<40 && !await jobs.findOne({orderId:bdOrder._id,event:'refundCompleted',status:'captured_test_email'}); tries++) await pause(350);
    assert.ok(await jobs.findOne({orderId:bdOrder._id,event:'refundCompleted',status:'captured_test_email'}));
    const ukDeliveryBag=await bag('GB',splitA._id);
    const ukDeliveryQuote=await quote('GB',ukDeliveryBag,'SW1A 1AA');
    const ukDeliveryForm=orderForm('GB','SW1A 1AA',ukDeliveryQuote);
    const [ukDelivery,ukDuplicate]=await Promise.all([post('checkout',ukDeliveryForm,undefined,ukDeliveryBag),post('checkout',ukDeliveryForm,undefined,ukDeliveryBag)]);
    assert.equal(ukDelivery._id,ukDuplicate._id);
    const deliveryPath='admin/markets/GB/orders/'+ukDelivery._id;
    const packedStock=()=>db.collection('market_stock_lots').findOne({_id:twoLot._id}).then(row=>[row.verified,row.reserved,row.dispatched]);
    const ukHeld=await packedStock();
    assert.deepEqual(ukHeld,[7,1,0]);
    await request('admin/markets/BD/orders?tab=awaiting_packing&q='+ukDelivery.reference,{token:bdOrders.token}).then(result=>assert.equal(result.total,0));
    await request(deliveryPath,{token:bdOrders.token,status:403});
    await request(deliveryPath+'/payment',{token:ukOrders.token,status:403});
    await request(deliveryPath+'/payment',{token:owner.token,status:403});
    await post(deliveryPath+'/shipment',{action:'pickup'},ukInventory.token,undefined,403);
    await post(deliveryPath+'/packing',{action:'start'},ukInventory.token);
    const pickUK=(await request(deliveryPath+'/picking',{token:ukInventory.token})).items;
    const packedItems=pickUK.map(item=>({lotId:item.lotId,quantity:item.qty}));
    await post(deliveryPath+'/packing',{action:'confirm',items:[]},ukInventory.token,undefined,400);
    await post(deliveryPath+'/packing',{action:'issue',issue:'partial',note:'Isolated partial packing report'},ukInventory.token);
    assert.equal((await request('admin/markets/GB/orders?tab=problems&q='+ukDelivery.reference,{token:ukOrders.token})).total,1);
    await post(deliveryPath+'/packing',{action:'confirm',items:packedItems},ukInventory.token,undefined,400);
    await post(deliveryPath+'/packing',{action:'resume'},ukInventory.token);
    const originalExpiry=twoLot.expiresAt;
    await db.collection('market_stock_lots').updateOne({_id:twoLot._id},{$set:{expiresAt:new Date(0)}});
    try{
      await post(deliveryPath+'/packing',{action:'confirm',items:packedItems},ukInventory.token,undefined,400);
    }finally{
      await db.collection('market_stock_lots').updateOne({_id:twoLot._id},{$set:{expiresAt:originalExpiry}});
    }
    await post(deliveryPath+'/packing',{action:'confirm',items:packedItems},ukInventory.token);
    assert.deepEqual(await packedStock(),ukHeld);
    await patch(deliveryPath,{status:'dispatched',deliveryEvidence:'Attempt before booking'},ukOrders.token,400);
    await post(deliveryPath+'/shipment',{action:'problem',note:'Courier portal was unavailable in this synthetic scenario'},ukOrders.token);
    assert.equal((await request('admin/markets/GB/orders?tab=shipment_issue&q='+ukDelivery.reference,{token:ukOrders.token})).total,1);
    await post(deliveryPath+'/shipment',{action:'book',serviceId:ukDeliveryQuote.shippingMethod},ukOrders.token,undefined,400);
    await post(deliveryPath+'/shipment',{action:'book',serviceId:ukDeliveryQuote.shippingMethod,bookingReference:'Isolated UK booking '+suffix,labelReference:'Isolated label',weightGrams:250},ukOrders.token);
    await post(deliveryPath+'/shipment',{action:'pickup'},ukOrders.token);
    assert.deepEqual(await packedStock(),ukHeld);
    const handover={status:'dispatched',deliveryEvidence:'Isolated actual pickup record'};
    await Promise.all([patch(deliveryPath,handover,ukOrders.token),patch(deliveryPath,handover,ukOrders.token)]);
    const ukSent=await packedStock();
    assert.deepEqual(ukSent,[6,0,1]);
    assert.equal(await db.collection('inventory_events').countDocuments({orderId:ukDelivery._id,type:'dispatched'}),1);
    await patch(deliveryPath,{status:'cancelled'},ukOrders.token,400);
    await patch(deliveryPath,{deliveryState:'failed',deliveryEvidence:'Isolated failed-delivery notice'},ukOrders.token);
    assert.equal((await request('admin/markets/GB/orders?tab=problems&q='+ukDelivery.reference,{token:ukOrders.token})).total,1);
    assert.notEqual((await request(deliveryPath,{token:ukOrders.token})).status,'delivered');
    const lookup={reference:ukDelivery.reference,accessCode:ukDelivery.guestAccessCode};
    const failed=await post('guest-orders/access',lookup,undefined,undefined,200);
    assert.equal(failed.timeline.at(-1).status,'failed');
    assert.equal(Boolean(failed.trackingReference),false);
    await patch(deliveryPath,{deliveryState:'out_for_delivery',deliveryEvidence:'Isolated reattempt notice'},ukOrders.token);
    await patch(deliveryPath,{status:'delivered',deliveryEvidence:'Isolated delivered notice'},ukOrders.token);
    const ukDelivered=await packedStock();
    assert.deepEqual(ukDelivered,ukSent);
    const deliveredUK=await post('guest-orders/access',lookup,undefined,undefined,200);
    const ukEvents=await db.collection('order_events').find({orderId:ukDelivery._id,action:{$in:['order_processing','order_packed','order_dispatched','delivery_failed','delivery_out_for_delivery','order_delivered']}}).sort({createdAt:1,_id:1}).toArray();
    assert.deepEqual(deliveredUK.timeline.map(entry=>entry.status),['placed','payment_confirmed','preparing','packed','handed_to_courier','failed','out_for_delivery','delivered']);
    assert.deepEqual(deliveredUK.timeline.slice(2).map(entry=>entry.time),ukEvents.map(entry=>entry.createdAt.toISOString()));
    await stepUp(owner.token);
    assert.equal((await request(deliveryPath+'/payment',{token:owner.token})).reference,ukDelivery.reference);
    const paginationRef='STAGE3-PAGE-'+suffix;
    await db.collection('orders').insertMany(Array.from({length:51},(_,index)=>({reference:paginationRef+'-'+index,marketCode:'GB',country:'GB',status:'pending',sandbox:true,createdAt:new Date(),customerId:'paging-'+suffix,idempotencyKey:String(index)})));
    const orderPages=await Promise.all([1,2,3].map(page=>request('admin/markets/GB/orders?tab=new&q='+paginationRef+'&page='+page,{token:ukOrders.token})));
    assert.deepEqual(orderPages.map(result=>result.items.length),[20,20,11]);
    assert.equal(new Set(orderPages.flatMap(result=>result.items.map(row=>row._id))).size,51);
    await db.collection('orders').deleteMany({marketCode:'GB',sandbox:true,customerId:'paging-'+suffix});
    const returnBag=await bag('GB',splitA._id);
    const returnQuote=await quote('GB',returnBag,'SW1A 1AA');
    const returnParcel=await post('checkout',orderForm('GB','SW1A 1AA',returnQuote),undefined,returnBag);
    const returnPath='admin/markets/GB/orders/'+returnParcel._id;
    const revoked=await staff('revoked-packer','MARKET_STAFF',{GB:['inventory']});
    await post(returnPath+'/packing',{action:'start'},revoked.token);
    const revokedUser=await db.collection('users').findOne({email:revoked.email});
    const teamOwner=await staff('role-review-owner','SUPER_ADMIN');
    await patch('admin/markets/staff/'+revokedUser._id,{ownerPassword:password,assignments:{}},teamOwner.token);
    const returnedItems=(await request(returnPath+'/picking',{token:ukInventory.token})).items.map(item=>({lotId:item.lotId,quantity:item.qty}));
    await post(returnPath+'/packing',{action:'confirm',items:returnedItems},revoked.token,undefined,401);
    await post(returnPath+'/packing',{action:'confirm',items:returnedItems},ukInventory.token);
    await post(returnPath+'/shipment',{action:'book',serviceId:returnQuote.shippingMethod,bookingReference:'Isolated return parcel '+suffix},ukOrders.token);
    await patch(returnPath,{status:'dispatched',deliveryEvidence:'Isolated pickup of returned parcel'},ukOrders.token);
    const afterReturnParcelDispatch=await packedStock();
    await patch(returnPath,{deliveryState:'refused',deliveryEvidence:'Isolated customer refused the parcel'},ukOrders.token);
    await patch(returnPath,{deliveryState:'returned_to_sender',deliveryEvidence:'Isolated return-to-sender scan'},ukOrders.token);
    assert.deepEqual(await packedStock(),afterReturnParcelDispatch);
    const returnedView=await post('guest-orders/access',{reference:returnParcel.reference,accessCode:returnParcel.guestAccessCode},undefined,undefined,200);
    assert.deepEqual(returnedView.timeline.slice(-2).map(row=>row.status),['refused','returned_to_sender']);
    const refusedReturnRequest=await post('guest-orders/requests',{reference:returnParcel.reference,accessCode:returnParcel.guestAccessCode,request:{type:'return',productId:splitA._id,quantity:1,reason:'Isolated refused parcel'}});
    assert.equal(refusedReturnRequest.status,'requested');
    await writeFile(resolve(__dirname,'../../tmp/stage3-order-results.json'),JSON.stringify({uk:{held:ukHeld,packed:ukHeld,handedOver:ukSent,delivered:ukDelivered,timeline:deliveredUK.timeline.map(event=>event.status),paging:orderPages.map(row=>row.items.length)},bd:{held:[10,1,0],packed:[bdPacked.verified,bdPacked.reserved,bdPacked.dispatched],delivered:[localLot.verified,localLot.reserved,localLot.dispatched],paymentAfterDelivery:detail.paymentStatus},duplicateCheckout:true,duplicateHandover:true,bookingProblem:true,crossMarket:true,refusedAndBackToSender:true,revokedPackerRejected:true},null,2));
    if(process.env.PHASE3_BROWSER_FIXTURE==='true'){
      const previewOwner=await staff('visual-review-owner','SUPER_ADMIN');
      await writeFile(resolve(__dirname,'../../tmp/phase3-browser-fixture.json'), JSON.stringify({ownerToken:previewOwner.token,ownerPassword:password,serumId:serum._id,creamId:cream._id,bdId:stockKeepingUnit._id,bdOrder:bdOrder.reference,guest,stage2:{warehouseId:locations.GB,warehouseName:names.GB+' QA warehouse',productId:splitA._id,productName:splitA.name,orderId:twoOrder._id,orderReference:twoOrder.reference,bdOrderId:bdOrder._id,bdReturnId:returnCase.id,historySearch:stage2+'-pagination'}}),{mode:0o600});
      await writeFile(resolve(__dirname,'../../tmp/stage3-browser-fixture.json'),JSON.stringify({owner:previewOwner.token,password,ukInventory:ukInventory.token,ukOrders:ukOrders.token,ukFinance:ukFinance.token,bdOrders:bdOrders.token,bdFinance:bdFinance.token,customerToken,ukProduct:splitA._id,bdProduct:stockKeepingUnit._id,ukReceipt:lookup,bdReceipt:guest,bdOrderId:bdOrder._id,bdReturnId:returnCase.id,bdConfirmedTotal:bdPrice.totalPence,bankOrder:bankOrder.reference}),{mode:0o600});
    }
    const evidence={stage2:{gb:{physical:availability.onHand,ready:availability.available,oneWarehouse:availability.singleWarehouse,locations:availability.byWarehouse.map(row=>row.ready),before:[twoLot.verified,twoLot.reserved],held:[twoHeld.verified,twoHeld.reserved],released:[twoReleased.verified,twoReleased.reserved]},mixedBagDenied:true,historyPages:pages.map(page=>page.items.length),existingOrderTotal:ukPrice.totalPence},bd:{received:{onHand:10,reserved:0},placed:{onHand:heldBatch.verified,reserved:heldBatch.reserved},delivered:{onHand:localLot.verified,reserved:localLot.reserved},afterVerifiedReturn:{onHand:10,reserved:0},codTotal:bdPrice.totalPence,ledger:lifecycle.map(({type,quantity,delta,reservedDelta})=>({type,quantity,delta,reservedDelta}))},...providerEvidence};
    await writeFile(resolve(__dirname,'../../tmp/commerce-audit-observed.json'),JSON.stringify(evidence,null,2));
    await writeFile(resolve(__dirname,'../../tmp/stage4-finance-results.json'),JSON.stringify({bank:{amountMinor:bankQuote.totalPence,held:[bankHeld.verified,bankHeld.reserved,bankHeld.dispatched],confirmed:[bankConfirmed.verified,bankConfirmed.reserved,bankConfirmed.dispatched],released:[bankReleased.verified,bankReleased.reserved,bankReleased.dispatched],duplicateAuditCount:1,wrongAmount:'mismatch',lateFunds:'late'},bd:{expected:bdPrice.totalPence,paymentAfterDelivery:detail.paymentStatus,paymentAfterCourierReport:'pending',settlement:'sandbox_collected'},provider:providerEvidence},null,2));
    console.log('PASS market checkout, stock and movement assertions, duplicate receipts, visibility, COD discrepancy and settlement, delivery evidence, enquiry links, return quarantine and release, payment holds, partial refunds, and permissions');
  } finally { await connection.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
