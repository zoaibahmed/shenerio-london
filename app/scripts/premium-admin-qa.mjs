import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium, expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api = 'http://localhost:4390/api/v1';
const site = 'http://localhost:3390/';
const path = '../docs/implementation/admin-acceptance/basic-admin/';
const qaDatabase = 'shenario';
const req = createRequire(new URL('../../backend/package.json', import.meta.url));
const { MongoClient, ObjectId } = req('mongoose').mongo;
const connection = await MongoClient.connect('mongodb://127.0.0.1:27147/' + qaDatabase + '?replicaSet=premiumqa');
const db = connection.db();
const sandbox = await fetch(api + '/health').then(response => response.json());
assert.ok(sandbox.isolatedTest && db.databaseName === qaDatabase, 'Dashboard fixtures require the dedicated QA workspace.');
const previousOrders = await db.collection('orders').find({ reference: /^QA-[a-f0-9]{8}-[1-9]$/, 'deliveryAddress.name':'QA recipient' }).toArray();
await db.collection('orders').deleteMany({_id:{$in:previousOrders.map(order=>order._id)}});
await db.collection('order_returns').deleteMany({ orderId:{$in:previousOrders.map(order=>String(order._id))} });
const previousProducts = await db.collection('products').find({name:'QA LUMICLEAR Serum',slug:/^qa-serum-[a-f0-9]{8}$/}).toArray();
await db.collection('products').deleteMany({_id:{$in:previousProducts.map(product=>product._id)}});
await db.collection('market_products').deleteMany({productId:{$in:previousProducts.map(product=>String(product._id))}});
await db.collection('market_stock_lots').deleteMany({productId:{$in:previousProducts.map(product=>String(product._id))}});
await db.collection('editorial_content').deleteMany({key:'homepage-campaign','publishedApproval.reference':'Private QA only'});
await db.collection('store_policies').deleteMany({_id:'shipping',approval:'Isolated QA'});
await db.collection('announcements').deleteMany({name:'QA campaign',text:'Isolated approved banner'});
assert.equal(await db.collection('orders').countDocuments(),0,'Use a clean dedicated replica before generating fixtures.');
await mkdir(path, { recursive: true });
const tokenId = randomUUID().slice(0, 8);
const password = randomUUID() + ' private isolated QA';
const results = { api: [], pages: [], violations: [], warnings: [], errors: [], video: '' };
const verificationDeadlines = new Map();

