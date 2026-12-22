import { isPasswordOnlyOwner } from '../auth/local-owner-login';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import nodemailer from 'nodemailer';
import { notificationEvents } from './store-settings';
import { StoreSettingsService } from './store-settings.service';
import { VerificationMailService } from '../auth/verification-mail.service';
import { guestAccessCode } from './guest-orders';
import { clientReviewEnabled } from '../client-review';
import { randomInt,randomUUID,createHmac } from 'node:crypto';

type Event = typeof notificationEvents[number];
const subject: Record<Event, string> = {
  placed: 'Order received', paymentConfirmed: 'Payment confirmed', dispatched: 'Order dispatched',
  trackingUpdated: 'Tracking details updated', delivered: 'Delivery confirmed', cancelled: 'Order cancelled', returnUpdated:'Return update', refundCompleted: 'Refund confirmed',
};
const address = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
type LaunchMail={_id:'GB';version:string;owner:string;sender:string;codeHash?:string;attempts:number;sentAt:Date;verifiedAt?:Date};

@Injectable()
export class OrderNotifications {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private transport?: ReturnType<typeof nodemailer.createTransport>;

  constructor(@InjectConnection() private readonly db: Connection, private readonly settings: StoreSettingsService, private readonly testMail: VerificationMailService) {}

  private isolated() {
    return process.env.ORDER_MAIL_TEST_CAPTURE === 'true' && process.env.OTP_MAIL_TRANSPORT === 'isolated-test' && this.testMail.isolated();
  }

