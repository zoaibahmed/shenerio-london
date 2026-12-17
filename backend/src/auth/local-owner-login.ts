export const developmentOwnerEmail = 'development-owner@shenerio.invalid';

export type LocalRequest = {
  socket?: { localAddress?: string; remoteAddress?: string };
  headers?: Record<string, unknown>;
};

export function localOwnerLoginEnabled() {
  return process.env.NODE_ENV === 'development' && process.env.LOCAL_OWNER_PASSWORD_LOGIN === 'true';
}

export function isLocalOwnerRequest(request?: LocalRequest) {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
  const { socket, headers } = request ?? {};
  const host = headers?.host;
  if (!localOwnerLoginEnabled() || !local.includes(socket?.localAddress ?? '') || !local.includes(socket?.remoteAddress ?? '')) return false;
  if (Object.keys(headers ?? {}).some(name => name === 'forwarded' || name.startsWith('x-forwarded-') || name === 'x-real-ip')) return false;
  return typeof host === 'string' && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
}
