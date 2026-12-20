import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PasswordRecoveryService } from './password-recovery.service';
@Controller('auth')
export class RecoveryController {
  constructor(private recovery: PasswordRecoveryService) {}
  @Post('password-reset/request') request(@Body() body: { email?: unknown } | null) { return this.recovery.request(body?.email); }
  @Post('change-password') @UseGuards(JwtAuthGuard)
  changePassword(@Req() req: { user: { sub: string; sessionId?: unknown } }, @Body() body: { currentPassword?: unknown; newPassword?: unknown } | null) {
    return this.recovery.change(req.user.sub, req.user.sessionId, body?.currentPassword, body?.newPassword);
  }
  @Post('password-reset/confirm') confirm(@Body() body: { token?: unknown; password?: unknown } | null) { return this.recovery.confirm(body?.token, body?.password); }
}
