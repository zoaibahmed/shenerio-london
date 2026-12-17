import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {chromium,expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient,ObjectId}=require('mongoose').mongo;
const api='http://localhost:4084/api/v1',site='http://localhost:3084/#';
assert.equal((await fetch(api+'/health').then(response=>response.json())).isolatedTest,true);
const fixture=JSON.parse(await readFile('../tmp/stage3-browser-fixture.json','utf8'));
const client=await MongoClient.connect('mongodb://127.0.0.1:27131/shenario?replicaSet=phase3qa');
const db=client.db('shenario');
const browser=await chromium.launch();
const dir=process.env.SHENERIO_EVIDENCE_DIR||'../docs/implementation/admin-acceptance/stage-3';
await mkdir(dir,{recursive:true});
const screenshots=[];
const capture=async(page,name)=>{await page.screenshot({path:dir+'/'+name+'.png',animations:'disabled',mask:[page.locator('.checkout-guest-code')],maskColor:'#EDE4E7'});screenshots.push(name);};
async function call(path,body,token,cart){
  const response=await fetch(api+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(cart?{'x-cart-token':cart}:{})},body:body?JSON.stringify(body):undefined});
  assert.ok(response.ok,path+' returned '+response.status);
  return response.json();
}
async function visit(width,token,cart,country='GB'){
  const context=await browser.newContext({viewport:{width,height:width<=768?900:1000},reducedMotion:'reduce'});
  await context.addInitScript(({token,cart,country})=>{
    if(token)sessionStorage.setItem('shenerio-session',token);
    if(cart)localStorage.setItem('shenerio-api-cart',cart);
    localStorage.setItem('shenerio-country',country);
  },{token,cart,country});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&!message.text().startsWith('Failed to load resource:'))errors.push(message.text());});
  return {context,page,errors};
}
async function checkout(country,product,width,token){
  const {token:cart}=await call('/carts',{});
  await call('/cart/items?country='+country,{productId:product,qty:1},undefined,cart);
  if(token)await call('/cart/claim?country='+country,{},token,cart);
  const {context,page,errors}=await visit(width,token,cart,country);
  try{
    await page.goto(site+'/checkout');
    await page.getByLabel('Contact email').fill('stage3-browser@example.invalid');
    await page.getByLabel('Telephone').fill(country==='GB'?'+44 7700 900123':'+880 1700 000000');
    await page.getByLabel('Full name',{exact:true}).fill('Isolated browser customer');
    await page.getByLabel('Delivery address',{exact:true}).fill('Synthetic address');
    await page.getByLabel(country==='GB'?'Town / City':'City or district').fill(country==='GB'?'London':'Dhaka');
    await page.getByLabel(country==='GB'?'Postcode':'Postal code',{exact:true}).fill(country==='GB'?'SW1A 1AA':'1200');
    if(country==='GB')await page.getByLabel('Use sandbox card test (no card details)').check();
    else await page.getByRole('radio',{name:/Cash on Delivery/i}).check();
    const place=page.getByRole('button',{name:country==='GB'?'Place sandbox order':'Place sandbox COD order',exact:true});
    await expect(place).toBeEnabled();
    const saved=page.waitForResponse(response=>response.url().endsWith('/checkout')&&response.request().method()==='POST');
    await place.click();
    const receipt=await (await saved).json();
    await expect(page.getByText('Sandbox order received',{exact:true})).toBeVisible();
    await capture(page,country.toLowerCase()+'-checkout-'+width);
    assert.deepEqual(errors,[]);
    return receipt;
  }finally{await context.close();}
}
async function nav(page,name){
  const sidebar=page.locator('#admin-navigation');
  if(!await sidebar.isVisible())await page.locator('.admin-menu-toggle').click();
  await sidebar.getByLabel('Find a management page').fill(name);
  await sidebar.getByRole('button',{name,exact:true}).click();
  await expect(page.getByRole('heading',{name,exact:true,level:1})).toBeVisible();
}
async function inspect(page,reference,view){
  if(view)await page.getByRole('button',{name:view,exact:true}).click();
  await page.getByRole('textbox',{name:'Search orders'}).fill(reference);
  await page.getByRole('button',{name:'View '+reference,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:reference});
  await expect(dialog).toBeVisible();
  return dialog;
}
async function layout(page,selector){
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  if(selector){
    const audit=await new AxeBuilder({page}).include(selector).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    assert.deepEqual(audit.violations.map(violation=>({id:violation.id,nodes:violation.nodes.map(node=>node.target)})),[]);
  }
}
async function setRole(page,token,market){
  await page.goto(site+'/admin');
  const selector=page.getByRole('combobox',{name:'Admin market'});
  await expect(selector).toBeVisible();
  if(await selector.isEnabled())await selector.selectOption(market);
  await expect(selector).toHaveValue(market);
  assert.ok(token);
}
async function moneyGate(page,gate){
  await gate.getByLabel('Current password').fill(fixture.password);
  const response=page.waitForResponse(reply=>reply.url().endsWith('/auth/verify-access')&&reply.request().method()==='POST');
  await gate.getByRole('button',{name:'Verify access',exact:true}).click();
  const {challengeId}=await (await response).json();
  if(challengeId){
    const file=createHash('sha256').update(challengeId).digest('hex');
    const mail=(await readFile('../tmp/auth-test-mail/'+file+'.eml','utf8')).replace(/=\r?\n/g,'');
    await gate.getByLabel('Access verification code').fill(/Your verification code is: (\d{6})/.exec(mail)[1]);
    await gate.getByRole('button',{name:'Verify access',exact:true}).click();
  }
  await expect(gate).toHaveCount(0);
}

