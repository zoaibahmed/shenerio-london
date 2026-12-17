const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const auth = require('./verified-auth-helper.cjs');

const base = auth.base();
async function call(path, method = 'GET', body, token, cart) {
  await auth.prepare(path, body);
  const response = await fetch(base + '/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(cart ? { 'x-cart-token': cart } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return auth.finish(path, { status: response.status, body: await response.json() });
}
async function expect(path, method, body, token, status, cart) {
  const result = await call(path, method, body, token, cart);
  assert.equal(result.status, status, path + ' ' + JSON.stringify(result.body));
  return result.body;
}
(async () => {
  assert.ok(process.env.MONGODB_URI?.startsWith('mongodb://127.0.0.1:27125/'));
  assert.equal((await fetch(base + '/health').then(response => response.json())).isolatedTest, true);
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection;
  const suffix = crypto.randomUUID();
  const password = 'Operations QA password ' + suffix;
  const ownerEmail = 'operations-owner-' + suffix + '@example.invalid';
  const customerEmail = 'operations-customer-' + suffix + '@example.invalid';
  const actors = [];
  let productId, guestOrder;
  const settings = 'admin/store-operations/settings/';
  try {
    const owner = await db.collection('users').insertOne({ email: ownerEmail, password: await bcrypt.hash(password, 12), role: 'SUPER_ADMIN', name:'Synthetic Operations owner' });
    actors.push(String(owner.insertedId));
    const token = (await expect('auth/login', 'POST', { email: ownerEmail, password }, null, 201)).access_token;
    const customer = (await expect('auth/register', 'POST', { email: customerEmail, name:'Synthetic customer', password }, null, 201)).access_token;
    actors.push((await expect('users/me','GET',undefined,customer,200))._id);
    const orderManagerEmail = 'operations-staff-' + suffix + '@example.invalid';
    await expect('admin/staff','POST',{name:'Synthetic staff',email:orderManagerEmail,password,role:'ORDER_MANAGER'},token,403);
    await expect('admin/staff','POST',{name:'Synthetic staff',email:orderManagerEmail,password,role:'ORDER_MANAGER',ownerPassword:password},token,201);
    const staff = (await expect('auth/login','POST',{email:orderManagerEmail,password},null,201)).access_token;
    const staffId = (await expect('users/me','GET',undefined,staff,200))._id;
    actors.push(staffId);
    await expect(settings+'delivery','GET',undefined,customer,403);
    await expect(settings+'delivery','GET',undefined,staff,403);
    await expect('admin/store-operations/inventory-report','GET',undefined,staff,403);
    const data = await expect(settings+'delivery','GET',undefined,token,200);
    const write = (section, value, revision = 0, pass=password) => ({revision,value,reason:'Operations integration test '+section,password:pass});
    await expect(settings+'delivery','PUT',write('delivery',data.value,0,'invalid'),token,403);
    await expect(settings+'delivery','PUT',write('delivery',{...data.value,countries:['GB']}),token,400);
    const courier = {id:'qa-courier',name:'QA courier',service:'QA service',countries:['GB'],trackingTemplate:'https://example.invalid/track/{tracking}',instructions:'QA only',active:true};
    const service = {id:'qa-delivery',name:'QA delivery',country:'GB',active:true,estimate:'Test estimate',rate:460,fee:0,min:0,max:null,freeOver:5000,prefixes:['SW']};
    const light = {...service,id:'qa-weight',name:'QA lightweight',rate:399,prefixes:['TN'],minGrams:50,maxGrams:120};
    const delivery = { countries:['GB'],services:[service,light],couriers:[courier] };
    const saved = await expect(settings+'delivery','PUT',write('delivery',delivery),token,200);
    assert.equal(saved.revision,1);
    await expect(settings+'delivery','PUT',write('delivery',delivery),token,409);
    await expect(settings+'inventory','PUT',write('inventory',{lowStock:9,locations:[{id:'qa-location',name:'QA dispatch room',countries:['GB'],active:true}]}),token,200);
    await expect(settings+'checkout','PUT',write('checkout',{requirePhone:true,orderNotes:true,discounts:false,separateBilling:true}),token,200);
    await expect(settings+'payment','PUT',write('payment',{sandboxCard:true,codEnabled:true,countries:['GB'],fee:100,minimum:0,maximum:null,defaultMethod:'card',bankInstructions:'qa-private-bank-text'}),token,200);
    const audit = await db.collection('audit_logs').findOne({actor:actors[0],recordId:'payment'});
    assert.ok(audit.next.bankInstructionsConfigured);
    assert.doesNotMatch(JSON.stringify(audit), /qa-private-bank-text|Operations QA password/);
    const display = await expect('checkout/delivery-availability','GET',undefined,null,200);
    assert.deepEqual(display.destinations,{GB:['QA delivery','QA lightweight'],BD:[]});
    const product = await expect('admin/products','POST',{name:'QA inventory serum', sku:'OPS-'+suffix, slug:'ops-'+suffix, image:'/assets/serum-main.jpeg',pricePence:2600,weightGrams:70,status:'published'},token,201);
    productId = product._id;
    await expect('admin/products/'+productId+'/stock','POST',{delta:5,reason:'QA receipted stock',metadata:{kind:'received',batch:'QA-batch',expiry:'2030-01-01',supplier:'QA supplier'}},token,201);
    assert.equal((await expect('products/'+productId,'GET',undefined,null,200)).stock,5);
    await expect('admin/products/'+productId+'/transfer','POST',{from:'',to:'qa-location',quantity:2,reason:'Allocate delivery units'},token,201);
    await expect('admin/products/'+productId+'/transfer','POST',{from:'',to:'qa-location',quantity:4,reason:'Invalid allocation'},token,400);
    const publicProduct=await expect('products/'+productId,'GET',undefined,null,200);
    assert.equal(publicProduct.stockByLocation,undefined);
    const stock = async () => {
      const row = await db.collection('products').findOne({_id:new mongoose.Types.ObjectId(productId)});
      return [row.stock,row.reserved,row.quarantine || 0];
    };
    async function bag(qty) {
      const id = (await expect('carts','POST',{},null,201)).token;
      await expect('cart/items','POST',{productId,qty},null,201,id);
      await expect('cart/claim','POST',{},customer,201,id);
      return id;
    }
    const first = await bag(2);
    const quote = (body, cart) => expect('checkout/quote','POST',body,customer,201,cart);
    const cod = {country:'GB',postalCode:'SW1A 1AA',paymentMethod:'sandbox_cod'};
    await expect('checkout/quote','POST',{...cod,country:'BD'},customer,400,first);
    assert.equal((await quote({...cod,postalCode:'AB1'},first)).canPlace,false);
    assert.equal((await quote({...cod,postalCode:'TN1 1AA'},first)).canPlace,false);
    const total = await quote(cod,first);
    assert.equal(total.totalPence,5300);
    assert.equal(total.shippingPence,0);
    assert.equal(total.deliveryMethods[0].estimate,'Test estimate');
    await expect('checkout/quote','POST',{...cod,discountCode:'NO'},customer,400,first);
    const details = {email:customerEmail,country:'GB',paymentMethod:'sandbox_cod',shippingMethod:'qa-delivery',
      deliveryAddress:{name:'QA customer',line1:'QA address',city:'London',postalCode:'SW1A 1AA',country:'GB',phone:'000000000'},
      billingAddress:{name:'QA customer',line1:'QA billing',city:'London',postalCode:'SW1A 1AA',country:'GB'},orderNote:'QA order note'};
    const duplicate = {...details,idempotencyKey:crypto.randomUUID(),expectedTotalPence:total.totalPence};
    const placed = await Promise.all([expect('checkout','POST',duplicate,customer,201,first),expect('checkout','POST',duplicate,customer,201,first)]);
    assert.equal(placed[0]._id,placed[1]._id);
    const id = placed[0]._id;
    assert.equal(placed[0].paymentStatus,'pending');
    assert.deepEqual(await stock(),[5,2,0]);
    const update = (body,status=200) => expect('admin/order-management/'+id,'PATCH',body,staff,status);
    await update({status:'dispatched'},400);
    await update({status:'processing'});
    await update({status:'dispatched'},400);
    await update({courierId:courier.id,warehouseId:'qa-location',trackingReference:'QA 1122'});
    const assigned=await expect('admin/order-management/'+id,'GET',undefined,staff,200);
    assert.equal(assigned.trackingUrl,'https://example.invalid/track/QA%201122');
    await update({status:'dispatched'});
    assert.deepEqual(await stock(),[3,0,0]);
    await update({status:'delivered'});
    assert.equal((await expect('admin/order-management/'+id+'/collection','POST',{reference:'QA collection'},staff,201)).status,'sandbox_collected');
    const history=await expect('orders','GET',undefined,customer,200);
    assert.equal(history.find(order=>order._id===id).status,'delivered');
    const returned=await expect('orders/'+id+'/returns','POST',{type:'return',productId,quantity:1,reason:'Private QA return'},customer,201);
    assert.ok(returned.id);
    const action=(action,props={},actor=staff,status=201)=>expect('admin/returns/'+returned.id+'/action','POST',{action,reason:'Owner reviewed workflow',...props},actor,status);
    await action('inspect',{disposition:'sellable'},staff,400);
    await action('authorise');await action('receive');await action('inspect',{disposition:'quarantine'});
    assert.deepEqual(await stock(),[3,0,1]);
    await action('approveRefund',{amountPence:2600},staff,403);
    await action('approveRefund',{amountPence:9000,password},token,400);
    await action('approveRefund',{amountPence:2600,password},token);
    await action('recordTestRefund',{reference:'QA refund',password},token);
    const record=(await expect('admin/returns?dataset=sandbox','GET',undefined,staff,200)).items.find(item=>item._id===returned.id);
    assert.equal(record.status,'sandbox_refund_recorded');
    const second=await bag(1);
    assert.equal((await quote({...cod,postalCode:'TN1 1AA'},second)).shippingPence,399);
    const order=await expect('checkout','POST',{...details,paymentMethod:'sandbox',idempotencyKey:crypto.randomUUID()},customer,201,second);
    assert.equal(order.paymentStatus,'sandbox_confirmed');
    assert.equal(order.shippingPence,460);
    assert.deepEqual(await stock(),[3,1,1]);
    await Promise.all([1,2].map(()=>expect('admin/order-management/'+order._id,'PATCH',{status:'cancelled'},staff,200)));
    assert.deepEqual(await stock(),[3,0,1]);
    const inventory=(await expect('admin/store-operations/inventory-report','GET',undefined,token,200)).items.find(item=>item._id===productId);
    assert.equal(inventory.quarantine,1);
    assert.equal((await expect('admin/store-operations/workload?dataset=production','GET',undefined,staff,200)).approvedRefunds,0);
    await expect('admin/staff/'+staffId,'PATCH',{role:'CUSTOMER',ownerPassword:password},token,200);
    await expect('users/me','GET',undefined,staff,401);
    const policyEmail = 'operations-policy-' + suffix + '@example.invalid';
    const policyOwner = await db.collection('users').insertOne({email:policyEmail,password:await bcrypt.hash(password,12),role:'SUPER_ADMIN',name:'Synthetic policy owner'});
    actors.push(String(policyOwner.insertedId));
    const policyToken = (await expect('auth/login','POST',{email:policyEmail,password},null,201)).access_token;
    const draft=await expect(settings+'business','GET',undefined,policyToken,200);
    await expect(settings+'business','PUT',write('business',{...draft.value,termsDraft:'Synthetic terms for isolated QA.'},draft.revision),policyToken,200);
    assert.equal((await expect('store-policies/terms','GET',undefined,null,200)).policy,null);
    await expect('admin/store-policies/terms/publish','POST',{revision:1,reason:'Verified only for QA',approvalReference:'Synthetic policy',password},policyToken,201);
    assert.equal((await expect('store-policies/terms','GET',undefined,null,200)).policy.revision,1);
    const checkout = await expect(settings+'checkout','GET',undefined,policyToken,200);
    await expect(settings+'checkout','PUT',write('checkout',{...checkout.value,guestCheckout:true,requireTerms:true},checkout.revision),policyToken,200);
    const cart = (await expect('carts','POST',{},null,201)).token;
    await expect('cart/items','POST',{productId,qty:1},null,201,cart);
    const guest = {...details,paymentMethod:'sandbox',idempotencyKey:crypto.randomUUID()};
    await expect('checkout','POST',guest,null,400,cart);
    await expect('checkout','POST',{...guest,acknowledgedTerms:99},null,400,cart);
    guestOrder=await expect('checkout','POST',{...guest,acknowledgedTerms:1},null,201,cart);
    assert.equal(guestOrder.guest,true);
    assert.equal(guestOrder.acceptedTerms.revision,1);
    assert.ok(!(await expect('orders','GET',undefined,customer,200)).some(order=>order._id===guestOrder._id));
    const exportResult=await fetch(base+'/admin/subscribers/export',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+policyToken},body:JSON.stringify({password})});
    assert.equal(exportResult.status,200);
    assert.match(await exportResult.text(),/Consent recorded/);
    assert.equal((await expect(settings+'notifications','GET',undefined,policyToken,200)).mailConfigured,false);
    assert.equal(await db.collection('order_notification_jobs').countDocuments(),0);
    console.log('PASS Guest checkout, versioned published terms, stock allocation, weight-based delivery and export approval');
    console.log('PASS Store operations: owner reauthentication, settings revision and audit privacy, delivery and region eligibility, COD and card test pricing, reservation concurrency, dispatch and delivery, COD reconciliation, quarantine inspection, sandbox refund cap and settlement, idempotent cancellation, staff session revocation');
  } finally {
    await db.collection('commerce_settings').deleteMany({_id:{$in:['operations-delivery','operations-payment','operations-inventory','operations-checkout','operations-business']}});
    if(guestOrder)await db.collection('orders').deleteOne({_id:new mongoose.Types.ObjectId(guestOrder._id)});
    await db.collection('store_policies').deleteOne({_id:'terms'});
    if(productId)await db.collection('products').deleteOne({_id:new mongoose.Types.ObjectId(productId)});
    await db.collection('order_returns').deleteMany({customerId:{$in:actors}});
    await db.collection('orders').deleteMany({customerId:{$in:actors}});
    await db.collection('sessions').deleteMany({userId:{$in:actors}});
    await db.collection('users').deleteMany({_id:{$in:actors.map(id=>new mongoose.Types.ObjectId(id))}});
    await mongoose.disconnect();
  }
})().catch(error=>{console.error(error.message);process.exitCode=1});
