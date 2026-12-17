import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash,randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium, expect } from 'playwright/test';

const api='http://localhost:4084/api/v1';
const site='http://localhost:3084/#/admin';
const evidence='../docs/implementation/admin-acceptance/final-review';
assert.equal((await fetch(api+'/health').then(response=>response.json())).isolatedTest,true);
const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient}=require('mongoose').mongo;
const bcrypt=require('bcrypt');
const mongo=await MongoClient.connect('mongodb://127.0.0.1:27131/shenario?replicaSet=phase3qa');
const qaDb=mongo.db('shenario');
const suffix=randomUUID();
const password='Isolated admin verification '+suffix;
const email='final-review-'+suffix+'@example.invalid';
const qaOwner=await qaDb.collection('users').insertOne({name:'Review QA owner',email,password:await bcrypt.hash(password,10),role:'SUPER_ADMIN'});
async function post(path,body){
  const reply=await fetch(api+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal(reply.status,201,path);
  return reply.json();
}
const {challengeId}=await post('/auth/login',{email,password});
const mail=await readFile('../tmp/auth-test-mail/'+createHash('sha256').update(challengeId).digest('hex')+'.eml','utf8');
const code=/Your verification code is: (\d{6})/.exec(mail.replace(/=\r?\n/g,''))[1];
const {access_token:ownerToken}=await post('/auth/otp/verify',{challengeId,code});
await mkdir(evidence,{recursive:true});
const browser=await chromium.launch();
const receipts=[];
const screenshots=[];
const violations=[];
const sizes=(process.env.SHENERIO_REVIEW_WIDTHS||'1440,1280,1024,768,390,375').split(',').map(Number);
const productsOnly=process.env.SHENERIO_REVIEW_MODE==='products';
const visibleNav=page=>page.locator('#admin-navigation');
const pageTitle=label=>label==='Dashboard'?/Dashboard|Owner Home/:label;
const slug=value=>value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'');
async function visit(width,token=ownerToken){
  const context=await browser.newContext({viewport:{width,height:width<=768?870:950},reducedMotion:'reduce'});
  await context.addInitScript(value=>sessionStorage.setItem('shenerio-session',value),token);
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>violations.push({width,error:error.message}));
  await page.goto(site,{waitUntil:'domcontentloaded',timeout:30000});
  await expect(page.getByRole('combobox',{name:'Admin market'})).toBeVisible();
  return {context,page};
}
async function navSearch(page,query){
  const menu=visibleNav(page);
  if(!await menu.isVisible())await page.locator('.admin-menu-toggle').click();
  await menu.getByRole('textbox',{name:'Find a management page'}).fill(query);
  return menu;
}
async function navigate(page,label){
  const menu=await navSearch(page,label);
  await menu.getByRole('button',{name:label,exact:true}).click();
  await expect(page.getByRole('heading',{level:1,name:pageTitle(label),exact:label!=='Dashboard'})).toBeVisible();
  await expect(page.locator('.adm-workspace-loading')).toHaveCount(0);
  await expect(page.locator('.adm-page-body .adm-loading')).toHaveCount(0);
}
async function verify(page){
  const gate=page.locator('.adm-sensitive-gate').first();
  if(!await gate.isVisible())return;
  try{await gate.getByLabel('Current password').fill(password,{timeout:2500});}
  catch(error){if(!await gate.isVisible())return;throw error;}
  const response=page.waitForResponse(reply=>reply.url().endsWith('/auth/verify-access')&&reply.request().method()==='POST');
  await gate.getByRole('button',{name:'Verify access',exact:true}).click();
  assert.equal((await response).status(),201,'Protected workspace verification');
  await expect(gate).toHaveCount(0);
}
async function capture(page,name){
  const file=name+'.png';
  await page.screenshot({path:evidence+'/'+file,animations:'disabled',mask:[page.locator('input[type=password]'),page.locator('.checkout-guest-code')],maskColor:'#eee5e7'});
  screenshots.push(file);
}
async function checkLayout(page,width,place){
  const clipped=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  if(clipped)violations.push({width,place,error:'Page overflow'});
  const body=page.locator('.adm-page-body');
  await expect(body).not.toBeEmpty();
  const text=await body.innerText();
  if(/development-owner@shenerio\.invalid/i.test(text))violations.push({width,place,error:'Development email displayed'});
  if(/operation could not be completed|unable to open workspace|cannot get \/api/i.test(text))violations.push({width,place,error:'API error shown'});
}
async function drawer(page,title){
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  await expect(dialog).toBeVisible();
  return dialog;
}
async function blankConfirmation(dialog){
  await expect(dialog.getByLabel('Reason for change')).toHaveValue('');
  await expect(dialog.getByLabel('Owner password')).toHaveValue('');
  await expect(dialog.locator('form')).toHaveAttribute('autocomplete','off');
  await expect(dialog.getByLabel('Owner password')).toHaveAttribute('autocomplete','off');
}
async function inspectForms(page,width){
  const market=page.getByRole('combobox',{name:'Admin market'});
  await market.selectOption('GB');
  await navigate(page,'Tax Setup');
  await page.getByRole('button',{name:'Edit tax draft'}).click();
  const tax=await drawer(page,'Edit tax draft');
  await expect(tax.getByLabel('Owner password')).toHaveCount(0);
  await capture(page,'tax-drawer-'+width);
  await tax.getByLabel('Adviser notes').fill('Isolated browser changes');
  await page.keyboard.press('Escape');
  await expect(tax.getByRole('heading',{name:'Discard changes?'})).toBeVisible();
  await tax.getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(tax).toHaveCount(0);
  await page.getByRole('button',{name:'Edit tax draft'}).click();
  await expect((await drawer(page,'Edit tax draft')).getByLabel('Adviser notes')).not.toHaveValue('Isolated browser changes');
  await page.keyboard.press('Escape');
  await expect(tax).toHaveCount(0);

  await navigate(page,'Couriers');
  await page.getByRole('button',{name:'Add courier',exact:true}).click();
  const courier=await drawer(page,'Add courier');
  await expect(courier.getByLabel('Owner password')).toHaveCount(0);
  await courier.getByLabel('Enable approved courier').check();
  await expect(courier.getByLabel('Reason for change')).toHaveValue('');
  if(await courier.getByLabel('Owner password').isVisible())await blankConfirmation(courier);
  await capture(page,'courier-drawer-'+width);
  await page.keyboard.press('Escape');
  await courier.getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(page.getByRole('button',{name:'Add courier',exact:true})).toBeFocused();

  await navigate(page,'Warehouses');
  await page.getByRole('button',{name:'Add warehouse',exact:true}).click();
  const warehouse=await drawer(page,'Add warehouse');
  await expect(warehouse.getByLabel('Warehouse name')).toHaveValue('');
  assert.ok(await warehouse.evaluate(node=>node.getBoundingClientRect().bottom<=innerHeight+1));
  await capture(page,'warehouse-drawer-'+width);
  await page.keyboard.press('Escape');

  await navigate(page,'Payment Setup');
  await expect(page.getByRole('heading',{name:'Stripe for UK card payments'})).toBeVisible();
  await expect(page.getByRole('group',{name:'Stripe mode'})).toHaveCount(0);
  await expect(page.getByText(/localhost:\d+/)).toHaveCount(0);
  await page.getByRole('button',{name:'Configure Stripe'}).click();
  await page.getByRole('button',{name:'Test',exact:true}).click();
  await page.locator('.stripe-settings summary').filter({hasText:'Payment notifications'}).click();
  await expect(page.locator('.stripe-settings').getByText(/forward test-mode events through the Stripe CLI/)).toBeVisible();
  await expect(page.locator('.stripe-settings').getByText(/localhost:\d+/)).toHaveCount(0);

  await navigate(page,'Products');
  await page.getByRole('button',{name:'View Lumiclear Target Serum',exact:true}).click();
  await expect(page.getByRole('group',{name:'Product details'})).toBeVisible();
  await capture(page,'product-drawer-'+width);
  await page.getByRole('button',{name:'Price',exact:true}).click();
  await page.getByRole('button',{name:'Edit price',exact:true}).click();
  await expect(page.getByRole('dialog').getByText(/existing orders|future orders/i)).toBeVisible();
  await capture(page,'price-drawer-'+width);
  await page.keyboard.press('Escape');

  await navigate(page,'Team & Access');
  await page.getByRole('button',{name:'Invite staff',exact:true}).click();
  const invite=await drawer(page,'Invite staff');
  await expect(invite.getByLabel('Staff email')).toHaveValue('');
  await expect(invite.getByLabel('Your current password')).toHaveValue('');
  await capture(page,'team-invite-'+width);
  await page.keyboard.press('Escape');
  await page.getByRole('textbox',{name:'Search staff'}).fill('bd-orders');
  const person=page.getByRole('button',{name:/View staff.*bd-orders/i}).first();
  await person.click();
  await page.getByRole('button',{name:'Roles & Country Access',exact:true}).click();
  await expect(page.getByText('Manage returns',{exact:true})).toBeVisible();
  await capture(page,'team-permissions-'+width);
  await page.keyboard.press('Escape');
}
async function inspectSharedProductForms(page,width){
  await page.getByRole('combobox',{name:'Admin market'}).selectOption('all');
  await navigate(page,'Products');
  await page.getByRole('button',{name:'Add product',exact:true}).click();
  await expect(page.getByLabel('Product name')).toHaveValue('');
  await capture(page,'add-product-'+width);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('textbox',{name:'Search products'}).fill('Lumiclear Target Serum');
  await page.getByRole('listitem').filter({hasText:'Lumiclear Target Serum'}).getByRole('button',{name:'Edit details'}).click();
  await expect(page.getByLabel('Product name')).toHaveValue('Lumiclear Target Serum');
  await capture(page,'edit-product-'+width);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
}
try {
  for(const width of sizes){
    const {context,page}=await visit(width);
    try{
      const market=page.getByRole('combobox',{name:'Admin market'});
      assert.deepEqual(await market.locator('option').evaluateAll(options=>options.map(option=>option.value)),['all','GB','BD']);
      const visitedShared=new Set();
      for(const code of ['all','GB','BD']){
        await market.selectOption(code);
        const nav=await navSearch(page,' ');
        const labels=await nav.locator('.adm-group-pages button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label')));
        await nav.getByRole('textbox',{name:'Find a management page'}).fill('');
        for(const label of productsOnly?labels.filter(item=>item==='Products'):labels){
          if(label==='Cash on delivery'&&code!=='BD')continue;
          if(visitedShared.has(label)&&label!=='Products')continue;
          await navigate(page,label);
          await verify(page);
          await checkLayout(page,width,label);
          const shared=await page.locator('.adm-breadcrumb').innerText()==='Shared across markets';
          if(shared)visitedShared.add(label);
          await expect(market).toHaveValue(code);
          receipts.push({width,scope:shared?'shared':code,page:label});
          if(width===1440)await capture(page,(shared?'shared':code)+'-'+slug(label));
        }
      }
      if(productsOnly&&width===1440)await inspectSharedProductForms(page,width);
      if(!productsOnly&&(width===1440||width===390))await inspectForms(page,width);
    }finally{await context.close();}
  }
  assert.deepEqual(violations,[]);
  console.log('PASS',receipts.length,'Admin page visits across',sizes.join(', '));
}finally{
  const run=sizes.join('-')+(productsOnly?'-products':'');
  await writeFile('../tmp/final-admin-browser-results-'+run+'.json',JSON.stringify({receipts,screenshots,violations},null,2));
  await browser.close();
  await qaDb.collection('sessions').deleteMany({userId:String(qaOwner.insertedId)});
  await qaDb.collection('users').deleteOne({_id:qaOwner.insertedId});
  await mongo.close();
}
