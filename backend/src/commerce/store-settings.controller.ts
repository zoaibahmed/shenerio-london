import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Param, Patch, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OwnerConfirmation, owners, StaffActor } from '../auth/owner-confirmation.service';
import { StoreSettingsService } from './store-settings.service';
import { choice, fields, sections } from './store-settings';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { OrderNotifications } from './order-notifications.service';
import type { Section } from './store-settings';

const panels: Record<string, { section: Section; keys: readonly string[]; sensitive?: boolean }> = {
  company: {section:'business',keys:['address','website'],sensitive:true},
  support: {section:'business',keys:['supportEmail','supportPhone','supportPublic'],sensitive:true},
  checkout: {section:'checkout',keys:['accountCheckout','guestCheckout','requirePhone','separateBilling','orderNotes','discounts','requireTerms'],sensitive:true},
  sender: {section:'notifications',keys:['senderName','senderEmail','replyTo'],sensitive:true},
  notifications: {section:'notifications',keys:['events']},
  terms: {section:'business',keys:['termsDraft']},
  privacy: {section:'business',keys:['privacyDraft']},
  shipping: {section:'business',keys:['shippingDraft']},
  returns: {section:'returns',keys:['policyDraft','instructions']},
};

@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/store-operations')
export class StoreSettingsController {
  constructor(private readonly settings: StoreSettingsService, private readonly owner: OwnerConfirmation,
    @InjectConnection() private readonly db: Connection, private readonly notifications: OrderNotifications) {}

  @Get('inventory-report')
  async inventory(@Req() req: { user: StaffActor }) {
    if (![...owners, 'STORE_MANAGER'].includes(req.user.role)) throw new ForbiddenException();
    const filter = { deletedAt: { $exists: false } };
    const [items, total, settings] = await Promise.all([
      this.db.collection('products').find(filter,{ projection: { sku:1,name:1,stock:1,reserved:1,damaged:1,quarantine:1,expired:1,stockByLocation:1,updatedAt:1 } }).sort({sku:1}).limit(10000).toArray(),
      this.db.collection('products').countDocuments(filter),
      this.settings.get('inventory'),
    ]);
    return {items,total,lowStockThreshold: settings.value.lowStock,locations:settings.value.locations.map(({id,name})=>({id,name}))};
  }
  @Get('inventory-locations')
  async locations(@Req() req: { user: StaffActor }) {
    if (![...owners, 'STORE_MANAGER'].includes(req.user.role)) throw new ForbiddenException();
    return (await this.settings.get('inventory')).value.locations.map(({id,name,active})=>({id,name,active}));
  }

  @Get('workload')
  async workload(@Req() req: { user: StaffActor }, @Query('dataset') dataset: string) {
    if (![...owners, 'STORE_MANAGER','ORDER_MANAGER'].includes(req.user.role)) throw new ForbiddenException();
    const filter = dataset === 'sandbox' ? { sandbox: true } : { sandbox: { $ne: true } };
    const orders = this.db.collection('orders');
    const cases = this.db.collection('order_returns');
    const [uncollected, preparing, dispatched, openReturns, approvedRefunds] = await Promise.all([
      orders.countDocuments({...filter,paymentMethod:'CASH_ON_DELIVERY',paymentStatus:{$in:['pending','unpaid']},status:{$ne:'cancelled'}}),
      orders.countDocuments({...filter,status:{$in:['pending','processing']}}),
      orders.countDocuments({...filter,status:'dispatched'}),
      cases.countDocuments({...filter,status:{$in:['requested','authorised','received','inspected']}}),
      cases.countDocuments({...filter,status:'refund_approved'}),
    ]);
    return {uncollected,preparing,dispatched,openReturns,approvedRefunds};
  }

  @Get('dispatch-options')
  dispatch(@Req() req: { user: StaffActor }, @Query('country') country: string) {
    if (![...owners, 'STORE_MANAGER', 'ORDER_MANAGER'].includes(req.user.role)) throw new ForbiddenException();
    return this.settings.dispatchOptions(country);
  }

  @Get('settings/:section')
  @Header('Cache-Control','no-store')
  async read(@Req() req: { user: StaffActor }, @Param('section') section: string) {
    this.requireOwner(req.user);
    const result = await this.settings.get(choice(section, sections, 'settings section'));
    return section === 'notifications' ? { ...result, ...await this.notifications.setupStatus() } : result;
  }

  @Get('setup/:panel')
  @Header('Cache-Control','no-store')
  async setup(@Req() req: { user: StaffActor }, @Param('panel') panel: string) {
    this.requireOwner(req.user);
    return this.readPanel(panel);
  }

  @Patch('setup/:panel')
  @Header('Cache-Control','no-store')
  async savePanel(@Req() req: { user: StaffActor }, @Param('panel') panel: string, @Body() body: unknown) {
    this.requireOwner(req.user);
    const spec = panels[choice(panel, Object.keys(panels), 'settings area')];
    const data = fields(body, ['value','revision','password']);
    if (!Number.isSafeInteger(data.revision) || Number(data.revision)<0) throw new BadRequestException('Reload this settings area before saving.');
    if (spec.sensitive) await this.owner.confirmOrUseRecentVerification(req.user,data.password);
    await this.settings.save(spec.section,{...data,reason:'Settings updated: '+panel},req.user.sub,spec.keys);
    return this.readPanel(panel);
  }

  private requireOwner(actor: StaffActor) {
    if (actor.role !== 'SUPER_ADMIN') throw new ForbiddenException('Only the store owner can open this settings area.');
  }

  private async readPanel(panel: string) {
    const spec = panels[choice(panel, Object.keys(panels), 'settings area')];
    const {value,revision,updatedAt} = await this.settings.get(spec.section);
    const keys = panel === 'company' ? [...spec.keys,'legalName','tradingName','companyNumber','registrationCountry'] : spec.keys;
    const visible=Object.fromEntries(keys.map(key=>[key,(value as Record<string, unknown>)[key]]));
    if(panel==='checkout'&&revision===0)Object.assign(visible,{guestCheckout:true,separateBilling:true,orderNotes:true});
    return {value:visible,revision,updatedAt,
      ...(spec.section === 'notifications' ? await this.notifications.setupStatus() : {})};
  }

  @Put('settings/:section')
  async write(@Req() req: { user: StaffActor }, @Param('section') section: string, @Body() body: unknown) {
    this.requireOwner(req.user);
    const selected = choice(section, sections, 'settings section');
    const data = fields(body, ['value', 'revision', 'reason', 'password']);
    if (!Number.isSafeInteger(data.revision) || Number(data.revision) < 0) throw new BadRequestException('Reload this settings section first.');
    await this.owner.confirm(req.user, data.password);
    return this.settings.save(selected, data, req.user.sub);
  }
}
