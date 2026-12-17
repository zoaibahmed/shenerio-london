const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const mongoose=require('mongoose');
const Stripe=require('stripe');
const {StripeSettings}=require('../dist/commerce/stripe-settings.service.js');

async function run(){
  const health=await fetch('http://localhost:4087/api/v1/health').then(response=>response.json());
  assert.equal(health.isolatedTest,true);
  const connection=await mongoose.createConnection('mongodb://127.0.0.1:27139/settings_stripe_qa?replicaSet=settingsqa').asPromise();
  const nonce=randomBytes(12).toString('hex');
  const key='sk_test_'+nonce, rotation='rk_test_'+nonce, publicKey='pk_test_'+nonce, signing='whsec_'+nonce;
  const store=new StripeSettings(connection);
  const credentials=connection.collection('stripe_credentials');
  const actor='isolated-stripe-setup-check';
  try {
    process.env.NODE_ENV='development';
    process.env.SHENERIO_CLIENT_REVIEW='false';
    process.env.STRIPE_SETTINGS_ENCRYPTION_KEY='';
    assert.equal((await store.status('test')).storageReady,false);
    await assert.rejects(store.save('test',key,signing,actor,publicKey),{status:503});
    assert.equal(await credentials.countDocuments(),0);
    process.env.STRIPE_SETTINGS_ENCRYPTION_KEY=randomBytes(32).toString('hex');
    await assert.rejects(store.save('test',key,signing,actor,'pk_live_'+nonce),{status:400});
    await assert.rejects(store.save('live','sk_live_'+nonce,signing,actor),{status:403});
    const saved=await store.save('test',key,signing,actor,publicKey);
    const row=await credentials.findOne({_id:'test'});
    for(const secret of [key,publicKey,signing])assert.ok(!JSON.stringify([row,saved]).includes(secret));
    assert.notEqual(row.apiKey.iv,row.signingSecret.iv);
    assert.notEqual(row.publishableKey.iv,row.apiKey.iv);
    assert.equal(saved.account,undefined);
    assert.equal(saved.webhookVerifiedAt,undefined);
    await assert.rejects(store.checkAccount('test',actor),error=>error.getStatus()===422&&error.getResponse().code==='STRIPE_KEY_REJECTED');
    assert.ok(await connection.collection('audit_logs').findOne({action:'stripe_connection_verification_failed',actor}));
    assert.equal((await store.status('test')).account,undefined);

    const event=Buffer.from(JSON.stringify({id:'evt_qa_'+nonce,livemode:false,type:'checkout.session.completed',data:{object:{}}}));
    const signature=(secret)=>Stripe.webhooks.generateTestHeaderString({payload:event.toString(),secret});
    await assert.rejects(store.verifySetup('test',event,signature(signing+'other')),{status:401});
    await store.verifySetup('test',event,signature(signing));
    assert.ok((await store.status('test')).webhookVerifiedAt);
    const rotated=await store.save('test',rotation,signing+'rotate',actor);
    assert.equal(rotated.publishableSaved,true);
    assert.equal(rotated.webhookVerifiedAt,undefined);
    const revoked=await store.changeConnection('test','disconnect',actor);
    assert.equal(revoked.saved,false);
    assert.equal(revoked.publishableSaved,false);
    assert.ok(revoked.revokedAt);
    await assert.rejects(store.checkAccount('test',actor),{status:503});
    assert.equal(await store.liveAvailable(),false);
    console.log('PASS missing encryption, incompatible and rejected credentials, encrypted storage, signed test events, rotation, revocation, and live checkout lockout');
  }finally{
    await credentials.deleteOne({_id:'test'});
    await connection.close();
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
