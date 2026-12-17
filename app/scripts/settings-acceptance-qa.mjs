import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import AxeBuilder from '@axe-core/playwright';
import { chromium, expect } from 'playwright/test';

const api='http://localhost:4087/api/v1';
const site='http://localhost:3087/#/admin';
const uri='mongodb://127.0.0.1:27139/shenario?replicaSet=settingsqa';
const evidence='../docs/implementation/admin-acceptance/settings';
const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {MongoClient}=require('mongoose').mongo;
assert.equal((await fetch(api+'/health').then(r=>r.json())).isolatedTest,true);
const mongo=await MongoClient.connect(uri);
const db=mongo.db('shenario');
const password='Isolated setup review '+randomUUID();
const stamp=randomUUID().slice(0,8);
const actors=[];
const receipts=[];
const runtime=[];
const accessibility=[];
const covered=[];
await mkdir(evidence,{recursive:true});

async function call(path,{method='GET',body,status=200,token}={}) {
  const reply=await fetch(api+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await reply.json();
  assert.equal(reply.status,status,method+' '+path+' '+String(data.message??''));
  return data;
}
async function provision(name,role,assignments) {
  const email=stamp+'-'+name.toLowerCase().replaceAll(' ','-')+'@example.invalid';
  const item=await db.collection('users').insertOne({name,email,role,staffStatus:'active',password:await require('bcrypt').hash(password,10)});
  actors.push(item.insertedId);
  if(assignments)await db.collection('market_staff').insertOne({_id:item.insertedId,assignments});
  return email;
}
async function authenticate(email) {
  const {challengeId}=await call('/auth/login',{method:'POST',status:201,body:{email,password}});
  const hash=createHash('sha256').update(challengeId).digest('hex');
  let mail='';
  for(let attempt=0;attempt<20&&!mail;attempt++){
    mail=await readFile('../tmp/auth-test-mail/'+hash+'.eml','utf8').catch(()=> '');
    if(!mail)await new Promise(resolve=>setTimeout(resolve,120));
  }
  const code=/Your verification code is: (\d{6})/.exec(mail.replace(/=\r?\n/g,''))[1];
  return (await call('/auth/otp/verify',{method:'POST',status:201,body:{challengeId,code}})).access_token;
}
const ownerEmail=await provision('Settings Review Owner','SUPER_ADMIN');
const technicalEmail=await provision('UK Technical Staff','MARKET_STAFF',{GB:['developer']});
const staffEmail=await provision('UK Order Employee','MARKET_STAFF',{GB:['orders']});
const owner=await authenticate(ownerEmail);
const technical=await authenticate(technicalEmail);
const staff=await authenticate(staffEmail);

const setup='/admin/store-operations/setup/';
const market=code=>'/admin/markets/'+code;
const settings=code=>market(code)+'/settings';
const read=panel=>call(setup+panel,{token:owner});
const write=(panel,body,status=200,token=owner)=>call(setup+panel,{method:'PATCH',body,status,token});
async function expectAxe(page,selector,stage) {
  const result=await new AxeBuilder({page}).include(selector).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  accessibility.push({stage,violations:result.violations.map(v=>({rule:v.id,targets:v.nodes.map(node=>node.target)}))});
}
const browser=await chromium.launch();
const capture=async(page,label)=>page.screenshot({path:evidence+'/'+label+'.png',animations:'disabled',
  mask:[page.locator('input[type=password],input[name=account],input[name=sortCode]')],maskColor:'#ebdfdf'});
async function contextAt(width,token=owner){
  const context=await browser.newContext({viewport:{width,height:width>1000?1000:900},reducedMotion:'reduce'});
  await context.addInitScript(value=>{if(!window.__qaTokenLoaded){window.__qaTokenLoaded=true;if(!sessionStorage.getItem('shenerio-session'))sessionStorage.setItem('shenerio-session',value);}},token);
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror',error=>runtime.push({width,error:error.message}));
  return {page,context};
}
const nav=page=>page.locator('#admin-navigation');
async function find(page,title){
  if(!await nav(page).isVisible())await page.locator('.admin-menu-toggle').click();
  await nav(page).getByRole('textbox',{name:'Find a management page'}).fill(title);
  await nav(page).getByRole('button',{name:title,exact:true}).click();
  await expect(page.getByRole('heading',{level:1,name:title,exact:true})).toBeVisible();
}
async function overview(page){
  if(await page.getByRole('button',{name:'Back to Store Settings',exact:true}).isVisible())await page.getByRole('button',{name:'Back to Store Settings',exact:true}).click();
  else await find(page,'Store Settings');
  await expect(page.getByRole('heading',{name:'Manage the store'})).toBeVisible();
  await expect(page.getByRole('status',{name:''}).filter({hasText:'Checking configuration status'})).toHaveCount(0);
}
async function item(page,label){
  await overview(page);
  await page.locator('.settings-groups').getByRole('button',{name:new RegExp('^'+label,'i')}).click();
  await expect(page.getByRole('heading',{level:1,name:'Store Settings',exact:true})).toHaveCount(0);
  if(['Payment Providers','Couriers','Warehouses and Pickup Addresses','Delivery Rates','Tax Setup'].includes(label)){
    const choose=page.getByRole('heading',{name:'Choose a country'});
    if(await choose.isVisible())await page.getByRole('button',{name:/United Kingdom.*GBP/}).click();
  }
  await expect(page.locator('.adm-workspace-loading')).toHaveCount(0);
  await expect(page.locator('.adm-page-body .adm-loading')).toHaveCount(0);
}
async function modal(page,title){
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  await expect(dialog).toBeVisible();
  assert.ok(await dialog.evaluate(node=>node.getBoundingClientRect().right<=innerWidth+1));
  return dialog;
}
async function close(page){
  await page.keyboard.press('Escape');
  const discard=page.getByRole('button',{name:'Discard changes',exact:true});
  if(await discard.isVisible())await discard.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function clickEdit(page,title){
  await page.getByRole('button',{name:title,exact:true}).click();
  return modal(page,title);
}
async function settingsSweep(page,width){
  await overview(page);
  await capture(page,'overview-'+width);
  const titles=[
    ['Business Details','business'],['United Kingdom Setup','uk'],['Bangladesh Setup','bd'],['Checkout Preferences','checkout'],
    ['Payment Providers','stripe'],['Bank Transfer','bank'],['Cash on Delivery','cod'],['Couriers','couriers'],
    ['Warehouses and Pickup Addresses','warehouses'],['Delivery Rates','delivery'],['Order Emails','email'],
    ['Customer Support Contact','support'],['Notification Preferences','notifications'],['Tax Setup','tax'],
    ['Returns and Refunds Policy','returns-policy'],['Terms and Conditions','terms'],['Privacy Policy','privacy'],
    ['Team Members','team'],['Roles and Permissions','roles'],['Security and MFA','security'],['Technical Integrations','integrations'],['Diagnostics','diagnostics'],
  ];
  const formActions={
    business:'Edit business details',checkout:'Edit checkout preferences',bank:'Edit bank details',
    couriers:'Add courier',warehouses:'Add warehouse',delivery:'Add delivery service',email:'Edit order sender',
    support:'Edit support contact',notifications:'Edit notifications',tax:'Edit tax draft',
    'returns-policy':'Edit draft',terms:'Edit draft',privacy:'Edit draft',team:'Invite staff',
  };
  for(const [label,slug] of titles){
    if(['stripe','couriers','warehouses','delivery','tax'].includes(slug)&&await page.getByRole('combobox',{name:'Admin market'}).inputValue()!=='GB'){
      await page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
    }
    await item(page,label);
    await expect(page.locator('.adm-page-body')).not.toBeEmpty();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),slug+' page overflow at '+width);
    assert.doesNotMatch(await page.locator('.adm-page-body').innerText(),/unable to open workspace|cannot get \/api|development-owner@shenerio\.invalid/i);
    if(width===1440||width===390&&['couriers','delivery','warehouses','stripe'].includes(slug))await capture(page,slug+'-'+width);
    const action=formActions[slug];
    if(action){
      const dialog=await clickEdit(page,action).catch(async error=>{
        await capture(page,'qa-blocked-'+slug+'-'+width);
        const heading=await page.locator('main h1').innerText().catch(()=> '(no heading)');
        const copy=await page.locator('.adm-page-body').innerText().catch(()=> '(no content)');
        throw new Error(slug+' at '+width+' · '+heading+' · '+copy.slice(0,500),{cause:error});
      });
      assert.ok(await dialog.evaluate(node=>node.getBoundingClientRect().bottom<=innerHeight+1),slug+' drawer exceeds viewport');
      if(width===390)await capture(page,slug+'-drawer-'+width);
      await close(page);
    }
    covered.push({width,slug});
  }
  await item(page,'Activity History');
  await expect(page.locator('.adm-sensitive-gate')).toBeVisible();
  await page.getByLabel('Current password').fill(password);
  await page.getByRole('button',{name:'Verify access'}).click();
  await expect(page.locator('.adm-sensitive-gate')).toHaveCount(0);
  covered.push({width,slug:'activity'});
}

