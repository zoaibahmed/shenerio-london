import { ApiBearerAuth } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Headers,
  UnauthorizedException,
  BadRequestException,
  UseGuards,
  Res,
  Req,
  ForbiddenException,
} from "@nestjs/common";
import { Response } from "express";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection, Types } from "mongoose";
import { randomBytes, createHash } from "crypto";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OwnerConfirmation } from "../auth/owner-confirmation.service";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
type ChatMessages = {unread:boolean;messages:{sender:'customer'|'staff';text:string;at:Date;staffId?:string}[]};
function text(value: unknown, max = 2000) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new BadRequestException("Complete the required fields");
  return value.trim();
}
@Controller()
export class SupportController {
  constructor(@InjectConnection() private db: Connection, private readonly owner: OwnerConfirmation) {}
  @Post("contact") async contact(@Body() body: Record<string, unknown>) {
    const name = text(body.name, 120),
      email = text(body.email, 254),
      message = text(body.message);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new BadRequestException("Invalid email");
    const result = await this.db.collection("enquiries").insertOne({
      name,
      email,
      message,
      ...(body.marketCode === "GB" || body.marketCode === "BD" ? { marketCode: body.marketCode } : {}),
      subject:
        typeof body.subject === "string" ? body.subject.slice(0, 200) : "",
      order: typeof body.order === "string" ? body.order.slice(0, 100) : "",
      status: "new",
      createdAt: new Date(),
    });
    return { status: "received", receiptId: String(result.insertedId) };
  }
  @Post("newsletter") async newsletter(@Body() body: Record<string, unknown>) {
    const email = text(body.email, 254).toLowerCase();
    if (body.consent !== true || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new BadRequestException("Valid email and consent required");
    const token = randomBytes(32).toString("hex");
    await this.db.collection("subscribers").updateOne(
      { email },
      {
        $set: {
          status: "subscribed",
          consentAt: new Date(),
          unsubscribeHash: hash(token),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true },
    );
    return {
      status: "subscribed",
      emailDelivery: "not_configured",
      unsubscribeToken: token,
    };
  }
  @Post("newsletter/unsubscribe") async unsubscribe(
    @Body() body: { token: string },
  ) {
    await this.db
      .collection("subscribers")
      .updateOne(
        { unsubscribeHash: hash(text(body.token, 128)) },
        { $set: { status: "unsubscribed", unsubscribedAt: new Date() } },
      );
    return { status: "unsubscribed" };
  }
  @Post("chat") async chat(@Body() body: Record<string, unknown>) {
    const name = text(body.name, 120),
      contact = text(body.contact, 254),
      country = text(body.country, 100),
      message = text(body.message),
      token = randomBytes(32).toString("hex");
    const result = await this.db.collection("conversations").insertOne({
      name,
      contact,
      country,
      tokenHash: hash(token),
      status: "open",
      unread: true,
      messages: [{ sender: "customer", text: message, at: new Date() }],
      createdAt: new Date(),
    });
    return {
      id: String(result.insertedId),
      token,
      status: "open",
      staffAvailability: "offline",
    };
  }
  async conversation(id: string, token: string) {
    if (!Types.ObjectId.isValid(id) || !token)
      throw new UnauthorizedException();
    const record = await this.db
      .collection("conversations")
      .findOne(
        { _id: new Types.ObjectId(id), tokenHash: hash(token) },
        { projection: { tokenHash: 0 } },
      );
    if (!record) throw new UnauthorizedException();
    return {
      ...record,
      staffAvailability:
        (await this.db
          .collection("staff_presence")
          .countDocuments({ seenAt: { $gt: new Date(Date.now() - 90000) } })) >
        0
          ? "online"
          : "offline",
    };
  }
  @Get("chat/:id") get(
    @Param("id") id: string,
    @Headers("x-conversation-token") token: string,
  ) {
    return this.conversation(id, token);
  }
  @Post("chat/:id/messages") async send(
    @Param("id") id: string,
    @Headers("x-conversation-token") token: string,
    @Body() body: { message: string },
  ) {
    await this.conversation(id, token);
    await this.db.collection<ChatMessages>("conversations").updateOne(
      { _id: new Types.ObjectId(id) },
      {
        $set: { unread: true },
        $push: {
          messages: {
            sender: "customer",
            text: text(body.message),
            at: new Date(),
          },
        },
      },
    );
    return { status: "received" };
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post("admin/subscribers/export") async export(
    @Req() req: any,
    @Body() body: { password?:string },
    @Res() res: Response,
  ) {
    await this.owner.confirm(req.user, body?.password);
    const rows = await this.db
      .collection("subscribers")
      .find({})
      .limit(10000)
      .toArray();
    const cell = (value: unknown) => {
      let text = String(value ?? "");
      if (/^\s*[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const csv = [
      ["Email", "Status", "Consent recorded"],
      ...rows.map((row) => [
        row.email,
        row.status,
        row.consentAt?.toISOString() || "",
      ]),
    ]
      .map((row) => row.map(cell).join(","))
      .join("\r\n");
    await this.db.collection('audit_logs').insertOne({ actor: req.user.sub, kind: 'subscribers', action: 'subscriber_export', count: rows.length, createdAt: new Date() });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="shenerio-subscribers.csv"',
    );
    res.status(200).send(csv);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post("admin/chat/presence") async presence(
    @Req() req: any,
    @Body() body: { online: boolean },
  ) {
    if (!["ADMIN", "SUPER_ADMIN", "CUSTOMER_SUPPORT", "STORE_MANAGER"].includes(req.user.role))
      throw new ForbiddenException();
    if (body.online === false)
      await this.db
        .collection("staff_presence")
        .deleteOne({ staffId: req.user.sub });
    else
      await this.db
        .collection("staff_presence")
        .updateOne(
          { staffId: req.user.sub },
          { $set: { seenAt: new Date() } },
          { upsert: true },
        );
    return { status: "updated" };
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get("admin/support/:collection") async inbox(
    @Req() request: any,
    @Param("collection") collection: string,
  ) {
    if (
      !["ADMIN", "SUPER_ADMIN", "CUSTOMER_SUPPORT", "STORE_MANAGER"].includes(request.user.role)
    )
      throw new ForbiddenException();
    if (!["enquiries", "subscribers", "conversations"].includes(collection))
      throw new BadRequestException();
    return {
      items: await this.db
        .collection(collection)
        .find({}, { projection: { tokenHash: 0, unsubscribeHash: 0 } })
        .sort({ createdAt: -1 })
        .limit(25)
        .toArray(),
    };
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post("admin/chat/:id/messages") async reply(
    @Req() request: any,
    @Param("id") id: string,
    @Body() body: { message: string },
  ) {
    if (
      !["ADMIN", "SUPER_ADMIN", "CUSTOMER_SUPPORT", "STORE_MANAGER"].includes(request.user.role)
    )
      throw new ForbiddenException();
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException();
    await this.db.collection<ChatMessages>("conversations").updateOne(
      { _id: new Types.ObjectId(id) },
      {
        $set: { unread: false },
        $push: {
          messages: {
            sender: "staff",
            text: text(body.message),
            at: new Date(),
            staffId: request.user.sub,
          },
        },
      },
    );
    return { status: "sent" };
  }
}
