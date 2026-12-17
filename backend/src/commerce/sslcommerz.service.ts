import {
  BadGatewayException, BadRequestException, ConflictException, ForbiddenException,
  Injectable, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { ClientSession, Connection } from 'mongoose';
import { clientReviewEnabled } from '../client-review';
import { sandboxCheckoutEnabled } from './markets';
import {
  decryptPaymentSecret, encryptPaymentSecret, paymentEncryptionKey, type EncryptedPaymentSecret,
} from './payment-secrets';
import type { HostedCardPaymentProvider, VerifiedPaymentEvent } from './payments.service';

export const sslcommerzTest = 'sslcommerz_test';
const sandboxOrigin = 'https://sandbox.sslcommerz.com';
const referencePattern = /^TEST-SSL-BD-[A-F0-9]{18}$/;
const gatewayId = /^[a-zA-Z0-9_-]{1,100}$/;
type Mode = 'test' | 'live';
type Credentials = { _id: Mode; storeId: string; password: EncryptedPaymentSecret; version: string; updatedAt: Date; verifiedAt?: Date };
type Attempt = {
  _id: string; providerAccount: string; amountMinor: number; expiresAt: Date;
  sessionId?: string; redirectUrl?: string;
};
type HostedOrder = Parameters<HostedCardPaymentProvider['createHostedSession']>[0];
type RefundRequest = Parameters<NonNullable<HostedCardPaymentProvider['requestRefund']>>[0];
type RefundAttempt = {
  _id: string; merchantAccountId: string; transactionId: string; orderReference: string;
  amountMinor: number; createdAt: Date; providerRefundReference?: string;
};

export function sslcommerzMode(value: string): Mode {
  if (value === 'test' || value === 'live') return value;
  throw new BadRequestException('Choose Test or Live.');
}

function accountReference(storeId: string) {
  return createHash('sha256').update('sslcommerz:test:' + storeId).digest('hex');
}

function configuredOrigin(env: string | undefined) {
  try {
    const url = new URL(env ?? '');
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) return url.origin;
  } catch { /* Missing or invalid environment URL. */ }
  return null;
}

function minorUnits(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const decimal = /^([0-9]{1,10})(?:\.([0-9]{1,2}))?$/.exec(String(value));
  if (!decimal) return null;
  return Number(decimal[1]) * 100 + Number((decimal[2] ?? '').padEnd(2, '0'));
}

function duplicateKey(error: unknown) {
  return (error as { code?: number })?.code === 11000;
}

@Injectable()
export class Sslcommerz {
  constructor(@InjectConnection() private readonly db: Connection) {}

  allowed(mode: Mode) {
    if (clientReviewEnabled()) return false;
    if (mode === 'test') return sandboxCheckoutEnabled(this.db.host);
    return process.env.NODE_ENV === 'production' && Boolean(process.env.SSLCOMMERZ_APPROVED_STORE_ID);
  }

  private credentials() { return this.db.collection<Credentials>('sslcommerz_credentials'); }
  private attempts() { return this.db.collection<Attempt>('sslcommerz_test_attempts'); }
  private refunds() { return this.db.collection<RefundAttempt>('sslcommerz_test_refunds'); }

  private callbackUrl() {
    const origin = configuredOrigin(process.env.API_PUBLIC_URL);
    return origin && origin + '/api/v1/payment-events/BD/sslcommerz/test';
  }

  async status(mode: Mode) {
    const saved = await this.credentials().findOne({ _id: mode }, { projection: { password: 0, storeId: 0 } });
    return {
      mode, allowed: this.allowed(mode), saved: Boolean(saved), storageReady: Boolean(paymentEncryptionKey()),
      verifiedAt: saved?.verifiedAt, sandboxCheckoutAvailable: mode === 'test' && await this.testAvailable(),
      ipnUrl: mode === 'test' && this.allowed(mode) ? this.callbackUrl() : null,
      liveCheckoutAvailable: false,
    };
  }

