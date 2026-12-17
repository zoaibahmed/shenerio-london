// Cloudflare Pages middleware: protects the hosted test store with a site-access password.
//
// Set STAGING_ACCESS_PASSWORD (secret) and optionally STAGING_ACCESS_USER in the Pages project to
// require it. Leave STAGING_ACCESS_PASSWORD unset for an open public site. Stripe payment events and
// the status-only health check stay reachable; payment events are verified by Stripe's signature.

interface Env {
  STAGING_ACCESS_USER?: string;
  STAGING_ACCESS_PASSWORD?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}

const OPEN_PATHS = [/^\/api\/v1\/health$/, /^\/api\/v1\/payment-events\//];

async function digest(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

async function same(a: string, b: string) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i];
  return difference === 0;
}

export async function onRequest({ request, env, next }: PagesContext): Promise<Response> {
  const password = env.STAGING_ACCESS_PASSWORD;
  const path = new URL(request.url).pathname;
  let response: Response;
  if (!password || OPEN_PATHS.some(pattern => pattern.test(path))) {
    response = await next();
  } else {
    const user = env.STAGING_ACCESS_USER || 'shenerio';
    const header = request.headers.get('authorization') ?? '';
    let supplied = '';
    if (/^basic\s/i.test(header)) {
      try { supplied = atob(header.slice(6).trim()); } catch { supplied = ''; }
    }
    if (!(await same(supplied, user + ':' + password))) {
      return new Response('SHENERIO test store: access is restricted to authorised testers.', {
        status: 401,
        headers: {
          'www-authenticate': 'Basic realm="SHENERIO test store", charset="UTF-8"',
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'x-robots-tag': 'noindex, nofollow',
        },
      });
    }
    response = await next();
  }
  if (!password) return response;
  const marked = new Response(response.body, response);
  marked.headers.set('x-robots-tag', 'noindex, nofollow');
  return marked;
}
