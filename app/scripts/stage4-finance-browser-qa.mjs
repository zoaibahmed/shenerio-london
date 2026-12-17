import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium, expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api = 'http://localhost:4084/api/v1';
const site = 'http://localhost:3084/#';
assert.equal((await fetch(api + '/health').then(reply => reply.json())).isolatedTest, true);
const fixture = JSON.parse(await readFile('../tmp/stage3-browser-fixture.json', 'utf8'));
assert.ok(fixture.bankOrder && fixture.bdReturnId);
const output = process.env.SHENERIO_EVIDENCE_DIR||'../docs/implementation/admin-acceptance/stage-4';
await mkdir(output, { recursive: true });
const screenshots = [];
const browser = await chromium.launch();

async function capture(page, name) {
  await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('.checkout-guest-code'), page.locator('input[type=password]')], maskColor: '#ECE3DD' });
  screenshots.push(name);
}

async function inspect(page, selector) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  if (selector) {
    const result = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    assert.deepEqual(result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) })), []);
  }
}

async function navigate(page, label, title = label) {
  const navigation = page.locator('#admin-navigation');
  if (!await navigation.isVisible()) await page.locator('.admin-menu-toggle').click();
  await navigation.getByLabel('Find a management page').fill(label);
  await navigation.getByRole('button', { name: label, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
}

async function enterPayments(page) {
  await navigate(page, 'Payments');
  const gate = page.getByRole('heading', { name: 'Confirm your identity to view payments' });
  const views = page.getByRole('navigation', { name: 'Payment views' });
  await expect(gate.or(views).first()).toBeVisible();
  if (await gate.isVisible()) {
    await page.getByLabel('Current password').fill(fixture.password);
    await page.getByRole('button', { name: 'Verify access', exact: true }).click();
    await expect(gate).toHaveCount(0);
  }
  await expect(views).toBeVisible();
}

async function search(page, reference, action) {
  await page.getByRole('textbox', { name: 'Search payments' }).fill(reference);
  const row = page.getByRole('listitem').filter({ has: page.getByText(reference, { exact: true }) });
  await row.getByRole('button', { name: action, exact: true }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText(reference).first()).toBeVisible();
  return drawer;
}

async function contextFor(width, market, cart) {
  const context = await browser.newContext({ viewport: { width, height: width <= 768 ? 900 : 1000 }, reducedMotion: 'reduce' });
  await context.addInitScript(({ token, market, cart }) => {
    if (token && !cart) sessionStorage.setItem('shenerio-session', token);
    localStorage.setItem('shenerio-country', market);
    if (cart) localStorage.setItem('shenerio-api-cart', cart);
  }, { token: fixture.owner, market, cart });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource:')) errors.push(message.text());
  });
  return { context, page, errors };
}

