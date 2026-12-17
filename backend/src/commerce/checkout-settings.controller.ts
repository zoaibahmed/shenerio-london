import {Controller,Get,Post,Body,Req,UseGuards,ForbiddenException,Query} from '@nestjs/common';
import {ApiBearerAuth} from '@nestjs/swagger';
import {JwtAuthGuard} from '../auth/jwt-auth.guard';
import {CheckoutPolicyService} from './checkout-policy.service';
@Controller()
export class CheckoutSettingsController{
  constructor(private policy:CheckoutPolicyService){}
  @Get('checkout/options')options(@Query('country') country = 'GB'){return this.policy.options(country);}
  private permit(req:any){if(!['ADMIN','SUPER_ADMIN','STORE_MANAGER'].includes(req.user.role))throw new ForbiddenException();}
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get('admin/checkout-settings')get(@Req()req:any){this.permit(req);return this.policy.options();}
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post('admin/checkout-settings')save(@Req()req:any,@Body()body:any){
    this.permit(req);
    if(process.env.NODE_ENV==='production'||process.env.QA_DATASET!=='true'||!process.env.MONGODB_URI?.startsWith('mongodb://127.0.0.1:'))throw new ForbiddenException('Use System settings to change payment methods.');
    return this.policy.save(body,req.user.sub);
  }
}
