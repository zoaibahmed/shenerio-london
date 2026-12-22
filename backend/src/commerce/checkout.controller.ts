import { MarketService, MarketProduct } from './market.service';
import { marketCode, validPostalCode } from './markets';
import { BagService } from "./bag.service";
import { ApiBearerAuth } from "@nestjs/swagger";
import { CheckoutPolicyService, CheckoutSelection } from "./checkout-policy.service";
import {
  Body,
  Controller,
  Get,
  Post,
  Headers,
  Header,
  Req,
  Query,
  UseGuards,
  Param,
  NotFoundException,
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection, Types } from "mongoose";
import { randomUUID } from "crypto";
import { ProviderPaymentEvents, SandboxPaymentAdapter } from "./payments.service";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { StoreSettingsService } from './store-settings.service';
import { fields, line } from './store-settings';
import { CheckoutAccessGuard } from './checkout-access.guard';
import { OrderNotifications } from './order-notifications.service';
import { guestAccessCode } from './guest-orders';
import { customerOrderEvents, customerRefund } from './customer-order-timeline';
import { publicBankTransfer } from './finance.service';
import { sslcommerzTest } from './sslcommerz.service';
@Controller()
export class CheckoutController {
  constructor(
    @InjectConnection() private db: Connection,
    private payment: SandboxPaymentAdapter,
    private bags: BagService,
    private policy: CheckoutPolicyService,
    private store: StoreSettingsService,
    private markets: MarketService,
    private notifications: OrderNotifications,
    private hostedPayments:ProviderPaymentEvents,
  ) {}
  private publicOrder(order: Record<string, unknown>) {
    const visible = { ...order };
    if(typeof (order.shippingContract as {estimate?:unknown}|undefined)?.estimate==='string')visible.deliveryEstimate=(order.shippingContract as {estimate:string}).estimate;
    for (const key of ['notes', 'idempotencyKey', 'collection', 'collectionException', 'warehouseId', 'warehouseName', 'shippingContract', 'guestAccessVersion','checkoutBag','activeHostedCheckout','packing','shipment','courierCollection','bankTransfer','paymentDispute','financeVersion']) delete visible[key];
    const bank=publicBankTransfer(order);
    if(bank)visible.bankTransfer=bank;
    visible.selfDelivery=(order.shipment as {courierId?:unknown}|undefined)?.courierId==='self';
    visible.refund=customerRefund(order);
    if(visible.payment&&typeof visible.payment==='object') {
      const payment={...visible.payment} as Record<string,unknown>;
      visible.lastPaymentAttemptFailed=Boolean(payment.lastAttemptFailedAt)&&order.paymentStatus!=='paid';
      delete payment.providerReference;delete payment.hostedSessionId;delete payment.transactionId;delete payment.failureCode;delete payment.merchantAccountId;
      visible.payment=payment;
    }
    if (Array.isArray(visible.lines)) visible.lines = visible.lines.map((line: Record<string, unknown>) => {
      const item = { ...line };
      delete item.allocations;
      return item;
    });
    return visible;
  }
  private existingOrder(order: Record<string, unknown>, market: string) {
    if ((order.marketCode || this.policy.country(order.country)) !== market) throw new ConflictException('This checkout reference belongs to another market. Review the bag and try again.');
    return this.receipt(order);
  }
  private receipt(order: Record<string, unknown>) {
    return { ...this.publicOrder(order), guestAccessCode: guestAccessCode(order) };
  }
  private async hostedReceipt(order: Record<string,unknown>) {
    const receipt=this.receipt(order);
    if(order.paymentMethod!=='card'||order.paymentStatus!=='pending'||order.status!=='pending')return receipt;
    const payment=order.payment as { provider?: string } | undefined;
    const provider=payment?.provider ?? (order.sandbox===true?'stripe_test':'stripe');
    try {return {...receipt,...await this.hostedPayments.hostedSession(marketCode(order.marketCode),provider,String(order._id))};}
    catch(error) {
      if(error instanceof BadGatewayException)return {...receipt,paymentLaunchUnavailable:true};
      throw error;
    }
  }
  @UseGuards(CheckoutAccessGuard)
  @Post('checkout/card/resume')
  @Header('Cache-Control','no-store')
  async resume(@Req() request:any,@Headers('x-cart-token') token:string,@Body() body:unknown) {
    const {reference}=fields(body,['reference']);
    const customerId=request.user?.sub??'guest:'+(await this.bags.resolve(token)).id;
    const order=await this.db.collection('orders').findOne({customerId,reference:line(reference,'order reference',100,true),paymentMethod:'card',
      $or:[{marketCode:'GB'},{marketCode:'BD',sandbox:true,'payment.provider':sslcommerzTest}]});
    if(!order)throw new NotFoundException('Order not found.');
    if(order.paymentHoldExpiresAt&&order.paymentHoldExpiresAt<=new Date()&&order.paymentStatus==='pending')
      throw new ConflictException('The stock hold ended. Return to your bag to check availability.');
    return this.hostedReceipt(order);
  }
  @Get("checkout/delivery-availability") deliveryAvailability() {
    return this.policy.deliveryAvailability();
  }
  @Post("carts") create() {
    return this.bags.create();
  }
  @Get("cart") get(
    @Headers("x-cart-token") token: string,
    @Headers("authorization") authorization?: string,
    @Query("country") country = "GB",
  ) {
    return this.bags.get(token, authorization, marketCode(country));
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post("cart/claim") claim(
    @Req() req: any,
    @Headers("x-cart-token") token: string,
    @Query("country") country = "GB",
  ) {
    return this.bags.claim(token, req.user.sub, req.headers.authorization, marketCode(country));
  }
  @Post("cart/items") item(
    @Headers("x-cart-token") token: string,
    @Body() body: { productId: string; qty: number; mode?: string },
    @Headers("authorization") authorization?: string,
    @Query("country") country = "GB",
  ) {
    return this.bags.item(token, body, authorization, marketCode(country));
  }
  @Post("checkout/quote") async quote(
    @Headers("x-cart-token") token:string,
    @Body()body:CheckoutSelection,
    @Headers("authorization")authorization?:string,
  ) {
    const country = marketCode(this.policy.country(body?.country));
    const cart = await this.bags.get(token, authorization, country);
    return this.policy.price(cart.lines, {...body, country});
  }
  @ApiBearerAuth() @UseGuards(CheckoutAccessGuard) @Post("checkout") @Header('Cache-Control', 'no-store') async checkout(
    @Req() request: any,
    @Headers("x-cart-token") token: string,
    @Body()
    body: {
      email: string;
      address: string;
      country: string;
      idempotencyKey: string;
      paymentMethod: string;
      discountCode?: string;
      deliveryAddress?: Record<string,string>;
      billingAddress?: Record<string,string>;
      orderNote?: string;
      acknowledgedTerms?: number;
      shippingMethod?: string;
      paymentToken?: string;
      expectedTotalPence?: number;
    },
  ) {
    if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(key=>!["email","address","country","idempotencyKey","paymentMethod","discountCode","deliveryAddress","billingAddress","orderNote","shippingMethod","paymentToken","expectedTotalPence","acknowledgedTerms"].includes(key)))throw new BadRequestException("Unsupported checkout fields. Payment card details are not accepted by this API.");
    const market = marketCode(this.policy.country(body.country));
    body.country = market;
    if(body.deliveryAddress){
      const address=body.deliveryAddress;
      if(typeof address!=="object"||Array.isArray(address)||Object.keys(address).some(key=>!["name","line1","line2","city","postalCode","country","phone"].includes(key)))throw new BadRequestException("Check the delivery address");
      const required = ["name","line1","city","country", ...(market === "GB" ? ["postalCode"] : [])];
      for(const field of required)if(typeof address[field]!=="string"||!address[field].trim()||address[field].length>200)throw new BadRequestException("Complete the required delivery address fields.");
      for(const value of Object.values(address))if(typeof value!=="string"||value.length>200)throw new BadRequestException("Check the delivery address");
      if(this.policy.country(address.country)!==body.country)throw new BadRequestException("Delivery countries do not match");
      body.address=[address.name,address.line1,address.line2,address.city,address.postalCode,body.country].filter(Boolean).join("\n");
    }
    if(body.expectedTotalPence!==undefined&&(!Number.isSafeInteger(body.expectedTotalPence)||body.expectedTotalPence<0))throw new BadRequestException("Review your order total");
    for (const key of [
      "email",
      "address",
      "country",
      "idempotencyKey",
      "paymentMethod",
    ] as const) {
      if (
        typeof body[key] !== "string" ||
        !body[key].trim() ||
        body[key].length > (key === "address" ? 2000 : 254)
      )
        throw new BadRequestException("Complete the checkout fields");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email))
      throw new BadRequestException("Enter a valid contact email");
    const live=body.paymentMethod==='card',stripeTest=body.paymentMethod==='stripe_test',localGatewayTest=body.paymentMethod===sslcommerzTest;
    const hosted=live||stripeTest||localGatewayTest;
    if(hosted && (market!==(localGatewayTest?'BD':'GB')||body.paymentToken!==undefined||!body.deliveryAddress))
      throw new BadRequestException('Choose delivery in the payment provider’s market before opening checkout.');
    if(!live&&!this.policy.sandbox())throw new ForbiddenException("Test checkout is disabled");
    if (
      !["card","stripe_test",sslcommerzTest,"sandbox","sandbox_cod","CASH_ON_DELIVERY","BANK_TRANSFER"].includes(body.paymentMethod) ||
      !body.email ||
      !body.address ||
      !body.country ||
      !body.idempotencyKey ||
      body.address.length > 2000
    )
      throw new BadRequestException("Complete your checkout details.");
    const accountId = request.user?.sub as string | undefined;
    const guestBag = accountId ? undefined : await this.bags.resolve(token);
    const customerId = accountId || 'guest:' + guestBag!.id;
    const existing = await this.db.collection("orders").findOne({
      customerId,
      idempotencyKey: body.idempotencyKey,
    });
    const complete=async (paymentOrder:Record<string,unknown>)=>{
      this.existingOrder(paymentOrder,market);
      return this.hostedReceipt(paymentOrder);
    };
    if (existing) return complete(existing);
    const session = await this.db.startSession();
    let order: any;
    try {
      await session.withTransaction(async () => {
        const previous=await this.db.collection("orders").findOne({customerId,idempotencyKey:body.idempotencyKey},{session});
        if(previous){this.existingOrder(previous, market);order=previous;return;}
        if(await this.db.collection('orders').findOne({customerId,activeHostedCheckout:true},{session,projection:{_id:1}}))
          throw new ConflictException('You already have a card payment in progress. Open the existing order or wait for its stock hold to end.');
        const bag = await this.bags.resolve(
          token,
          request.headers.authorization,
          session,
        );
        const cart = { _id: bag.id, lines: bag.lines };
        if (!cart?.lines.length)
          throw new BadRequestException("Your bag is empty");
        const lines = [];
        const marketInventory = await this.markets.managed(market, session);
        if(hosted&&!marketInventory)throw new ForbiddenException('Hosted checkout requires verified stock and an assigned delivery service.');
        const preferences = {...await this.policy.preferences(marketInventory, session),...(live?{requireTerms:true}:{})};
        if (accountId && !preferences.accountCheckout) throw new ForbiddenException('Account checkout is currently unavailable.');
        if (!accountId && !preferences.guestCheckout) throw new ForbiddenException('Sign in to place an order.');
        let acceptedTerms: {revision:number;acceptedAt:Date}|undefined;
        if (preferences.requireTerms) {
          const terms = await this.db.collection<any>('store_policies').findOne({_id:'terms'},{session});
          if (!terms) throw new BadRequestException('Checkout terms are temporarily unavailable.');
          if (body.acknowledgedTerms !== terms.revision) throw new BadRequestException('Refresh checkout and agree to the current terms before placing an order.');
          acceptedTerms = {revision:terms.revision,acceptedAt:new Date()};
        }
        if (preferences.requirePhone && (!body.deliveryAddress?.phone?.trim() || marketInventory && !/^\+?[\d(). -]{7,30}$/.test(body.deliveryAddress.phone.trim()) || marketInventory && body.deliveryAddress.phone.replace(/\D/g, '').length < 7)) throw new BadRequestException('Enter a contact telephone number.');
        const orderNote = body.orderNote === undefined ? '' : line(body.orderNote, 'order note', 500);
        if (orderNote && !preferences.orderNotes) throw new BadRequestException('Order notes are disabled.');
        let billingAddress: Record<string, string> | undefined;
        if (body.billingAddress !== undefined) {
          if (!preferences.separateBilling) throw new BadRequestException('Use the delivery address as the billing address.');
          const billing = fields(body.billingAddress, ['name','line1','city','postalCode','country']);
          if (!['GB','BD'].includes(String(billing.country))) throw new BadRequestException('Choose a billing country.');
          billingAddress = Object.fromEntries(['name','line1','city','postalCode','country'].map(key => [key, line(billing[key] ?? '', 'billing ' + key, 200, true)]));
          if (marketInventory && !validPostalCode(marketCode(billingAddress.country), billingAddress.postalCode)) throw new BadRequestException('Enter a valid billing postal code for the selected country.');
        }
        // Central delivery settings opt in to the reservation lifecycle. Older test orders already deducted stock.
        const selection = {...body,postalCode:body.deliveryAddress?.postalCode};
        const marketQuote = marketInventory ? await this.policy.price((await this.bags.get(token, request.headers.authorization, market, session)).lines, selection, session, true) : null;
        if (marketInventory && !Number.isSafeInteger(body.expectedTotalPence)) throw new BadRequestException('Review the current checkout total before placing your order.');
        const orderId = new Types.ObjectId();
        const stock = marketInventory ? await this.markets.reserve(market, cart.lines, session, marketQuote?.fulfilment?.warehouseId,String(orderId),accountId||'guest') : null;
        const reserve = marketInventory || (await this.store.get('delivery', session)).revision > 0;
        if (stock) lines.push(...stock.lines);
        else for (const line of cart.lines) {
          const result = await this.db.collection("products").findOneAndUpdate(
            {
              _id: new Types.ObjectId(line.productId),
              status: "published",
              $expr: {
                $gte: [{ $subtract: ["$stock", reserve ? { $ifNull: ["$reserved", 0] } : { $max:[{ $ifNull: ["$reserved", 0] }, { $sum:{ $map:{input:{$objectToArray:{$ifNull:['$stockByLocation',{}]}},as:'location',in:'$$location.v'} } }] }] }, line.qty],
              },
            },
            { $inc: reserve ? { reserved: line.qty } : { stock: -line.qty } },
            { returnDocument: "after", session, includeResultMetadata: true },
          );
          const product = result.value;
          if (!product)
            throw new BadRequestException("Stock changed; review your bag");
          lines.push({
            ...line,
            name: product.name,
            sku:product.sku,
            pricePence: (await this.markets.publicProducts(market, [product as unknown as MarketProduct], session))[0].pricePence ?? product.pricePence,
            image: product.image || "",
            weightGrams: product.weightGrams ?? null,
          });
          await this.db.collection("inventory_events").insertOne(
            {
              productId: line.productId,
              delta: reserve ? 0 : -line.qty,
              ...(reserve ? { reservedDelta: line.qty } : {}),
              reason: reserve ? 'Order stock reserved' : 'sandbox order',
              createdAt: new Date(),
            },
            { session },
          );
        }
        const totalPence = lines.reduce((sum, item) => sum + item.qty * item.pricePence, 0);
        const quote=marketQuote ?? await this.policy.price(lines,selection,session,true);
        if(body.expectedTotalPence!==undefined&&body.expectedTotalPence!==quote.totalPence)throw new BadRequestException("Your total changed. Review the updated order summary before placing your order.");
        const cod=["sandbox_cod","CASH_ON_DELIVERY"].includes(body.paymentMethod);
        const bank=body.paymentMethod==='BANK_TRANSFER';
        if(hosted&&(!quote.canPlace||!quote.fulfilment||quote.totalPence<1))throw new BadRequestException('Card checkout is unavailable for this order.');
        if(bank&&(!quote.bankTerms||!quote.fulfilment||quote.totalPence<1||body.paymentToken!==undefined))throw new BadRequestException('Test bank transfer is unavailable for this order.');
        const payment=hosted?{provider:live?'stripe':localGatewayTest?sslcommerzTest:'stripe_test',status:'pending',amountPence:quote.totalPence,live}:bank?{provider:'bank_transfer',status:'pending',amountPence:quote.totalPence,live:false}:cod?await this.payment.cashOnDelivery(quote.totalPence):await this.payment.confirm(quote.totalPence,body.paymentToken);
        order={
          _id:orderId,
          payment,paymentMethod:hosted?'card':bank?'BANK_TRANSFER':cod?"CASH_ON_DELIVERY":"sandbox",
          reference:(live?'SH-':stripeTest?'TEST-STRIPE-':localGatewayTest?'TEST-SSL-':cod?"TEST-COD-":"TEST-")+
            (stock ? market+"-" : "")+randomUUID().replaceAll('-','').slice(0,localGatewayTest?18:20).toUpperCase(),
          customerId, ...(accountId ? {} : { guest:true, guestAccessVersion:1 }),email:body.email.trim(),address:body.address,country:market,marketCode:market,
          ...(stock ? { inventoryScheme: "market-lots", warehouseId: stock.warehouseId, warehouseName: stock.warehouseName } : {}),
          ...(quote.fulfilment ? { shippingContract: quote.fulfilment, courierId: quote.fulfilment.courierId, courierName: quote.fulfilment.courierName } : {}),
          ...(quote.fulfilment && cod ? { codReconciliation: 'pending_delivery' } : {}),
          ...(cod&&market==='BD'?{financeVersion:4}:{}),
          ...(bank&&quote.bankTerms?{bankTransfer:{state:'awaiting',instructions:quote.bankTerms.instructions},paymentHoldExpiresAt:new Date(Date.now()+quote.bankTerms.holdHours*3600000)}:{}),
          ...(body.deliveryAddress?{deliveryAddress:body.deliveryAddress}:{}),
          ...(billingAddress ? { billingAddress } : {}),
          ...(orderNote ? { orderNote } : {}),
          ...(acceptedTerms ? { acceptedTerms } : {}),
          ...(reserve ? { stockDisposition: 'reserved' } : {}),
          ...(hosted?{activeHostedCheckout:true,paymentHoldExpiresAt:new Date(Date.now()+(localGatewayTest?20:45)*60_000),checkoutBag:{collection:bag.collection,id:cart._id,lines:cart.lines}}:{}),
          lines,subtotalPence:totalPence,totalPence:quote.totalPence,shippingPence:quote.shippingPence,
          discountPence:quote.discountPence,paymentFeePence:quote.paymentFeePence,taxPence:quote.taxPence,
          taxConfigured:quote.taxConfigured,currency:quote.currency,shippingMethod:quote.shippingMethod,shippingDescription:quote.shippingDescription,
          sandbox:!live,paymentStatus:payment.status,status:"pending",idempotencyKey:body.idempotencyKey,createdAt:new Date(),
        };
        const result = await this.db
          .collection("orders")
          .insertOne(order, { session });
        order._id = result.insertedId;
        if(!hosted)await this.notifications.enqueue(order, 'placed', session);
        if (!cod&&!hosted&&!bank) await this.notifications.enqueue(order, 'paymentConfirmed', session);
        if (stock) await this.markets.audit('market_stock_reserved', market, accountId || 'guest', String(order._id),hosted?'Stock held while hosted payment is pending':'Sandbox order reserved domestic stock', session);
        await this.db.collection("order_events").insertOne({orderId:String(order._id),action:hosted?'card_order_waiting_for_payment':bank?'bank_transfer_order_placed':cod?"sandbox_cod_order_placed":"sandbox_order_placed",actor:accountId||'guest',createdAt:order.createdAt},{session});
        if(!hosted)await this.db
          .collection<any>(bag.collection)
          .updateOne({ _id: cart._id }, { $set: { lines: [] } }, { session });
      });
      return complete(order);
    } catch(error) {
      if((error as {code?:number}).code===11000){
        const accepted=await this.db.collection("orders").findOne({customerId,idempotencyKey:body.idempotencyKey});
        if(accepted)return complete(accepted);
        if(await this.db.collection('orders').findOne({customerId,activeHostedCheckout:true},{projection:{_id:1}}))
          throw new ConflictException('You already have a card payment in progress. Open the existing order or wait for its stock hold to end.');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get("orders") async orders(
    @Req() request: any,
  ) {
    const orders = await this.db
      .collection("orders")
      .find({ customerId: request.user.sub }, { projection: { notes:0, idempotencyKey:0, collection:0 } })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    const [requests,timelines] = await Promise.all([
      this.db.collection('order_returns').find({ orderId: { $in: orders.map(order => String(order._id)) }, customerId: request.user.sub },
        { projection: { orderId: 1, type: 1, productName: 1, quantity: 1, status: 1 } }).sort({ createdAt: -1 }).toArray(),
      customerOrderEvents(this.db,orders),
    ]);
    return orders.map(order => ({...this.publicOrder(order), timeline:timelines.get(String(order._id)), requests:requests.filter(row => row.orderId === String(order._id))}));
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get("admin/orders") adminOrders(
    @Req() request: any,
  ) {
    if (
      !["ADMIN", "SUPER_ADMIN", "ORDER_MANAGER", "STORE_MANAGER"].includes(
        request.user.role,
      )
    )
      throw new ForbiddenException();
    return this.db
      .collection("orders")
      .find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('orders/:reference')
  @Header('Cache-Control','no-store')
  async orderStatus(@Req() request:any,@Param('reference') reference:string) {
    const order=await this.db.collection('orders').findOne({customerId:request.user.sub,reference:line(reference,'order reference',100,true)});
    if(!order)throw new NotFoundException('Order not found.');
    return {...this.publicOrder(order),timeline:(await customerOrderEvents(this.db,[order])).get(String(order._id))};
  }
}
