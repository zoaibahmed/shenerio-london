import { isIP } from 'node:net';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Environment = Record<string, string | undefined>;

function publicOrigin(value:string|undefined) {
  if(!value)return undefined;
  try {
    const url=new URL(value);
    if(value.replace(/\/$/,'')!==url.origin||url.protocol!=='https:'||!url.hostname.includes('.')||isIP(url.hostname)||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/.test(url.hostname))return undefined;
    return url.origin;
  } catch { return undefined; }
}

export function assertProductionConfiguration(env:Environment) {
  if(env.NODE_ENV!=='production')return;
  const origin=publicOrigin(env.FRONTEND_ORIGIN);
  if(!origin||[env.API_PUBLIC_URL,env.STOREFRONT_URL,env.STRIPE_STOREFRONT_URL].some(value=>publicOrigin(value)!==origin))
    throw new Error('Production requires matching public HTTPS storefront and API origins.');
  if(env.SHENERIO_COOKIE_SESSIONS!=='true'||env.STRIPE_LOOPBACK_HTTPS_PROXY!=='true')
    throw new Error('Production requires protected cookie sessions and the loopback HTTPS proxy.');
  if(['QA_DATASET','ENABLE_SANDBOX_CHECKOUT','STRIPE_TEST_CHECKOUT_ENABLED','LOCAL_OWNER_PASSWORD_LOGIN','SHENERIO_CLIENT_REVIEW','ORDER_MAIL_TEST_CAPTURE']
    .some(key=>env[key]==='true')||env.OTP_MAIL_TRANSPORT!=='smtp')
    throw new Error('Production cannot run with local testing features enabled.');
  if(env.SHENERIO_DATABASE_NAME!=='shenerio_production'||!/^mongodb\+srv:\/\//.test(env.MONGODB_URI??''))
    throw new Error('Production requires the dedicated Atlas database shenerio_production.');
  let uri: URL;
  try { uri=new URL(env.MONGODB_URI!); }
  catch { throw new Error('Invalid production Atlas connection configuration.'); }
  const unsafeTLS=[...uri.searchParams].some(([key,value])=>{
    const option=key.toLowerCase(), setting=value.toLowerCase();
    return (option==='tls'||option==='ssl')&&setting==='false'||
      ['tlsinsecure','tlsallowinvalidcertificates','tlsallowinvalidhostnames'].includes(option)&&setting==='true';
  });
  if(uri.pathname!=='/shenerio_production'||unsafeTLS)
    throw new Error('Use the production Atlas database with certificate and hostname verification enabled.');
  const secrets=[env.JWT_SECRET,env.OTP_SECRET,env.GUEST_ORDER_SECRET,env.STRIPE_SETTINGS_ENCRYPTION_KEY];
  if(secrets.some(value=>!value||value.length<32)||new Set(secrets).size!==secrets.length||!/^[a-f0-9]{64}$/i.test(env.STRIPE_SETTINGS_ENCRYPTION_KEY??''))
    throw new Error('Set distinct production authentication, order tracking and Stripe encryption secrets.');
  if(!/^[a-z0-9][a-z0-9._-]{5,79}$/i.test(env.SHENERIO_RELEASE_ID??''))
    throw new Error('Set SHENERIO_RELEASE_ID to the immutable release identifier.');
}

export function assertProductionRelease(env:Environment, releaseFile=resolve(__dirname,'../../RELEASE_ID')) {
  if(env.NODE_ENV!=='production')return;
  let release: string;
  try { release=readFileSync(releaseFile,'utf8').trim(); }
  catch { throw new Error('Production requires a versioned release artifact.'); }
  if(!release||release!==env.SHENERIO_RELEASE_ID)
    throw new Error('The production release identifier must match the deployed artifact.');
}
