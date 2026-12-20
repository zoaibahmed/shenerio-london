import { Injectable, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { randomBytes, createHash, createHmac, createCipheriv, createDecipheriv } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { VerificationMailService } from './verification-mail.service';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const accepted = { status: 'accepted', message: 'If this email is registered, a password reset link will arrive shortly. Check your spam folder too. If it does not arrive, try again later or contact Customer Care.' };

@Injectable()
export class PasswordRecoveryService {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  constructor(@InjectConnection() private db: Connection, private mail: VerificationMailService) {}
  private key() {
    const secret = process.env.OTP_SECRET || process.env.JWT_SECRET;
    if (!secret || secret.length < 32) throw new Error('A secure authentication secret is required');
    return createHash('sha256').update('password-recovery:' + secret).digest();
  }
  private minutes() {
    const value = Number(process.env.PASSWORD_RESET_EXPIRY_MINUTES || 30);
    if (!Number.isInteger(value) || value < 1 || value > 60) throw new Error('Invalid password reset expiry');
    return value;
  }
  private base() {
    const url = new URL(process.env.STOREFRONT_URL || process.env.FRONTEND_ORIGIN || 'http://localhost:3000');
    if (url.username || url.password || (url.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) throw new Error('Invalid storefront URL');
    url.search = ''; url.hash = '';
    return url;
  }
  private seal(token: string) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return { iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex') };
  }
  private unseal(payload: { iv: string; tag: string; data: string }) {
    const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(payload.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(payload.data, 'hex')), decipher.final()]).toString('utf8');
  }
  async onModuleInit() {
    this.key(); this.minutes();
    await this.db.collection('password_resets').createIndex({ tokenHash: 1 }, { unique: true });
    await this.db.collection('password_reset_controls').createIndex({ key: 1 }, { unique: true });
    await this.db.collection('password_reset_controls').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    this.timer = setInterval(() => { void this.drain().catch(() => {}); }, 5000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async request(input: unknown) {
    if (typeof input !== 'string' || input.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.trim())) throw new BadRequestException('Enter a valid email address');
    try { this.mail.assertConfigured(); this.base(); }
    catch { throw new ServiceUnavailableException('Password recovery email is currently unavailable. Please try again later or contact Customer Care.'); }
    const email = input.trim().toLowerCase(), now = new Date();
    const control = createHmac('sha256', this.key()).update(email).digest('hex');
    const session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        const previous = await this.db.collection('password_reset_controls').findOne({ key: control }, { session });
        if (previous?.nextAllowedAt > now) return;
        await this.db.collection('password_reset_controls').updateOne({ key: control }, { $set: { nextAllowedAt: new Date(+now + 60000), expiresAt: new Date(+now + 3600000) } }, { upsert: true, session });
        const user = await this.db.collection('users').findOne({ email }, { session });
        if (!user || user.role !== 'CUSTOMER') return;
        const userId = String(user._id), token = randomBytes(32).toString('hex'), minutes = this.minutes(), expiresAt = new Date(+now + minutes * 60000);
        await this.db.collection('password_resets').updateMany({ userId, used: false }, { $set: { used: true, invalidatedAt: now } }, { session });
        await this.db.collection('mail_outbox').updateMany({ to: email, type: 'password_reset', status: { $in: ['queued', 'retry', 'awaiting_provider'] } }, { $set: { status: 'cancelled' }, $unset: { token: '', payload: '' } }, { session });
        const reset = await this.db.collection('password_resets').insertOne({ userId, tokenHash: hash(token), expiresAt, used: false, createdAt: now }, { session });
        await this.db.collection('mail_outbox').insertOne({ userId, to: email, type: 'password_reset', resetId: reset.insertedId, payload: this.seal(token), minutes, expiresAt, status: 'queued', attempts: 0, nextAttemptAt: now, createdAt: now }, { session });
      });
    } catch (error) {
      // Two simultaneous first requests may race to create the cooldown key.
      if ((error as { code?: number; keyPattern?: { key?: number } }).code !== 11000 || !(error as { keyPattern?: { key?: number } }).keyPattern?.key) throw error;
    } finally { await session.endSession(); }
    setImmediate(() => { void this.drain().catch(() => {}); });
    return accepted;
  }
  async drain() {
    if (this.running) return;
    try { this.mail.assertConfigured(); } catch { return; }
    this.running = true;
    try {
      for (let i = 0; i < 10; i++) {
        const now = new Date();
        const result = await this.db.collection('mail_outbox').findOneAndUpdate({ type: 'password_reset', payload: { $exists: true }, expiresAt: { $gt: now }, $or: [{ status: { $in: ['queued', 'retry'] }, nextAttemptAt: { $lte: now } }, { status: 'sending', lockUntil: { $lte: now } }] }, { $set: { status: 'sending', lockUntil: new Date(+now + 60000) }, $inc: { attempts: 1 } }, { returnDocument: 'after', includeResultMetadata: true });
        const job = result.value;
        if (!job) break;
        try {
          const reset = await this.db.collection('password_resets').findOne({ _id: job.resetId, used: false, expiresAt: { $gt: new Date() } });
          if (!reset) {
            await this.db.collection('mail_outbox').updateOne({ _id: job._id }, { $set: { status: 'cancelled' }, $unset: { payload: '', lockUntil: '' } });
            continue;
          }
          const token = this.unseal(job.payload);
          if (hash(token) !== reset.tokenHash) throw new Error('Invalid reset delivery');
          const url = this.base(); url.hash = '/reset-password?token=' + token;
          await this.mail.sendPasswordReset(job.to, url.href, job.minutes, 'password-reset:' + job._id);
          await this.db.collection('mail_outbox').updateOne({ _id: job._id }, { $set: { status: 'sent', sentAt: new Date() }, $unset: { payload: '', lockUntil: '', token: '' } });
        } catch {
          const failed = job.attempts >= 3;
          await this.db.collection('mail_outbox').updateOne({ _id: job._id }, { $set: { status: failed ? 'failed' : 'retry', nextAttemptAt: new Date(Date.now() + 30000 * 2 ** (job.attempts - 1)) }, $unset: { lockUntil: '', ...(failed ? { payload: '' } : {}) } });
          if (failed) await this.db.collection('password_resets').updateOne({ _id: job.resetId }, { $set: { used: true } });
        }
      }
    } finally { this.running = false; }
  }
  async confirm(token: unknown, password: unknown) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || typeof password !== 'string' || password.length < 12 || password.length > 72 || Buffer.byteLength(password, 'utf8') > 72) throw new BadRequestException('Use a valid reset link and a password of 12–72 characters');
    const passwordHash = await bcrypt.hash(password, 12), now = new Date(), session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        const record = await this.db.collection('password_resets').findOneAndUpdate({ tokenHash: hash(token), used: false, expiresAt: { $gt: new Date() } }, { $set: { used: true, usedAt: now } }, { session, returnDocument: 'after', includeResultMetadata: true });
        if (!record.value) throw new BadRequestException('This reset link is invalid or expired. Please request a new one.');
        const userId = record.value.userId;
        const updated = await this.db.collection('users').updateOne({ _id: new Types.ObjectId(userId), role: 'CUSTOMER' }, { $set: { password: passwordHash, passwordChangedAt: now } }, { session });
        if (!updated.matchedCount) throw new BadRequestException('This reset link is invalid or expired. Please request a new one.');
        await this.db.collection('sessions').deleteMany({ userId }, { session });
        await this.db.collection('staff_presence').deleteMany({ userId }, { session });
        await this.db.collection('otp_challenges').updateMany({ userId, status: { $in: ['pending', 'sent', 'locked', 'delivery_failed'] } }, { $set: { status: 'cancelled' } }, { session });
        await this.db.collection('password_resets').updateMany({ userId, used: false }, { $set: { used: true, invalidatedAt: now } }, { session });
        await this.db.collection('mail_outbox').updateMany({ userId, type: 'password_reset', status: { $ne: 'sent' } }, { $set: { status: 'cancelled' }, $unset: { token: '', payload: '', lockUntil: '' } }, { session });
      });
      return { status: 'password_updated' };
    } finally { await session.endSession(); }
  }
  /** A signed-in person changes their own password. Other sessions are signed out. */
  async change(userId: string, sessionId: unknown, current: unknown, next: unknown) {
    if (typeof current !== 'string' || !current || current.length > 200) throw new BadRequestException('Enter your current password.');
    if (typeof next !== 'string' || next.length < 12 || Buffer.byteLength(next, 'utf8') > 72) throw new BadRequestException('Use a new password of at least 12 characters.');
    if (next === current) throw new BadRequestException('Choose a new password that is different from your current one.');
    const users = this.db.collection('users');
    const user = await users.findOne({ _id: new Types.ObjectId(userId) }, { projection: { password: 1 } });
    if (!user?.password || !await bcrypt.compare(current, String(user.password))) throw new BadRequestException('Your current password is not correct.');
    const passwordHash = await bcrypt.hash(next, 12), now = new Date(), session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        await users.updateOne({ _id: user._id }, { $set: { password: passwordHash, passwordChangedAt: now } }, { session });
        await this.db.collection('sessions').deleteMany({ userId, ...(sessionId ? { _id: { $ne: sessionId as Types.ObjectId } } : {}) }, { session });
        await this.db.collection('password_resets').updateMany({ userId, used: false }, { $set: { used: true, invalidatedAt: now } }, { session });
        await this.db.collection('audit_logs').insertOne({ kind: 'security', recordId: userId, action: 'password_changed', actor: userId, createdAt: now }, { session });
      });
      return { status: 'password_updated' };
    } finally { await session.endSession(); }
  }
}
