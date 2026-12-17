// Cloudflare Pages Function: same-origin gateway from https://<site>/api/v1/* to the NestJS API.
//
// Without this function, Cloudflare Pages' single-page-application fallback answers every
// unknown path, including /api/v1/health, with index.html. This function owns /api/* so API
// requests always reach the real backend or fail with an honest JSON error.
//
// Pages environment variables (set in the Cloudflare dashboard or with wrangler, never in Git):
//   API_ORIGIN         HTTPS origin of the hosted NestJS API, for example https://api-host.example
//   EDGE_PROXY_SECRET  Shared secret (secret type) that the API uses to recognise this gateway.

interface Env {
  API_ORIGIN?: string;
  EDGE_PROXY_SECRET?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

const EDGE_HEADER = 'x-shenerio-edge';
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host'];

const json = (status: number, message: string) =>
  new Response(JSON.stringify({ statusCode: status, message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

function apiOrigin(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export async function onRequest({ request, env }: PagesContext): Promise<Response> {
  const incoming = new URL(request.url);
  if (!incoming.pathname.startsWith('/api/v1/') && incoming.pathname !== '/api/v1') return json(404, 'Not found.');

  const origin = apiOrigin(env.API_ORIGIN);
  if (!origin || !env.EDGE_PROXY_SECRET) return json(503, 'The store service is not connected yet.');

  const target = new URL(incoming.pathname + incoming.search, origin);
  const headers = new Headers(request.headers);
  for (const name of HOP_BY_HOP) headers.delete(name);
  // Never trust a client-supplied gateway header; only this function sets it.
  headers.delete(EDGE_HEADER);
  headers.set(EDGE_HEADER, env.EDGE_PROXY_SECRET);
  headers.delete('x-shenerio-client-ip');
  // Site-access (Basic) credentials belong to the gateway, never to the API.
  if (/^basic\s/i.test(headers.get('authorization') ?? '')) headers.delete('authorization');
  headers.set('x-forwarded-host', incoming.host);
  headers.set('x-forwarded-proto', 'https');
  const clientIp = request.headers.get('cf-connecting-ip');
  if (clientIp) headers.set('x-shenerio-client-ip', clientIp);

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    });
  } catch {
    return json(502, 'The store service could not be reached. Please try again shortly.');
  }

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete(EDGE_HEADER);
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
}
