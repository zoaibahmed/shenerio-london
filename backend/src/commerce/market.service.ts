import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { businessIdentity, launchDependencies, Market, marketCodes, marketMidnight, marketOrderFilter, marketRoles, markets, opening, openingProduct, sandboxCheckoutEnabled, validPostalCode } from './markets';
import { netMerchandise } from './pricing';
import { Assignments, Capability, MarketRole, effective } from '../auth/market-permissions';
import { confirmedInci } from './confirmed-inci';
import { bankSettingsCollection, fields, line, whole } from './store-settings';
import { MarketDeliveryPolicy, parseMarketDelivery } from './market-delivery';

export const shopStockLocation = 'shop-stock';
import { StoreSettingsService } from './store-settings.service';
import { OrderNotifications } from './order-notifications.service';

type Actor = { sub: string; role: string };
export type MarketProduct = { _id: Types.ObjectId; slug: string; stock?: number; reserved?: number; pricePence?: number };
type TaxDraft = { rateBasisPoints: number | null; treatment: 'unconfirmed' | 'inclusive' | 'exclusive'; notes: string };
type TaxApproval = { rateBasisPoints: number; treatment: 'inclusive'; reference: string; approvedAt: Date };
const emptyTax: TaxDraft = { rateBasisPoints: null, treatment: 'unconfirmed', notes: '' };
type Delivery = { name: string; rate: number; estimate: string; courier: string; trackingUrl: string };
type Listing = { description: string; image: string; visible?:boolean };
type BagLine = { productId: string; qty: number };
export type MarketAllocation = { lotId: Types.ObjectId; qty: number };
export type MarketOrderAllocation = { marketCode: Market; warehouseId: string; lines: { productId: string; allocations: MarketAllocation[] }[] };
type Lot = { marketCode: Market; productId: string; warehouseId: string; batch: string; expiresOn?: string; expiresAt: Date; verified: number; reserved: number; received: number; damaged: number; quarantined: number; dispatched: number; returnInspected?:boolean };
type StockMovement = {
  movementRef:string; type:string; quantity:number; delta:number; reservedDelta?:number;
  actor:string; reason:string; orderId?:string; returnId?:string;
  quarantinedDelta?:number; damagedDelta?:number; expiry?:string;
};
type ReturnReceipt = { productId:string; quantity:number; _id:Types.ObjectId; orderId:string };

