import { ApiBearerAuth } from "@nestjs/swagger";
import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Req,
  UseGuards,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection, Types } from "mongoose";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OrderManagementService } from "./order-management.service";
const collections = [
  "promotions",
  "announcements",
  "shipping",
  "reviews",
  "media",
  "comparisons",
  "settings",
];
@Controller()
export class PublishedContentController {
  constructor(@InjectConnection() private db: Connection) {}
  @Get("content/:kind") async content(@Param("kind") kind: string) {
    if (!collections.includes(kind) || kind === "settings")
      throw new BadRequestException();
    const now = new Date();
    if(kind==='announcements'){
      const messages=this.db.collection('announcements');
      const [managed,items]=await Promise.all([
        messages.findOne({status:{$in:['approved','archived']}},{projection:{_id:1}}),
        messages.find({status:'approved',text:{$type:'string',$ne:''},$and:[
          {$or:[{startsAt:null},{startsAt:{$lte:now}}]},{$or:[{endsAt:null},{endsAt:{$gt:now}}]},
        ]},{projection:{name:1,text:1,url:1}}).sort({position:1,_id:1}).limit(25).toArray(),
      ]);
      return {managed:Boolean(managed),items};
    }
    return {
      items: await this.db
        .collection(kind)
        .find(
          {
            status: "approved",
            consentWithdrawnAt: {$exists: false},
            ...(kind === "promotions"
              ? { startsAt: { $lte: now }, endsAt: { $gte: now }, marketCode: { $exists:false } }
              : {}),
          },
          {
            projection: ["reviews", "media", "comparisons"].includes(kind) ? {name:1,productId:1,personalStory:1,text:1,caption:1,image:1,video:1,before:1,after:1,position:1} : { consentRecord: 0, evidenceRecord: 0, submittedBy: 0 },
          },
        )
        .sort({ position: 1 })
        .limit(25)
        .toArray(),
    };
  }
}
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("submissions")
export class CustomerSubmissionController {
  constructor(@InjectConnection() private db: Connection) {}
  @Get() async own(@Req() request:any){const items=(await Promise.all(['reviews','media','comparisons'].map(async kind=>(await this.db.collection(kind).find({submittedBy:request.user.sub},{projection:{name:1,status:1,createdAt:1,productId:1,text:1,caption:1,image:1,video:1,removalRequested:1}}).limit(50).toArray()).map(item=>({...item,kind}))))).flat().sort((a:any,b:any)=>+new Date(b.createdAt)-+new Date(a.createdAt));return {items};}
  @Post(':kind/:id/withdraw') async withdraw(@Req() request:any,@Param('kind') kind:string,@Param('id') id:string){if(!['reviews','media','comparisons'].includes(kind)||!Types.ObjectId.isValid(id))throw new BadRequestException();const result=await this.db.collection(kind).updateOne({_id:new Types.ObjectId(id),submittedBy:request.user.sub},{$set:{status:'archived',removalRequested:true,consentWithdrawnAt:new Date()}});if(!result.matchedCount)throw new ForbiddenException();await this.db.collection('audit_logs').insertOne({kind,action:'publication_permission_withdrawn',recordId:id,actor:request.user.sub,createdAt:new Date()});return {status:'archived',removalRequested:true};}
  @Post() async submit(
    @Req() request: any,
    @Body()
    body: {
      kind: string;
      productId: string;
      text?: string;
      image?: string;
      video?: string;
      before?: string;
      after?: string;
      consent: boolean;
      personalStory?: boolean;
    },
  ) {
    if (
      !["reviews", "media", "comparisons"].includes(body.kind) ||
      body.consent !== true ||
      typeof body.productId !== "string"
    )
      throw new BadRequestException("Choose a contribution type and confirm publication consent");
    if (typeof body.text !== "string" || body.text.trim().length < 10 || body.productId.length > 120) throw new BadRequestException("Add your genuine experience in at least 10 characters.");
    if (body.kind === "media" && !body.image && !body.video || body.kind === "comparisons" && (!body.before || !body.after)) throw new BadRequestException("Add the media for this contribution.");
    if (!body.productId && body.personalStory !== true || body.kind === "comparisons" && !body.productId) throw new BadRequestException("Choose the product for this contribution.");
    if (body.productId && !["serum","cream"].includes(body.productId) && (!Types.ObjectId.isValid(body.productId) || !await this.db.collection("products").findOne({_id:new Types.ObjectId(body.productId)}))) throw new BadRequestException("Choose a known product.");
    for (const field of ["image", "video", "before", "after"] as const)
      if (
        body[field] &&
        !/^https:\/\//.test(String(body[field])) &&
        !(
          process.env.NODE_ENV !== "production" &&
          String(body[field]).startsWith(
            (process.env.API_PUBLIC_URL || "http://localhost:4000") +
              "/api/v1/customer-assets/",
          )
        )
      )
        throw new BadRequestException("HTTPS media URLs required");
    if (body.text && body.text.length > 5000)
      throw new BadRequestException("Text too long");
    for (const field of ["image", "video", "before", "after"] as const) {
      const url = String(body[field] || "");
      if (url.includes("/customer-assets/")) {
        const id = url.split("/").pop() || "";
        if (
          !Types.ObjectId.isValid(id) ||
          !(await this.db.collection("customer_uploads.files").findOne({
            _id: new Types.ObjectId(id),
            "metadata.owner": request.user.sub,
          }))
        )
          throw new ForbiddenException(
            "Use media uploaded by your own account",
          );
      }
    }
    const profile = await this.db
      .collection("users")
      .findOne({ _id: new Types.ObjectId(request.user.sub) });
    const record = {
      name: profile?.name || "Customer contribution",
      productId: body.productId,
      personalStory: body.personalStory === true,
      text: body.text || "",
      caption: body.text || "",
      image: body.image || "",
      video: body.video || "",
      before: body.before || "",
      after: body.after || "",
      status: "draft",
      submittedBy: request.user.sub,
      consentRecord:
        "Submitted with explicit publication consent at " +
        new Date().toISOString(),
      claimsApproved: false,
      evidenceRecord: "",
      createdAt: new Date(),
    };
    await this.db.collection(body.kind).insertOne(record);
    return { status: "awaiting_review" };
  }
}
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("admin/manage")
export class ManagementController {
  constructor(@InjectConnection() private db: Connection, private orders: OrderManagementService) {}
  permit(request: any, kind?: string) {
    const role = request.user.role;
    if (["ADMIN", "SUPER_ADMIN"].includes(role)) return;
    const scope: Record<string, string[]> = {
      STORE_MANAGER: [
        "promotions",
        "announcements",
        "shipping",
        "reviews",
        "media",
        "comparisons",
        "orders",
        "users",
        "enquiries",
        "subscribers",
        "conversations",
      ],
      ORDER_MANAGER: ["orders"],
      CONTENT_MANAGER: ["media", "comparisons", "reviews", "announcements"],
      CUSTOMER_SUPPORT: ["enquiries", "conversations", "users"],
    };
    if (!kind || !scope[role]?.includes(kind)) throw new ForbiddenException();
  }

