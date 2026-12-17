import {Controller,Get,Patch,Post,Param,Query,Body,Req,UseGuards,ForbiddenException} from '@nestjs/common';
import {ApiBearerAuth} from '@nestjs/swagger';
import {JwtAuthGuard} from '../auth/jwt-auth.guard';
import {OrderManagementService} from './order-management.service';
@ApiBearerAuth() @UseGuards(JwtAuthGuard) @Controller('admin/order-management')
export class OrderManagementController {
  constructor(private orders:OrderManagementService){}
  private permit(req:any){if(!['ADMIN','SUPER_ADMIN','STORE_MANAGER','ORDER_MANAGER'].includes(req.user.role))throw new ForbiddenException();}
  private scope(req:any){return req.user.role==='SUPER_ADMIN'?{}:{inventoryScheme:{$ne:'market-lots'}};}
  @Get() list(@Req()req:any,@Query()query:Record<string,string>){this.permit(req);return this.orders.list(query,this.scope(req));}
  @Get(':id') detail(@Req()req:any,@Param('id')id:string){this.permit(req);return this.orders.detail(id,this.scope(req));}
  @Patch(':id') update(@Req()req:any,@Param('id')id:string,@Body()body:Record<string,unknown>){this.permit(req);return this.orders.update(id,body,req.user.sub,this.scope(req));}
  @Post(':id/collection') collect(@Req()req:any,@Param('id')id:string,@Body()body:unknown){this.permit(req);return this.orders.collect(id,body,req.user.sub,this.scope(req));}
}
