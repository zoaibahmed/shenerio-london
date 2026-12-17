import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import { edgeGatewayConfigured } from '../hosted-test';

export const edgeHeader = 'x-shenerio-edge';
export const edgeClientIpHeader = 'x-shenerio-client-ip';

/** True when the request carries the shared secret set only by the Cloudflare Pages API gateway. */
export function edgeGatewayRequest(request: Pick<Request, 'headers'>) {
  if (!edgeGatewayConfigured()) return false;
  const supplied = request.headers[edgeHeader];
  if (typeof supplied !== 'string') return false;
  const expected = Buffer.from(process.env.EDGE_PROXY_SECRET!);
  const actual = Buffer.from(supplied);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Accept a gateway request: remove the secret so it never reaches handlers or logs, mark the
 * request as having arrived over the gateway's HTTPS connection, and use the visitor's address
 * (provided by the gateway) for rate limiting instead of Cloudflare's shared egress address.
 */
export function acceptEdgeGatewayRequest(request: Request) {
  delete request.headers[edgeHeader];
  const clientIp = request.headers[edgeClientIpHeader];
  delete request.headers[edgeClientIpHeader];
  (request as Request & { shenerioEdge?: boolean }).shenerioEdge = true;
  if (typeof clientIp === 'string' && isIP(clientIp)) Object.defineProperty(request, 'ip', { value: clientIp, configurable: true });
}

export function arrivedThroughEdge(request: unknown) {
  return (request as { shenerioEdge?: boolean } | undefined)?.shenerioEdge === true;
}