  @Get(":kind") async list(
    @Req() req: any,
    @Param("kind") kind: string,
    @Query("page") page: string,
    @Query("q") search: string,
    @Query("status") status: string,
    @Query("area") area: string,
  ) {
    this.permit(req, kind);
    if (
      req.user.role === "CONTENT_MANAGER" &&
      !["media", "comparisons", "reviews", "announcements"].includes(kind)
    )
      throw new ForbiddenException();
    if (
      !collections.includes(kind) &&
      ![
        "orders",
        "users",
        "enquiries",
        "subscribers",
        "conversations",
        "audit_logs",
      ].includes(kind)
    )
      throw new BadRequestException();
    const n = Math.max(1, Math.min(100000, Math.floor(Number(page) || 1)));
    const baseFilter: any = kind === 'users' ? {role:'CUSTOMER'} : kind === 'promotions' ? {marketCode:{$exists:false}} : {};
    const filter: any = { ...baseFilter };
    if ((search !== undefined && typeof search !== 'string') || (status !== undefined && typeof status !== 'string') || (area !== undefined && typeof area !== 'string')) throw new BadRequestException('Use one search and status value.');
    if(status)filter.status=String(status).slice(0,50);
    if(kind === 'audit_logs' && area) filter.kind=area.slice(0,50);
    if(search?.trim()){
      const pattern=search.trim().slice(0,150).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      filter.$or=['name','email','reference','subject','contact','text','action','code','caption','sku',...(kind === 'audit_logs' ? ['actorName','kind','recordId'] : [])].map(key=>({[key]:{$regex:pattern,$options:'i'}}));
    }
    if (kind === 'audit_logs') {
      const pipeline: any[] = [
        {$lookup: {from: 'users', let: {actorId: {$convert: {input: '$actor', to: 'objectId', onError: null, onNull: null}}}, pipeline: [{$match: {$expr: {$eq: ['$_id', '$$actorId']}}}, {$project: {name: 1}}], as: 'actorRecord'}},
        {$addFields: {actorName: {$ifNull: [{$arrayElemAt: ['$actorRecord.name', 0]}, 'Actor not recorded']}, kind: {$ifNull: ['$kind', {$cond: [{$regexMatch: {input: {$ifNull: ['$action', '']}, regex: '^staff_'}}, 'staff', 'store']}]}}},
        {$match: filter},
        {$facet: {items: [{$sort: {createdAt: -1, _id: -1}}, {$skip: (n - 1) * 25}, {$limit: 25}, {$project: {actorRecord: 0}}], count: [{$count: 'total'}]}},
      ];
      const [result] = await this.db.collection('audit_logs').aggregate(pipeline).toArray();
      return {items: result?.items || [], total: result?.count?.[0]?.total || 0, unfilteredTotal: await this.db.collection('audit_logs').countDocuments(), page: n};
    }
    return {
      items: await this.db
        .collection(kind)
        .find(filter, {
          projection: { password: 0, tokenHash: 0, unsubscribeHash: 0 },
        })
        .sort({ createdAt: -1 })
        .skip((n - 1) * 25)
        .limit(25)
        .toArray(),
      total: await this.db
        .collection(kind)
        .countDocuments(filter),
      unfilteredTotal: await this.db.collection(kind).countDocuments(baseFilter),
      page: n,
    };
  }
  @Post(":kind") create(
    @Req() req: any,
    @Param("kind") kind: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.save(req, kind, body);
  }
  @Patch(":kind/:id") update(
    @Req() req: any,
    @Param("kind") kind: string,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.save(req, kind, body, id);
  }
  async save(
    req: any,
    kind: string,
    body: Record<string, unknown>,
    id?: string,
  ) {
    this.permit(req, kind);
    if (kind === 'shipping' && (process.env.NODE_ENV === 'production' || process.env.QA_DATASET !== 'true' || !process.env.MONGODB_URI?.startsWith('mongodb://127.0.0.1:'))) {
      throw new ForbiddenException('Use Shipping settings to configure delivery.');
    }
    if(kind === "orders") {
      if(!id) throw new BadRequestException("Use checkout to create an order");
      return this.orders.update(id, body, req.user.sub);
    }
    if (
      !collections.includes(kind) &&
      kind !== "enquiries" &&
      kind !== "orders"
    )
      throw new BadRequestException();
    if (!id && !collections.includes(kind))
      throw new BadRequestException("Use the dedicated creation workflow");
    const allowed = [
      "name",
      "status",
      "code",
      "text",
      "url",
      "image",
      "video",
      "before",
      "after",
      "caption",
      "consentRecord",
      "evidenceRecord",
      "claimsApproved",
      "productId",
      "amountPence",
      "discountPercent",
      "minimumPence",
      "countries",
      "startsAt",
      "endsAt",
      "position",
      "notes",
      "trackingReference",
      "trackingUrl",
    ];
    if (Object.keys(body).some((key) => !allowed.includes(key)))
      throw new BadRequestException("Unsupported field");
    for (const value of Object.values(body))
      if (value !== null && typeof value === "object")
        throw new BadRequestException("Only simple values are accepted");
    for (const key of ["amountPence", "minimumPence", "position"])
      if (
        body[key] !== undefined &&
        (!Number.isInteger(body[key]) || Number(body[key]) < 0)
      )
        throw new BadRequestException("Enter a non-negative whole number");
    if (
      body.discountPercent !== undefined &&
      (!Number.isFinite(body.discountPercent) ||
        Number(body.discountPercent) < 0 ||
        Number(body.discountPercent) > 100)
    )
      throw new BadRequestException("Invalid discount");
    for (const key of ['startsAt', 'endsAt']) {
      if (body[key] === '' || body[key] === null) {body[key] = null; continue;}
      if (body[key] !== undefined) {
        const value = String(body[key]), parts = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value), date = new Date(value);
        const year = Number(parts?.[1]), month = Number(parts?.[2]), day = Number(parts?.[3]);
        const days = [31, year % 400 === 0 || year % 4 === 0 && year % 100 !== 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (!parts || year < 1 || !Number.isFinite(+date) || date.getUTCFullYear() > 9999 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) throw new BadRequestException((key === 'startsAt' ? 'Start' : 'End') + ' date must be valid and use a four-digit year, for example 2026.');
        body[key] = date;
      }
    }
    if (id && !Types.ObjectId.isValid(id)) throw new BadRequestException();
    const existing = id
      ? await this.db.collection(kind).findOne({ _id: new Types.ObjectId(id) })
      : null;
    if (kind === 'promotions' && existing?.marketCode) throw new ForbiddenException('Review local promotions through their market workspace.');
    const merged = { ...existing, ...body };
    if(['reviews','media','comparisons'].includes(kind)&&merged.status==='approved'&&merged.consentWithdrawnAt)throw new BadRequestException('The customer withdrew publication permission. New consent is required.');
    if (['promotions','announcements'].includes(kind) && merged.startsAt && merged.endsAt && +new Date(merged.endsAt) <= +new Date(merged.startsAt)) throw new BadRequestException('Choose an end date after the start date.');
    if(kind==='announcements'&&merged.status==='approved'&&
      (typeof merged.name!=='string'||!merged.name.trim()||typeof merged.text!=='string'||!merged.text.trim()||merged.text.length>180))
      throw new BadRequestException('Enter an announcement name and up to 180 characters of approved text.');
    for (const key of [
      "url",
      "image",
      "video",
      "before",
      "after",
      "trackingUrl",
    ])
      if (
        body[key] &&
        !/^(https:\/\/|\/(?!\/))/.test(String(body[key])) &&
        !(
          process.env.NODE_ENV !== "production" &&
          String(body[key]).startsWith(
            (process.env.API_PUBLIC_URL || "http://localhost:4000") +
              "/api/v1/customer-assets/",
          )
        )
      )
        throw new BadRequestException("Use a local path or HTTPS URL");
    if (
      merged.status === "approved" &&
      ["media", "comparisons", "reviews"].includes(kind) &&
      (!merged.consentRecord ||
        !merged.evidenceRecord ||
        merged.claimsApproved !== true)
    )
      throw new BadRequestException(
        "Consent, evidence and claims approval are required",
      );
    if (
      kind === "orders" &&
      body.status &&
      !["pending", "processing", "fulfilled", "cancelled"].includes(
        String(body.status),
      )
    )
      throw new BadRequestException("Invalid order status");
    if (
      kind === "orders" &&
      body.status === "fulfilled" &&
      existing?.paymentStatus !== "sandbox_confirmed" &&
      existing?.paymentStatus !== "paid"
    )
      throw new BadRequestException(
        "Payment must be confirmed before fulfilment",
      );
    if (kind === "orders" && existing?.stockDisposition !== undefined) throw new BadRequestException("Manage reserved orders from the Orders workspace.");
    if (kind === "orders" && body.status === "cancelled") {
      if (existing?.sandbox !== true)
        throw new BadRequestException(
          "Live cancellations require the payment-provider workflow",
        );
      const session = await this.db.startSession();
      try {
        await session.withTransaction(async () => {
          const result = await this.db.collection("orders").findOneAndUpdate(
            {
              _id: new Types.ObjectId(id),
              status: { $in: ["pending", "processing"] },
            },
            { $set: { status: "cancelled", cancelledAt: new Date() } },
            { session, returnDocument: "before", includeResultMetadata: true },
          );
          if (!result.value) {
            const current = await this.db
              .collection("orders")
              .findOne({ _id: new Types.ObjectId(id) }, { session });
            if (current?.status === "cancelled") return;
            throw new BadRequestException("This order cannot be cancelled");
          }
          for (const line of result.value.lines) {
            await this.db
              .collection("products")
              .updateOne(
                { _id: new Types.ObjectId(line.productId) },
                { $inc: { stock: line.qty } },
                { session },
              );
            await this.db.collection("inventory_events").insertOne(
              {
                productId: line.productId,
                delta: line.qty,
                reason: "sandbox cancellation",
                createdAt: new Date(),
              },
              { session },
            );
          }
        });
        return { status: "cancelled" };
      } finally {
        await session.endSession();
      }
    }
    if (
      kind === "promotions" &&
      merged.status === "approved" &&
      (!merged.name ||
        !merged.text ||
        !merged.startsAt ||
        !merged.endsAt ||
        !Number.isFinite(+new Date(merged.startsAt)) ||
        !Number.isFinite(+new Date(merged.endsAt)) ||
        +new Date(merged.endsAt) <= +new Date(merged.startsAt))
    )
      throw new BadRequestException(
        "Approved promotions require a name, message and valid start/end dates",
      );
    if (kind === "orders" && body.status && body.status !== existing?.status) {
      const transitions: Record<string, string[]> = {
        pending: ["processing", "cancelled"],
        processing: ["fulfilled", "cancelled"],
        fulfilled: [],
        cancelled: [],
      };
      if (!transitions[String(existing?.status)]?.includes(String(body.status)))
        throw new BadRequestException(
          "This order status cannot be changed in that sequence",
        );
    }
    const changes: Record<string, unknown> = { ...body, updatedAt: new Date() };
    if (
      ["media", "comparisons", "reviews"].includes(kind) &&
      ["approved", "rejected"].includes(String(body.status)) &&
      existing?.status !== body.status
    )
      changes.reviewedAt = new Date();
    if (
      kind === "enquiries" &&
      body.status === "resolved" &&
      existing?.status !== "resolved"
    )
      changes.resolvedAt = new Date();
    let result;
    if (id) {
      const updated = await this.db.collection(kind).updateOne({ _id: new Types.ObjectId(id), ...(["media","comparisons","reviews"].includes(kind) && body.status === "approved" ? {consentWithdrawnAt:{$exists:false}} : {}) }, { $set: changes });
      if (!updated.matchedCount) throw new BadRequestException("This contribution changed or publication permission was withdrawn. Reload it before reviewing.");
      result = { id };
    } else {
      result = await this.db.collection(kind).insertOne({
        ...changes,
        status: body.status || "draft",
        createdAt: new Date(),
      });
    }
    await this.db.collection("audit_logs").insertOne({
      actor: req.user.sub,
      action: id ? "update" : "create",
      kind,
      recordId: id || String(result.insertedId),
      createdAt: new Date(),
    });
    return { status: "saved", ...result };
  }
}
