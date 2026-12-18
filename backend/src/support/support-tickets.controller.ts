import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Response } from 'express';
import { Connection, Types, mongo } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

type Actor = { user: { sub: string; role: string; name?: string; email?: string } };
type Attachment = { id: string; mime: string; name?: string };
type Message = { sender: 'customer' | 'staff'; text: string; attachments: Attachment[]; at: Date; staffId?: string };
type Ticket = {
  _id: Types.ObjectId; number: number; customerId: string; customerName?: string; customerEmail?: string; subject: string; topic: string;
  orderReference?: string; status: 'open' | 'answered' | 'closed'; messages: Message[]; unreadByStaff: boolean; unreadByCustomer: boolean;
  createdAt: Date; updatedAt: Date;
};

const staffRoles = ['ADMIN', 'SUPER_ADMIN', 'CUSTOMER_SUPPORT', 'STORE_MANAGER', 'ORDER_MANAGER'];
const topics = { order: 'My order', delivery: 'Delivery', return: 'Return or refund', product: 'Product question', account: 'My account', other: 'Something else' } as const;
const IMAGE_LIMIT = 5 * 1024 * 1024, VIDEO_LIMIT = 15 * 1024 * 1024;

function text(value: unknown, label: string, max: number, required = true) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) throw new BadRequestException(`Enter ${label}.`);
  if (result.length > max) throw new BadRequestException(`Keep ${label} under ${max} characters.`);
  return result;
}
const id = (value: string) => {
  if (!Types.ObjectId.isValid(value)) throw new NotFoundException('Ticket not found.');
  return new Types.ObjectId(value);
};