@Injectable()
export class MarketService {
  constructor(@InjectConnection() private readonly db: Connection, private readonly store: StoreSettingsService, private readonly notifications: OrderNotifications) {}
  private lots() { return this.db.collection<Lot>('market_stock_lots'); }
  private catalog() { return this.db.collection('market_products'); }
  reviewWorkspace() { return sandboxCheckoutEnabled(this.db.host); }
  private id(value: string) {
    if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) throw new BadRequestException('Choose a valid record.');
    return new Types.ObjectId(value);
  }
  async onModuleInit() {
    await Promise.all([
      this.lots().createIndex({ marketCode: 1, productId: 1, warehouseId: 1, batch: 1 }, { unique: true }),
      this.catalog().createIndex({ marketCode: 1, productId: 1 }, { unique: true }),
      this.db.collection('market_warehouses').createIndex({ marketCode: 1, code: 1 }, { unique: true }),
      this.db.collection('market_warehouses').createIndex({ marketCode:1, locationCode:1 }, { unique:true, partialFilterExpression:{locationCode:{$type:'string'}} }),
      this.db.collection('order_events').createIndex({orderId:1,createdAt:1}),
      this.db.collection('orders').createIndex({ marketCode: 1, createdAt: -1 }),
      this.db.collection('orders').createIndex({ reference: 1 }, { unique:true, partialFilterExpression:{guestAccessVersion:1}, name:'unique_guest_order_reference' }),
      this.db.collection('order_returns').createIndex({ orderId: 1, status: 1 }),
      this.db.collection('inventory_events').createIndex({movementRef:1},{unique:true,partialFilterExpression:{movementRef:{$type:'string'}}}),
      this.db.collection('inventory_events').createIndex({marketCode:1,createdAt:-1,_id:-1}),
    ]);
    await Promise.all(marketCodes.map(code=>this.ensureShopStock(code)));
  }
  /** Built-in stock location: stock added without choosing a warehouse goes here and is sellable at once.
   *  Warehouses remain available as an optional, advanced way to hold stock. */
  ensureShopStock(code: Market, session?: ClientSession) {
    return this.db.collection('market_warehouses').updateOne({ marketCode: code, code: shopStockLocation },
      { $setOnInsert: { marketCode: code, code: shopStockLocation, name: 'Shop stock', active: true, dispatchEnabled: true, returnsEnabled: true, builtIn: true, createdAt: new Date() } },
      { upsert: true, session });
  }
  async transaction<T>(work: (session: ClientSession) => Promise<T>) {
    const session = await this.db.startSession();
    try {
      let result: T | undefined;
      await session.withTransaction(async () => { result = await work(session); });
      return result;
    }
    finally { await session.endSession(); }
  }
  async permissions(actor: Actor) {
    if (actor.role === 'SUPER_ADMIN') return { GB: [...marketRoles], BD: [...marketRoles] };
    if (actor.role === 'CUSTOMER') throw new ForbiddenException('Market access is assigned by the store owner.');
    const row = await this.db.collection<{ _id: Types.ObjectId; assignments: Assignments }>('market_staff').findOne({ _id: this.id(actor.sub) });
    return row?.assignments || {};
  }
  async authorize(actor: Actor, code: Market, capability: Capability) {
    if (actor.role === 'SUPER_ADMIN') return;
    const assignments = await this.permissions(actor);
    if (!effective(assignments[code]).includes(capability)) throw new ForbiddenException('Your role does not permit this action in this market.');
  }
  settings(code: Market, session?: ClientSession) {
    return this.db.collection<{ _id: Market; sandbox: boolean; delivery?: Delivery; taxDraft?: TaxDraft; taxApproval?: TaxApproval; deliveryPolicy?: MarketDeliveryPolicy; policyRevision?: number }>('market_settings').findOne({ _id: code }, { session });
  }
  async managed(code: Market, session?: ClientSession) {
    return code === 'BD' || !sandboxCheckoutEnabled(this.db.host) || process.env.MARKET_COMMERCE_ENABLED === 'true' || Boolean(await this.settings(code, session));
  }
  private activeLots(code: Market, ids: string[], session?: ClientSession) {
    return this.lots().find({ marketCode: code, productId: { $in: ids }, expiresAt: { $gt: new Date() }, $expr: { $gt: ['$verified', '$reserved'] } }, { session }).sort({ expiresAt: 1, _id: 1 }).toArray();
  }
  warehouses(code: Market, session?: ClientSession) {
    return this.db.collection('market_warehouses').find({ marketCode: code }, { session }).sort({ name: 1 }).toArray();
  }
  canDispatchWarehouse(row: Record<string, unknown>) {
    return row.active===true && row.dispatchEnabled!==false &&
      (row.builtIn===true || this.reviewWorkspace() || (row.addressConfirmed===true && row.developmentOnly!==true));
  }
  async hiddenProducts(code:Market) {
    const rows=await this.catalog().find({marketCode:code,'publishedListing.visible':false},{projection:{productId:1}}).toArray();
    return rows.filter(row=>Types.ObjectId.isValid(row.productId)).map(row=>this.id(row.productId));
  }
  async publicProducts<T extends MarketProduct>(code: Market, products: T[], session?: ClientSession) {
    const ids = products.map(product => String(product._id));
    const managed = await this.managed(code, session);
    const prices = await this.catalog().find({ marketCode: code, productId: { $in: ids } }, { projection: { price: 1, productId: 1, publishedListing:1 }, session }).toArray();
    const lots = managed ? await this.activeLots(code, ids, session) : [];
    const warehouses = managed ? await this.warehouses(code, session) : [];
    const enabled = new Set(warehouses.filter(row => this.canDispatchWarehouse(row)).map(row => row.code));
    return products.map(product => {
      const confirmed = openingProduct(product.slug);
      const local = prices.find(row => row.productId === String(product._id));
      const price = local?.price ??
        (code === 'GB' ? confirmed?.price ?? (managed ? null : product.pricePence || null) : null);
      const localStock = new Map<string, number>();
      for (const lot of lots) if (lot.productId === String(product._id) && enabled.has(lot.warehouseId)) {
        localStock.set(lot.warehouseId, (localStock.get(lot.warehouseId) || 0) + lot.verified - lot.reserved);
      }
      const stock = managed ? Math.max(0, ...localStock.values()) : (product.stock || 0);
      const listing = local?.publishedListing as Listing | undefined;
      return { ...product, ...(listing?.description?{description:listing.description}:{}), ...(listing?.image?{image:listing.image}:{}), marketVisible:listing?.visible!==false,pricePence:listing?.visible===false?null:price, currency: markets[code].currency, marketCode: code, stock:listing?.visible===false?0:stock, reserved: managed ? 0 : product.reserved || 0 };
    });
  }
  async alreadyInitialized(session: ClientSession) {
    return Boolean(await this.db.collection<{ _id: string }>('commerce_settings').findOne({ _id: 'phase-1-market-import' }, { session }));
  }
  async initialize(actor: string) {
    await Promise.all(marketCodes.map(code => this.ensureShopStock(code)));
    return this.transaction(async session => {
      if (await this.alreadyInitialized(session)) return { initialized: true };
      const products = await this.db.collection('products').find({ slug: { $in: Object.keys(opening) }, deletedAt: { $exists: false } }, { session }).toArray();
      if (products.length !== Object.keys(opening).length) throw new BadRequestException('The two original LUMICLEAR product records must exist before importing.');
      const now = new Date();
      for (const product of products) {
        const slug = product.slug as keyof typeof opening;
        const plan = opening[slug];
        await this.db.collection('products').updateOne({ _id: product._id }, { $set: { pricePence: plan.price } }, { session });
        for (const code of marketCodes) {
          await this.catalog().updateOne({ marketCode: code, productId: String(product._id) }, {
            ...(code === 'BD' ? { $setOnInsert: { price: null } } : {}),
            $set: { ...(code === 'GB' ? { price: plan.price } : {}), planned: plan.planned, plannedExpiry: plan.expiry, inci: confirmedInci[slug], inciStatus: 'awaiting_packaging_verification', source: 'SHENERIO.pdf, section 15, pages 5–6' },
          }, { upsert: true, session });
        }
        await this.audit('confirmed_uk_price_imported', 'GB', actor, String(product._id), 'Client-confirmed Phase 1 price', session, { before: product.pricePence, after: plan.price });
      }
      const settings = this.db.collection<{ _id: string; value?: object; updatedAt?: Date; updatedBy?: string }>('commerce_settings');
      const business = await settings.findOne({ _id: 'operations-business' }, { session });
      await settings.updateOne({ _id: 'operations-business' }, { $set: { value: { ...(business?.value || {}), ...businessIdentity }, updatedAt: now, updatedBy: actor }, $inc: { revision: 1 } }, { upsert: true, session });
      await settings.insertOne({ _id: 'phase-1-market-import', updatedAt: now, updatedBy: actor }, { session });
      await this.audit('client_market_data_imported', 'GB', actor, 'phase-1', 'Client-confirmed identity, ingredient drafts and opening allocations', session);
      return { initialized: true };
    });
  }
  async audit(action: string, code: Market, actor: string, recordId: string, reason: string, session: ClientSession, details: object = {}) {
    await this.db.collection('audit_logs').insertOne({ kind: 'markets', action, marketCode: code, actor, recordId, reason, details, createdAt: new Date() }, { session });
  }
  private async movement(lot:Pick<Lot,'marketCode'|'warehouseId'|'productId'|'batch'>, entry:StockMovement, session:ClientSession) {
    const product=await this.db.collection('products').findOne({_id:this.id(lot.productId)},{session,projection:{sku:1}});
    if(!product?.sku)throw new BadRequestException('The inventory movement needs a valid product SKU.');
    await this.db.collection('inventory_events').insertOne({
      ...entry,marketCode:lot.marketCode,warehouseId:lot.warehouseId,productId:lot.productId,batch:lot.batch,sku:product.sku,createdAt:new Date(),
    },{session});
  }
  async price(code: Market, productId: string, amount: unknown, reason: unknown, actor: string) {
    const price = amount === null ? null : whole(amount, 'price in minor units', 1);
    if (price === 0 || code === 'GB' && price === null) throw new BadRequestException('Set a positive price.');
    const changeReason = line(reason, 'change reason', 500, true);
    return this.transaction(async session => {
      const product = await this.db.collection('products').findOne({ _id: this.id(productId), deletedAt: { $exists: false } }, { session });
      if (!product) throw new NotFoundException('Product not found.');
      const key = { marketCode: code, productId };
      const before = await this.catalog().findOne(key, { session });
      await this.catalog().updateOne(key, { $set: { price, priceUpdatedAt:new Date() } }, { upsert: true, session });
      await this.db.collection('products').updateOne({_id:product._id},
        {$inc:{marketReservationVersion:1},...(code==='GB'?{$set:{pricePence:price}}:{})},{session});
      await this.audit('market_price_changed', code, actor, productId, changeReason, session, { before: before?.price ?? null, after: price });
      return { price };
    });
  }
  async configure(code: Market, body: unknown, actor: string, draftOnly = false) {
    const input = fields(body, ['sandbox', 'delivery', 'taxDraft', 'deliveryPolicy', 'policyRevision', 'reason', 'ownerPassword']);
    const reason = line(input.reason, 'change reason', 500, true);
    if (typeof input.sandbox !== 'boolean') throw new BadRequestException('Choose a sandbox availability state.');
    const sandbox = input.sandbox;
    let taxDraft: TaxDraft | undefined;
    if (input.taxDraft !== undefined) {
      const draft = fields(input.taxDraft, ['rateBasisPoints', 'treatment', 'notes']);
      const rate = draft.rateBasisPoints === null ? null : whole(draft.rateBasisPoints, 'draft tax rate');
      if (rate !== null && rate > 10000 || !['unconfirmed','inclusive','exclusive'].includes(String(draft.treatment))) throw new BadRequestException('Check the draft tax rate and treatment.');
      taxDraft = { rateBasisPoints: rate, treatment: draft.treatment as TaxDraft['treatment'], notes: line(draft.notes, 'tax review notes', 1000) };
    }
    let delivery: Delivery | undefined;
    if (input.delivery !== null && input.delivery !== undefined) {
      const data = fields(input.delivery, ['name', 'rate', 'estimate', 'courier', 'trackingUrl']);
      delivery = {
        name: line(data.name, 'service name', 100, true), rate: whole(data.rate, 'delivery charge'),
        estimate: line(data.estimate, 'delivery estimate', 120, true), courier: line(data.courier, 'courier name', 100, true),
        trackingUrl: line(data.trackingUrl ?? '', 'courier website', 500),
      };
      if (delivery.trackingUrl && !/^https:\/\//.test(delivery.trackingUrl)) throw new BadRequestException('Enter an HTTPS courier website.');
    }
    return this.transaction(async session => {
      const previous = await this.settings(code, session);
      if ((input.deliveryPolicy !== undefined || taxDraft && input.policyRevision!==undefined) && input.policyRevision !== (previous?.policyRevision ?? 0)) throw new ConflictException('Settings changed. Refresh the workspace before saving.');
      const locations = input.deliveryPolicy === undefined ? [] : await this.warehouses(code,session);
      const deliveryPolicy = input.deliveryPolicy === undefined ? undefined :
        parseMarketDelivery(input.deliveryPolicy, code, locations.map(row => String(row.code)));
      if(draftOnly){
        const protectedValues=(policy:MarketDeliveryPolicy|undefined|null) => ({
          couriers:(policy?.couriers??[]).filter(row=>row.active).map(row=>({id:row.id,name:row.name,trackingTemplate:row.trackingTemplate})).sort((a,b)=>a.id.localeCompare(b.id)),
          services:(policy?.services??[]).filter(row=>row.active).map(row=>({
            id:row.id,name:row.name,courierId:row.courierId,warehouseId:row.warehouseId,rate:row.rate,estimate:row.estimate,prefixes:row.prefixes,
            codContracted:row.codContracted??null,maxGrams:row.maxGrams??null,
          })).sort((a,b)=>a.id.localeCompare(b.id)),
          cod:policy?.cod?.enabled?policy.cod:null,freeDelivery:policy?.freeDelivery??null,
        });
        const currentPolicy=previous?.deliveryPolicy;
        const protectedChange=deliveryPolicy && JSON.stringify(protectedValues(deliveryPolicy))!==JSON.stringify(protectedValues(currentPolicy));
        if(input.policyRevision!==(previous?.policyRevision??0))throw new ConflictException('Settings changed. Refresh the workspace before saving.');
        if(input.delivery!==undefined||sandbox!==(previous?.sandbox??false)||protectedChange)
          throw new ForbiddenException({code:'STEP_UP_REQUIRED',message:'Verify your identity before changing active delivery settings.'});
      }
      if(deliveryPolicy){
        for(const service of deliveryPolicy.services){
          if(!service.active)continue;
          const existing=previous?.deliveryPolicy?.services.find(row=>row.id===service.id&&row.active);
          if(existing?.warehouseId===service.warehouseId&&existing.courierId===service.courierId)continue;
          if(!locations.some(location=>location.code===service.warehouseId&&this.canDispatchWarehouse(location)))
            throw new BadRequestException('Approve the pickup address and enable warehouse dispatch before enabling this service.');
          if(!deliveryPolicy.couriers.some(courier=>courier.id===service.courierId&&courier.active))
            throw new BadRequestException('Enable the approved courier before enabling this service.');
        }
      }
      await this.db.collection<{ _id: Market }>('market_settings').updateOne({ _id: code }, { $set: { sandbox, ...(input.delivery !== undefined ? { delivery: delivery ?? null } : {}), ...(deliveryPolicy ? { deliveryPolicy } : {}), ...(taxDraft ? { taxDraft } : {}), updatedAt: new Date() }, $inc: { policyRevision: 1 } }, { upsert: true, session });
      await this.audit('market_settings_saved', code, actor, code, reason, session, { previous, sandbox, delivery, deliveryPolicy, taxDraft });
      return { saved: true };
    });
  }
  async approveTax(code:Market, body:unknown, actor:string) {
    const input=fields(body,['reference','policyRevision','ownerPassword']);
    if(code!=='GB')throw new BadRequestException('Tax activation is available for UK checkout only.');
    const reference=line(input.reference,'adviser approval reference',150,true);
    return this.transaction(async session=>{
      const current=await this.settings(code,session);
      if(input.policyRevision!==(current?.policyRevision??0))throw new ConflictException('The draft changed. Review it again.');
      const draft=current?.taxDraft;
      if(draft?.treatment!=='inclusive'||typeof draft.rateBasisPoints!=='number')throw new BadRequestException('Save the confirmed tax-inclusive treatment and rate first.');
      const taxApproval:TaxApproval={treatment:'inclusive',rateBasisPoints:draft.rateBasisPoints,reference,approvedAt:new Date()};
      await this.db.collection<{_id:Market;taxApproval:TaxApproval}>('market_settings').updateOne({_id:code},{$set:{taxApproval},$inc:{policyRevision:1}},{session});
      await this.audit('market_tax_approved',code,actor,code,'Owner recorded the adviser’s approval',session,taxApproval);
      return {saved:true};
    });
  }
  async saveListing(code: Market, productId: string, body: unknown, actor: string) {
    const input = fields(body,['action','revision','description','image','reason','ownerPassword','visible']);
    const action = input.action;
    if (action !== 'draft' && action !== 'publish' && action !== 'restore') throw new BadRequestException('Choose a listing action.');
    const reason = line(input.reason,'reason for change',500,true);
    let draft: Listing | undefined;
    if (action === 'draft') {
      const image = line(input.image,'product image',2000);
      if (image && !/^\/assets\/[a-z0-9/_ .-]+$/i.test(image)) {
        try {
          const url = new URL(image);
          if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
        } catch { throw new BadRequestException('Enter an HTTPS image URL or a bundled product image path.'); }
      }
      if (image.includes('..') && image.startsWith('/assets/')) throw new BadRequestException('Enter a valid bundled product image path.');
      if(input.visible!==undefined&&typeof input.visible!=='boolean')throw new BadRequestException('Choose a valid market visibility.');
      draft = {description:line(input.description,'product description',4000),image,visible:input.visible!==false};
    }
    return this.transaction(async session=>{
      const product = await this.db.collection('products').findOne({_id:this.id(productId),deletedAt:{$exists:false},status:{$in:['published','draft']}},{session});
      if (!product) throw new NotFoundException('Product not found.');
      const key={marketCode:code,productId};
      const current=await this.catalog().findOne(key,{session});
      const revision=current?.listingRevision ?? 0;
      if (input.revision !== revision) throw new ConflictException('The listing changed. Refresh before editing or publishing.');
      if (action==='publish' && (!current?.listingDraft || product.status !== 'published')) throw new BadRequestException('Save a market draft and publish the base product before approving the listing.');
      const values=action==='draft'?{listingDraft:draft}:action==='publish'?{publishedListing:current?.listingDraft}:{publishedListing:null};
      await this.catalog().updateOne(key,{$set:values,$inc:{listingRevision:1}},{upsert:true,session});
      if(action!=='draft')await this.db.collection('products').updateOne({_id:product._id},{$inc:{marketReservationVersion:1}},{session});
      await this.audit('market_listing_'+action,code,actor,productId,reason,session,{revision:revision+1});
      return {revision:revision+1};
    });
  }
  async warehouse(code: Market, body: unknown, actor: string) {
    const data = fields(body, ['code', 'name', 'address', 'stockLocation', 'team', 'active', 'reason', 'locationCode', 'addressDetails', 'contactName', 'contactPhone', 'manager', 'dispatchEnabled', 'returnsEnabled', 'addressConfirmed', 'developmentOnly']);
    const id = data.code === undefined ? randomUUID() : line(data.code, 'warehouse reference', 80, true);
    const reason = line(data.reason, 'change reason', 500, true);
    if (id === shopStockLocation) throw new BadRequestException('Shop stock is built in and cannot be edited. Add a separate warehouse instead.');
    if (typeof data.active !== 'boolean') throw new BadRequestException('Choose whether this location is active.');
    for (const key of ['dispatchEnabled','returnsEnabled','addressConfirmed','developmentOnly']) {
      if (data[key]!==undefined && typeof data[key]!=='boolean') throw new BadRequestException('Choose a valid warehouse configuration.');
    }
    if(data.developmentOnly===true&&!this.reviewWorkspace())throw new ForbiddenException('Development warehouses require an isolated review workspace.');
    if(data.developmentOnly===true&&data.addressConfirmed===true)throw new BadRequestException('A development warehouse cannot be approved for launch.');
    const address = data.addressDetails===undefined ? undefined : fields(data.addressDetails,['line1','line2','city','region','postalCode']);
    const addressDetails=address ? { line1:line(address.line1,'address line 1',120,true), line2:line(address.line2??'','address line 2',120),
      city:line(address.city,'city',80,true), region:line(address.region??'','region',80), postalCode:line(address.postalCode??'','postal code',12,code==='GB') } : undefined;
    if (addressDetails?.postalCode && !validPostalCode(code,addressDetails.postalCode))throw new BadRequestException('Enter a valid postal code for this warehouse market.');
    const locationCode=data.locationCode===undefined ? (data.code===undefined?'WH-'+id.slice(0,12).toUpperCase():undefined) : line(data.locationCode,'internal location code',30,true).toUpperCase();
    if(locationCode&&!/^[A-Z0-9][A-Z0-9-]*$/.test(locationCode))throw new BadRequestException('Use letters, numbers and hyphens for the internal location code.');
    const contactPhone=line(data.contactPhone??'','contact phone',30);
    if(contactPhone&&!/^\+?[0-9 ()-]{7,29}$/.test(contactPhone))throw new BadRequestException('Enter a valid warehouse contact phone.');
    const value = { name: line(data.name, 'warehouse name', 100, true),
      address: addressDetails ? [...Object.values(addressDetails),markets[code].name].filter(Boolean).join(', ') : line(data.address, 'physical address', 500, true),
      stockLocation: line(data.stockLocation??'', 'stock location', 100), team: line(data.team??'', 'operating team', 100), active: data.active, eligibleDestinations: [code],
      ...(locationCode ? {locationCode} : {}), ...(addressDetails ? {addressDetails} : {}), contactName:line(data.contactName??'','operational contact',100), contactPhone,
      manager:line(data.manager??'','warehouse manager',100), dispatchEnabled:data.dispatchEnabled!==false, returnsEnabled:data.returnsEnabled!==false,
      addressConfirmed:data.addressConfirmed===true, developmentOnly:data.developmentOnly===true };
    try { return await this.transaction(async session => {
      const filter = { marketCode: code, code: id };
      const existing = await this.db.collection('market_warehouses').findOne(filter, { session });
      if (data.code !== undefined && !existing) throw new NotFoundException('Warehouse not found in this market.');
      if (existing?.developmentOnly && !value.developmentOnly) throw new BadRequestException('A test warehouse cannot be converted to an operating warehouse.');
      const next = { ...value, locationCode:locationCode??existing?.locationCode??'WH-'+id.slice(0,12).toUpperCase(),
        addressConfirmed:!value.developmentOnly&&(data.addressConfirmed===true||(data.addressConfirmed===undefined&&existing?.addressConfirmed===true&&existing.address===value.address&&existing.contactPhone===value.contactPhone)) };
      if(next.addressConfirmed&&(!addressDetails||!next.contactPhone))throw new BadRequestException('Add the warehouse address and a contact phone before approving it.');
      if (existing && this.canDispatchWarehouse(existing) && !this.canDispatchWarehouse(next) &&
          await this.lots().findOne({ marketCode: code, warehouseId: id, reserved: { $gt: 0 } }, { session })) throw new BadRequestException('Complete or cancel outstanding orders before disabling warehouse dispatch.');
      await this.db.collection('market_warehouses').updateOne(filter, { $set: { ...next, updatedAt: new Date() } }, { upsert: true, session });
      await this.audit('market_warehouse_saved', code, actor, id, reason, session, { previous: existing, next });
      return { code: id };
    }); } catch(error) {
      if ((error as {code?:number}).code===11000)throw new ConflictException('That internal location code is already used in this market.');
      throw error;
    }
  }
  async receive(code: Market, body: unknown, actor: string) {
    const data = fields(body, ['productId', 'warehouseId', 'batch', 'expiry', 'received', 'verified', 'damaged', 'reason', 'receiptKey']);
    // No warehouse chosen: the stock goes to the built-in shop stock location.
    const productId = line(data.productId, 'product', 50, true), warehouseId = line(data.warehouseId ?? '', 'warehouse', 80) || shopStockLocation;
    const expiry = line(data.expiry, 'expiry date', 10, true);
    const batch = line(data.batch ?? '', 'batch number', 100) || 'STOCK-' + expiry;
    if(/^return-[0-9a-f]{24}$/i.test(batch))throw new BadRequestException('Use the physical batch number from the received stock.');
    const received = whole(data.received, 'received quantity', 1), verified = whole(data.verified, 'verified sellable quantity'), damaged = whole(data.damaged, 'damaged quantity');
    const expiryDay = new Date(expiry + 'T00:00:00Z'), expiryPattern = /^\d{4}-\d{2}-\d{2}$/;
    if (!received || damaged + verified > received || !expiryPattern.test(expiry) || !Number.isFinite(+expiryDay) || expiryDay.toISOString().slice(0, 10) !== expiry) throw new BadRequestException('Check the receipt quantities and batch expiry.');
    expiryDay.setUTCDate(expiryDay.getUTCDate() + 1);
    const expiresAt = marketMidnight(expiryDay, code);
    if (verified && +expiresAt <= Date.now()) throw new BadRequestException('Expired stock cannot be verified as sellable.');
    const reason = line(data.reason ?? '', 'receipt reference or reason', 500) || 'Stock added';
    const receiptKey= data.receiptKey===undefined?randomUUID():line(data.receiptKey,'receipt reference',80,true);
    const movementRef=JSON.stringify(['receipt',code,receiptKey]);
    const pendingRef=JSON.stringify(['pending-receipt',code,receiptKey]);
    return this.transaction(async session => {
      if (warehouseId === shopStockLocation) await this.ensureShopStock(code, session);
      if (warehouseId && !await this.db.collection('market_warehouses').findOne({ marketCode: code, code: warehouseId, active: true }, { session })) throw new BadRequestException('Choose an active warehouse in this market.');
      if (!await this.db.collection('products').findOne({ _id: this.id(productId), deletedAt: { $exists: false } }, { session })) throw new NotFoundException('Product not found.');
      const key = { marketCode: code, productId, warehouseId, batch };
      const events=this.db.collection('inventory_events');
      const sameIntake={productId,batch,quantity:received,reason,expiry};
      const pending=await events.findOne({movementRef:pendingRef},{session});
      if(pending&&Object.entries(sameIntake).some(([field,value])=>pending[field]!==value))throw new ConflictException('This intake reference already belongs to different stock.');
      const prior=await events.findOne({movementRef},{session});
      if(prior){
        if(prior.productId===productId&&prior.warehouseId===warehouseId&&prior.batch===batch&&prior.reason===reason&&prior.quantity===received&&prior.delta===verified&&prior.damagedDelta===damaged&&prior.expiry===expiry)return {received};
        if(!warehouseId&&pending?.resolvedAt)return {received,pending:false};
        throw new ConflictException('This receipt reference has already been used for different quantities or batch details.');
      }
      if(!warehouseId){
        if(verified||damaged)throw new BadRequestException('Assign a warehouse before confirming inspection.');
        if(!pending){
          await events.insertOne({...sameIntake,movementRef:pendingRef,receiptKey,marketCode:code,type:'receipt_pending',actor,createdAt:new Date()},{session});
          await this.audit('market_stock_intake_pending',code,actor,productId,reason,session,{batch,received});
        }
        return {received,pending:true};
      }
      const existing = await this.lots().findOne(key, { session });
      if (existing && (existing.expiresOn || new Date(+existing.expiresAt - 86400000).toISOString().slice(0,10)) !== expiry) throw new BadRequestException('This lot already has a different expiry date.');
      const quarantined = received - verified - damaged;
      await this.lots().updateOne(key, { $setOnInsert: { reserved: 0, dispatched: 0 }, $set: { expiresOn: expiry, expiresAt }, $inc: { received, verified, damaged, quarantined } }, { upsert: true, session });
      await this.movement(key,{movementRef,type:'received',quantity:received,delta:verified,damagedDelta:damaged,quarantinedDelta:quarantined,actor,reason,expiry},session);
      if(pending)await events.updateOne({_id:pending._id},{$set:{resolvedAt:new Date(),warehouseId}},{session});
      await this.audit('market_stock_received', code, actor, productId, reason, session, { warehouseId, batch, received, verified, damaged, quarantined });
      return { received };
    });
  }
  async adjust(code: Market, lotId: string, body: unknown, actor: string) {
    const data = fields(body, ['quantity', 'action', 'reason', 'targetLotId']);
    const quantity = whole(data.quantity, 'quantity', 1), reason = line(data.reason, 'adjustment reason', 500, true);
    const action = data.action;
    if(action==='verify_return')return this.verifyReturn(code,this.id(lotId),this.id(String(data.targetLotId ?? '')),quantity,reason,actor);
    if (!quantity || (action !== 'release' && action !== 'quarantine' && action !== 'damage')) throw new BadRequestException('Choose a valid stock adjustment.');
    const increase = action === 'release' ? 'verified' : action === 'quarantine' ? 'quarantined' : 'damaged';
    const decrease = action === 'release' || action === 'damage' ? 'quarantined' : 'verified';
    return this.transaction(async session => {
      const filter = { _id: this.id(lotId), marketCode: code };
      const lot = await this.lots().findOne(filter, { session });
      if (!lot) throw new NotFoundException('Lot not found in this market.');
      if(/^return-[0-9a-f]{24}$/i.test(lot.batch))throw new BadRequestException('Use the return inspection or verified return action for this lot.');
      const available = decrease === 'verified' ? lot.verified - lot.reserved : lot.quarantined;
      if (quantity > available || action === 'release' && +lot.expiresAt <= Date.now()) throw new BadRequestException('This lot does not have enough eligible stock.');
      await this.lots().updateOne(filter, { $inc: { [decrease]: -quantity, [increase]: quantity } }, { session });
      await this.movement(lot,{movementRef:randomUUID(),type:action,quantity,delta:action==='release'?quantity:action==='quarantine'?-quantity:0,
        quarantinedDelta:action==='quarantine'?quantity:-quantity,damagedDelta:action==='damage'?quantity:0,actor,reason},session);
      await this.audit('market_stock_adjusted', code, actor, lotId, reason, session, { quantity, action });
      return { saved: true };
    });
  }
  private async verifyReturn(code:Market, holdId:Types.ObjectId, batchId:Types.ObjectId, quantity:number, reason:string, actor:string) {
    return this.transaction(async session=>{
      const hold=await this.lots().findOne({_id:holdId,marketCode:code},{session});
      if(!hold || !/^return-[0-9a-f]{24}$/i.test(hold.batch) || quantity>hold.quarantined) throw new BadRequestException('Choose a return with enough units in quarantine.');
      const item=await this.db.collection('order_returns').findOne({_id:this.id(hold.batch.slice(7)),marketCode:code,productId:hold.productId,disposition:'quarantine'},{session});
      if(!item) throw new BadRequestException('This return has no recorded inspection.');
      const order=await this.db.collection('orders').findOne({_id:this.id(item.orderId),marketCode:code,warehouseId:hold.warehouseId,stockDisposition:'dispatched'},{session});
      const maximum=(order?.lines as MarketOrderAllocation['lines']|undefined)?.find(line=>line.productId===hold.productId)?.allocations.find(allocation=>String(allocation.lotId)===String(batchId))?.qty;
      const batch=await this.lots().findOne({_id:batchId,marketCode:code,warehouseId:hold.warehouseId,productId:hold.productId,expiresAt:{$gt:new Date()}},{session});
      const location=await this.db.collection('market_warehouses').findOne({marketCode:code,code:hold.warehouseId,active:true},{session});
      const published=await this.db.collection('products').findOne({_id:this.id(hold.productId),status:'published',deletedAt:{$exists:false}},{session,projection:{_id:1}});
      if(!batch || !maximum || !location || !published)throw new BadRequestException('Use an unexpired original batch for a published product at the active dispatch warehouse.');
      const balances=this.db.collection<{_id:string;quantity:number}>('market_return_restock');
      const key=JSON.stringify([String(order?._id),hold.productId,String(batchId)]);
      const prior=await balances.findOne({_id:key},{session});
      if((prior?.quantity ?? 0)+quantity>maximum)throw new BadRequestException('This adjustment exceeds the quantity originally dispatched from this batch.');
      await this.lots().updateOne({_id:holdId,marketCode:code},{$inc:{quarantined:-quantity}},{session});
      await this.lots().updateOne({_id:batchId,marketCode:code},{$inc:{verified:quantity}},{session});
      await balances.updateOne({_id:key},{$inc:{quantity}},{session,upsert:true});
      const shared={quantity,actor,reason,orderId:item.orderId,returnId:String(item._id)};
      const movementRef=randomUUID();
      await this.movement(hold,{...shared,movementRef:movementRef+':hold',type:'return_released_from_quarantine',delta:0,quarantinedDelta:-quantity},session);
      await this.movement(batch,{...shared,movementRef:movementRef+':original',type:'return_verified',delta:quantity},session);
      await this.audit('return_restock_verified',code,actor,String(holdId),reason,session,{batchId:String(batchId),quantity,caseId:String(item._id)});
      return {saved:true};
    });
  }
  async availableWarehouses(code: Market, bag: BagLine[], session?: ClientSession) {
    const lots = await this.activeLots(code, bag.map(item => item.productId), session);
    const warehouses = await this.warehouses(code, session);
    return { lots, warehouses: warehouses.filter(row => this.canDispatchWarehouse(row) && bag.every(item => lots.filter(lot => lot.warehouseId === row.code && lot.productId === item.productId).reduce((n, lot) => n + lot.verified - lot.reserved, 0) >= item.qty)) };
  }
  async reserve(code: Market, bag: BagLine[], session: ClientSession, warehouseId: string|undefined, orderId:string, actor:string) {
    const ids = bag.map(item => item.productId);
    const products = await this.db.collection<MarketProduct & { name: string; sku?: string; image?: string; weightGrams?: number }>('products').find({ _id: { $in: ids.map(id => this.id(id)) }, status: 'published', deletedAt: { $exists: false } }, { session }).toArray();
    const priced = await this.publicProducts(code, products, session);
    const { lots, warehouses } = await this.availableWarehouses(code, bag, session);
    const warehouse = warehouses.find(row => !warehouseId || row.code === warehouseId);
    if (!warehouse) throw new BadRequestException('A local warehouse does not have enough verified stock for this bag.');
    await this.db.collection('market_warehouses').updateOne({ _id: warehouse._id }, { $inc: { reservationVersion: 1 } }, { session });
    const lines = [];
    for (const item of bag) {
      const product = priced.find(row => String(row._id) === item.productId);
      if (!product || product.pricePence === null) throw new BadRequestException('The selected market does not have a price for this product.');
      await this.db.collection('products').updateOne({ _id: product._id }, { $inc: { marketReservationVersion: 1 } }, { session });
      let remaining = item.qty;
      const allocations: MarketAllocation[] = [];
      for (const lot of lots.filter(row => row.warehouseId === warehouse.code && row.productId === item.productId)) {
        const qty = Math.min(remaining, lot.verified - lot.reserved);
        await this.lots().updateOne({ _id: lot._id, marketCode: code }, { $inc: { reserved: qty } }, { session });
        await this.movement(lot,{movementRef:orderId+':reserve:'+String(lot._id),type:'reserved',quantity:qty,delta:0,reservedDelta:qty,orderId,actor,reason:'Checkout stock reservation'},session);
        allocations.push({ lotId: lot._id, qty });
        remaining -= qty;
        if (!remaining) break;
      }
      lines.push({ ...item, allocations, name: product.name, sku:product.sku, pricePence: product.pricePence, image: product.image || '', weightGrams: product.weightGrams });
    }
    return { lines, warehouseId: String(warehouse.code), warehouseName: String(warehouse.name) };
  }
  async moveOrderStock(order: MarketOrderAllocation, dispatch: boolean, session: ClientSession, orderId:string, actor:string, reason:string) {
    for (const item of order.lines) for (const allocation of item.allocations) {
      const { qty, lotId } = allocation;
      const result = await this.lots().findOneAndUpdate({ _id: lotId, marketCode: order.marketCode, warehouseId: order.warehouseId, productId: item.productId, reserved: { $gte: qty }, ...(dispatch ? { expiresAt: { $gt: new Date() }, verified: { $gte: qty } } : {}) }, { $inc: { reserved: -qty, ...(dispatch ? { verified: -qty, dispatched: qty } : {}) } }, { session, includeResultMetadata: true });
      if (!result.value) throw new BadRequestException('An allocated batch is expired or no longer holds the reserved stock.');
      const type=dispatch?'dispatched':'reservation_released';
      await this.movement(result.value,{movementRef:orderId+':'+type+':'+String(lotId),type,quantity:qty,delta:dispatch?-qty:0,reservedDelta:-qty,actor,orderId,reason},session);
    }
  }
  async receiveReturn(order: { marketCode: Market; warehouseId: string }, item:ReturnReceipt, session: ClientSession, actor:string, reason:string) {
    const lot={marketCode:order.marketCode,productId:item.productId,warehouseId:order.warehouseId,batch:'return-'+item._id};
    await this.lots().insertOne({
      ...lot,
      expiresAt: new Date(0), received: 0, verified: 0, reserved: 0, dispatched: 0,
      damaged:0,quarantined:item.quantity,returnInspected:false,
    }, { session });
    await this.movement(lot,{movementRef:lot.batch,type:'return_quarantined',quantity:item.quantity,delta:0,
      quarantinedDelta:item.quantity,actor,reason,orderId:item.orderId,returnId:String(item._id)},session);
  }
  async inspectReturn(order: { marketCode: Market; warehouseId: string }, item:ReturnReceipt, disposition:string, session:ClientSession, actor:string, reason:string) {
    if(disposition==='sellable')throw new BadRequestException('Quarantine the return, then verify its batch and expiry before releasing it for sale.');
    const lot={marketCode:order.marketCode,productId:item.productId,warehouseId:order.warehouseId,batch:'return-'+item._id};
    if(!await this.lots().findOne(lot,{session}))await this.receiveReturn(order,item,session,actor,'Earlier receipt reconciled at inspection');
    if(disposition==='damaged'){
      const result=await this.lots().updateOne({...lot,quarantined:{$gte:item.quantity}},{$inc:{quarantined:-item.quantity,damaged:item.quantity}},{session});
      if(!result.matchedCount)throw new ConflictException('Review the number of units held in quarantine before recording damage.');
      await this.movement(lot,{movementRef:lot.batch+':damage',type:'return_damaged',quantity:item.quantity,delta:0,
        quarantinedDelta:-item.quantity,damagedDelta:item.quantity,actor,reason,orderId:item.orderId,returnId:String(item._id)},session);
    }
    await this.lots().updateOne(lot,{$set:{returnInspected:true}},{session});
  }
  async stockHistory(code:Market, query:Record<string,string>, access:{orders:boolean;returns:boolean}) {
    if(Object.values(query).some(value=>typeof value!=='string'))throw new BadRequestException('Choose valid stock filters.');
    if(query.orderId&&!access.orders||query.returnId&&!access.returns)throw new ForbiddenException('You do not have access to this related record.');
    const scope={marketCode:code,movementRef:{$type:'string'}};
    const recordFilter={
      ...(query.productId?{productId:String(this.id(query.productId))}:{}),
      ...(query.warehouseId?{warehouseId:line(query.warehouseId,'warehouse',80,true)}:{}),
    };
    const history=this.db.collection('inventory_events');
    const totalScope={...scope,...recordFilter};
    const q=query.q?.trim().slice(0,100).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const filter={...totalScope,
      ...(query.type?{type:line(query.type,'stock action',80,true)}:{}),
      ...(query.batch?{batch:line(query.batch,'batch',100,true)}:{}),
      ...(query.orderId&&access.orders?{orderId:String(this.id(query.orderId))}:{}),
      ...(query.returnId&&access.returns?{returnId:String(this.id(query.returnId))}:{}),
      ...(q?{$or:['sku','batch','reason'].map(field=>({[field]:{$regex:q,$options:'i'}}))}:{}),
    };
    const page=Math.min(100000,Math.max(1,Math.trunc(Number(query.page)||1)));
    const limit=query.page?25:50;
    const [items,total,unfilteredTotal,types]=await Promise.all([
      history.find(filter,{projection:{productId:1,sku:1,marketCode:1,warehouseId:1,batch:1,quantity:1,type:1,delta:1,reservedDelta:1,
        orderId:1,returnId:1,actor:1,movementRef:1,reason:1,createdAt:1}})
        .sort({createdAt:-1,_id:-1}).skip((page-1)*limit).limit(limit).toArray(),
      history.countDocuments(filter),history.countDocuments(totalScope),history.distinct('type',totalScope),
    ]);
    return {items,total,unfilteredTotal,types,page,limit};
  }
  async stockBatches(code:Market,query:Record<string,string>) {
    if(Object.values(query).some(value=>typeof value!=='string'))throw new BadRequestException('Choose valid batch filters.');
    const filter={marketCode:code,
      ...(query.productId?{productId:String(this.id(query.productId))}:{}),
      ...(query.warehouseId?{warehouseId:line(query.warehouseId,'warehouse',80,true)}:{}),
      ...(query.lotId?{_id:this.id(query.lotId)}:{}),
      ...(query.batch?{batch:line(query.batch,'batch',100,true)}:{}),
    };
    const page=Math.min(100000,Math.max(1,Math.trunc(Number(query.page)||1)));
    const [items,total]=await Promise.all([
      this.lots().find(filter).sort({expiresAt:1,_id:1}).skip((page-1)*25).limit(25).toArray(),
      this.lots().countDocuments(filter),
    ]);
    return {items,total,page};
  }
  async productSummary(code:Market, productId:string, owner:boolean) {
    const product=await this.db.collection<MarketProduct>('products').findOne({_id:this.id(productId),deletedAt:{$exists:false}});
    if(!product)throw new NotFoundException('Product not found.');
    const productKey=String(product._id);
    const [listing,items]=await Promise.all([
      this.catalog().findOne({marketCode:code,productId:productKey},{projection:{price:1,publishedListing:1,priceUpdatedAt:1}}),
      this.db.collection('audit_logs').find({recordId:productKey,...(owner?{$or:[{marketCode:code},{marketCode:{$exists:false},kind:'products'}]}:{marketCode:code}),action:{$in:['market_price_changed','market_listing_draft','market_listing_publish','market_listing_restore','product_created','product_updated']}},
        {projection:{action:1,createdAt:1,reason:1,marketCode:1}}).sort({createdAt:-1,_id:-1}).limit(10).toArray(),
    ]);
    const price=listing?.price??(code==='GB'?openingProduct(product.slug)?.price??null:null);
    return {price,currency:markets[code].currency,priceUpdatedAt:listing?.priceUpdatedAt,items};
  }
  async picking(code:Market,warehouseId:string,lines:(MarketOrderAllocation['lines'][number]&{name?:string})[],session?:ClientSession) {
    const sample=lines.flatMap(item=>item.allocations||[]);
    const lots=await this.lots().find({marketCode:code,warehouseId,_id:{$in:sample.map(item=>item.lotId)}},{session}).toArray();
    const products=await this.db.collection('products').find({_id:{$in:lines.map(item=>this.id(item.productId))}},{projection:{sku:1},session}).toArray();
    const now=Date.now();
    return lines.flatMap(item=>(item.allocations||[]).map(allocation=>{
      const lot=lots.find(row=>String(row._id)===String(allocation.lotId) && row.productId===item.productId);
      return {lotId:String(allocation.lotId),productId:item.productId,warehouseId,name:item.name,sku:products.find(row=>String(row._id)===item.productId)?.sku,
        batch:lot?.batch,expiry:lot?.expiresOn,qty:allocation.qty,expired:!lot || +lot.expiresAt<=now,
        available:Boolean(lot && +lot.expiresAt>now && lot.verified>=allocation.qty && lot.reserved>=allocation.qty)};
    }));
  }
  async ingredients(code: Market, productId: string) {
    this.id(productId);
    const draft = await this.catalog().findOne({ marketCode: code, productId });
    if (!draft?.inci) throw new NotFoundException('Ingredient draft has not been imported for this product.');
    return { text: draft.inci, source: draft.source, status: draft.inciStatus };
  }
  async launchReadiness(code: Market, card?:{liveCheckout:boolean;providerVerified:boolean}) {
    const [settings, warehouses, products, policies, business, payment, bank, notificationSettings, mail, team] = await Promise.all([
      this.settings(code), this.warehouses(code),
      this.db.collection<MarketProduct & {name:string;status:string}>('products').find({slug:{$in:Object.keys(opening)},deletedAt:{$exists:false}}).toArray(),
      this.db.collection('store_policies').find({publishedAt:{$type:'date'},body:{$type:'string'}},{projection:{_id:1}}).toArray(),
      this.store.get('business'),this.store.get('payment'),
      code==='GB'?this.db.collection<{_id:string;draft?:unknown}>(bankSettingsCollection).findOne({_id:'GB'},{projection:{draft:1}}):null,
      this.store.get('notifications'),this.notifications.setupStatus(),
      this.db.collection('market_staff').aggregate([
        {$match:{['assignments.'+code]:{$in:['operations','orders','inventory','finance']}}},
        {$lookup:{from:'users',localField:'_id',foreignField:'_id',as:'member'}},
        {$match:{'member.role':'MARKET_STAFF','member.staffStatus':{$nin:['invited','suspended','revoked']}}},
        {$limit:1},{$project:{_id:1}},
      ]).next(),
    ]);
    const catalogue = await this.publicProducts(code, products);
    const published = catalogue.filter(product=>product.status==='published');
    const enabledWarehouses = warehouses.filter(row=>row.active && row.dispatchEnabled!==false && row.addressConfirmed===true && row.developmentOnly!==true);
    const local = settings?.deliveryPolicy;
    const activeServices = local?.services.filter(service=>service.active && enabledWarehouses.some(row=>row.code===service.warehouseId) &&
      local.couriers.some(courier=>courier.active && courier.id===service.courierId)) ?? [];
    const missing = Object.keys(opening).filter(slug=>!published.some(product=>product.slug===slug && typeof product.pricePence==='number' && product.pricePence>0));
    const openLots = await this.activeLots(code,published.map(product=>String(product._id)));
    const missingStock = Object.keys(opening).filter(slug=>!published.some(product=>product.slug===slug &&
      openLots.some(lot=>lot.productId===String(product._id) && enabledWarehouses.some(row=>row.code===lot.warehouseId))));
    const missingPolicies = ['terms','privacy','returns'].filter(key=>!policies.some(row=>String(row._id)===key));
    const hasContact = Boolean(business.value.address && business.value.supportEmail && business.value.supportPhone);
    type State = 'ready'|'missing'|'sandbox'|'external'|'review';
    const check = (id:string,title:string,state:State,detail:string,target?:string) => ({id,title,state,detail,target});
    const shippingReview = this.reviewWorkspace() ? 'sandbox' : 'review';
    const codReady = local?.cod?.enabled && activeServices.some(service=>service.courierId===local.cod?.courierId&&service.codContracted!==false);
    const bankDraft=Boolean(bank?.draft||payment.value.bankInstructions);
    const orderEmailsReady=Boolean(notificationSettings.value.events.includes('placed')&&mail.domainVerified&&(mail.deliveryAcceptedAt||mail.launchDeliveryVerifiedAt));
    return {code, currency:markets[code].currency, liveCheckout:card?.liveCheckout??false, checks:[
      check('prices','Published prices',missing.length?'missing':'ready',
        missing.length?'Publish each LUMICLEAR product and enter its approved '+markets[code].currency+' price. No currency conversion is used.':'Both published LUMICLEAR products have a local '+markets[code].currency+' price.','Market pricing'),
      check('stock','Verified stock',missingStock.length?'missing':'ready',
        missingStock.length?'Receive and verify unexpired stock for both products at an active local warehouse. Planned allocations are recorded separately.':'Both products have verified sellable stock at active locations.','Inventory'),
      check('warehouse','Domestic warehouse',enabledWarehouses.length?'ready':'missing',
        enabledWarehouses.length?'An active local warehouse has an owner-confirmed dispatch address.':'Confirm the real warehouse address and enable dispatch. Development locations cannot satisfy this requirement.','Warehouses'),
      check('shipping','Delivery services and couriers',activeServices.length?(card?.liveCheckout?'ready':shippingReview):'missing',
        activeServices.length?'Delivery services are saved. Confirm the courier agreement, routes, rates and estimates before activation.':'Add an active courier and service with coverage, rate, estimate and domestic warehouse.','Shipping'),
      ...(code==='GB'?[check('free-shipping','Free UK delivery',local?.freeDelivery?shippingReview:'review',local?.freeDelivery?'A draft rule is saved. Confirm the calculation basis and eligible services for launch.':'Confirm the basis and exclusions for the proposed threshold over £50.','Shipping'),
        check('bank','Bank transfer',bankDraft?'review':'missing',bankDraft?'Details are saved privately. Confirm the process for checking cleared funds before use.':'Provide approved bank instructions and assign responsibility for checking cleared funds.','Bank transfer')]:
        [check('cod','Cash on delivery',codReady?shippingReview:'missing',
          codReady?'A collection policy is saved. Confirm the courier agreement and settlement evidence before activation.':'Record the approved collection partner, coverage, limits, fees and finance reconciliation policy.','Cash on delivery')]),
      check('gateway','Online card payments',card?.providerVerified?'ready':'external',code==='GB'
        ? card?.providerVerified?'The UK Stripe account and signed payment updates have been verified.':'Add Stripe live keys, check the Stripe account and verify payment updates.'
        : 'Connect and verify an approved Bangladesh merchant provider.','Payment methods'),
      check('tax','Tax and duties',settings?.taxApproval?'ready':'review',settings?.taxApproval?'The owner recorded the approved treatment.':settings?.taxDraft?.treatment && settings.taxDraft.treatment!=='unconfirmed'?'A local tax draft is awaiting approval.':'Confirm local tax treatment, applicable rates and duties with the business owner.','Taxes & currency'),
      check('business','Official company and support details',hasContact?'ready':'missing',
        hasContact?'Business address, support email and phone are recorded.':'Enter the approved registered address, support email and telephone number.','Business information'),
      check('policies','Reviewed customer policies',missingPolicies.length?'missing':'ready',
        missingPolicies.length?'Publish approved '+missingPolicies.join(', ')+' policies.':'Terms, privacy and returns policies have published revisions.','Policies'),
      check('email','Order emails',orderEmailsReady?'ready':mail.mailConfigured?'review':'external',
        orderEmailsReady?'The sending domain is verified and the mail server has accepted an order update.':mail.mailConfigured?'Verify the approved sending address and record mail server acceptance.':'Configure a verified sender and choose the customer updates to send.','Notifications'),
      check('staff','Local operating team',team?'review':'missing',team?'Local staff assignments are recorded. Confirm named coverage for operations and finance.':'Invite named staff for the local operation, inventory and finance roles.','Staff & permissions'),
      check('approval','Owner launch approval','external','Obtain written approval after checkout, delivery and refund rehearsals and the final content review.'),
    ]};
  }
  async analytics(code:Market,requestedDays?:string) {
    const days=requestedDays===undefined?30:Number(requestedDays);
    if(![7,30,90].includes(days))throw new BadRequestException('Choose a 7, 30 or 90 day range.');
    const {currency,timeZone}=markets[code];
    const now=new Date(), local=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const start=marketMidnight(new Date(+new Date(local+'T00:00:00Z')-(days-1)*86400000),code);
    const scope={marketCode:code,currency,sandbox:{$ne:true}};
    const [report]=await this.db.collection('orders').aggregate([
      {$match:{...scope,createdAt:{$gte:start,$lte:now}}},
      {$facet:{
        sales:[{$match:{paymentStatus:'paid'}},{$group:{_id:null,paid:{$sum:1},gross:{$sum:{$ifNull:['$subtotalPence',0]}},discounts:{$sum:{$ifNull:['$discountPence',0]}},
          refunds:{$sum:{$cond:[{$eq:['$refundVerified',true]},{$ifNull:['$refundedPence',0]},0]}},net:{$sum:netMerchandise}}}],
        statuses:[{$group:{_id:'$status',count:{$sum:1}}},{$sort:{count:-1,_id:1}}],
        payment:[{$group:{_id:'$paymentStatus',count:{$sum:1}}},{$sort:{count:-1,_id:1}}],
        products:[{$match:{paymentStatus:'paid'}},{$unwind:'$lines'},{$group:{_id:'$lines.productId',name:{$last:'$lines.name'},quantity:{$sum:'$lines.qty'}}},{$sort:{quantity:-1,_id:1}},{$limit:10}],
      }},
    ]).toArray();
    const outstanding=await this.db.collection('orders').countDocuments({...scope,codReconciliation:{$in:['awaiting_reconciliation','collection_exception']}});
    return {currency,timeZone,days,start,end:now,payoutDataAvailable:false,outstanding, sales:report?.sales[0]??{paid:0,gross:0,discounts:0,refunds:0,net:0},statuses:report?.statuses??[],payment:report?.payment??[],products:report?.products??[]};
  }
  async overview(code: Market, include: MarketRole[], owner = false, actor?:string) {
    const rights=effective(include);
    const can=(capability:Capability)=>owner||rights.includes(capability);
    const seeOrders = can('orders.read');
    const seeStock = can('stock.read');
    const seeFinance = can('finance.read');
    const seeSupport = can('support.read');
    const seeShipping = can('shipping.read');
    const seePayments = can('payments.read');
    const seeCatalog = can('catalog.read');
    const seeReturns = can('returns.manage')||can('refund.approve');
    const isolated=sandboxCheckoutEnabled(this.db.host);
    const filter = {...marketOrderFilter(code),...(isolated?{}:{sandbox:{$ne:true}})}, collection = this.db.collection('orders');
    const now = new Date();
    const expiryReviewUntil = new Date(now.getTime() + 90 * 86400000);
    const localDate = new Intl.DateTimeFormat('en-CA',{timeZone:markets[code].timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const today=marketMidnight(new Date(localDate+'T00:00:00Z'),code);
    const [settings, warehouses, products, catalog, lots, stockTotals, orders, statuses, support, returns, promotionDrafts, audit, inventorySettings, pendingStock] = await Promise.all([
      this.settings(code), seeShipping||seeStock||seePayments ? this.warehouses(code) : [],
      seeCatalog||seeStock ? this.db.collection('products').find({ deletedAt: { $exists: false }, status: { $in: ['published','draft'] } }, { projection: { name: 1, slug: 1, sku: 1, status: 1, image:1, ...(seeCatalog?{description:1,category:1,weightGrams:1}:{}) } }).sort({ name: 1 }).toArray() : [],
      seeCatalog||seeStock ? this.catalog().find({ marketCode: code }, { projection: { inci: 0 } }).toArray() : [],
      seeStock ? this.lots().find({ marketCode: code }).sort({ expiresAt: 1 }).limit(500).toArray() : [],
      seeStock ? this.lots().aggregate([
        { $match: { marketCode: code } },
        { $group: { _id: { product: '$productId', warehouse: '$warehouseId' },
          received: { $sum: '$received' }, reserved: { $sum: '$reserved' }, verified: { $sum: '$verified' },
          quarantined: { $sum: '$quarantined' }, damaged: { $sum: '$damaged' }, dispatched: { $sum: '$dispatched' },
          available: { $sum: { $cond: [{ $gt: ['$expiresAt',now] }, { $subtract: ['$verified','$reserved'] }, 0] } },
          expiring: { $sum: { $cond: [{ $and: [{ $gt: ['$verified',0] }, { $lte: ['$expiresAt',expiryReviewUntil] }] }, 1, 0] } },
        } },
      ]).toArray() : [],
      seeOrders ? collection.aggregate([
        { $match: filter }, { $group: { _id: null, orders: { $sum: 1 }, sandbox: { $sum: { $cond: ['$sandbox', 1, 0] } },
          placedToday:{$sum:{$cond:[{$gte:['$createdAt',today]},1,0]}},
          awaitingPacking:{$sum:{$cond:[{$and:[{$in:['$status',['pending','processing']]},{$eq:[{$ifNull:['$packing.completedAt',null]},null]},{$eq:[{$ifNull:['$packing.issue',null]},null]},{$ne:['$paymentReviewRequired',true]},{$or:[{$in:['$paymentStatus',['paid','sandbox_confirmed']]},{$eq:['$paymentMethod','CASH_ON_DELIVERY']}]}]},1,0]}},
          packing:{$sum:{$cond:[{$and:[{$eq:['$status','processing']},{$ne:[{$ifNull:['$packing.completedAt',null]},null]},{$eq:[{$ifNull:['$shipment.issue',null]},null]}]},1,0]}},
          deliveryIssues:{$sum:{$cond:[{$or:[{$and:[{$eq:['$status','dispatched']},{$in:['$deliveryState',['attempted','failed','returned_to_sender','lost','damaged','delayed','refused']]}]},{$and:[{$eq:['$status','processing']},{$ne:[{$ifNull:['$shipment.issue',null]},null]}]}]},1,0]}},
          codAwaiting:{$sum:{$cond:[{$and:[{$eq:['$currency',markets[code].currency]},{$in:['$codReconciliation',['awaiting_reconciliation','collection_exception']]}]},1,0]}},
          awaitingOnlinePayment:{$sum:{$cond:[{$and:[{$in:['$paymentStatus',['pending','unpaid','failed']]},{$ne:['$status','cancelled']},{$ne:['$paymentMethod','CASH_ON_DELIVERY']}]},1,0]}},
          paymentReview:{$sum:{$cond:[{$eq:['$paymentReviewRequired',true]},1,0]}},
          fulfilment: { $sum: { $cond: [{ $in: ['$status', ['pending','processing']] }, 1, 0] } },
          outstanding: { $sum: { $cond: [{ $and: [{ $in: ['$paymentStatus', ['pending','unpaid','failed']] }, { $ne: ['$status','cancelled'] }] }, 1, 0] } },
          revenue: { $sum: { $cond: [{ $and: [{ $ne: ['$sandbox',true] }, { $eq: ['$currency',markets[code].currency] }, { $eq: ['$paymentStatus','paid'] } ] }, netMerchandise, 0] } } } },
      ]).next() : null,
      seeOrders ? collection.aggregate([{ $match: filter }, { $group: { _id: { $ifNull: ['$status','not_recorded'] }, count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }]).toArray() : [],
      seeSupport ? this.db.collection('enquiries').countDocuments({ marketCode: code, status: { $in: ['new','open','pending'] } }) : null,
      seeReturns ? this.db.collection('order_returns').aggregate<{_id:string;total:number}>([
        {$match:{marketCode:code,...(isolated?{}:{sandbox:{$ne:true}}),status:{$in:['requested','received','inspected','refund_approved']}}},
        {$group:{_id:'$status',total:{$sum:1}}},
      ]).toArray() : [],
      can('promotions.read') ? this.db.collection('promotions').countDocuments({marketCode:code,status:'draft'}) : null,
      owner || actor ? this.db.collection('audit_logs').find({ marketCode: code,...(owner?{}:{actor}) }, { projection: { action:1,reason:1,createdAt:1 } }).sort({ createdAt: -1 }).limit(12).toArray() : [],
      seeStock?this.store.get('inventory'):null,
      can('stock.receive')?this.db.collection('inventory_events').find({marketCode:code,type:'receipt_pending',resolvedAt:{$exists:false}},
        {projection:{productId:1,batch:1,quantity:1,expiry:1,reason:1,receiptKey:1}}).sort({createdAt:-1}).limit(50).toArray():[],
    ]);
    const rows = products.map(product => {
      const saved = catalog.find(row => row.productId === String(product._id)), plan = openingProduct(product.slug);
      const stock = stockTotals.filter(row => row._id.product === String(product._id));
      const sum = (field: keyof Lot) => stock.reduce((total, lot) => total + Number(lot[field]), 0);
      const price=saved?.price ?? (code === 'GB' ? plan?.price ?? null : null);
      const canSell=product.status==='published'&&saved?.publishedListing?.visible!==false&&price!==null;
      const byWarehouse=stock.map(row=>{
        const warehouse=warehouses.find(w=>w.code===row._id.warehouse);
        const ready=Boolean(warehouse&&this.canDispatchWarehouse(warehouse));
        return {id:row._id.warehouse,onHand:row.verified+row.quarantined+row.damaged,ready:ready?row.available:0,
          held:row.reserved,onHold:row.quarantined,dispatchEligible:ready};
      });
      const available=byWarehouse.reduce((total,row)=>total+row.ready,0);
      return { ...product, price, planned: saved?.planned ?? plan?.planned ?? 0, plannedExpiry: saved?.plannedExpiry ?? plan?.expiry, inciStatus: saved?.inciStatus, received: sum('received'), reserved: sum('reserved'), verified: sum('verified'), quarantined: sum('quarantined'), damaged: sum('damaged'), dispatched: sum('dispatched'), available,
        ...(seeStock?{byWarehouse,onHand:sum('verified')+sum('quarantined')+sum('damaged'),singleWarehouse:Math.max(0,...byWarehouse.map(row=>row.ready)),expiring:stock.reduce((total,lot)=>total+lot.expiring,0),
          low:canSell&&available>0&&Boolean(inventorySettings?.revision&&available<=inventorySettings.value.lowStock)}:{}),
        canSell,
        ...(seeCatalog?{priceUpdatedAt:saved?.priceUpdatedAt,listingDraft:saved?.listingDraft,listingRevision:saved?.listingRevision ?? 0,listingPublished:Boolean(saved?.publishedListing)}:{}) };
    });
    const incomplete = [...launchDependencies];
    if (seeCatalog&&(!rows.filter(row => row.planned).every(row => row.price !== null) || !rows.some(row => row.planned))) incomplete.unshift('Approved local product prices');
    if (seeShipping&&!warehouses.some(row => row.active && row.addressConfirmed===true && row.developmentOnly!==true)) incomplete.unshift('Actual warehouse and dispatch addresses');
    const readyServices = settings?.deliveryPolicy?.services.filter(service => service.active && warehouses.some(row => this.canDispatchWarehouse(row) && row.code === service.warehouseId) && settings.deliveryPolicy?.couriers.some(courier => courier.active && courier.id === service.courierId));
    const hasDelivery = settings?.deliveryPolicy ? Boolean(readyServices?.length) : Boolean(settings?.delivery);
    if (seeShipping&&!hasDelivery) incomplete.unshift('Approved courier, delivery charge and delivery estimate');
    if (seeStock&&!rows.every(row => !row.planned || row.available > 0)) incomplete.unshift('Verified stock receipts, quantity and batch details');
    incomplete.push('Approved payment and merchant providers', ...(code === 'BD' && !settings?.deliveryPolicy?.cod?.enabled ? ['Cash on delivery settlement partner'] : []));
    const sandboxConfigured = sandboxCheckoutEnabled(this.db.host) && Boolean(settings?.sandbox && hasDelivery);
    const status = sandboxConfigured ? 'Sandbox configured' : 'Setup incomplete';
    const deliveryPolicy = settings?.deliveryPolicy && (owner || seeFinance ? settings.deliveryPolicy : {
      couriers: settings.deliveryPolicy.couriers,
      services: settings.deliveryPolicy.services.map(({ rate: _rate, ...service }) => service),
      cod: null, freeDelivery: null,
    });
    const warehouseRows=warehouses.map(row=>{
      const {code,name,active,locationCode,dispatchEnabled,returnsEnabled,addressConfirmed,developmentOnly}=row;
      const details = can('warehouse.write') ? {
        address:row.address,addressDetails:row.addressDetails,stockLocation:row.stockLocation,team:row.team,
        manager:row.manager,contactName:row.contactName,contactPhone:row.contactPhone,
      } : {};
      return {code,name,active,locationCode,dispatchEnabled,returnsEnabled,addressConfirmed,developmentOnly,...details};
    });
    const visibleSettings=settings&&(seeShipping||seePayments) ? {
      sandbox:settings.sandbox,
      delivery:settings.delivery && (seeFinance ? settings.delivery : {name:settings.delivery.name,estimate:settings.delivery.estimate,courier:settings.delivery.courier}),
      deliveryPolicy:seeShipping?deliveryPolicy:deliveryPolicy?{couriers:[],services:[],cod:deliveryPolicy.cod,freeDelivery:null}:undefined,
      policyRevision:settings.policyRevision ?? 0,
    } : null;
    return { code, ...markets[code], status, sandboxConfigured, taxStatus:settings?.taxApproval?'Approved':'Awaiting approval', taxDraft:seeFinance?settings?.taxDraft??emptyTax:emptyTax, taxApproval:seeFinance?settings?.taxApproval:undefined,
      settings:visibleSettings,products:rows,warehouses:seeShipping||seeStock?warehouseRows:[],lots,statuses,testData:isolated,pendingStock,
      metrics:seeOrders?{orders:orders?.orders??0,sandbox:orders?.sandbox??0,placedToday:orders?.placedToday??0,awaitingPacking:orders?.awaitingPacking??0,packing:orders?.packing??0,deliveryIssues:orders?.deliveryIssues??0,fulfilment:orders?.fulfilment??0,
        ...(seeFinance?{codAwaiting:orders?.codAwaiting??0,outstanding:orders?.outstanding??0,revenue:orders?.revenue??0,awaitingOnlinePayment:orders?.awaitingOnlinePayment??0,paymentReview:orders?.paymentReview??0}:{})}:null,
      stockVisible:seeStock,support,returnWork:{
        review:can('returns.manage')?(returns.find(row=>row._id==='requested')?.total??0):null,
        inspection:can('returns.manage')?(returns.find(row=>row._id==='received')?.total??0):null,
        approval:can('refund.approve')?(returns.find(row=>row._id==='inspected')?.total??0):null,
        settlement:can('refund.approve')?(returns.find(row=>row._id==='refund_approved')?.total??0):null,
      },promotionDrafts,incomplete,audit };
  }
}
