import { isIP } from 'node:net';

// Hosted test environment: a protected online rehearsal store (Stripe Test Mode only) that runs on a
// public HTTPS origin, either on a VPS behind Caddy (loopback proxy) or behind the Cloudflare Pages gateway. It reuses the existing isolated review
// workspace, which was previously limited to a loopback database. Every condition below is required,
// so production and ordinary development behave exactly as before.

export const hostedTestDatabase = 'shenerio_staging';

type Environment = Record<string, string | undefined>;

export function publicHttpsOrigin(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (value.replace(/\/$/, '') !== url.origin || url.protocol !== 'https:' || !url.hostname.includes('.') || isIP(url.hostname) ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/.test(url.hostname)) return undefined;
    return url.origin;
  } catch { return undefined; }
}

export function hostedTestEnabled(env: Environment = process.env) {
  return env.SHENERIO_HOSTED_TEST === 'true';
}

export function edgeGatewayConfigured(env: Environment = process.env) {
  return typeof env.EDGE_PROXY_SECRET === 'string' && env.EDGE_PROXY_SECRET.length >= 32;
}

/** VPS layout: Caddy terminates HTTPS on the same machine and forwards to the API on 127.0.0.1. */
export function loopbackProxyConfigured(env: Environment = process.env) {
  return env.STRIPE_LOOPBACK_HTTPS_PROXY === 'true';
}

/** The hosted test store is reachable only through a trusted front: the Cloudflare gateway or a local HTTPS proxy. */
function trustedFront(env: Environment) {
  return edgeGatewayConfigured(env) || loopbackProxyConfigured(env);
}

/** The single public origin shared by the storefront, API gateway and Stripe return URLs. */
export function hostedTestOrigin(env: Environment = process.env) {
  if (!hostedTestEnabled(env)) return undefined;
  const origin = publicHttpsOrigin(env.FRONTEND_ORIGIN);
  if (!origin || [env.API_PUBLIC_URL, env.STOREFRONT_URL].some(value => publicHttpsOrigin(value) !== origin)) return undefined;
  return origin;
}

/** True only for the fully configured hosted test store. Used by the isolated-workspace gate. */
export function hostedTestWorkspace(env: Environment = process.env) {
  return hostedTestEnabled(env) && env.NODE_ENV !== 'production' && env.SHENERIO_CLIENT_REVIEW !== 'true' &&
    env.ENABLE_SANDBOX_CHECKOUT === 'true' && env.QA_DATASET === 'true' &&
    env.SHENERIO_DATABASE_NAME === hostedTestDatabase && trustedFront(env) && Boolean(hostedTestOrigin(env)) &&
    env.STRIPE_LIVE_CHECKOUT_APPROVED !== 'true' && env.STRIPE_LIVE_REFUNDS_APPROVED !== 'true';
}

/** Refuse to start a hosted test store that is not fully isolated from production and live payments. */
export function assertHostedTestConfiguration(env: Environment) {
  if (!hostedTestEnabled(env)) return;
  if (env.NODE_ENV === 'production' || env.SHENERIO_CLIENT_REVIEW === 'true')
    throw new Error('The hosted test store cannot run in production or client-review mode.');
  if (env.SHENERIO_DATABASE_NAME !== hostedTestDatabase || !/^mongodb\+srv:\/\//.test(env.MONGODB_URI ?? ''))
    throw new Error('The hosted test store requires the dedicated Atlas database ' + hostedTestDatabase + '.');
  const uri = new URL(env.MONGODB_URI!);
  if (uri.pathname !== '/' && uri.pathname !== '/' + hostedTestDatabase)
    throw new Error('The hosted test connection string must not name another database.');
  if (!trustedFront(env))
    throw new Error('The hosted test store requires STRIPE_LOOPBACK_HTTPS_PROXY=true (VPS with Caddy) or EDGE_PROXY_SECRET (Cloudflare gateway, at least 32 characters).');
  if (!hostedTestOrigin(env))
    throw new Error('The hosted test store requires matching public HTTPS FRONTEND_ORIGIN, API_PUBLIC_URL and STOREFRONT_URL.');
  if (env.SHENERIO_COOKIE_SESSIONS !== 'true')
    throw new Error('The hosted test store requires protected cookie sessions.');
  if (['LOCAL_OWNER_PASSWORD_LOGIN', 'STRIPE_LIVE_CHECKOUT_APPROVED', 'STRIPE_LIVE_REFUNDS_APPROVED', 'ORDER_MAIL_TEST_CAPTURE']
    .some(key => env[key] === 'true') || env.OTP_MAIL_TRANSPORT !== 'smtp')
    throw new Error('The hosted test store cannot enable local sign-in, live payments or captured email.');
  const secrets = [env.JWT_SECRET, env.OTP_SECRET, env.GUEST_ORDER_SECRET, env.STRIPE_SETTINGS_ENCRYPTION_KEY, ...(env.EDGE_PROXY_SECRET ? [env.EDGE_PROXY_SECRET] : [])];
  if (secrets.some(value => !value || value.length < 32) || new Set(secrets).size !== secrets.length || !/^[a-f0-9]{64}$/i.test(env.STRIPE_SETTINGS_ENCRYPTION_KEY ?? ''))
    throw new Error('Set distinct hosted test authentication, tracking, encryption and gateway secrets.');
}