@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class SupportTicketsController {
  constructor(@InjectConnection() private readonly db: Connection) {}
  private bucket() { return new mongo.GridFSBucket(this.db.getClient().db(this.db.name), { bucketName: 'support_attachments' }); }
  private tickets() { return this.db.collection<Ticket>('support_tickets'); }
  private staff(req: Actor) { if (!staffRoles.includes(req.user.role)) throw new ForbiddenException(); }

  /** Small photos and videos for support chats and return requests. */
  @Post('support/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: VIDEO_LIMIT, files: 1 } }))
  async upload(@Req() req: Actor, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a photo or a short video.');
    const b = file.buffer;
    const mime = b.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? 'image/jpeg'
      : b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png'
      : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp'
      : b.subarray(4, 8).toString() === 'ftyp' ? 'video/mp4' : null;
    if (!mime) throw new BadRequestException('Use a JPEG, PNG or WebP photo, or an MP4 video.');
    if (mime !== 'video/mp4' && b.length > IMAGE_LIMIT) throw new BadRequestException('Photos must be 5 MB or smaller.');
    const today = await this.db.collection('support_attachments.files').countDocuments({ 'metadata.owner': req.user.sub, uploadDate: { $gt: new Date(Date.now() - 86_400_000) } });
    if (today >= 40) throw new BadRequestException('You have uploaded many files today. Please try again tomorrow.');
    const name = String(file.originalname ?? '').replace(/[^\w. -]/g, '').slice(0, 80) || 'attachment';
    const stream = this.bucket().openUploadStream(randomUUID(), { metadata: { owner: req.user.sub, mime, name, size: b.length } });
    await pipeline(Readable.from(b), stream);
    return { id: String(stream.id), mime, name };
  }

  @Get('support/attachments/:id')
  async attachment(@Req() req: Actor, @Param('id') value: string, @Res() res: Response) {
    if (!Types.ObjectId.isValid(value)) throw new NotFoundException();
    const file = await this.bucket().find({ _id: new Types.ObjectId(value) }).next();
    if (!file) throw new NotFoundException();
    const allowed = file.metadata?.owner === req.user.sub || staffRoles.includes(req.user.role)
      || await this.tickets().countDocuments({ customerId: req.user.sub, 'messages.attachments.id': value }) > 0;
    if (!allowed) throw new ForbiddenException();
    res.setHeader('Content-Type', file.metadata?.mime || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    await pipeline(this.bucket().openDownloadStream(file._id), res);
  }

  private async attachments(ids: unknown, owner: string) {
    const list = Array.isArray(ids) ? ids.map(String) : [];
    if (list.length > 4 || list.some(value => !Types.ObjectId.isValid(value))) throw new BadRequestException('Send up to 4 files at a time.');
    if (!list.length) return [];
    const files = await this.db.collection('support_attachments.files').find({ _id: { $in: list.map(value => new Types.ObjectId(value)) }, 'metadata.owner': owner }).toArray();
    if (files.length !== list.length) throw new BadRequestException('One of the files could not be found. Please attach it again.');
    return files.map(file => ({ id: String(file._id), mime: String(file.metadata?.mime), name: file.metadata?.name }));
  }

  private view(ticket: Ticket) {
    return { ...ticket, _id: String(ticket._id), topicLabel: topics[ticket.topic as keyof typeof topics] ?? 'Support' };
  }

  /* ---------- Customer ---------- */
  @Get('support/tickets')
  async mine(@Req() req: Actor) {
    const items = await this.tickets().find({ customerId: req.user.sub }, { projection: { messages: { $slice: -1 } } }).sort({ updatedAt: -1 }).limit(50).toArray();
    return { items: items.map(ticket => this.view(ticket)), topics };
  }

  @Post('support/tickets')
  async open(@Req() req: Actor, @Body() body: Record<string, unknown>) {
    if (req.user.role !== 'CUSTOMER') throw new ForbiddenException('Support tickets are opened by customers.');
    const topic = Object.hasOwn(topics, String(body?.topic)) ? String(body.topic) : 'other';
    const subject = text(body?.subject, 'a short subject', 120);
    const message = text(body?.message, 'your message', 2000);
    const orderReference = text(body?.orderReference, 'the order number', 60, false).toUpperCase() || undefined;
    if (orderReference && !await this.db.collection('orders').countDocuments({ customerId: req.user.sub, reference: orderReference }))
      throw new BadRequestException('Choose one of your own orders.');
    if (await this.tickets().countDocuments({ customerId: req.user.sub, status: { $ne: 'closed' } }) >= 10)
      throw new BadRequestException('You already have 10 open tickets. Please continue in one of them.');
    const user = await this.db.collection('users').findOne({ _id: new Types.ObjectId(req.user.sub) }, { projection: { name: 1, email: 1 } });
    const now = new Date();
    const last = await this.tickets().find({}, { projection: { number: 1 } }).sort({ number: -1 }).limit(1).next();
    const ticket: Omit<Ticket, '_id'> = {
      number: (last?.number ?? 1000) + 1, customerId: req.user.sub, customerName: user?.name, customerEmail: user?.email, subject, topic, orderReference,
      status: 'open', unreadByStaff: true, unreadByCustomer: false, createdAt: now, updatedAt: now,
      messages: [{ sender: 'customer', text: message, attachments: await this.attachments(body?.attachments, req.user.sub), at: now }],
    };
    const result = await this.tickets().insertOne(ticket as Ticket);
    return this.view({ ...ticket, _id: result.insertedId } as Ticket);
  }

  @Get('support/tickets/:id')
  async read(@Req() req: Actor, @Param('id') value: string) {
    const ticket = await this.tickets().findOneAndUpdate({ _id: id(value), customerId: req.user.sub }, { $set: { unreadByCustomer: false } }, { returnDocument: 'after' });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    return this.view(ticket);
  }

  @Post('support/tickets/:id/messages')
  async reply(@Req() req: Actor, @Param('id') value: string, @Body() body: Record<string, unknown>) {
    const attachments = await this.attachments(body?.attachments, req.user.sub);
    const message = text(body?.message, 'your message', 2000, !attachments.length);
    const now = new Date();
    const ticket = await this.tickets().findOneAndUpdate({ _id: id(value), customerId: req.user.sub },
      { $set: { status: 'open', unreadByStaff: true, updatedAt: now }, $push: { messages: { sender: 'customer', text: message, attachments, at: now } } }, { returnDocument: 'after' });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    return this.view(ticket);
  }

  @Post('support/tickets/:id/close')
  async close(@Req() req: Actor, @Param('id') value: string) {
    const ticket = await this.tickets().findOneAndUpdate({ _id: id(value), customerId: req.user.sub }, { $set: { status: 'closed', updatedAt: new Date() } }, { returnDocument: 'after' });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    return this.view(ticket);
  }

  /* ---------- Staff ---------- */
  @Get('admin/support-tickets')
  async list(@Req() req: Actor, @Query('status') status?: string, @Query('q') q?: string) {
    this.staff(req);
    const filter: Record<string, unknown> = {};
    if (status === 'waiting') filter.status = 'open';
    else if (['answered', 'closed'].includes(String(status))) filter.status = status;
    const search = String(q ?? '').trim().slice(0, 60);
    if (search) {
      const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ subject: pattern }, { customerName: pattern }, { customerEmail: pattern }, { orderReference: pattern }, ...(/^\d+$/.test(search) ? [{ number: Number(search) }] : [])];
    }
    const [items, waiting, answered, closed] = await Promise.all([
      this.tickets().find(filter, { projection: { messages: { $slice: -1 } } }).sort({ unreadByStaff: -1, updatedAt: -1 }).limit(100).toArray(),
      this.tickets().countDocuments({ status: 'open' }), this.tickets().countDocuments({ status: 'answered' }), this.tickets().countDocuments({ status: 'closed' }),
    ]);
    return { items: items.map(ticket => this.view(ticket)), counts: { waiting, answered, closed } };
  }

  @Get('admin/support-tickets/:id')
  async staffRead(@Req() req: Actor, @Param('id') value: string) {
    this.staff(req);
    const ticket = await this.tickets().findOneAndUpdate({ _id: id(value) }, { $set: { unreadByStaff: false } }, { returnDocument: 'after' });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    const orders = await this.db.collection('orders').find({ customerId: ticket.customerId }, { projection: { reference: 1, status: 1, createdAt: 1, totalPence: 1, currency: 1, marketCode: 1 } })
      .sort({ createdAt: -1 }).limit(5).toArray();
    return { ...this.view(ticket), orders };
  }

  @Post('admin/support-tickets/:id/messages')
  async staffReply(@Req() req: Actor, @Param('id') value: string, @Body() body: Record<string, unknown>) {
    this.staff(req);
    const attachments = await this.attachments(body?.attachments, req.user.sub);
    const message = text(body?.message, 'a reply', 2000, !attachments.length);
    const now = new Date();
    const ticket = await this.tickets().findOneAndUpdate({ _id: id(value) },
      { $set: { status: 'answered', unreadByCustomer: true, unreadByStaff: false, updatedAt: now },
        $push: { messages: { sender: 'staff', text: message, attachments, at: now, staffId: req.user.sub } } }, { returnDocument: 'after' });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    return this.view(ticket);
  }

  @Post('admin/support-tickets/:id/status')
  async staffStatus(@Req() req: Actor, @Param('id') value: string, @Body() body: Record<string, unknown>) {
    this.staff(req);
    const status = body?.status === 'closed' ? 'closed' : body?.status === 'open' ? 'open' : undefined;
    if (!status) throw new BadRequestException('Choose open or closed.');
    const ticket = await this.tickets().findOneAndUpdate({ _id: id(value) }, { $set: { status, updatedAt: new Date() } }, { returnDocument: 'after' });
    if (!ticket) throw new NotFoundException('Ticket not found.');
    return this.view(ticket);
  }
}
