const verifiedAuth=require("./verified-auth-helper.cjs");
const assert = require("node:assert/strict"),
  crypto = require("crypto");
require("dotenv").config({
  path: require("node:path").resolve(__dirname, "../.env"),
});
const m = require("mongoose");
(async () => {
  await m.connect(process.env.MONGODB_URI, { dbName: "shenario" });
  const email = "qa-" + crypto.randomUUID() + "@example.invalid",
    password = crypto.randomBytes(20).toString("hex");
  let uid, pid;
  const warehouseSettings=await m.connection.collection("market_settings").findOne({_id:"GB"});
  const marketInventory=Boolean(warehouseSettings)||process.env.MARKET_COMMERCE_ENABLED==="true";
  const postalCode=process.env.QA_CONCURRENCY_POSTCODE||"SW1A 1AA";
  const postalKey=postalCode.replace(/\s/g,"").toUpperCase();
  const service=warehouseSettings?.deliveryPolicy?.services.find(row=>row.active&&(!row.prefixes.length||row.prefixes.some(prefix=>postalKey.startsWith(prefix))));
  const warehouseId=service?.warehouseId;
  const carts = [];
  const race=crypto.randomUUID();
  const orderKeys=[race+'-0',race+'-1'];
  const call = async (path, method = "GET", body, token, cart) => {
    await verifiedAuth.prepare(path,body);
    const r = await fetch(verifiedAuth.base()+"/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(cart ? { "x-cart-token": cart } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return verifiedAuth.finish(path,{ status: r.status, body: await r.json() });
  };
  try {
    await call("auth/register", "POST", { email, password });
    const user = await m.connection.collection("users").findOne({ email });
    uid = String(user._id);
    await m.connection
      .collection("users")
      .updateOne({ _id: user._id }, { $set: { role: "SUPER_ADMIN" } });
    const token = (await call("auth/login","POST",{email,password})).body.access_token;
    assert.ok(token);
    assert.equal((await call("auth/verify-access","POST",{password},token)).status,201);
    const result = await call(
      "admin/products",
      "POST",
      {
        name: "Synthetic concurrency test",
        slug: crypto.randomUUID(),
        sku: crypto.randomUUID(),
        pricePence: 100,
        status: "published",
      },
      token,
    );
    pid = result.body._id;
    if(marketInventory) {
      assert.ok(warehouseId,"Set up an isolated UK delivery service before running the market concurrency test");
      const receipt=await call("admin/markets/GB/receipts","POST",{productId:pid,warehouseId,batch:"race-"+pid,
        expiry:new Date(Date.now()+365*86400000).toISOString().slice(0,10),received:1,verified:1,damaged:0,reason:"Isolated concurrency test"},token);
      assert.equal(receipt.status,201,JSON.stringify(receipt.body));
    } else {
      assert.equal((await call("admin/products/" + pid + "/stock", "POST", { delta: 1 }, token)).status,201);
    }
    const stock=m.connection.collection(marketInventory?"market_stock_lots":"products");
    const stockFilter=marketInventory?{marketCode:"GB",productId:pid,warehouseId}:{_id:new m.Types.ObjectId(pid)};
    for (let i = 0; i < 2; i++) {
      const result = await call("carts", "POST", {});
      carts.push(result.body.token);
      assert.equal(
        (
          await call(
            "cart/items",
            "POST",
            { productId: pid, qty: 1 },
            null,
            result.body.token,
          )
        ).status,
        201,
      );
    }
    const payload = {
      email,
      address: "Synthetic test",
      country: "GB",
      paymentMethod: "sandbox",
    };
    const quotes=marketInventory?await Promise.all(carts.map(cart=>call("checkout/quote","POST",{
      country:"GB",postalCode,paymentMethod:"sandbox",shippingMethod:service.id,
    },token,cart))):[];
    for(const quote of quotes)assert.equal(quote.status,201,JSON.stringify(quote.body));
    if(marketInventory) {
      const before=await stock.findOne(stockFilter);
      assert.deepEqual([before.verified,before.reserved,before.dispatched],[1,0,0],
        "Adding to a bag and asking for a quote must not hold stock");
    }
    const results = await Promise.all(
      carts.map((cart, i) =>
        call(
          "checkout",
          "POST",
          { ...payload, email:`qa-race-${i}-${race}@example.invalid`, idempotencyKey: orderKeys[i], ...(marketInventory?{
            address:undefined,deliveryAddress:{name:"Test recipient",line1:"Synthetic address",city:"London",postalCode,country:"GB",phone:"+44 7700 900123"},
            shippingMethod:quotes[i].body.shippingMethod,expectedTotalPence:quotes[i].body.totalPence,
          }:{}) },
          null,
          cart,
        ),
      ),
    );
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 400).length, 1);
    const held=await stock.findOne(stockFilter);
    if(marketInventory)assert.deepEqual([held.verified,held.reserved,held.dispatched],[1,1,0]);
    else assert.equal(held.stock-(held.reserved||0),0);
    assert.equal(
      await m.connection
        .collection("orders")
        .countDocuments({ idempotencyKey: { $in: orderKeys } }),
      1,
    );
    const placed=await m.connection.collection('orders').findOne({idempotencyKey:{$in:orderKeys}});
    const orderPath=(marketInventory?'admin/markets/GB/orders/':'admin/manage/orders/')+String(placed._id);
    assert.equal((await call(orderPath,'PATCH',{status:'cancelled'},token)).status,200);
    assert.equal((await call(orderPath,'PATCH',{status:'cancelled'},token)).status,200);
    const released=await stock.findOne(stockFilter);
    if(marketInventory) {
      assert.deepEqual([released.verified,released.reserved,released.dispatched],[1,0,0]);
      assert.equal(await m.connection.collection("inventory_events").countDocuments({productId:pid,type:"reservation_released"}),1);
    } else assert.equal(released.stock-(released.reserved||0),1);
    console.log('PASS sandbox cancellation restores stock once, including repeat requests');
    console.log(
      "PASS concurrent checkout on "+(marketInventory?"UK warehouse batches":"older isolated UK stock")+": one last unit allocated once, second order rejected",
    );
  } finally {
    if (pid) {
      await m.connection
        .collection("products")
        .deleteOne({ _id: new m.Types.ObjectId(pid) });
      await m.connection
        .collection("inventory_events")
        .deleteMany({ productId: pid });
      await m.connection.collection("market_stock_lots").deleteMany({productId:pid});
      await m.connection.collection("market_products").deleteMany({productId:pid});
    }
    if (uid) {
      await m.connection.collection("orders").deleteMany({ idempotencyKey: { $in: orderKeys } });
      await m.connection.collection("sessions").deleteMany({ userId: uid });
      await m.connection
        .collection("users")
        .deleteOne({ _id: new m.Types.ObjectId(uid) });
    }
    for (const token of carts)
      await m.connection
        .collection("carts")
        .deleteOne({
          tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
        });
    await m.disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
