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
    password = crypto.randomBytes(20).toString("hex"),
    ids = [];
  let uid;
  const call = async (path, method = "GET", body, token, extra = {}) => {
    await verifiedAuth.prepare(path,body);
    const r = await fetch(verifiedAuth.base()+"/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...extra,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return verifiedAuth.finish(path,{ status: r.status, body: await r.json() });
  };
  try {
    const auth = await call("auth/register", "POST", { email, password });
    const token = auth.body.access_token;
    const user = await m.connection.collection("users").findOne({ email });
    uid = String(user._id);
    const ownerEmail = 'owner-' + email;
    const owner = await m.connection.collection('users').insertOne({email:ownerEmail, role:'SUPER_ADMIN', password:await require('bcrypt').hash(password,12), name:'Synthetic support owner'});
    ids.push(['users',String(owner.insertedId)]);
    const staff = (await call('auth/login','POST',{email:ownerEmail,password})).body.access_token;
    assert.ok(staff);
    assert.equal((await call('auth/verify-access','POST',{password},staff)).status,201);
    let r = await call("contact", "POST", {
      name: "Synthetic QA",
      email,
      message: "Synthetic test - delete",
    });
    assert.equal(r.body.status, "received");
    ids.push(["enquiries", r.body.receiptId]);
    r = await call("newsletter", "POST", { email, consent: true });
    assert.equal(r.body.status, "subscribed");
    await call("newsletter/unsubscribe", "POST", {
      token: r.body.unsubscribeToken,
    });
    assert.equal(
      (await m.connection.collection("subscribers").findOne({ email })).status,
      "unsubscribed",
    );
    r = await call("chat", "POST", {
      name: "QA",
      contact: email,
      country: "UK",
      message: "Synthetic test",
    });
    ids.push(["conversations", r.body.id]);
    const chat = r.body;
    assert.equal((await call("chat/" + chat.id)).status, 401);
    await call(
      "admin/chat/" + chat.id + "/messages",
      "POST",
      { message: "Synthetic staff reply" },
      staff,
    );
    r = await call("chat/" + chat.id, "GET", null, null, {
      "x-conversation-token": chat.token,
    });
    assert.equal(r.body.messages.length, 2);
    r = await call(
      "admin/manage/media",
      "POST",
      { name: "Synthetic content test", status: "approved" },
      staff,
    );
    assert.equal(r.status, 400);
    r = await call(
      "admin/manage/media",
      "POST",
      { name: "Synthetic content test", status: "draft" },
      staff,
    );
    const mid = String(r.body.insertedId);
    ids.push(["media", mid]);
    assert.equal(
      (await call("content/media")).body.items.some((i) => i._id === mid),
      false,
    );
    await call(
      "users/me",
      "PATCH",
      {
        name: "QA updated",
        addresses: [
          {
            name: "Test",
            line1: "Synthetic",
            city: "Test",
            postcode: "TEST",
            country: "UK",
          },
        ],
      },
      token,
    );
    assert.equal(
      (await call("users/me", "GET", null, token)).body.addresses.length,
      1,
    );
    await call("auth/password-reset/request", "POST", { email });
    const resetToken = await require('./reset-mail-helper.cjs').resetToken(m.connection, email);
    const newPassword = crypto.randomBytes(20).toString("hex");
    assert.equal(
      (
        await call("auth/password-reset/confirm", "POST", {
          token: resetToken,
          password: newPassword,
        })
      ).body.status,
      "password_updated",
    );
    assert.equal((await call("users/me", "GET", null, token)).status, 401);
    assert.equal(
      (await call("auth/login", "POST", { email, password: newPassword }))
        .status,
      201,
    );
    console.log(
      "PASS contact persistence, newsletter consent/unsubscribe, private chat and staff reply, moderation safeguards, addresses, password reset and session invalidation",
    );
  } finally {
    for (const [c, id] of ids)
      if (m.Types.ObjectId.isValid(id))
        await m.connection
          .collection(c)
          .deleteOne({ _id: new m.Types.ObjectId(id) });
    if (uid) {
      await m.connection
        .collection("users")
        .deleteOne({ _id: new m.Types.ObjectId(uid) });
      for (const c of ["sessions", "password_resets"])
        await m.connection.collection(c).deleteMany({ userId: uid });
      await m.connection.collection("audit_logs").deleteMany({ actor: uid });
    }
    await m.connection.collection("subscribers").deleteMany({ email });
    await m.connection.collection("mail_outbox").deleteMany({ to: email });
    await m.disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
