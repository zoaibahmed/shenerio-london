const verifiedAuth=require("./verified-auth-helper.cjs");
const assert = require("node:assert/strict"),
  crypto = require("node:crypto");
require("dotenv").config({
  path: require("node:path").resolve(__dirname, "../.env"),
});
const m = require("mongoose");
(async () => {
  if (!process.env.MONGODB_URI?.includes("127.0.0.1"))
    throw Error("Analytics fixtures require isolated local MongoDB");
  await m.connect(process.env.MONGODB_URI, { dbName: "shenario" });
  const email = "analytics-" + crypto.randomUUID() + "@example.invalid",
    password = crypto.randomBytes(20).toString("hex");
  let uid;
  async function request(path, method = "GET", body, token) {
    await verifiedAuth.prepare(path,body);
    const response = await fetch(verifiedAuth.base()+"/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return verifiedAuth.finish(path,{ status: response.status, body: await response.json() });
  }
  try {
    const auth = await request("auth/register", "POST", { email, password }),
      customerToken = auth.body.access_token,
      user = await m.connection.collection("users").findOne({ email });
    uid = String(user._id);
    assert.equal(
      (await request("admin/analytics", "GET", null, customerToken)).status,
      403,
    );
    await m.connection
      .collection("users")
      .updateOne({ _id: user._id }, { $set: { role: "SUPER_ADMIN" } });
    const token=(await request("auth/login","POST",{email,password})).body.access_token;
    assert.ok(token);
    const prior=(await request("admin/analytics?days=30","GET",null,token)).body;
    const date = new Date(Date.now() - 86400000);
    await m.connection.collection("orders").insertMany([
      {
        customerId: uid,
        idempotencyKey: crypto.randomUUID(),
        qaFixture: true,
        paymentStatus: "paid",
        sandbox: false,
        subtotalPence: 10000,
        discountPence: 1000,
        shippingPence: 500,
        totalPence: 9500,
        refundVerified: true,
        refundPence: 1000,
        status: "fulfilled",
        createdAt: date,
        lines: [
          {
            productId: "fixture",
            name: "Synthetic fixture",
            qty: 1,
            pricePence: 10000,
          },
        ],
      },
      {
        customerId: uid,
        idempotencyKey: crypto.randomUUID(),
        qaFixture: true,
        paymentStatus: "sandbox_confirmed",
        sandbox: true,
        totalPence: 1000000,
        subtotalPence: 1000000,
        status: "pending",
        createdAt: date,
        lines: [],
      },
    ]);
    const result = await request("admin/analytics?days=30", "GET", null, token);
    assert.equal(result.status, 200);
    assert.equal(result.body.salesPence, prior.salesPence+8000);
    assert.equal(result.body.paidOrders, prior.paidOrders+1);
    assert.equal(result.body.aovPence, Math.round((prior.salesPence+8000)/(prior.paidOrders+1)));
    assert.equal(result.body.sandboxOrders, prior.sandboxOrders+1);
    assert.equal(result.body.operations.fulfilment, 0);
    assert.equal(result.body.dataset, "isolated-test");
    assert.equal(
      (
        await request(
          "admin/analytics?from=2026-11-28&to=2026-01-01",
          "GET",
          null,
          token,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "admin/analytics?from=2026-02-31&to=2026-03-02",
          "GET",
          null,
          token,
        )
      ).status,
      400,
    );
    const dst = await request(
      "admin/analytics?from=2026-03-29&to=2026-03-29",
      "GET",
      null,
      token,
    );
    assert.equal(dst.body.range.from, "2026-03-29T00:00:00.000Z");
    assert.equal(dst.body.range.to, "2026-03-29T22:59:59.999Z");
    const health = await request("admin/telemetry", "GET", null, token);
    assert.equal(health.status, 200);
    assert.ok(health.body.items.length > 0);
    assert.equal(JSON.stringify(health.body).includes(email), false);
    assert.equal(JSON.stringify(health.body).includes(token), false);
    const { chromium } = require("../../app/node_modules/playwright");
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const context = await browser.newContext({
          viewport: { width: 1440, height: 1000 },
        }),
        page = await context.newPage();
      const root = process.env.QA_FRONTEND_URL || "http://localhost:3000";
      await context.addInitScript(access => sessionStorage.setItem('shenerio-session', access), token);
      await context.route('http://localhost:4000/api/v1/**',async route=>{try{await route.fulfill({response:await route.fetch({url:route.request().url().replace('http://localhost:4000/api/v1',verifiedAuth.base())})});}catch{await route.abort('aborted').catch(()=>{});}});
      await page.goto(root + '/#/admin');
      await page.getByRole('button',{name:'Global administration',exact:true}).click();
      await page.getByRole('button',{name:'Analytics',exact:true}).click();
      await page.locator(".adm-chart svg").first().waitFor();
      const revenue = new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format((prior.salesPence+8000)/100);
      assert.ok(await page.getByText(revenue, { exact: true }).count());
      console.log(
        "PASS paid-fixture chart rendering and backend-derived KPI in isolated QA",
      );
    } finally {
      await browser.close();
    }

    console.log(
      "PASS isolated analytics: verified net sales/refunds, sandbox exclusion, AOV, date validation, permissions and telemetry privacy",
    );
  } finally {
    if (uid) {
      await m.connection.collection("orders").deleteMany({ customerId: uid });
      await m.connection.collection("sessions").deleteMany({ userId: uid });
      await m.connection
        .collection("users")
        .deleteOne({ _id: new m.Types.ObjectId(uid) });
    }
    await m.disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
