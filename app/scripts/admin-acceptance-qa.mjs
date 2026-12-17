import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium,expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const fixture=JSON.parse(await readFile(new URL('../../tmp/phase3-browser-fixture.json',import.meta.url),'utf8'));
const api='http://localhost:4084/api/v1', url='http://localhost:3084/#';
assert.equal((await fetch(api+'/health').then(response=>response.json())).isolatedTest,true);
const path=folder=>fileURLToPath(new URL('../../docs/implementation/admin-acceptance/'+folder,import.meta.url));
for(const folder of ['after/','responsive/'])await mkdir(path(folder),{recursive:true});
const globalPages=['Dashboard','Analytics','Products','Inventory','Orders','Returns & refunds','Customers','Contact enquiries','Live chat','Customer media','Reviews','Before & After','Promotions','Newsletter','Announcements','Editorial content','Shipping','Shipments & tracking','Business information','Payment methods','Taxes & currency','Checkout settings','Notifications','Policies','Staff & permissions','Security','Audit logs'];
const marketPages=['Dashboard','Analytics','Launch readiness','Orders','Payments','Returns & refunds','Products','Market pricing','Inventory','Warehouses','Courier management','Shipping','Shipments & tracking','Customers','Contact enquiries','Promotions','Market configuration','Payment methods','Taxes & currency'];
const responsive=['Dashboard','Orders','Payments','Warehouses','Courier management','Shipments & tracking','Returns & refunds','Launch readiness','Analytics'];
const slug=value=>value.toLowerCase().replace(/[^a-z0-9]+/g,'-');
const browser=await chromium.launch(), failures=[], checked=[];

async function navigation(page) {
  const nav=page.locator('#admin-navigation');
  if(!await nav.isVisible())await page.locator('.admin-menu-toggle').click();
  return nav;
}
async function go(page,name,scope) {
  const nav=await navigation(page);
  await nav.getByRole('textbox',{name:'Find a management page'}).fill(name);
  await nav.getByRole('button',{name,exact:true}).click();
  const heading=name==='Dashboard'&&scope!=='global'?({GB:'United Kingdom',BD:'Bangladesh',all:'All markets'})[scope]:name;
  await expect(page.getByRole('heading',{level:1,name:heading,exact:true})).toBeVisible();
  const body=page.locator('.adm-page-body');
  await expect(body.locator('.adm-workspace-loading, .adm-loading')).toHaveCount(0,{timeout:12000});
  const gate=page.locator('.adm-sensitive-gate');
  if(await gate.isVisible()) {
    await gate.getByLabel('Current password').fill(fixture.ownerPassword);
    await gate.getByRole('button',{name:'Verify access',exact:false}).click();
    await expect(gate).toHaveCount(0);
  }
}
async function capture(scope,width,views) {
  const context=await browser.newContext({viewport:{width,height:width<700?844:960},reducedMotion:'reduce'});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await context.addInitScript(token=>sessionStorage.setItem('shenerio-session',token),fixture.ownerToken);
  await page.goto(url+'/admin');
  await expect(page.getByRole('combobox',{name:'Admin market'})).toBeVisible();
  if(scope==='global')await (await navigation(page)).getByRole('button',{name:'Global administration',exact:true}).click();
  else await page.getByRole('combobox',{name:'Admin market'}).selectOption(scope);
  try {
    for(const name of views) {
      try {
        await go(page,name,scope);
        await page.waitForLoadState('networkidle',{timeout:5000}).catch(()=>{});
        const body=page.locator('.adm-page-body');
        await expect(body.locator('.adm-workspace-loading, .adm-loading')).toHaveCount(0,{timeout:12000});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'horizontal page overflow');
        await page.screenshot({path:path(width===1440?'after/':'responsive/')+scope+'-'+slug(name)+(width===1440?'':'-'+width)+'.png'});
        if(width!==1440&&['Analytics','Warehouses','Shipments & tracking'].includes(name)){
          const axe=await new AxeBuilder({page}).include('.admin-shell main').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
          assert.deepEqual(axe.violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)})),[]);
        }
        checked.push({scope,name,width});
      }catch(error){failures.push({scope,name,width,error:error.message.split('\n')[0]});}
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
}

try {
  await Promise.all([capture('global',1440,globalPages),capture('GB',1440,marketPages),capture('BD',1440,marketPages),capture('all',1440,['Dashboard','Launch readiness'])]);
  await Promise.all([capture('GB',768,responsive),capture('BD',390,responsive)]);
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  try {
    const page=await context.newPage();await page.goto(url+'/order-tracking');
    await page.getByLabel('Order reference',{exact:true}).fill(fixture.guest.reference);
    await page.getByLabel('Private access code',{exact:true}).fill(fixture.guest.accessCode);
    await page.getByRole('button',{name:'Find order'}).click();
    await page.getByText('Tracking history',{exact:true}).click();
    const timeline=page.locator('.order-tracking-events');
    await expect(timeline.getByText('Handed to courier',{exact:true})).toBeVisible();
    await expect(timeline.getByText('Delivery attempted',{exact:true})).toBeVisible();
    await expect(timeline.getByText('Recorded carrier sorting centre',{exact:true})).toBeVisible();
    await expect(timeline.getByText('In transit',{exact:true})).toHaveCount(0);
    await page.screenshot({path:path('responsive/')+'customer-order-tracking-390.png'});
    checked.push({scope:'customer',name:'Order tracking',width:390});
  }finally{await context.close();}
}finally{
  await writeFile(new URL('../../tmp/admin-acceptance-browser-results.json',import.meta.url),JSON.stringify({checked,failures},null,2));
  await browser.close();
}
console.log(JSON.stringify({viewsChecked:checked.length, failures},null,2));
assert.deepEqual(failures,[]);
