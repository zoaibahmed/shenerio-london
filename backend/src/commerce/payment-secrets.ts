import { ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export type EncryptedPaymentSecret = { iv: string; tag: string; data: string };

export function paymentEncryptionKey() {
  const value = process.env.STRIPE_SETTINGS_ENCRYPTION_KEY ?? '';
  return /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, 'hex') : null;
}

export function encryptPaymentSecret(value: string, context: string): EncryptedPaymentSecret {
  const key = paymentEncryptionKey();
  if (!key) throw new ServiceUnavailableException('Set the server encryption key before saving payment credentials.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

export function decryptPaymentSecret(value: EncryptedPaymentSecret, context: string) {
  const key = paymentEncryptionKey();
  if (!key) throw new ServiceUnavailableException('Payment credentials are locked. Restore the server encryption key.');
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(value.iv, 'base64'));
    cipher.setAAD(Buffer.from(context));
    cipher.setAuthTag(Buffer.from(value.tag, 'base64'));
    return Buffer.concat([cipher.update(Buffer.from(value.data, 'base64')), cipher.final()]).toString('utf8');
  } catch {
    throw new ServiceUnavailableException('Payment credentials are locked. Restore the server encryption key or save replacement credentials.');
  }
}