async function customerCheckout() {
  const post = async (path, body, token) => {
    const response = await fetch(api + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-cart-token': token } : {}) }, body: JSON.stringify(body) });
    assert.ok(response.ok, path + ' returned ' + response.status);
    return response.json();
  };
  const { token } = await post('/carts', {});
  await post('/cart/items?country=GB', { productId: fixture.ukProduct, qty: 1 }, token);
  const { context, page, errors } = await contextFor(390, 'GB', token);
  try {
    await page.goto(site + '/checkout');
    await page.getByLabel('Contact email').fill('stage4-checkout@example.invalid');
    await page.getByLabel('Telephone').fill('+44 7700 900123');
    await page.getByLabel('Full name', { exact: true }).fill('Isolated payment rehearsal');
    await page.getByLabel('Delivery address', { exact: true }).fill('Synthetic address');
    await page.getByLabel('Town / City').fill('London');
    await page.getByLabel('Postcode', { exact: true }).fill('SW1A 1AA');
    await page.getByRole('radio', { name: /Bank transfer/ }).check();
    const place = page.getByRole('button', { name: 'Place sandbox order', exact: true });
    await expect(place).toBeEnabled();
    await inspect(page);
    await capture(page, 'checkout-bank');
    const placed = page.waitForResponse(reply => reply.url().endsWith('/checkout') && reply.request().method() === 'POST');
    await place.click();
    const receipt = await (await placed).json();
    await expect(page.getByText('Awaiting test transfer', { exact: true })).toBeVisible();
    await page.getByLabel('Test transfer reference').fill('Isolated QA customer report');
    await page.getByRole('button', { name: 'Report test transfer' }).click();
    await expect(page.getByText('Transfer reported. Finance will check the receipt.')).toBeVisible();
    await capture(page, 'checkout-bank-reported');
    assert.deepEqual(errors, []);
    return receipt;
  } finally { await context.close(); }
}

async function confirmCustomerTestReceipt(receipt) {
  const { context, page, errors } = await contextFor(390, 'GB');
  try {
    await page.goto(site + '/admin');
    const market = page.getByRole('combobox', { name: 'Admin market' });
    await market.selectOption('GB');
    await enterPayments(page);
    await page.getByRole('button', { name: 'Waiting for Payment', exact: true }).click();
    await page.getByRole('button', { name: 'Show test records' }).click();
    const record = await search(page, receipt.reference, 'View payment');
    await expect(record.getByText('Transfer reported. Check the bank statement.')).toBeVisible();
    await record.getByRole('button', { name: 'Check bank receipt' }).click();
    await record.getByLabel('Receipt reference').fill('Browser QA ' + receipt.reference);
    await record.getByLabel('Amount (GBP)').fill((receipt.totalPence / 100).toFixed(2));
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    await record.getByLabel('Recorded date').fill(date);
    await capture(page, 'bank-verification-form');
    await record.getByRole('button', { name: 'Confirm test receipt' }).click();
    await expect(record.getByText('Test transfer confirmed', { exact: true })).toBeVisible();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

try {
  for (const width of [1440, 768, 390]) {
    const { context, page, errors } = await contextFor(width, 'GB');
    try {
      await page.goto(site + '/admin');
      const market = page.getByRole('combobox', { name: 'Admin market' });
      await expect(market).toBeVisible();
      if (width === 1440) {
        await market.selectOption('all');
        await navigate(page, 'Payment Setup');
        await expect(page.getByRole('heading', { name: 'Choose a country' })).toBeVisible();
        await capture(page, 'setup-country-selection');
        await page.getByRole('button', { name: /United Kingdom/ }).click();
        await expect(market).toHaveValue('GB');
      } else {
        await market.selectOption('GB');
        await navigate(page, 'Payment Setup');
      }
      await expect(page.getByRole('heading', { name: 'Stripe for UK card payments' })).toBeVisible();
      await expect(page.getByText('Not connected', { exact: true })).toBeVisible();
      await inspect(page, '.stripe-settings');
      await capture(page, 'setup-uk-' + width);
      if (width === 1440) {
        const stripe = page.getByRole('region', { name: 'Stripe for UK card payments' });
        await stripe.getByRole('button', { name: 'Set Up Card Payments' }).click();
        await stripe.getByRole('button', { name: 'Live', exact: true }).click();
        await expect(stripe.getByText(/only be entered on the authorised production server/)).toBeVisible();
        await expect(stripe.getByRole('button', { name: 'Add keys' })).toHaveCount(0);
        await stripe.getByRole('button', { name: 'Test', exact: true }).click();
        await stripe.getByRole('button', { name: 'Add keys' }).click();
        await expect(page.getByRole('dialog').getByLabel('Stripe secret key')).toHaveValue('');
        await inspect(page, '.country-drawer');
        await capture(page, 'stripe-credential-drawer');
        await page.keyboard.press('Escape');
        await expect(stripe.getByRole('button', { name: 'Add keys' })).toBeFocused();
      }
      await enterPayments(page);
      await expect(page.getByRole('heading', { name: 'No payments in this view' })).toBeVisible();
      await inspect(page, '.finance-workspace');
      await capture(page, 'payments-after-' + width);
      await page.getByRole('button', { name: 'Payouts to Bank', exact: true }).click();
      await expect(page.getByText('Payout details are managed in your payment provider account.')).toBeVisible();
      if (width === 768) await capture(page, 'payouts-fallback');
      await page.getByRole('button', { name: 'Money Received', exact: true }).click();
      await page.getByRole('button', { name: 'Show test records' }).click();
      await page.getByRole('button', { name: 'Filter', exact: true }).click();
      await page.getByLabel('Payment method', { exact: true }).selectOption('BANK_TRANSFER');
      const bank = await search(page, fixture.bankOrder, 'View payment');
      await expect(bank.getByText('Test transfer confirmed', { exact: true })).toBeVisible();
      await inspect(page, '.country-drawer');
      if (width === 1440) {
        await capture(page, 'bank-transfer-record');
        await bank.getByRole('button', { name: 'View Order' }).click();
        await expect(page.getByRole('heading', { name: 'Orders', level: 1 })).toBeVisible();
        await page.getByRole('dialog').getByRole('button', { name: 'Open in Payments' }).click();
        await expect(page.getByRole('dialog').getByText(fixture.bankOrder, { exact: true }).first()).toBeVisible();
      }
      await page.keyboard.press('Escape');
      await market.selectOption('BD');
      await navigate(page, 'Payment Setup');
      await expect(page.getByRole('heading', { name: 'Bangladesh payment setup', exact: true })).toBeVisible();
      await inspect(page, '.market-workspace');
      if (width === 390) {
        await capture(page, 'setup-bangladesh-390');
        await enterPayments(page);
        await page.getByRole('button', { name: 'Show test records' }).click();
        const cash = await search(page, fixture.bdReceipt.reference, 'View payment');
        await expect(cash.getByText('Cash reported by courier', { exact: true })).toBeVisible();
        await expect(cash.getByText('Test money received', { exact: true }).first()).toBeVisible();
        await inspect(page, '.country-drawer');
        await capture(page, 'bangladesh-cash-record');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Refund Requests', exact: true }).click();
        const refund = await search(page, fixture.bdReceipt.reference, 'View refund');
        await capture(page, 'refund-record');
        await refund.getByRole('button', { name: 'View return', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Returns', exact: true, level: 1 })).toBeVisible();
        await page.locator('#return-case-detail').getByRole('button', { name: 'View Refund', exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'View original payment' }).click();
        await expect(page.getByRole('dialog').getByText('Cash reported by courier', { exact: true })).toBeVisible();
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
  const browserReceipt = await customerCheckout();
  await confirmCustomerTestReceipt(browserReceipt);
  await writeFile('../tmp/stage4-browser-results.json', JSON.stringify({ widths: [1440, 768, 390], screenshots }, null, 2));
  console.log('PASS payment setup, payment and refund links, currency-specific Cash on Delivery, UK bank checkout, responsive layout, keyboard and scoped axe checks');
} finally { await browser.close(); }
