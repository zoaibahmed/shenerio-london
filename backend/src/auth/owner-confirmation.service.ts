import { ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { OtpService } from './otp.service';
import * as bcrypt from 'bcrypt';
import { Connection, Types } from 'mongoose';

export const owners = ['ADMIN', 'SUPER_ADMIN'];
export type StaffActor = { sub: string; role: string; sessionId?: Types.ObjectId; sensitiveUntil?: Date; globalAccess?: boolean };

@Injectable()
export class OwnerConfirmation {
  constructor(@InjectConnection() private readonly db: Connection, private readonly otp: OtpService) {}

  async confirm(actor: StaffActor, password: unknown) {
    if (!owners.includes(actor.role)) throw new ForbiddenException('Only an owner can make this change.');
    await this.checkPassword(actor, password);
  }

  async confirmOrUseRecentVerification(actor: StaffActor, password: unknown) {
    if (actor.role !== 'SUPER_ADMIN' || password) return this.confirm(actor, password);
    this.requireFresh(actor);
  }

  requireFresh(actor: StaffActor) {
    if (!actor.sensitiveUntil || +actor.sensitiveUntil <= Date.now()) throw new ForbiddenException({ code: 'STEP_UP_REQUIRED', message: 'Verify your password to view protected information.' });
  }

  async unlock(actor: StaffActor, password: unknown) {
    if (actor.role === 'CUSTOMER' || !actor.sessionId) throw new ForbiddenException();
    await this.checkPassword(actor, password);
    if (actor.role !== 'SUPER_ADMIN') {
      const user = await this.db.collection('users').findOne({ _id:new Types.ObjectId(actor.sub), role:actor.role });
      if (!user || user.staffStatus && user.staffStatus !== 'active') throw new ForbiddenException();
      return this.otp.begin(actor.sub,user.email,'staff_step_up',undefined,user.accessRevision ?? 0,actor.sessionId);
    }
    const sensitiveUntil = new Date(Date.now() + 5 * 60000);
    const updated = await this.db.collection('sessions').updateOne({ _id: actor.sessionId, userId: actor.sub, expiresAt: { $gt: new Date() } }, { $set: { sensitiveUntil } });
    if (!updated.matchedCount) throw new ForbiddenException('Sign in again to verify your access.');
    await this.db.collection('auth_audit').insertOne({actor: actor.sub, action:'sensitive_access_verified', createdAt:new Date(), expiresAt:new Date(Date.now()+30*86400000)});
    return { sensitiveUntil };
  }

  private async checkPassword(actor: StaffActor, password: unknown) {
    if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      throw new ForbiddenException('Confirm your current password to continue.');
    }
    const now = Date.now();
    const expiresAt = new Date(Math.floor(now / 900000) * 900000 + 900000);
    const attempts = this.db.collection<any>('owner_confirmation_attempts');
    const { value } = await attempts.findOneAndUpdate(
      { _id: actor.sub + ':' + +expiresAt },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true },
    );
    if (value.count > 12) throw new HttpException('Too many confirmations. Wait before trying again.', 429);
    const user = await this.db.collection('users').findOne({ _id: new Types.ObjectId(actor.sub), role: actor.role });
    if (!user?.password || !await bcrypt.compare(password, user.password)) {
      throw new ForbiddenException('The password did not match.');
    }
  }

  async onModuleInit() {
    await this.db.collection('owner_confirmation_attempts').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }
}