  async save(mode: Mode, input: Record<string, unknown>, actor: string) {
    if (!this.allowed(mode)) throw new ForbiddenException('Credential entry is unavailable in this environment.');
    const storeId = typeof input.storeId === 'string' ? input.storeId.trim() : '';
    const password = input.storePassword;
    if (!/^[a-zA-Z0-9_-]{1,30}$/.test(storeId) || typeof password !== 'string' ||
      password.length < 6 || password.length > 120 || /\s/.test(password)) {
      throw new BadRequestException('Enter the Store ID and Store Password issued by SSLCOMMERZ.');
    }
    if (mode === 'live' && storeId !== process.env.SSLCOMMERZ_APPROVED_STORE_ID) {
      throw new ForbiddenException('Use the approved SHENERIO Bangladesh Store ID.');
    }
    try {
      await this.db.transaction(async session => {
        // Keeping the store ID fixed preserves attribution and validation for earlier orders.
        await this.credentials().updateOne({ _id: mode, storeId }, {
          $set: { storeId, password: encryptPaymentSecret(password, 'sslcommerz:' + mode + ':password'), version: randomUUID(), updatedAt: new Date() },
          $unset: { verifiedAt: '' },
        }, { upsert: true, session });
        await this.db.collection('audit_logs').insertOne({
          kind: 'settings', marketCode: 'BD', action: 'sslcommerz_credentials_saved', mode, actor, createdAt: new Date(),
        }, { session });
      });
    } catch (error) {
      if (duplicateKey(error)) throw new ConflictException('This configuration is already bound to a different SSLCOMMERZ store.');
      throw error;
    }
    return this.status(mode);
  }

  async testAvailable(session?: ClientSession) {
    if (!this.allowed('test') || !this.callbackUrl() || !configuredOrigin(process.env.FRONTEND_ORIGIN)) return false;
    const row = await this.credentials().findOne({ _id: 'test' }, { session });
    if (!row) return false;
    try { return Boolean(this.password(row)); }
    catch { return false; }
  }

  private password(row: Credentials) { return decryptPaymentSecret(row.password, 'sslcommerz:' + row._id + ':password'); }

  private async testCredentials() {
    if (!this.allowed('test')) throw new ForbiddenException('SSLCOMMERZ Test is restricted to isolated checkout.');
    const row = await this.credentials().findOne({ _id: 'test' });
    if (!row) throw new ServiceUnavailableException('Save SSLCOMMERZ Sandbox credentials in Payment Setup.');
    return row;
  }

  private async gateway(url: URL, init?: RequestInit): Promise<Record<string, unknown>> {
    try {
      const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (response.ok) return await response.json() as Record<string, unknown>;
    } catch { /* Provider URLs and responses may contain credentials or payment data. */ }
    throw new BadGatewayException('SSLCOMMERZ could not be reached. Check the sandbox status before retrying.');
  }

  async openTestSession(order: HostedOrder) {
    const row = await this.testCredentials();
    const providerAccount = accountReference(row.storeId);
    const ipnUrl = this.callbackUrl();
    const address = order.deliveryAddress;
    if (!ipnUrl || !address?.name || !address.phone || !address.line1 || !address.city || !address.postalCode || !order.email ||
      !referencePattern.test(order.reference) || order.currency !== 'BDT' || !order.expiresAt ||
      !Number.isSafeInteger(order.amountMinor) || order.amountMinor < 1) {
      throw new BadRequestException('Complete the Bangladesh sandbox delivery and payment details.');
    }
    let existing = await this.attempts().findOne({ _id: order.reference });
    if (!existing) {
      try {
        await this.attempts().insertOne({
          _id: order.reference, providerAccount, amountMinor: order.amountMinor, expiresAt: order.expiresAt,
        });
      } catch (error) {
        if (!duplicateKey(error)) throw error;
        existing = await this.attempts().findOne({ _id: order.reference });
      }
    }
    if (existing) {
      if (existing.providerAccount !== providerAccount || existing.amountMinor !== order.amountMinor ||
        existing.expiresAt <= new Date() || !existing.sessionId || !existing.redirectUrl) {
        throw new ConflictException('An SSLCOMMERZ session was already requested for this order. Review the existing order before starting a new payment.');
      }
      return { sessionId: existing.sessionId, redirectUrl: existing.redirectUrl, providerReference: order.reference, merchantAccountId: providerAccount };
    }
    const callback = ipnUrl + '/return';
    const request = new URLSearchParams({
      store_id: row.storeId, store_passwd: this.password(row), tran_id: order.reference,
      total_amount: (order.amountMinor / 100).toFixed(2), currency: 'BDT',
      success_url: callback, fail_url: callback, cancel_url: callback, ipn_url: ipnUrl,
      cus_name: address.name, cus_email: order.email, cus_phone: address.phone,
      cus_add1: address.line1, cus_city: address.city, cus_postcode: address.postalCode, cus_country: 'Bangladesh',
      shipping_method: 'YES', ship_name: address.name, ship_add1: address.line1, ship_city: address.city,
      ship_postcode: address.postalCode, ship_country: 'Bangladesh',
      product_name: 'SHENERIO skincare', product_category: 'Skincare', product_profile: 'general',
    });
    const reply = await this.gateway(new URL('/gwprocess/v4/api.php', sandboxOrigin), { method: 'POST', body: request });
    const sessionId = typeof reply.sessionkey === 'string' ? reply.sessionkey : '';
    const redirectUrl = typeof reply.GatewayPageURL === 'string' ? reply.GatewayPageURL : '';
    let parsed: URL;
    try { parsed = new URL(redirectUrl); }
    catch { throw new BadGatewayException('SSLCOMMERZ did not return a valid sandbox checkout.'); }
    if (reply.status !== 'SUCCESS' || !gatewayId.test(sessionId) || parsed.origin !== sandboxOrigin || parsed.username || parsed.password) {
      throw new BadGatewayException('SSLCOMMERZ rejected the sandbox checkout.');
    }
    await this.attempts().updateOne({ _id: order.reference }, { $set: { sessionId, redirectUrl } });
    return { sessionId, redirectUrl, providerReference: order.reference, merchantAccountId: providerAccount };
  }

