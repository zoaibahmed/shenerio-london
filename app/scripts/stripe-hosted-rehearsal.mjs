import assert from 'node:assert/strict';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium, expect } from 'playwright/test';

const api='http://127.0.0.1:4397/api/v1';
const site='http://127.0.0.1:3397/#';
const dir='../docs/implementation/admin-acceptance/stripe-hosted-rehearsal';
const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient,ObjectId}=require('mongoose').mongo;
const client=await MongoClient.connect('mongodb://127.0.0.1:27157/shenario?replicaSet=stripehostedqa');
const db=client.db();
assert.equal((await fetch(api+'/health').then(r=>r.json())).isolatedTest,true);
await mkdir(dir,{recursive:true});
const marker=randomUUID().slice(0,8);
const password=randomUUID()+' isolated browser account';
const results={checks:[],captures:[],errors:[],accessibility:[],stock:{}};
async function call(path,{token,cart,body,method=body?'POST':'GET',status=200}={}){
  const response=await fetch(api+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(cart?{'x-cart-token':cart}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(response.status,status,path+' '+(response.ok?'':'request failed'));
  return response.json();
}
async function code(challengeId){
  const hash=createHash('sha256').update(challengeId).digest('hex');
  for(let i=0;i<30;i++){
    const eml=await readFile('../tmp/auth-test-mail/'+hash+'.eml','utf8').catch(()=> '');
    const found=/Your verification code is: (\d{6})/.exec(eml.replace(/=\r?\n/g,''));
    if(found)return found[1];
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  throw Error('Test verification mail was not captured.');
}
async function actor(name,role,assignments){
  const email=name.toLowerCase().replaceAll(' ','-')+'-'+marker+'@example.invalid';
  const saved=await db.collection('users').insertOne({name,email,role,staffStatus:'active',password:await require('bcrypt').hash(password,10)});
  if(assignments)await db.collection('market_staff').insertOne({_id:saved.insertedId,assignments});
  const {challengeId}=await call('/auth/login',{status:201,body:{email,password}});
  const {access_token:token}=await call('/auth/otp/verify',{status:201,body:{challengeId,code:await code(challengeId)}});
  return {token,email,id:String(saved.insertedId)};
}
const owner=await actor('Isolated Review Owner','SUPER_ADMIN');
const manager=await actor('UK Order Staff','MARKET_STAFF',{GB:['orders']});
const bdManager=await actor('BD Order Staff','MARKET_STAFF',{BD:['orders']});
const customer=await actor('Order Review Customer','CUSTOMER');
const browser=await chromium.launch();
async function pageAt(width,token,cart){
  const context=await browser.newContext({viewport:{width,height:width>500?980:860},reducedMotion:'reduce'});
  await context.addInitScript(({token,cart})=>{
    if(token)sessionStorage.setItem('shenerio-session',token);
    if(cart)localStorage.setItem('shenerio-api-cart',cart);
    localStorage.setItem('shenerio-country','GB');
  },{token,cart});
  const page=await context.newPage();
  page.setDefaultTimeout(18000);
  page.setDefaultNavigationTimeout(55000);
  page.on('pageerror',error=>results.errors.push(error.message));
  return {context,page};
}
async function capture(page,name){
  await page.screenshot({path:dir+'/'+name+'.png',fullPage:true,animations:'disabled',maskColor:'#f2ece7',mask:name==='after-key-entry'?[]:[
    page.locator('input[type=password],input[name=publishableKey],.checkout-guest-code'),
    ...(name==='07-stripe-decline'?page.frames().map(frame=>frame.locator('input:not([type=checkbox])')):[]),
  ]});
  results.captures.push(name);
}
async function nav(page,label){
  const sidebar=page.locator('#admin-navigation');
  const toggle=page.locator('.admin-menu-toggle');
  await toggle.waitFor({state:'attached'});
  if(await toggle.isVisible()&&!await sidebar.isVisible())await toggle.click();
  await sidebar.getByRole('button',{name:label,exact:true}).click();
  await expect(page.locator('main h1')).toHaveText(label);
}
const warehouse=await call('/admin/markets/GB/warehouses',{token:owner.token,status:201,body:{name:'Isolated Stripe warehouse '+marker,address:'UK test fixture',active:true,developmentOnly:true,reason:'Isolated hosted checkout verification'}});
const existing=(await call('/admin/markets/GB',{token:owner.token})).settings;
const service='stripe-rehearsal-'+marker;
await call('/admin/markets/GB/settings',{token:owner.token,method:'PATCH',body:{ownerPassword:password,policyRevision:existing?.policyRevision??0,sandbox:true,reason:'Synthetic test delivery approved for this isolated rehearsal',deliveryPolicy:{
  couriers:[{id:'stripe-rehearsal',name:'Rehearsal Courier',active:true,trackingTemplate:'https://example.com/rehearsal/{tracking}'}],
  services:[{id:service,courierId:'stripe-rehearsal',warehouseId:warehouse.code,name:'UK rehearsal delivery',rate:400,estimate:'Isolated test delivery',prefixes:['SW1A'],active:true}],cod:null,freeDelivery:null,
}}});
const preferences=await call('/admin/store-operations/setup/checkout',{token:owner.token});
await call('/admin/store-operations/setup/checkout',{token:owner.token,method:'PATCH',body:{revision:preferences.revision,password,value:{guestCheckout:true,accountCheckout:true,requirePhone:false,requireTerms:false}}});

const items=[];
for(const [slug,name,pricePence,image] of [
  ['target-serum','LUMICLEAR Target Serum',2600,'/assets/serum-main.jpeg'],
  ['radiance-cream','LUMICLEAR Radiance Cream',3600,'/assets/cream-main.jpeg'],
]){
  const product=await call('/admin/products',{token:owner.token,status:201,body:{name,sku:'STRIPE-'+slug+'-'+marker,slug:'stripe-rehearsal-'+slug+'-'+marker,status:'published',image,description:'Isolated test SKU',pricePence}});
  await call('/admin/markets/GB/products/'+product._id+'/price',{token:owner.token,method:'PATCH',body:{price:pricePence,reason:'Approved development test price'}});
  await call('/admin/markets/GB/receipts',{token:owner.token,status:201,body:{productId:product._id,warehouseId:warehouse.code,batch:'Stripe-'+slug+'-'+marker,expiry:'2029-06-01',received:5,verified:5,damaged:0,reason:'Synthetic verified test stock'}});
  items.push(product);
}
const stock=async product=>{
  const lot=await db.collection('market_stock_lots').findOne({productId:product._id,warehouseId:warehouse.code});
  return [lot.verified,lot.reserved??0,lot.dispatched??0];
};
const ownOrder=reference=>db.collection('orders').findOne({reference,sandbox:true,'payment.provider':'stripe_test'});
async function until(query,valid,label){
  for(let attempt=0;attempt<80;attempt++){
    const result=await query();
    if(valid(result))return result;
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw Error(label);
}
function checkpoint(label){results.checks.push(label);console.log(label);}
async function hosted(product,account){
  const {token:cart}=await call('/carts',{body:{},status:201});
  await call('/cart/items?country=GB',{cart,body:{productId:product._id,qty:1},status:201});
  if(account)await call('/cart/claim?country=GB',{token:account.token,cart,body:{},status:201});
  const display=await pageAt(1440,account?.token,cart);
  const {page}=display;
  await page.goto(site+'/checkout',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Contact email').fill(account?.email??'stripe-rehearsal@example.com');
  await page.getByLabel('Telephone').fill('07700 900123');
  await page.getByLabel('Full name',{exact:true}).fill('Stripe Rehearsal Customer');
  await page.getByLabel('Delivery address',{exact:true}).fill('1 Test Street');
  await page.getByLabel('Town / City').fill('London');
  await page.getByLabel('Postcode',{exact:true}).fill('SW1A 1AA');
  await expect(page.getByText('Stripe test mode. Use test card details only.')).toBeVisible();
  const response=page.waitForResponse(res=>res.url().endsWith('/checkout')&&res.request().method()==='POST');
  await page.getByRole('button',{name:'Continue to Stripe',exact:true}).click();
  const res=await response;
  assert.equal(res.status(),201);
  const order=await until(()=>db.collection('orders').findOne({sandbox:true,'lines.productId':product._id,'payment.provider':'stripe_test'},
    {sort:{createdAt:-1},projection:{reference:1,sandbox:1,'payment.hostedSessionId':1}}),
  value=>value?.payment?.hostedSessionId?.startsWith('cs_test_'),'Checkout did not save a Stripe Test session');
  await page.waitForURL(url=>url.origin==='https://checkout.stripe.com',{timeout:45000});
  await stripeCardFrame(page);
  return {...display,order};
}
async function stripeCardFrame(page){
  return until(async()=>{
    for(const frame of page.frames()){
      if(!frame.url().startsWith('https://js.stripe.com/'))continue;
      if(await frame.locator('input[autocomplete=cc-number]').isVisible())return frame;
    }
  },Boolean,'Stripe-hosted card input did not render');
}
async function enterTestCard(page,number){
  assert.equal(new URL(page.url()).origin,'https://checkout.stripe.com');
  const frame=await stripeCardFrame(page);
  await frame.locator('input[autocomplete=cc-number]').fill(number);
  await frame.locator('input[autocomplete=cc-exp]').fill('1230');
  await frame.locator('input[autocomplete=cc-csc]').fill('123');
  await frame.locator('input[autocomplete="billing name"]').fill('Stripe Rehearsal Customer');
  const country=frame.locator('select[autocomplete="billing country"],select[id$="countryInput"]').first();
  if(await country.isVisible())await country.selectOption('GB');
  const autofill=frame.getByRole('button',{name:/enter address manually/i}).first();
  if(await autofill.isVisible())await autofill.click();
  for(const [selector,value] of [['input[autocomplete="billing address-line1"]','1 Test Street'],['input[autocomplete="billing address-level2"]','London'],['input[autocomplete="billing postal-code"]','SW1A 1AA']]){
    const control=frame.locator(selector);
    if(await control.isVisible())await control.fill(value);
  }
  await frame.getByRole('button',{name:'Pay',exact:true}).click();
}

let phase='readiness';
try {
  const ready=await call('/admin/stripe/test',{token:owner.token});
  assert.ok(ready.account?.chargesEnabled&&ready.webhookVerifiedAt&&ready.testCheckoutReady);
  await call('/admin/stripe/test',{token:manager.token,status:403});
  const admin=await pageAt(1440,owner.token);
  await admin.page.goto(site+'/admin',{waitUntil:'domcontentloaded'});
  await admin.page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
  await nav(admin.page,'Payment Setup');
  await expect(admin.page.getByText('Stripe test checkout ready',{exact:true})).toBeVisible();
  await capture(admin.page,'01-stripe-test-ready');
  checkpoint('PASS Stripe Test account, signed listener and isolated checkout are ready.');

  phase='successful hosted card';
  const successful=await hosted(items[0],customer);
  const reference=successful.order.reference;
  results.successReference=reference;
  results.stock.afterReserve=await stock(items[0]);
  assert.deepEqual(results.stock.afterReserve,[5,1,0]);
  await capture(successful.page,'02-stripe-hosted-card-entry');
  await enterTestCard(successful.page,'4242424242424242');
  await successful.page.waitForURL(url=>url.hostname==='127.0.0.1'&&url.hash.includes('stripe=return'),{timeout:55000});
  await expect(successful.page.getByRole('heading',{name:'Payment confirmed.'})).toBeVisible({timeout:35000});
  await capture(successful.page,'03-storefront-payment-confirmed');
  const paid=await until(()=>ownOrder(reference),value=>value?.paymentStatus==='paid','Stripe completion did not confirm the order');
  await call('/admin/markets/GB/orders/'+paid._id,{token:bdManager.token,status:403});
  assert.equal(paid.currency,'GBP');
  assert.equal(paid.totalPence,3000);
  assert.equal(paid.sandbox,true);
  assert.ok(paid.payment.transactionId?.startsWith('pi_'));
  results.stock.afterPayment=await stock(items[0]);
  assert.deepEqual(results.stock.afterPayment,[5,1,0]);
  assert.equal(await db.collection('order_events').countDocuments({orderId:String(paid._id),action:'verified_provider_payment_paid'}),1);
  checkpoint('PASS Stripe-hosted test card payment confirmed the £30.00 GBP order and held stock without deducting it.');

  phase='admin payment and dispatch';
  await nav(admin.page,'Orders');
  await admin.page.getByRole('textbox',{name:'Search orders'}).fill(reference);
  await admin.page.getByRole('button',{name:'View '+reference,exact:true}).click();
  const detail=admin.page.getByRole('dialog',{name:reference});
  await detail.getByText('Payment',{exact:true}).click();
  await detail.getByRole('button',{name:'View Payment Transaction'}).click();
  await admin.page.getByLabel('Current password').fill(password);
  await admin.page.getByRole('button',{name:'Verify access',exact:true}).click();
  const transaction=admin.page.getByRole('dialog',{name:'Transaction details'});
  await expect(transaction.getByText(reference,{exact:false}).first()).toBeVisible();
  await capture(admin.page,'04-payment-transaction');
  await transaction.getByRole('button',{name:'View order',exact:true}).click();
  await detail.getByRole('button',{name:'Start packing',exact:true}).click();
  await detail.getByRole('checkbox',{name:/LUMICLEAR Target Serum/}).check();
  await detail.getByRole('button',{name:'Confirm packing',exact:true}).click();
  await expect(detail.getByText('Packed',{exact:true})).toBeVisible();
  await detail.getByRole('button',{name:'Record courier booking',exact:true}).click();
  await detail.getByLabel('Booking reference',{exact:true}).fill('REHEARSAL-'+marker);
  await detail.getByLabel('Tracking number (if issued)').fill('TRACK-'+marker);
  await detail.getByLabel('Official tracking link (optional)').fill('https://example.com/rehearsal/TRACK-'+marker);
  await detail.getByRole('button',{name:'Save booking',exact:true}).click();
  await expect(detail.getByText('Booked',{exact:true})).toBeVisible();
  assert.deepEqual(await stock(items[0]),[5,1,0]);
  await detail.getByRole('button',{name:'Confirm handover',exact:true}).click();
  await detail.getByLabel('Handover reference or confirmation').fill('Isolated courier handover rehearsal');
  await detail.getByRole('button',{name:'Record handover',exact:true}).click();
  await expect(detail.getByText('Handed to courier',{exact:true})).toBeVisible();
  results.stock.afterDispatch=await stock(items[0]);
  assert.deepEqual(results.stock.afterDispatch,[4,0,1]);
  await call('/admin/markets/GB/orders/'+paid._id,{token:owner.token,method:'PATCH',body:{status:'dispatched',deliveryEvidence:'Duplicate rehearsal handover'}});
  await detail.getByRole('button',{name:'Update tracking',exact:true}).click();
  await capture(admin.page,'05-manual-delivery-update');
  for(const [state,label] of [['in_transit','On the way'],['out_for_delivery','Out for delivery'],['delivered','Delivered']]){
    await detail.getByLabel('Courier update',{exact:true}).selectOption(state);
    await detail.getByLabel('Carrier update or evidence reference').fill('Isolated courier update '+state);
    await detail.getByRole('button',{name:'Save delivery update',exact:true}).click();
    await expect(detail.getByText(label,{exact:true})).toBeVisible();
  }
  results.stock.afterDelivery=await stock(items[0]);
  assert.deepEqual(results.stock.afterDelivery,[4,0,1]);
  await successful.page.goto(site+'/account?section=orders&order='+encodeURIComponent(reference),{waitUntil:'domcontentloaded'});
  await expect(successful.page.getByRole('list',{name:'Order progress'}).getByText('Delivered',{exact:true})).toBeVisible();
  await capture(successful.page,'06-customer-order-and-tracking');
  checkpoint('PASS verified payment appeared in Payment Transactions, Order Details and My Orders. Packing and delivery changed stock only once at courier handover.');

  phase='declined card and cancellation';
  const declined=await hosted(items[1]);
  results.declineReference=declined.order.reference;
  await enterTestCard(declined.page,'4000000000000002');
  await expect((await stripeCardFrame(declined.page)).getByText(/card was declined/i).first()).toBeVisible({timeout:35000});
  const failed=await until(()=>ownOrder(declined.order.reference),value=>Boolean(value?.payment.failureCode),'Stripe decline webhook did not arrive');
  assert.equal(failed.paymentStatus,'pending');
  assert.equal(failed.payment.failureCode,'card_declined');
  assert.deepEqual(await stock(items[1]),[5,1,0]);
  await declined.page.evaluate(()=>{ for(const field of document.querySelectorAll('input')){field.value='';} });
  await capture(declined.page,'07-stripe-decline');
  await call('/auth/verify-access',{token:owner.token,body:{password},status:201});
  await call('/admin/markets/GB/finance/'+failed._id+'/cancel-card-payment',{token:owner.token,status:201,body:{password}});
  const closed=await until(()=>ownOrder(declined.order.reference),value=>value?.status==='cancelled'&&value.stockDisposition==='released','Cancelled checkout did not release inventory');
  assert.notEqual(closed.paymentStatus,'paid');
  results.stock.afterCancellation=await stock(items[1]);
  assert.deepEqual(results.stock.afterCancellation,[5,0,0]);
  await declined.context.close();
  checkpoint('PASS genuine Stripe decline was recorded without marking the order paid. Provider expiry cancelled the order and released its reserved unit.');

  phase='genuine partial refund';
  const request=await call('/orders/'+paid._id+'/returns',{token:customer.token,status:201,body:{productId:items[0]._id,quantity:1,type:'return',reason:'Isolated test return'}});
  const action='/admin/markets/GB/returns/'+request.id+'/action';
  for(const value of ['authorise','receive','inspect','approveRefund'])
    await call(action,{token:owner.token,status:201,body:{action:value,reason:'Authorised isolated Stripe refund test',...(value==='inspect'?{disposition:'damaged'}:value==='approveRefund'?{amountPence:900}:{})}});
  await call('/admin/markets/GB/returns/'+request.id+'/submit-refund',{token:owner.token,status:201,body:{password}});
  const refund=await until(()=>db.collection('order_returns').findOne({_id:new ObjectId(request.id)}),value=>value?.status==='settled','Stripe refund webhook did not settle the case');
  const refunded=await ownOrder(reference);
  assert.ok(refund.providerRefundReference?.startsWith('re_'));
  assert.equal(refunded.sandboxRefundedPence,900);
  assert.equal(refunded.returnRefundApprovedPence,0);
  assert.deepEqual(await stock(items[0]),[4,0,1]);
  results.refund={amountMinor:900,currency:'GBP',status:refund.status,referenceSuffix:refund.providerRefundReference.slice(-10)};
  await nav(admin.page,'Returns & Refunds');
  await admin.page.getByRole('combobox',{name:'Order environment'}).selectOption('sandbox');
  await admin.page.getByRole('button',{name:'Completed',exact:true}).click();
  await admin.page.getByRole('row').filter({hasText:reference}).getByRole('button',{name:'Review',exact:true}).click();
  await capture(admin.page,'08-return-and-refund');
  checkpoint('PASS Stripe Test confirmed a £9.00 partial refund against the original payment. The damaged return added no sellable stock.');

  phase='webhook evidence';
  const webhooks=(await readFile('../tmp/stripe-hosted-webhook-evidence.jsonl','utf8')).trim().split('\n').map(JSON.parse);
  assert.ok(webhooks.some(event=>event.type==='payment_intent.created'&&event.status===200));
  assert.ok(webhooks.some(event=>event.reference===reference&&event.type==='checkout.session.completed'&&event.status===200&&event.duplicate===200));
  assert.ok(webhooks.some(event=>event.reference===results.declineReference&&event.type==='payment_intent.payment_failed'&&event.status===200));
  assert.ok(webhooks.some(event=>event.reference===results.declineReference&&event.type==='checkout.session.expired'&&event.status===200));
  assert.ok(webhooks.some(event=>event.reference===reference&&event.type.startsWith('refund.')&&event.status===200));
  assert.equal(await db.collection('order_events').countDocuments({orderId:String(paid._id),action:'verified_provider_payment_paid'}),1);
  assert.equal(await db.collection('orders').countDocuments({sandbox:{$ne:true}}),0);
  assert.equal(await db.collection('stripe_credentials').countDocuments({_id:'live'}),0);
  results.webhooks=webhooks;
  checkpoint('PASS replay of the genuine signed completion received HTTP 200 twice and created one payment transition. No live orders or credentials exist in the isolated store.');
} catch(error) {
  results.failure={phase,message:String(error.message).replace(/https?:\/\/checkout\.stripe\.com\/[^\s'"}]+/g,'[Stripe checkout URL]').slice(0,1900)};
  console.error(JSON.stringify(results.failure));
  process.exitCode=1;
} finally {
  await writeFile('../tmp/stripe-hosted-rehearsal-results.json',JSON.stringify(results,null,2));
  await browser.close();
  await client.close();
}
