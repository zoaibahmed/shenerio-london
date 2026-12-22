import { OtpService } from "./otp.service";
import {
  Controller,
  Post,
  Body,
  UnauthorizedException,
  Headers,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { StaffInvitations } from './staff-invitations.service';
import { OwnerConfirmation, StaffActor } from './owner-confirmation.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { SessionsService } from "./sessions.service";
import { AuthService } from "./auth.service";
import { AuthRegisterDto } from "./dto/auth-register.dto";
import { AuthLoginDto } from "./dto/auth-login.dto";
import { LocalRequest } from "./local-owner-login";
import type { Response } from 'express';
import { clearBrowserSession, cookieSessions, issueBrowserSession } from './browser-session';

@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionsService,
    private readonly otp: OtpService,
    private readonly invites: StaffInvitations,
    private readonly confirmation: OwnerConfirmation,
  ) {}

  @Post("register")
  async register(@Body() dto: AuthRegisterDto) {
    const { email, password, name } = dto;
    return this.authService.register(email, password, name);
  }

  @Post("login")
  async login(@Body() dto: AuthLoginDto, @Req() request: LocalRequest, @Res({passthrough:true}) response?:Response) {
    const { email, password } = dto;
    const user = await this.authService.validateUser(email, password);
    if (!user) {
      throw new UnauthorizedException("Invalid credentials");
    }
    return this.issue(await this.authService.login(user, request), response);
  }
  @Post("otp/verify") async verify(
    @Body() body: { challengeId: string; code: string },
    @Headers("authorization") authorization?: string,
    @Res({passthrough:true}) response?:Response,
  ) {
    const result=await this.otp.verify(body?.challengeId, body?.code, authorization?.match(/^Bearer (.+)$/)?.[1]);
    return this.issue(result,response);
  }
  private issue(result:object,response?:Response) {
    const {access_token,expires_in}=result as {access_token?:unknown;expires_in?:number};
    if(cookieSessions()&&response&&typeof access_token==='string') {
      issueBrowserSession(response,access_token,expires_in!);
      return {signed_in:true,expires_in};
    }
    return result;
  }
  @Post("otp/resend") resend(@Body() body: { challengeId: string }) {
    return this.otp.resend(body.challengeId);
  }
  @Post('staff-invitation/accept') accept(@Body() body: { token?: unknown; password?: unknown }) {
    return this.invites.accept(body?.token, body?.password);
  }
  @Post('verify-access') @UseGuards(JwtAuthGuard)
  unlock(@Req() req: { user: StaffActor }, @Body('password') password: unknown) {
    return this.confirmation.unlock(req.user, password);
  }
  @Post("logout") async logout(@Headers("authorization") header: string, @Req() request: LocalRequest,@Res({passthrough:true}) response?:Response) {
    const token = header?.match(/^Bearer (.+)$/)?.[1];
    if (token) await this.sessions.revoke(token, request);
    if(cookieSessions()&&response)clearBrowserSession(response);
    return { status: "signed_out" };
  }
}
