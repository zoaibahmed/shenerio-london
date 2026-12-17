import { Injectable, BadRequestException, HttpException } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection, Types } from "mongoose";
import {
  randomInt,
  randomBytes,
  createHmac,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { VerificationMailService } from "./verification-mail.service";
import { SessionsService } from "./sessions.service";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const invalid = () =>
  new BadRequestException(
    "The code is invalid or has expired. Request a new code or sign in again.",
  );
@Injectable()
export class OtpService {
  constructor(
    @InjectConnection() private db: Connection,
    private mail: VerificationMailService,
    private sessions: SessionsService,
  ) {}
  setting(key: string, fallback: number, min: number, max: number) {
    const value = Number(process.env[key] || fallback);
    if (!Number.isInteger(value) || value < min || value > max)
      throw Error("Invalid " + key + " configuration");
    return value;
  }
  get minutes() {
    return this.setting("OTP_EXPIRY_MINUTES", 10, 1, 15);
  }
  get attempts() {
    return this.setting("OTP_MAX_ATTEMPTS", 5, 1, 10);
  }
  get cooldown() {
    return this.setting("OTP_RESEND_COOLDOWN_SECONDS", 60, 1, 300);
  }
  protected(value: string) {
    const key = process.env.OTP_SECRET || process.env.JWT_SECRET;
    if (!key || key.length < 32)
      throw Error("A secure OTP signing key is required");
    return createHmac("sha256", key).update(value).digest("hex");
  }
  async onModuleInit() {
    this.protected("configuration-check");
    this.setting("OTP_LENGTH", 6, 6, 6);
    void this.minutes;
    void this.attempts;
    void this.cooldown;
    await this.db
      .collection("otp_challenges")
      .createIndex({ tokenHash: 1 }, { unique: true });
    await this.db
      .collection("otp_challenges")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.db
      .collection("otp_controls")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.db
      .collection("auth_audit")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }
  async audit(action: string, userId?: string) {
    await this.db.collection("auth_audit").insertOne({
      action,
      ...(userId ? { actor: userId } : {}),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 86400000),
    });
  }
  mask(email: string) {
    const [name, domain] = email.split("@");
    return name.slice(0, 1) + "***@" + domain;
  }
  publicChallenge(record: any, token: string) {
    return {
      challengeId: token,
      maskedEmail: record.maskedEmail,
      expiresAt: record.expiresAt,
      resendAt: record.resendAt,
      message:
        "If these details can be verified, a code will be sent to the registered email address.",
    };
  }
  private challengeKey(purpose: string, email: string, identified: boolean) {
    return this.protected((!identified ? 'decoy:' : purpose === 'staff_step_up' ? 'step-up:' : 'email:') + email);
  }
  async begin(
    userId: string | null,
    email: string,
    purpose: string,
    recipientId?: string,
    accessRevision = 0,
    stepUpSessionId?: Types.ObjectId,
  ) {
    this.mail.assertConfigured();
    const token = randomBytes(32).toString("hex"),
      code = String(randomInt(0, 1000000)).padStart(6, "0"),
      key = this.challengeKey(purpose, email, Boolean(userId)),
      now = new Date(),
      session = await this.db.startSession();
    let record: any;
    try {
      await session.withTransaction(async () => {
        const control = await this.db
          .collection<any>("otp_controls")
          .findOne({ _id: key }, { session });
        if (control?.nextAllowedAt && +control.nextAllowedAt > +now)
          throw new HttpException(
            "Please wait before requesting another verification code.",
            429,
          );
        const sameWindow =
          control?.windowStart && +now - +control.windowStart < 3600000;
        if (sameWindow && control.requests >= 5)
          throw new HttpException(
            "Too many verification requests. Please try again later.",
            429,
          );
        record = {
          tokenHash: hash(token),
          userId,
          recipientId: recipientId || userId,
          key,
          purpose,
          accessRevision,
          ...(stepUpSessionId ? {stepUpSessionId} : {}),
          codeHash: this.protected(hash(token) + ":" + code),
          maskedEmail: this.mask(email),
          attempts: 0,
          status: "pending",
          createdAt: now,
          expiresAt: new Date(+now + this.minutes * 60000),
          resendAt: new Date(+now + this.cooldown * 1000),
        };
        await this.db
          .collection("otp_challenges")
          .insertOne(record, { session });
        await this.db.collection<any>("otp_controls").updateOne(
          { _id: key },
          {
            $set: {
              activeHash: record.tokenHash,
              nextAllowedAt: record.resendAt,
              windowStart: sameWindow ? control.windowStart : now,
              requests: sameWindow ? control.requests + 1 : 1,
              expiresAt: new Date(+now + 86400000),
            },
          },
          { upsert: true, session },
        );
      });
    } finally {
      await session.endSession();
    }
    try {
      if (userId) await this.mail.send(email, code, this.minutes, token);
      await this.db
        .collection("otp_challenges")
        .updateOne(
          { tokenHash: record.tokenHash, codeHash: record.codeHash },
          { $set: { status: "sent" } },
        );
      await this.audit("otp_requested", userId || undefined);
      return this.publicChallenge(record, token);
    } catch (error) {
      await this.db
        .collection("otp_challenges")
        .updateOne(
          { tokenHash: record.tokenHash },
          { $set: { status: "delivery_failed" } },
        );
      await this.audit("otp_delivery_failed", userId || undefined);
      throw error;
    }
  }
  async resend(token: string) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      throw invalid();
    this.mail.assertConfigured();
    const tokenHash = hash(token),
      now = new Date(),
      session = await this.db.startSession();
    let code = String(randomInt(0, 1000000)).padStart(6, "0");
    let record: any, user: any;
    try {
      await session.withTransaction(async () => {
        record = await this.db
          .collection("otp_challenges")
          .findOne({ tokenHash }, { session });
        if (
          !record ||
          ["used", "locked", "cancelled"].includes(record.status) ||
          record.attempts >= this.attempts ||
          +now - +record.createdAt > 30 * 60000
        )
          throw invalid();
        const control = await this.db
          .collection<any>("otp_controls")
          .findOne({ _id: record.key }, { session });
        if (control?.activeHash !== tokenHash) throw invalid();
        if (+control.nextAllowedAt > +now)
          throw new HttpException(
            "Please wait before resending your code.",
            429,
          );
        if (control.requests >= 5 && +now - +control.windowStart < 3600000)
          throw new HttpException(
            "Too many verification requests. Please sign in again later.",
            429,
          );
        while (this.protected(tokenHash + ":" + code) === record.codeHash)
          code = String(randomInt(0, 1000000)).padStart(6, "0");
        record.codeHash = this.protected(tokenHash + ":" + code);
        record.expiresAt = new Date(
          Math.min(+now + this.minutes * 60000, +record.createdAt + 30 * 60000),
        );
        record.resendAt = new Date(+now + this.cooldown * 1000);
        record.status = "pending";
        await this.db.collection("otp_challenges").updateOne(
          { tokenHash },
          {
            $set: {
              codeHash: record.codeHash,
              expiresAt: record.expiresAt,
              resendAt: record.resendAt,
              status: "pending",
            },
          },
          { session },
        );
        await this.db
          .collection<any>("otp_controls")
          .updateOne(
            { _id: record.key },
            { $set: { nextAllowedAt: record.resendAt }, $inc: { requests: 1 } },
            { session },
          );
        user =
          record.userId || record.recipientId
            ? await this.db
                .collection("users")
                .findOne(
                  {
                    _id: new Types.ObjectId(
                      record.userId || record.recipientId,
                    ),
                  },
                  { session },
                )
            : null;
      });
    } finally {
      await session.endSession();
    }
    try {
      if (
        record.userId && user && (!user.staffStatus || user.staffStatus === "active") &&
        this.challengeKey(record.purpose,user.email,Boolean(record.userId)) ===
          record.key
      )
        await this.mail.send(user.email, code, this.minutes, token);
      await this.db
        .collection("otp_challenges")
        .updateOne(
          { tokenHash, codeHash: record.codeHash },
          { $set: { status: "sent" } },
        );
      await this.audit("otp_resent", record.userId || undefined);
      return this.publicChallenge(record, token);
    } catch (error) {
      await this.db
        .collection("otp_challenges")
        .updateOne(
          { tokenHash, codeHash: record.codeHash },
          { $set: { status: "delivery_failed" } },
        );
      throw error;
    }
  }
  async verify(token: string, code: string, bearer?: string) {
    if (
      typeof token !== "string" ||
      typeof code !== "string" ||
      !/^[a-f0-9]{64}$/.test(token) ||
      !/^\d{6}$/.test(code)
    )
      throw invalid();
    const tokenHash = hash(token),
      session = await this.db.startSession();
    let result: any = null;
    let failedActor: string | undefined;
    try {
      await session.withTransaction(async () => {
        result = null;
        const record = await this.db
            .collection("otp_challenges")
            .findOne({ tokenHash }, { session }),
          now = new Date();
        if (
          !record ||
          record.status !== "sent" ||
          +record.expiresAt <= +now ||
          record.attempts >= this.attempts
        )
          return;
        const control = await this.db
          .collection<any>("otp_controls")
          .findOne({ _id: record.key }, { session });
        if (control?.activeHash !== tokenHash) return;
        failedActor = record.userId || undefined;
        const matches = timingSafeEqual(
          Buffer.from(record.codeHash, "hex"),
          Buffer.from(this.protected(tokenHash + ":" + code), "hex"),
        );
        if (!matches || !record.userId) {
          await this.db.collection("otp_challenges").updateOne(
            { tokenHash },
            {
              $inc: { attempts: 1 },
              $set: {
                status:
                  record.attempts + 1 >= this.attempts ? "locked" : "sent",
              },
            },
            { session },
          );
          return;
        }
        const user = await this.db
          .collection("users")
          .findOne({ _id: new Types.ObjectId(record.userId) }, { session });
        if (!user || user.staffStatus && user.staffStatus !== "active" || (user.role !== "CUSTOMER" && (!["login","staff_step_up"].includes(record.purpose) || record.accessRevision !== (user.accessRevision ?? 0))) || this.challengeKey(record.purpose,user.email,true) !== record.key)
          return;
        const unlocking = record.purpose === 'staff_step_up';
        if (unlocking) {
          if (!bearer || !record.stepUpSessionId) return;
          const until = new Date(+now + 5 * 60000);
          const verified = await this.db.collection('sessions').updateOne({
            _id:record.stepUpSessionId, token:hash(bearer), userId:record.userId, roleAtIssue:user.role, accessRevision:user.accessRevision ?? 0,
            otpVerified:true, authenticationMethod:'email_otp', expiresAt:{ $gt:now },
          }, { $set:{sensitiveUntil:until} }, {session});
          if (!verified.matchedCount) return;
          result = { sensitiveUntil:until };
        }
        await this.db.collection("otp_challenges").updateOne(
          { tokenHash },
          {
            $set: { status: "used", consumedAt: now },
            $unset: { codeHash: "" },
          },
          { session },
        );
        await this.db
          .collection("users")
          .updateOne(
            { _id: user._id },
            { $set: { emailVerifiedAt: now } },
            { session },
          );
        if (!unlocking) result = {
          access_token: await this.sessions.createVerified(
            record.userId,
            user.role,
            user.accessRevision ?? 0,
            session,
          ),
          expires_in: 86400,
        };
        await this.db.collection("auth_audit").insertOne(
          {
            action: unlocking ? "sensitive_access_otp_verified" : "otp_verified",
            actor: record.userId,
            createdAt: now,
            expiresAt: new Date(+now + 30 * 86400000),
          },
          { session },
        );
      });
    } finally {
      await session.endSession();
    }
    if (!result) {
      await this.audit("otp_verification_rejected", failedActor);
      throw invalid();
    }
    return result;
  }
}