async function request(route, { token, status = 200, body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(api + route, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const value = await response.json();
  assert.equal(response.status, status, method + ' ' + route + ' ' + JSON.stringify(value));
  return value;
}
async function verificationCode(challenge) {
  const key = createHash('sha256').update(challenge).digest('hex');
  for (let tries = 0; tries < 35; tries++) {
    const mail = await readFile('../tmp/auth-test-mail/' + key + '.eml', 'utf8').catch(() => '');
    const result = /Your verification code is: (\d{6})/.exec(mail.replace(/=\r?\n/g, ''));
    if (result) return result[1];
    await new Promise(resolve => setTimeout(resolve, 110));
  }
  throw Error('Isolated verification mail did not arrive.');
}
async function staff(name, assignments) {
  const email = name.toLowerCase().replaceAll(' ', '-') + '-' + tokenId + '@example.invalid';
  const user = await db.collection('users').insertOne({ name, email, role: assignments ? 'MARKET_STAFF' : 'SUPER_ADMIN', staffStatus: 'active',
    password: await req('bcrypt').hash(password, 10) });
  if (assignments) await db.collection('market_staff').insertOne({ _id: user.insertedId, assignments });
  const { challengeId } = await request('/auth/login', { status: 201, body: { email, password } });
  const { access_token: token } = await request('/auth/otp/verify', { status: 201, body: { challengeId, code: await verificationCode(challengeId) } });
  const unlock = await request('/auth/verify-access', { token, status: 201, body: { password } });
  const verified = unlock.challengeId ? await request('/auth/otp/verify', { token, status: 201, body: { challengeId: unlock.challengeId, code: await verificationCode(unlock.challengeId) } }) : unlock;
  verificationDeadlines.set(token,Date.parse(verified.sensitiveUntil));
  return token;
}
const market = (code, route = '') => '/admin/markets/' + code + route;
const dashboard = (token, code = 'GB', days = 30) => request(market(code, '/dashboard?days=' + days), { token });
const owner = await staff('QA store owner');
const catalog = await staff('UK Product Manager', { GB: ['products'] });
const orders = await staff('UK Order Manager', { GB: ['orders'] });
const returns = await staff('Bangladesh Returns Manager', { BD: ['returns'] });
const browser = await chromium.launch();
async function adminContext(token, width, height, options) {
  const context = await browser.newContext({ viewport: { width, height }, ...options });
  await context.addInitScript(token => {
    sessionStorage.setItem('shenerio-session', token);
    window.__dashboardCLS = 0;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__dashboardCLS += entry.value;
    }).observe({ type: 'layout-shift', buffered: true });
  }, token);
  const page = await context.newPage();
  page.on('pageerror', error => results.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') results.warnings.push(message.text()); });
  await page.goto(site + '#/admin');
  await expect(page.locator('main h1')).toHaveText('Dashboard');
  await page.evaluate(async deadline=>{
    const verification=await import('/src/lib/recentVerification.ts');
    verification.setRecentVerification(deadline);
  },verificationDeadlines.get(token));
  return { page, context };
}
const primary = ['Dashboard', 'Products', 'Orders', 'Payment Transactions', 'Returns & Refunds', 'Payment Setup', 'Website Content', 'Store Settings', 'Team & Access'];
async function navigate(page, name) {
  const nav = page.getByRole('navigation', { name: 'Management pages' });
  if (!await nav.isVisible()) await page.getByRole('button', { name: /^Menu/ }).click();
  await nav.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('main h1')).toHaveText(name);
}
async function checkWidth(page, screen, width) {
  await page.locator('main .adm-workspace-loading').waitFor({ state: 'hidden' });
  await page.waitForTimeout(170);
  const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth,
    main: document.querySelector('main').clientWidth, content: document.querySelector('main').scrollWidth }));
  assert.ok(dimensions.document <= dimensions.viewport + 1 && dimensions.content <= dimensions.main + 1, screen + ' overflow at ' + width + ' ' + JSON.stringify(dimensions));
  results.pages.push({ screen, width, ...dimensions });
}
const date = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000);
const seeded = { products: [], orders: [], returns: [] };
try {
  const empty = await dashboard(owner);
  assert.equal(empty.finance.netTotal, 0);
  assert.equal(empty.orders.count, 0);
  await request(market('GB', '/dashboard'), { status: 401 });
  await request(market('BD', '/dashboard'), { token: catalog, status: 403 });
  await request(market('GB', '/dashboard'), { token: returns, status: 403 });
  await request(market('GB', '/dashboard?days=13'), { token: owner, status: 400 });
  const cold = await adminContext(owner, 1440, 900);
  await expect(cold.page.getByText('No confirmed sales in this period')).toBeVisible();
  await cold.page.screenshot({ path: path + 'after-dashboard-empty-desktop.png', fullPage: true, animations: 'disabled' });
  await cold.context.close();

  const product = await request('/admin/products', { token: owner, status: 201, body: {
    name: 'QA LUMICLEAR Serum', slug: 'qa-serum-' + tokenId, sku: 'QA-' + tokenId, description: 'Isolated test fixture.',
    status: 'published', image: '/assets/hero-serum-pack.webp', pricePence: 2490,
  } });
  seeded.products.push(new ObjectId(product._id));
  await request(market('BD','/products/'+product._id+'/price'), { token: owner, status:200, method:'PATCH', body:{price:320000,reason:'Isolated QA price'}});
  const intake = { productId: product._id, batch: 'QA-' + tokenId, expiry: '2029-02-01', received: 5, verified: 0, damaged: 0, reason: 'Isolated stock intake', receiptKey: tokenId };
  const pending = await request(market('GB','/receipts'), { token: catalog,status:201,body:intake });
  assert.equal(pending.pending,true);
  await request(market('GB','/receipts'), { token:catalog,status:201,body:intake });
  assert.equal(await db.collection('market_stock_lots').countDocuments({productId:product._id,marketCode:'GB'}),0);
  assert.equal((await request(market('GB'), { token:catalog })).pendingStock.length, 1);
  const {code:warehouseId} = await request(market('GB','/warehouses'), {token:owner,status:201,body:{name:'QA receiving',address:'Isolated QA site',active:true,developmentOnly:true,reason:'Isolated QA'}});
  for(let attempt=0;attempt<2;attempt++)await request(market('GB','/receipts'),{token:catalog,status:201,body:{...intake,warehouseId,verified:5}});
  const lot=await db.collection('market_stock_lots').findOne({productId:product._id,marketCode:'GB',warehouseId});
  assert.equal(lot.verified,5);
  assert.equal((await request(market('GB'), {token:catalog})).pendingStock.length,0);
  results.api.push('Pending intake saved without sellable stock; assignment and replay added exactly five units once.');

  const rows = [
    ['GB', 'paid', 'delivered', 3400, 0, 1, 5, false],
    ['GB', 'paid', 'processing', 5100, 1000, 2, 2, false],
    ['GB', 'paid', 'cancelled', 2000, 2000, 1, 3, false],
    ['GB', 'failed', 'pending', 2000, 0, 1, 4, false],
    ['GB', 'paid', 'processing', 99999, 0, 1, 4, true],
    ['GB', 'pending', 'pending', 2400, 0, 1, 20, false],
    ['GB', 'paid', 'fulfilled', 1950, 0, 1, 52, false],
    ['BD', 'paid', 'delivered', 530000, 0, 3, 2, false],
    ['BD', 'pending', 'delivered', 710000, 0, 4, 4, false],
  ];
  for (const [index,[country,paymentStatus,status,totalPence,refund,qty,ago,synthetic]] of rows.entries()) {
    const _id = new ObjectId();
    const currency = country === 'GB' ? 'GBP' : 'BDT';
    const reference = 'QA-' + tokenId + '-' + (index + 1);
    await db.collection('orders').insertOne({
      _id, reference, idempotencyKey:randomUUID(), marketCode:country, country, currency, sandbox:synthetic, paymentStatus, status, totalPence,
      subtotalPence:totalPence, stockDisposition: 'consumed',
      paymentMethod:country==='BD'&&paymentStatus==='pending'?'CASH_ON_DELIVERY':'card',
      createdAt:date(ago),...(paymentStatus==='paid'?{payment:{paidAt:date(ago),provider:'stripe',providerReference:'qa-only-'+reference}}:{}),
      ...(refund?{refundVerified:true,refundedPence:refund,refundPence:refund}:{}),
      lines:[{productId:product._id,name:product.name,sku:product.sku,image:product.image,qty,pricePence:2490}],
      deliveryAddress:{name:'QA recipient',line1:'Isolated sample address',city:'QA city',postalCode:country==='GB'?'SW1A 1AA':'1205',country},
    });
    seeded.orders.push(_id);
  }
  const returnId = new ObjectId();
  const openReturn = new ObjectId();
  await db.collection('order_returns').insertMany([
    {_id:returnId,orderId:String(seeded.orders[1]),marketCode:'GB',currency:'GBP',sandbox:false,type:'return',status:'settled',
      productId:product._id,quantity:1,refundPence:1000,refundProcessingStatus:'confirmed',reference:'QA-'+tokenId+'-2',updatedAt:date(1),createdAt:date(2)},
    {_id:openReturn,orderId:String(seeded.orders[7]),marketCode:'BD',currency:'BDT',sandbox:false,type:'return',status:'requested',
      productId:product._id,productName:product.name,quantity:1,reason:'Isolated process fixture',reference:'QA-'+tokenId+'-8',updatedAt:date(1),createdAt:date(1)},
  ]);
  seeded.returns.push(returnId,openReturn);

  const gb = await dashboard(owner);
  assert.equal(gb.currency,'GBP');
  assert.equal(gb.orders.count,5);
  assert.equal(gb.finance.paidOrders,3);
  assert.equal(gb.finance.netTotal,7500);
  assert.equal(gb.finance.refundTotal,3000);
  assert.equal(gb.finance.paymentProblems,1);
  assert.equal(gb.finance.products[0].quantity,2);
  assert.equal(gb.series.length,30);
  assert.equal(gb.series.reduce((sum,row)=>sum+row.net,0),7500);
  assert.equal((await dashboard(owner,'GB',7)).orders.count,4);
  assert.equal((await dashboard(owner,'GB',90)).finance.netTotal,9450);
  const bd = await dashboard(owner,'BD');
  assert.equal(bd.currency,'BDT');
  assert.equal(bd.orders.count,2);
  assert.equal(bd.finance.netTotal,530000);
  assert.equal(bd.pendingReturns,1);
  const productRole = await dashboard(catalog);
  assert.ok(productRole.stock);
  assert.equal(productRole.orders,null);
  assert.equal(productRole.finance,null);
  const orderRole = await dashboard(orders);
  assert.equal(orderRole.orders.count,5);
  assert.equal(orderRole.finance,null);
  assert.equal(orderRole.stock,null);
  const returnRole = await dashboard(returns,'BD');
  assert.equal(returnRole.pendingReturns,1);
  assert.equal(returnRole.orders,null);
  assert.equal(returnRole.finance,null);
  assert.equal((await request(market('GB','/transactions?captured=1&from='+gb.from+'&to='+gb.to),{token:owner})).total,3);
  assert.equal((await request(market('GB','/transactions?attention=1'),{token:owner})).total,1);
  assert.equal((await request(market('BD','/returns?queue=pending&dataset=production'),{token:returns})).total,1);
  results.api.push('GBP 7/30/90 day data, BDT receipts, exclusions, partial/full verified refunds, stock and market permissions matched isolated records.');

  const home = await request('/admin/editorial/homepage-campaign',{token:owner});
  const content = { key:'homepage-campaign',title:'Homepage campaign',intro:'',subtitle:'',images:[],
    sections:[1,2,3].map(index=>({heading:'Isolated approved campaign '+index,subheading:'QA editorial content',paragraphs:['Draft validation check.']})) };
  const draft = await request('/admin/editorial/homepage-campaign',{token:owner,method:'PUT',body:{revision:home.revision,content}});
  assert.equal((await request('/editorial/homepage-campaign')).content,null);
  await request('/admin/editorial/homepage-campaign/publish',{token:owner,status:201,body:{revision:draft.revision,reviewed:true,approvalReference:'Private QA only'}});
  assert.equal((await request('/editorial/homepage-campaign')).content.sections[0].heading,content.sections[0].heading);
  const announcement = await request('/admin/manage/announcements',{token:owner,status:201,body:{name:'QA campaign',text:'Isolated approved banner',url:'/shop',position:0,status:'approved'}});
  assert.equal((await request('/content/announcements')).items[0].text,'Isolated approved banner');
  const storefront=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await storefront.goto(site+'#/');
  await expect(storefront.getByRole('heading',{name:'Isolated approved campaign 1'})).toBeVisible();
  await expect(storefront.getByRole('link',{name:'Isolated approved banner'})).toBeVisible();
  await request('/admin/manage/announcements/'+announcement.insertedId,{token:owner,method:'PATCH',body:{status:'archived'}});
  assert.equal((await request('/content/announcements')).items.length,0);
  const shipping = await request('/admin/store-operations/setup/shipping',{token:owner});
  const shippingDraft = await request('/admin/store-operations/setup/shipping',{token:owner,method:'PATCH',body:{revision:shipping.revision,value:{shippingDraft:'Isolated shipping copy for publication checks.'}}});
  assert.equal((await request('/store-policies/shipping')).policy,null);
  await request('/admin/store-policies/shipping/publish',{token:owner,status:201,body:{revision:shippingDraft.revision,reason:'Isolated policy QA',approvalReference:'Isolated QA'}});
  assert.match((await request('/store-policies/shipping')).policy.body,/Isolated shipping copy/);
  await storefront.goto(site+'#/shipping-delivery');
  await expect(storefront.getByText('Isolated shipping copy for publication checks.')).toBeVisible();
  await storefront.close();
  results.api.push('Campaign and shipping drafts kept private until publication. Published content appeared on the storefront. Archiving removed the announcement.');

  const visual = await adminContext(owner, 1440, 900, {recordVideo:{dir:'../tmp/premium-admin-video',size:{width:1440,height:900}}});
  await expect(visual.page.getByRole('button',{name:/Confirmed net sales: £75/})).toBeVisible();
  const nav=visual.page.getByRole('navigation',{name:'Management pages'});
  assert.deepEqual(await nav.locator('.adm-group-pages button').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label'))),primary);
  await expect(visual.page.locator('.recharts-area')).toBeVisible();
  assert.equal(await visual.page.locator('.premium-kpi button').first().evaluate(node=>getComputedStyle(node).display),'grid');
  await visual.page.screenshot({path:path+'after-dashboard-desktop.png',fullPage:true,animations:'disabled'});
  await visual.page.waitForTimeout(1200);
  results.initialDashboardCLS = await visual.page.evaluate(()=>window.__dashboardCLS);
  await visual.page.getByRole('button',{name:'7 days'}).click();
  await expect(visual.page.getByRole('button',{name:/Orders placed: 4/})).toBeVisible();
  await visual.page.waitForTimeout(900);
  await visual.page.getByRole('group',{name:'Chart metric'}).getByRole('button',{name:'Orders'}).click();
  await expect(visual.page.getByText('Orders placed by local date')).toBeVisible();
  await visual.page.getByText('View daily figures').click();
  await expect(visual.page.getByRole('table',{name:'Daily orders placed'})).toBeVisible();
  await visual.page.waitForTimeout(850);
  await visual.page.getByText('View daily figures').click();
  await visual.page.getByRole('group',{name:'Dashboard country'}).getByRole('button',{name:'Bangladesh'}).click();
  await expect(visual.page.getByRole('button',{name:/Confirmed net sales: BDT/})).toBeVisible();
  await visual.page.waitForTimeout(1300);
  await visual.page.getByRole('button',{name:/Pending returns: 1/}).click();
  await expect(visual.page.getByRole('heading',{name:'Returns & Refunds',exact:true})).toBeVisible();
  await expect(visual.page.getByText('Showing open returns across all three views.')).toBeVisible();
  await visual.page.locator('.adm-returns-workspace').getByRole('button',{name:'Review',exact:true}).last().click();
  await expect(visual.page.getByRole('dialog')).toBeVisible();
  await visual.page.waitForTimeout(1200);
  await visual.page.keyboard.press('Escape');
  await visual.page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
  await expect(visual.page.getByRole('button',{name:/Confirmed net sales: £75/})).toBeVisible();
  await visual.page.getByRole('button',{name:/^Payment problems/}).click();
  await expect(visual.page.getByText('Payment problems',{exact:true})).toBeVisible();
  await expect(visual.page.getByRole('button',{name:/View transaction/})).toHaveCount(1);
  await visual.page.getByRole('button',{name:/View transaction/}).click();
  await expect(visual.page.getByRole('dialog')).toBeVisible();
  await visual.page.waitForTimeout(1200);
  await visual.page.keyboard.press('Escape');
  await navigate(visual.page,'Dashboard');
  await visual.page.getByRole('button',{name:/Orders placed: 5/}).click();
  await expect(visual.page.getByRole('heading',{name:'Orders',exact:true})).toBeVisible();
  await visual.page.getByRole('button',{name:'View QA-'+tokenId+'-2',exact:true}).click();
  await expect(visual.page.getByRole('dialog').getByText('QA-'+tokenId,{exact:true})).toBeVisible();
  await visual.page.screenshot({path:path+'after-order-details.png',fullPage:true,animations:'disabled'});
  await visual.page.waitForTimeout(1100);
  await visual.page.keyboard.press('Escape');
  const recording=visual.page.video();
  await visual.context.close();
  results.video=await recording.path();
  results.api.push('Browser verified lines, live 7-day and market filters, daily figures table, returns and transaction KPI links, order link and drawer Escape.');

  for (const width of [1440,1280,1024,768,390,375]) {
    const {page,context}=await adminContext(owner,width,width<500?844:900,{reducedMotion:'reduce'});
    await expect(page.getByRole('button',{name:/Confirmed net sales: £75/})).toBeVisible();
    const motion=await page.locator('.premium-kpi').first().evaluate(node=>getComputedStyle(node).animationDuration);
    assert.ok(parseFloat(motion)<0.002,'Reduced motion was not applied');
    for(const name of primary) {
      if(name==='Products')await page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
      if(name!=='Dashboard')await navigate(page,name);
      if(name==='Returns & Refunds')await expect(page.getByRole('group',{name:'Return queues'})).toBeVisible();
      await checkWidth(page,name,width);
      if(width===1440||width===390){await page.screenshot({path:path+'after-'+name.toLowerCase().replaceAll(/[^a-z]+/g,'-')+'-'+width+'.png',fullPage:true,animations:'disabled'});}
      if(width===1440||width===390){
        const audit=await new AxeBuilder({page}).include('.admin-shell').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
        results.violations.push(...audit.violations.map(issue=>({screen:name,width,id:issue.id,targets:issue.nodes.map(node=>node.target)})));
      }
    }
    if(width===1440||width===390){
      await navigate(page,'Payment Setup');
      await page.getByRole('button',{name:'Configure Stripe'}).click();
      const stripe=page.getByRole('region',{name:'Advanced Stripe setup'});
      await expect(stripe.getByText('Live payment readiness',{exact:true})).toBeVisible();
      await expect(stripe.getByText('Blocked',{exact:true})).toBeVisible();
      await stripe.getByRole('button',{name:'Test',exact:true}).click();
      await expect(stripe.getByRole('button',{name:'Add keys'})).toBeDisabled();
      await expect(stripe.getByText(/configure secure credential storage/)).toBeVisible();
      if(width===1440)await page.screenshot({path:path+'after-stripe-setup-blocker.png',fullPage:true,animations:'disabled'});
      await page.getByRole('combobox',{name:'Admin market'}).selectOption('BD');
      await navigate(page,'Payment Setup');
      await expect(page.getByRole('heading',{name:'Online Payment Provider Not Configured'})).toBeVisible();
      await page.screenshot({path:path+'after-bangladesh-payment-setup-'+width+'.png',fullPage:true,animations:'disabled'});
      await page.getByRole('button',{name:'Open cash on delivery setup'}).click();
      await expect(page.locator('main h1')).toHaveText('Cash on delivery');
      await navigate(page,'Returns & Refunds');
      await page.locator('.adm-returns-workspace').getByRole('button',{name:'Review',exact:true}).click();
      await expect(page.getByRole('dialog').getByText('Isolated process fixture')).toBeVisible();
      if(width===390)await page.screenshot({path:path+'after-return-details-390.png',fullPage:true,animations:'disabled'});
      await page.keyboard.press('Escape');
      await navigate(page,'Products');
      await page.getByRole('button',{name:/Add stock for QA LUMICLEAR Serum/}).click();
      await expect(page.getByRole('dialog').getByText(/No active warehouse is set up/)).toBeVisible();
      if(width===1440)await page.screenshot({path:path+'after-add-stock.png',fullPage:true,animations:'disabled'});
      await page.keyboard.press('Escape');
    }
    await context.close();
  }
  for(const [role,token,metric,absent] of [['products',catalog,/Products: 1/,/Confirmed net sales/],['orders',orders,/Orders placed: 5/,/Confirmed net sales/],['returns',returns,/Pending returns: 1/,/Orders placed/]]){
    const {page,context}=await adminContext(token,1280,850);
    await expect(page.getByRole('button',{name:metric})).toBeVisible();
    await expect(page.getByRole('button',{name:absent})).toHaveCount(0);
    await page.screenshot({path:path+'after-role-'+role+'.png',fullPage:true});
    await context.close();
  }
  assert.deepEqual(results.errors, []);
  assert.deepEqual(results.violations, []);
  console.log(JSON.stringify(results,null,2));
} finally {
  await browser.close();
  await writeFile('../tmp/premium-admin-results.json',JSON.stringify(results,null,2));
  await connection.close();
}
