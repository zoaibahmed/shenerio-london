const assert=require('node:assert/strict');
const {createHash,randomUUID}=require('node:crypto');
const {readFile,writeFile}=require('node:fs/promises');
const {resolve}=require('node:path');
const {MongoClient}=require('mongoose').mongo;
const bcrypt=require('bcrypt');
const {assertClientReviewConfiguration}=require('../dist/client-review.js');

const qa='http://localhost:4084/api/v1';
const review='http://localhost:4085/api/v1';
const root=resolve(__dirname,'../../tmp');
const uri='mongodb://127.0.0.1:27131/shenario?replicaSet=phase3qa';
async function request(base,path,{token,body,method='GET',status=200}={}) {
  const response=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    ...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json();
  assert.equal(response.status,status,method+' '+path+(response.status===status?'':' '+result.message));
  return result;
}
async function run() {
  assert.equal((await request(qa,'/health')).isolatedTest,true);
  const reviewHealth=await request(review,'/health');
  assert.equal(reviewHealth.isolatedTest,false);
  assert.equal(reviewHealth.clientReview,true);
  const baseConfig={SHENERIO_CLIENT_REVIEW:'true',NODE_ENV:'development',MONGODB_URI:uri.replace('/shenario?','/shenerio_client_review?')};
  assert.doesNotThrow(()=>assertClientReviewConfiguration(baseConfig));
  for(const [key,value] of [['QA_DATASET','true'],['LOCAL_OWNER_PASSWORD_LOGIN','true'],['STRIPE_LIVE_CHECKOUT_APPROVED','true'],['OTP_MAIL_TRANSPORT','isolated-test'],['MONGODB_URI',uri]]){
    assert.throws(()=>assertClientReviewConfiguration({...baseConfig,[key]:value}));
  }
  const mongo=await MongoClient.connect(uri);
  const db=mongo.db('shenario');
  const clean=mongo.db('shenerio_client_review');
  const approvedCollection=clean.collection('market_products');
  const marketSettings=db.collection('market_settings');
  const initial=await marketSettings.findOne({_id:'GB'});
  assert.ok(initial?.deliveryPolicy);
  const marker=randomUUID();
  const ownerEmail='final-config-'+marker+'@example.invalid';
  const password='Isolated settings QA '+marker;
  const ownerRecord=await db.collection('users').insertOne({name:'Settings QA owner',email:ownerEmail,password:await bcrypt.hash(password,10),role:'SUPER_ADMIN'});
  const testActors=[ownerRecord.insertedId];
  async function signIn(email) {
    const {challengeId}=await request(qa,'/auth/login',{body:{email,password},method:'POST',status:201});
    const mail=await readFile(resolve(root,'auth-test-mail',createHash('sha256').update(challengeId).digest('hex')+'.eml'),'utf8');
    const code=/Your verification code is: (\d{6})/.exec(mail.replace(/=\r?\n/g,''))[1];
    return (await request(qa,'/auth/otp/verify',{body:{challengeId,code},method:'POST',status:201})).access_token;
  }
  async function staff(market,role) {
    const email=market.toLowerCase()+'-'+role+'-'+marker+'@example.invalid';
    const {insertedId}=await db.collection('users').insertOne({name:'Review QA staff',email,password:await bcrypt.hash(password,10),role:'MARKET_STAFF',staffStatus:'active'});
    testActors.push(insertedId);
    await db.collection('market_staff').insertOne({_id:insertedId,assignments:{[market]:[role]}});
    return signIn(email);
  }
  const courier={id:'qa-review-'+marker.slice(0,8),name:'Isolated courier QA',trackingTemplate:'',active:false,contact:'QA office'};
  const settings='/admin/markets/GB/settings';
  const approval='/admin/markets/GB/tax/approve';
  let safeRevision=initial.policyRevision;
  try {
    const ownerToken=await signIn(ownerEmail);
    const fixture={ukOrders:await staff('GB','orders'),bdFinance:await staff('BD','finance'),bdOrders:await staff('BD','orders')};
    const emptyCollections=['orders','users','sessions','market_stock_lots','market_warehouses','stripe_credentials','order_returns'];
    for(const name of emptyCollections)assert.equal(await clean.collection(name).countDocuments({}),0,name);
    for(const code of ['GB','BD']){
      const items=(await request(review,'/products?country='+code)).items;
      assert.equal(items.length,2);
      assert.deepEqual(items.map(item=>item.pricePence).sort(),code==='GB'?[2490,2990]:[null,null]);
      assert.ok(items.every(item=>item.stock===0));
      const options=await request(review,'/checkout/options?country='+code);
      assert.equal(options.liveCardAvailable,false);
      assert.equal((await approvedCollection.find({marketCode:code}).toArray()).reduce((sum,row)=>sum+row.planned,0),4000);
    }
    await request(review,'/admin/markets',{status:401});
    const owner=await request(qa,'/users/me',{token:ownerToken});
    const update={sandbox:initial.sandbox,policyRevision:safeRevision,reason:'Isolated tax approval QA',ownerPassword:password,
      taxDraft:{rateBasisPoints:1700,treatment:'inclusive',notes:'Isolated tax QA rate'}};
    await request(qa,settings,{token:fixture.ukOrders,body:update,method:'PATCH',status:403});
    await request(qa,settings,{token:ownerToken,body:{...update,reason:owner.email},method:'PATCH',status:400});
    await request(qa,settings,{token:ownerToken,body:update,method:'PATCH'});
    ++safeRevision;
    const storedDraft=await marketSettings.findOne({_id:'GB'});
    assert.equal(storedDraft.taxDraft.rateBasisPoints,1700);
    assert.deepEqual(storedDraft.taxApproval,initial.taxApproval);
    const payload={reference:'Isolated adviser rehearsal '+marker,policyRevision:safeRevision,ownerPassword:password};
    await request(qa,approval,{token:fixture.bdFinance,body:payload,method:'POST',status:403});
    await request(qa,approval,{token:ownerToken,body:{...payload,policyRevision:safeRevision-1},method:'POST',status:409});
    await request(qa,approval,{token:ownerToken,body:payload,method:'POST',status:201});
    ++safeRevision;
    await request(qa,settings,{token:ownerToken,body:{...update,policyRevision:safeRevision,taxDraft:{...update.taxDraft, rateBasisPoints:1900}},method:'PATCH'});
    ++safeRevision;
    const confirmed=await marketSettings.findOne({_id:'GB'});
    assert.deepEqual([confirmed.taxApproval.rateBasisPoints,confirmed.taxDraft.rateBasisPoints],[1700,1900]);
    const view=await request(qa,'/admin/markets/GB',{token:ownerToken});
    assert.equal(view.taxInCheckout,false);
    await request(qa,settings,{token:ownerToken,body:{sandbox:initial.sandbox,policyRevision:safeRevision,reason:'Isolated courier QA',ownerPassword:password,
      deliveryPolicy:{...confirmed.deliveryPolicy,couriers:[...confirmed.deliveryPolicy.couriers,courier]}},method:'PATCH'});
    ++safeRevision;
    assert.equal((await marketSettings.findOne({_id:'GB'})).deliveryPolicy.couriers.find(row=>row.id===courier.id).active,false);
    const orderStaff=await request(qa,'/users/me',{token:fixture.bdOrders});
    const access=await request(qa,'/admin/staff?q='+encodeURIComponent(orderStaff.email)+'&page=1',{token:ownerToken});
    assert.ok(access.items.some(item=>item.assignments.BD.includes('orders')&&item.lastSignedInAt));
    assert.ok(access.roleGrants.orders.includes('orders.dispatch'));
    assert.ok(!access.roleGrants.orders.includes('refund.approve'));
    await request(qa,'/admin/staff?q=owner&page=1',{token:fixture.ukOrders,status:403});
    await writeFile(resolve(root,'final-client-review-api-results.json'),JSON.stringify({review:reviewHealth,zeroCollections:emptyCollections,
      catalogue:{GB:[2490,2990],BD:[null,null],onHand:0,plannedPerCountry:4000},
      tax:{approvedAndPreservedAcrossDraftEdits:true,staleWriteDenied:true,usedAtCheckout:false},courier:{saved:true,enabled:false},staff:{actualLastSignIn:true,roleGrantsVerified:true}},null,2));
    console.log('PASS clean client catalogue, review start-up guards, isolated tax approval, courier persistence and protected staff directory');
  }finally{
    if(safeRevision!==initial.policyRevision){
      const patch={$set:{deliveryPolicy:initial.deliveryPolicy},$inc:{policyRevision:1},$unset:{}};
      for(const key of ['taxDraft','taxApproval']){
        if(initial[key]===undefined)patch.$unset[key]='';
        else patch.$set[key]=initial[key];
      }
      await marketSettings.updateOne({_id:'GB',policyRevision:safeRevision},patch);
    }
    await db.collection('sessions').deleteMany({userId:{$in:testActors.map(String)}});
    await db.collection('market_staff').deleteMany({_id:{$in:testActors}});
    await db.collection('users').deleteMany({_id:{$in:testActors}});
    await mongo.close();
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
