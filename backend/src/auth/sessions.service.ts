import { Injectable, UnauthorizedException } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection, ClientSession, Types } from "mongoose";
import { randomBytes, createHash } from "crypto";
import { isLocalOwnerRequest, LocalRequest } from "./local-owner-login";
@Injectable()
export class SessionsService {
  private readonly localOwnerKey = randomBytes(32).toString("hex");
  constructor(@InjectConnection() private db: Connection) {}
  async createVerified(userId: string, role: string, accessRevision: number, session?: ClientSession) {
    return this.create(userId, role, accessRevision, "email_otp", 86400, session);
  }
  async createLocalOwner(userId: string, accessRevision: number) {
    return this.create(userId, "SUPER_ADMIN", accessRevision, "local_owner_password", 14400);
  }
  async createPasswordOwner(userId: string, accessRevision: number) {
    return this.create(userId, "SUPER_ADMIN", accessRevision, "owner_password", 43200);
  }
  private async create(userId: string, role: string, accessRevision: number, authenticationMethod: "email_otp" | "local_owner_password" | "owner_password", lifetime: number, session?: ClientSession) {
    const token = randomBytes(32).toString("hex");
    const otpVerified = authenticationMethod === "email_otp";
    await this.db.collection("sessions").insertOne(
      {
        token: authenticationMethod === "local_owner_password" ? this.localHash(token) : this.hash(token),
        userId,
        roleAtIssue: role,
        accessRevision,
        otpVerified,
        authenticationMethod,
        expiresAt: new Date(Date.now() + lifetime * 1000),
        createdAt: new Date(),
      },
      { session },
    );
    if(role!=='CUSTOMER')await this.db.collection('users').updateOne(
      {_id:new Types.ObjectId(userId)},{$set:{lastSignedInAt:new Date()}},{session},
    );
    return token;
  }
  hash(value: string) {
    return createHash("sha256").update(value).digest("hex");
  }
  private localHash(token: string) {
    return this.hash(this.localOwnerKey + ":" + token);
  }
  async validate(token: string, request?: LocalRequest) {
    const hashes = isLocalOwnerRequest(request) ? [this.hash(token), this.localHash(token)] : [this.hash(token)];
    const session = await this.db
      .collection("sessions")
      .findOne({ token: { $in: hashes }, expiresAt: { $gt: new Date() } });
    const verified = session?.otpVerified === true && session.authenticationMethod === "email_otp";
    const localOwner = hashes.length === 2 && session?.token === hashes[1] && session.authenticationMethod === "local_owner_password";
    // The guard also checks that this account may still sign in without a code.
    const passwordOwner = session?.token === hashes[0] && session.authenticationMethod === "owner_password";
    if (!session || (!verified && !localOwner && !passwordOwner))
      throw new UnauthorizedException(
        "Your session has expired. Please sign in again.",
      );
    return session;
  }
  async invalidateStaff(userId: string, session: ClientSession) {
    await this.db.collection('users').updateOne({ _id: new Types.ObjectId(userId) }, { $inc: { accessRevision: 1 } }, { session });
    await this.db.collection('sessions').deleteMany({ userId }, { session });
    await this.db.collection('otp_challenges').updateMany({ userId, status: { $ne: 'used' } }, { $set: { status: 'cancelled' }, $unset: { codeHash: '' } }, { session });
    await this.db.collection('staff_presence').deleteMany({ staffId: userId }, { session });
  }
  async revoke(token: string, request?: LocalRequest) {
    const hashes = isLocalOwnerRequest(request) ? [this.hash(token), this.localHash(token)] : [this.hash(token)];
    const session = await this.db
      .collection("sessions")
      .findOneAndDelete({ token: { $in: hashes } }, { includeResultMetadata: true });
    if (session.value?.userId)
      await this.db
        .collection("staff_presence")
        .deleteOne({ staffId: session.value.userId });
  }
}
