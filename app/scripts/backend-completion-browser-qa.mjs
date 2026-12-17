import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api='http://localhost:4084/api/v1';
const route='http://localhost:3084/#';
const fixture=JSON.parse(await readFile(new URL('../../tmp/phase3-browser-fixture.json',import.meta.url),'utf8'));
assert.equal((await fetch(api+'/health').then(response=>response.json())).isolatedTest,true);
const browser=await chromium.launch();
const checked=[];
const screenshotRoot=fileURLToPath(new URL('../../docs/implementation/commerce-audit/',import.meta.url));
await mkdir(screenshotRoot,{recursive:true});
async function runView(width, values, run) {
  const context=await browser.newContext({viewport:{width,height:width<500?844:960},reducedMotion:values.motion||'reduce'});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await context.addInitScript(({bag,country,admin})=>{
    if(bag)localStorage.setItem('shenerio-api-cart',bag);
    if(country)localStorage.setItem('shenerio-country',country);
    if(admin)sessionStorage.setItem('shenerio-session',admin);
  },values);
  try {await run(page);assert.deepEqual(errors,[]);}
  finally {await context.close();}
}
async function check(page, name, container) {
  const width=page.viewportSize().width;
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow at '+width);
  const axe=await new AxeBuilder({page}).include(container).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  assert.deepEqual(axe.violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)})),[],name+' at '+width);
  checked.push({name,width});
}
async function cart(country, productId) {
  const {token}=await fetch(api+'/carts',{method:'POST'}).then(response=>response.json());
  assert.equal((await fetch(api+'/cart/items?country='+country,{
    method:'POST',headers:{'content-type':'application/json','x-cart-token':token},body:JSON.stringify({productId,qty:1}),
  })).status,201);
  return token;
}
async function fillAddress(page,country) {
  await page.getByLabel('Contact email').fill('completion-browser@example.invalid');
  await page.getByLabel('Telephone').fill(country==='BD'?'+880 1700 000000':'+44 7700 900123');
  await page.getByLabel('Full name').fill('Isolated checkout tester');
  await page.getByLabel('Delivery address',{exact:true}).fill('Synthetic address');
  await page.getByLabel(country==='BD'?'City or district':'Town / City').fill(country==='BD'?'Dhaka':'London');
}
async function adminNav(page,name) {
  const nav=page.locator('#admin-navigation');
  if(!await nav.isVisible())await page.locator('.admin-menu-toggle').click();
  const buttons=nav.getByRole('button',{name,exact:true});
  if(!await buttons.isVisible()){
    const group=({'Orders':'Sales','Returns & refunds':'Sales','Products':'Products','Inventory':'Products','Shipping':'Delivery','Payment methods':'Settings','Customers':'Customers','Staff & permissions':'Settings'})[name];
    if(group)await nav.getByRole('button',{name:group+' navigation'}).click();
  }
  await buttons.click();
  await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
}
async function lookup(page, credentials) {
  await page.getByLabel('Order reference',{exact:true}).fill(credentials.reference);
  await page.getByLabel('Private access code',{exact:true}).fill(credentials.accessCode);
  await page.getByRole('button',{name:'Find order'}).click();
  await expect(page.getByRole('heading',{name:credentials.reference})).toBeVisible();
}
try {
  await runView(390,{bag:await cart('GB',fixture.serumId),country:'GB'},async page=>{
    const blockedApi='http://localhost:4088/api/v1';
    const health=await fetch(blockedApi+'/health').then(response=>response.json());
    assert.equal(health.isolatedTest,true);
    const options=await fetch(blockedApi+'/checkout/options?country=GB').then(response=>response.json());
    assert.equal(options.sandbox,false);
    const rejected=await fetch(blockedApi+'/checkout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'blocked-checkout@example.invalid',address:'Isolated fixture',country:'GB',idempotencyKey:randomUUID(),paymentMethod:'sandbox'})});
    assert.equal(rejected.status,403);
    await page.goto('http://localhost:3088/#/checkout',{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('heading',{name:'Checkout is currently unavailable.'})).toBeVisible();
    await expect(page.getByRole('link',{name:'Contact Customer Care'})).toBeVisible();
    await expect(page.getByText(/sandbox/i)).toHaveCount(0);
    await check(page,'Checkout with no active payment method','.checkout-experience');
  });
  await runView(1440,{admin:fixture.ownerToken,motion:'no-preference'},async page=>{
    await page.goto('http://localhost:3088/#/admin',{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('heading',{name:'Work to review'})).toBeVisible();
    await expect(page.getByText(/isolated review workspace|sandbox/i)).toHaveCount(0);
    await expect(page.locator('.adm-page-body')).toHaveCSS('animation-name','adm-workspace-enter');
    await check(page,'Admin with review controls disabled','.admin-shell');
    await page.screenshot({path:screenshotRoot+'admin-normal-empty-1440.png'});
    await adminNav(page,'Launch readiness');
    await expect(page.getByText('Production checkout disabled')).toBeVisible();
    await expect(page.getByText(/sandbox/i)).toHaveCount(0);
    await page.getByRole('combobox',{name:'Admin market'}).selectOption('BD');
    await adminNav(page,'Payment methods');
    await expect(page.getByRole('heading',{name:'Cash on delivery',exact:true})).toBeVisible();
    await expect(page.getByText(/sandbox/i).filter({visible:true})).toHaveCount(0);
    await page.getByText('Edit cash on delivery setup',{exact:true}).click();
    await expect(page.getByRole('checkbox',{name:'Enable sandbox COD'})).toHaveCount(0);
    await check(page,'Payment settings with review controls disabled','.admin-shell');
  });
  for(const width of [1280,1024,375]) {
    await runView(width,{admin:fixture.ownerToken},async page=>{
      await page.goto(route+'/admin',{waitUntil:'domcontentloaded'});
      await expect(page.getByRole('heading',{name:'Work to review'})).toBeVisible();
      await expect(page.locator('.adm-page-body')).toHaveCSS('animation-name','none');
      await check(page,'Market dashboard', '.admin-shell');
    });
  }
  for(const width of [1440,768,390,375]) {
    await runView(width,{bag:await cart('GB',fixture.serumId),country:'GB'},async page=>{
      await page.goto(route+'/checkout',{waitUntil:'domcontentloaded'});
      await expect(page.getByText('£24.90 each')).toBeVisible();
      await fillAddress(page,'GB');
      await page.getByLabel('Postcode',{exact:true}).fill('SW1A 1AA');
      await page.getByLabel('Use sandbox card test (no card details)').check();
      const place=page.getByRole('button',{name:'Place sandbox order'});
      await expect(place).toBeEnabled();
      await check(page,'UK checkout','.checkout-experience');
      if(width===1440)await page.screenshot({path:screenshotRoot+'checkout-uk.png'});
      if(width!==390)return;
      await page.getByLabel('Country',{exact:true}).selectOption('BD');
      await expect(page.getByText(/Local product prices are awaiting approval for Bangladesh/)).toBeVisible();
      await expect(page.getByText('£24.90 each')).toHaveCount(0);
      await expect(place).toBeDisabled();
      await page.getByLabel('Country',{exact:true}).selectOption('GB');
      await page.getByLabel('Postcode',{exact:true}).fill('SW1A 1AA');
      await page.getByLabel('Use sandbox card test (no card details)').check();
      await place.click();
      const confirmation=page.locator('.checkout-confirmation');
      await expect(confirmation).toBeVisible();
      const guest={reference:await confirmation.locator('p strong').innerText(),accessCode:await confirmation.locator('.checkout-guest-code').innerText()};
      assert.match(guest.accessCode,/^[A-Za-z0-9_-]{43}$/);
      await page.getByRole('link',{name:'Track your order'}).click();
      await lookup(page,guest);
      await page.getByText('Request cancellation',{exact:true}).click();
      await page.getByLabel('Reason (optional)').fill('Isolated browser cancellation workflow');
      await page.getByRole('button',{name:'Send request'}).click();
      await expect(page.getByText('Cancellation · Awaiting review')).toBeVisible();
      await check(page,'Guest cancellation and history','.customer-shell');
    });
  }
  for(const width of [1440,768,390]) {
    await runView(width,{bag:await cart('BD',fixture.bdId),country:'BD'},async page=>{
      await page.goto(route+'/checkout',{waitUntil:'domcontentloaded'});
      await fillAddress(page,'BD');
      await page.getByLabel('Postal code',{exact:true}).fill('1200');
      const cod=page.getByRole('radio',{name:/Cash on Delivery/i});
      await expect(cod).toBeEnabled();
      await cod.check();
      const place=page.getByRole('button',{name:'Place sandbox COD order'});
      await expect(place).toBeEnabled();
      const payment=page.locator('.checkout-payment-detail');
      await expect(payment.getByText(/Configured COD fee/)).toBeVisible();
      assert.equal(await page.locator('input[autocomplete^="cc-"]').count(),0);
      await check(page,'Bangladesh COD checkout','.checkout-experience');
      if(width===390)await page.screenshot({path:screenshotRoot+'checkout-bd.png',fullPage:true});
      if(width===390) {
        await place.click();
        await expect(page.getByText('Cash on Delivery · pending / unpaid')).toBeVisible();
        await page.goto(route+'/order-tracking',{waitUntil:'domcontentloaded'});
        await lookup(page,fixture.guest);
        await expect(page.getByText(/Sandbox refund recorded/)).toBeVisible();
        await check(page,'Guest return status','.customer-shell');
      }
    });
    await runView(width,{admin:fixture.ownerToken},async page=>{
      await page.goto(route+'/admin',{waitUntil:'domcontentloaded'});
      const selector=page.getByRole('combobox',{name:'Admin market'});
      await expect(selector).toBeVisible();
      await expect(page.getByRole('heading',{name:'Work to review'})).toBeVisible();
      await check(page,'Market dashboard','.admin-shell');
      await page.screenshot({path:screenshotRoot+'admin-after-'+width+'.png'});
      await adminNav(page,'Launch readiness');
      await expect(page.getByRole('heading',{name:'United Kingdom',level:2})).toBeVisible();
      await expect(page.getByRole('heading',{name:'Bangladesh',level:2})).toBeVisible();
      await expect(page.getByText('Production checkout disabled')).toBeVisible();
      await check(page,'Launch readiness','.admin-shell');
      if(width!==768)await page.screenshot({path:screenshotRoot+'readiness-'+width+'.png',fullPage:true});
      if(width===768)return;
      await selector.selectOption('BD');
      await adminNav(page,'Orders');
      await page.getByLabel('Search orders').fill(fixture.bdOrder);
      const viewOrder=page.getByRole('button',{name:'View '+fixture.bdOrder});
      await viewOrder.click();
      const details=page.getByRole('dialog');
      await expect(details.getByRole('heading',{name:fixture.bdOrder})).toBeVisible();
      await expect(details.getByRole('heading',{name:'Order timeline'})).toBeVisible();
      await check(page,'Order details','.adm-order-drawer');
      await page.screenshot({path:screenshotRoot+'order-details-'+width+'.png'});
      await page.keyboard.press('Escape');
      await expect(details).toHaveCount(0);
      await expect(viewOrder).toBeFocused();
      if(width===1440) {
        await adminNav(page,'Shipping');
        await expect(page.getByRole('heading',{name:'Delivery services'})).toBeVisible();
        await check(page,'Shipping','.admin-shell');
        await page.screenshot({path:screenshotRoot+'shipping-'+width+'.png'});
        await adminNav(page,'Payment methods');
        await expect(page.getByRole('heading',{name:'Cash on delivery',exact:true})).toBeVisible();
        await check(page,'Payment methods','.admin-shell');
        await page.screenshot({path:screenshotRoot+'payments-'+width+'.png'});
        await adminNav(page,'Products');
        await page.getByText('Edit local product listing',{exact:true}).click();
        const editor=page.locator('.market-listing-editor');
        await editor.getByRole('combobox',{name:'Product for local listing'}).selectOption(fixture.bdId);
        await expect(editor.getByLabel('Local description')).toHaveValue('Isolated market listing verification');
        await check(page,'Local listing editor','.admin-shell');
        await adminNav(page,'Inventory');
        await page.getByText('Stock movement history',{exact:true}).click();
        await expect(page.getByRole('region',{name:'Stock movement history'})).toBeVisible();
        await check(page,'Stock movement history','.admin-shell');
        await page.screenshot({path:screenshotRoot+'inventory-history-'+width+'.png',fullPage:true});
      }
      await adminNav(page,'Returns & refunds');
      const protection=page.locator('form').filter({has:page.locator('input[type=password]')});
      await protection.locator('input[type=password]').fill(fixture.ownerPassword);
      await protection.locator('button[type=submit], button:not([type])').last().click();
      await page.getByLabel('Order environment').selectOption('sandbox');
      const row=page.getByRole('row').filter({hasText:fixture.bdOrder});
      await row.getByRole('button',{name:'Review'}).click();
      await expect(page.getByText(/Controlled sandbox return|Sandbox case/).first()).toBeVisible();
      await expect(page.getByText('Sandbox settlement',{exact:true})).toBeVisible();
      await check(page,'Market returns','.admin-shell');
      await page.screenshot({path:screenshotRoot+'returns-'+width+'.png'});
    });
  }
  console.log(JSON.stringify(checked,null,2));
} finally {await browser.close();}
