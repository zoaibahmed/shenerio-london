import {
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection } from "mongoose";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ApiBearerAuth } from "@nestjs/swagger";
import { netMerchandise } from './pricing';
import { StoreSettingsService } from './store-settings.service';
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("admin")
export class AnalyticsController {
  constructor(@InjectConnection() private db: Connection, private readonly settings: StoreSettingsService) {}
  @Get("analytics") async analytics(
    @Req() req: any,
    @Query("days") days: string,
    @Query("from") from: string,
    @Query("to") to: string,
  ) {
    if (
      !["ADMIN", "SUPER_ADMIN", "STORE_MANAGER", "ORDER_MANAGER"].includes(
        req.user.role,
      )
    )
      throw new ForbiddenException();
    const lowStock = (await this.settings.get('inventory')).value.lowStock;
    const londonDay = (value: string, last = false) => {
      let date = new Date(value + "T00:00:00Z");
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(+date) ||
        date.toISOString().slice(0, 10) !== value
      )
        throw new BadRequestException("Invalid reporting date");
      if (last) date = new Date(+date + 86400000);
      const zone =
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/London",
          timeZoneName: "shortOffset",
        })
          .formatToParts(date)
          .find((p) => p.type === "timeZoneName")?.value || "GMT";
      const offset = Number(zone.replace("GMT", "") || 0) * 3600000;
      return new Date(+date - offset - (last ? 1 : 0));
    };
    const count = [7, 30, 90].includes(Number(days)) ? Number(days) : 30,
      end = to ? londonDay(to, true) : new Date(),
      start = from ? londonDay(from) : new Date(+end - count * 86400000);
    if (
      !Number.isFinite(+start) ||
      !Number.isFinite(+end) ||
      end < start ||
      +end - +start > 366 * 86400000
    )
      throw new BadRequestException("Choose a range of up to 366 days");
    const previousStart = new Date(+start - (+end - +start));
    const period = { createdAt: { $gte: start, $lte: end } },
      live = { sandbox: { $ne: true } },
      paid = { ...live, currency: { $in: ["GBP", null] }, paymentStatus: "paid" },
      net = netMerchandise;
    const dailyPipeline = (match: object) => [
      { $match: match },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$createdAt",
              timezone: "Europe/London",
            },
          },
          orders: { $sum: 1 },
          sales: { $sum: net },
        },
      },
      { $sort: { _id: 1 } },
    ];
    const [
      daily,
      prior,
      productSales,
      statuses,
      sandbox,
      registrations,
      subscribers,
      enquiries,
      chats,
      media,
      reviews,
      comparisons,
      inventory,
      activity,
      operations,
      repeat,
    ] = await Promise.all([
      this.db
        .collection("orders")
        .aggregate(dailyPipeline({ ...period, ...paid }))
        .toArray(),
      this.db
        .collection("orders")
        .aggregate([
          {
            $match: { ...paid, createdAt: { $gte: previousStart, $lt: start } },
          },
          { $group: { _id: null, sales: { $sum: net }, orders: { $sum: 1 } } },
        ])
        .toArray(),
      this.db
        .collection("orders")
        .aggregate([
          { $match: { ...period, ...paid } },
          { $unwind: "$lines" },
          {
            $group: {
              _id: "$lines.productId",
              name: { $first: "$lines.name" },
              units: { $sum: "$lines.qty" },
              sales: {
                $sum: { $multiply: ["$lines.pricePence", "$lines.qty"] },
              },
            },
          },
          { $sort: { sales: -1 } },
          { $limit: 10 },
        ])
        .toArray(),
      this.db
        .collection("orders")
        .aggregate([
          { $match: { ...period, ...live } },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ])
        .toArray(),
      this.db.collection("orders").countDocuments({ ...period, sandbox: true }),
      this.db
        .collection("users")
        .countDocuments({
          ...period,
          role: "CUSTOMER",
          developmentOnly: { $ne: true },
        }),
      this.db
        .collection("subscribers")
        .countDocuments({ ...period, status: "subscribed" }),
      this.db
        .collection("enquiries")
        .find(period, {
          projection: {
            status: 1,
            createdAt: 1,
            updatedAt: 1,
            resolvedAt: 1,
            reviewedAt: 1,
          },
        })
        .toArray(),
      this.db
        .collection("conversations")
        .find(period, { projection: { createdAt: 1, messages: 1, status: 1 } })
        .toArray(),
      this.db
        .collection("media")
        .find(period, {
          projection: {
            status: 1,
            video: 1,
            createdAt: 1,
            updatedAt: 1,
            reviewedAt: 1,
          },
        })
        .toArray(),
      this.db
        .collection("reviews")
        .find(period, {
          projection: {
            status: 1,
            createdAt: 1,
            updatedAt: 1,
            resolvedAt: 1,
            reviewedAt: 1,
          },
        })
        .toArray(),
      this.db
        .collection("comparisons")
        .find(period, {
          projection: {
            status: 1,
            createdAt: 1,
            updatedAt: 1,
            resolvedAt: 1,
            reviewedAt: 1,
          },
        })
        .toArray(),
      this.db
        .collection("inventory_events")
        .aggregate([
          { $match: period },
          {
            $group: {
              _id: null,
              movements: { $sum: 1 },
              units: { $sum: "$delta" },
            },
          },
        ])
        .toArray(),
      this.db
        .collection("audit_logs")
        .find({}, { projection: { action: 1, kind: 1, createdAt: 1 } })
        .sort({ createdAt: -1 })
        .limit(8)
        .toArray(),
      Promise.all([
        this.db
          .collection("orders")
          .countDocuments({
            sandbox: { $ne: true },
            status: { $in: ["pending", "processing"] },
          }),
        this.db
          .collection("products")
          .countDocuments({
            status: { $ne: "archived" },
            $expr: { $lte: [{ $subtract: ["$stock", { $ifNull: ["$reserved", 0] }] }, lowStock] },
          }),
        this.db.collection("conversations").countDocuments({ unread: true }),
      ]),
      this.db
        .collection("orders")
        .aggregate([
          { $match: { ...period, ...paid } },
          { $group: { _id: "$customerId", orders: { $sum: 1 } } },
          {
            $group: {
              _id: null,
              active: { $sum: 1 },
              repeat: { $sum: { $cond: [{ $gte: ["$orders", 2] }, 1, 0] } },
            },
          },
        ])
        .toArray(),
    ]);
    const sales = daily.reduce((n, r) => n + r.sales, 0),
      paidOrders = daily.reduce((n, r) => n + r.orders, 0),
      content = [...media, ...reviews, ...comparisons],
      moderated = content.filter(
        (r) =>
          ["approved", "rejected"].includes(r.status) &&
          r.reviewedAt &&
          r.createdAt,
      ),
      responses = chats.flatMap((c) => {
        const first = c.messages?.find((m: any) => m.sender === "staff");
        return first ? [+new Date(first.at) - +new Date(c.createdAt)] : [];
      });
    const resolvedTimes = enquiries
      .filter((e) => e.status === "resolved" && e.resolvedAt)
      .map((e) => +new Date(e.resolvedAt) - +new Date(e.createdAt));
    const verifiedRefunds = await this.db
      .collection("orders")
      .aggregate([
        { $match: { ...period, ...paid, refundVerified: true } },
        { $group: { _id: null, total: { $sum: "$refundPence" } } },
      ])
      .toArray();
    const [openEnquiries, pendingMedia, pendingReviews, pendingComparisons] =
      await Promise.all([
        this.db
          .collection("enquiries")
          .countDocuments({ status: { $ne: "resolved" } }),
        this.db.collection("media").countDocuments({ status: "draft" }),
        this.db.collection("reviews").countDocuments({ status: "draft" }),
        this.db.collection("comparisons").countDocuments({ status: "draft" }),
      ]);
    const [orderDaily,extraActivity]=await Promise.all([
      this.db.collection("orders").aggregate([{$match:{...period,...live}},{$group:{_id:{$dateToString:{format:"%Y-%m-%d",date:"$createdAt",timezone:"Europe/London"}},orders:{$sum:1}}},{$sort:{_id:1}}]).toArray(),
      this.db.collection("orders").aggregate([
        {$project:{action:{$cond:[{$eq:["$sandbox",true]},"sandbox_order_placed","order_placed"]},kind:{$literal:"orders"},createdAt:1}},
        {$unionWith:{coll:"users",pipeline:[{$match:{role:"CUSTOMER"}},{$project:{action:{$literal:"customer_registered"},kind:{$literal:"customers"},createdAt:1}}]}},
        {$unionWith:{coll:"inventory_events",pipeline:[{$project:{action:{$literal:"stock_adjusted"},kind:{$literal:"inventory"},createdAt:1}}]}},
        {$match:{createdAt:{$type:"date"}}},{$sort:{createdAt:-1}},{$limit:8}
      ]).toArray(),
    ]);
    const productionOrders = statuses.reduce((n, row) => n + row.count, 0),
      cancelled = statuses.find((row) => row._id === "cancelled")?.count || 0;
    return {
      verifiedRefundPence: verifiedRefunds[0]?.total || 0,
      productionOrders,
      cancellationRate: productionOrders ? cancelled / productionOrders : null,
      orderFrequency: repeat[0]?.active ? paidOrders / repeat[0].active : null,
      dataset:
        process.env.QA_DATASET === "true" ? "isolated-test" : "development",
      range: {
        from: start,
        to: end,
        timeZone: "Europe/London",
        currency: "GBP",
      },
      salesPence: sales,
      paidOrders,
      aovPence: paidOrders ? Math.round(sales / paidOrders) : null,
      previous: prior[0] || { sales: 0, orders: 0 },
      daily,
      orderDaily,
      productSales,
      statuses,
      sandboxOrders: sandbox,
      registrations,
      activeCustomers: repeat[0]?.active || 0,
      repeatCustomers: repeat[0]?.repeat || 0,
      subscribers,
      operations: {
        fulfilment: operations[0],
        lowStock: operations[1],
        unreadChats: operations[2],
        enquiries: openEnquiries,
        pendingContent: pendingMedia + pendingReviews + pendingComparisons,
      },
      support: {
        resolutionMs: resolvedTimes.length
          ? Math.round(
              resolvedTimes.reduce((a, b) => a + b, 0) / resolvedTimes.length,
            )
          : null,
        new: enquiries.length,
        resolved: enquiries.filter((e) => e.status === "resolved").length,
        firstResponseMs: responses.length
          ? Math.round(responses.reduce((a, b) => a + b, 0) / responses.length)
          : null,
        sampledResponses: responses.length,
      },
      moderation: {
        pendingReviews: reviews.filter((r) => r.status === "draft").length,
        pendingPhotos: media.filter((r) => r.status === "draft" && !r.video)
          .length,
        pendingVideos: media.filter((r) => r.status === "draft" && r.video)
          .length,
        pendingComparisons: comparisons.filter((r) => r.status === "draft")
          .length,
        approved: content.filter((r) => r.status === "approved").length,
        rejected: content.filter((r) => r.status === "rejected").length,
        averageMs: moderated.length
          ? Math.round(
              moderated.reduce(
                (n, r) =>
                  n + (+new Date(r.reviewedAt) - +new Date(r.createdAt)),
                0,
              ) / moderated.length,
            )
          : null,
      },
      inventory: inventory[0] || { movements: 0, units: 0 },
      activity: [...activity,...extraActivity].sort((a,b)=>+new Date(b.createdAt)-+new Date(a.createdAt)).slice(0,8),
      funnel: {
        available: false,
        reason:
          "Visitor journey tracking is not enabled. Conversion and abandonment rates are unavailable until consent and a reliable event collection strategy are configured.",
      },
    };
  }
  @Get("telemetry") async telemetry(@Req() req: any) {
    if (!["ADMIN", "SUPER_ADMIN"].includes(req.user.role))
      throw new ForbiddenException();
    const items = await this.db
      .collection("api_metrics")
      .aggregate([
        { $match: { minute: { $gte: new Date(Date.now() - 86400000) } } },
        {
          $group: {
            _id: { route: "$route", method: "$method" },
            requests: { $sum: "$count" },
            errors: { $sum: "$errors" },
            durationMs: { $sum: "$durationMs" },
            maxMs: { $max: "$maxMs" },
          },
        },
        { $sort: { requests: -1 } },
        { $limit: 30 },
      ])
      .toArray();
    const security = await this.db
      .collection("security_metrics")
      .aggregate([
        { $match: { minute: { $gte: new Date(Date.now() - 86400000) } } },
        { $group: { _id: "$status", count: { $sum: "$count" } } },
      ])
      .toArray();
    return {
      security,
      database: this.db.readyState === 1 ? "connected" : "unavailable",
      retentionDays: 30,
      windowHours: 24,
      items: items.map((i) => ({
        ...i,
        meanMs: Math.round(i.durationMs / i.requests),
      })),
      backgroundJobs: {
        failed: await this.db
          .collection("mail_outbox")
          .countDocuments({ status: "failed" }),
        awaitingProvider: await this.db
          .collection("mail_outbox")
          .countDocuments({ status: "awaiting_provider" }),
      },
    };
  }
}
