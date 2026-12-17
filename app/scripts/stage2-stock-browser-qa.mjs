import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {chromium,expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient,ObjectId}=require('mongoose').mongo;
const bcrypt=require('bcrypt');
const fixture=JSON.parse(await readFile(new URL('../../tmp/phase3-browser-fixture.json',import.meta.url),'utf8'));
const base='http://localhost:4084/api/v1',url='http://localhost:3084/#/admin';
assert.equal((await fetch(base+'/health').then(r=>r.json())).isolatedTest,true);
const mongo=await MongoClient.connect('mongodb://127.0.0.1:27131/shenario?replicaSet=phase3qa');
const db=mongo.db('shenario');
const browser=await chromium.launch();
const folder=new URL('../../docs/implementation/admin-acceptance/stage-2/',import.meta.url);
await mkdir(folder,{recursive:true});
const suffix=randomUUID().slice(0,8),password='Stage 2 staff '+randomUUID(), email='warehouse-'+suffix+'@example.invalid';
const stock=fixture.stage2;
const productCode=(await db.collection('products').findOne({_id:new ObjectId(stock.productId)})).sku;
const screenshot=(page,name)=>page.screenshot({path:fileURLToPath(new URL(name+'.png',folder)),animations:'disabled'});
async function call(path, method='GET', data, token, status=200) {
  const response=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  const result=await response.json();
  assert.equal(response.status,status,path);
  return result;
}
async function staffToken(){
  const {insertedId}=await db.collection('users').insertOne({email,name:'Isolated warehouse employee',role:'MARKET_STAFF',password:await bcrypt.hash(password,10),createdAt:new Date()});
  await call('/admin/markets/staff/'+insertedId,'PATCH',{assignments:{GB:['operations','products']},ownerPassword:fixture.ownerPassword},fixture.ownerToken);
  const challenge=await call('/auth/login','POST',{email,password},undefined,201);
  return (await call('/auth/otp/verify','POST',{challengeId:challenge.challengeId,code:await mailboxCode(challenge.challengeId)},undefined,201)).access_token;
}
async function mailboxCode(challengeId){
  const message=(await readFile(new URL('../../tmp/auth-test-mail/'+createHash('sha256').update(challengeId).digest('hex')+'.eml',import.meta.url),'utf8')).replace(/=\r?\n/g,'');
  const code=/Your verification code is: (\d{6})/.exec(message)?.[1];
  assert.ok(code);
  return code;
}
async function visit(token,width){
  const context=await browser.newContext({viewport:{width,height:width<700?844:950},reducedMotion:'reduce'});
  const errors=[];
  await context.addInitScript(value=>sessionStorage.setItem('shenerio-session',value),token);
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  const market=page.getByRole('combobox',{name:'Admin market'});
  await expect(market).toBeVisible();
  if(await market.isEnabled())await market.selectOption('GB');
  await expect(market).toHaveValue('GB');
  return {context,page,errors};
}
async function nav(page,name){
  const sidebar=page.locator('#admin-navigation');
  if(!await sidebar.isVisible())await page.getByRole('button',{name:/Menu/}).first().click();
  await sidebar.getByRole('textbox',{name:'Find a management page'}).fill(name);
  await sidebar.getByRole('button',{name,exact:true}).click();
  await expect(page.getByRole('heading',{level:1,name,exact:true})).toBeVisible();
}
async function layout(page){
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
}
function product(page){return page.locator('.country-products li').filter({hasText:productCode});}

