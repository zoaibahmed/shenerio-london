// Fills the empty live database with the store set-up from the test database: products, prices, delivery, policies,
// business details and the owner's sign-in. Orders, customers, stock counts, discount codes and Stripe keys are left behind.
// Usage: node --env-file=/etc/shenerio/production.env scripts/prepare-live-store.cjs
const { MongoClient } = require('mongoose').mongo;

const copied = ['market_products', 'market_settings', 'market_warehouses', 'commerce_settings', 'store_policies', 'store_policy_history', 'return_policies', 'editorial_content'];

const without = (row, ...keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

// Uploaded pictures are saved with the full site address, so they follow the store to a new domain.
const moveUploads = (value, website) => typeof value === 'string' ? value.replace(/^https?:\/\/[^/]+(?=\/api\/v1\/uploads\/)/, website)
  : Array.isArray(value) ? value.map(item => moveUploads(item, website))
    : value && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, moveUploads(item, website)])) : value;

async function prepareLiveStore(client, { from = 'shenerio_staging', to = 'shenerio_production', website }) {
  const source = client.db(from), target = client.db(to);
  for (const name of ['users', 'products', 'orders', 'stripe_credentials'])
    if (await target.collection(name).findOne({}, { projection: { _id: 1 } })) throw new Error('The live database already has records. Nothing was changed.');
  const owners = (await source.collection('users').find({ role: 'SUPER_ADMIN' }).toArray()).filter(row => !/\.(?:invalid|test|example|local)$/i.test(row.email));
  const products = await source.collection('products').find({ deletedAt: { $exists: false } }).toArray();
  if (!owners.length || !products.length) throw new Error('The test database has no owner or no products. Nothing was changed.');
  const rows = { users: owners, products: products.map(row => ({ ...without(row, 'stockByLocation', 'marketReservationVersion'), stock: 0, reserved: 0 })) };
  for (const name of copied) rows[name] = await source.collection(name).find().toArray();
  rows.market_settings = rows.market_settings.map(row => ({ ...row, sandbox: false }));
  rows.market_warehouses = rows.market_warehouses.filter(row => row.developmentOnly !== true).map(row => without(row, 'reservationVersion'));
  rows.commerce_settings = rows.commerce_settings.map(row => row._id === 'operations-business' && website ? { ...row, value: { ...row.value, website } }
    : row._id === 'operations-notifications' ? { ...row, value: { ...row.value, senderEmail: '' } } : row);
  const filled = Object.entries(website ? moveUploads(rows, website) : rows).filter(([, list]) => list.length);
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      for (const [name, list] of filled) await target.collection(name).insertMany(list, { session });
    });
  } finally { await session.endSession(); }
  return Object.fromEntries(filled.map(([name, list]) => [name, list.length]));
}
module.exports = { prepareLiveStore };

if (require.main === module) (async () => {
  const { assertProductionConfiguration } = require('../dist/production-configuration.js');
  if (process.env.NODE_ENV !== 'production') throw new Error('Run this with the live settings file.');
  assertProductionConfiguration(process.env);
  const client = await MongoClient.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 });
  try { console.log('Live store prepared.', await prepareLiveStore(client, { website: process.env.STOREFRONT_URL })); }
  finally { await client.close(); }
})().catch(error => {
  console.error('Live store was not prepared: ' + (error.code || /mongodb/i.test(error.message) ? 'check that this database user can read the test database and write to shenerio_production.' : error.message));
  process.exitCode = 1;
});
