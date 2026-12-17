
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const { MongoClient } = require('mongoose').mongo;
const api = 'http://localhost:4032/api/v1', root = 'http://localhost:3032/#';
const out = fileURLToPath(new URL('../../docs/implementation/phase-1-markets', import.meta.url));
await mkdir(out, { recursive: true });
assert.equal((await fetch(api + '/health').then(r => r.json())).isolatedTest, true);
const mongo = await MongoClient.connect('mongodb://127.0.0.1:27128/shenario?replicaSet=phase1qa');
const db = mongo.db('shenario');
const password = 'Browser QA ' + randomUUID(), email = randomUUID() + '@example.invalid';
const owner = await db.collection('users').insertOne({ name: 'Isolated QA owner', email, password: await require('bcrypt').hash(password, 12), role: 'SUPER_ADMIN' });
const browse = await chromium.launch();
const results = [];
try {
  const login = await fetch(api + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }).then(r => r.json());
  assert.ok(login.access_token);
  for (const width of [1440, 1024, 768, 390, 375]) {
    const context = await browse.newContext({ viewport: { width, height: width < 500 ? 844 : 1020 }, reducedMotion: 'reduce' });
    await context.addInitScript(token => sessionStorage.setItem('shenerio-session', token), login.access_token);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.url().startsWith(api) && response.status() >= 400) errors.push(response.status() + ' ' + response.url()); });
    await page.goto(root + '/admin');
    const selector = page.getByRole('combobox', { name: 'Admin market' });
    for (const [value, label] of [['all','All markets'],['GB','United Kingdom'],['BD','Bangladesh']]) {
      await selector.selectOption(value);
      await expect(page.getByRole('heading', { name: label, level: 1, exact: true })).toBeVisible();
      await expect(page.locator('.market-summary')).toHaveCount(value === 'all' ? 2 : 1);
      const overflowing = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert.equal(overflowing, false, label + ' at ' + width + 'px');
      if ([1440,390].includes(width)) {
        await page.screenshot({ path: out + '/' + value.toLowerCase() + '-' + width + '.png', fullPage: true });
        const report = await new AxeBuilder({ page }).include('.admin-shell').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
        results.push({ width, market:value, overflow:overflowing, accessibility:report.violations.map(item=>({id:item.id, targets:item.nodes.map(node=>node.target)})) });
      } else results.push({width, market:value, overflow:overflowing});
    }
    if (width === 1440) {
      await selector.selectOption('GB');
      await page.getByText('Review private ingredient drafts').click();
      await page.locator('.market-draft select').selectOption({ index: 1 });
      await expect(page.getByText(/BIFIDA FERMENT FILTRATE/)).toBeVisible();
      await page.locator('#admin-navigation').getByRole('button', { name: 'Orders', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Orders table' })).toBeVisible();
      await page.getByRole('button', { name: /^View TEST-GB/ }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).not.toBeVisible();
      await page.locator('#admin-navigation').getByRole('button',{name:'Global administration',exact:true}).click();
      await expect(page.getByRole('heading', { name: 'Dashboard', level: 1, exact: true })).toBeVisible();
      await page.locator('#admin-navigation').getByRole('button', {name:'Staff & permissions', exact:true}).click();
      await expect(page.getByRole('button', { name: 'Assign markets' }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Assign markets' }).first().click();
      await expect(page.getByRole('dialog').getByText('Bangladesh', {exact:true})).toBeVisible();
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors, [], 'Admin errors at ' + width + 'px');
    await context.close();
  }
  const context = await browse.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const browserErrors = [];
  page.on('pageerror', error=>browserErrors.push(error.message));
  const token = (await fetch(api + '/carts',{method:'POST'}).then(r=>r.json())).token;
  const serum=(await fetch(api+'/products?country=GB').then(r=>r.json())).items.find(item=>item.slug==='lumiclear-target-serum');
  assert.equal((await fetch(api+'/cart/items?country=GB',{method:'POST',headers:{'content-type':'application/json','x-cart-token':token},body:JSON.stringify({productId:serum._id,qty:1})})).status,201);
  await context.addInitScript(value => localStorage.setItem('shenerio-api-cart', value), token);
  await page.goto(root + '/checkout');
  await expect(page.getByText('£24.90 each')).toBeVisible();
  const country = page.getByLabel('Country', {exact:true});
  await country.selectOption('BD');
  await expect(page.getByText(/Local product prices are awaiting approval for Bangladesh/)).toBeVisible();
  await expect(page.getByText('£24.90 each')).not.toBeVisible();
  await expect(page.getByRole('button',{name:'Place sandbox order'})).toBeDisabled();
  await country.selectOption('GB');
  await expect(page.getByText('£24.90 each')).toBeVisible();
  await page.getByLabel('Contact email').fill('browser-check@example.invalid');
  await page.getByLabel('Telephone').fill('+44 7700 900124');
  await page.getByLabel('Full name').fill('Browser QA guest');
  await page.getByLabel('Delivery address', { exact: true }).fill('Isolated test address');
  await page.getByLabel('Town / City').fill('Test city');
  await page.getByLabel('Postcode', { exact:true }).fill('SW1A 1AA');
  await page.getByLabel('Use sandbox card test (no card details)').check();
  const submitted = page.waitForResponse(response => response.url() === api + '/checkout' && response.request().method() === 'POST');
  await page.getByRole('button', {name:'Place sandbox order'}).click();
  await expect(page.getByText('Sandbox order received')).toBeVisible();
  const order = await (await submitted).json();
  assert.equal(order.currency, 'GBP');
  const cancelled = await fetch(api + '/admin/markets/GB/orders/' + order._id, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + login.access_token },
    body: JSON.stringify({ status: 'cancelled' }),
  });
  assert.equal(cancelled.status, 200);
  assert.deepEqual(browserErrors, []);
  results.push({ width:390, storefront:'GBP → blocked BDT → GBP → sandbox guest order', errors:browserErrors });
  await context.close();
  await writeFile(out + '/browser-results.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results,null,2));
} finally {
  await browse.close();
  await db.collection('users').deleteOne({ _id: owner.insertedId });
  await db.collection('sessions').deleteMany({ userId: String(owner.insertedId) });
  await mongo.close();
}


