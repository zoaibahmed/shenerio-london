import { Body, Controller, ForbiddenException, Get, Header, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OwnerConfirmation, type StaffActor } from '../auth/owner-confirmation.service';
import { FinanceService } from './finance.service';
import { MarketService } from './market.service';
import { marketCode } from './markets';
import { OrderManagementService } from './order-management.service';
import { StripeSettings } from './stripe-settings.service';
import { fields } from './store-settings';
import { ProviderPaymentEvents } from './payments.service';
import { effective } from '../auth/market-permissions';

type Request={user:StaffActor};
@Controller()
export class FinanceController {
  constructor(private readonly finance:FinanceService,private readonly markets:MarketService,private readonly owner:OwnerConfirmation,
    private readonly stripe:StripeSettings,private readonly orders:OrderManagementService,private readonly providerPayments:ProviderPaymentEvents){}

  private async transactionAccess(request:Request,market:ReturnType<typeof marketCode>,single=false){
    const rights=effective((await this.markets.permissions(request.user))[market]);
    const owner=request.user.role==='SUPER_ADMIN';
    const finance=owner||rights.includes('finance.read');
    const returns=rights.includes('transaction.returns');
    const order=single&&rights.includes('transaction.order');
    if(!finance&&!returns&&!order)throw new ForbiddenException('This account cannot view these payment transactions.');
    this.owner.requireFresh(request.user);
    return {email:owner,returnsOnly:returns&&!finance&&!order};
  }

  @Get('admin/markets/:market/transactions')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async transactions(@Req() req:Request,@Param('market') value:string,@Query() filters:Record<string,string>){
    const market=marketCode(value);
    return this.finance.transactions(market,filters,await this.transactionAccess(req,market));
  }

  @Get('admin/markets/:market/transactions/:id')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async transaction(@Req() req:Request,@Param('market') value:string,@Param('id') record:string){
    const market=marketCode(value);
    return this.finance.transactions(market,{},await this.transactionAccess(req,market,true),record);
  }

  @Get('admin/markets/:market/finance')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async list(@Req() req:Request,@Param('market') value:string,@Query() query:Record<string,string>){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.read');
    this.owner.requireFresh(req.user);
    return this.finance.list(market,query);
  }
  @Get('admin/markets/:market/finance/payouts')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async payouts(@Req() req:Request,@Param('market') value:string,@Query('after') after?:string){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.read');
    this.owner.requireFresh(req.user);
    return market==='GB'?this.stripe.payouts(after):{available:false,items:[]};
  }
  @Get('admin/markets/:market/finance/payouts/:payout')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async payoutItems(@Req() req:Request,@Param('market') value:string,@Param('payout') payout:string,@Query('after') after?:string){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.read');
    this.owner.requireFresh(req.user);
    return market==='GB'?this.stripe.payoutItems(payout,after):{available:false,items:[]};
  }
  @Get('admin/markets/:market/finance/refunds/:id')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async refundDetail(@Req() req:Request,@Param('market') value:string,@Param('id') id:string){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.read');
    this.owner.requireFresh(req.user);
    return this.finance.refundDetail(market,id);
  }
  @Get('admin/markets/:market/finance/:id')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async detail(@Req() req:Request,@Param('market') value:string,@Param('id') id:string){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.read');
    this.owner.requireFresh(req.user);
    return this.finance.detail(market,id);
  }
  @Post('admin/markets/:market/finance/:id/courier-report')
  @UseGuards(JwtAuthGuard)
  async courierReport(@Req() req:Request,@Param('market') value:string,@Param('id') id:string,@Body() body:unknown){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.collect');
    this.owner.requireFresh(req.user);
    return this.finance.reportCash(market,id,body,req.user.sub);
  }
  @Post('admin/markets/:market/finance/:id/cash-receipt')
  @UseGuards(JwtAuthGuard)
  async cashReceipt(@Req() req:Request,@Param('market') value:string,@Param('id') id:string,@Body() body:unknown){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.collect');
    this.owner.requireFresh(req.user);
    if(market!=='BD'||!this.markets.reviewWorkspace())throw new ForbiddenException('Cash confirmation is available for isolated Bangladesh orders only.');
    return this.orders.collect(id,body,req.user.sub,{marketCode:market,currency:'BDT',sandbox:true},true);
  }
  @Post('admin/markets/:market/finance/:id/bank-receipt')
  @UseGuards(JwtAuthGuard)
  async bankReceipt(@Req() req:Request,@Param('market') value:string,@Param('id') id:string,@Body() body:unknown){
    const market=marketCode(value);
    await this.markets.authorize(req.user,market,'finance.collect');
    this.owner.requireFresh(req.user);
    return this.finance.confirmBank(market,id,body,req.user.sub);
  }
  @Post('admin/markets/GB/finance/:id/cancel-card-payment')
  @UseGuards(JwtAuthGuard)
  async cancelCard(@Req() req:Request,@Param('id') id:string,@Body() body:unknown){
    if(req.user.role!=='SUPER_ADMIN')throw new ForbiddenException();
    this.owner.requireFresh(req.user);
    const {password}=fields(body,['password']);
    await this.owner.confirm(req.user,password);
    return this.providerPayments.cancelOpenPayment('GB',id);
  }
  @Get('admin/markets/GB/bank-transfer')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  bankStatus(@Req() req:Request){
    if(req.user.role!=='SUPER_ADMIN')throw new ForbiddenException();
    return this.finance.bankStatus();
  }
  @Post('admin/markets/GB/bank-transfer')
  @UseGuards(JwtAuthGuard)
  async bankSetup(@Req() req:Request,@Body() body:unknown){
    if(req.user.role!=='SUPER_ADMIN')throw new ForbiddenException();
    const {password,...setup}=fields(body,['password','instructions','holdHours','enabled']);
    await this.owner.confirm(req.user,password);
    return this.finance.saveBank(setup,req.user.sub);
  }
  @Post('admin/markets/GB/bank-transfer/draft')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  async bankDraft(@Req() req:Request,@Body() body:unknown){
    if(req.user.role!=='SUPER_ADMIN')throw new ForbiddenException();
    const {password,...draft}=fields(body,['password','holder','bankName','account','sortCode','reference','deadlineHours','updatedAt']);
    await this.owner.confirmOrUseRecentVerification(req.user,password);
    return this.finance.saveBankDraft(draft,req.user.sub);
  }
  @Post('orders/bank-transfer/report')
  @Header('Cache-Control','no-store')
  @UseGuards(JwtAuthGuard)
  reportAccount(@Req() req:Request,@Body() body:unknown){return this.finance.bankReport(body,req.user.sub);}

  @Post('guest-orders/bank-transfer/report')
  @Header('Cache-Control','no-store')
  reportGuest(@Body() body:unknown){return this.finance.bankReport(body);}
}
