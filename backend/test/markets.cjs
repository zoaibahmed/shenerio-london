const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { MongoClient } = require('mongoose').mongo;
const bcrypt = require('bcrypt');
const auth = require('./verified-auth-helper.cjs');

const base = auth.base();
const uri = process.env.MONGODB_URI;
const json = { 'content-type': 'application/json' };
async function call(path, method = 'GET', body, token, cart, expected = 200) {
  await auth.prepare(path, body);
  const response = await fetch(base + '/' + path, {
    method, headers: { ...json, ...(token ? { authorization: 'Bearer ' + token } : {}), ...(cart ? { 'x-cart-token': cart } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await auth.finish(path, { status: response.status, body: await response.json() });
  assert.equal(result.status, expected, method + ' ' + path + ': ' + (result.body.message || ''));
  return result.body;
}
const action = (path, body, token, cart, status = 201) => call(path, 'POST', body, token, cart, status);
const patch = (path, body, token, status = 200) => call(path, 'PATCH', body, token, undefined, status);
async function run() {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:2712[89]\/shenario\?/);
  assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):(?:402[89]|403[23])\/api\/v1$/);
  assert.equal((await fetch(base + '/health').then(response => response.json())).isolatedTest, true);
  const connection = await MongoClient.connect(uri);
  const db = connection.db('shenario');
  const suffix = randomUUID();
  const password = 'Isolated QA password ' + suffix;
  const email = 'phase1-owner-' + suffix + '@example.invalid';
  const staffEmail = 'phase1-staff-' + suffix + '@example.invalid';
  try {
    assert.equal(await db.collection('market_settings').countDocuments(), 0, 'Start with a fresh local QA database.');
    const seeded = await db.collection('products').find({ slug: { $in: ['lumiclear-target-serum','lumiclear-radiance-cream'] } }).toArray();
    assert.equal(seeded.length, 2, 'Run products:import against the isolated replica first.');
    // Preserve an authentic legacy shape and pricing snapshot in synthetic test data.
    await db.collection('orders').insertOne({ country:'GB', currency:'GBP', reference:'TEST-LEGACY-' + suffix.slice(0,8), customerId: 'legacy:' + suffix, idempotencyKey: suffix, totalPence:2600, status:'fulfilled', paymentStatus:'sandbox_confirmed', sandbox:true, createdAt:new Date() });
    await db.collection('users').insertOne({ name:'Phase 1 QA owner', email, role:'SUPER_ADMIN', password:await bcrypt.hash(password, 12) });
    const owner = (await action('auth/login', { email, password })).access_token;
    assert.deepEqual((await call('admin/markets', 'GET', undefined, owner)).markets, ['GB','BD']);
    await action('admin/markets/initialize', { ownerPassword:'incorrect' }, owner, undefined, 403);
    assert.equal((await action('admin/markets/initialize', { ownerPassword:password }, owner)).initialized, true);
    await action('admin/markets/initialize', { ownerPassword:password }, owner);
    assert.equal(await db.collection('market_products').countDocuments(), 4);
    assert.equal(await db.collection('audit_logs').countDocuments({ action:'confirmed_uk_price_imported' }), 2);
    assert.equal((await db.collection('commerce_settings').findOne({_id:'operations-business'})).value.companyNumber,'15736136');
    const uk = await call('admin/markets/GB','GET',undefined,owner);
    const bd = await call('admin/markets/BD','GET',undefined,owner);
    for (const view of [uk,bd]) {
      assert.equal(view.products.reduce((sum,row)=>sum + row.planned,0),4000);
      assert.equal(view.products.reduce((sum,row)=>sum + row.available,0),0);
      assert.equal(view.metrics.revenue,0);
    }
    assert.equal(uk.metrics.orders,1); assert.equal(bd.metrics.orders,0);
    const ukCatalog = await call('products?country=GB');
    const serum = ukCatalog.items.find(product=>product.slug==='lumiclear-target-serum');
    const cream = ukCatalog.items.find(product=>product.slug==='lumiclear-radiance-cream');
    assert.equal(serum.pricePence,2490); assert.equal(cream.pricePence,2990);
    assert.deepEqual(ukCatalog.items.map(product=>product._id).sort(), seeded.map(product=>String(product._id)).sort());
    const bdCatalog = await call('products?country=BD');
    assert.ok(bdCatalog.items.every(product=>product.pricePence===null&&product.currency==='BDT'&&product.stock===0));
    assert.ok(!JSON.stringify(ukCatalog).includes('BIFIDA FERMENT FILTRATE'));
    const drafts = await db.collection('market_products').find({marketCode:'GB'}).toArray();
    assert.ok(drafts.every(row=>row.inci.includes('4-BUTYLRESORCINOL') && row.inciStatus==='awaiting_packaging_verification'));
    const checkoutOptions = await call('checkout/options?country=BD');
    assert.equal(checkoutOptions.liveCardAvailable,false);
    assert.equal(checkoutOptions.sandboxCard,false);
    assert.deepEqual((await call('checkout/delivery-availability')).destinations.BD,[]);

    const warehouseInput = {name:'UK QA warehouse',address:'Synthetic local warehouse address',stockLocation:'QA Shelf A',team:'UK QA operations',active:true,reason:'Isolated receipt test'};
    const warehouse = await action('admin/markets/GB/warehouses',warehouseInput,owner);
    const receipt = {productId:serum._id,warehouseId:warehouse.code,batch:'QA-UK-01',expiry:'2029-05-14',received:4,verified:2,damaged:1,reason:'Test receipt'};
    await action('admin/markets/BD/receipts',receipt,owner,undefined,400);
    await action('admin/markets/GB/receipts',{...receipt,batch:'Expired',expiry:'2000-01-01'},owner,undefined,400);
    await action('admin/markets/GB/receipts',receipt,owner);
    const gbStock = await call('admin/markets/GB','GET',undefined,owner);
    const lot = gbStock.lots.find(row=>row.batch===receipt.batch);
    assert.deepEqual([lot.received,lot.verified,lot.damaged,lot.quarantined],[4,2,1,1]);
    await action('admin/markets/GB/lots/'+lot._id+'/adjust',{action:'release',quantity:1,reason:'QA inspection'},owner);
    assert.equal((await call('admin/markets/BD','GET',undefined,owner)).lots.length,0);
    await patch('admin/markets/GB/settings',{ownerPassword:password,sandbox:true,delivery:{ name:'UK sandbox service',rate:275,estimate:'Synthetic test estimate',courier:'Test courier',trackingUrl:'https://example.invalid' },reason:'Isolated QA'},owner);
    assert.equal((await call('products/'+serum._id+'?country=GB')).stock,3);

    await db.collection('users').insertOne({name:'UK QA operator',email:staffEmail,password:await bcrypt.hash(password,12),role:'MARKET_STAFF'});
    let staff = (await action('auth/login',{email:staffEmail,password})).access_token;
    const staffId = (await call('users/me','GET',undefined,staff))._id;
    await call('admin/markets/GB','GET',undefined,staff,undefined,403);
    await patch('admin/markets/staff/'+staffId,{ownerPassword:password,assignments:{GB:['operations','orders'],BD:[]}},owner);
    staff = (await action('auth/login',{email:staffEmail,password})).access_token;
    assert.deepEqual((await call('admin/markets','GET',undefined,staff)).markets,['GB']);
    await call('admin/markets/BD','GET',undefined,staff,undefined,403);
    await call('admin/markets/BD/orders?dataset=all','GET',undefined,staff,undefined,403);
    await call('admin/order-management','GET',undefined,staff,undefined,403);
    await call('admin/products','GET',undefined,staff,undefined,403);
    await call('admin/manage/orders','GET',undefined,staff,undefined,403);
    await call('admin/staff','GET',undefined,staff,undefined,403);

    const guest = (await action('carts',{})).token;
    await action('cart/items?country=GB',{productId:serum._id,qty:1,mode:'add'},undefined,guest);
    const switched = await call('cart?country=BD','GET',undefined,undefined,guest);
    assert.equal(switched.currency,'BDT'); assert.equal(switched.subtotalPence,null); assert.equal(switched.lines[0].qty,1);
    await action('checkout/quote',{country:'BD'},undefined,guest,400);
    const selection = await action('checkout/quote',{country:'GB'},undefined,guest);
    assert.equal(selection.currency,'GBP'); assert.equal(selection.totalPence,2765);
    await action('checkout/quote',{country:'GB',shippingMethod:'invented'},undefined,guest,400);
    const orderBody = {email:'guest@example.invalid',country:'GB',deliveryAddress:{name:'QA guest',line1:'Synthetic test only',city:'Test city',postalCode:'SW1A 1AA',country:'GB',phone:'+44 7700 900123'},idempotencyKey:randomUUID(),shippingMethod:selection.shippingMethod,paymentMethod:'sandbox',paymentToken:'sandbox_success',expectedTotalPence:selection.totalPence};
    await action('checkout',{...orderBody,deliveryAddress:{...orderBody.deliveryAddress,phone:''}},undefined,guest,400);
    await action('checkout',{...orderBody, paymentMethod:'card'},undefined,guest,400);
    await action('checkout',{...orderBody,expectedTotalPence:1},undefined,guest,400);
    const order = await action('checkout',{...orderBody,orderNote:'QA order note',billingAddress:{name:'QA Guest',line1:'Synthetic billing address',city:'Test city',postalCode:'SW1A 2AA',country:'GB'}},undefined,guest);
    assert.equal(order.marketCode,'GB'); assert.equal(order.currency,'GBP'); assert.equal(order.totalPence,2765);
    assert.equal((await action('checkout',orderBody,undefined,guest))._id,order._id);
    await call('admin/markets/BD/orders/'+order._id,'GET',undefined,owner,undefined,404);
    await call('admin/markets/BD/orders/'+order._id,'GET',undefined,staff,undefined,403);
    await patch('admin/markets/GB/orders/'+order._id,{status:'processing'},staff);
    await patch('admin/markets/GB/orders/'+order._id,{status:'dispatched',warehouseId:'elsewhere',courierId:'market-courier',trackingReference:'TEST'},staff,400);
    await patch('admin/markets/GB/orders/'+order._id,{status:'dispatched',warehouseId:warehouse.code,courierId:'market-courier',trackingReference:'TEST'},staff);
    let batch = await db.collection('market_stock_lots').findOne({batch:receipt.batch});
    assert.equal(batch.reserved,0); assert.equal(batch.dispatched,1); assert.equal(batch.verified,2);
    const customer = (await action('auth/register',{name:'Phase 1 QA customer',email:'phase1-customer-'+suffix+'@example.invalid',password})).access_token;
    const shared = (await action('carts',{})).token;
    await action('cart/items?country=GB',{productId:serum._id,qty:2},undefined,shared);
    const claimed = await action('cart/claim?country=GB',{},customer,shared);
    assert.equal(claimed.lines[0].qty,2);
    const competitor = (await action('carts',{})).token;
    await action('cart/items?country=GB',{productId:serum._id,qty:2},undefined,competitor);
    const raceBody = {...orderBody,expectedTotalPence:5255};
    const place = (cart,token) => fetch(base+'/checkout',{method:'POST',headers:{...json,'x-cart-token':cart,...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify({...raceBody,idempotencyKey:randomUUID()})});
    const attempts=await Promise.all([place(shared,customer),place(competitor)]);
    assert.deepEqual(attempts.map(result=>result.status).sort(),[201,400]);
    const winner=await attempts.find(result=>result.status===201).json();
    if (!winner.guest) assert.ok((await call('orders','GET',undefined,customer)).some(row=>row._id===winner._id));
    await patch('admin/markets/GB/orders/'+winner._id,{status:'cancelled'},staff);
    batch = await db.collection('market_stock_lots').findOne({batch:receipt.batch});
    assert.equal(batch.reserved,0); assert.equal(batch.verified,2);
    assert.equal((await call('admin/markets/GB','GET',undefined,owner)).metrics.revenue,0);
    assert.equal((await call('admin/markets/BD','GET',undefined,owner)).metrics.revenue,0);
    assert.equal((await db.collection('orders').findOne({customerId:'legacy:'+suffix})).totalPence,2600);
    await action('contact',{name:'QA sender',email:'qa-contact@example.invalid',message:'Synthetic enquiry',marketCode:'BD'});
    assert.equal((await call('admin/markets/BD','GET',undefined,owner)).support,1);
    await patch('admin/markets/staff/'+staffId,{ownerPassword:password,assignments:{BD:['orders']}},owner);
    staff = (await action('auth/login',{email:staffEmail,password})).access_token;
    await call('admin/markets/GB/orders/'+order._id,'GET',undefined,staff,undefined,403);
    await call('admin/markets/BD/orders/'+order._id,'GET',undefined,staff,undefined,404);
    // A disposable SKU verifies the future BDT path without assigning prices to LUMICLEAR.
    const testProduct = await action('admin/products',{name:'Synthetic BDT QA SKU',slug:'bdt-qa-'+suffix,sku:'QA-'+suffix,pricePence:777,stock:0,status:'published'},owner);
    const bdWarehouse = await action('admin/markets/BD/warehouses',{...warehouseInput,name:'BD QA warehouse',team:'BD QA operations'},owner);
    await patch('admin/markets/BD/products/'+testProduct._id+'/price',{price:12345,reason:'Synthetic SKU only in isolated QA'},owner);
    await patch('admin/markets/BD/settings',{ownerPassword:password,sandbox:true,delivery:{name:'BD QA service',rate:795,estimate:'Synthetic test estimate',courier:'BD QA courier'},taxDraft:{rateBasisPoints:100,treatment:'inclusive',notes:'Synthetic draft only'},reason:'Isolated BDT currency test'},owner);
    await action('admin/markets/BD/receipts',{...receipt,productId:testProduct._id,warehouseId:bdWarehouse.code,batch:'QA-BD',received:1,verified:1,damaged:0},owner);
    const bdCart = (await action('carts',{})).token;
    await action('cart/items?country=BD',{productId:testProduct._id,qty:1},undefined,bdCart);
    const bdQuote = await action('checkout/quote',{country:'BD'},undefined,bdCart);
    assert.equal(bdQuote.currency,'BDT'); assert.equal(bdQuote.totalPence,13140); assert.equal(bdQuote.taxConfigured,false);
    const bdtOrder = await action('checkout',{...orderBody,country:'BD',deliveryAddress:{...orderBody.deliveryAddress,country:'BD',postalCode:'1200',phone:'+880 1712 345678'},idempotencyKey:randomUUID(),shippingMethod:bdQuote.shippingMethod,expectedTotalPence:bdQuote.totalPence},undefined,bdCart);
    assert.equal(bdtOrder.marketCode,'BD'); assert.equal(bdtOrder.currency,'BDT'); assert.equal((await call('admin/markets/BD/orders/'+bdtOrder._id,'GET',undefined,owner)).warehouseId,bdWarehouse.code);
    assert.equal(bdtOrder.warehouseId,undefined);
    assert.equal(bdtOrder.lines[0].allocations,undefined);
    await call('admin/markets/GB/orders/'+bdtOrder._id,'GET',undefined,owner,undefined,404);
    const bdAfter = await call('admin/markets/BD','GET',undefined,owner);
    assert.equal(bdAfter.metrics.revenue,0); assert.equal(bdAfter.metrics.sandbox,1);
    assert.ok(bdAfter.products.filter(row=>row.planned > 0).every(row=>row.price===null));
    const gbAfter = await call('admin/markets/GB','GET',undefined,owner);
    assert.equal(gbAfter.lots.find(row=>row.batch===receipt.batch).verified,2);
    console.log('Phase 1 integration passed: catalogue IDs and prices, draft import, inventory isolation, guest and account bags, checkout eligibility, concurrent reservation, dispatch, cancellation, staff and country enforcement, separate revenue, legacy pricing and isolated BDT sandbox for a synthetic SKU.');
  } finally { await connection.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
