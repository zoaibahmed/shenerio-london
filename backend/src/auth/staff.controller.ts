import { ApiBearerAuth } from '@nestjs/swagger';
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { JwtAuthGuard } from './jwt-auth.guard';
import { OwnerConfirmation, StaffActor } from './owner-confirmation.service';
import { StaffInvitations } from './staff-invitations.service';
import { capabilities, codes, parseAssignments } from './market-permissions';
import { clientReviewEnabled } from '../client-review';
import { developmentOwnerEmail } from './local-owner-login';
import { SessionsService } from './sessions.service';

type Request = { user: StaffActor };
const legacyRoles = ['ADMIN','STORE_MANAGER','ORDER_MANAGER','CUSTOMER_SUPPORT','CONTENT_MANAGER','MARKET_STAFF','CUSTOMER'] as const;
function address(value: unknown) {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) throw new BadRequestException('Enter a valid staff email address.');
  return value.trim().toLowerCase();
}
function staffId(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Choose a valid staff account.');
  return new Types.ObjectId(id);
}
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/staff')
export class StaffController {
  constructor(@InjectConnection() private readonly db: Connection, private readonly confirmation: OwnerConfirmation, private readonly invites: StaffInvitations, private readonly sessions: SessionsService) {}
  private owner(req: Request) {
    if (req.user.role !== 'SUPER_ADMIN') throw new ForbiddenException('Only the owner can manage staff.');
  }
  @Get() async list(@Req() req: Request,@Query('q') q?:string,@Query('status') status?:string,@Query('page') page?:string) {
    this.owner(req);
    const filter:Record<string,unknown>={role:{$ne:'CUSTOMER'},...(clientReviewEnabled()?{email:{$ne:developmentOwnerEmail}}:{})};
    const terms:Record<string,unknown>[]=[];
    if(q!==undefined&&typeof q!=='string'||status!==undefined&&typeof status!=='string')throw new BadRequestException('Use a single search and status filter.');
    const search=q?.trim().slice(0,100).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(search)terms.push({$or:['name','email'].map(key=>({[key]:{$regex:search,$options:'i'}}))});
    if(status){
      if(!['active','suspended','invited','recovery'].includes(status))throw new BadRequestException('Choose a staff status.');
      terms.push(status==='active'?{$or:[{staffStatus:'active'},{staffStatus:{$exists:false}}]}:{staffStatus:status});
    }
    if(terms.length)filter.$and=terms;
    const number=Math.max(1,Math.min(500,Math.floor(Number(page)||1))),limit=page===undefined?100:20;
    const users=this.db.collection('users');
    const [people,total]=await Promise.all([
      users.find(filter,{projection:{name:1,email:1,role:1,staffStatus:1,globalAccess:1,lastSignedInAt:1}}).sort({ name:1,_id:1 }).skip((number-1)*limit).limit(limit).toArray(),
      users.countDocuments(filter),
    ]);
    const assignments = await this.db.collection('market_staff').find({ _id: { $in: people.map(person => person._id) } }).toArray();
    return { items: people.map(person => ({ ...person, assignments: assignments.find(row => row._id.equals(person._id))?.assignments || {} })),total,limit,roleGrants:capabilities };
  }
  @Get('activity') async activity(@Req() req: Request, @Query('market') market?: string, @Query('action') action?: string, @Query('staff') staff?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('page') page?: string) {
    this.owner(req);
    this.confirmation.requireFresh(req.user);
    const match: Record<string, unknown> = {};
    if (market) {
      if (!codes.some(code => code === market)) throw new BadRequestException('Choose an audit market.');
      match.marketCode = market;
    }
    if (staff) {
      staffId(staff);
      match.$or = [{ actor: staff }, { kind: 'staff', recordId: staff }];
    }
    if (action) {
      if (!/^[a-z0-9_]{1,80}$/.test(action)) throw new BadRequestException('Choose a valid audit action.');
      match.action = action;
    }
    const dates: Record<string,Date> = {};
    for (const [key, value] of [['$gte', from], ['$lt', to]] as const) if (value) {
      const date = new Date(value + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+date) || date.toISOString().slice(0,10) !== value) throw new BadRequestException('Choose valid audit dates.');
      if (key === '$lt') date.setUTCDate(date.getUTCDate() + 1);
      dates[key] = date;
    }
    if (dates.$gte && dates.$lt && dates.$gte >= dates.$lt) throw new BadRequestException('Check the audit date range.');
    if (Object.keys(dates).length) match.createdAt = dates;
    const project = { actor: 1, action: 1, kind: 1, recordId: 1, marketCode: 1, createdAt: 1 };
    const index = Math.max(1, Math.min(10000, Math.floor(Number(page) || 1)));
    const people = await this.db.collection('users').find({ role: { $ne: 'CUSTOMER' } }, { projection: { _id: 1 } }).toArray();
    const results = await this.db.collection('audit_logs').aggregate([
      { $match: match }, { $project: project },
      { $unionWith: { coll: 'auth_audit', pipeline: [{ $match: { $and: [match, { actor: { $in: people.map(person => String(person._id)) } }] } }, { $set: { kind: 'security', recordId: '$actor' } }, { $project: project }] } },
      { $sort: { createdAt: -1, _id: -1 } }, { $skip: (index - 1) * 50 }, { $limit: 51 },
    ]).toArray();
    return { items: results.slice(0,50), hasMore: results.length > 50, page: index };
  }
  @Post() async invite(@Req() req: Request, @Body() body: { name?: unknown; email?: unknown; assignments?: unknown; ownerPassword?: unknown }) {
    this.owner(req);
    await this.confirmation.confirm(req.user, body?.ownerPassword);
    if (!body || Object.keys(body).some(key => !['name','email','assignments','ownerPassword'].includes(key))) throw new BadRequestException('Use the invitation form to add staff.');
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 120) throw new BadRequestException('Enter a staff member’s name.');
    const assignments = parseAssignments(body.assignments);
    if (!codes.some(code => assignments[code]?.length)) throw new BadRequestException('Assign at least one role to a market.');
    return this.invites.invite(req.user.sub, { email: address(body.email), name: body.name.trim(), assignments });
  }
  @Patch(':id') async role(@Req() req: Request, @Param('id') id: string, @Body() body: { role?: string; globalAccess?: boolean; ownerPassword?: unknown }) {
    this.owner(req);
    await this.confirmation.confirm(req.user, body?.ownerPassword);
    if (!legacyRoles.some(role => role === body?.role) || body.globalAccess === true && body.role !== 'ADMIN') throw new BadRequestException('Choose an authorised staff role.');
    return this.modify(req, id, 'staff_role_changed', { role: body.role, globalAccess: body.globalAccess === true }, true);
  }
  @Post(':id/security') async security(@Req() req: Request, @Param('id') id: string, @Body() body: { action?: string; email?: unknown; ownerPassword?: unknown }) {
    this.owner(req);
    await this.confirmation.confirm(req.user, body?.ownerPassword);
    if (body.action === 'sendInvite' || body.action === 'recover') {
      const record = await this.db.collection('users').findOne({ _id: staffId(id), role: { $nin: ['CUSTOMER','SUPER_ADMIN'] } });
      if (!record) throw new NotFoundException('Staff account not found.');
      if (body.action === 'sendInvite' && !['invited','recovery'].includes(record.staffStatus)) throw new BadRequestException('This account already has an active password. Use recovery to reset access.');
      return this.invites.reissue(req.user.sub, staffId(id), body.email === undefined || body.email === '' ? undefined : address(body.email));
    }
    if (body.action === 'revoke') return this.modify(req, id, 'staff_sessions_revoked', {});
    if (body.action === 'suspend') return this.modify(req, id, 'staff_suspended', { staffStatus: 'suspended' });
    if (body.action === 'activate') return this.modify(req, id, 'staff_activated', { staffStatus: 'active' });
    throw new BadRequestException('Choose a supported staff action.');
  }
  private async modify(req: Request, id: string, action: string, changes: Record<string,unknown>, resetAssignments = false) {
    const target = staffId(id), session = await this.db.startSession();
    try {
      await session.withTransaction(async () => {
        const users = this.db.collection('users');
        const staff = await users.findOne({ _id: target, role: { $nin: ['CUSTOMER','SUPER_ADMIN'] } }, { session });
        if (!staff) throw new NotFoundException('Staff account not found.');
        if (action === 'staff_activated' && (!staff.password || staff.staffStatus !== 'suspended')) throw new BadRequestException('Only a suspended staff member with a password can be reactivated. Use recovery for other accounts.');
        if (Object.keys(changes).length) await users.updateOne({ _id: target }, { $set: changes }, { session });
        await this.sessions.invalidateStaff(id, session);
        if (resetAssignments) await this.db.collection('market_staff').deleteOne({ _id: target }, { session });
        if (resetAssignments || action === 'staff_suspended') await this.db.collection('staff_invites').deleteOne({ _id: target }, { session });
        await this.invites.audit(req.user.sub, action, id, session, { previous: { role: staff.role, status: staff.staffStatus || 'active', globalAccess: staff.globalAccess === true }, next: changes });
      });
    } finally { await session.endSession(); }
    return { status: 'updated' };
  }
}
