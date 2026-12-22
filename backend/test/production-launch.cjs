const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync, rmdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { MongoClient } = require('mongoose').mongo;
const Stripe = require('stripe');
const { assertProductionConfiguration, assertProductionRelease } = require('../dist/production-configuration');
const { browserSessionMiddleware, issueBrowserSession } = require('../dist/auth/browser-session');
const { StripeSettings } = require('../dist/commerce/stripe-settings.service');
const { OrderNotifications } = require('../dist/commerce/order-notifications.service');

async function run() {
  const uri = process.env.MONGODB_URI;
  assert.match(uri ?? '', /^mongodb:\/\/127\.0\.0\.1:/);
  assert.equal(process.env.QA_DATASET, 'true');
  const origin = 'https://store.shenerio-fixture.com';
  const release = 'test-release-001';
  Object.assign(process.env, {
    NODE_ENV:'production', FRONTEND_ORIGIN:origin, API_PUBLIC_URL:origin, STOREFRONT_URL:origin, STRIPE_STOREFRONT_URL:origin,
    SHENERIO_COOKIE_SESSIONS:'true', STRIPE_LOOPBACK_HTTPS_PROXY:'true', SHENERIO_RELEASE_ID:release,
    SHENERIO_DATABASE_NAME:'shenerio_production', OTP_MAIL_TRANSPORT:'smtp',
    JWT_SECRET:randomBytes(32).toString('hex'), OTP_SECRET:randomBytes(32).toString('hex'),
    GUEST_ORDER_SECRET:randomBytes(32).toString('hex'), STRIPE_SETTINGS_ENCRYPTION_KEY:randomBytes(32).toString('hex'),
    QA_DATASET:'false', ENABLE_SANDBOX_CHECKOUT:'false', SHENERIO_CLIENT_REVIEW:'false',
    LOCAL_OWNER_PASSWORD_LOGIN:'false', STRIPE_TEST_CHECKOUT_ENABLED:'false', ORDER_MAIL_TEST_CAPTURE:'false',
    STRIPE_LIVE_CHECKOUT_APPROVED:'true', STRIPE_APPROVED_LIVE_ACCOUNT_ID:'acct_SHENERIOFixture',
    ORDER_MAIL_ENABLED:'true', ORDER_MAIL_FROM:'orders@shenerio-fixture.com', ORDER_MAIL_DOMAIN_VERIFIED:'true',
    SMTP_HOST:'mail.shenerio-fixture.com', SMTP_USER:'isolated', SMTP_APP_PASSWORD:'unused', SMTP_PORT:'587', SMTP_SECURE:'false',
  });
  const config = {...process.env, MONGODB_URI:'mongodb+srv://atlas.shenerio-fixture.com/shenerio_production'};
  assert.doesNotThrow(() => assertProductionConfiguration(config));
  const directory=mkdtempSync(join(tmpdir(),'shenerio-release-test-'));
  const marker=join(directory,'RELEASE_ID');
  try{
    assert.throws(()=>assertProductionRelease(config,marker),/versioned release artifact/);
    writeFileSync(marker,release+'\n');
    assert.doesNotThrow(()=>assertProductionRelease(config,marker));
    assert.throws(()=>assertProductionRelease({...config,SHENERIO_RELEASE_ID:'test-release-002'},marker),/match the deployed artifact/);
  }finally{
    rmSync(marker,{force:true});
    rmdirSync(directory);
  }
  for (const override of [
    {FRONTEND_ORIGIN:'http://localhost:3000'}, {API_PUBLIC_URL:'https://other.shenerio-fixture.com'},
    {QA_DATASET:'true'}, {STRIPE_TEST_CHECKOUT_ENABLED:'true'}, {LOCAL_OWNER_PASSWORD_LOGIN:'true'},
    {SHENERIO_COOKIE_SESSIONS:'false'}, {OTP_SECRET:config.JWT_SECRET}, {SHENERIO_RELEASE_ID:''},
    {MONGODB_URI:config.MONGODB_URI+'?tls=false'}, {MONGODB_URI:config.MONGODB_URI+'?tls=false&tls=true'},
    {MONGODB_URI:uri}, {MONGODB_URI:'mongodb+srv://fixture-password@[broken'},
  ]) {
    assert.throws(() => assertProductionConfiguration({...config,...override}), error=>!error.message.includes('fixture-password'));
  }

  const opaqueToken = randomBytes(32).toString('hex');
  let cookie;
  issueBrowserSession({cookie:(name,token,options)=>{cookie={name,token,options};}}, opaqueToken, 60);
  assert.deepEqual(cookie.options,{path:'/',httpOnly:true,secure:true,sameSite:'lax',maxAge:60000});
  function request(overrides={}, headers={}) {
    const req={path:'/api/v1/auth/logout',method:'POST',secure:true,socket:{remoteAddress:'127.0.0.1'},
      headers:{authorization:'Bearer ignore-this',...headers},get:key=>headers[key],...overrides};
    let status;
    browserSessionMiddleware(req,{setHeader:()=>{},status:value=>{status=value;return {json:()=>{}};}},()=>{status=200;});
    return {status,authorization:req.headers.authorization};
  }
  assert.equal(request({secure:false},{origin}).status,403);
  assert.equal(request({socket:{remoteAddress:'192.0.2.1'}},{origin}).status,403);
  assert.equal(request({},{origin:'https://another-site.invalid'}).status,403);
  assert.equal(request({method:'GET'}).authorization,undefined);
  assert.equal(request({},{origin,cookie:cookie.name+'='+opaqueToken}).authorization,'Bearer '+opaqueToken);
  assert.deepEqual(request({path:'/api/v1/payment-events/GB/stripe'}),{status:200,authorization:undefined});
  assert.equal(request({path:'/api/v1/payment-events-other'}).status,403);

  const mongo = await MongoClient.connect(uri);
  const db = mongo.db('production_launch_probe_'+randomUUID().slice(0,8));
  const connection={
    collection:name=>db.collection(name), startSession:()=>mongo.startSession(),
    transaction:async action=>{
      const session=mongo.startSession();
      try{return await session.withTransaction(()=>action(session));}
      finally{await session.endSession();}
    },
  };
  try {
    const service=new StripeSettings(connection);
    let accountId='acct_OtherMerchantFixture';
    let providerEvent;
    let eventsReadable=true;
    service.client=()=>({accounts:{retrieveCurrent:async()=>({
      id:accountId,country:'GB',charges_enabled:true,payouts_enabled:true,details_submitted:true,
    })},events:{retrieve:async()=>{
      if(!eventsReadable)throw new Stripe.errors.StripePermissionError({});
      return providerEvent;
    }}});
    const apiKey='sk_live_fixture_'+randomBytes(12).toString('hex');
    const signing='whsec_fixture_'+randomBytes(12).toString('hex');
    const publishable='pk_live_fixture_'+randomBytes(12).toString('hex');
    const saved=await service.save('live',apiKey,signing,'owner-fixture',publishable);
    const stored=await db.collection('stripe_credentials').findOne({_id:'live'});
    assert.ok([apiKey,signing,publishable].every(key=>!JSON.stringify(stored).includes(key)&&!JSON.stringify(saved).includes(key)));
    await assert.rejects(service.checkAccount('live','owner-fixture'),{status:403});
    assert.equal((await service.status('live')).accountBound,false);
    accountId=process.env.STRIPE_APPROVED_LIVE_ACCOUNT_ID;
    const body=Buffer.from(JSON.stringify({id:'evt_launch_fixture',type:'account.updated',livemode:true,created:Math.floor(Date.now()/1000),data:{object:{}}}));
    const signature=Stripe.webhooks.generateTestHeaderString({payload:body.toString(),secret:signing});
    await assert.rejects(service.verifySetup('live',body,signature),{status:401});
    await service.checkAccount('live','owner-fixture');
    await assert.rejects(service.verifySetup('live',body,signature),{status:401});
    await assert.rejects(service.confirmAccount('owner-fixture','wrong1'),{status:409});
    await service.confirmAccount('owner-fixture',accountId.slice(-6));
    await assert.rejects(service.verifySetup('live',body,'invalid'),{status:401});
    providerEvent={...JSON.parse(body),account:'acct_OtherMerchantFixture'};
    await assert.rejects(service.verifySetup('live',body,signature),{status:401});
    eventsReadable=false;
    await assert.rejects(service.verifySetup('live',body,signature),{status:403});
    assert.equal((await service.status('live')).webhookVerifiedAt,undefined);
    eventsReadable=true;
    providerEvent=JSON.parse(body);
    await service.verifySetup('live',body,signature);
    assert.equal((await service.status('live')).canEnable,true);
    assert.equal(await service.liveAvailable(),false);
    await service.changeConnection('live','enable','owner-fixture');
    assert.equal(await service.liveAvailable(),true);
    process.env.SHENERIO_RELEASE_ID='test-release-002';
    assert.equal(await service.liveAvailable(),true,'a new release keeps card payments on');
    process.env.STRIPE_LIVE_CHECKOUT_APPROVED='false';
    assert.equal(await service.liveAvailable(),false,'the server switch closes card payments');
    process.env.STRIPE_LIVE_CHECKOUT_APPROVED='true';
    // The account check is renewed on the server, so checkout does not close after seven days.
    await db.collection('stripe_credentials').updateOne({_id:'live'},{$set:{'account.checkedAt':new Date(Date.now()-8*86400000)}});
    assert.equal(await service.liveAvailable(),false);
    await service.refreshLiveAccount();
    assert.equal(await service.liveAvailable(),true);
    await service.changeConnection('live','pause','owner-fixture');
    assert.equal(await service.liveAvailable(),false);
    await service.changeConnection('live','enable','owner-fixture');
    await service.save('live',apiKey,signing,'owner-fixture',publishable);
    assert.equal(await service.liveAvailable(),false,'new keys need a new check');

    const mail=new OrderNotifications(connection,{get:async()=>({value:{senderEmail:process.env.ORDER_MAIL_FROM,events:[]}})},{});
    let code;
    mail.transport={sendMail:async message=>{
      code=message.text.match(/\d{6}$/)[0]; return {accepted:[message.to]};
    }};
    await mail.sendLaunchCheck({sub:'owner-fixture',email:'reviewer@example.invalid'});
    await assert.rejects(mail.sendLaunchCheck({sub:'owner-fixture',email:'reviewer@example.invalid'}),{status:409});
    const challenge=await db.collection('launch_mail_verification').findOne({_id:'GB'});
    assert.equal(challenge.code,undefined);
    assert.match(challenge.codeHash,/^[a-f0-9]{64}$/);
    await assert.rejects(mail.verifyLaunchCheck('other-owner',code),{status:400});
    const wrong=code==='123456'?'123457':'123456';
    await assert.rejects(mail.verifyLaunchCheck('owner-fixture',wrong),{status:400});
    assert.equal((await mail.setupStatus()).launchDeliveryVerifiedAt,undefined);
    await mail.verifyLaunchCheck('owner-fixture',code);
    assert.ok((await mail.setupStatus()).launchDeliveryVerifiedAt instanceof Date);
    await assert.rejects(mail.verifyLaunchCheck('owner-fixture',code),{status:400});
    process.env.ORDER_MAIL_FROM='other@shenerio-fixture.com';
    assert.equal((await mail.setupStatus()).launchDeliveryVerifiedAt,undefined,'a different sender must be checked again');

    console.log('PASS production configuration, cookie protections, merchant binding, account confirmation, pause, key rotation, and owner inbox verification. Stripe account and email transport were stubbed.');
  } finally {
    await db.dropDatabase();
    await mongo.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
