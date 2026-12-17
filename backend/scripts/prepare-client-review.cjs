const mongoose=require('mongoose');
const {importProducts}=require('./import-products.cjs');
const {assertClientReviewConfiguration,clientReviewDatabase}=require('../dist/client-review.js');
const {MarketService}=require('../dist/commerce/market.service.js');

async function prepare() {
  if(process.env.SHENERIO_CLIENT_REVIEW!=='true')throw new Error('Select the dedicated client-review environment.');
  assertClientReviewConfiguration(process.env);
  await mongoose.connect(process.env.MONGODB_URI,{dbName:clientReviewDatabase,serverSelectionTimeoutMS:5000});
  const db=mongoose.connection;
  const forbidden=['orders','order_returns','market_stock_lots','market_warehouses','stripe_credentials','market_bank_settings'];
  const content=await Promise.all(forbidden.map(name=>db.collection(name).countDocuments({},{limit:1})));
  const fixtures=await db.collection('users').countDocuments({email:/(?:@example\.invalid|@shenerio\.invalid)$/i},{limit:1});
  if(content.some(Boolean)||fixtures)throw new Error('The review database already contains order, stock, warehouse, payment or fixture records. Use a clean dedicated database.');
  await importProducts(db);
  await new MarketService(db).initialize('approved-catalogue-import');
  console.log('Client review catalogue prepared with approved opening allocations and zero operational records.');
}
prepare().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>mongoose.disconnect());
