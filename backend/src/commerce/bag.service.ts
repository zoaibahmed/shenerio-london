import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection, ClientSession, Types } from "mongoose";
import { randomBytes, createHash } from "node:crypto";
import { MarketService, MarketProduct } from './market.service';
import { Market, markets } from './markets';
import { SessionsService } from "../auth/sessions.service";
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
type Line = { productId: string; qty: number };
@Injectable()
export class BagService {
  constructor(
    @InjectConnection() private db: Connection,
    private sessions: SessionsService,
    private markets: MarketService,
  ) {}
  async onModuleInit() {
    await this.db
      .collection("carts")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }
  async create() {
    const token = randomBytes(32).toString("hex");
    await this.db
      .collection("carts")
      .insertOne({
        tokenHash: hash(token),
        lines: [],
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 86400000),
      });
    return { token, lines: [] };
  }
  async reference(token: string, session?: ClientSession) {
    if (!/^[a-f0-9]{64}$/.test(token || ""))
      throw new UnauthorizedException(
        "Your bag session has expired. Please try again.",
      );
    const cart = await this.db
      .collection("carts")
      .findOne({ tokenHash: hash(token) }, { session });
    if (!cart || (cart.expiresAt && +new Date(cart.expiresAt) < Date.now()))
      throw new UnauthorizedException(
        "Your bag session has expired. Please try again.",
      );
    return cart;
  }
  async resolve(
    token: string,
    authorization?: string,
    session?: ClientSession,
  ) {
    const cart = await this.reference(token, session);
    if (!cart.customerId)
      return {
        cart,
        collection: "carts",
        id: cart._id,
        lines: cart.lines as Line[],
      };
    const bearer = authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!bearer)
      throw new UnauthorizedException(
        "Sign in to open your saved account bag.",
      );
    const login = await this.sessions.validate(bearer);
    if (login.userId !== cart.customerId)
      throw new ForbiddenException("This bag belongs to another account.");
    const account = await this.db
      .collection<any>("account_carts")
      .findOne({ _id: cart.customerId }, { session });
    return account
      ? {
          cart,
          collection: "account_carts",
          id: account._id,
          lines: account.lines as Line[],
        }
      : {
          cart,
          collection: "carts",
          id: cart._id,
          lines: cart.lines as Line[],
        };
  }
  async get(token: string, authorization?: string, country: Market = "GB", session?: ClientSession) {
    const { lines } = await this.resolve(token, authorization, session);
    const products = await this.db
      .collection("products")
      .find({
        _id: {
          $in: lines
            .filter((l) => Types.ObjectId.isValid(l.productId))
            .map((l) => new Types.ObjectId(l.productId)),
        },
        status: "published",
        deletedAt: { $exists: false },
      }, { session })
      .toArray();
    const catalogue = await this.markets.publicProducts(country, products as unknown as MarketProduct[], session);
    const result = lines.map((line) => {
      const product = catalogue.find((p) => String(p._id) === line.productId);
      return {
        ...line,
        name: (products.find(p => String(p._id) === line.productId)?.name as string) || "Unavailable product",
        pricePence: product?.pricePence ?? null,
        weightGrams: products.find(p => String(p._id) === line.productId)?.weightGrams,
        available: product
          ? Math.max(0, product.stock - (product.reserved || 0))
          : 0,
        unavailable: !product || product.pricePence === null,
      };
    });
    return {
      lines: result,
      currency: markets[country].currency,
      subtotalPence: result.some(line => line.pricePence === null) ? null : result.reduce((n, l) => n + l.qty * (l.pricePence ?? 0), 0),
    };
  }
  async claim(token: string, customerId: string, authorization: string, country: Market = "GB") {
    const session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        const guest = await this.reference(token, session);
        if (guest.customerId && guest.customerId !== customerId)
          throw new ForbiddenException("This bag belongs to another account.");
        const existing = await this.db
          .collection<any>("account_carts")
          .findOne({ _id: customerId }, { session });
        const candidates = await this.db
          .collection("carts")
          .find(
            {
              $or: [{ _id: guest._id }, { customerId }],
              accountLinked: { $ne: true },
            },
            { session },
          )
          .toArray();
        const totals = new Map<string, number>();
        for (const line of [
          ...(existing?.lines || []),
          ...candidates.flatMap((c) => c.lines || []),
        ] as Line[])
          totals.set(
            line.productId,
            (totals.get(line.productId) || 0) + line.qty,
          );
        if ([...totals.values()].some((qty) => qty > 99))
          throw new BadRequestException(
            "Your combined bags contain more than 99 of one item. Reduce a quantity before signing in again.",
          );
        await this.db
          .collection<any>("account_carts")
          .updateOne(
            { _id: customerId },
            {
              $set: {
                lines: [...totals].map(([productId, qty]) => ({
                  productId,
                  qty,
                })),
                updatedAt: new Date(),
              },
              $setOnInsert: { createdAt: new Date() },
            },
            { upsert: true, session },
          );
        await this.db
          .collection("carts")
          .updateMany(
            { _id: { $in: [guest._id, ...candidates.map((c) => c._id)] } },
            {
              $set: {
                customerId,
                accountLinked: true,
                lines: [],
                updatedAt: new Date(),
              },
            },
            { session },
          );
      });
      return this.get(token, authorization, country);
    } finally {
      await session.endSession();
    }
  }
  async item(
    token: string,
    body: { productId: string; qty: number; mode?: string },
    authorization?: string,
    country: Market = "GB",
  ) {
    if (
      !Types.ObjectId.isValid(body.productId) ||
      !Number.isInteger(body.qty) ||
      body.qty < 0 ||
      body.qty > 99 ||
      (body.mode && !["add", "set"].includes(body.mode))
    )
      throw new BadRequestException("Choose a valid quantity.");
    const session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        const bag = await this.resolve(token, authorization, session);
        const current =
            bag.lines.find((l) => l.productId === body.productId)?.qty || 0,
          qty = body.mode === "add" ? current + body.qty : body.qty;
        if (qty > 99) throw new BadRequestException("Choose up to 99 items.");
        if (qty) {
          const product = await this.db
            .collection("products")
            .findOne(
              { _id: new Types.ObjectId(body.productId), status: "published" },
              { session },
            );
          const [local] = product ? await this.markets.publicProducts(country, [product as unknown as MarketProduct], session) : [];
          if (qty > current && (!local || local.pricePence === null || local.stock - local.reserved < qty))
            throw new BadRequestException(
              "This quantity is currently unavailable. Please choose fewer items or return later.",
            );
        }
        const lines = bag.lines.filter((l) => l.productId !== body.productId);
        if (qty) lines.push({ productId: body.productId, qty });
        await this.db
          .collection<any>(bag.collection)
          .updateOne(
            { _id: bag.id },
            { $set: { lines, updatedAt: new Date() } },
            { session },
          );
      });
      return this.get(token, authorization, country);
    } finally {
      await session.endSession();
    }
  }
}
