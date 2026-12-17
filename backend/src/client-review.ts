export const clientReviewDatabase = 'shenerio_client_review';

export function clientReviewEnabled() {
  return process.env.SHENERIO_CLIENT_REVIEW === 'true';
}

export function clientReviewMailAllowed() {
  return !clientReviewEnabled()||process.env.SHENERIO_CLIENT_REVIEW_MAIL_APPROVED==='true';
}

export function assertClientReviewConfiguration(env: Record<string, string>) {
  if (env.SHENERIO_CLIENT_REVIEW !== 'true') return;
  const uri = new URL(env.MONGODB_URI);
  if (env.NODE_ENV === 'production' || uri.protocol !== 'mongodb:' || uri.hostname !== '127.0.0.1'
      || uri.pathname !== '/' + clientReviewDatabase || uri.username || uri.password) {
    throw new Error('Client review requires the dedicated loopback review database.');
  }
  if (['QA_DATASET','ENABLE_SANDBOX_CHECKOUT','LOCAL_OWNER_PASSWORD_LOGIN','STRIPE_LIVE_CHECKOUT_APPROVED','STRIPE_LIVE_REFUNDS_APPROVED']
    .some(key => env[key] === 'true') || env.OTP_MAIL_TRANSPORT === 'isolated-test' || env.ORDER_MAIL_TEST_CAPTURE === 'true') {
    throw new Error('Client review cannot start with test identities, simulated payments or live payments enabled.');
  }
}
