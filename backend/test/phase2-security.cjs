const assert = require('node:assert/strict');
const { randomUUID, createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const bcrypt = require('bcrypt');
const helper = require('./verified-auth-helper.cjs');

const base = helper.base();
const uri = process.env.MONGODB_URI;
const hash = value => createHash('sha256').update(value).digest('hex');
const mail = challenge => fs.readFileSync(path.resolve(__dirname,'../../tmp/auth-test-mail',hash(challenge)+'.eml'),'utf8').replace(/=\r?\n/g,'').replace(/=3D/g,'=');
const password = 'Phase two QA ' + randomUUID();
const serial = randomUUID();
const email = key => 'phase2-'+key+'-'+serial+'@example.invalid';
async function raw(route,method='GET',body,token) {
  const response = await fetch(base+'/'+route,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  return { status:response.status, body:await response.json(), cache:response.headers.get('cache-control') };
}
async function expect(route,method,body,token,status=200) {
  const response = await raw(route,method,body,token);
  assert.equal(response.status,status, method+' '+route+' '+JSON.stringify(response.body));
  return response.body;
}
async function challenge(address, secret=password) {
  await helper.prepare('auth/login',{email:address,password:secret});
  const result = await expect('auth/login','POST',{email:address,password:secret},undefined,201);
  assert.equal(result.access_token,undefined);
  assert.match(result.challengeId,/^[a-f0-9]{64}$/);
  const code = /Your verification code is: (\d{6})/.exec(mail(result.challengeId))[1];
  return { challengeId:result.challengeId, code };
}
async function login(address, secret=password) {
  return (await expect('auth/otp/verify','POST',await challenge(address,secret),undefined,201)).access_token;
}
async function unlockStaff(token,otherToken) {
  const envelope=await expect('auth/verify-access','POST',{password},token,201);
  assert.equal(envelope.sensitiveUntil,undefined);
  const challengeId=envelope.challengeId;
  const code=/Your verification code is: (\d{6})/.exec(mail(challengeId))[1];
  await expect('auth/otp/verify','POST',{challengeId,code},otherToken,400);
  const result=await expect('auth/otp/verify','POST',{challengeId,code},token,201);
  assert.equal(result.access_token,undefined);
  assert.ok(Date.parse(result.sensitiveUntil)>Date.now());
}
async function fixture(db,key,role,assignments={}) {
  const address=email(key);
  const { insertedId }=await db.collection('users').insertOne({name:'QA '+key,email:address,role,password:await bcrypt.hash(password,10),createdAt:new Date()});
  if(role==='MARKET_STAFF') await db.collection('market_staff').insertOne({_id:insertedId,assignments});
  return {address,id:String(insertedId),token:await login(address)};
}
(async()=>{
  assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:\d+\/shenario\?/);
  assert.match(base,/^http:\/\/localhost:\d+\/api\/v1$/);
  assert.equal((await raw('health')).body.isolatedTest,true);
  const client=await MongoClient.connect(uri);
  const db=client.db('shenario');
  try {
    const owner=await fixture(db,'owner','SUPER_ADMIN'), token=owner.token;
    const ownerMfa=await challenge(owner.address);
    assert.equal((await raw('admin/markets','GET',undefined,ownerMfa.challengeId)).status,401);
    await expect('auth/otp/verify','POST',{...ownerMfa,code:ownerMfa.code==='999999'?'000000':'999999'},undefined,400);
    const verified=(await expect('auth/otp/verify','POST',ownerMfa,undefined,201)).access_token;
    await expect('auth/otp/verify','POST',ownerMfa,undefined,400);
    assert.equal((await db.collection('sessions').findOne({token:hash(verified)})).roleAtIssue,'SUPER_ADMIN');
    const legacy = randomBytes(32).toString('hex');
    await db.collection('sessions').insertOne({userId:owner.id,token:hash(legacy),otpVerified:false,authenticationMethod:'administrator_password',expiresAt:new Date(Date.now()+60000)});
    await expect('admin/markets','GET',undefined,legacy,401);
    assert.deepEqual((await expect('admin/markets','GET',undefined,token)).markets,['GB','BD']);
    await expect('admin/staff/activity','GET',undefined,token,403);
    await expect('auth/verify-access','POST',{password:'wrong password'},token,403);
    await expect('auth/verify-access','POST',{password},token,201);
    await expect('admin/markets/initialize','POST',{ownerPassword:password},token,201);

    const gb=await fixture(db,'uk-operations','MARKET_STAFF',{GB:['operations']});
    const bd=await fixture(db,'bd-operations','MARKET_STAFF',{BD:['operations']});
    const bdOrder=await fixture(db,'bd-orders','MARKET_STAFF',{BD:['orders']});
    const support=await fixture(db,'uk-support','MARKET_STAFF',{GB:['support']});
    const finance=await fixture(db,'bd-finance','MARKET_STAFF',{BD:['finance']});
    const marketing=await fixture(db,'bd-marketing','MARKET_STAFF',{BD:['marketing']});
    const developer=await fixture(db,'restricted-developer','MARKET_STAFF',{BD:['developer']});
    const customer=await fixture(db,'ordinary-customer','CUSTOMER');
    await expect('admin/staff','POST',{name:'Denied',email:email('denied'),assignments:{GB:['operations']},ownerPassword:password},gb.token,403);
    await expect('admin/staff','POST',{name:'Denied',email:email('owner-forged'),assignments:{GB:['operations']},ownerPassword:password,role:'SUPER_ADMIN'},token,400);
    const inventory=await expect('admin/staff','POST',{name:'QA UK inventory associate',email:email('inventory'),assignments:{GB:['inventory']},ownerPassword:password},token,201);
    assert.deepEqual(Object.keys(inventory).sort(),['id','status']);
    const inviteText=mail('staff-invitation:'+inventory.id);
    const inviteToken=/purpose=staff&token=([a-f0-9]{64})/.exec(inviteText)[1];
    assert.equal((await db.collection('staff_invites').findOne({_id:new ObjectId(inventory.id)})).tokenHash,hash(inviteToken));
    assert.equal((await db.collection('users').findOne({_id:new ObjectId(inventory.id)})).password,undefined);
    await expect('auth/login','POST',{email:email('inventory'),password},undefined,401);
    await expect('auth/staff-invitation/accept','POST',{token:inviteToken,password},undefined,201);
    await expect('auth/staff-invitation/accept','POST',{token:inviteToken,password},undefined,400);
    const ukInventory=await login(email('inventory'));
    await expect('admin/markets','GET',undefined,customer.token,403);
    await expect('admin/markets','GET',undefined,undefined,401);
    for (const [member,allowed,denied] of [[gb,'GB','BD'],[bd,'BD','GB'],[bdOrder,'BD','GB'],[support,'GB','BD'],[finance,'BD','GB']]) {
      assert.deepEqual((await expect('admin/markets','GET',undefined,member.token)).markets,[allowed]);
      assert.equal((await expect('admin/markets/'+allowed,'GET',undefined,member.token)).code,allowed);
      await expect('admin/markets/'+denied,'GET',undefined,member.token,403);
      await expect('admin/order-management','GET',undefined,member.token,403);
      await expect('admin/subscribers/export','POST',{password},member.token,403);
    }
    const developerView=await expect('admin/markets/BD','GET',undefined,developer.token);
    assert.equal(developerView.products.length,0);assert.equal(developerView.metrics,null);
    await expect('admin/markets/BD/orders','GET',undefined,developer.token,403);
    assert.equal((await expect('admin/markets/GB','GET',undefined,gb.token)).metrics.revenue,undefined);

    const stock=await db.collection('products').findOne({slug:'lumiclear-target-serum'});
    const location = {name:'Synthetic dispatch',address:'Synthetic QA address',stockLocation:'QA shelf',team:'QA team',active:true,reason:'Isolated fixture'};
    const uk=await expect('admin/markets/GB/warehouses','POST',location,gb.token,201);
    const local=await expect('admin/markets/BD/warehouses','POST',location,bd.token,201);
    await expect('admin/markets/GB/warehouses','POST',location,ukInventory,403);
    const receipt={productId:String(stock._id),warehouseId:uk.code,batch:'GB-'+serial,expiry:'2029-05-14',received:2,verified:2,damaged:0,reason:'QA intake'};
    await expect('admin/markets/GB/receipts','POST',{...receipt,warehouseId:local.code},ukInventory,400);
    await expect('admin/markets/GB/receipts','POST',{...receipt,marketCode:'BD'},ukInventory,400);
    await expect('admin/markets/GB/receipts','POST',receipt,ukInventory,201);
    await expect('admin/markets/BD/receipts','POST',{...receipt,warehouseId:local.code,batch:'BD-'+serial},bd.token,201);
    const batch=await db.collection('market_stock_lots').findOne({batch:'BD-'+serial});
    await expect('admin/markets/GB/lots/'+batch._id+'/adjust','POST',{quantity:1,action:'quarantine',reason:'QA wrong market'},ukInventory,404);
    assert.equal((await db.collection('market_stock_lots').findOne({_id:batch._id})).verified,2);

    const orders={};
    for(const code of ['GB','BD']) {
      const { insertedId }=await db.collection('orders').insertOne({
        customerId:customer.id,idempotencyKey:randomUUID(),reference:'TEST-'+code+'-'+serial.slice(0,7),country:code,marketCode:code,currency:code==='GB'?'GBP':'BDT',
        address:'Sensitive delivery fixture',deliveryAddress:{name:'Fixture Buyer',line1:'Sensitive delivery fixture',city:'Fixture city',postalCode:'T1',phone:'+4400000000',country:code},
        billingAddress:{line1:'Private billing fixture'}, email:customer.address, orderNote:'Protected delivery instructions', notes:'Private staff note', totalPence:2400,subtotalPence:2200,lines:[{productId:String(stock._id),name:'Target Serum',qty:1,pricePence:2200}], status:'processing', sandbox:true,paymentMethod:'sandbox',paymentStatus:'sandbox_confirmed',createdAt:new Date(),
      });
      orders[code]=String(insertedId);
    }
    const wrong='/orders/'+orders.BD;
    await expect('admin/markets/GB'+wrong,'GET',undefined,gb.token,404);
    await expect('admin/markets/GB'+wrong,'PATCH',{status:'cancelled'},gb.token,404);
    const list=await raw('admin/markets/GB/orders?marketCode=BD','GET',undefined,gb.token);
    assert.equal(list.status,200);assert.equal(list.cache,'no-store');
    assert.ok(list.body.items.some(row=>row._id===orders.GB));assert.ok(list.body.items.every(row=>row.marketCode!=='BD'));
    assert.ok(!JSON.stringify(list.body).includes(customer.address));
    const gbPath='admin/markets/GB/orders/'+orders.GB;
    const gbRow=await expect(gbPath,'GET',undefined,gb.token);
    for(const key of ['address','deliveryAddress','billingAddress','email','notes','orderNote','totalPence'])assert.equal(gbRow[key],undefined);
    await expect(gbPath+'/delivery-address','GET',undefined,gb.token,403);
    await unlockStaff(gb.token,bd.token);
    assert.equal((await expect(gbPath+'/delivery-address','GET',undefined,gb.token)).deliveryAddress.line1,'Sensitive delivery fixture');
    await expect('admin/markets/GB/orders/'+orders.BD+'/delivery-address','GET',undefined,gb.token,404);
    await expect('admin/markets/BD/orders/'+orders.BD+'/delivery-address','GET',undefined,finance.token,403);
    await db.collection('sessions').updateOne({token:hash(gb.token)},{ $set:{sensitiveUntil:new Date(0)} });
    await expect(gbPath+'/delivery-address','GET',undefined,gb.token,403);
    const bdRow=await expect('admin/markets/BD/orders/'+orders.BD,'GET',undefined,finance.token);
    assert.equal(bdRow.currency,'BDT');assert.equal(bdRow.totalPence,2400);assert.equal(bdRow.address,undefined);
    await expect('admin/markets/BD/reconciliation','GET',undefined,finance.token,403);
    await unlockStaff(finance.token,gb.token);
    const report=await expect('admin/markets/BD/reconciliation','GET',undefined,finance.token);
    assert.equal(report.currency,'BDT');assert.ok(report.items.every(item=>item.currency==='BDT'));assert.equal((await expect('admin/markets/BD','GET',undefined,finance.token)).metrics.revenue,0);
    const cod = await db.collection('orders').insertOne({ customerId:customer.id,idempotencyKey:randomUUID(),reference:'TEST-BD-COD-'+serial.slice(0,7),marketCode:'BD',country:'BD',currency:'BDT',totalPence:2000,paymentMethod:'CASH_ON_DELIVERY',paymentStatus:'unpaid',status:'delivered',sandbox:true,createdAt:new Date() });
    const collection = '/orders/'+cod.insertedId+'/collection';
    await expect('admin/markets/BD'+collection,'POST',{reference:'QA-COD'},bdOrder.token,403);
    await expect('admin/markets/GB'+collection,'POST',{reference:'QA-COD'},token,404);
    await expect('admin/markets/BD'+collection,'POST',{reference:'QA-COD'},finance.token,201);
    const settled = await db.collection('orders').findOne({_id:cod.insertedId});
    assert.equal(settled.paymentStatus,'sandbox_collected');
    assert.equal(settled.currency,'BDT');
    assert.equal((await expect('admin/markets/BD','GET',undefined,finance.token)).metrics.revenue,0);

    const cases={};
    for(const code of ['GB','BD']){
      const {insertedId}=await db.collection('order_returns').insertOne({orderId:orders[code],marketCode:code,currency:code==='GB'?'GBP':'BDT',reference:'RETURN-'+code+'-'+serial.slice(0,7),status:'inspected',sandbox:true,type:'return',quantity:1,updatedAt:new Date()});
      cases[code]=String(insertedId);
    }
    const approval={action:'approveRefund',amountPence:500,reason:'Isolated refund approval'};
    await expect('admin/markets/BD/returns/'+cases.BD+'/action','POST',approval,bdOrder.token,403);
    await expect('admin/markets/BD/returns/'+cases.GB+'/action','POST',approval,finance.token,404);
    await expect('admin/markets/BD/returns/'+cases.BD+'/action','POST',approval,finance.token,201);
    assert.equal((await db.collection('order_returns').findOne({_id:new ObjectId(cases.GB)})).status,'inspected');
    const enquiry=await expect('contact','POST',{name:'Contact QA',email:customer.address,message:'Synthetic contact',marketCode:'GB'},undefined,201);
    assert.ok((await expect('admin/markets/GB/enquiries','GET',undefined,support.token)).items.some(item=>item._id===enquiry.receiptId));
    await expect('admin/markets/GB/enquiries/'+enquiry.receiptId,'GET',undefined,support.token,403);
    await unlockStaff(support.token,customer.token);
    assert.equal((await expect('admin/markets/GB/enquiries/'+enquiry.receiptId,'GET',undefined,support.token)).email,customer.address);
    await expect('admin/markets/GB/enquiries/'+enquiry.receiptId,'PATCH',{status:'resolved'},support.token);
    assert.ok((await expect('admin/markets/GB/customers','GET',undefined,support.token)).items.every(item=>item.maskedContact.includes('•••')&&!item.email));
    await expect('admin/markets/BD/promotions','POST',{name:'Sandbox draft',code:'QA-'+serial.slice(0,8),discountPercent:5,minimumPence:0,startsAt:new Date().toISOString(),endsAt:new Date(Date.now()+600000).toISOString()},marketing.token,201);
    const deals=await expect('admin/markets/BD/promotions','GET',undefined,marketing.token);
    const offer=deals.items.find(item=>item.code==='QA-'+serial.slice(0,8).toUpperCase());
    await expect('admin/markets/BD/promotions/'+offer._id+'/approval','PATCH',{status:'approved',ownerPassword:password},marketing.token,403);
    assert.ok((await expect('content/promotions','GET')).items.every(item=>item._id!==offer._id));

    await expect('admin/markets/staff/'+inventory.id,'PATCH',{assignments:{BD:['inventory']},ownerPassword:password},token);
    await expect('admin/markets/GB','GET',undefined,ukInventory,401);
    const moved=await login(email('inventory'));
    assert.deepEqual((await expect('admin/markets','GET',undefined,moved)).markets,['BD']);
    await expect('admin/staff/'+inventory.id+'/security','POST',{action:'suspend',ownerPassword:password},token,201);
    await expect('admin/markets','GET',undefined,moved,401);
    await expect('auth/login','POST',{email:email('inventory'),password},undefined,401);
    await expect('admin/staff/'+inventory.id+'/security','POST',{action:'activate',ownerPassword:password},token,201);
    const recoveredEmail=email('inventory-recovered');
    await expect('admin/staff/'+inventory.id+'/security','POST',{action:'recover',email:recoveredEmail,ownerPassword:password},token,201);
    const recoveryToken=/purpose=staff&token=([a-f0-9]{64})/.exec(mail('staff-invitation:'+inventory.id))[1];
    const replacement=password+'new';
    await expect('auth/staff-invitation/accept','POST',{token:recoveryToken,password:replacement},undefined,201);
    const recovered=await login(recoveredEmail,replacement);
    assert.deepEqual((await expect('admin/markets','GET',undefined,recovered)).markets,['BD']);
    await expect('admin/staff/'+inventory.id+'/security','POST',{action:'revoke',ownerPassword:password},token,201);
    await expect('admin/markets','GET',undefined,recovered,401);
    const events=await expect('admin/staff/activity?market=GB&action=market_stock_received','GET',undefined,token);
    assert.ok(events.items.some(item=>item.actor===inventory.id&&item.marketCode==='GB'));
    assert.ok((await expect('admin/staff/activity?staff='+inventory.id,'GET',undefined,token)).items.some(item=>item.action==='staff_sessions_revoked'));
    assert.ok(await db.collection('audit_logs').countDocuments({action:'delivery_address_viewed',actor:gb.id}));
    assert.equal(await db.collection('audit_logs').countDocuments({ownerPassword:{$exists:true}}),0);

    const lockedEmail = email('attempt-lock');
    for(let i=0;i<10;i++)await expect('auth/login','POST',{email:lockedEmail,password},undefined,401);
    await expect('auth/login','POST',{email:lockedEmail,password},undefined,429);
    const expire=await challenge(gb.address);
    await db.collection('otp_challenges').updateOne({tokenHash:hash(expire.challengeId)},{$set:{expiresAt:new Date(0)}});
    await expect('auth/otp/verify','POST',expire,undefined,400);
    console.log('PASS Phase 2 staff MFA, invitations and recovery, session revocation, market and action permissions, sensitive-data re-verification, finance, scoped stock/order reads and writes, and safe audit records.');
  } finally {await client.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
