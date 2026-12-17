import type { NextFunction, Request, Response } from 'express';
import { acceptEdgeGatewayRequest, edgeGatewayRequest } from './edge-gateway';

const name='__Host-shenerio-session';
const options={path:'/',httpOnly:true,secure:true,sameSite:'lax' as const};

export const cookieSessions=()=>process.env.SHENERIO_COOKIE_SESSIONS==='true';
export const loopbackAddress=(value?:string)=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(value??'');

export function browserSessionMiddleware(request:Request,response:Response,next:NextFunction) {
  if(!cookieSessions()||!request.path.startsWith('/api/v1/'))return next();
  const edge=edgeGatewayRequest(request);
  if(edge)acceptEdgeGatewayRequest(request);
  // The status-only health check carries no account data and lets the host verify the service.
  else if(request.method==='GET'&&request.path==='/api/v1/health'){delete request.headers.authorization;return next();}
  else if(!request.secure||!loopbackAddress(request.socket.remoteAddress))
    return response.status(403).json({message:'Use the secure store address.'});
  const providerEvent=request.method==='POST'&&/^\/api\/v1\/payment-events\//.test(request.path);
  if(!providerEvent&&!['GET','HEAD','OPTIONS'].includes(request.method)&&request.get('origin')!==process.env.FRONTEND_ORIGIN?.replace(/\/$/,''))
    return response.status(403).json({message:'Open the store directly before changing this information.'});
  delete request.headers.authorization;
  if(!providerEvent) {
    const token=request.headers.cookie?.split(';').map(part=>part.trim()).find(part=>part.startsWith(name+'='))?.slice(name.length+1);
    if(token&&/^[a-zA-Z0-9._-]{32,512}$/.test(token)) {
      request.headers.authorization='Bearer '+token;
      response.setHeader('Cache-Control','private, no-store');
    }
  }
  next();
}

export function issueBrowserSession(response:Response,token:string,lifetimeSeconds:number) {
  response.cookie(name,token,{...options,maxAge:lifetimeSeconds*1000});
}

export function clearBrowserSession(response:Response) { response.clearCookie(name,options); }
