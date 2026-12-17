import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import { randomBytes, createHash } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { VerificationMailService } from './verification-mail.service';
import { SessionsService } from './sessions.service';
import { Assignments, codes } from './market-permissions';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const invitationHours = 24;

@Injectable()
export class StaffInvitations {
  constructor(@InjectConnection() private readonly db: Connection, private readonly mail: VerificationMailService, private readonly sessions: SessionsService) {}
  async onModuleInit() {
    await this.db.collection('staff_invites').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.db.collection('staff_invites').createIndex({ tokenHash: 1 }, { unique: true });
  }
  private url(token: string) {
    const url = new URL(process.env.STOREFRONT_URL || process.env.FRONTEND_ORIGIN || 'http://localhost:3000');
    const local = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password) throw new ServiceUnavailableException('The secure staff invitation URL is not configured.');
    url.search = '';
    url.hash = '/reset-password?purpose=staff&token=' + token;
    return url.href;
  }
  async audit(actor: string, action: string, recordId: string, session?: ClientSession, details: object = {}) {
    await this.db.collection('audit_logs').insertOne({ kind: 'staff', actor, action, recordId, ...details, createdAt: new Date() }, { session });
  }
  async invite(actor: string, input: { email: string; name: string; assignments: Assignments }) {
    this.mail.assertConfigured();
    const token = randomBytes(32).toString('hex'), url = this.url(token);
    const session = await this.db.startSession();
    const id = new Types.ObjectId();
    try {
      await session.withTransaction(async () => {
        const users = this.db.collection('users');
        if (await users.findOne({ email: input.email }, { session })) throw new ConflictException('This email already belongs to an account.');
        await users.insertOne({ _id: id, name: input.name, email: input.email, role: 'MARKET_STAFF', staffStatus: 'invited', accessRevision: 0, createdAt: new Date() }, { session });
        await this.db.collection('market_staff').insertOne({ _id: id, assignments: input.assignments, updatedAt: new Date() }, { session });
        await this.record(id, token, session);
        for (const marketCode of codes.filter(code => input.assignments[code]?.length)) {
          await this.audit(actor, 'staff_invited', String(id), session, { marketCode, next: input.assignments[marketCode] });
        }
      });
    } finally { await session.endSession(); }
    await this.deliver(actor, id, input.email, url, token);
    return { status: 'invited', id: String(id) };
  }
  async reissue(actor: string, id: Types.ObjectId, email?: string) {
    this.mail.assertConfigured();
    const token = randomBytes(32).toString('hex'), url = this.url(token);
    const session = await this.db.startSession();
    let recipient: string | undefined;
    try {
      await session.withTransaction(async () => {
        const users = this.db.collection('users');
        const staff = await users.findOne({ _id: id, role: { $nin: ['CUSTOMER','SUPER_ADMIN'] } }, { session });
        if (!staff) throw new NotFoundException('Staff account not found.');
        recipient = email || staff.email;
        const staffStatus = staff.staffStatus === 'invited' ? 'invited' : 'recovery';
        await users.updateOne({ _id: id }, { $set: { email: recipient, staffStatus }, $unset: { emailVerifiedAt: '', password: '' } }, { session });
        await this.sessions.invalidateStaff(String(id), session);
        await this.record(id, token, session);
        await this.audit(actor, staffStatus === 'invited' ? 'staff_invitation_renewed' : 'staff_mfa_recovery_started', String(id), session);
      });
    } finally { await session.endSession(); }
    await this.deliver(actor, id, recipient!, url, token);
    return { status: 'sent' };
  }
  private async deliver(actor: string, id: Types.ObjectId, email: string, url: string, token: string) {
    try { await this.mail.sendStaffInvitation(email, url, invitationHours, 'staff-invitation:' + id); }
    catch {
      await this.db.collection('staff_invites').deleteOne({ _id: id, tokenHash: hash(token) });
      await this.audit(actor, 'staff_invitation_delivery_failed', String(id));
      throw new ServiceUnavailableException('The account was saved. Email delivery failed. Send a new invitation from the staff directory.');
    }
  }
  private async record(id: Types.ObjectId, token: string, session: ClientSession) {
    await this.db.collection('staff_invites').replaceOne({ _id: id }, { _id: id, tokenHash: hash(token), expiresAt: new Date(Date.now() + invitationHours * 3600000) }, { upsert: true, session });
  }
  async accept(token: unknown, password: unknown) {
    const invalid = () => new BadRequestException('Use a current staff invitation and a unique password of at least 16 characters.');
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || typeof password !== 'string' || password.length < 16 || Buffer.byteLength(password) > 72) throw invalid();
    const invitation = { tokenHash: hash(token), expiresAt: { $gt: new Date() } };
    if (!await this.db.collection('staff_invites').findOne(invitation)) throw invalid();
    const passwordHash = await bcrypt.hash(password, 12), session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        const record = await this.db.collection('staff_invites').findOneAndDelete({ ...invitation, expiresAt: { $gt: new Date() } }, { session, includeResultMetadata: true });
        if (!record.value) throw invalid();
        const id = record.value._id;
        const updated = await this.db.collection('users').updateOne({ _id: id, role: { $nin: ['CUSTOMER','SUPER_ADMIN'] }, staffStatus: { $in: ['invited','recovery'] } }, { $set: { password: passwordHash, passwordChangedAt: new Date(), staffStatus: 'active' } }, { session });
        if (!updated.matchedCount) throw invalid();
        await this.sessions.invalidateStaff(String(id), session);
        await this.audit(String(id), 'staff_invitation_accepted', String(id), session);
      });
    } finally { await session.endSession(); }
    return { status: 'active' };
  }
}