try {
  assert.equal((await call(market('GB')+'/diagnostics',{token:technical})).database,'Connected');
  await call(market('BD')+'/diagnostics',{token:technical,status:403});
  await call(market('GB')+'/diagnostics',{token:staff,status:403});
  await write('company',{revision:0,value:{website:'https://example.com'}},403,staff);
  await write('company',{revision:0,value:{website:'https://example.com'}},403);
  const [freshCompany,initialMail]=await Promise.all([read('company'),read('sender')]);
  assert.equal(freshCompany.value.companyNumber,'15736136');
  assert.equal(initialMail.domainVerified,false);
  assert.equal(initialMail.mailConfigured,false);
  await call('/admin/stripe/test/check',{method:'POST',token:owner,status:404});
  await call('/admin/stripe/test',{method:'POST',token:owner,status:400,body:{apiKey:'bad',signingSecret:'bad',password}});
  await call('/admin/stripe/test',{method:'POST',token:owner,status:503,body:{apiKey:'sk_test_'+stamp.repeat(3),signingSecret:'whsec_'+stamp.repeat(3),password}});
  assert.equal((await call('/admin/stripe/live',{token:owner})).checkoutEnabled,false);
  assert.equal(await db.collection('stripe_credentials').countDocuments(),0);

  const warehouse=async(code,postalCode)=>call(market(code)+'/warehouses',{method:'POST',token:owner,status:201,body:{
    name:'QA '+code+' pickup '+stamp,reason:'Local settings rehearsal',active:true,dispatchEnabled:true,returnsEnabled:false,developmentOnly:true,
    addressDetails:{line1:'QA address',line2:'',city:'QA test city',region:'',postalCode},
  }});
  await call(market('GB')+'/warehouses',{method:'POST',token:owner,status:400,body:{name:'Incomplete QA address',active:true,reason:'Test validation',addressDetails:{line1:'QA street',city:'QA town',postalCode:''}}});
  const ukWarehouse=await warehouse('GB','SW1A 1AA');
  await warehouse('BD','1205');

  const policy=(await call(market('GB'),{token:owner})).settings;
  const current=policy?.deliveryPolicy??{couriers:[],services:[],cod:null,freeDelivery:null};
  const courier={id:'qa-'+stamp,name:'QA manual carrier '+stamp,active:false,trackingTemplate:'https://carrier.example/track/{tracking}',email:'dispatch@example.com',serviceType:'Parcel',website:'https://example.com'};
  const saveDelivery=(courier,code='GB',status=200)=>call(settings(code)+'/draft',{method:'PATCH',token:owner,status,body:{
    sandbox:policy?.sandbox??false,policyRevision:policy?.policyRevision??0,reason:'Isolated courier QA',
    deliveryPolicy:{...current,couriers:[...current.couriers,courier]},
  }});
  await saveDelivery({...courier,trackingTemplate:'http://example.com/{tracking}'},'GB',400);
  await saveDelivery({...courier,trackingTemplate:'https://{tracking}.example.com/'},'GB',400);
  await saveDelivery({...courier,apiToken:'ignored'},'GB',400);
  await saveDelivery({...courier,active:true},'GB',403);
  await saveDelivery(courier);
  const savedCourier=(await db.collection('market_settings').findOne({_id:'GB'})).deliveryPolicy.couriers.find(row=>row.id===courier.id);
  assert.equal(savedCourier.email,'dispatch@example.com');
  assert.equal(savedCourier.active,false);
  assert.ok(ukWarehouse.code);

  const {page,context}=await contextAt(1440);
  await page.goto(site);
  await expect(page.getByRole('combobox',{name:'Admin market'})).toBeVisible();
  await overview(page);
  await expectAxe(page,'.settings-workspace','Settings overview');
  const business=await (async()=>{await item(page,'Business Details');return clickEdit(page,'Edit business details')})();
  await capture(page,'business-edit-1440');
  await business.getByLabel('Public store website').fill('http://localhost:8080');
  await business.getByRole('button',{name:'Save changes'}).click();
  await business.getByLabel('Current password').fill(password);
  await business.getByRole('button',{name:'Verify access'}).click();
  await business.getByRole('button',{name:'Back to changes'}).click();
  await business.getByRole('button',{name:'Save changes'}).click();
  await expect(business.getByText('Enter a public HTTPS website address.')).toBeVisible();
  await business.getByLabel('Public store website').fill('https://example.com');
  await business.getByRole('button',{name:'Save changes'}).click();
  await expect(business).toHaveCount(0);
  assert.equal((await read('company')).value.website,'https://example.com/');
  await write('company',{revision:freshCompany.revision,value:{website:'https://example.org'},password},409);
  await page.reload();
  await expect(page.getByText('https://example.com/',{exact:true})).toBeVisible();
  await item(page,'Customer Support Contact');
  const support=await clickEdit(page,'Edit support contact');
  await support.getByLabel('Support email').fill('support@shenerio.invalid');
  await support.getByRole('button',{name:'Save changes'}).click();
  if(await support.getByRole('button',{name:'Verify access'}).isVisible()){
    await support.getByLabel('Current password').fill(password);
    await support.getByRole('button',{name:'Verify access'}).click();
    await support.getByRole('button',{name:'Back to changes'}).click();
    await support.getByRole('button',{name:'Save changes'}).click();
  }
  await expect(support.getByText('Enter a valid business email address.')).toBeVisible();
  await support.getByLabel('Support email').fill('support@example.com');
  await support.getByLabel('Support phone').fill('+44 1234 567890');
  await support.getByLabel('Show approved contacts on the Contact page').check();
  await support.getByRole('button',{name:'Save changes'}).click();
  await expect(support).toHaveCount(0);
  assert.deepEqual(await call('/store-contact'),{email:'support@example.com',phone:'+44 1234 567890'});

  await item(page,'Notification Preferences');
  const notification=await clickEdit(page,'Edit notifications');
  const switchLabel=notification.getByLabel('Order received');
  await switchLabel.check();
  await notification.getByRole('button',{name:'Save changes'}).click();
  await expect(notification).toHaveCount(0);
  assert.ok((await read('notifications')).value.events.includes('placed'));
  const mail=await (async()=>{await item(page,'Order Emails');return clickEdit(page,'Edit order sender')})();
  await expect(mail.getByLabel('Approved sender email')).toHaveValue(initialMail.value.senderEmail);
  await capture(page,'email-edit-1440');
  await expectAxe(page,'[role=dialog]','Order email form');
  await mail.getByLabel('Sender display name').fill('QA order sender');
  await mail.getByLabel('Approved sender email').fill('orders@example.com');
  await mail.getByLabel('Reply-to email').fill('support@example.com');
  await mail.getByRole('button',{name:'Save changes'}).click();
  await expect(mail).toHaveCount(0);
  assert.equal((await read('sender')).value.senderEmail,'orders@example.com');
  assert.equal((await read('sender')).domainVerified,false);

  const checkout=await (async()=>{await item(page,'Checkout Preferences');return clickEdit(page,'Edit checkout preferences')})();
  await capture(page,'checkout-edit-1440');
  const before=await call('/checkout/options?country=GB');
  await checkout.getByLabel('Allow eligible discount codes').setChecked(!before.checkout.discounts);
  await checkout.getByRole('button',{name:'Save changes'}).click();
  await expect(checkout).toHaveCount(0);
  for(const code of ['GB','BD'])assert.equal((await call('/checkout/options?country='+code)).checkout.discounts,!before.checkout.discounts);

  await item(page,'Returns and Refunds Policy');
  const draft=await clickEdit(page,'Edit draft');
  await draft.getByLabel('Return and refund policy draft').fill('Isolated QA wording only · '+stamp);
  await capture(page,'policy-draft-1440');
  await draft.getByRole('button',{name:'Save draft'}).click();
  await expect(draft).toHaveCount(0);
  const publicBefore=await call('/store-policies/returns');
  assert.notEqual(publicBefore.policy?.body,'Isolated QA wording only · '+stamp);
  await page.getByRole('button',{name:'Preview draft'}).click();
  await expect((await modal(page,'Draft preview')).getByText('Isolated QA wording only · '+stamp)).toBeVisible();
  await close(page);
  for(const revision of ['first','second']){
    const beforeSave=await read('returns');
    const text='Isolated '+revision+' publication '+stamp;
    await write('returns',{revision:beforeSave.revision,value:{policyDraft:text}});
    const after=await read('returns');
    await call('/admin/store-policies/returns/publish',{method:'POST',status:201,token:owner,body:{revision:after.revision,reason:'Isolated review test',approvalReference:'QA-'+stamp,password}});
    assert.equal((await call('/store-policies/returns')).policy.body,text);
  }
  const publications=await call('/admin/store-policies/returns',{token:owner});
  assert.ok(publications.history.some(row=>row.body==='Isolated first publication '+stamp));
  await call('/admin/store-policies/returns',{token:staff,status:403});
  await page.reload();
  await expect(page.getByRole('heading',{name:'Previous publications'})).toBeVisible();

  await item(page,'Bank Transfer');
  const bank=await clickEdit(page,(await call(market('GB')+'/bank-transfer',{token:owner})).draft?'Edit bank details':'Add bank details');
  await expect(bank.getByLabel('UK account number')).toHaveValue('');
  await bank.getByLabel('Account holder').fill('Isolated test account');
  await bank.getByLabel('Bank name').fill('Test bank only');
  await bank.getByLabel('UK account number').fill('00001234');
  await bank.getByLabel('UK sort code').fill('00-00-00');
  await bank.getByLabel('Payment reference instructions').fill('Use the order reference in rehearsal.');
  if(await bank.getByLabel('Your current password').isVisible())await bank.getByLabel('Your current password').fill(password);
  await bank.getByRole('button',{name:'Save private draft'}).click();
  await expect(bank).toHaveCount(0);
  await expect(page.getByText('Ending 1234',{exact:true})).toBeVisible();
  const bankResponse=await call(market('GB')+'/bank-transfer',{token:owner});
  assert.equal(bankResponse.liveAvailable,false);
  assert.doesNotMatch(JSON.stringify(bankResponse),/00001234|00-00-00/);
  assert.equal((await db.collection('market_bank_settings').findOne({_id:'GB'})).draft.account.slice(-4),'1234');
  await call(market('GB')+'/bank-transfer',{token:staff,status:403});

  await page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
  await item(page,'Couriers');
  const courierEditor=await clickEdit(page,'Add courier');
  await expect(courierEditor.getByLabel('Owner password')).toHaveCount(0);
  await courierEditor.locator('summary').filter({hasText:'Contact and tracking details'}).click();
  await expect(courierEditor.getByLabel('Business email')).toHaveValue('');
  await capture(page,'courier-add-1440');
  await expectAxe(page,'[role=dialog]','Courier form');
  await courierEditor.getByLabel('Courier name').fill('Browser courier '+stamp);
  await courierEditor.getByRole('button',{name:'Save changes'}).click();
  await expect(courierEditor).toHaveCount(0);
  await page.getByRole('button',{name:'View details for Browser courier '+stamp}).click();
  await (await modal(page,'Browser courier '+stamp)).getByRole('button',{name:'Edit courier'}).click();
  const editCourier=await modal(page,'Edit courier');
  await editCourier.getByLabel('Service type').fill('Domestic parcel');
  await capture(page,'courier-edit-1440');
  await editCourier.getByRole('button',{name:'Save changes'}).click();
  await expect(editCourier).toHaveCount(0);
  await close(page);

  await item(page,'Delivery Rates');
  const delivery=await clickEdit(page,'Add delivery service');
  await delivery.getByLabel('Service name').fill('QA Standard '+stamp);
  await delivery.getByLabel('Delivery charge (GBP)').fill('4.20');
  await delivery.getByLabel('Delivery estimate').fill('Approved test window');
  const courierId=(await db.collection('market_settings').findOne({_id:'GB'})).deliveryPolicy.couriers.find(row=>row.name==='Browser courier '+stamp).id;
  await delivery.locator('select[name=courier]').selectOption(courierId);
  await delivery.locator('select[name=warehouse]').selectOption(ukWarehouse.code);
  await capture(page,'delivery-edit-1440');
  await delivery.getByRole('button',{name:'Save changes'}).click();
  await expect(delivery).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Edit service QA Standard '+stamp,exact:true})).toBeVisible();
  const storedService=(await db.collection('market_settings').findOne({_id:'GB'})).deliveryPolicy.services.find(row=>row.name==='QA Standard '+stamp);
  assert.deepEqual([storedService.rate,storedService.warehouseId,storedService.active],[420,ukWarehouse.code,false]);

  await item(page,'Warehouses and Pickup Addresses');
  const location=await clickEdit(page,'Add warehouse');
  await expect(location.getByLabel('Warehouse name')).toHaveValue('');
  await capture(page,'warehouse-edit-1440');
  await location.getByLabel('Warehouse name').fill('Discard these edits');
  await location.getByRole('button',{name:'Close',exact:true}).click();
  await location.getByRole('button',{name:'Discard changes',exact:true}).click();
  await expect(location).toHaveCount(0);

  await item(page,'Tax Setup');
  const tax=await clickEdit(page,'Edit tax draft');
  await expect(tax.getByLabel('Owner password')).toHaveCount(0);
  await tax.getByLabel('Draft tax rate').fill('19');
  await tax.getByLabel('Draft price treatment').selectOption('inclusive');
  await capture(page,'tax-edit-1440');
  await tax.getByRole('button',{name:'Save changes'}).click();
  await expect(tax).toHaveCount(0);
  assert.equal((await call(market('GB'),{token:owner})).taxDraft.rateBasisPoints,1900);
  assert.equal((await call(market('GB'),{token:owner})).taxInCheckout,false);
  await page.getByRole('button',{name:'Record tax approval'}).click();
  await expect((await modal(page,'Record tax approval')).getByLabel('Owner password')).toHaveValue('');
  await close(page);

  await item(page,'Team Members');
  const invite=await clickEdit(page,'Invite staff');
  await expect(invite.getByLabel('Staff email')).toHaveValue('');
  await capture(page,'team-invite-1440');
  await close(page);
  await item(page,'Roles and Permissions');
  await page.getByRole('textbox',{name:'Search staff'}).fill('UK Order Employee');
  await page.getByRole('button',{name:/View staff UK Order Employee/}).first().click();
  await expect((await modal(page,'UK Order Employee')).getByRole('heading',{name:'Effective access'})).toBeVisible();
  await capture(page,'roles-edit-1440');
  await close(page);
  await item(page,'Security and MFA');
  await page.getByRole('textbox',{name:'Search staff'}).fill('UK Order Employee');
  await page.getByRole('button',{name:/View staff UK Order Employee/}).first().click();
  await expect((await modal(page,'UK Order Employee')).getByLabel('Security action')).toBeVisible();
  await capture(page,'security-edit-1440');
  await close(page);

  await item(page,'Payment Providers');
  await page.getByRole('button',{name:'Configure Stripe'}).click();
  await expect(page.getByText('Payment notifications have not been configured.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Test',exact:true}).click();
  await expect(page.getByRole('button',{name:'Add keys'})).toBeDisabled();
  await page.locator('.stripe-settings summary').filter({hasText:'Payment notifications'}).click();
  await expect(page.locator('.stripe-settings').getByText(/Stripe CLI/)).toBeVisible();
  await expect(page.locator('.stripe-settings').getByText(/localhost:/)).toHaveCount(0);
  await capture(page,'stripe-advanced-1440');
  await context.close();

  for(const width of (process.env.SETTINGS_WIDTHS||'1440,1280,1024,768,390,375').split(',').map(Number)){
    const responsiveOwner=await authenticate(await provision('Settings QA '+width,'SUPER_ADMIN'));
    const view=await contextAt(width,responsiveOwner);
    await view.page.goto(site);
    await expect(view.page.getByRole('combobox',{name:'Admin market'})).toBeVisible();
    await settingsSweep(view.page,width);
    if(width<=390){
      await item(view.page,'Business Details');
      const dialog=await clickEdit(view.page,'Edit business details');
      await capture(view.page,'business-edit-'+width);
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
      await expect(dialog).toHaveCount(0);
    }
    await view.context.close();
  }

  const scoped=await contextAt(390,staff);
  await scoped.page.goto(site);
  await expect(scoped.page.getByRole('combobox',{name:'Admin market'})).toBeVisible();
  await scoped.page.locator('.admin-menu-toggle').click();
  await nav(scoped.page).getByRole('textbox',{name:'Find a management page'}).fill('Store Settings');
  await expect(nav(scoped.page).getByRole('button',{name:'Store Settings',exact:true})).toHaveCount(0);
  await scoped.context.close();
  await call('/auth/logout',{method:'POST',token:owner,status:201});
  await call(setup+'company',{token:owner,status:401});
  const nextOwner=await authenticate(ownerEmail);
  assert.equal((await call(setup+'company',{token:nextOwner})).value.website,'https://example.com/');
  assert.ok(await db.collection('audit_logs').countDocuments({actor:{$in:actors.map(String)}})>=10);
  assert.deepEqual(runtime,[]);
  receipts.push('Owner OTP and fresh verification, scoped diagnostics, unsupported courier API, invalid HTTPS and pickup validation, private Stripe and bank states, settings audit/persistence, published policy history.');
  assert.deepEqual(accessibility.flatMap(row=>row.violations),[]);
  console.log('PASS Settings API, MongoDB persistence and browser QA',covered.length,'route/width checks');
}finally{
  await writeFile('../tmp/settings-acceptance-results.json',JSON.stringify({receipts,covered,accessibility,runtime},null,2));
  await browser.close();
  await mongo.close();
}
