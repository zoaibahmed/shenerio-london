import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { Connection, Types, Model } from "mongoose";
import { StoreSettingsService } from './store-settings.service';
import { choice, fields, line, whole } from './store-settings';
@Injectable()
export class CommerceService {
  constructor(
    @InjectConnection() readonly db: Connection,
    @InjectModel("Product") private productModel: Model<any>,
    private readonly settings: StoreSettingsService,
  ) {}
  id(value: string) {
    if (!Types.ObjectId.isValid(value))
      throw new BadRequestException("Invalid record reference");
    return new Types.ObjectId(value);
  }
  async onModuleInit() {
    await this.db
      .collection("carts")
      .createIndex({ tokenHash: 1 }, { unique: true });
    await this.db
      .collection("sessions")
      .createIndex({ token: 1 }, { unique: true });
    await this.db
      .collection("orders")
      .createIndex({ customerId: 1, createdAt: -1 });
    await this.db
      .collection("conversations")
      .createIndex({ status: 1, createdAt: -1 });
    await this.db
      .collection("password_resets")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.db
      .collection("mail_outbox")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.db
      .collection("products")
      .createIndex({ sku: 1 }, { unique: true });
    await this.db
      .collection("products")
      .createIndex({ slug: 1 }, { unique: true });
    await this.db
      .collection("sessions")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.db
      .collection("users")
      .createIndex({ email: 1 }, { unique: true });
    await this.db
      .collection("orders")
      .createIndex({ customerId: 1, idempotencyKey: 1 }, { unique: true });
    await this.db.collection('orders').createIndex({customerId:1,activeHostedCheckout:1},
      {unique:true,partialFilterExpression:{activeHostedCheckout:true}});
    await this.db
      .collection("subscribers")
      .createIndex({ email: 1 }, { unique: true });
  }
  async list(
    collection: string,
    search = "",
    page = 1,
    filter: Record<string, unknown> = {},
    sort = "newest",
    publicOnly = false,
  ) {
    page = Math.max(1, Math.floor(page) || 1);
    const query = {
      ...filter,
      ...(collection === "products" ? { deletedAt: { $exists: false } } : {}),
      ...(search
        ? {
            $or: ['name','sku'].map(key=>({[key]:{$regex:search.slice(0,150).replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),$options:'i'}})),
          }
        : {}),
    };
    return {
      items: await this.db
        .collection(collection)
        .find(query, { projection: publicOnly ? { password:0,stockByLocation:0,damaged:0,quarantine:0,expired:0 } : { password:0 } })
        .sort(sort==='name'?{name:1,_id:1}:sort==='stock'?{stock:1,_id:1}:{createdAt:-1,_id:-1})
        .skip((page - 1) * 25)
        .limit(25)
        .toArray(),
      total: await this.db.collection(collection).countDocuments(query),
      page,
    };
  }
  async product(id: string) {
    const product = await this.db
      .collection("products")
      .findOne({ _id: this.id(id), status: "published" }, { projection:{stockByLocation:0,damaged:0,quarantine:0,expired:0} });
    if (!product) throw new NotFoundException();
    return product;
  }
  async saveProduct(body: Record<string, unknown>, id?: string, actor?: string) {
    const allowed = ['name', 'slug', 'sku', 'description', 'image', 'pricePence', 'status', 'stock', 'expectedStock', 'stockReason', 'weightGrams'];
    if (!body || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) throw new BadRequestException('Unsupported product field');
    for (const key of ['name', 'slug', 'sku', 'description', 'image', 'stockReason']) {
      if (body[key] !== undefined && (typeof body[key] !== 'string' || String(body[key]).length > (key === 'stockReason' ? 500 : 10000))) throw new BadRequestException('Check the product text fields');
    }
    const details = { ...body };
    for (const key of ['name', 'slug', 'sku', 'image']) if (typeof details[key] === 'string') details[key] = String(details[key]).trim();
    for (const key of ['name', 'sku', 'slug']) if ((!id || details[key] !== undefined) && !details[key]) throw new BadRequestException('Product name, SKU and URL handle are required');
    if (details.slug !== undefined && !/^[a-z0-9-]{1,160}$/.test(String(details.slug))) throw new BadRequestException('Use lowercase letters, numbers and hyphens for the URL handle');
    if (String(details.name || '').length > 200 || String(details.sku || '').length > 100) throw new BadRequestException('Product name or SKU is too long');
    if (details.image) {
      const image = String(details.image), localUpload = (process.env.API_PUBLIC_URL || 'http://localhost:4000') + '/api/v1/uploads/';
      let safe = image.startsWith('/assets/') && !image.includes('..');
      try { const url = new URL(image); safe ||= url.protocol === 'https:' && !url.username && !url.password; } catch { /* A bundled asset path is also supported. */ }
      safe ||= process.env.NODE_ENV !== 'production' && image.startsWith(localUpload) && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(image);
      if (!safe || image.length > 2000) throw new BadRequestException('Use an HTTPS image link or an uploaded product photograph');
    }
    if (details.pricePence !== undefined && (!Number.isSafeInteger(details.pricePence) || Number(details.pricePence) < 0 || Number(details.pricePence) > 100000000)) throw new BadRequestException('Enter a valid price in whole pence');
    if (details.status !== undefined && !['draft', 'published', 'archived'].includes(String(details.status))) throw new BadRequestException('Choose a valid publication state');
    if (details.weightGrams != null && (!Number.isSafeInteger(details.weightGrams) || Number(details.weightGrams) < 1 || Number(details.weightGrams) > 1000000)) throw new BadRequestException('Enter a packaged weight in whole grams.');
    const hasStock = details.stock !== undefined, stock = Number(details.stock), reason = String(details.stockReason || '').trim();
    if (hasStock && (!Number.isSafeInteger(details.stock) || stock < 0 || stock > 100000000)) throw new BadRequestException('Stock must be a non-negative whole number');
    if (id && hasStock && (!Number.isSafeInteger(details.expectedStock) || Number(details.expectedStock) < 0)) throw new BadRequestException('Reload the product before setting its stock');
    delete details.stock; delete details.stockReason; delete details.expectedStock;
    const duplicate = details.sku || details.slug ? await this.db.collection('products').findOne({ $or: [...(details.sku ? [{ sku: details.sku }] : []), ...(details.slug ? [{ slug: details.slug }] : [])], ...(id ? { _id: { $ne: this.id(id) } } : {}) }) : null;
    if (duplicate) throw new BadRequestException('This SKU or product URL is already in use');
    const session = await this.db.startSession();
    let saved: any;
    try {
      await session.withTransaction(async () => {
        const current = id ? await this.db.collection('products').findOne({ _id: this.id(id), deletedAt: { $exists: false } }, { session }) : null;
        if (id && !current) throw new NotFoundException('Product not found');
        if (current && hasStock && current.stock !== body.expectedStock) throw new ConflictException('Stock changed while you were editing. Reopen the product to review its latest quantity. Your changes were not saved.');
        if (current && hasStock && stock < Number(current.reserved || 0)) throw new BadRequestException('Stock cannot be lower than the quantity reserved for orders');
        if (current && hasStock && stock < allocatedStock(current.stockByLocation)) throw new BadRequestException('Move allocated stock from its location before lowering the total below it.');
        const delta = hasStock ? stock - Number(current?.stock || 0) : 0;
        if (current && delta && !reason) throw new BadRequestException('Add a reason for changing stock');
        if (current) {
          saved = await this.productModel.findOneAndUpdate({ _id: current._id, deletedAt: { $exists: false } }, { $set: { ...details, ...(hasStock ? { stock } : {}), updatedAt: new Date() } }, { returnDocument: 'after', runValidators: true, session }).lean();
        } else {
          const records = await this.productModel.create([{ pricePence:0, ...details, status: details.status || 'draft', stock: hasStock ? stock : 0, reserved: 0 }], { session });
          saved = records[0].toObject();
        }
        const productId = String(saved._id), now = new Date();
        if (details.pricePence !== undefined && current?.pricePence !== details.pricePence) {
          await this.db.collection('market_products').updateOne({ marketCode: 'GB', productId }, { $set: { price: details.pricePence } }, { upsert: true, session });
        }
        if (delta) {
          await this.db.collection('inventory_events').insertOne({ productId, delta, actor, reason: reason || 'Opening stock entered with product creation', createdAt: now }, { session });
          await this.db.collection('audit_logs').insertOne({ action: 'stock_adjusted', kind: 'inventory', actor, recordId: productId, createdAt: now }, { session });
        }
        await this.db.collection('audit_logs').insertOne({ action: current ? 'product_updated' : 'product_created', kind: 'products', actor, recordId: productId, createdAt: now }, { session });
      });
      return saved;
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new BadRequestException('This SKU or product URL is already in use');
      throw error;
    } finally { await session.endSession(); }
  }
  async deleteProduct(id: string, actor: string) {
    const session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        const product = await this.db.collection('products').findOne({ _id: this.id(id) }, { session });
        if (!product) throw new NotFoundException('Product not found');
        if (product.deletedAt) return;
        const localReservations = await this.db.collection('market_stock_lots').findOne({ productId: id, reserved: { $gt: 0 } }, { session });
        if (Number(product.reserved || 0) > 0 || localReservations) throw new BadRequestException('This product has reserved stock. Resolve its reservations before deleting it.');
        const now = new Date();
        await this.db.collection('products').updateOne({ _id: product._id }, { $set: { status: 'archived', deletedAt: now, updatedAt: now } }, { session });
        await this.db.collection('audit_logs').insertOne({ action: 'product_deleted', kind: 'products', actor, recordId: id, createdAt: now }, { session });
      });
      return { status: 'deleted', orderHistoryPreserved: true };
    } finally { await session.endSession(); }
  }
  async adjust(
    id: string,
    delta: number,
    actor: string,
    reason = "Manual adjustment",
    metadata?: unknown,
  ) {
    if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 100000000)
      throw new BadRequestException("Enter a nonzero whole number");
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 500) throw new BadRequestException('Add a valid stock adjustment reason');
    const details = metadata === undefined ? undefined : fields(metadata, ['kind','batch','expiry','supplier']);
    const kind = details ? choice(details.kind, ['correction','received','damaged','quarantine','expired'] as const, 'adjustment type') : 'correction';
    if (kind === 'received' && delta < 0 || ['damaged','quarantine','expired'].includes(kind) && delta > 0) throw new BadRequestException('The quantity direction does not match this stock movement.');
    const batch = details ? line(details.batch, 'batch number', 120) : '';
    const expiry = details ? line(details.expiry, 'expiry date', 10) : '';
    const supplier = details ? line(details.supplier, 'supplier reference', 120) : '';
    if (expiry) {
      const date = new Date(expiry + 'T00:00:00Z');
      if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== expiry) throw new BadRequestException('Choose a valid expiry date.');
      if (kind === 'received' && expiry < new Date().toISOString().slice(0,10)) throw new BadRequestException('Expired units cannot be received into sellable stock.');
    }
    const session = await this.db.startSession();
    try {
      let result: unknown;
      await session.withTransaction(async () => {
        const update = await this.db.collection("products").findOneAndUpdate(
          {
            _id: this.id(id),
            deletedAt: { $exists: false },
            $expr: { $gte: [{ $add: ["$stock", delta] }, { $max:[{ $ifNull: ["$reserved", 0] }, { $sum:{ $map:{input:{$objectToArray:{$ifNull:['$stockByLocation',{}]}},as:'location',in:'$$location.v'} } }] }] },
          },
          { $inc: { stock: delta, ...(['damaged','quarantine','expired'].includes(kind) ? { [kind]: -delta } : {}) }, $set:{updatedAt:new Date()} },
          { returnDocument: "after", session, includeResultMetadata: true },
        );
        result = update.value;
        if (!result)
          throw new BadRequestException("Adjustment exceeds available stock");
        await this.db
          .collection("inventory_events")
          .insertOne(
            {
              productId: id,
              delta,
              actor,
              reason: String(reason).slice(0, 500),
              kind, batch, expiry, supplier,
              createdAt: new Date(),
            },
            { session },
          );
        await this.db.collection("audit_logs").insertOne({
          action: "stock_adjusted",
          kind: "inventory",
          actor,
          recordId: id,
          createdAt: new Date(),
        }, { session });
      });
      return result;
    } finally {
      await session.endSession();
    }
  }
  async latestStockMovements(productIds: string[]) {
    if (!productIds.length) return new Map<string, Date>();
    const rows = await this.db
      .collection('inventory_events')
      .aggregate<{ _id: string; at: Date }>([
        { $match: { productId: { $in: productIds }, createdAt: { $type: 'date' } } },
        { $group: { _id: '$productId', at: { $max: '$createdAt' } } },
      ])
      .toArray();
    return new Map(rows.map(row => [row._id, row.at]));
  }
  async history(id: string) {
    this.id(id);
    return this.db
      .collection("inventory_events")
      .aggregate([
        { $match: { productId: id } },
        { $sort: { createdAt: -1 } },
        { $limit: 25 },
        {
          $lookup: {
            from: "users",
            let: { actor: "$actor" },
            pipeline: [
              {
                $match: { $expr: { $eq: [{ $toString: "$_id" }, "$$actor"] } },
              },
              { $project: { name: 1 } },
            ],
            as: "staff",
          },
        },
        {
          $project: {
            delta: 1,
            reason: 1,
            reservedDelta: 1,
            kind: 1,
            batch: 1,
            expiry: 1,
            supplier: 1,
            units: 1,
            fromLocation: 1,
            toLocation: 1,
            createdAt: 1,
            actorName: {
              $ifNull: [
                { $arrayElemAt: ["$staff.name", 0] },
                "Recorded operation",
              ],
            },
          },
        },
      ])
      .toArray();
  }
  async transfer(id:string, body:unknown, actor:string) {
    const input=fields(body,['from','to','quantity','reason']);
    const from=line(input.from,'source location',64), to=line(input.to,'destination location',64);
    const quantity=whole(input.quantity,'transfer quantity',1);
    const reason=line(input.reason,'transfer reason',500,true);
    if(from===to)throw new BadRequestException('Choose two different locations.');
    const session=await this.db.startSession();
    try {
      await session.withTransaction(async()=>{
        const products=this.db.collection('products');
        const product=await products.findOne({_id:this.id(id),deletedAt:{$exists:false}},{session});
        if(!product)throw new NotFoundException('Product not found.');
        const {value}=await this.settings.get('inventory',session);
        const location=value.locations.find(item=>item.id===to&&item.active);
        if(to&&!location)throw new BadRequestException('Choose an active destination location.');
        const counts=Object.assign(Object.create(null),product.stockByLocation) as Record<string,number>;
        const available=from?counts[from]||0:product.stock-allocatedStock(counts);
        if(quantity>available)throw new BadRequestException('The source location has fewer units than requested.');
        if(from){counts[from]-=quantity;if(!counts[from])delete counts[from];}
        if(to)counts[to]=(counts[to]||0)+quantity;
        await this.db.collection<any>('commerce_settings').updateOne({_id:'operations-inventory'},{$inc:{stockUseRevision:1}},{session});
        const now=new Date();
        const fromLocation=value.locations.find(item=>item.id===from)?.name||from||'Unassigned stock';
        const toLocation=location?.name||'Unassigned stock';
        await products.updateOne({_id:product._id},{$set:{stockByLocation:counts,updatedAt:now}},{session});
        await this.db.collection('inventory_events').insertOne({productId:id,delta:0,units:quantity,kind:'transfer',fromLocation,toLocation,reason,actor,createdAt:now},{session});
        await this.db.collection('audit_logs').insertOne({kind:'inventory',action:'stock_transferred',recordId:id,actor,createdAt:now,reason,previous:product.stockByLocation||{},next:counts},{session});
      });
      return {status:'saved'};
    }finally{await session.endSession();}
  }
  async overview(includeRevenue = false) {
    const {value: inventory} = await this.settings.get('inventory');
    return {
      orders: await this.db.collection("orders").countDocuments(),
      customers: await this.db
        .collection("users")
        .countDocuments({ role: "CUSTOMER" }),
      pendingOrders: await this.db
        .collection("orders")
        .countDocuments({ status: "pending" }),
      enquiries: await this.db
        .collection("enquiries")
        .countDocuments({ status: "new" }),
      ...(includeRevenue ? { currency: "GBP", paidRevenuePence:
        (
          await this.db
            .collection("orders")
            .aggregate([
              { $match: { paymentStatus: "paid", sandbox: { $ne: true }, currency: { $in: ["GBP", null] } } },
              { $group: { _id: null, total: { $sum: "$totalPence" } } },
            ])
            .toArray()
        )[0]?.total ?? 0 } : {}),
      lowStockProducts: await this.db.collection("products").countDocuments({
        status: { $ne: "archived" },
        $expr: { $lte: [{ $subtract: ["$stock", { $ifNull:["$reserved",0] }] }, inventory.lowStock] },
      }),
      pendingContent:
        (await this.db
          .collection("media")
          .countDocuments({ status: "draft" })) +
        (await this.db
          .collection("comparisons")
          .countDocuments({ status: "draft" })) +
        (await this.db
          .collection("reviews")
          .countDocuments({ status: "draft" })),
      unreadConversations: await this.db
        .collection("conversations")
        .countDocuments({ unread: true }),
      paymentStatus: "No live payment provider configured",
    };
  }
}
function allocatedStock(locations: Record<string,number>|undefined){
  return Object.values(locations||{}).reduce((total,units)=>total+units,0);
}
