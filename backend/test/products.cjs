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
  let id;
  const call = async (path, method = "GET", body, token) => {
    await verifiedAuth.prepare(path,body);
    const r = await fetch(verifiedAuth.base()+"/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return verifiedAuth.finish(path,{ status: r.status, body: await r.json() });
  };
  try {
    await call("auth/register", "POST", { email, password });
    await m.connection
      .collection("users")
      .updateOne({ email }, { $set: { role: "SUPER_ADMIN" } });
    const token = (await call("auth/login","POST",{email,password})).body.access_token;
    assert.ok(token);
    let result = await call(
      "admin/products",
      "POST",
      {
        name: "Synthetic QA - not for sale",
        sku: crypto.randomUUID(),
        slug: "qa-" + crypto.randomUUID(),
        pricePence: 100,
        status: "draft",
      },
      token,
    );
    assert.equal(result.status, 201);
    id = result.body._id;
    assert.equal((await call("products/" + id)).status, 404);
    assert.equal(
      (
        await call(
          "admin/products/" + id + "/stock",
          "POST",
          { delta: 3 },
          token,
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await call(
          "admin/products/" + id + "/stock",
          "POST",
          { delta: -4 },
          token,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          "admin/products/" + id,
          "PATCH",
          { status: "published" },
          token,
        )
      ).status,
      200,
    );
    assert.equal((await call("products/" + id)).status, 200);
    console.log(
      "PASS product creation, publication, MongoDB stock transactions and negative-stock prevention",
    );
  } finally {
    if (id) {
      await m.connection
        .collection("products")
        .deleteOne({ _id: new m.Types.ObjectId(id) });
      await m.connection
        .collection("inventory_events")
        .deleteMany({ productId: id });
    }
    const user = await m.connection.collection("users").findOne({ email });
    if (user) {
      await m.connection
        .collection("sessions")
        .deleteMany({ userId: String(user._id) });
      await m.connection.collection("users").deleteOne({ _id: user._id });
    }
    await m.disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
