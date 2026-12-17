import { createHmac, timingSafeEqual } from 'node:crypto';

type GuestOrder = { _id?: unknown; reference?: unknown; guest?: unknown; guestAccessVersion?: unknown };

export function guestAccessCode(order: GuestOrder) {
  const secret = process.env.GUEST_ORDER_SECRET || process.env.JWT_SECRET;
  if (order.guest !== true || order.guestAccessVersion !== 1 || !secret || secret.length < 32) return undefined;
  return createHmac('sha256', secret).update(JSON.stringify(['shenerio-guest-order', 1, String(order._id), order.reference])).digest('base64url');
}

export function matchesGuestAccess(order: GuestOrder, code: string) {
  const expected = guestAccessCode(order);
  return expected !== undefined && /^[A-Za-z0-9_-]{43}$/.test(code) && timingSafeEqual(Buffer.from(expected), Buffer.from(code));
}
