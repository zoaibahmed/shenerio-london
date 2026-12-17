import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateDelivery} from '../src/lib/checkout.ts';
const valid={email:'person@example.com',name:'Customer',line1:'A delivery address',line2:'',city:'London',postalCode:'SW1A 1AA',country:'GB',phone:''};
test('checkout requires complete contact and delivery details',()=>{const errors=validateDelivery({...valid,email:'',name:' ',line1:'',city:'',postalCode:'',country:''});assert.deepEqual(Object.keys(errors),['email','name','line1','city','postalCode','country']);});
test('optional address line and phone do not block checkout',()=>{assert.deepEqual(validateDelivery(valid),{});});
test('UK and Bangladesh use their own postal formats',()=>{assert.deepEqual(validateDelivery({...valid,country:'BD',postalCode:'1200'}),{});assert.ok(validateDelivery({...valid,country:'BD'}).postalCode);assert.ok(validateDelivery({...valid,postalCode:'1200'}).postalCode);assert.ok(validateDelivery({...valid,postalCode:''}).postalCode);});
test('checkout validates email and field bounds without inventing postal restrictions',()=>{assert.ok(validateDelivery({...valid,email:'bad@'}).email);assert.ok(validateDelivery({...valid,line1:'a'.repeat(201)}).line1);assert.deepEqual(validateDelivery({...valid,country:'KR',postalCode:'04524'}),{});assert.deepEqual(validateDelivery({...valid,country:'CA',postalCode:'K1A 0B1'}),{});});
