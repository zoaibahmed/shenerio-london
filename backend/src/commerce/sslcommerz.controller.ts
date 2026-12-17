import { Body, Controller, ForbiddenException, Get, Header, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OwnerConfirmation, type StaffActor } from '../auth/owner-confirmation.service';
import { loopbackAddress } from '../auth/browser-session';
import { fields } from './store-settings';
import { Sslcommerz, sslcommerzMode } from './sslcommerz.service';

@Controller('admin/sslcommerz')
@UseGuards(JwtAuthGuard)
export class SslcommerzController {
  constructor(private readonly gateway: Sslcommerz, private readonly owner: OwnerConfirmation) {}

  private requireOwner(actor: StaffActor) {
    if (actor.role !== 'SUPER_ADMIN') throw new ForbiddenException('Only the owner can access SSLCOMMERZ credentials.');
  }

  @Get(':mode')
  @Header('Cache-Control', 'no-store')
  status(@Req() request: { user: StaffActor }, @Param('mode') mode: string) {
    this.requireOwner(request.user);
    return this.gateway.status(sslcommerzMode(mode));
  }

  @Post(':mode')
  @Header('Cache-Control', 'no-store')
  async save(@Req() request: Request & { user: StaffActor }, @Param('mode') mode: string, @Body() body: unknown) {
    this.requireOwner(request.user);
    const selectedMode = sslcommerzMode(mode);
    const localTest = selectedMode === 'test' && this.gateway.allowed('test') && loopbackAddress(request.socket.remoteAddress);
    if (!request.secure && !localTest) throw new ForbiddenException('Open Payment Setup over HTTPS to enter credentials.');
    const input = fields(body, ['storeId', 'storePassword', 'password']);
    await this.owner.confirmOrUseRecentVerification(request.user, input.password);
    return this.gateway.save(selectedMode, input, request.user.sub);
  }
}