try{
  const uk=await checkout('GB',fixture.ukProduct,390,fixture.customerToken);
  const bd=await checkout('BD',fixture.bdProduct,390);
  for(const [country,receipt,packingToken,dispatchToken,width] of [
    ['GB',uk,fixture.ukInventory,fixture.ukOrders,1440],['BD',bd,fixture.bdOrders,fixture.bdOrders,390],
  ]){
    const tag=country.toLowerCase();
    const record=await db.collection('orders').findOne({_id:new ObjectId(receipt._id)});
    const lotId=record.lines[0].allocations[0].lotId;
    const quantity=()=>db.collection('market_stock_lots').findOne({_id:lotId}).then(lot=>[lot.verified,lot.reserved,lot.dispatched]);
    const held=await quantity();
    assert.ok(held[1]>0);
    const picker=await visit(width,packingToken);
    try{
      await setRole(picker.page,packingToken,country);
      await nav(picker.page,'Orders');
      const dialog=await inspect(picker.page,receipt.reference,'To Pack');
      await capture(picker.page,tag+'-details-'+width);
      await dialog.getByRole('button',{name:'Start packing',exact:true}).click();
      const check=dialog.getByRole('checkbox',{name:/1 ×/});
      await expect(check).toBeEnabled();
      await check.check();
      await layout(picker.page,'.country-drawer');
      await capture(picker.page,tag+'-packing-'+width);
      await dialog.getByRole('button',{name:'Confirm packing',exact:true}).click();
      await expect(dialog.getByText('Packed',{exact:true})).toBeVisible();
      assert.deepEqual(await quantity(),held);
      assert.deepEqual(picker.errors,[]);
    }finally{await picker.context.close();}
    const dispatcher=await visit(width,dispatchToken);
    try{
      const {page}=dispatcher;
      await setRole(page,dispatchToken,country);
      await nav(page,'Deliveries');
      const dialog=await inspect(page,receipt.reference,'Ready to Send');
      await dialog.getByRole('button',{name:'Record courier booking',exact:true}).click();
      await dialog.getByLabel('Booking reference',{exact:true}).fill('Test courier booking '+tag+'-'+receipt.reference);
      if(country==='GB')await dialog.getByLabel('Tracking number (if issued)').fill('TEST-REFERENCE-'+receipt.reference);
      await dialog.getByText('Parcel and label details',{exact:true}).click();
      await dialog.getByLabel('Shipping label reference').fill('Test parcel label');
      await dialog.getByLabel('Weight (g)').fill('250');
      await capture(page,tag+'-shipment-'+width);
      await dialog.getByRole('button',{name:'Save booking',exact:true}).click();
      await expect(dialog.getByText('Booked',{exact:true})).toBeVisible();
      assert.deepEqual(await quantity(),held);
      await expect(dialog.getByText('Tracking',{exact:true})).toBeVisible();
      await dialog.getByRole('button',{name:'Confirm handover',exact:true}).click();
      await dialog.getByLabel('Handover reference or confirmation').fill('Test pickup confirmed by synthetic courier');
      await dialog.getByRole('button',{name:'Record handover',exact:true}).click();
      await expect(dialog.getByText('Handed to courier',{exact:true})).toBeVisible();
      const sent=await quantity();
      assert.deepEqual(sent,[held[0]-1,held[1]-1,held[2]+1]);
      await dialog.getByRole('button',{name:'Update tracking',exact:true}).click();
      await dialog.locator('select[name="deliveryState"]').selectOption('delivered');
      await dialog.getByLabel('Carrier update or evidence reference').fill('Test delivery scan');
      await dialog.getByRole('button',{name:'Save delivery update',exact:true}).click();
      await expect(dialog.getByText('Delivered',{exact:true})).toBeVisible();
      assert.deepEqual(await quantity(),sent);
      if(country==='BD')await expect(dialog.getByText('Cash still pending',{exact:true})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await layout(page,'.market-orders');
      assert.deepEqual(dispatcher.errors,[]);
    }finally{await dispatcher.context.close();}
  }
  for(const width of [1440,768,390]){
    const {page,context,errors}=await visit(width,fixture.owner);
    try{
      await setRole(page,fixture.owner,'GB');await nav(page,'Orders');
      await expect(page.getByRole('region',{name:'Orders table'})).toBeVisible();
      await layout(page,'.market-orders');await capture(page,'orders-after-'+width);
      await page.getByRole('textbox',{name:'Search orders'}).fill(uk.reference);
      await expect(page.getByRole('button',{name:'View '+uk.reference})).toBeVisible();
      if(width===1440){
        const dialog=await inspect(page,uk.reference);
        await dialog.getByText('Payment',{exact:true}).click();
        await dialog.getByText('View Payment Record',{exact:true}).click();
        await moneyGate(page,dialog.locator('.adm-sensitive-gate'));
        await expect(dialog.getByText(new RegExp(uk.reference+' · Test payment confirmed'))).toBeVisible();
        await capture(page,'uk-payment-record-1440');
      }
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
  const guest=await visit(390);
  try{
    await guest.page.goto(site+'/order-tracking');
    await guest.page.getByLabel('Order reference',{exact:true}).fill(bd.reference);
    await guest.page.getByLabel('Private access code',{exact:true}).fill(bd.guestAccessCode);
    await guest.page.getByRole('button',{name:'Find order',exact:true}).click();
    await expect(guest.page.locator('.order-tracking-state')).toHaveText('Delivered');
    await guest.page.getByText('Tracking history',{exact:true}).click();
    await expect(guest.page.getByText('Payment on delivery',{exact:true})).toBeVisible();
    await expect(guest.page.getByText('Packed',{exact:true})).toBeVisible();
    await capture(guest.page,'guest-tracking-390');
    await layout(guest.page,'.order-tracking-history');
    assert.deepEqual(guest.errors,[]);
  }finally{await guest.context.close();}
  const customer=await visit(768,fixture.customerToken);
  try{
    await customer.page.goto(site+'/account');
    await customer.page.getByRole('button',{name:'Your orders',exact:true}).click();
    await expect(customer.page.getByText(uk.reference,{exact:true})).toBeVisible();
    const tracking=customer.page.locator('.account-order').filter({hasText:uk.reference}).locator('.order-tracking-history');
    await tracking.getByText('Tracking history',{exact:true}).click();
    await expect(tracking.getByText('Packed',{exact:true})).toBeVisible();
    await capture(customer.page,'account-tracking-768');
    assert.deepEqual(customer.errors,[]);
  }finally{await customer.context.close();}
  console.log('PASS browser checkout, picking, packing, courier booking, handover and delivery in both countries, payment record and signed-in and guest tracking. Captures '+screenshots.length+'.');
}finally{await browser.close();await client.close();}
