import {Injectable,BadRequestException} from '@nestjs/common';
import {InjectConnection} from '@nestjs/mongoose';
import {Connection,ClientSession} from 'mongoose';
import {deliveryAmount,discountAmount} from './pricing';
import { MarketService } from './market.service';
import { marketCode, markets, sandboxCheckoutEnabled, simpleCourierId, validPostalCode } from './markets';
import { StoreSettingsService } from './store-settings.service';
import { postalKey, servesArea } from './market-delivery';
import { StripeSettings } from './stripe-settings.service';
import { FinanceService } from './finance.service';
import { OrderNotifications } from './order-notifications.service';
import { Sslcommerz, sslcommerzTest } from './sslcommerz.service';
export type CheckoutSelection={country?:string;postalCode?:string;discountCode?:string;shippingMethod?:string;paymentMethod?:string};
@Injectable()
export class CheckoutPolicyService{
  constructor(@InjectConnection()private db:Connection, private readonly store: StoreSettingsService, private readonly markets: MarketService,private readonly stripe:StripeSettings,private readonly finance:FinanceService,private readonly notifications:OrderNotifications,private readonly sslcommerz:Sslcommerz){}
  sandbox(){return sandboxCheckoutEnabled(this.db.host);}
  async stripeTestAvailable(code:'GB'|'BD',local:Awaited<ReturnType<MarketService['settings']>>) {
    return code==='GB'&&this.sandbox()&&local?.sandbox===true&&Boolean(local.deliveryPolicy)&&Boolean(await this.stripe?.testAvailable());
  }
  private async sslcommerzTestAvailable(code:'GB'|'BD',local:Awaited<ReturnType<MarketService['settings']>>,session?:ClientSession) {
    return code==='BD'&&this.sandbox()&&local?.sandbox===true&&Boolean(local.deliveryPolicy)&&Boolean(await this.sslcommerz?.testAvailable(session));
  }
  /** What the UK store must have saved before real card payments can be taken. */
  private async ukStoreChecks(local:Awaited<ReturnType<MarketService['settings']>>,session?:ClientSession) {
    const [policies,business,warehouses,notifications,mail]=await Promise.all([
      this.db.collection<{_id:string;publishedAt:Date}>('store_policies').countDocuments({_id:{$in:['terms','privacy','returns']},publishedAt:{$type:'date'}},{session}),
      this.store.get('business',session),this.markets.warehouses('GB',session),this.store.get('notifications',session),this.notifications.setupStatus(),
    ]);
    const dispatch=warehouses.filter(row=>this.markets.canDispatchWarehouse(row));
    const policy=local?.deliveryPolicy;
    const delivery=policy?.services.length
      ? policy.services.some(service=>service.active&&dispatch.some(row=>row.code===service.warehouseId)&&policy.couriers.some(courier=>courier.id===service.courierId&&courier.active))
      : Boolean(local?.delivery&&dispatch.length);
    return {delivery,address:Boolean(business.value.address),contact:Boolean(business.value.supportEmail&&business.value.supportPhone),policies:policies===3,
      tax:local?.taxApproval?.treatment==='inclusive'&&typeof local.taxApproval.rateBasisPoints==='number',
      notifications:mail.domainVerified&&Boolean(mail.launchDeliveryVerifiedAt)&&['placed','paymentConfirmed'].every(event=>notifications.value.events.includes(event as 'placed'|'paymentConfirmed'))};
  }
  async ukActivationChecks(local:Awaited<ReturnType<MarketService['settings']>>) {
    const [readiness,checks]=await Promise.all([this.markets.launchReadiness('GB'),this.ukStoreChecks(local)]);
    const ready=(id:string)=>readiness.checks.some(check=>check.id===id&&check.state==='ready');
    return {prices:ready('prices'),stock:ready('stock'),...checks};
  }
  async liveCardAvailable(code:'GB'|'BD',local:Awaited<ReturnType<MarketService['settings']>>,session?:ClientSession) {
    return code==='GB'&&await this.stripe?.liveAvailable(session)&&await this.ukLaunchRequirements(local,session);
  }
  async ukLaunchRequirements(local:Awaited<ReturnType<MarketService['settings']>>,session?:ClientSession){
    return !this.sandbox()&&local?.sandbox===false&&Object.values(await this.ukStoreChecks(local,session)).every(Boolean);
  }
  country(value:unknown){const code=String(value||'').trim().toUpperCase();if(!/^[A-Z]{2}$/.test(code))throw new BadRequestException('Choose a delivery country');return code==='UK'?'GB':code;}
  async settings(session?:ClientSession){
    const {value}=await this.store.get('payment',session);
    return {enabled:value.codEnabled,countries:value.countries,feePence:value.fee,minimumPence:value.minimum,maximumPence:value.maximum};
  }
  async save(body:any,actor:string){
    if((await this.store.get('payment')).revision)throw new BadRequestException('Use Store Settings to edit payment methods.');
    if(Object.keys(body).some(key=>!['enabled','countries','feePence','minimumPence','maximumPence'].includes(key))||typeof body.enabled!=='boolean'||!Array.isArray(body.countries)||body.countries.length>50)throw new BadRequestException('Check the payment configuration');
    const countries=[...new Set(body.countries.map((country:unknown)=>this.country(country)))];
    for(const key of ['feePence','minimumPence','maximumPence'])if(!(key==='maximumPence'&&body[key]===null)&&(!Number.isSafeInteger(body[key])||body[key]<0||body[key]>100000000))throw new BadRequestException('Enter valid non-negative payment amounts');
    if(body.maximumPence!==null&&body.maximumPence<body.minimumPence)throw new BadRequestException('Maximum order value must exceed the minimum');
    if(body.enabled&&!countries.length)throw new BadRequestException('Choose at least one eligible country before enabling COD');
    const policy={enabled:body.enabled,countries,feePence:body.feePence,minimumPence:body.minimumPence,maximumPence:body.maximumPence};
    await this.db.collection<any>('commerce_settings').updateOne({_id:'checkout'},{$set:{cashOnDelivery:policy,updatedAt:new Date(),updatedBy:actor}},{upsert:true});
    await this.db.collection('audit_logs').insertOne({actor,action:'checkout_configuration_updated',kind:'settings',createdAt:new Date()});
    return {cashOnDelivery:policy,sandboxOnly:true,liveCardAvailable:false};
  }
  async preferences(managed: boolean, session?: ClientSession) {
    const { value, revision } = await this.store.get('checkout', session);
    return managed ? { ...value, requirePhone: true, ...(revision === 0 ? { guestCheckout: true, separateBilling: true, orderNotes: true } : {}) } : value;
  }
  async options(country = 'GB'){
    const code = marketCode(country), managed = await this.markets.managed(code);
    const local = managed ? await this.markets.settings(code) : null;
    const payment=await this.store.get('payment');
    const liveCardAvailable=await this.liveCardAvailable(code,local);
    const checkout={...await this.preferences(managed),...(liveCardAvailable?{requireTerms:true}:{})};
    const terms=checkout.requireTerms?await this.db.collection<any>('store_policies').findOne({_id:'terms'},{projection:{revision:1}}):null;
    const sandboxCard = this.sandbox() && (managed ? local?.sandbox === true && Boolean(local.deliveryPolicy?.services.length || local.delivery) : payment.value.sandboxCard);
    return {sandbox:this.sandbox(),sandboxCard,stripeTestAvailable:await this.stripeTestAvailable(code,local),
      sslcommerzTestAvailable:await this.sslcommerzTestAvailable(code,local),defaultMethod:payment.value.defaultMethod,displayFirst:payment.value.displayFirst,liveCardAvailable,cashOnDelivery:managed ? { enabled: this.sandbox() && local?.sandbox === true && local.deliveryPolicy?.cod?.enabled === true } : await this.settings(),checkout,termsRevision:terms?.revision??null,provider:liveCardAvailable?'stripe':'unconfigured',currency:markets[code].currency};
  }
  private shippingRules(session?:ClientSession) {
    return this.db.collection('shipping').find({status:'approved'},{session}).sort({createdAt:1,_id:1}).toArray();
  }
  private ruleServes(countries:unknown, country:string) {
    return String(countries ?? '').split(',').some(value => {
      const code = value.trim().toUpperCase();
      return (code === 'UK' ? 'GB' : code) === country;
    });
  }
  async deliveryAvailability() {
    const settings=await this.store.get('delivery');
    const uk = settings.revision
      ? settings.value.services.filter(service => service.active && service.country === 'GB' && settings.value.countries.some(code => code === 'GB')).map(service => service.name)
      : (await this.shippingRules()).filter(rule => this.ruleServes(rule.countries, 'GB')).map(rule => String(rule.name || 'Standard delivery'));
    const destinations = { GB: uk, BD: [] as string[] };
    for (const code of ['GB','BD'] as const) if (await this.markets.managed(code)) {
      const local = await this.markets.settings(code);
      const { warehouses } = await this.markets.availableWarehouses(code, []);
      const names = local?.deliveryPolicy && (local.deliveryPolicy.services.length || !local.delivery) ? local.deliveryPolicy.services.filter(service => service.active && warehouses.some(row => row.code === service.warehouseId) && local.deliveryPolicy?.couriers.some(courier => courier.id === service.courierId && courier.active)).map(service => service.name) :
        local?.delivery && warehouses.length ? [local.delivery.name] : [];
      destinations[code] = local?.sandbox && this.sandbox() ? names : await this.liveCardAvailable(code,local)?names:[];
    }
    return {
      currency: 'GBP',
      currencies: { GB: 'GBP', BD: 'BDT' }, destinations,
    };
  }
  async price(lines:any[],selection:CheckoutSelection,session?:ClientSession,strict=false){
    if(!selection||typeof selection!=='object'||
      typeof selection.postalCode!=='undefined'&&(typeof selection.postalCode!=='string'||selection.postalCode.length>200)||
      typeof selection.discountCode!=='undefined'&&typeof selection.discountCode!=='string'||
      typeof selection.shippingMethod!=='undefined'&&typeof selection.shippingMethod!=='string')throw new BadRequestException('Review the delivery and payment selection.');
    const country = marketCode(this.country(selection.country));
    const managed = await this.markets.managed(country, session);
    const local = managed ? await this.markets.settings(country, session) : null;
    const liveCard=await this.liveCardAvailable(country,local,session);
    if (managed && lines.some(line => line.pricePence === null)) throw new BadRequestException('A product in your bag has no price for ' + markets[country].name + ' yet.');
    if (managed && !liveCard && (!local?.sandbox || !(local.deliveryPolicy || local.delivery) || !this.sandbox())) throw new BadRequestException('Checkout is not open for ' + markets[country].name + ' yet. Please try again later.');
    if (strict && managed && !validPostalCode(country, selection.postalCode || '')) throw new BadRequestException(country === 'BD' ? 'Enter a four-digit Bangladesh postal code.' : 'Enter a valid UK postcode.');
    if(lines.some(line=>line.unavailable===true||(typeof line.available==='number'&&line.qty>line.available)))throw new BadRequestException('Availability changed. Please review your bag before continuing.');
    const subtotalPence=lines.reduce((sum,line)=>sum+line.pricePence*line.qty,0);
    if(!Number.isSafeInteger(subtotalPence)||subtotalPence<0)throw new BadRequestException('Invalid basket total');
    const method=selection.paymentMethod||'sandbox';
    if(!['sandbox','sandbox_cod','card','stripe_test',sslcommerzTest,'CASH_ON_DELIVERY','BANK_TRANSFER'].includes(method))throw new BadRequestException('Choose an available payment method');
    const stripeTest=method==='stripe_test'&&await this.stripeTestAvailable(country,local);
    const localGatewayTest=method===sslcommerzTest&&await this.sslcommerzTestAvailable(country,local,session);
    const cod=method==='sandbox_cod'||method==='CASH_ON_DELIVERY';
    const delivery=await this.store.get('delivery',session);
    const weighed=lines.every(line=>Number.isSafeInteger(line.weightGrams)&&line.weightGrams>0);
    const weight=weighed?lines.reduce((total,line)=>total+line.weightGrams*line.qty,0):null;
    const postal=postalKey(selection.postalCode);
    let simpleWarehouse: string|undefined;
    const deliveryMethods: {id:string;name:string;amountPence:number;sandbox:boolean;estimate?:string}[] = [];
    // Saving a courier alone must not switch off the simple delivery price; that only gives way to configured services.
    const localPolicy = local?.deliveryPolicy?.services.length || !local?.delivery ? local?.deliveryPolicy : undefined;
    if (managed && localPolicy) {
      const { warehouses } = await this.markets.availableWarehouses(country, lines, session);
      if (!warehouses.length && lines.length) throw new BadRequestException('No one warehouse can send all the items in your bag. Try reducing the quantity or ordering the items separately.');
      for (const service of localPolicy.services) {
        if (!service.active || !warehouses.some(row => row.code === service.warehouseId) ||
            !localPolicy.couriers.some(courier => courier.id === service.courierId && courier.active) || !servesArea(service.prefixes, postal) ||
            service.maxGrams!=null&&(weight===null||weight>service.maxGrams)) continue;
        deliveryMethods.push({ id: service.id, name: service.name, estimate: service.estimate, amountPence: service.rate, sandbox: !liveCard });
      }
    } else if (managed && local?.delivery) {
      const { warehouses } = await this.markets.availableWarehouses(country, lines, session);
      if (!warehouses.length && lines.length) throw new BadRequestException('No one warehouse can send all the items in your bag. Try reducing the quantity or ordering the items separately.');
      simpleWarehouse = warehouses[0]?.code;
      deliveryMethods.push({id:'standard',name:local.delivery.name,estimate:local.delivery.estimate,amountPence:local.delivery.rate,sandbox:!liveCard});
    } else if(delivery.revision){
      if(delivery.value.countries.some(code=>code===country))for(const service of delivery.value.services){
        if(!service.active||service.country!==country||subtotalPence<service.min||
          service.max!==null&&subtotalPence>service.max||service.prefixes.length&&!service.prefixes.some(prefix=>postal.startsWith(prefix)))continue;
        if(service.minGrams!=null&&(weight===null||weight<service.minGrams)||
          service.maxGrams!=null&&(weight===null||weight>service.maxGrams))continue;
        deliveryMethods.push({id:service.id,name:service.name,estimate:service.estimate,amountPence:(service.freeOver!==null&&subtotalPence>service.freeOver?0:service.rate)+service.fee,sandbox:false});
      }
    }else{
      const rules=await this.shippingRules(session);
      for(const rule of rules.filter(rule=>this.ruleServes(rule.countries,country))){
        deliveryMethods.push({id:String(rule._id),name:String(rule.name||'Configured delivery'),amountPence:deliveryAmount(subtotalPence,Number(rule.amountPence||0),rule.minimumPence),sandbox:false});
      }
      if(!deliveryMethods.length&&this.sandbox()&&country==='GB')deliveryMethods.push({id:'sandbox',name:'Sandbox delivery — no live dispatch',amountPence:0,sandbox:true});
    }
    const shipping=deliveryMethods.find(rule=>rule.id===selection.shippingMethod)||(!selection.shippingMethod?deliveryMethods[0]:undefined);
    if(selection.shippingMethod&&!shipping)throw new BadRequestException('Your delivery option changed. Choose an available method.');
    let discountPence=0;
    if(selection.discountCode?.trim()){
      if(!(await this.store.get('checkout',session)).value.discounts)throw new BadRequestException('Discount codes are currently disabled.');
      const code=selection.discountCode.trim().slice(0,100).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const promotion=await this.db.collection('promotions').findOne({...(managed ? {marketCode:country,currency:markets[country].currency} : {currency:{$in:['GBP',null]}}),code:{$regex:'^'+code+'$',$options:'i'},status:'approved',startsAt:{$lte:new Date()},endsAt:{$gte:new Date()}},{session});
      if(!promotion||subtotalPence<Number(promotion.minimumPence||0))throw new BadRequestException('This discount is not available for your selection');
      discountPence=discountAmount(subtotalPence,Number(promotion.discountPercent||0),Number(promotion.amountPence||0));
    }
    const freeDelivery = localPolicy?.freeDelivery;
    if (freeDelivery && (freeDelivery.basis === 'subtotal' ? subtotalPence : subtotalPence - discountPence) > freeDelivery.threshold) {
      for (const rule of deliveryMethods) if (freeDelivery.serviceIds.includes(rule.id)) rule.amountPence = 0;
    }
    const policy=await this.settings(session);
    const localCod = localPolicy?.cod;
    const selectedService = localPolicy?.services.find(row => row.id === shipping?.id);
    const localCodEnabled = Boolean(this.sandbox() && local?.sandbox && localCod?.enabled);
    const codEnabled = managed ? localCodEnabled : policy.enabled === true;
    const codArea = managed ? Boolean(localCod && servesArea(localCod.prefixes, postal)) : policy.countries.some(code=>code===country);
    const codService = Boolean(shipping && (!managed || selectedService?.courierId === localCod?.courierId && selectedService && selectedService.codContracted!==false));
    const minimum = managed ? localCod?.minimum ?? 0 : policy.minimumPence;
    const maximum = managed ? localCod?.maximum ?? null : policy.maximumPence;
    const fee = managed ? localCod?.fee ?? 0 : policy.feePence;
    const merchandise = subtotalPence - discountPence;
    const sandboxCard=this.sandbox()&&(managed ? local?.sandbox === true : (await this.store.get('payment',session)).value.sandboxCard);
    const bank=country==='GB'&&managed&&local?.sandbox===true&&Boolean(selectedService)?await this.finance.bankPreview(session):null;
    const codEligible=this.sandbox() && codEnabled && codArea && codService && merchandise >= minimum && (maximum === null || merchandise <= maximum);
    const codReason=!codEnabled?'Cash on delivery is not available.':!codArea?'Cash on delivery is unavailable for this postal area.':!codService?'Choose a delivery service that supports cash on delivery.':!codEligible?'This order does not meet the configured COD limits.':'Pay in cash when your order arrives.';
    if(strict&&((method==='card'&&!liveCard)||(method!=='card'&&!this.sandbox())))throw new BadRequestException('This payment method is unavailable.');
    if(strict&&method==='sandbox'&&!sandboxCard)throw new BadRequestException('Sandbox card testing is disabled.');
    if(strict&&method==='stripe_test'&&!stripeTest)throw new BadRequestException('Stripe test checkout is unavailable for this market.');
    if(strict&&method===sslcommerzTest&&!localGatewayTest)throw new BadRequestException('SSLCOMMERZ sandbox checkout is unavailable for this market.');
    if(strict&&method==='BANK_TRANSFER'&&!bank)throw new BadRequestException('Bank transfer is not available for this delivery.');
    if(strict&&!shipping)throw new BadRequestException('No approved delivery option is available for this destination');
    if(strict&&cod&&!codEligible)throw new BadRequestException(codReason);
    const paymentFeePence=cod&&codEligible?fee:0,shippingPence=shipping?.amountPence||0;
    const totalPence=subtotalPence-discountPence+shippingPence+paymentFeePence;
    const rate=liveCard?local!.taxApproval!.rateBasisPoints:0;
    const taxPence=Math.round(totalPence*rate/(10000+rate));
    const courier = localPolicy?.couriers.find(row => row.id === selectedService?.courierId);
    const fulfilment = strict && selectedService && courier ? { warehouseId: selectedService.warehouseId, courierId: courier.id, courierName: courier.name, trackingTemplate: courier.trackingTemplate,estimate:selectedService.estimate }
      : strict && shipping && simpleWarehouse && local?.delivery ? { warehouseId: simpleWarehouse, courierId: simpleCourierId, courierName: local.delivery.courier, trackingTemplate: '', estimate: local.delivery.estimate } : undefined;
    return {lines,subtotalPence,discountPence,shippingPence,paymentFeePence,taxPence,taxConfigured:liveCard,totalPence,shippingMethod:shipping?.id||'',shippingDescription:shipping?.name||'No delivery option available',deliveryMethods,country,currency:markets[country].currency,sandbox:!liveCard,paymentMethods:{card:{enabled:liveCard,reason:liveCard?'Pay securely with Stripe.':'Card payments are not available right now.'},sandbox:{enabled:sandboxCard},bank:{enabled:Boolean(bank)},cod:{enabled:codEnabled,eligible:codEligible,reason:codReason,feePence:fee,terms:codEligible ? localCod?.terms : undefined}},
      ...(strict&&method==='BANK_TRANSFER'&&bank?{bankTerms:{instructions:bank.instructions,holdHours:bank.holdHours}}:{}),fulfilment,
      canPlace:!!shipping&&(cod?codEligible:method==='card'?liveCard:method==='stripe_test'?stripeTest:
        method===sslcommerzTest?localGatewayTest:method==='BANK_TRANSFER'?Boolean(bank):sandboxCard)};
  }
}
