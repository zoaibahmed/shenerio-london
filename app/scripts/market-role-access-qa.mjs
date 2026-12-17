import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {chromium,expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient}=require('mongoose').mongo;
const bcrypt=require('bcrypt');
const api='http://localhost:4084/api/v1', site='http://localhost:3084/#/admin';
assert.equal((await fetch(api+'/health').then(response=>response.json())).isolatedTest,true);
const mongo=await MongoClient.connect('mongodb://127.0.0.1:27131/shenario?replicaSet=phase3qa');
const db=mongo.db('shenario'), runId=randomUUID().slice(0,12), password='Role verification '+randomUUID();
const browser=await chromium.launch();
const evidence=new URL('../../docs/implementation/admin-acceptance/stage-2/permissions/',import.meta.url);
await mkdir(evidence,{recursive:true});
const screenshot=(page,name)=>page.screenshot({path:fileURLToPath(new URL(name+'.png',evidence))});
const rolePages={
  operations:['Orders','Inventory','Warehouses','Shipping','Contact enquiries','Returns & refunds'],
  inventory:['Inventory','Warehouses','Shipping'], products:['Products','Market pricing'],
  orders:['Orders','Shipments & tracking','Returns & refunds'], support:['Customers','Contact enquiries','Orders'],
  finance:['Analytics','Payments','Payment methods','Returns & refunds'], marketing:['Promotions'], developer:['Launch readiness'],
};
const restrictedPages={operations:'Payments',inventory:'Products',products:'Inventory',orders:'Payments',support:'Returns & refunds',finance:'Inventory',marketing:'Orders',developer:'Products'};
const labelFor=value=>({'Analytics':'Reports','Launch readiness':'Ready to sell?','Shipments & tracking':'Track deliveries','Contact enquiries':'Customer inbox','Payment methods':'Payment setup','Market pricing':'Selling prices'})[value]??value;
const codeFor=role=>['operations','orders','support','developer'].includes(role)?'GB':'BD';
const remote=code=>code==='GB'?'BD':'GB';

async function apiCall(route,method='GET',data,token,expected=200) {
  const response=await fetch(api+route,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  assert.equal(response.status,expected,`${method} ${route}`);
  return response.json();
}
async function identity(role) {
  const email=`roles-${role}-${runId}@example.invalid`;
  const {insertedId}=await db.collection('users').insertOne({name:`Isolated ${role}`,email,password:await bcrypt.hash(password,10),role:role==='owner'?'SUPER_ADMIN':'MARKET_STAFF',createdAt:new Date()});
  return {email,id:String(insertedId)};
}
async function otp(envelope,token) {
  const file=createHash('sha256').update(envelope.challengeId).digest('hex')+'.eml';
  const message=(await readFile(new URL('../../tmp/auth-test-mail/'+file,import.meta.url),'utf8')).replace(/=\r?\n/g,'');
  const code=/Your verification code is: (\d{6})/.exec(message)?.[1];
  assert.ok(code);
  return apiCall('/auth/otp/verify','POST',{challengeId:envelope.challengeId,code},token,201);
}
async function signIn(user) {
  return (await otp(await apiCall('/auth/login','POST',{email:user.email,password},undefined,201))).access_token;
}
async function verified(token) {
  const result=await otp(await apiCall('/auth/verify-access','POST',{password},token,201),token);
  assert.ok(result.sensitiveUntil);
}
async function filterNav(page,text) {
  const nav=page.locator('#admin-navigation');
  if(!await nav.isVisible())await page.locator('.admin-menu-toggle').click();
  await nav.getByRole('textbox',{name:'Find a management page'}).fill(labelFor(text));
  return nav.getByRole('button',{name:labelFor(text),exact:true});
}
async function navigate(page,text) {
  await (await filterNav(page,text)).click();
  await expect(page.getByRole('heading',{level:1,name:labelFor(text),exact:true})).toBeVisible();
}
async function safeLayout(page) {
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
}
async function checkAccessibility(page, selector) {
  const audit=await new AxeBuilder({page}).include(selector).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  assert.deepEqual(audit.violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)})),[]);
}
async function verifyInBrowser(page) {
  const gate=page.locator('.adm-sensitive-gate');
  await gate.getByLabel('Current password').fill(password);
  const response=page.waitForResponse(result=>result.url().endsWith('/auth/verify-access')&&result.request().method()==='POST');
  await gate.getByRole('button',{name:'Verify access',exact:true}).click();
  const info=await (await response).json();
  const file=createHash('sha256').update(info.challengeId).digest('hex')+'.eml';
  const message=(await readFile(new URL('../../tmp/auth-test-mail/'+file,import.meta.url),'utf8')).replace(/=\r?\n/g,'');
  const code=/Your verification code is: (\d{6})/.exec(message)?.[1];
  assert.ok(code);
  await gate.getByLabel('Access verification code').fill(code);
  await gate.getByRole('button',{name:'Verify access',exact:true}).click();
  await expect(gate).toHaveCount(0);
}