try{
  const token=await staffToken();
  await call('/admin/stripe/test','GET',undefined,token,403);
  for(const width of [1440,768,390,375]){
    const snapshot=await call('/admin/markets/GB','GET',undefined,token);
    const canSend=snapshot.products.find(item=>item._id===stock.productId).singleWarehouse;
    const {page,context,errors}=await visit(token,width);
    try {
      await nav(page,'Inventory');
      await page.getByRole('textbox',{name:'Find products'}).fill(productCode);
      await expect(product(page)).toHaveCount(1);
      await expect(product(page)).toContainText(canSend+' max from one warehouse');
      await layout(page);
      await screenshot(page,'inventory-'+width);
      await product(page).getByRole('button',{name:/View /}).click();
      const details=page.getByRole('dialog',{name:'Product details'});
      await expect(details.getByText('Physical stock',{exact:true})).toBeVisible();
      await expect(details.getByText('Most one warehouse can send',{exact:true})).toBeVisible();
      if(width===1440){
        await screenshot(page,'product-stock-details-1440');
        const audit=await new AxeBuilder({page}).include('.country-drawer').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
        assert.deepEqual(audit.violations.map(violation=>violation.id),[]);
        await details.getByRole('button',{name:'Receive stock',exact:true}).click();
        const receipt=page.getByRole('dialog',{name:'Receive stock'});
        await receipt.getByLabel('Quantity received').fill('2');
        await receipt.locator('select[name="warehouse"]').selectOption(stock.warehouseId);
        await receipt.getByRole('combobox',{name:/Condition/}).selectOption('checked');
        await receipt.getByLabel('Batch number').fill('UI-'+suffix);
        await receipt.getByLabel('Expiry date').fill('2029-05-13');
        await receipt.getByLabel('Receipt reference or reason').fill('Isolated browser receipt');
        await receipt.getByRole('button',{name:'Review receipt'}).click();
        await expect(receipt.getByText('Confirm receipt of 2 units')).toBeVisible();
        await screenshot(page,'receipt-confirmation-1440');
        await receipt.getByRole('button',{name:'Confirm receipt',exact:true}).click();
        await expect(page.getByRole('heading',{name:'Stock history',exact:true})).toBeVisible();
        await expect(page.getByRole('listitem').filter({hasText:'UI-'+suffix}).getByText('Isolated browser receipt',{exact:true})).toBeVisible();
        const lot=await db.collection('market_stock_lots').findOne({batch:'UI-'+suffix});
        assert.deepEqual([lot.received,lot.verified,lot.reserved],[2,2,0]);
      }
      if(width===390)await screenshot(page,'product-stock-details-390');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
  const {page,context,errors}=await visit(token,1440);
  try{
    await nav(page,'Products');
    await page.getByRole('textbox',{name:'Find products'}).fill(productCode);
    await screenshot(page,'products-1440');
    await product(page).getByRole('button',{name:/View /}).click();
    let details=page.getByRole('dialog',{name:'Product details'});
    await details.getByRole('button',{name:'Edit price',exact:true}).click();
    const price=page.getByRole('dialog',{name:'Edit selling price'});
    await price.getByLabel('New price (GBP)').fill('11.25');
    await price.getByLabel('Reason for change').fill('Isolated browser price');
    await screenshot(page,'price-edit-1440');
    await price.getByRole('button',{name:'Save price'}).click();
    await expect(product(page)).toContainText('£11.25');
    assert.equal((await db.collection('market_products').findOne({marketCode:'GB',productId:stock.productId})).price,1125);
    await product(page).getByRole('button',{name:/View /}).click();
    details=page.getByRole('dialog',{name:'Product details'});
    await details.getByRole('button',{name:'View orders for this product'}).click();
    await page.getByRole('textbox',{name:'Search orders'}).fill(stock.orderReference);
    await page.getByRole('button',{name:'View '+stock.orderReference,exact:true}).click();
    const order=page.getByRole('dialog');
    await expect(order.getByText(/Order cancelled/i).first()).toBeVisible();
    await order.getByText('Stock set aside for this order',{exact:true}).click();
    await expect(order.getByRole('button',{name:'Open stock batch'})).toBeVisible();
    await screenshot(page,'related-order-1440');
    await order.getByRole('button',{name:'Open stock batch'}).click();
    await expect(page.getByRole('button',{name:'Warehouse',exact:true})).toBeVisible();
    await screenshot(page,'stock-batch-1440');
    await page.getByRole('button',{name:'Warehouse',exact:true}).click();
    const warehouse=page.getByRole('dialog',{name:stock.warehouseName});
    await expect(warehouse.getByText('Stock at this warehouse')).toBeVisible();
    await screenshot(page,'warehouse-details-1440');
    await warehouse.getByRole('button',{name:'Stock history',exact:true}).click();
    await page.getByLabel('Search stock history').fill(stock.historySearch);
    await expect(page.getByText(/61 matching records/)).toBeVisible();
    await page.getByRole('button',{name:'Next page'}).click();
    await expect(page.getByText('Page 2 of 3')).toBeVisible();
    await screenshot(page,'stock-history-1440');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
  const owner=await visit(fixture.ownerToken,390);
  try{
    await nav(owner.page,'Warehouses');
    await owner.page.getByRole('button',{name:'Add warehouse',exact:true}).click();
    const form=owner.page.getByRole('dialog',{name:'Add warehouse'});
    await form.getByLabel('Warehouse name').fill('Isolated simple form '+suffix);
    await form.getByLabel('Street address').fill('Synthetic address');
    await form.getByLabel('Town or city').fill('London');
    await form.getByLabel('Postcode').fill('SW1A 1AA');
    await expect(form.getByLabel('Contact phone')).toBeHidden();
    await screenshot(owner.page,'warehouse-form-390');
    await form.getByRole('button',{name:'Add warehouse',exact:true}).click();
    await expect(form).toHaveCount(0);
    const result=await db.collection('market_warehouses').findOne({name:'Isolated simple form '+suffix});
    assert.ok(result?.developmentOnly&&!result?.addressConfirmed);
    await nav(owner.page,'Payment setup');
    await expect(owner.page.getByRole('heading',{name:'Stripe for UK card payments'})).toBeVisible();
    await owner.page.getByRole('button',{name:'Live',exact:true}).click();
    await expect(owner.page.getByText(/Saving live keys keeps checkout closed/)).toBeVisible();
    await screenshot(owner.page,'stripe-settings-390');
    await owner.page.getByRole('combobox',{name:'Admin market'}).selectOption('BD');
    await nav(owner.page,'Inventory');
    await owner.page.getByRole('button',{name:'Stock history',exact:true}).click();
    const movements=await call('/admin/markets/BD/inventory-history?returnId='+stock.bdReturnId,'GET',undefined,fixture.ownerToken);
    assert.ok(movements.items.length);
    const batch=movements.items[0].batch;
    await owner.page.getByLabel('Search stock history').fill(batch);
    await owner.page.getByRole('listitem').filter({hasText:batch}).getByRole('button',{name:'Open return',exact:true}).first().click();
    const gate=owner.page.locator('.adm-sensitive-gate');
    await gate.getByLabel('Current password').fill(fixture.ownerPassword);
    const verification=owner.page.waitForResponse(result=>result.url().endsWith('/auth/verify-access')&&result.request().method()==='POST');
    await gate.getByRole('button',{name:'Verify access',exact:true}).click();
    const confirmation=await (await verification).json();
    if(confirmation.challengeId){
      await gate.getByLabel('Access verification code').fill(await mailboxCode(confirmation.challengeId));
      await gate.getByRole('button',{name:'Verify access',exact:true}).click();
    }
    await expect(owner.page.getByRole('heading',{name:fixture.bdOrder+' · Return',exact:true})).toBeVisible();
    await expect(owner.page.locator('#return-case-detail')).toBeFocused();
    await screenshot(owner.page,'linked-return-390');
    await owner.page.getByRole('button',{name:'Stock history for this return',exact:true}).click();
    await expect(owner.page.getByText(new RegExp(movements.items.length+' matching records? of'))).toBeVisible();
    await screenshot(owner.page,'return-history-390');
    assert.deepEqual(owner.errors,[]);
  }finally{await owner.context.close();}
  console.log('PASS staff product lookup, stock breakdown, receipt and price persistence, order and batch links, warehouse history pagination, simple warehouse save, Stripe setup, linked return and 4 responsive widths.');
}finally{await browser.close();await mongo.close();}
