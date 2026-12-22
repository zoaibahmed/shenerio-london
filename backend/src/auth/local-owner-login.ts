export const developmentOwnerEmail = 'development-owner@shenerio.invalid';

export type LocalRequest = {
  socket?: { localAddress?: string; remoteAddress?: string };
  headers?: Record<string, unknown>;
};

export function localOwnerLoginEnabled() {
  return process.env.NODE_ENV === 'development' && process.env.LOCAL_OWNER_PASSWORD_LOGIN === 'true';
}

// LOCAL_OWNER_EMAIL adds one more owner who may sign in without a code, on this computer only.
export function isLocalOwnerEmail(email: string) {
  return email === developmentOwnerEmail || localOwnerLoginEnabled() && email === process.env.LOCAL_OWNER_EMAIL?.trim().toLowerCase();
}

/** The one owner account the store owner chose to sign in on the live store without an emailed code. Remove the setting to require codes again. */
export function isPasswordOnlyOwner(user: { email?: unknown; role?: unknown }) {
  const chosen = process.env.OWNER_PASSWORD_ONLY_EMAIL?.trim().toLowerCase();
  return process.env.NODE_ENV === 'production' && Boolean(chosen) && user.email === chosen && user.role === 'SUPER_ADMIN';
}

export function isLocalOwnerRequest(request?: LocalRequest) {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
  const { socket, headers } = request ?? {};
  const host = headers?.host;
  if (!localOwnerLoginEnabled() || !local.includes(socket?.localAddress ?? '') || !local.includes(socket?.remoteAddress ?? '')) return false;
  if (Object.keys(headers ?? {}).some(name => name === 'forwarded' || name.startsWith('x-forwarded-') || name === 'x-real-ip')) return false;
  return typeof host === 'string' && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
}
