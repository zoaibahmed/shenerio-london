import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api = 'http://localhost:4084/api/v1';
const root = 'http://localhost:3084/#';
const evidence = fileURLToPath(new URL('../../docs/implementation/phase-3-checkout/', import.meta.url));
const fixtures = JSON.parse(await readFile(new URL('../../tmp/phase3-browser-fixture.json', import.meta.url), 'utf8'));
assert.equal((await fetch(api + '/health').then(reply => reply.json())).isolatedTest, true);
await mkdir(evidence, { recursive:true });
const browser = await chromium.launch();
const findings = [];
const json = { 'content-type': 'application/json' };

async function bag(country, productId) {
  const { token } = await fetch(api + '/carts', {method:'POST'}).then(reply => reply.json());
  const added = await fetch(api + '/cart/items?country=' + country, {
    method:'POST', headers:{ ...json,'x-cart-token':token }, body:JSON.stringify({productId,qty:1}),
  });
  assert.equal(added.status,201);
  return token;
}
async function view(width, configuration = {}) {
  const context = await browser.newContext({ viewport:{ width, height:width < 600?844:1000 }, reducedMotion:'reduce' });
  await context.addInitScript(({ ownerToken, token, country }) => {
    if (ownerToken) sessionStorage.setItem('shenerio-session',ownerToken);
    if (token) localStorage.setItem('shenerio-api-cart',token);
    if (country) localStorage.setItem('shenerio-country',country);
  }, configuration);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type()==='error' && !message.text().startsWith('Failed to load resource:')) errors.push(message.text()); });
  return {context,page,errors};
}
async function measure(page, label, selector, screenshot = false) {
  const width = page.viewportSize().width;
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth+1), false, label + ' at '+width);
  const result = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  findings.push({ label,width,violations:result.violations.map(item=>({ id:item.id,description:item.description,targets:item.nodes.map(node=>node.target) })) });
  if (screenshot) {
    await page.evaluate(() => scrollTo({top:0,behavior:'instant'}));
    await page.screenshot({ path:evidence + label + '-' + width + '.png', fullPage:true });
  }
}
async function fillDelivery(page, country) {
  await page.getByLabel('Contact email').fill('phase3-browser@example.invalid');
  await page.getByLabel('Telephone').fill(country==='BD'?'+880 1700 000000':'+44 7700 900123');
  await page.getByLabel('Full name').fill('Synthetic browser recipient');
  await page.getByLabel('Delivery address', {exact:true}).fill('Synthetic testing address');
  await page.getByLabel(country==='BD'?'City or district':'Town / City').fill(country==='BD'?'Dhaka':'London');
  await page.getByLabel(country==='BD'?'Postal code':'Postcode',{exact:country==='GB'}).fill(country==='BD'?'1200':'SW1A 1AA');
}
try {
  for (const width of [1440, 1024, 768, 390, 375]) {
    const {context,page,errors} = await view(width,{country:'GB',token:await bag('GB',fixtures.serumId)});
    await page.goto(root + '/checkout');
    await expect(page.getByText('£24.90 each')).toBeVisible();
    await fillDelivery(page,'GB');
    await expect(page.getByText('Local standard test service')).toBeVisible();
    await expect(page.getByText('Secure card payments are not connected.')).toBeVisible();
    assert.equal(await page.locator('input[autocomplete^="cc-"]').count(),0);
    await page.getByLabel('Use sandbox card test (no card details)').check();
    const place = page.getByRole('button',{name:'Place sandbox order'});
    await expect(place).toBeEnabled();
    await measure(page,'uk-card-sandbox','.checkout-experience',[1440,390].includes(width));
    if (width===390) {
      await page.getByLabel('Country', {exact:true}).selectOption('BD');
      await expect(page.getByText(/Local product prices are awaiting approval for Bangladesh/)).toBeVisible();
      await expect(page.getByText('£24.90 each')).toHaveCount(0);
      await expect(place).toBeDisabled();
      await measure(page,'bangladesh-unpriced','.checkout-experience',true);
      await page.getByLabel('Country', {exact:true}).selectOption('GB');
      await page.getByLabel('Postcode',{exact:true}).fill('SW1A 1AA');
      await page.getByLabel('Use sandbox card test (no card details)').check();
      await expect(place).toBeEnabled();
      await place.click();
      await expect(page.getByText('Sandbox order received')).toBeVisible();
    }
    assert.deepEqual(errors,[]);
    await context.close();
  }
  for (const width of [1440,390]) {
    const {context,page,errors} = await view(width,{country:'BD',token:await bag('BD',fixtures.bdId)});
    await page.goto(root + '/checkout');
    await fillDelivery(page,'BD');
    const choice = page.getByRole('radio',{name:/Cash on Delivery/i});
    await expect(choice).toBeEnabled();
    await choice.check();
    const place = page.getByRole('button',{name:'Place sandbox COD order'});
    await expect(place).toBeEnabled();
    await expect(page.getByLabel('Use sandbox card test (no card details)')).toHaveCount(0);
    await expect(page.getByText(/2,495.00/)).toBeVisible();
    await measure(page,'bangladesh-cod','.checkout-experience',true);
    if (width===390) {
      await place.click();
      await expect(page.getByText('Sandbox order received')).toBeVisible();
    }
    assert.deepEqual(errors,[]);
    await context.close();
  }
  for (const width of [1440,390]) {
    const {context,page,errors} = await view(width,{ownerToken:fixtures.ownerToken});
    await page.goto(root + '/admin');
    const selector = page.getByRole('combobox',{name:'Admin market'});
    const navigation = page.locator('#admin-navigation');
    const openNav = async name => {
      if (!await navigation.isVisible()) await page.locator('.admin-menu-toggle').click();
      await navigation.getByRole('textbox',{name:'Find a management page'}).fill(name);
      await navigation.getByRole('button',{name,exact:true}).click();
    };
    await selector.selectOption('GB');
    await openNav('Shipping');
    await expect(page.getByRole('heading',{name:'Delivery services',exact:true})).toBeVisible();
    await page.getByText('Edit Local standard test service',{exact:true}).click();
    await expect(page.locator('details[open]').getByLabel('Eligible postal prefixes',{exact:true})).toBeVisible();
    await measure(page,'uk-shipping','.admin-shell',true);
    if (width===1440) {
      await openNav('Orders');
      await expect(page.getByRole('region',{name:'Orders table'})).toBeVisible();
      await measure(page,'uk-orders','.admin-shell',true);
    }
    await selector.selectOption('BD');
    await openNav('Payment setup');
    await expect(page.getByRole('heading',{name:'Cash on delivery',exact:true})).toBeVisible();
    await page.getByText('Configure sandbox COD',{exact:true}).click();
    await expect(page.locator('details[open]').getByLabel('Customer terms')).toBeVisible();
    await measure(page,'bangladesh-payments','.admin-shell',true);
    await openNav('Orders');
    await page.getByRole('button',{name:'Filter',exact:true}).click();
    await page.getByRole('combobox',{name:'Order view',exact:true}).selectOption('all');
    const row = page.getByRole('button',{name:'View ' + fixtures.bdOrder});
    await expect(row).toBeVisible();
    await measure(page,'bangladesh-orders','.admin-shell',true);
    await page.getByLabel('Returns',{exact:true}).selectOption('refunded');
    await expect(row).toBeVisible();
    await row.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Stock set aside for this order',{exact:true}).click();
    await expect(dialog.getByText('Dispatch location: Bangladesh QA warehouse')).toBeVisible();
    await dialog.getByText('Tracking',{exact:true}).click();
    await expect(dialog.getByText('Courier: Synthetic local courier')).toBeVisible();
    await dialog.getByText('Returns and cancellations',{exact:true}).click();
    await expect(dialog.getByRole('button',{name:'Open case'}).first()).toBeVisible();
    await measure(page,'bangladesh-fulfilment','.country-drawer',true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(row).toBeFocused();
    assert.deepEqual(errors,[]);
    await context.close();
  }
  await writeFile(evidence+'browser-results.json', JSON.stringify(findings,null,2));
  console.log(JSON.stringify(findings,null,2));
} finally { await browser.close(); }
