import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from "@nestjs/common";
import { SessionsService } from "./sessions.service";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection, Types } from "mongoose";
import { developmentOwnerEmail, isLocalOwnerEmail, isPasswordOnlyOwner } from "./local-owner-login";
import { clientReviewEnabled } from "../client-review";
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private sessions: SessionsService,
    @InjectConnection() private db: Connection,
  ) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new UnauthorizedException();
    const session = await this.sessions.validate(token, request);
    const user = await this.db
      .collection("users")
      .findOne(
        { _id: new Types.ObjectId(session.userId) },
        { projection: { password: 0 } },
      );
    if (!user || user.staffStatus && user.staffStatus !== 'active') throw new UnauthorizedException();
    if (clientReviewEnabled() && user.email === developmentOwnerEmail) throw new UnauthorizedException();
    if (session.authenticationMethod === 'local_owner_password' && (user.role !== 'SUPER_ADMIN' || !isLocalOwnerEmail(user.email))) throw new UnauthorizedException();
    if (session.authenticationMethod === 'owner_password' && !isPasswordOnlyOwner(user as { email?: unknown; role?: unknown })) throw new UnauthorizedException();
    if ((user.role !== 'CUSTOMER' || session.roleAtIssue) && (session.roleAtIssue !== user.role || session.accessRevision !== (user.accessRevision ?? 0))) throw new UnauthorizedException('Your access changed. Sign in again.');
    const owner = user.role === 'SUPER_ADMIN';
    const globalAccess = owner || user.role === 'ADMIN' && user.globalAccess === true;
    const path: string = String(request.path || '').toLowerCase().replace(/\/+$/, '');
    const marketRoute = path === '/api/v1/admin/markets' || path.startsWith('/api/v1/admin/markets/');
    if (path.startsWith('/api/v1/admin/') && !marketRoute && !globalAccess) throw new ForbiddenException('Use your assigned market workspace.');
    const globalFinance = /^\/api\/v1\/admin\/(?:analytics|orders|order-management|returns|checkout-settings|subscribers\/export|store-operations\/(?:settings\/(?:payment|tax|returns))|manage\/(?:orders|audit_logs))(?:\/|$)/.test(path);
    if (globalFinance && !owner) throw new ForbiddenException('This global workspace requires owner access.');
    if (path.startsWith('/api/v1/admin/')) request.res?.setHeader('Cache-Control', 'no-store');
    const legacySensitive = /^\/api\/v1\/admin\/(?:orders|order-management|returns|support|chat|subscribers|manage\/(?:users|orders|enquiries|subscribers|conversations|audit_logs))(?:\/|$)/.test(path);
    if (legacySensitive && (!session.sensitiveUntil || +session.sensitiveUntil <= Date.now())) throw new ForbiddenException({ code: 'STEP_UP_REQUIRED', message: 'Verify your password to open this protected workspace.' });
    request.user = { sub: session.userId, role: user.role, email: user.email, sessionId: session._id, sensitiveUntil: session.sensitiveUntil, globalAccess };
    return true;
  }
}