  async verifyTestNotification(body: Buffer): Promise<VerifiedPaymentEvent | { ignored: true }> {
    const notice = new URLSearchParams(body.toString());
    const reference = notice.get('tran_id') ?? '';
    const validationId = notice.get('val_id') ?? '';
    if (!referencePattern.test(reference)) throw new UnauthorizedException('Invalid SSLCOMMERZ sandbox order reference.');
    // Failed browser returns alone cannot cancel an order or release inventory.
    if (!gatewayId.test(validationId)) return { ignored: true };
    const row = await this.testCredentials();
    const attempt = await this.attempts().findOne({ _id: reference, sessionId: { $exists: true } });
    const providerAccount = accountReference(row.storeId);
    if (!attempt || attempt.providerAccount !== providerAccount) throw new UnauthorizedException('No matching SSLCOMMERZ sandbox attempt.');
    const url = new URL('/validator/api/validationserverAPI.php', sandboxOrigin);
    url.search = new URLSearchParams({ val_id: validationId, store_id: row.storeId, store_passwd: this.password(row), format: 'json' }).toString();
    const verified = await this.gateway(url);
    const bankReference = typeof verified.bank_tran_id === 'string' ? verified.bank_tran_id : '';
    if (!['VALID', 'VALIDATED'].includes(String(verified.status)) || verified.tran_id !== reference ||
      verified.val_id !== validationId || verified.currency !== 'BDT' ||
      (verified.currency_type !== undefined && verified.currency_type !== 'BDT') ||
      minorUnits(verified.amount) !== attempt.amountMinor || !gatewayId.test(bankReference)) {
      throw new UnauthorizedException('SSLCOMMERZ could not verify the expected BDT transaction.');
    }
    const order = await this.db.collection('orders').findOne({ reference, marketCode: 'BD', currency: 'BDT', sandbox: true,
      'payment.provider': sslcommerzTest, 'payment.merchantAccountId': providerAccount }, { projection: { _id: 1 } });
    if (!order) throw new UnauthorizedException('No matching Bangladesh sandbox order.');
    if (String(verified.risk_level) !== '0') {
      await this.db.collection('orders').updateOne({ _id: order._id, paymentStatus: { $ne: 'paid' } }, {
        $set: { paymentReviewRequired: true, updatedAt: new Date() },
      });
      return { ignored: true };
    }
    await this.credentials().updateOne({ _id: 'test', version: row.version }, { $set: { verifiedAt: new Date() } });
    return {
      eventId: 'bd-test:' + bankReference, providerReference: reference, orderReference: reference,
      merchantAccountId: providerAccount, amountMinor: attempt.amountMinor, currency: 'BDT', status: 'paid', transactionId: bankReference,
    };
  }

  private refundUrl(row: Credentials, params: Record<string, string>) {
    const url = new URL('/validator/api/merchantTransIDvalidationAPI.php', sandboxOrigin);
    url.search = new URLSearchParams({ ...params, store_id: row.storeId, store_passwd: this.password(row), v: '1', format: 'json' }).toString();
    return url;
  }

