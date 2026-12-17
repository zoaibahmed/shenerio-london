const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { MongoClient } = require('mongoose').mongo;
const bcrypt = require('bcrypt');
const local = 'http://127.0.0.1:4082/api/v1';
const normal = 'http://localhost:4080/api/v1';
const mongoUri = 'mongodb://127.0.0.1:27130/shenario?replicaSet=phase2qa';

async function api(base, route, { body, token, headers } = {}) {
  const response = await fetch(base + route, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}
(async () => {
  for (const base of [local, normal]) assert.equal((await api(base, '/health')).body.isolatedTest, true);
  const client = await MongoClient.connect(mongoUri);
  const db = client.db('shenario');
  const email = 'development-owner@shenerio.invalid';
  const otherEmail = 'local-login-qa-' + randomUUID() + '@example.invalid';
  const password = 'Isolated QA ' + randomUUID();
  const ids = [];
  try {
    assert.equal(await db.collection('users').countDocuments({ email }), 0, 'The isolated test must not replace an existing development owner.');
    const encrypted = await bcrypt.hash(password, 10);
    for (const address of [email, otherEmail]) ids.push((await db.collection('users').insertOne({ email: address, password: encrypted, role: 'SUPER_ADMIN' })).insertedId);
    assert.equal((await api(local, '/auth/login', { body: { email, password: 'wrong password' } })).status, 401);
    const login = await api(local, '/auth/login', { body: { email, password } });
    assert.equal(login.status, 201);
    assert.ok(login.body.access_token);
    assert.equal(login.body.challengeId, undefined);
    const token = login.body.access_token;
    assert.equal((await api(local, '/users/me', { token })).status, 200);
    assert.equal((await api(local, '/admin/markets', { token })).status, 200);
    assert.equal((await api(normal, '/users/me', { token })).status, 401);
    assert.equal((await api(local, '/users/me', { token, headers: { 'X-Forwarded-For': '198.51.100.1' } })).status, 401);
    assert.equal((await api(local, '/auth/logout', { token, body: {} })).status, 201);
    assert.equal((await api(local, '/users/me', { token })).status, 401);
    const other = await api(local, '/auth/login', { body: { email: otherEmail, password } });
    assert.ok(other.body.challengeId);
    assert.equal(other.body.access_token, undefined);
    const proxied = await api(local, '/auth/login', { headers: { 'X-Forwarded-For': '198.51.100.1' }, body: { email, password } });
    assert.ok(proxied.body.challengeId);
    assert.equal(proxied.body.access_token, undefined);
    console.log('PASS local development owner sign-in, protected access, logout, isolation from the regular API, and MFA for other owners and forwarded requests.');
  } finally {
    const userIds = ids.map(id => String(id));
    await db.collection('sessions').deleteMany({ userId: { $in: userIds } });
    await db.collection('otp_challenges').deleteMany({ userId: { $in: userIds } });
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await client.close();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
