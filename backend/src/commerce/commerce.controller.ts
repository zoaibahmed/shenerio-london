import { ApiBearerAuth } from "@nestjs/swagger";
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { MarketService, MarketProduct } from './market.service';
import { marketCode } from './markets';
import { CommerceService } from "./commerce.service";
import { StoreSettingsService } from "./store-settings.service";
@Controller()
export class CommerceController {
  constructor(private service: CommerceService, private readonly markets: MarketService) {}
  @Get("products") async list(@Query("q") q: string, @Query("page") page: string, @Query("country") country = "GB") {
    const code=marketCode(country);
    const hidden=await this.markets.hiddenProducts(code);
    const result = await this.service.list("products", q, Number(page), {
      status: "published",
      ...(hidden.length?{_id:{$nin:hidden}}:{}),
    }, "newest", true);
    return { ...result, items: await this.markets.publicProducts(code, result.items as unknown as MarketProduct[]) };
  }
  @Get("products/:id") async product(@Param("id") id: string, @Query("country") country = "GB") {
    const product = await this.service.product(id);
    const result=(await this.markets.publicProducts(marketCode(country), [product as unknown as MarketProduct]))[0];
    if(!result.marketVisible)throw new NotFoundException('This product is unavailable in the selected market.');
    return result;
  }
}
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("admin")
export class AdminController {
  constructor(private service: CommerceService, private readonly settings: StoreSettingsService) {}
  private permit(request: { user: { role: string } }) {
    if (!["ADMIN", "SUPER_ADMIN", "STORE_MANAGER"].includes(request.user.role))
      throw new ForbiddenException();
  }
  @Get("overview") overview(@Req() request: any) {
    if (
      ![
        "ADMIN",
        "SUPER_ADMIN",
        "STORE_MANAGER",
        "ORDER_MANAGER",
        "CONTENT_MANAGER",
        "CUSTOMER_SUPPORT",
      ].includes(request.user.role)
    )
      throw new ForbiddenException();
    return this.service.overview(request.user.role === "SUPER_ADMIN");
  }
  @Get("products") async products(
    @Req() request: any,
    @Query("q") q: string,
    @Query("page") page: string,
    @Query("sort") sort: string,
    @Query("status") status: string,
    @Query("stock") stock: string,
    @Query("view") view: string,
  ) {
    this.permit(request);
    if (status && !['draft','published','archived'].includes(status)) throw new BadRequestException('Choose a valid publication filter');
    if (stock && !['in_stock','out_of_stock','low'].includes(stock)) throw new BadRequestException('Choose a valid stock filter');
    const available = {$subtract: ['$stock', {$ifNull: ['$reserved', 0]}]};
    const { value: inventory } = await this.settings.get('inventory');
    const low = inventory.lowStock;
    const filter: Record<string,unknown> = {...(status ? {status} : {}), ...(stock ? {$expr: stock === 'in_stock' ? {$gt: [available, 0]} : stock === 'out_of_stock' ? {$lte: [available, 0]} : {$and: [{$gt: [available, 0]}, {$lte: [available, low]}]}} : {})};
    const result = await this.service.list('products', q, Number(page), filter, sort);
    if (view !== 'inventory') return { ...result, lowStockThreshold: low };
    const latest = await this.service.latestStockMovements(result.items.map(item => String(item._id)));
    return {
      ...result,
      items: result.items.map(item => ({ ...item, lastMovementAt: latest.get(String(item._id)) })),
      locations: inventory.locations.map(({ id, name }) => ({ id, name })),
      lowStockThreshold: low,
    };
  }
  @Get("inventory-history/:id") async history(
    @Req() request: any,
    @Param("id") id: string,
  ) {
    this.permit(request);
    return this.service.history(id);
  }
  @Post("products") create(
    @Req() request: any,
    @Body() body: Record<string, unknown>,
  ) {
    this.permit(request);
    return this.service.saveProduct(body, undefined, request.user.sub);
  }
  @Patch("products/:id") update(
    @Req() request: any,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    this.permit(request);
    return this.service.saveProduct(body, id, request.user.sub);
  }
  @Delete('products/:id') remove(@Req() request: any, @Param('id') id: string) {
    this.permit(request);
    return this.service.deleteProduct(id, request.user.sub);
  }
  @Post("products/:id/stock") stock(
    @Req() request: any,
    @Param("id") id: string,
    @Body() body: { delta: number; reason?: string; metadata?: unknown },
  ) {
    this.permit(request);
    return this.service.adjust(id, body.delta, request.user.sub, body.reason, body.metadata);
  }
  @Post('products/:id/transfer') transfer(@Req() req:any,@Param('id') id:string,@Body() body:unknown){
    this.permit(req);
    return this.service.transfer(id,body,req.user.sub);
  }
}
