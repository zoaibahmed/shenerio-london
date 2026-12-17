import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash,randomUUID } from 'node:crypto';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium,expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient}=require('mongoose').mongo;
const bcrypt=require('bcrypt');
const api='http://localhost:4080/api/v1', app='http://localhost:3080/#';
const out=fileURLToPath(new URL('../../docs/implementation/phase-2-security',import.meta.url));
await mkdir(out,{recursive:true});
assert.equal((await fetch(api+'/health').then(response=>response.json())).isolatedTest,true);
const mongo=await MongoClient.connect('mongodb://127.0.0.1:27130/shenario?replicaSet=phase2qa');
const db=mongo.db('shenario'), password='Browser QA '+randomUUID();
const browser=await chromium.launch();
const results=[];
async function fixture(name,role,assignments) {
  const email=randomUUID()+'@example.invalid';
  const {insertedId}=await db.collection('users').insertOne({name,email,password:await bcrypt.hash(password,10),role,createdAt:new Date()});
  if(assignments)await db.collection('market_staff').insertOne({_id:insertedId,assignments});
  return {email,id:String(insertedId)};
}
async function request(url,method='GET',data,token) {
  const response=await fetch(api+url,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  assert.ok(response.ok,method+' '+url+' returned '+response.status);
  return response.json();
}
async function message(challenge) {
  const file=createHash('sha256').update(challenge).digest('hex')+'.eml';
  return (await readFile(new URL('../../tmp/auth-test-mail/'+file,import.meta.url),'utf8')).replace(/=\r?\n/g,'').replace(/=3D/g,'=');
}
async function tokenFor(user) {
  const data=await request('/auth/login','POST',{email:user.email,password});
  assert.equal(data.access_token,undefined);
  const code=/Your verification code is: (\d{6})/.exec(await message(data.challengeId))[1];
  return (await request('/auth/otp/verify','POST',{challengeId:data.challengeId,code})).access_token;
}
async function nav(page,label) {
  const link=page.locator('#admin-navigation').getByRole('button',{name:label,exact:true});
  if(!await link.isVisible())await page.getByRole('button',{name:/^Menu/}).click();
  await link.click();
  await expect(page.getByRole('heading',{name:label,level:1,exact:true})).toBeVisible();
}
async function audit(page,width,name) {
  await expect(page.locator('.adm-page-header h1')).toBeVisible();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' '+width+'px page overflow');
  if(width===1440 || width===390) {
    const result=await new AxeBuilder({page}).include('.admin-shell').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    results.push({width,page:name,overflow:false,accessibility:result.violations.map(item=>({rule:item.id,targets:item.nodes.map(node=>node.target)}))});
  } else results.push({width,page:name,overflow:false});
}
try {
  const owner=await fixture('QA store owner','SUPER_ADMIN');
  const gb=await fixture('QA UK operations','MARKET_STAFF',{GB:['operations']});
  const bd=await fixture('QA Bangladesh orders','MARKET_STAFF',{BD:['orders']});
  const gbToken=await tokenFor(gb), bdToken=await tokenFor(bd);

  const interactive=await browser.newContext({viewport:{width:1440,height:1040},reducedMotion:'reduce'});
  const page=await interactive.newPage();
  const interactiveErrors=[];
  page.on('pageerror',error=>interactiveErrors.push(error.message));
  await page.goto(app+'/account');
  await page.getByLabel('Email',{exact:true}).fill(owner.email);
  await page.getByLabel('Password',{exact:true}).fill(password);
  const challenge=page.waitForResponse(response=>response.url()===api+'/auth/login');
  await page.locator('form').getByRole('button',{name:'Sign in',exact:true}).click();
  const envelope=await (await challenge).json();
  assert.equal(envelope.access_token,undefined);
  await expect(page.getByRole('heading',{name:'Verify your email.'})).toBeVisible();
  await page.getByLabel('Verification code').fill(/Your verification code is: (\d{6})/.exec(await message(envelope.challengeId))[1]);
  await page.getByRole('button',{name:'Verify & continue'}).click();
  await expect(page).toHaveURL(/#\/admin$/);
  await expect(page.getByRole('heading',{name:'All markets',level:1,exact:true})).toBeVisible();
  const ownerToken=await page.evaluate(()=>sessionStorage.getItem('shenerio-session'));
  assert.ok(ownerToken);
  await interactive.close();

  for(const width of [1440,1280,1024,768,390,375]) {
    const context=await browser.newContext({viewport:{width,height:width>600?1040:850},reducedMotion:'reduce'});
    await context.addInitScript(token=>sessionStorage.setItem('shenerio-session',token),ownerToken);
    const page=await context.newPage(), errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',response=>{if(response.url().startsWith(api)&&response.status()>=400)errors.push(response.status()+' '+response.url());});
    await page.goto(app+'/admin');
    await expect(page.locator('.market-summary')).toHaveCount(2);
    await audit(page,width,'Owner all markets');
    if(width===1440||width===390)await page.screenshot({path:out+'/owner-all-markets-'+width+'.png', fullPage:true});
    await page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
    await expect(page.getByRole('button',{name:'Receive stock'})).toBeVisible();
    await audit(page,width,'Owner UK dashboard');
    if(width===1440)await page.screenshot({path:out+'/owner-uk-dashboard.png',fullPage:true});
    await page.getByRole('button',{name:'Receive stock'}).click();
    await expect(page.getByRole('heading',{name:'Inventory',level:1})).toBeVisible();
    await audit(page,width,'Inventory');
    if(width===1440||width===390)await page.screenshot({path:out+'/inventory-'+width+'.png',fullPage:true});
    await page.getByRole('button',{name:'Receive stock'}).click();
    await expect(page.getByRole('dialog',{name:'Receive stock'})).toBeVisible();
    if(width===1440)await page.screenshot({path:out+'/receive-stock-drawer.png'});
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await nav(page,'Shipping');
    await expect(page.getByRole('heading',{name:'Shipping setup',exact:true})).toBeVisible();
    await audit(page,width,'Shipping');
    if(width===1440||width===390)await page.screenshot({path:out+'/shipping-'+width+'.png',fullPage:true});
    await nav(page,'Payment methods');
    await expect(page.getByRole('heading',{name:'Payment readiness',exact:true})).toBeVisible();
    await audit(page,width,'Payment methods');
    if(width===1440||width===390)await page.screenshot({path:out+'/payments-'+width+'.png',fullPage:true});
    await nav(page,'Orders');
    await expect(page.getByRole('region',{name:'Orders table'})).toBeVisible();
    await audit(page,width,'Orders');
    if(width===1440) {
      await page.getByRole('button',{name:/^View TEST-GB/}).first().click();
      await expect(page.getByText('Sensitive delivery fixture',{exact:false})).toHaveCount(0);
      await page.getByText('View protected delivery details',{exact:true}).click();
      await expect(page.getByRole('heading',{name:'Verify to view the delivery address'})).toBeVisible();
      await page.getByLabel('Current password',{exact:true}).fill(password);
      await page.getByRole('button',{name:'Verify access',exact:true}).click();
      await expect(page.getByText('Sensitive delivery fixture',{exact:true})).toBeVisible();
      await page.keyboard.press('Escape');
    }
    const global=page.locator('#admin-navigation').getByRole('button',{name:'Global administration',exact:true});
    if(!await global.isVisible())await page.getByRole('button',{name:/^Menu/}).click();
    await global.click();
    await nav(page,'Staff & permissions');
    await expect(page.getByRole('button',{name:'Invite staff',exact:true})).toBeVisible();
    await audit(page,width,'Staff directory');
    if(width===1440||width===390)await page.screenshot({path:out+'/staff-'+width+'.png',fullPage:true});
    if(width===1440){
      await page.getByRole('button',{name:'Invite staff',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Invite staff'});
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Full name').fill('QA invitation review');
      const invitedEmail=randomUUID()+'@example.invalid';
      await dialog.getByLabel('Staff email').fill(invitedEmail);
      await dialog.getByRole('group',{name:'United Kingdom'}).getByRole('checkbox',{name:/Order manager/}).check();
      await page.screenshot({path:out+'/staff-invite-preview.png'});
      await dialog.getByLabel('Your current password').fill(password);
      const response=page.waitForResponse(response=>response.url()===api+'/admin/staff'&&response.request().method()==='POST');
      await dialog.getByRole('button',{name:'Send invitation'}).click();
      const invited=await (await response).json();
      assert.equal(invited.status,'invited');
      await expect(page.getByText('Staff invitation sent.')).toBeVisible();
      assert.match(await message('staff-invitation:'+invited.id),/purpose=staff&token=/);
    }
    assert.deepEqual(errors,[], 'Owner browser errors at '+width+'px');
    await context.close();
  }
  for(const [token,code,country] of [[gbToken,'GB','United Kingdom'],[bdToken,'BD','Bangladesh']]) {
    for(const width of [1440,390]) {
      const context=await browser.newContext({viewport:{width,height:width<500?850:1040},reducedMotion:'reduce'});
      await context.addInitScript(token=>{
        sessionStorage.setItem('shenerio-session',token);
      },token);
      const page=await context.newPage(), errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(app+'/admin');
      const market=page.getByRole('combobox',{name:'Admin market'});
      await expect(market).toBeDisabled();
      await expect(market).toHaveValue(code);
      await expect(market.locator('option')).toHaveCount(1);
      await expect(page.getByRole('heading',{name:country,level:1,exact:true})).toBeVisible();
      await expect(page.getByText('Confirmed revenue',{exact:true})).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Global administration'})).toHaveCount(0);
      await audit(page,width,country+' staff dashboard');
      await page.screenshot({path:out+'/'+code.toLowerCase()+'-staff-dashboard-'+width+'.png',fullPage:true});
      if(code==='GB' && width===1440) {
        await nav(page,'Orders');
        await page.getByRole('button',{name:/^View TEST-GB/}).first().click();
        await page.getByText('View protected delivery details',{exact:true}).click();
        await page.getByLabel('Current password',{exact:true}).fill(password);
        const request=page.waitForResponse(response=>response.url()===api+'/auth/verify-access');
        await page.getByRole('button',{name:'Verify access',exact:true}).click();
        const challenge=await (await request).json();
        assert.ok(challenge.challengeId);
        await expect(page.getByText('Sensitive delivery fixture',{exact:true})).toHaveCount(0);
        const code=/Your verification code is: (\d{6})/.exec(await message(challenge.challengeId))[1];
        await page.getByLabel('Access verification code').fill(code);
        await page.getByRole('button',{name:'Verify access',exact:true}).click();
        await expect(page.getByText('Sensitive delivery fixture',{exact:true})).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByText('Sensitive delivery fixture',{exact:true})).toHaveCount(0);
      }
      assert.deepEqual(errors,[]);
      await context.close();
    }
  }
  assert.deepEqual(interactiveErrors,[]);
  await writeFile(out+'/browser-results.json', JSON.stringify(results,null,2));
  console.log('PASS browser MFA, country defaults, market navigation, scoped orders, sensitive delivery, stock drawer, shipping, payments and staff invitation. Captured '+results.length+' responsive and accessibility checks.');
} finally {
  await browser.close();
  await mongo.close();
}
