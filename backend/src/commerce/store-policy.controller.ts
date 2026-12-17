import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Param, Post, Req, UseGuards } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OwnerConfirmation, StaffActor } from '../auth/owner-confirmation.service';
import { choice, fields, line } from './store-settings';
import { StoreSettingsService } from './store-settings.service';

const policies = ['terms', 'privacy', 'returns', 'shipping'] as const;

@Controller()
export class StorePolicyController {
  constructor(@InjectConnection() private readonly db: Connection, private readonly settings: StoreSettingsService,
    private readonly owner: OwnerConfirmation) {}

  @Get('store-policies/:topic')
  async read(@Param('topic') topic: string) {
    const key = choice(topic, policies, 'store policy');
    const row = await this.db.collection<any>('store_policies').findOne({ _id: key });
    return { policy: row ? { body: row.body, publishedAt: row.publishedAt, revision: row.revision } : null };
  }
  @Get('store-contact')
  async contact() {
    const {value}=await this.settings.get('business');
    return value.supportPublic?{email:value.supportEmail,phone:value.supportPhone}:{email:'',phone:''};
  }

  @UseGuards(JwtAuthGuard)
  @Get('admin/store-policies/:topic')
  @Header('Cache-Control','no-store')
  async review(@Req() req: { user: StaffActor }, @Param('topic') topic: string) {
    if (req.user.role !== 'SUPER_ADMIN') throw new ForbiddenException();
    const key = choice(topic, policies, 'store policy');
    const projection = { _id:0, body:1, publishedAt:1, revision:1, approval:1 };
    const [published, history] = await Promise.all([
      this.db.collection<any>('store_policies').findOne({ _id:key },{projection}),
      this.db.collection('store_policy_history').find({topic:key},{projection}).sort({publishedAt:-1}).limit(20).toArray(),
    ]);
    return {published,history};
  }

  @UseGuards(JwtAuthGuard)
  @Post('admin/store-policies/:topic/publish')
  async publish(@Req() req: { user: StaffActor }, @Param('topic') topic: string, @Body() body: unknown) {
    if(req.user.role!=='SUPER_ADMIN')throw new ForbiddenException('Only the store owner can publish policies.');
    const key = choice(topic, policies, 'store policy');
    const request = fields(body, ['password','reason','revision','approvalReference']);
    const reason = line(request.reason, 'publication reason', 500, true);
    const approval = line(request.approvalReference, 'review reference', 160, true);
    await this.owner.confirmOrUseRecentVerification(req.user, request.password);
    const session = await this.db.startSession();
    try {
      let publishedAt: Date | undefined;
      await session.withTransaction(async () => {
        const saved = key === 'returns' ? await this.settings.get('returns', session) : await this.settings.get('business', session);
        const values = saved.value;
        const content = 'policyDraft' in values ? values.policyDraft : key === 'terms' ? values.termsDraft : key === 'privacy' ? values.privacyDraft : values.shippingDraft;
        if (!saved.revision || saved.revision !== request.revision) throw new ConflictException('Reload the saved draft before publishing.');
        if (!content.trim()) throw new BadRequestException('Save a complete reviewed draft first.');
        const previous = await this.db.collection<any>('store_policies').findOne({_id:key},{session});
        if (previous?.body === content) throw new ConflictException('This wording is already published.');
        if (previous) {
          await this.db.collection('store_policy_history').insertOne({
            topic:key, body:previous.body, revision:previous.revision, publishedAt:previous.publishedAt,
            approval:previous.approval, reviewedBy:previous.reviewedBy,
          },{session});
        }
        publishedAt = new Date();
        await this.db.collection<any>('store_policies').updateOne({ _id: key },
          { $set: { body: content, publishedAt, revision: saved.revision, reviewedBy: req.user.sub, approval } }, { session, upsert: true });
        await this.db.collection('audit_logs').insertOne({ actor: req.user.sub, kind: 'policies', action: 'reviewed_policy_published',
          recordId: key, reason, approval, sourceRevision: saved.revision, createdAt: publishedAt }, { session });
      });
      return { status: 'published', publishedAt };
    } finally { await session.endSession(); }
  }
}
