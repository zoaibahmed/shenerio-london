import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { chromium,expect } from 'playwright/test';

const api='http://localhost:4087/api/v1';
const site='http://localhost:3087/#/admin';
const evidence='../docs/implementation/admin-acceptance/payments-final';
const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient,ObjectId}=require('mongoose').mongo;
const mongo=await MongoClient.connect('mongodb://127.0.0.1:27139/shenario?replicaSet=settingsqa');
const db=mongo.db();
assert.equal((await fetch(api+'/health').then(r=>r.json())).isolatedTest,true);
const stamp=randomUUID().slice(0,8),password='Isolated payment QA '+randomUUID();
const checks=[],pages=[],errors=[];
await mkdir(evidence,{recursive:true});
async function request(path,{token,status=200,body,cart,method=body?'POST':'GET'}={}){
  const response=await fetch(api+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(cart?{'x-cart-token':cart}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  if(response.status!==status)assert.equal(response.status,status,method+' '+path+' '+await response.text());
  return response.json();
}
async function code(challenge){
  const hash=createHash('sha256').update(challenge).digest('hex');
  let mail='';
  for(let attempt=0;attempt<20&&!mail;attempt++){
    mail=await readFile('../tmp/auth-test-mail/'+hash+'.eml','utf8').catch(()=> '');
    if(!mail)await new Promise(resolve=>setTimeout(resolve,100));
  }
  return /Your verification code is: (\d{6})/.exec(mail.replace(/=\r?\n/g,''))[1];
}
async function fixture(name,assignments){
  const email=name.toLowerCase().replaceAll(' ','-')+'-'+stamp+'@example.invalid';
  const user=await db.collection('users').insertOne({name,email,role:assignments?'MARKET_STAFF':'SUPER_ADMIN',staffStatus:'active',password:await require('bcrypt').hash(password,10)});
  if(assignments)await db.collection('market_staff').insertOne({_id:user.insertedId,assignments});
  const {challengeId}=await request('/auth/login',{status:201,body:{email,password}});
  const {access_token:token}=await request('/auth/otp/verify',{status:201,body:{challengeId,code:await code(challengeId)}});
  const unlock=await request('/auth/verify-access',{token,status:201,body:{password}});
  if(unlock.challengeId)await request('/auth/otp/verify',{token,status:201,body:{challengeId:unlock.challengeId,code:await code(unlock.challengeId)}});
  return token;
}

const owner=await fixture('Review owner');
const products=await fixture('UK product manager',{GB:['products']});
const orders=await fixture('UK order manager',{GB:['orders']});
const returns=await fixture('UK returns manager',{GB:['returns']});
const bdOrders=await fixture('BD order manager',{BD:['orders']});

const market=(code,path)=>'/admin/markets/'+code+path;
async function configure(code){
  const postalCode=code==='GB'?'SW1A 1AA':'1205';
  const address={name:code+' test recipient',line1:'Isolation address',line2:'Second line',city:'Test city',postalCode,country:code,phone:'+44 7700 900118'};
  const {code:warehouseId}=await request(market(code,'/warehouses'),{token:owner,status:201,body:{name:'Payment QA pickup '+stamp,address:'Isolated QA warehouse',active:true,developmentOnly:true,reason:'Isolated payment testing'}});
  const current=(await request(market(code,''),{token:owner})).settings;
  const policy=current?.deliveryPolicy??{couriers:[],services:[],freeDelivery:null,cod:null};
  const courierId='payment-carrier-'+stamp,serviceId='payment-service-'+stamp;
  const couriers=[...policy.couriers,{id:courierId,name:'QA Manual Carrier '+stamp,active:true,trackingTemplate:''}];
  const services=[...policy.services,{id:serviceId,name:'QA Standard Delivery',courierId,warehouseId,rate:400,estimate:'Rehearsal window',prefixes:[],active:true}];
  const cod=code==='BD'?{courierId,enabled:true,partner:'Isolated COD rehearsal',reconciliation:'Verify test receipts',terms:'Rehearsal only',prefixes:[],fee:100,minimum:0,maximum:100000}:policy.cod;
  await request(market(code,'/settings'),{token:owner,method:'PATCH',body:{ownerPassword:password,policyRevision:current?.policyRevision??0,sandbox:true,deliveryPolicy:{...policy,couriers,services,cod},reason:'Isolated test shipping'}});
  return {address,serviceId,warehouseId};
}
const browser=await chromium.launch();
try{
  const product=await request('/admin/products',{token:owner,status:201,body:{name:'Sandbox Serum '+stamp,slug:'sandbox-serum-'+stamp,sku:'QA-'+stamp,description:'Isolated verification fixture.',image:'/assets/serum-main.jpeg',pricePence:2490,status:'published'}});
  const checkoutSettings=await request('/admin/store-operations/setup/checkout',{token:owner});
  await request('/admin/store-operations/setup/checkout',{token:owner,method:'PATCH',body:{revision:checkoutSettings.revision,value:{guestCheckout:true,requireTerms:false,orderNotes:true}}});
  const placed={};
  const stock={};
  for(const code of ['GB','BD']){
    const {address,serviceId,warehouseId}=await configure(code);
    const method=code==='GB'?'sandbox':'CASH_ON_DELIVERY';
    if(code==='BD')await request(market(code,'/products/'+product._id+'/price'),{token:owner,method:'PATCH',body:{price:2590,reason:'Isolated payment test BDT price'}});
    await request(market(code,'/receipts'),{token:owner,status:201,body:{productId:product._id,warehouseId,batch:'Payment-'+stamp,expiry:'2029-07-01',received:2,verified:2,damaged:0,reason:'Isolated payment QA'}});
    const {token:cart}=await request('/carts',{status:201,body:{}});
    await request('/cart/items',{cart,status:201,body:{productId:product._id,qty:1}});
    const quote=await request('/checkout/quote',{cart,status:201,body:{country:code,postalCode:address.postalCode,paymentMethod:method,shippingMethod:serviceId}});
    const body={email:'test-recipient-'+stamp+'@example.invalid',country:code,deliveryAddress:address,orderNote:'Isolated customer delivery note',shippingMethod:serviceId,paymentMethod:method,
      expectedTotalPence:quote.totalPence,idempotencyKey:randomUUID()};
    await request('/checkout',{cart,status:201,body});
    await request('/checkout',{cart,status:201,body});
    const order=await db.collection('orders').findOne({idempotencyKey:body.idempotencyKey});
    assert.equal(await db.collection('orders').countDocuments({idempotencyKey:body.idempotencyKey}),1);
    placed[code]=order;
    const lot=await db.collection('market_stock_lots').findOne({marketCode:code,productId:product._id,warehouseId});
    stock[code]=[lot.verified,lot.reserved,lot.dispatched??0];
    assert.deepEqual(stock[code],[2,1,0]);
  }
  const uk=placed.GB,bd=placed.BD;
  const url=(code,path='')=>market(code,'/transactions'+path);
  const testList=code=>request(url(code,'?dataset=test&q='+placed[code].reference),{token:owner});
  assert.equal((await testList('GB')).items[0].transactionStatus,'successful');
  assert.equal((await testList('BD')).items[0].transactionStatus,'pending');
  assert.equal((await request(url('GB','?q='+uk.reference),{token:owner})).total,0);
  assert.equal((await request(url('GB','?dataset=test&status=failed&q='+uk.reference),{token:owner})).total,0);
  assert.equal((await request(url('GB','?dataset=test&from=2030-01-01&q='+uk.reference),{token:owner})).total,0);
  assert.equal((await request(url('GB','?dataset=test&page=2&q='+uk.reference),{token:owner})).items.length,0);
  await request(url('GB','/'+bd._id),{token:owner,status:404});
  await request(url('GB','/'+uk._id),{token:bdOrders,status:403});
  await request(url('GB','/'+uk._id),{token:products,status:403});
  await request(url('GB','?dataset=test'),{token:orders,status:403});
  await request(url('GB','/'+uk._id),{token:returns,status:404});
  const ownOrderPayment=await request(url('GB','/'+uk._id),{token:orders});
  assert.equal(ownOrderPayment.email,undefined);
  assert.equal((await request(url('GB','/'+uk._id),{token:owner})).email,uk.email);
  await request('/admin/stripe/live',{token:orders,status:403});
  const returnId=new ObjectId();
  await db.collection('order_returns').insertOne({_id:returnId,type:'return',orderId:String(uk._id),marketCode:'GB',currency:'GBP',sandbox:true,
    reference:uk.reference,status:'inspected',reason:'Isolated return linkage fixture',productId:product._id,quantity:1,createdAt:new Date(),updatedAt:new Date()});
  assert.equal((await request(url('GB','/'+uk._id),{token:returns})).refunds[0]._id,String(returnId));
  await request(market('GB','/returns/'+returnId+'/action'),{token:returns,status:403,body:{action:'approveRefund',reason:'Verify action permissions',amountPence:50}});
  await request(market('GB','/returns/'+returnId+'/submit-refund'),{token:orders,status:403,body:{password}});
  const record=await request(market('GB','/orders/'+uk._id),{token:orders});
  assert.equal(record.totalPence,uk.totalPence);
  assert.equal(record.lines[0].pricePence,2490);
  assert.equal((await request(market('GB','/orders/'+uk._id+'/delivery-address'),{token:orders})).orderNote,'Isolated customer delivery note');
  checks.push({checkoutReferences:[uk.reference,bd.reference],stock,gbStatus:'successful',bdStatus:'pending',restrictedRolesVerified:true});

  const navigation=['Dashboard','Products','Orders','Payment Transactions','Returns & Refunds','Payment Setup','Website Content','Store Settings','Team & Access'];
  for(const width of [1440,1280,1024,768,390,375]){
    const context=await browser.newContext({viewport:{width,height:940},reducedMotion:'reduce'});
    await context.addInitScript(token=>sessionStorage.setItem('shenerio-session',token),owner);
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push({width,message:error.message}));
    await page.goto(site);
    const country=page.getByRole('combobox',{name:'Admin market'});
    await expect(country).toBeVisible();
    await country.selectOption('GB');
    const nav=page.locator('#admin-navigation');
    async function find(label){
      if(!await nav.isVisible())await page.locator('.admin-menu-toggle').click();
      await nav.getByRole('button',{name:label,exact:true}).click();
    }
    if(!await nav.isVisible())await page.locator('.admin-menu-toggle').click();
    assert.deepEqual(await nav.locator('.adm-group-pages button').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label'))),navigation);
    if(width===1440||width===390)await page.screenshot({path:evidence+'/sidebar-'+width+'.png'});
    await find('Payment Transactions');
    await page.getByLabel('Current password').fill(password);
    await page.getByRole('button',{name:'Verify access',exact:true}).click();
    await page.getByRole('button',{name:'Filters',exact:true}).click();
    await page.getByRole('combobox',{name:'Records'}).selectOption('test');
    await page.getByRole('button',{name:'Filters',exact:true}).click();
    await page.getByRole('textbox',{name:'Search transactions'}).fill(uk.reference);
    const openTransaction=page.getByRole('button',{name:'View transaction '+uk.reference,exact:true});
    await expect(openTransaction).toBeVisible();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(width===1440||width===390)await page.screenshot({path:evidence+'/transactions-'+width+'.png'});
    if(width===1440){
      const result=await new AxeBuilder({page}).include('.transaction-workspace').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
      assert.deepEqual(result.violations.map(row=>row.id),[]);
    }
    await openTransaction.click();
    const drawer=page.getByRole('dialog',{name:'Transaction details'});
    await expect(drawer.getByText('Returns and refunds',{exact:true})).toBeVisible();
    if(width===1440||width===390)await page.screenshot({path:evidence+'/transaction-details-'+width+'.png'});
    await drawer.getByRole('button',{name:'View order'}).click();
    await expect(page.getByRole('button',{name:'View Payment Transaction'})).toBeVisible();
    if(width===1440)await page.screenshot({path:evidence+'/order-payment-link-1440.png'});
    await page.getByRole('button',{name:'View Payment Transaction'}).click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button',{name:'View related refund'}).click();
    await expect(page.getByRole('dialog').getByRole('button',{name:'View Payment Transaction'})).toBeVisible();
    if(width===1440)await page.screenshot({path:evidence+'/refund-link-1440.png'});
    await page.keyboard.press('Escape');
    await find('Payment Setup');
    await expect(page.getByText('Card Payments Not Connected',{exact:true})).toBeVisible();
    if(width===1440||width===390)await page.screenshot({path:evidence+'/stripe-setup-'+width+'.png'});
    await page.getByRole('button',{name:'Configure Stripe'}).click();
    await page.getByText('Live payment requirements',{exact:true}).click();
    await expect(page.getByText('Live payment readiness',{exact:true})).toBeVisible();
    if(width===1440)await page.screenshot({path:evidence+'/stripe-live-1440.png'});
    await page.getByRole('button',{name:'Test',exact:true}).click();
    await expect(page.getByRole('button',{name:'Add keys'})).toBeDisabled();
    if(width===1440)await page.screenshot({path:evidence+'/stripe-test-1440.png'});
    pages.push(width);
    await context.close();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS transactions, role restrictions, order and refund navigation, isolated market checkout, status filtering and browser widths',pages.join(', '));
}finally{
  await writeFile('../tmp/payment-final-browser-results.json',JSON.stringify({checks,pages,errors},null,2));
  await browser.close();
  await mongo.close();
}
