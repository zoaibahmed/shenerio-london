// Creates (or updates) the owner account that signs in without an emailed code. The email comes from OWNER_PASSWORD_ONLY_EMAIL.
// Usage: node --env-file=/etc/shenerio/production.env scripts/set-password-only-admin.cjs 'BCRYPT_HASH'
const { MongoClient } = require('mongoose').mongo;

async function setPasswordOnlyAdmin(db, email, hash) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '')) throw new Error('Set OWNER_PASSWORD_ONLY_EMAIL first.');
  if (!/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(hash ?? '')) throw new Error('Give the bcrypt password hash in single quotes.');
  const users = db.collection('users'), key = email.trim().toLowerCase(), user = await users.findOne({ email: key });
  if (user && user.role !== 'SUPER_ADMIN') throw new Error('That email already belongs to a customer or staff account. Nothing was changed.');
  if (user) await users.updateOne({ _id: user._id }, { $set: { password: hash }, $inc: { accessRevision: 1 } });
  else await users.insertOne({ email: key, name: 'Store admin', role: 'SUPER_ADMIN', password: hash, createdAt: new Date() });
  return user ? 'updated' : 'created';
}
module.exports = { setPasswordOnlyAdmin };

if (require.main === module) (async () => {
  if (process.env.NODE_ENV !== 'production') throw new Error('Run this with the live settings file.');
  const client = await MongoClient.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 });
  try { console.log('Admin account ' + await setPasswordOnlyAdmin(client.db('shenerio_production'), process.env.OWNER_PASSWORD_ONLY_EMAIL, process.argv[2]) + '.'); }
  finally { await client.close(); }
})().catch(error => {
  console.error('Admin account was not changed: ' + (error.code || /mongodb/i.test(error.message) ? 'check the database connection.' : error.message));
  process.exitCode = 1;
});
