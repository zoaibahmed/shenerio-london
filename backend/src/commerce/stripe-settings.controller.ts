import { Body, Controller, ForbiddenException, Get, Header, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { arrivedThroughEdge } from '../auth/edge-gateway';
import { hostedTestWorkspace } from '../hosted-test';
import { OwnerConfirmation, type StaffActor } from '../auth/owner-confirmation.service';
import { fields } from './store-settings';
import { StripeSettings, stripeMode } from './stripe-settings.service';
import { CheckoutPolicyService } from './checkout-policy.service';
import { MarketService } from './market.service';
import { StoreSettingsService } from './store-settings.service';

@Controller('admin/stripe')
@UseGuards(JwtAuthGuard)
export class StripeSettingsController {
  constructor(private readonly stripe:StripeSettings,private readonly owner:OwnerConfirmation,
    private readonly checkout:CheckoutPolicyService,private readonly markets:MarketService,private readonly store:StoreSettingsService) {}

  private requireOwner(actor:StaffActor) {
    if(actor.role!=='SUPER_ADMIN')throw new ForbiddenException('Only the owner can manage Stripe settings.');
  }
  private requireCredentialTransport(request:{secure?:boolean;headers?:Record<string,unknown>;socket?:{remoteAddress?:string}},mode:'test'|'live') {
    const loopback=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.socket?.remoteAddress??'');
    const proxyHttps=loopback&&process.env.STRIPE_LOOPBACK_HTTPS_PROXY==='true'&&request.headers?.['x-forwarded-proto']==='https';
    const localTest=mode==='test'&&loopback&&process.env.NODE_ENV!=='production';
    // Hosted test store: the Cloudflare gateway (verified by shared secret) terminates HTTPS. Test keys only.
    const edgeTest=mode==='test'&&arrivedThroughEdge(request)&&hostedTestWorkspace();
    if(!request.secure&&!proxyHttps&&!localTest&&!edgeTest)throw new ForbiddenException('Open Payment Setup over HTTPS to manage Stripe credentials.');
  }

  @Get(':mode')
  @Header('Cache-Control','no-store')
  async status(@Req() request:{user:StaffActor},@Param('mode') mode:string) {
    this.requireOwner(request.user);
    return this.withStoreCheck(await this.stripe.status(stripeMode(mode)));
  }
  private async withStoreCheck(status:Awaited<ReturnType<StripeSettings['status']>>){
    const website=status.website || (await this.store.get('business')).value.website || null;
    if(status.mode==='test')return {...status,website};
    const checks=await this.checkout.ukActivationChecks(await this.markets.settings('GB'));
    return {...status,website,launchChecks:{...status.launchChecks,...checks},
      canEnable:status.canEnable&&Object.values(checks).every(Boolean),
      checkoutEnabled:status.checkoutEnabled&&await this.checkout.ukLaunchRequirements(await this.markets.settings('GB'))};
  }

  @Get(':mode/activity')
  @Header('Cache-Control','no-store')
  async activity(@Req() request:{user:StaffActor},@Param('mode') mode:string) {
    this.requireOwner(request.user);
    return this.stripe.activity(stripeMode(mode));
  }

  @Post(':mode')
  @Header('Cache-Control','no-store')
  async save(@Req() request:Parameters<StripeSettingsController['requireCredentialTransport']>[0]&{user:StaffActor},@Param('mode') mode:string,@Body() body:unknown) {
    this.requireOwner(request.user);
    const selectedMode=stripeMode(mode);
    this.requireCredentialTransport(request,selectedMode);
    const input=fields(body,['apiKey','signingSecret','publishableKey','password']);
    await this.owner.confirmOrUseRecentVerification(request.user,input.password);
    return this.withStoreCheck(await this.stripe.save(selectedMode,input.apiKey,input.signingSecret,request.user.sub,input.publishableKey));
  }

  @Post('test/replace-account')
  @Header('Cache-Control','no-store')
  async replaceTestAccount(@Req() request:Parameters<StripeSettingsController['requireCredentialTransport']>[0]&{user:StaffActor},@Body() body:unknown) {
    this.requireOwner(request.user);
    this.requireCredentialTransport(request,'test');
    const input=fields(body,['apiKey','signingSecret','publishableKey','password']);
    await this.owner.confirmOrUseRecentVerification(request.user,input.password);
    return this.withStoreCheck(await this.stripe.replaceTestAccount(input.apiKey,input.signingSecret,request.user.sub,input.publishableKey));
  }

  @Post(':mode/check')
  @Header('Cache-Control','no-store')
  async check(@Req() request:Parameters<StripeSettingsController['requireCredentialTransport']>[0]&{user:StaffActor},@Param('mode') mode:string) {
    this.requireOwner(request.user);
    const selectedMode=stripeMode(mode);
    this.requireCredentialTransport(request,selectedMode);
    return this.withStoreCheck(await this.stripe.checkAccount(selectedMode,request.user.sub));
  }
  @Post('live/confirm-account')
  @Header('Cache-Control','no-store')
  async confirmAccount(@Req() request:Parameters<StripeSettingsController['requireCredentialTransport']>[0]&{user:StaffActor},@Body() body:unknown) {
    this.requireOwner(request.user);
    this.requireCredentialTransport(request,'live');
    const {reference,password}=fields(body,['reference','password']);
    await this.owner.confirmOrUseRecentVerification(request.user,password);
    return this.withStoreCheck(await this.stripe.confirmAccount(request.user.sub,reference));
  }
  @Post('live/request-update')
  @Header('Cache-Control','no-store')
  async requestUpdate(@Req() request:Parameters<StripeSettingsController['requireCredentialTransport']>[0]&{user:StaffActor}) {
    this.requireOwner(request.user);
    this.requireCredentialTransport(request,'live');
    return this.withStoreCheck(await this.stripe.requestLiveUpdate());
  }
  @Post(':mode/connection')
  @Header('Cache-Control','no-store')
  async connection(@Req() request:Parameters<StripeSettingsController['requireCredentialTransport']>[0]&{user:StaffActor},@Param('mode') mode:string,@Body() body:unknown) {
    this.requireOwner(request.user);
    const selectedMode=stripeMode(mode);
    this.requireCredentialTransport(request,selectedMode);
    const {action,password}=fields(body,['action','password']);
    await this.owner.confirm(request.user,password);
    if(action==='enable'&&!Object.values(await this.checkout.ukActivationChecks(await this.markets.settings('GB'))).every(Boolean))
      throw new ForbiddenException('Finish the store details listed in Payment Setup first.');
    return this.withStoreCheck(await this.stripe.changeConnection(selectedMode,action,request.user.sub));
  }
}
