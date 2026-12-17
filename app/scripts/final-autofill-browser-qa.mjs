import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join,relative,resolve,sep } from 'node:path';
import { chromium,expect } from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';

const host='http://localhost:4084/api/v1';
assert.equal((await fetch(host+'/health').then(response=>response.json())).isolatedTest,true);
const fixture=JSON.parse(await readFile('../tmp/stage3-browser-fixture.json','utf8'));
const temporary=await realpath(resolve('../tmp'));
const checks=[];

async function navigation(page,label){
  const side=page.locator('#admin-navigation');
  await side.getByRole('textbox',{name:'Find a management page'}).fill(label);
  await side.getByRole('button',{name:label,exact:true}).click();
  await expect(page.getByRole('heading',{name:label,level:1,exact:true})).toBeVisible();
}

for(const enabled of [true,false]){
  const profile=await mkdtemp(join(temporary,'final-autofill-'));
  const chromeDefault=join(profile,'Default');
  await mkdir(chromeDefault);
  await writeFile(join(chromeDefault,'Preferences'),JSON.stringify({
    credentials_enable_service:enabled,
    profile:{password_manager_enabled:enabled},
    autofill:{profile_enabled:enabled},
  }));
  const context=await chromium.launchPersistentContext(profile,{viewport:{width:1440,height:920}});
  try{
    for(const [staff,token] of [[false,fixture.owner],[true,fixture.ukOrders]]){
      const page=await context.newPage();
      await page.addInitScript(session=>sessionStorage.setItem('shenerio-session',session),token);
      await page.goto('http://localhost:3084/#/admin',{waitUntil:'domcontentloaded'});
      await expect(page.getByRole('combobox',{name:'Admin market'})).toBeVisible();
      if(!staff)await page.getByRole('combobox',{name:'Admin market'}).selectOption('GB');
      await navigation(page,'Couriers');
      if(staff){
        await expect(page.getByRole('button',{name:'Add courier',exact:true})).toHaveCount(0);
      }else{
        for(const [view,label] of [['Couriers','Add courier'],['Tax Setup','Edit tax draft']]){
          await navigation(page,view);
          await page.getByRole('button',{name:label,exact:true}).click();
          const form=page.getByRole('dialog',{name:label,exact:true});
          await expect(form.getByLabel('Owner password')).toHaveCount(0);
          if(view==='Couriers'){
            await form.getByLabel('Enable approved courier').check();
            await expect(form.getByLabel('Reason for change')).toHaveValue('');
            await expect(form.getByLabel('Owner password')).toHaveValue('');
            await form.getByLabel('Owner password').focus();
            await expect(form.getByLabel('Owner password')).toHaveValue('');
          }
          if(enabled){
            const findings=await new AxeBuilder({page}).include('.final-edit-drawer').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
            assert.deepEqual(findings.violations.map(item=>({id:item.id,nodes:item.nodes.map(node=>node.target)})),[]);
          }
          await page.keyboard.press('Escape');
          if(view==='Couriers')await form.getByRole('button',{name:'Discard changes',exact:true}).click();
          await expect(form).toHaveCount(0);
        }
      }
      checks.push({profileAutofillEnabled:enabled,role:staff?'UK order staff':'owner',passed:true});
      await page.close();
    }
  }finally{
    await context.close();
    const target=await realpath(profile);
    const part=relative(temporary,target);
    assert.ok(part.startsWith('final-autofill-')&&!part.includes(sep));
    await rm(target,{recursive:true,force:true});
  }
}
await writeFile('../tmp/final-autofill-results.json',JSON.stringify(checks,null,2));
console.log('PASS fresh Chromium profiles with autofill preferences enabled and disabled, empty protected fields and UK staff edit denial');