  configured() {
    const env = process.env;
    return !clientReviewEnabled() && env.ORDER_MAIL_ENABLED === 'true' && env.QA_DATASET !== 'true' &&
      Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_APP_PASSWORD &&
      env.ORDER_MAIL_FROM && address.test(env.ORDER_MAIL_FROM)) &&
      ['true','false'].includes(env.SMTP_SECURE || '') &&
      Number.isInteger(Number(env.SMTP_PORT)) && Number(env.SMTP_PORT) > 0;
  }

  async setupStatus() {
    const {value} = await this.settings.get('notifications');
    const mailConfigured = this.configured();
    const configuredSender = mailConfigured ? process.env.ORDER_MAIL_FROM : undefined;
    const senderMatches = !value.senderEmail || value.senderEmail.toLowerCase() === configuredSender?.toLowerCase();
    const domainVerified = mailConfigured && senderMatches && process.env.ORDER_MAIL_DOMAIN_VERIFIED === 'true';
    const deliveryAccepted = await this.db.collection('order_notification_jobs').findOne({
      status:'accepted_by_mail_server', isolated:{$ne:true}, sender:configuredSender ?? null,
    },{sort:{updatedAt:-1},projection:{updatedAt:1}});
    const verified=domainVerified?await this.launchMail().findOne({_id:'GB',sender:configuredSender,verifiedAt:{$type:'date'}},{projection:{verifiedAt:1}}):null;
    return {mailConfigured, configuredSender, domainVerified, senderMatches, deliveryAcceptedAt:deliveryAccepted?.updatedAt,launchDeliveryVerifiedAt:verified?.verifiedAt};
  }

  private launchMail(){return this.db.collection<LaunchMail>('launch_mail_verification');}

  private launchCode(version:string,code:string) {
    return createHmac('sha256',process.env.OTP_SECRET!).update('launch-email:'+version+':'+code).digest('hex');
  }

  async sendLaunchCheck(owner:{sub:string;email:string;role?:string}) {
    if(process.env.NODE_ENV!=='production'||!address.test(owner.email))throw new ForbiddenException('Order emails are checked on the live store by the owner.');
    const {domainVerified,configuredSender,launchDeliveryVerifiedAt}=await this.setupStatus();
    if(!domainVerified||!configuredSender||!this.transport)throw new ServiceUnavailableException('Order emails are not set up on the server yet.');
    if(launchDeliveryVerifiedAt)return {verified:true};
    // An owner who signs in without a code may not have that mailbox, so the store's own mailbox receives the check.
    const recipient=isPasswordOnlyOwner(owner)?configuredSender:owner.email;
    const now=new Date(),version=randomUUID(),code=String(randomInt(0,1_000_000)).padStart(6,'0');
    try {
      await this.launchMail().replaceOne({_id:'GB',sentAt:{$lt:new Date(+now-60_000)}},{version,owner:owner.sub,sender:configuredSender,
        codeHash:this.launchCode(version,code),attempts:0,sentAt:now},{upsert:true});
    } catch(error) {
      if((error as {code?:number}).code===11000)throw new ConflictException('Wait one minute before sending another code.');
      throw error;
    }
    try {
      const sent=await this.transport.sendMail({from:configuredSender,to:recipient,subject:'SHENERIO order email check',
        text:'Enter this code in Payment Setup within ten minutes to confirm that order emails arrive.\n\n'+code});
      if(!sent.accepted.length)throw new Error('Sender rejected');
    } catch {
      await this.launchMail().deleteOne({_id:'GB',version});
      throw new ServiceUnavailableException('The email could not be sent. Check the email settings on the server.');
    }
    return {sent:true,recipient};
  }

  async verifyLaunchCheck(owner:string,code:unknown) {
    if(typeof code!=='string'||!/^\d{6}$/.test(code))throw new BadRequestException('Enter the six-digit code from the email.');
    const {domainVerified,configuredSender}=await this.setupStatus();
    if(process.env.NODE_ENV!=='production'||!domainVerified||!configuredSender)throw new ForbiddenException('Verify the configured order sender first.');
    const row=await this.launchMail().findOne({_id:'GB',owner,sender:configuredSender,codeHash:{$exists:true}});
    if(!row)throw new BadRequestException('Send a new code first.');
    const valid={_id:'GB' as const,version:row.version,codeHash:{$exists:true},attempts:{$lt:5},sentAt:{$gt:new Date(Date.now()-10*60_000)}};
    const verified=await this.launchMail().updateOne({...valid,codeHash:this.launchCode(row.version,code)},
      {$set:{verifiedAt:new Date()},$unset:{codeHash:''}});
    if(!verified.matchedCount){
      await this.launchMail().updateOne(valid,{$inc:{attempts:1}});
      throw new BadRequestException('The code is wrong or has expired. Send a new one if needed.');
    }
    // Card customers must receive these two emails, so switch them on with the confirmed sender.
    const {value}=await this.settings.get('notifications');
    const events=[...new Set([...value.events,'placed','paymentConfirmed'])];
    if(events.length!==value.events.length)await this.db.collection<{_id:string}>('commerce_settings').updateOne({_id:'operations-notifications'},
      {$set:{value:{...value,events},updatedAt:new Date(),updatedBy:owner},$inc:{revision:1}},{upsert:true});
    return {verified:true};
  }

  async onModuleInit() {
    const queue = this.db.collection('order_notification_jobs');
    await queue.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await queue.createIndex({ status: 1, createdAt: 1 });
    if (!this.configured() && !this.isolated()) return;
    const env = process.env;
    const secure = env.SMTP_SECURE === 'true';
    if (this.configured()) this.transport = nodemailer.createTransport({
      host: env.SMTP_HOST, port: Number(env.SMTP_PORT), secure, requireTLS: !secure,
      auth: { user: env.SMTP_USER, pass: env.SMTP_APP_PASSWORD },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
    });
    this.timer = setInterval(() => { void this.work().catch(() => { /* The next poll retries database access. */ }); }, this.isolated() ? 350 : 10000);
    this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); this.transport?.close(); }

  async enqueue(order: { _id: unknown; sandbox?: boolean; email?: unknown }, event: Event, session: ClientSession, revision?: string) {
    const isolated = order.sandbox === true && this.isolated() && typeof order.email === 'string' && order.email.toLowerCase().endsWith('.invalid');
    if (!isolated && order.sandbox !== false) return;
    const {value} = await this.settings.get('notifications', session);
    if (!isolated && !value.events.includes(event)) return;
    const ready = this.configured() && (!value.senderEmail
      || value.senderEmail.toLowerCase() === process.env.ORDER_MAIL_FROM?.toLowerCase() && process.env.ORDER_MAIL_DOMAIN_VERIFIED === 'true');
    const now = new Date();
    const orderId = String(order._id);
    await this.db.collection<any>('order_notification_jobs').updateOne(
      { _id: [orderId, event, revision].filter(Boolean).join(':') },
      { $setOnInsert: { orderId, event, isolated, status: isolated||ready?'queued':'awaiting_provider', createdAt: now, expiresAt: new Date(+now + 30 * 86400000) } },
      { session, upsert: true },
    );
  }

  private async work() {
    const isolated = this.isolated();
    if (this.running || !(isolated || this.transport && this.configured())) return;
    this.running = true;
    const queue = this.db.collection('order_notification_jobs');
    try {
      const now = new Date();
      await queue.updateMany({ status: 'sending', startedAt: { $lt: new Date(+now - 600000) } }, { $set: { status: 'needs_review' } });
      await queue.updateMany({ status: 'queued', createdAt: { $lt: new Date(+now - 86400000) } }, { $set: { status: 'expired' } });
      const { value: job } = await queue.findOneAndUpdate(
        { status: 'queued', isolated: isolated ? true : { $ne: true } }, { $set: { status: 'sending', startedAt: now } }, { sort: { createdAt: 1 }, returnDocument: 'after', includeResultMetadata: true },
      );
      if (!job) return;
      const preferences = (await this.settings.get('notifications')).value;
      const event = job.event as Event;
      const order = await this.db.collection('orders').findOne({ _id: new Types.ObjectId(job.orderId), sandbox: isolated });
      let status = 'skipped';
      if (order && (isolated ? String(order.email).toLowerCase().endsWith('.invalid') : preferences.events.includes(event)) && subject[event] && address.test(String(order.email))) {
        const reference = String(order.reference).replace(/[\r\n]/g,'').slice(0,100);
        const tracking = ['dispatched','trackingUpdated'].includes(event) && order.trackingReference ? '\nTracking reference: ' + order.trackingReference : '';
        const title = (isolated ? 'Sandbox · ' : '') + subject[event] + ' · ' + reference;
        const access = event === 'placed' ? guestAccessCode(order) : undefined;
        const guest = access ? '\n\nUse the order reference and this access code on the SHENERIO order tracking page:\n' + access + '\nKeep this code private.' : '';
        const detail=event==='returnUpdated'?'\n\nSee your order history or contact Customer Care for the current return status.':'';
        const body = 'SHENERIO London\n\n' + subject[event] + ' for order ' + reference + '.' + detail + tracking + guest;
        try {
          if (isolated) {
            await this.testMail.deliver(order.email, { subject: title, text: body, html: '' }, 'order-notification:' + job._id);
            status = 'captured_test_email';
          } else if (this.transport && (!preferences.senderEmail || preferences.senderEmail.toLowerCase() === process.env.ORDER_MAIL_FROM?.toLowerCase() && process.env.ORDER_MAIL_DOMAIN_VERIFIED === 'true')) {
            const result = await this.transport.sendMail({
            from: { name: preferences.senderName || 'SHENERIO London', address: process.env.ORDER_MAIL_FROM! },
            to: order.email, replyTo: preferences.replyTo || undefined,
              subject: title, text: body,
            });
            status = result.accepted.length ? 'accepted_by_mail_server' : 'rejected_by_mail_server';
          }
        } catch {
          // SMTP errors can be ambiguous. An operator should check before retrying.
          status = 'needs_review';
        }
      }
      await queue.updateOne({ _id: job._id, status: 'sending' }, { $set: { status, updatedAt: new Date(),
        ...(status==='accepted_by_mail_server'?{sender:process.env.ORDER_MAIL_FROM}:{}) } });
    } finally { this.running = false; }
  }
}
