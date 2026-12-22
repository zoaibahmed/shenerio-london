import { Injectable, BadRequestException, HttpException, UnauthorizedException } from "@nestjs/common";
import { UsersService } from "../users/users.service";
import * as bcrypt from "bcrypt";
import { OtpService } from "./otp.service";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection } from "mongoose";
import { SessionsService } from "./sessions.service";
import { developmentOwnerEmail, isLocalOwnerEmail, isLocalOwnerRequest, isPasswordOnlyOwner, LocalRequest } from "./local-owner-login";
import { clientReviewEnabled } from "../client-review";
@Injectable()
export class AuthService {
  private dummy = bcrypt.hash("Non-account verification timing value", 12);
  constructor(
    private usersService: UsersService,
    private otp: OtpService,
    private readonly sessions: SessionsService,
    @InjectConnection() private db: Connection,
  ) {}
  async register(email: string, password: string, name?: string) {
    if (Buffer.byteLength(password, "utf8") > 72)
      throw new BadRequestException("Password must not exceed 72 UTF-8 bytes");
    email = email.trim().toLowerCase();
    const existing = await this.usersService.findByEmail(email);
    if (existing) {
      const valid = existing.role === "CUSTOMER" && await bcrypt.compare(password, existing.password);
      return this.otp.begin(
        valid ? String((existing as any)._id) : null,
        email,
        "registration",
        String((existing as any)._id),
      );
    }
    let user;
    try {
      user = await this.usersService.create({
        email,
        password: await bcrypt.hash(password, 12),
        name,
        role: "CUSTOMER",
      });
    } catch (e) {
      if ((e as any).code === 11000)
        return this.otp.begin(null, email, "registration");
      throw e;
    }
    return this.otp.begin(String((user as any)._id), email, "registration");
  }
  async onModuleInit() {
    await this.db.collection('password_attempts').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }
  async validateUser(email: string, password: string) {
    if (Buffer.byteLength(password, "utf8") > 72) return null;
    email = email.trim().toLowerCase();
    const expiresAt = new Date(Math.floor(Date.now() / 900000) * 900000 + 900000);
    const attemptId = this.otp.protected('password-login:' + email + ':' + +expiresAt);
    const attempts = this.db.collection<{ _id: string; count: number; expiresAt: Date }>('password_attempts');
    const attempt = await attempts.findOneAndUpdate({ _id: attemptId }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: 'after', includeResultMetadata: true });
    const user = await this.usersService.findByEmail(email);
    const actor = user && user.role !== 'CUSTOMER' ? String(user._id) : undefined;
    if (attempt.value!.count > 10) {
      if (attempt.value!.count === 11) await this.otp.audit('password_login_locked', actor);
      throw new HttpException('Too many sign-in attempts. Wait before trying again.', 429);
    }
    const valid = await bcrypt.compare(password, user?.password || (await this.dummy));
    if (!user || !valid || user.staffStatus && user.staffStatus !== 'active') {
      if (actor) await this.otp.audit('staff_password_rejected', actor);
      return null;
    }
    await attempts.deleteOne({ _id: attemptId, count: attempt.value!.count });
    return user;
  }
  async login(user: any, request?: LocalRequest) {
    if (clientReviewEnabled() && user.email === developmentOwnerEmail) throw new UnauthorizedException();
    if (user.staffStatus && user.staffStatus !== 'active') throw new UnauthorizedException();
    if (isLocalOwnerEmail(user.email) && user.role === 'SUPER_ADMIN' && isLocalOwnerRequest(request)) {
      const access_token = await this.sessions.createLocalOwner(String(user._id), user.accessRevision ?? 0);
      await this.otp.audit('local_owner_password_login', String(user._id));
      return { access_token, expires_in: 14400 };
    }
    if (isPasswordOnlyOwner(user)) {
      const access_token = await this.sessions.createPasswordOwner(String(user._id), user.accessRevision ?? 0);
      await this.otp.audit('owner_password_login', String(user._id));
      return { access_token, expires_in: 43200 };
    }
    return this.otp.begin(String(user._id), user.email, "login", undefined, user.accessRevision ?? 0);
  }
}
