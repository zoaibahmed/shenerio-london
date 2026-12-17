const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const helper = require('./verified-auth-helper.cjs');
const base = process.env.QA_API_URL || 'http://localhost:4001/api/v1';
async function call(path, body, token) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}
(async () => {
  assert.ok(process.env.MONGODB_URI?.startsWith('mongodb://127.0.0.1'));
  assert.equal((await call('/health')).body.isolatedTest, true);
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection, ids = [], password = crypto.randomBytes(20).toString('hex');
  try {
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'CUSTOMER', 'CUSTOMER_SUPPORT']) {
      const email = 'login-policy-' + crypto.randomUUID() + '@example.invalid';
      const inserted = await db.collection('users').insertOne({ email, password: await bcrypt.hash(password, 12), role, name: 'Synthetic login QA', createdAt: new Date() });
      const userId = String(inserted.insertedId); ids.push(userId);
      assert.equal((await call('/auth/login', { email, password: 'incorrect password' })).status, 401);
      assert.equal((await call('/auth/login', { email, password, role: 'SUPER_ADMIN' })).status, 400);
      const login = await call('/auth/login', { email, password });
      assert.equal(login.status, 201);
      assert.ok(login.body.challengeId); assert.equal(login.body.access_token,undefined);
      assert.equal(await db.collection('sessions').countDocuments({userId}),0);
      const otp = await helper.finish('auth/login', login);
      const token = otp.body.access_token;
      assert.ok(token);
      const record = await db.collection('sessions').findOne({userId});
      assert.equal(record.authenticationMethod,'email_otp');
      assert.equal(record.otpVerified,true);
      assert.equal(record.roleAtIssue,role);
      assert.notEqual(record.token,token);
      assert.equal((await call('/users/me',null,token)).body.role,role);
      assert.equal((await call('/admin/overview',null,token)).status,role==='SUPER_ADMIN'?200:403);
      await call('/auth/logout',{},token);
      assert.equal((await call('/users/me',null,token)).status,401);
    }
    console.log('PASS mandatory email OTP for owner, administrator, support and customer accounts; password denial, verified sessions, scoped dashboard and logout');
  } finally {
    for (const userId of ids) {
      for (const collection of ['sessions', 'otp_challenges']) await db.collection(collection).deleteMany({ userId });
      await db.collection('users').deleteOne({ _id: new mongoose.Types.ObjectId(userId) });
    }
    await mongoose.disconnect();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