  private refundDetails(row: Credentials, refund: RefundRequest) {
    const merchantAccountId = accountReference(row.storeId);
    if (merchantAccountId !== refund.merchantAccountId || !gatewayId.test(refund.transactionId ?? '') ||
      !referencePattern.test(refund.orderReference) || refund.orderReference !== refund.providerReference ||
      refund.currency !== 'BDT' || !Number.isSafeInteger(refund.amountMinor) || refund.amountMinor < 1 || !/^[a-f0-9]{24}$/i.test(refund.caseId)) {
      throw new BadRequestException('The refund does not match an eligible Bangladesh sandbox payment.');
    }
    return { _id: refund.caseId, merchantAccountId, transactionId: refund.transactionId!, orderReference: refund.orderReference, amountMinor: refund.amountMinor };
  }

  async submitTestRefund(refund: RefundRequest) {
    const row = await this.testCredentials();
    const details = this.refundDetails(row, refund);
    try { await this.refunds().insertOne({ ...details, createdAt: new Date() }); }
    catch (error) {
      if (!duplicateKey(error)) throw error;
      const saved = await this.refunds().findOne(details);
      if (saved?.providerRefundReference) return { providerRefundReference: saved.providerRefundReference, status: 'pending' as const };
      throw new ConflictException('A refund request is already recorded. Verify its outcome in the SSLCOMMERZ sandbox before taking further action.');
    }
    const reply = await this.gateway(this.refundUrl(row, {
      bank_tran_id: details.transactionId, refund_trans_id: refund.caseId, refe_id: refund.caseId,
      refund_amount: (refund.amountMinor / 100).toFixed(2), refund_remarks: 'Approved SHENERIO sandbox return',
    }));
    const providerRefundReference = typeof reply.refund_ref_id === 'string' ? reply.refund_ref_id : '';
    if (reply.APIConnect !== 'DONE' || reply.bank_tran_id !== details.transactionId ||
      (reply.trans_id ?? reply.tran_id) !== details.orderReference || !gatewayId.test(providerRefundReference)) {
      throw new BadGatewayException('Refund acceptance could not be verified in the SSLCOMMERZ sandbox.');
    }
    await this.refunds().updateOne(details, { $set: { providerRefundReference } });
    return { providerRefundReference, status: 'pending' as const };
  }

  async verifyTestRefund(refund: RefundRequest & { providerRefundReference: string }) {
    const row = await this.testCredentials();
    const details = this.refundDetails(row, refund);
    const saved = await this.refunds().findOne({ ...details, providerRefundReference: refund.providerRefundReference });
    if (!saved) throw new BadRequestException('The refund reference has no matching submitted amount.');
    const reply = await this.gateway(this.refundUrl(row, { refund_ref_id: refund.providerRefundReference }));
    if (reply.APIConnect !== 'DONE' || reply.bank_tran_id !== details.transactionId || reply.tran_id !== details.orderReference ||
      reply.refund_ref_id !== refund.providerRefundReference || !['refunded', 'processing', 'cancelled'].includes(String(reply.status))) {
      throw new BadGatewayException('SSLCOMMERZ could not verify the recorded refund.');
    }
    const status = reply.status === 'refunded' ? 'refunded' : reply.status === 'cancelled' ? 'refund_failed' : 'refund_pending';
    return {
      status, eventId: 'refund:' + refund.providerRefundReference + ':' + status,
      merchantAccountId: details.merchantAccountId, orderReference: details.orderReference, providerReference: refund.providerReference,
      caseId: refund.caseId, amountMinor: details.amountMinor, currency: 'BDT' as const, providerRefundReference: refund.providerRefundReference,
    } as const;
  }

  testProvider(): HostedCardPaymentProvider {
    return {
      id: sslcommerzTest, market: 'BD', sandbox: true, redirectOrigins: [sandboxOrigin], requiresSignature: false,
      createHostedSession: order => this.openTestSession(order),
      verifyPaymentEvent: body => this.verifyTestNotification(body),
      requestRefund: refund => this.submitTestRefund(refund),
      verifyRefund: refund => this.verifyTestRefund(refund),
    };
  }

  returnUrl() {
    const origin = configuredOrigin(process.env.FRONTEND_ORIGIN);
    if (!this.allowed('test') || !origin) throw new ForbiddenException('Sandbox checkout is unavailable.');
    return origin + '/#/checkout?stripe=return';
  }
}
