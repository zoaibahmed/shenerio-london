import assert from 'node:assert/strict';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium, expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api='http://localhost:4392/api/v1';
const site='http://localhost:3392/#';
const dir='../docs/implementation/admin-acceptance/payment-handover';
const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const Stripe=require('stripe');
const {MongoClient,ObjectId}=require('mongoose').mongo;
const client=await MongoClient.connect('mongodb://127.0.0.1:27147/shenario?replicaSet=premiumqa');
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
async function pageAt(width,token,cart,record=false){
  const context=await browser.newContext({viewport:{width,height:width>500?980:860},reducedMotion:'reduce',...(record?{recordVideo:{dir:'../tmp/payment-handover-video',size:{width:1280,height:870}}}:{})});
  await context.addInitScript(({token,cart})=>{
    if(token)sessionStorage.setItem('shenerio-session',token);
    if(cart)localStorage.setItem('shenerio-api-cart',cart);
    localStorage.setItem('shenerio-country','GB');
  },{token,cart});
  const page=await context.newPage();
  page.setDefaultTimeout(11000);
  page.on('pageerror',error=>results.errors.push(error.message));
  return {context,page};
}
async function capture(page,name){
  await page.screenshot({path:dir+'/'+name+'.png',fullPage:!name.startsWith('mobile-key-entry'),animations:'disabled',maskColor:'#f2ece7',mask:['after-key-entry','mobile-key-entry','mobile-key-entry-actions'].includes(name)?[]:[
    page.locator('input[type=password],input[name=publishableKey],.checkout-guest-code'),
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
async function audit(page,selector){
  const outcome=await new AxeBuilder({page}).include(selector).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  results.accessibility.push({selector,violations:outcome.violations.map(item=>item.id)});
  assert.deepEqual(outcome.violations.map(item=>({id:item.id,targets:item.nodes.map(node=>node.target)})),[]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}
try {
  await call('/admin/stripe/test',{token:manager.token,status:403});
  await call('/admin/stripe/test',{token:bdManager.token,status:403,body:{apiKey:'invalid'}});
  const testKey='sk_test_CONTRACT_ONLY_'+randomBytes(14).toString('hex');
  const publishable='pk_test_CONTRACT_ONLY_'+randomBytes(14).toString('hex');
  const signing='whsec_CONTRACT_ONLY_'+randomBytes(14).toString('hex');
  const setup=await pageAt(1440,owner.token);
  await setup.page.goto(site+'/admin');
  await setup.page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
  await nav(setup.page,'Payment Setup');
  await expect(setup.page.getByRole('heading',{name:'Stripe Card Payments'})).toBeVisible();
  await expect(setup.page.getByRole('group',{name:'Stripe mode'}).getByRole('button',{name:'Test',exact:true})).toHaveAttribute('aria-pressed','true');
  await capture(setup.page,'after-payment-setup');
  await setup.page.getByRole('button',{name:/Configure Stripe|Update Stripe keys/}).click();
  const drawer=setup.page.getByRole('dialog',{name:'Configure Stripe'});
  await expect(drawer.getByLabel('Test Secret Key',{exact:true})).toBeEditable();
  await drawer.getByRole('button',{name:'Live',exact:true}).click();
  await expect(drawer.getByLabel('Live Secret Key',{exact:true})).toHaveCount(0);
  await expect(drawer.getByRole('button',{name:'Save Keys Securely',exact:true})).toHaveCount(0);
  await expect(drawer.getByText(/Live credentials can only be configured/i)).toBeVisible();
  await capture(setup.page,'after-live-unavailable');
  await drawer.getByRole('button',{name:'Use Test Mode',exact:true}).click();
  for(const label of ['Test Publishable Key','Test Secret Key','Test Webhook Signing Secret','Current owner password']){
    await expect(drawer.getByLabel(label)).toBeEditable();
  }
  assert.equal(await drawer.getByLabel('Test Publishable Key').inputValue(),'');
  assert.equal(await drawer.getByLabel('Test Secret Key',{exact:true}).inputValue(),'');
  assert.equal(await drawer.getByLabel('Test Webhook Signing Secret',{exact:true}).inputValue(),'');
  assert.equal(await drawer.getByLabel('Current owner password').inputValue(),'');
  await audit(setup.page,'.country-drawer');
  const previousVersion=(await db.collection('stripe_credentials').findOne({_id:'test'}))?.version;
  await drawer.getByLabel('Test Secret Key',{exact:true}).fill(testKey+testKey);
  await drawer.getByRole('button',{name:'Save Keys Securely'}).click();
  await expect(drawer.getByText('Paste the Stripe secret key once.',{exact:true})).toBeVisible();
  await drawer.getByLabel('Test Secret Key',{exact:true}).fill('sk_live_fixture_invalid_test_entry');
  await drawer.getByRole('button',{name:'Save Keys Securely'}).click();
  await expect(drawer.getByText('Enter a secret key beginning with sk_test_ or rk_test_.',{exact:true})).toBeVisible();
  await expect(drawer.getByLabel('Test Secret Key',{exact:true})).toBeFocused();
  assert.equal((await db.collection('stripe_credentials').findOne({_id:'test'}))?.version,previousVersion);
  await drawer.getByLabel('Test Publishable Key').fill(publishable);
  const secretInput=drawer.getByLabel('Test Secret Key',{exact:true});
  await secretInput.fill(testKey);
  await drawer.getByRole('button',{name:'Show Stripe secret key',exact:true}).click();
  await expect(secretInput).toHaveAttribute('type','text');
  await drawer.getByRole('button',{name:'Hide Stripe secret key',exact:true}).click();
  await expect(secretInput).toHaveAttribute('type','password');
  await drawer.getByLabel('Test Webhook Signing Secret').fill(signing);
  await drawer.getByLabel('Current owner password').fill('Incorrect isolated owner password');
  await drawer.getByRole('button',{name:'Save Keys Securely'}).click();
  await expect(drawer.getByText('The password did not match.',{exact:true})).toBeVisible();
  assert.equal((await db.collection('stripe_credentials').findOne({_id:'test'}))?.version,previousVersion);
  await drawer.getByLabel('Current owner password').fill(password);
  await drawer.getByRole('button',{name:'Save Keys Securely'}).click();
  await expect(drawer).toHaveCount(0);
  await expect(setup.page.getByText('Keys saved · check connection',{exact:true})).toBeVisible();
  const stored=await db.collection('stripe_credentials').findOne({_id:'test'});
  const stripe=await call('/admin/stripe/test',{token:owner.token});
  for(const value of [testKey,signing,publishable]){
    assert.ok(!JSON.stringify(stored).includes(value));
    assert.ok(!JSON.stringify(stripe).includes(value));
  }
  assert.equal(stripe.saved,true);
  assert.equal(stripe.account,undefined);
  assert.equal(stripe.testCheckoutReady,false);
  if(process.env.QA_VERIFY_STRIPE_REJECTION==='true'){
    const connection=setup.page.waitForResponse(response=>response.url().endsWith('/admin/stripe/test/check')&&response.request().method()==='POST');
    await setup.page.getByRole('button',{name:'Check Connection',exact:true}).click();
    assert.equal((await connection).status(),422);
    await expect(setup.page.getByText('Stripe rejected the test secret key. Confirm it is active and copy it once from the selected Stripe account.',{exact:true})).toBeVisible();
    const after=await call('/admin/stripe/test',{token:owner.token});
    assert.equal(after.account,undefined);
    results.checks.push('Stripe was reached over the network and rejected a disposable invalid key. No merchant credentials or real payment were used.');
  }
  await setup.page.reload();
  await nav(setup.page,'Payment Setup');
  await setup.page.getByRole('group',{name:'Stripe mode'}).getByRole('button',{name:'Test',exact:true}).click();
  await setup.page.getByRole('button',{name:'Update Stripe keys'}).click();
  assert.equal(await drawer.getByLabel('Test Secret Key',{exact:true}).inputValue(),'');
  assert.equal(await drawer.getByLabel('Test Webhook Signing Secret',{exact:true}).inputValue(),'');
  assert.equal(await drawer.getByLabel('Test Publishable Key').inputValue(),'');
  await capture(setup.page,'after-key-entry');
  await drawer.getByRole('button',{name:'Cancel',exact:true}).click();
  const message=Buffer.from(JSON.stringify({id:'evt_isolated_setup_'+marker,type:'account.updated',created:Math.floor(Date.now()/1000),livemode:false,data:{object:{}}}));
  const notification=signature=>fetch(api+'/payment-events/GB/stripe/test',{method:'POST',body:message,
    headers:{'content-type':'application/json','stripe-signature':signature}});
  assert.equal((await notification('invalid')).status,401);
  assert.equal((await notification(Stripe.webhooks.generateTestHeaderString({payload:message.toString(),secret:signing}))).status,200);
  await setup.page.getByRole('button',{name:'Verify Payment Notifications'}).click();
  await expect(setup.page.getByText('Stripe payment notifications are verified.',{exact:true})).toBeVisible();
  await capture(setup.page,'test-keys-saved-and-signed-fixture');
  for(const label of ['Dashboard','Products','Orders','Website Content','Store Settings','Team & Access','Payment Setup']){
    await nav(setup.page,label);
    await expect(setup.page.locator('main [role=alert]').filter({hasText:/could not load|operation could not be completed/i})).toHaveCount(0);
  }
  await setup.context.close();
  results.checks.push('Owner Test key entry, encrypted persistence, blank replacement fields, blocked Live entry, and signed notification verification. Signatures were generated locally.');

  const mobileSetup=await pageAt(390,owner.token);
  await mobileSetup.page.goto(site+'/admin');
  await mobileSetup.page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
  await nav(mobileSetup.page,'Payment Setup');
  const configure=mobileSetup.page.getByRole('button',{name:/Configure Stripe|Update Stripe keys/}).first();
  await configure.focus();
  await mobileSetup.page.keyboard.press('Enter');
  const mobileDrawer=mobileSetup.page.getByRole('dialog',{name:'Configure Stripe'});
  await mobileDrawer.getByRole('button',{name:'Live',exact:true}).click();
  await mobileDrawer.getByRole('button',{name:'Use Test Mode',exact:true}).click();
  await audit(mobileSetup.page,'.country-drawer');
  for(const name of ['Test Publishable Key','Test Secret Key','Test Webhook Signing Secret','Current owner password'])
    assert.equal(await mobileDrawer.getByLabel(name).inputValue(),'');
  await capture(mobileSetup.page,'mobile-key-entry');
  await mobileDrawer.getByRole('button',{name:'Save Keys Securely'}).scrollIntoViewIfNeeded();
  await capture(mobileSetup.page,'mobile-key-entry-actions');
  await mobileSetup.page.keyboard.press('Escape');
  await expect(mobileDrawer).toHaveCount(0);
  await expect(configure).toBeFocused();
  await mobileSetup.context.close();

  const recorded=await pageAt(1280,owner.token,undefined,true);
  await recorded.page.goto(site+'/admin',{waitUntil:'domcontentloaded'});
  await recorded.page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
  await nav(recorded.page,'Payment Setup');
  await recorded.page.getByRole('button',{name:'Update Stripe keys',exact:true}).click();
  const recordedDrawer=recorded.page.getByRole('dialog',{name:'Configure Stripe'});
  await expect(recordedDrawer.getByLabel('Test Secret Key',{exact:true})).toBeEditable();
  await recorded.page.waitForTimeout(800);
  await recordedDrawer.getByRole('button',{name:'Live',exact:true}).click();
  await expect(recordedDrawer.getByRole('button',{name:'Use Test Mode'})).toBeVisible();
  await recorded.page.waitForTimeout(800);
  await recordedDrawer.getByRole('button',{name:'Use Test Mode'}).click();
  await expect(recordedDrawer.getByLabel('Test Secret Key',{exact:true})).toBeEditable();
  await recorded.page.keyboard.press('Escape');
  await expect(recordedDrawer).toHaveCount(0);
  await recorded.page.waitForTimeout(700);
  const video=recorded.page.video();
  await recorded.context.close();
  if(video)await copyFile(await video.path(),dir+'/payment-setup.webm');

  const product=await call('/admin/products',{token:owner.token,status:201,body:{name:'Tracking QA Serum',sku:'SHIP-'+marker,slug:'tracking-'+marker,status:'published',image:'/assets/hero-serum-pack.webp',description:'Isolated test stock',pricePence:3150}});
  const warehouse=await call('/admin/markets/GB/warehouses',{token:owner.token,status:201,body:{
    name:'Training dispatch '+marker,address:'Isolated parcel test',active:true,developmentOnly:true,reason:'Browser test fixture',
  }});
  const original=(await call('/admin/markets/GB',{token:owner.token})).settings;
  const courierId='training-'+marker,serviceId='delivery-'+marker;
  const deliveryPolicy={
    couriers:[...(original?.deliveryPolicy?.couriers??[]),{id:courierId,name:'Training Courier',active:true,trackingTemplate:'https://www.example.com/parcel/{tracking}'}],
    services:[...(original?.deliveryPolicy?.services??[]),{id:serviceId,courierId,warehouseId:warehouse.code,name:'Training Delivery',rate:400,estimate:'Isolated QA estimate',prefixes:[],active:true}],
    cod:original?.deliveryPolicy?.cod??null,freeDelivery:original?.deliveryPolicy?.freeDelivery??null,
  };
  await call('/admin/markets/GB/settings',{token:owner.token,method:'PATCH',body:{ownerPassword:password,policyRevision:original?.policyRevision??0,sandbox:true,deliveryPolicy,reason:'Isolated QA shipping'}});
  const preferences=await call('/admin/store-operations/setup/checkout',{token:owner.token});
  await call('/admin/store-operations/setup/checkout',{token:owner.token,method:'PATCH',body:{revision:preferences.revision,password,value:{guestCheckout:true,accountCheckout:true,requirePhone:false,requireTerms:false}}});
  await call('/admin/markets/GB/products/'+product._id+'/price',{token:owner.token,method:'PATCH',body:{price:3150,reason:'Isolated QA price'}});
  await call('/admin/markets/GB/receipts',{token:owner.token,status:201,body:{productId:product._id,warehouseId:warehouse.code,batch:'Tracking-'+marker,expiry:'2029-06-01',received:5,verified:5,damaged:0,reason:'Isolated QA receipt'}});
  const stock=async()=>{const lot=await db.collection('market_stock_lots').findOne({productId:product._id,warehouseId:warehouse.code});
    return [lot.verified,lot.reserved??0,lot.dispatched??0];};
  results.stock.initial=await stock();
  assert.deepEqual(results.stock.initial,[5,0,0]);
  const {token:cart}=await call('/carts',{body:{},status:201});
  await call('/cart/items?country=GB',{cart,body:{productId:product._id,qty:1},status:201});
  await call('/cart/claim?country=GB',{token:customer.token,cart,body:{},status:201});
  const buyer=await pageAt(390,customer.token,cart);
  await buyer.page.goto(site+'/checkout');
  await buyer.page.getByLabel('Contact email').fill(customer.email);
  await buyer.page.getByLabel('Telephone').fill('07700 900123');
  await buyer.page.getByLabel('Full name',{exact:true}).fill('Order Review Customer');
  await buyer.page.getByLabel('Delivery address',{exact:true}).fill('Isolated test address');
  await buyer.page.getByLabel('Town / City').fill('London');
  await buyer.page.getByLabel('Postcode',{exact:true}).fill('SW1A 1AA');
  await buyer.page.getByLabel('Use sandbox card test (no card details)').check();
  await buyer.page.getByLabel('Sandbox test outcome').selectOption('sandbox_declined');
  const submit=buyer.page.getByRole('button',{name:'Place sandbox order',exact:true});
  await expect(submit).toBeEnabled();
  assert.equal(await buyer.page.locator('input[autocomplete^=cc-]').count(),0);
  await capture(buyer.page,'storefront-payment-handoff');
  await submit.click();
  await expect(buyer.page.getByText(/sandbox payment declined/i)).toBeVisible();
  assert.deepEqual(await stock(),[5,0,0]);
  assert.equal(await db.collection('orders').countDocuments({customerId:customer.id}),0);
  await capture(buyer.page,'isolated-decline');
  await buyer.page.getByLabel('Sandbox test outcome').selectOption('sandbox_success');
  const accepted=buyer.page.waitForResponse(res=>res.url().endsWith('/checkout')&&res.request().method()==='POST');
  await submit.click();
  const response=await accepted;
  const order=await response.json();
  assert.equal(response.status(),201);
  await expect(buyer.page.getByText('Sandbox order received',{exact:true})).toBeVisible();
  await capture(buyer.page,'isolated-order-confirmation');
  results.stock.afterOrder=await stock();
  assert.deepEqual(results.stock.afterOrder,[5,1,0]);
  await call('/orders/'+order.reference,{token:manager.token,status:404});
  await call('/admin/markets/GB/orders/'+order._id,{token:bdManager.token,status:403});

  const staff=await pageAt(1440,owner.token);
  await staff.page.goto(site+'/admin');
  await staff.page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
  await nav(staff.page,'Orders');
  await staff.page.getByRole('textbox',{name:'Search orders'}).fill(order.reference);
  await staff.page.getByRole('button',{name:'View '+order.reference,exact:true}).click();
  const detail=staff.page.getByRole('dialog',{name:order.reference});
  await detail.getByText('Payment',{exact:true}).click();
  await expect(detail.getByRole('button',{name:'View Payment Transaction'})).toBeVisible();
  await capture(staff.page,'order-and-related-transaction');
  await detail.getByRole('button',{name:'View Payment Transaction'}).click();
  await staff.page.getByLabel('Current password').fill(password);
  await staff.page.getByRole('button',{name:'Verify access',exact:true}).click();
  const transaction=staff.page.getByRole('dialog',{name:'Transaction details'});
  await expect(transaction.getByText(order.reference,{exact:false}).first()).toBeVisible();
  await capture(staff.page,'payment-transaction');
  await transaction.getByRole('button',{name:'View order',exact:true}).click();
  await expect(detail).toBeVisible();
  await detail.getByRole('button',{name:'Start packing',exact:true}).click();
  await detail.getByRole('checkbox',{name:/1 × Tracking QA Serum/}).check();
  await detail.getByRole('button',{name:'Confirm packing',exact:true}).click();
  await expect(detail.getByText('Packed',{exact:true})).toBeVisible();
  results.stock.afterPacking=await stock();
  assert.deepEqual(results.stock.afterPacking,[5,1,0]);
  await detail.getByRole('button',{name:'Record courier booking',exact:true}).click();
  await detail.getByLabel('Booking reference',{exact:true}).fill('TRAINING-'+marker);
  await detail.getByLabel('Tracking number (if issued)').fill('TRACK-'+marker);
  await detail.getByLabel('Official tracking link (optional)').fill('https://www.example.com/parcel/TRACK-'+marker);
  await detail.getByRole('button',{name:'Save booking',exact:true}).click();
  await expect(detail.getByText('Booked',{exact:true})).toBeVisible();
  results.stock.afterBooking=await stock();
  assert.deepEqual(results.stock.afterBooking,[5,1,0]);
  await detail.getByRole('button',{name:'Confirm handover',exact:true}).click();
  await detail.getByLabel('Handover reference or confirmation').fill('Training courier pickup confirmed');
  await detail.getByRole('button',{name:'Record handover',exact:true}).click();
  await expect(detail.getByText('Handed to courier',{exact:true})).toBeVisible();
  results.stock.afterHandover=await stock();
  assert.deepEqual(results.stock.afterHandover,[4,0,1]);
  await call('/admin/markets/GB/orders/'+order._id,{token:owner.token,method:'PATCH',body:{status:'dispatched',deliveryEvidence:'Duplicate request'}});
  assert.deepEqual(await stock(),[4,0,1]);
  await detail.getByRole('button',{name:'Update tracking',exact:true}).click();
  await capture(staff.page,'manual-tracking');
  for(const deliveryState of ['in_transit','out_for_delivery','delivered']){
    await detail.getByLabel('Courier update',{exact:true}).selectOption(deliveryState);
    await detail.getByLabel('Carrier update or evidence reference').fill('Training scan '+deliveryState);
    await detail.getByRole('button',{name:'Save delivery update',exact:true}).click();
    const names={in_transit:'On the way',out_for_delivery:'Out for delivery',delivered:'Delivered'};
    await expect(detail.getByText(names[deliveryState],{exact:true})).toBeVisible();
  }
  results.stock.afterDelivery=await stock();
  assert.deepEqual(results.stock.afterDelivery,[4,0,1]);
  const event=await db.collection('order_events').findOne({orderId:order._id,action:'order_delivered'});
  assert.ok(event.actor&&event.occurredAt&&event.source==='manual_carrier_record');
  assert.ok(await db.collection('audit_logs').findOne({recordId:order._id,action:'order_delivered',source:'manual_carrier_record'}));
  await staff.context.close();

  await buyer.page.goto(site+'/account?section=orders&order='+encodeURIComponent(order.reference));
  await expect(buyer.page.getByRole('heading',{name:order.reference})).toBeVisible();
  await expect(buyer.page.getByRole('list',{name:'Order progress'}).getByText('Delivered',{exact:true})).toBeVisible();
  await capture(buyer.page,'customer-my-orders-and-timeline');
  await audit(buyer.page,'.customer-order-details');
  await buyer.context.close();
  const guestCart=await call('/carts',{body:{},status:201});
  await call('/cart/items?country=GB',{cart:guestCart.token,body:{productId:product._id,qty:1},status:201});
  const guestOrder=await call('/checkout',{cart:guestCart.token,status:201,body:{email:'guest-'+marker+'@example.invalid',country:'GB',
    deliveryAddress:{name:'Guest QA',line1:'Test address',city:'London',postalCode:'SW1A 1AA',country:'GB',phone:'07700 900123'},paymentMethod:'sandbox',
    paymentToken:'sandbox_success',shippingMethod:serviceId,idempotencyKey:randomUUID(),expectedTotalPence:3550}});
  await call('/guest-orders/access',{body:{reference:guestOrder.reference,accessCode:'wrong'},status:404});
  const guest=await pageAt(390);
  await guest.page.goto(site+'/order-tracking');
  await guest.page.getByLabel('Order number').fill(guestOrder.reference);
  await guest.page.getByLabel('Private access code').fill(guestOrder.guestAccessCode);
  await guest.page.getByRole('button',{name:'Find order'}).click();
  await expect(guest.page.getByText('Guest QA, Test address, London, SW1A 1AA, United Kingdom')).toBeVisible();
  assert.ok(await guest.page.getByRole('list',{name:'Order progress'}).locator('li[data-complete=false]').count()>0);
  await capture(guest.page,'secure-guest-tracking');
  await guest.context.close();
  results.checks.push('Chromium checkout decline and confirmation, real order and transaction links, manual UK tracking, protected guest lookup, country denial, and stock invariants.');

  const stripeFixture={reference:'TEST-STRIPE-BROWSER-'+marker,marketCode:'GB',country:'GB',currency:'GBP',sandbox:true,
    customerId:customer.id,items:[],totalPence:3550,createdAt:new Date(),status:'pending',activeHostedCheckout:true,
    paymentStatus:'pending',paymentMethod:'card',stockDisposition:'reserved',payment:{provider:'stripe_test',providerReference:'cs_test_browser_'+marker}};
  const stripeOrder=await db.collection('orders').insertOne(stripeFixture);
  const returning=await pageAt(390,customer.token);
  await returning.page.addInitScript(({reference,ownerId})=>sessionStorage.setItem('shenerio-stripe-receipt',JSON.stringify({reference,ownerId,sandbox:true})),
    {reference:stripeFixture.reference,ownerId:customer.id});
  await returning.page.goto(site+'/checkout?stripe=return');
  await expect(returning.page.getByText('Awaiting payment confirmation.',{exact:true})).toBeVisible();
  await returning.context.close();
  const completed=JSON.stringify({id:'evt_browser_paid_'+marker,livemode:false,type:'checkout.session.completed',created:Math.floor(Date.now()/1000),data:{object:{
    id:stripeFixture.payment.providerReference,client_reference_id:stripeFixture.reference,amount_total:3550,currency:'gbp',
    livemode:false,mode:'payment',payment_status:'paid',payment_intent:'pi_browser_'+marker,
  }}});
  const paid=await fetch(api+'/payment-events/GB/stripe/test',{method:'POST',body:completed,headers:{
    'content-type':'application/json','stripe-signature':Stripe.webhooks.generateTestHeaderString({payload:completed,secret:signing}),
  }});
  assert.equal(paid.status,200);
  assert.equal((await db.collection('orders').findOne({_id:stripeOrder.insertedId})).paymentStatus,'paid');
  const returned=await pageAt(390,customer.token);
  await returned.page.addInitScript(({reference,ownerId})=>sessionStorage.setItem('shenerio-stripe-receipt',JSON.stringify({reference,ownerId,sandbox:true})),
    {reference:stripeFixture.reference,ownerId:customer.id});
  await returned.page.goto(site+'/checkout?stripe=return');
  await expect(returned.page.getByRole('heading',{name:'Payment confirmed.'})).toBeVisible();
  await expect(returned.page.getByText(stripeFixture.reference,{exact:true})).toBeVisible();
  await capture(returned.page,'signed-fixture-payment-return');
  await returned.context.close();
  results.checks.push('A return URL alone showed pending. A locally signed Stripe completion updated the isolated order with the browser closed. Reopening showed the persistent reference and verified status.');
  assert.deepEqual(results.errors,[]);
  console.log(JSON.stringify(results,null,2));
} finally{
  await writeFile('../tmp/payment-tracking-results.json',JSON.stringify(results,null,2));
  await browser.close();
  await client.close();
}
