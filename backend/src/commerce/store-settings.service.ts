import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, ClientSession } from 'mongoose';
import { defaults, fields, line, parseSetting, Section, Settings } from './store-settings';

@Injectable()
export class StoreSettingsService {
  constructor(@InjectConnection() private readonly db: Connection) {}

  async get<K extends Section>(section: K, session?: ClientSession): Promise<{ value: Settings[K]; revision: number; updatedAt?: Date }> {
    const row = await this.db.collection<any>('commerce_settings').findOne({ _id: 'operations-' + section }, { session });
    if (row) return { value: { ...defaults[section], ...row.value }, revision: row.revision, updatedAt: row.updatedAt };
    if (section === 'payment') {
      const checkout = await this.db.collection<any>('commerce_settings').findOne({ _id: 'checkout' }, { session });
      const cod = checkout?.cashOnDelivery;
      if (cod) return { value: { ...defaults.payment, codEnabled: cod.enabled, countries: cod.countries, fee: cod.feePence, minimum: cod.minimumPence, maximum: cod.maximumPence } as Settings[K], revision: 0 };
    }
    return { value: defaults[section] as Settings[K], revision: 0 };
  }

  async save(section: Section, body: unknown, actor: string, patchKeys?: readonly string[]) {
    const input = fields(body, ['value', 'revision', 'reason', 'password']);
    const reason = line(input.reason, 'change reason', 500, true);
    const session = await this.db.startSession();
    try {
      let revision = 0;
      let value!: Settings[Section];
      const updatedAt = new Date();
      await session.withTransaction(async () => {
        const current = await this.get(section, session);
        if (current.revision !== input.revision) throw new ConflictException('Someone updated this section. Reload it before saving.');
        value = parseSetting(section, patchKeys ? { ...current.value, ...fields(input.value, patchKeys) } : input.value);
        if (section === 'checkout' && 'requireTerms' in value && value.requireTerms) {
          const published = await this.db.collection<any>('store_policies').findOne({ _id: 'terms' }, { session });
          if (!published) throw new BadRequestException('Publish the reviewed terms before requiring agreement at checkout.');
        }
        if (section === 'inventory' && 'locations' in value && 'locations' in current.value) {
          const locations=value.locations;
          const removed = current.value.locations.filter(previous=>!locations.some(next=>next.id===previous.id));
          for(const location of removed) {
            const stock = await this.db.collection('products').findOne({['stockByLocation.'+location.id]:{$gt:0}},{session});
            if(stock)throw new ConflictException('Move the remaining stock out of '+location.name+' before removing it.');
          }
        }
        revision = current.revision + 1;
        await this.db.collection<any>('commerce_settings').updateOne(
          { _id: 'operations-' + section },
          { $set: { value, revision, updatedAt, updatedBy: actor } },
          { upsert: true, session },
        );
        const audit = (setting: object) => {
          if (!('bankInstructions' in setting)) return setting;
          const { bankInstructions, ...publicFields } = setting;
          return { ...publicFields, bankInstructionsConfigured: Boolean(bankInstructions) };
        };
        await this.db.collection('audit_logs').insertOne({
          kind: 'settings', action: 'store_settings_changed', recordId: section, actor, reason, createdAt: updatedAt,
          previous: audit(current.value), next: audit(value),
        }, { session });
      });
      return { value, revision, updatedAt };
    } finally { await session.endSession(); }
  }

  async dispatchOptions(country: string, session?: ClientSession) {
    if (!['GB', 'BD'].includes(country)) throw new BadRequestException('Choose a supported destination.');
    const delivery = await this.get('delivery', session);
    const inventory = await this.get('inventory', session);
    return {
      couriers: delivery.value.couriers.filter(item => item.active && item.countries.some(code=>code===country)),
      locations: inventory.value.locations.filter(item => item.active && item.countries.some(code=>code===country)),
    };
  }
}
