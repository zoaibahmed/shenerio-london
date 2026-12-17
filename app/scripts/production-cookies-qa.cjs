const assert=require('node:assert/strict');
const { createHash, randomUUID }=require('node:crypto');
const { readFile }=require('node:fs/promises');
const {resolve}=require('node:path');
const {chromium,expect}=require('playwright/test');
const {MongoClient}=require('../../backend/node_modules/mongoose').mongo;
const bcrypt=require('../../backend/node_modules/bcrypt');

const site='https://localhost:3446';
const mongoUri='mongodb://127.0.0.1:27219/shenario?replicaSet=launchqa';
const pages=['Dashboard','Products','Orders','Payment Transactions','Returns & Refunds','Payment Setup','Website Content','Store Settings','Team & Access'];
async function verify(browser){
  const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:960},reducedMotion:'reduce'});
  const health=await context.request.get(site+'/api/v1/health');
  assert.ok(health.ok());
  assert.deepEqual(await health.json(),{status:'ok',database:'connected',isolatedTest:true,clientReview:false});
  assert.equal(health.headers()['strict-transport-security'],'max-age=31536000');
  assert.equal((await context.request.get(site+'/assets/qa-missing-image.webp')).status(),404);
  assert.equal((await context.request.get(site+'/api/docs')).status(),404);
  const filtered=await context.request.post(site+'/api/v1/auth/login',{headers:{origin:'https://external.invalid'},data:{}});
  assert.equal(filtered.status(),403);
  const fakeBearer=await context.request.get(site+'/api/v1/users/me',{headers:{authorization:'Bearer '+randomUUID()}});
  assert.equal(fakeBearer.status(),401);
  const mongo=await MongoClient.connect(mongoUri);
  const email='owner-'+randomUUID()+'@example.invalid';
  const password=randomUUID()+' isolated acceptance';
  const db=mongo.db();
  const user=await db.collection('users').insertOne({name:'Launch Owner Fixture',email,role:'SUPER_ADMIN',staffStatus:'active',
    password:await bcrypt.hash(password,10)});
  const page=await context.newPage();
  const runtime=[];
  page.on('pageerror',error=>runtime.push(error.message));
  try {
    await page.goto(site+'/#/account');
    await page.getByRole('textbox',{name:'Email',exact:true}).fill(email);
    await page.locator('input[name=password]').fill(password);
    const login=page.waitForResponse(r=>r.url().endsWith('/auth/login')&&r.request().method()==='POST');
    await page.locator('form').getByRole('button',{name:'Sign in',exact:true}).click();
    const challenge=await (await login).json();
    assert.ok(challenge.challengeId&&!challenge.access_token);
    const file=resolve(__dirname,'../../tmp/auth-test-mail',createHash('sha256').update(challenge.challengeId).digest('hex')+'.eml');
    const code=(await readFile(file,'utf8')).replace(/=\r?\n/g,'').match(/Your verification code is: (\d{6})/)[1];
    await page.getByLabel('Verification code',{exact:true}).fill(code);
    const verified=page.waitForResponse(r=>r.url().endsWith('/auth/otp/verify')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Verify & continue'}).click();
    const verifiedResponse=await verified;
    const verifiedBody=await verifiedResponse.json();
    assert.ok(verifiedBody.signed_in&&!verifiedBody.access_token);
    assert.equal((await verifiedResponse.allHeaders())['cache-control'],'no-store');
    await page.goto(site+'/#/admin');
    await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
    const cookie=(await context.cookies()).find(item=>item.name==='__Host-shenerio-session');
    assert.ok(cookie?.secure&&cookie?.httpOnly&&cookie?.sameSite==='Lax'&&cookie?.path==='/');
    assert.ok(!await page.evaluate(()=>document.cookie.includes('__Host-shenerio-session')));
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('shenerio-session')),'browser-session');
    const profile=await context.request.get(site+'/api/v1/users/me');
    assert.equal(profile.status(),200);
    assert.equal(profile.headers()['cache-control'],'private, no-store');
    const tabs=new Set();
    const navigation=page.locator('#admin-navigation');
    async function navigate(label){
      const toggle=page.locator('.admin-menu-toggle');
      if(await toggle.isVisible()&&!await navigation.isVisible())await toggle.click();
      await navigation.getByRole('button',{name:label,exact:true}).click();
      await expect(page.locator('main h1')).toHaveText(label);
    }
    for(const label of pages){await navigate(label);tabs.add(label);}
    for(const width of [768,390]){
      const next=await context.newPage();
      next.on('pageerror',error=>runtime.push(error.message));
      await next.setViewportSize({width,height:900});
      await next.goto(site+'/#/admin');
      await expect(next.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
      assert.equal(await next.evaluate(()=>sessionStorage.getItem('shenerio-session')),'browser-session');
      assert.ok(await next.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await next.close();
    }
    await navigate('Store Settings');
    await page.getByRole('button',{name:/see launch readiness/i}).click();
    await expect(page.getByText('Checkout readiness',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Record launch approval'})).toHaveCount(0);
    const policy=await context.request.get(site+'/api/v1/admin/markets/GB/launch-readiness');
    assert.equal((await policy.json()).launchControl.enabled,false);
    assert.equal((await context.request.post(site+'/api/v1/admin/markets/GB/launch-control',{headers:{origin:site},data:{action:'approve'}})).status(),403);
    await page.getByRole('button',{name:'Sign out',exact:true}).click();
    await expect.poll(async()=> (await context.cookies()).some(item=>item.name==='__Host-shenerio-session')).toBe(false);
    await context.addCookies([cookie]);
    assert.equal((await context.request.get(site+'/api/v1/users/me')).status(),401);
    assert.deepEqual(runtime,[]);
    console.log('PASS Chromium over Caddy HTTPS, email-code login in isolated capture, nine Admin pages, 768 and 390px, Store Readiness, wrong-origin blocking, cookie isolation, and logout revocation.');
  }finally{
    await db.collection('sessions').deleteMany({userId:String(user.insertedId)});
    await db.collection('users').deleteOne({_id:user.insertedId});
    await mongo.close();
  }
}
async function run(){
  const browser=await chromium.launch();
  try{await verify(browser);}
  finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});