try {
  const owner=await signIn(await identity('owner'));
  const productName='Role QA product '+runId, slug='role-qa-'+runId;
  const {insertedId}=await db.collection('products').insertOne({name:productName,sku:runId.toUpperCase(),slug,status:'published',description:'Shared catalogue content',pricePence:2690,stock:0,reserved:0,createdAt:new Date()});
  const productId=String(insertedId);
  const testOrder = {customerId:'stage1:'+runId,currency:'GBP',country:'GB',marketCode:'GB',sandbox:true,createdAt:new Date(),lines:[]};
  const readyReference='STAGE-GB-'+runId, codReference='STAGE-BD-'+runId;
  await db.collection('orders').insertMany([
    {...testOrder,idempotencyKey:randomUUID(),reference:readyReference,status:'pending',paymentStatus:'sandbox_confirmed'},
    {...testOrder,idempotencyKey:randomUUID(),reference:codReference,marketCode:'BD',country:'BD',currency:'BDT',status:'delivered',paymentMethod:'CASH_ON_DELIVERY',paymentStatus:'unpaid',codReconciliation:'awaiting_reconciliation'},
    {...testOrder,idempotencyKey:randomUUID(),reference:'STAGE-CARD-'+runId,marketCode:'BD',country:'BD',currency:'BDT',status:'pending',paymentMethod:'CARD',paymentStatus:'pending',paymentReviewRequired:true},
  ]);
  const originalUKPrice=(await apiCall('/products/'+productId+'?country=GB')).pricePence;
  const offer={name:'Isolated promotion',code:('ROLE-'+runId).toUpperCase(),discountPercent:5,minimumPence:0,startsAt:new Date().toISOString(),endsAt:new Date(Date.now()+3600000).toISOString()};
  const users={};
  for(const role of Object.keys(rolePages)) {
    const code=codeFor(role), user=await identity(role);
    const assigned=await apiCall(`/admin/markets/staff/${user.id}`,'PATCH',{assignments:{[code]:[role]},ownerPassword:password},owner);
    assert.deepEqual(assigned.assignments,{[code]:[role]});
    const token=await signIn(user);
    users[role]={...user,token};
    const access=await apiCall('/admin/markets','GET',undefined,token);
    assert.deepEqual(access.markets,[code]);
    assert.equal(access.globalAccess,false);
    await apiCall('/admin/markets/'+remote(code),'GET',undefined,token,403);
    await apiCall('/admin/products','GET',undefined,token,403);
    await apiCall('/admin/staff','GET',undefined,token,403);
    if(role==='marketing')await apiCall('/admin/markets/BD/promotions','POST',offer,token,201);

    const context=await browser.newContext({viewport:{width:['products','finance'].includes(role)?390:1440,height:900},reducedMotion:'reduce'});
    try {
      await context.addInitScript(value=>sessionStorage.setItem('shenerio-session',value),token);
      const page=await context.newPage(), errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(site);
      await expect(page.getByRole('combobox',{name:'Admin market'})).toHaveValue(code);
      const queue=page.getByRole('region',{name:'Needs attention'});
      await expect(queue).toBeVisible();
      await safeLayout(page);
      if(role==='operations') {
        await expect(queue.getByRole('button',{name:/Confirm cash received/})).toHaveCount(0);
        await screenshot(page,'gb-operations-1440');
        await queue.getByRole('button',{name:/Ready for packing/}).focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('button',{name:'To Pack',exact:true})).toHaveAttribute('aria-pressed','true');
        await expect(page.getByText(readyReference,{exact:true})).toBeVisible();
        await expect(page.getByRole('heading',{level:1,name:'Orders',exact:true})).toBeFocused();
        await screenshot(page,'gb-packing-queue-1440');
        await apiCall('/admin/markets/GB/orders?tab=payment_review','GET',undefined,token,403);
      }
      if(role==='finance') {
        await expect(queue.getByRole('button',{name:/Ready for packing/})).toHaveCount(0);
        await screenshot(page,'bd-finance-390');
        await apiCall('/admin/markets/BD/reconciliation','GET',undefined,token,403);
        await queue.getByRole('button',{name:/Confirm cash received/}).click();
        await verifyInBrowser(page);
        await expect(page.getByRole('button',{name:'Cash to Confirm',exact:true})).toHaveAttribute('aria-pressed','true');
        await page.getByRole('button',{name:'Show test records'}).click();
        await expect(page.getByText(codReference,{exact:true})).toBeVisible();
        await safeLayout(page);
        await screenshot(page,'bd-cod-queue-390');
      }
      if(role==='marketing') {
        await queue.getByRole('button',{name:/Promotion drafts/}).click();
        await expect(page.getByRole('button',{name:'Promotion drafts',exact:true})).toHaveAttribute('aria-pressed','true');
      }
      for(const label of rolePages[role])await expect(await filterNav(page,label)).toBeVisible();
      await expect(await filterNav(page,restrictedPages[role])).toHaveCount(0);
      if(role==='products') {
        await navigate(page,'Products');
        await page.getByRole('button',{name:'View '+productName}).click();
        await page.getByRole('button',{name:'Edit website listing'}).click();
        const editor=page.locator('.market-listing-editor');
        await editor.getByLabel('Local description').fill('Private role-tested draft');
        await editor.getByLabel('Reason for change').fill('Isolated catalogue change');
        await editor.getByRole('button',{name:'Save private draft'}).click();
        await expect(page.getByText('Changes saved.',{exact:true})).toBeVisible();
        await expect(editor.getByRole('button',{name:'Apply publication decision'})).toHaveCount(0);
        await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
        await navigate(page,'Market pricing');
        await page.getByRole('button',{name:'Edit price for '+productName}).click();
        await page.getByLabel('New price (BDT)',{exact:true}).fill('1880');
        await page.getByLabel('Reason for change').fill('Isolated Bangladesh price');
        await page.getByRole('button',{name:'Save price',exact:true}).click();
        await expect(page.getByText('Changes saved.',{exact:true})).toBeVisible();
        await expect(page.locator('.country-products li').filter({hasText:productName})).toContainText(/1,880.00/);
      }
      if(role==='orders'||role==='finance') {
        await navigate(page,'Orders');
        await page.getByRole('button',{name:'Filter',exact:true}).click();
        if(role==='orders')await expect(page.getByLabel('Filter by payment method')).toHaveCount(0);
        else await expect(page.getByLabel('Filter by payment method')).toBeVisible();
      }
      if(role==='marketing') {
        await navigate(page,'Promotions');
        const savedDraft=page.locator('.staff-audit-feed > li').filter({hasText:offer.code});
        await savedDraft.getByRole('button',{name:'Edit draft',exact:true}).click();
        const editor=page.locator('section').filter({has:page.getByRole('heading',{name:'Edit promotion draft',exact:true})}).last();
        await expect(editor.getByLabel('Code',{exact:true})).toHaveValue(offer.code);
        await editor.getByLabel('Discount (%)',{exact:true}).fill('10');
        await editor.getByRole('button',{name:'Save draft',exact:true}).click();
        await expect(page.getByText('Changes saved.',{exact:true})).toBeVisible();
        await expect(savedDraft.getByRole('button',{name:'Review for approval'})).toHaveCount(0);
      }
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }

  for(const width of [1440,768,390]) {
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    try {
      await context.addInitScript(value=>sessionStorage.setItem('shenerio-session',value),owner);
      const page=await context.newPage();
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(site);
      await expect(page.getByRole('heading',{level:1,name:'All markets'})).toBeVisible();
      await expect(page.getByRole('region',{name:'Needs attention'})).toBeVisible();
      await safeLayout(page);
      if(width===1440) await checkAccessibility(page,'.admin-shell main');
      await screenshot(page,'owner-'+width);
      await page.getByRole('main').getByRole('button',{name:'Staff & permissions',exact:true}).click();
      const record=page.locator('.staff-directory > li').filter({hasText:users.products.email});
      const trigger=record.getByRole('button',{name:'Permissions',exact:true});
      await trigger.click();
      const drawer=page.getByRole('dialog',{name:'Edit market permissions'});
      await expect(drawer).toBeVisible();
      await safeLayout(page);
      if(width===390) await checkAccessibility(page,'.adm-staff-drawer');
      if(width!==768) await screenshot(page,'staff-permissions-'+width);
      await drawer.getByRole('button',{name:/United Kingdom/}).click();
      await drawer.getByRole('group',{name:'United Kingdom',exact:true}).getByRole('checkbox',{name:/Inventory manager/}).check();
      await drawer.getByRole('button',{name:'Cancel',exact:true}).click();
      await drawer.getByRole('region',{name:'Discard staff changes?'}).getByRole('button',{name:'Keep editing'}).click();
      await expect(drawer.getByRole('group',{name:'United Kingdom',exact:true}).getByRole('checkbox',{name:/Inventory manager/})).toBeChecked();
      await drawer.getByRole('button',{name:'Cancel',exact:true}).click();
      await drawer.getByRole('region',{name:'Discard staff changes?'}).getByRole('button',{name:'Discard changes'}).click();
      await expect(drawer).toHaveCount(0);
      await expect(trigger).toBeFocused();
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }

  const local=code=>'/admin/markets/'+code;
  const productRoute=local('BD')+'/products/'+productId;
  const {token:productToken}=users.products;
  const draft=await db.collection('market_products').findOne({marketCode:'BD',productId});
  assert.equal(draft.listingDraft.description,'Private role-tested draft');
  assert.equal(draft.price,188000);
  assert.equal((await apiCall('/products/'+productId+'?country=BD')).description,'Shared catalogue content');
  assert.equal((await apiCall('/products/'+productId+'?country=GB')).pricePence,originalUKPrice);
  await apiCall(productRoute+'/listing','PATCH',{action:'publish',revision:draft.listingRevision,reason:'Outside approval'},productToken,403);
  const privateOverview=await apiCall(local('BD'),'GET',undefined,productToken);
  assert.equal(privateOverview.stockVisible,false);
  assert.deepEqual(privateOverview.lots,[]);
  assert.deepEqual(privateOverview.warehouses,[]);
  assert.equal(privateOverview.metrics,null);
  await apiCall(local('GB')+'/products/'+productId+'/price','PATCH',{price:1234,reason:'Other market'},productToken,403);

  const {token:operations}=users.operations, {token:inventory}=users.inventory;
  const location={name:'Isolated role warehouse',address:'QA address',stockLocation:'QA shelf',team:'Isolated fixture',active:true,developmentOnly:true,reason:'Role verification'};
  await apiCall(local('GB')+'/warehouses','POST',location,operations,201);
  const warehouse=await apiCall(local('BD')+'/warehouses','POST',location,owner,201);
  await apiCall(local('BD')+'/warehouses','POST',location,inventory,403);
  const batch='role-'+runId;
  await apiCall(local('BD')+'/receipts','POST',{warehouseId:warehouse.code,productId,batch,expiry:'2029-05-14',received:2,verified:2,damaged:0,reason:'Inventory role intake'},inventory,201);
  const lot=await db.collection('market_stock_lots').findOne({batch});
  await apiCall(local('BD')+'/lots/'+lot._id+'/adjust','POST',{action:'quarantine',quantity:1,reason:'Inventory role adjustment'},inventory,201);
  assert.equal((await db.collection('market_stock_lots').findOne({_id:lot._id})).quarantined,1);

  const {insertedId:order}=await db.collection('orders').insertOne({customerId:'fixture:'+runId,idempotencyKey:randomUUID(),marketCode:'GB',country:'GB',reference:'ROLE-GB-'+runId,status:'pending',currency:'GBP',sandbox:true,paymentStatus:'sandbox_confirmed',createdAt:new Date(),lines:[]});
  await apiCall(local('GB')+'/orders/'+order,'PATCH',{status:'processing'},users.orders.token);
  await apiCall(local('GB')+'/orders/'+order,'PATCH',{status:'cancelled'},users.support.token,403);
  const enquiry=await db.collection('enquiries').insertOne({marketCode:'GB',status:'new',email:'role-qa@example.invalid',message:'Isolated enquiry',createdAt:new Date()});
  await apiCall(local('GB')+'/enquiries/'+enquiry.insertedId,'GET',undefined,users.support.token,403);
  await verified(users.support.token);
  await apiCall(local('GB')+'/enquiries/'+enquiry.insertedId,'GET',undefined,users.support.token);
  await apiCall(local('GB')+'/enquiries/'+enquiry.insertedId,'PATCH',{status:'resolved'},users.support.token);
  await apiCall(local('GB')+'/enquiries/'+enquiry.insertedId,'GET',undefined,operations,403);

  const finance=users.finance.token;
  assert.equal((await apiCall(local('BD')+'/analytics','GET',undefined,finance)).currency,'BDT');
  await apiCall(local('BD')+'/reconciliation','GET',undefined,finance);
  const cod=await db.collection('orders').insertOne({customerId:'fixture:'+runId,idempotencyKey:randomUUID(),marketCode:'BD',country:'BD',reference:'ROLE-COD-'+runId,status:'delivered',currency:'BDT',sandbox:true,paymentStatus:'unpaid',paymentMethod:'CASH_ON_DELIVERY',createdAt:new Date()});
  await apiCall(local('BD')+'/orders/'+cod.insertedId+'/collection','POST',{reference:'COLLECTION-'+runId},finance,201);
  assert.equal((await db.collection('orders').findOne({_id:cod.insertedId})).paymentStatus,'sandbox_collected');

  const promotion=await db.collection('promotions').findOne({code:offer.code});
  assert.equal(promotion.status,'draft');
  const offerRoute=local('BD')+'/promotions/'+promotion._id;
  assert.equal((await db.collection('promotions').findOne({_id:promotion._id})).discountPercent,10);
  await apiCall(offerRoute+'/approval','PATCH',{status:'approved',revision:0,ownerPassword:password},owner,404);
  await apiCall(offerRoute+'/approval','PATCH',{status:'approved',revision:1},users.marketing.token,403);
  await apiCall(local('GB')+'/launch-readiness','GET',undefined,users.developer.token);
  await apiCall(local('GB')+'/inventory-history','GET',undefined,users.developer.token,403);

  await apiCall(`/admin/markets/staff/${users.products.id}`,'PATCH',{assignments:{GB:['products'],BD:['inventory']},ownerPassword:password},owner);
  await apiCall('/admin/markets','GET',undefined,productToken,401);
  const reassigned=await signIn(users.products);
  const assignment=await apiCall('/admin/markets','GET',undefined,reassigned);
  assert.deepEqual(assignment.access,{GB:['products'],BD:['inventory']});
  await apiCall(productRoute+'/price','PATCH',{price:191000,reason:'Previous role revoked'},reassigned,403);
  await apiCall(local('BD')+'/inventory-history','GET',undefined,reassigned);
  console.log('PASS all eight role assignments, browser menus, allowed mutations, owner-only actions, two-market separation and session revocation.');
}finally{await browser.close();await mongo.close();}
