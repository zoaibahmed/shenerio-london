import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, CreditCard, LockKeyhole } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { AdminNotice, AdminSkeleton } from '@/components/admin/AdminUI';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import PasswordField from '@/components/PasswordField';
import { OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';
import { api, apiBase } from '@/lib/api';
import { hasRecentVerification } from '@/lib/recentVerification';
import './AdminStripeSettings.css';

type Mode = 'test' | 'live';
type StripeStatus = {
  mode: Mode; storageReady: boolean; allowed: boolean; saved: boolean; publishableSaved: boolean;
  accountBound:boolean; canReplaceAccount:boolean;
  revokedAt?: string; recoveryNeeded: boolean; enabledByOwner: boolean; checkoutEnabled: boolean; testCheckoutReady: boolean; testCheckoutEnvironmentReady: boolean; canEnable: boolean; signingSecretSaved:boolean;
  webhookVerifiedAt?: string; webhookUrl?: string; delivery: 'https' | 'cli' | 'unconfigured';
  account?: { country: string | null; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted?: boolean;displayName?:string;
    gbpDefaultBank?:'present'|'missing'|'unavailable' };
  launchChecks?: Record<string, boolean>;
};
const launchLabels: Record<string, string> = {
  production: 'Use the authorised live environment.', merchant: 'Verify the UK Stripe account and its payment capabilities.',
  approvedMerchant: 'Approve the SHENERIO merchant account for Live payments.',
  signedUpdates: 'Receive a verified live notification from Stripe.', secureStorage: 'Configure secure key storage on the server.',
  payoutBank: 'Add the approved default GBP payout bank in Stripe.',
  publicWebsite: 'Configure the public store address.', publicEndpoint: 'Configure the public HTTPS notification endpoint.',
  rehearsal: 'Complete the approved Stripe test payment and refund rehearsal.', serverApproval: 'Record explicit owner approval for live payments.',
  storeReady: 'Complete approved delivery, company contacts, tax and store policies.',
  prices: 'Publish the approved UK prices.', stock: 'Receive and verify UK stock.', notifications: 'Confirm the order sender in the owner inbox and enable required emails.',
  releaseEvidence: 'Record the completed production release checks.',
  ownerApproval: 'Record owner approval in Store Readiness.',
};
const modeLabel = (mode: Mode) => mode === 'test' ? 'Test' : 'Live';
const secured = () => location.protocol === 'https:' && new URL(apiBase, location.origin).protocol === 'https:';
const localHost = () => ['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&['localhost','127.0.0.1','[::1]'].includes(new URL(apiBase,location.origin).hostname);
const liveSetupMessage = 'Live credentials can only be configured on the authorised production environment. Use Test Mode here.';

export default function AdminStripeSettings({ openActivity }: { openActivity: () => void }) {
  const [mode, setMode] = useState<Mode>(() => localHost() ? 'test' : 'live');
  const [status, setStatus] = useState<StripeStatus>();
  const [panel, setPanel] = useState<'keys' | 'replace' | 'enable' | 'pause'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [fieldError, setFieldError] = useState<{name:string;message:string}>();
  const [refresh, setRefresh] = useState(0);
  const configureButton = useRef<HTMLButtonElement>(null);
  const stripeHeading = useRef<HTMLHeadingElement>(null);
  const keyForm=useRef<HTMLFormElement>(null);
  const endpoint = '/admin/stripe/' + mode;
  const current = status?.mode === mode ? status : undefined;
  const transportReady = secured() || mode==='test' && localHost();
  const canEnter = Boolean(current?.allowed && current.storageReady && transportReady);
  const blocker = current && (!current.allowed ? mode === 'live'
    ? liveSetupMessage : 'Stripe credentials cannot be saved in this review environment. Open a local development instance or the authorised Admin site.'
    : !current.storageReady ? 'Secure storage is unavailable. Set STRIPE_SETTINGS_ENCRYPTION_KEY to 32 random bytes encoded as 64 hexadecimal characters in the backend’s server secrets, then restart the backend.'
    : !transportReady ? 'Open this Admin page and its API over HTTPS to enter Stripe keys.'
  : current.recoveryNeeded ? 'The saved keys cannot be opened. Restore the server encryption key or update the Stripe keys.' : '');
  const connected=Boolean(current?.account&&!current.recoveryNeeded);
  const notificationsVerified=Boolean(current?.webhookVerifiedAt&&!current.recoveryNeeded);
  const connectionLabel=connected?'Verified with Stripe':current?.saved?'Keys saved · check connection':'Not connected';

  useEffect(() => {
    const request = new AbortController();
    void api<StripeStatus>(endpoint, 'GET', undefined, {}, request.signal)
      .then(value => { if (!request.signal.aborted) setStatus(value); })
      .catch(failure => { if (!request.signal.aborted) setError(failure.message); });
    return () => request.abort();
  }, [endpoint, refresh]);

  function select(next: Mode) {
    if(next===mode)return;
    const draft=keyForm.current&&new FormData(keyForm.current);
    if(draft&&['publishableKey','apiKey','signingSecret','password'].some(name=>Boolean(draft.get(name)))&&!window.confirm('Discard the unsaved Stripe keys?'))return;
    if(panel==='replace')setPanel('keys');
    setMode(next);
    setError('');
    setNotice('');
    setFieldError(undefined);
  }
  function configure(action:'keys'|'replace'='keys') {
    setError('');
    setNotice('');
    setVerificationRequired(!hasRecentVerification());
    setFieldError(undefined);
    setPanel(action);
  }
  async function perform(path: string, method: string, input: unknown, onSuccess: (result: StripeStatus) => void) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api<StripeStatus>(endpoint + path, method, input);
      setStatus(result);
      onSuccess(result);
    } catch (failure) {
      const reason = failure as Error & { code?: string };
      if (reason.code === 'STEP_UP_REQUIRED') {
        setVerificationRequired(true);
        setError('Your verification expired. Enter your current password to continue.');
      } else {
        setError(reason.message);
      }
      if (path === '/check') setRefresh(value => value + 1);
    } finally { setBusy(false); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEnter) return;
    const data = new FormData(event.currentTarget);
    const input = {
      publishableKey: String(data.get('publishableKey') ?? '').trim(),
      apiKey: String(data.get('apiKey') ?? '').trim(),
      signingSecret: String(data.get('signingSecret') ?? '').trim(),
      password: String(data.get('password') ?? ''),
    };
    const invalid = [
      { name: 'publishableKey', invalid: (input.publishableKey.match(/pk_(?:test|live)_/g)?.length ?? 0)>1, message: 'Paste the Stripe publishable key once.' },
      { name: 'publishableKey', invalid: input.publishableKey && !new RegExp('^pk_'+mode+'_[A-Za-z0-9_]{12,240}$').test(input.publishableKey), message: 'Enter a publishable key beginning with pk_'+mode+'_ or leave it blank.' },
      { name: 'apiKey', invalid: (input.apiKey.match(/(?:sk|rk)_(?:test|live)_/g)?.length ?? 0)>1, message: 'Paste the Stripe secret key once.' },
      { name: 'apiKey', invalid: !new RegExp('^(sk|rk)_'+mode+'_[A-Za-z0-9_]{12,240}$').test(input.apiKey), message: 'Enter a secret key beginning with sk_'+mode+'_ or rk_'+mode+'_.' },
      { name: 'signingSecret', invalid: (input.signingSecret.match(/whsec_/g)?.length ?? 0)>1, message: 'Paste the webhook signing secret once.' },
      { name: 'signingSecret', invalid: !/^whsec_[A-Za-z0-9_]{12,240}$/.test(input.signingSecret), message: 'Enter the signing secret beginning with whsec_ from this mode’s Stripe webhook.' },
      { name: 'password', invalid: verificationRequired && !input.password, message: 'Enter your current owner password to save the keys.' },
    ].find(field => field.invalid);
    if (invalid) {
      setFieldError(invalid);
      event.currentTarget.querySelector<HTMLInputElement>('[name="'+invalid.name+'"]')?.focus();
      return;
    }
    setFieldError(undefined);
    void perform(panel==='replace'?'/replace-account':'', 'POST', { ...input, publishableKey: input.publishableKey || undefined, password: input.password || undefined }, () => {
      setPanel(undefined);
      setNotice(panel==='replace'?'The new Test account is verified. Connect its payment notifications next.':'Keys saved securely. Check the connection next.');
    });
  }
  function toggle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = panel;
    if (action !== 'enable' && action !== 'pause') return;
    void perform('/connection', 'POST', { action, password: new FormData(event.currentTarget).get('password') }, () => {
      setPanel(undefined);
      setNotice(action === 'enable' ? 'Card payments enabled.' : 'New card payments paused. Existing orders can still receive payment updates.');
    });
  }
  const modes = <div className="stripe-mode-switch" role="group" aria-label="Stripe mode">
    {(['test', 'live'] as const).map(item => <button className="adm-button" key={item} type="button" disabled={busy} aria-pressed={mode === item} onClick={() => select(item)}>{modeLabel(item)}</button>)}
  </div>;
  const launchBlockers = Object.entries(current?.launchChecks ?? {}).filter(([, ready]) => !ready).map(([key]) => launchLabels[key]).filter(Boolean);

  return <section className="market-card stripe-settings stripe-simple" aria-labelledby="stripe-settings-title">
    <header className="stripe-simple-heading">
      <span className="stripe-simple-icon"><CreditCard size={21} aria-hidden="true" /></span>
      <div><h2 id="stripe-settings-title" tabIndex={-1} ref={stripeHeading}>Stripe Card Payments</h2><p>United Kingdom · GBP</p></div>
      {modes}
    </header>
    {!panel && error && <AdminNotice error>{error}</AdminNotice>}
    {!panel && notice && <AdminNotice>{notice}</AdminNotice>}
    {current ? <>
      <p className="stripe-mode-hint">{mode==='test'?'Rehearse checkout without real charges.':'Accept customer card payments after approval.'}</p>
      <dl className="stripe-simple-facts">
        <div><dt>Connection</dt><dd data-ready={connected}>{connectionLabel}</dd>{current.account?.displayName&&<small>{current.account.displayName}</small>}</div>
        {mode==='live'&&current.account&&<div><dt>GBP payout bank</dt><dd>{current.account.gbpDefaultBank==='present'?'Default bank configured':
          current.account.gbpDefaultBank==='missing'?'No usable default bank returned':'Confirm in Stripe Dashboard'}</dd></div>}
        <div><dt>Payment notifications</dt><dd data-ready={notificationsVerified}>{notificationsVerified?'Verified':'Needs setup'}</dd></div>
        <div><dt>{mode==='test'?'Test checkout':'Live payments'}</dt><dd data-ready={mode==='test'?current.testCheckoutReady:current.checkoutEnabled}>{mode==='test'?(current.testCheckoutReady?'Ready':'Unavailable'):(current.checkoutEnabled?'Enabled':current.canEnable?'Ready for approval':'Unavailable')}</dd></div>
      </dl>
      <div className="stripe-simple-status" role="status">
        <strong>{mode === 'test' ? current.testCheckoutReady ? 'Stripe test checkout ready' : 'Test checkout unavailable'
          : current.checkoutEnabled ? 'Live payments enabled' : current.canEnable ? 'Ready for owner approval' : 'Live payments unavailable'}</strong>
        <p>{blocker || (mode === 'test'
          ? current.testCheckoutReady ? 'Test payments use Stripe’s hosted page in the isolated UK store.'
            : !current.testCheckoutEnvironmentReady ? 'You can save and check Test keys here. To run test orders, use the isolated UK store with Stripe test checkout enabled.'
            : 'Save test keys, verify the account and receive a signed test notification.'
          : current.canEnable ? 'Enable card payments when the store is ready to accept orders.' : launchBlockers[0] || 'Verify your Stripe connection and payment notifications before enabling checkout.')}</p>
      </div>
      <div className="country-row-actions stripe-simple-actions">
        <button ref={configureButton} type="button" className="adm-button-primary" onClick={()=>configure()} disabled={busy}>{current.saved ? 'Update Stripe keys' : 'Configure Stripe'}</button>
        <button type="button" className="adm-button" disabled={busy || !canEnter || !current.saved || current.recoveryNeeded}
          onClick={() => void perform('/check', 'POST', undefined, () => setNotice('Stripe account checked.'))}>Check Connection</button>
        <button type="button" className="adm-button" disabled={busy}
          onClick={() => void perform('', 'GET', undefined, result => setNotice(result.webhookVerifiedAt && !result.recoveryNeeded ? 'Stripe payment notifications are verified.' : 'Waiting for a signed notification from Stripe.'))}>Verify Payment Notifications</button>
        {mode === 'live' && (current.enabledByOwner || current.canEnable) && <button type="button" className="adm-button"
          onClick={() => { setError(''); setPanel(current.enabledByOwner ? 'pause' : 'enable'); }} disabled={busy}>
          {current.enabledByOwner ? 'Disable Payments' : 'Enable Payments'}
        </button>}
      </div>
      <div className="stripe-simple-links">
        <button type="button" className="adm-text-button" onClick={openActivity}>View Payment Transactions <ArrowUpRight size={14} /></button>
        <details>
          <summary>Advanced Setup</summary>
          {current.webhookUrl ? <p>Stripe notification endpoint <code>{current.webhookUrl}</code></p>
            : <p>{current.delivery === 'cli' ? 'For local testing, forward Stripe test events to this app using the Stripe CLI.' : 'Configure the public HTTPS endpoint on the authorised server.'}</p>}
          {launchBlockers.length > 0 && <ul>{launchBlockers.map(item => <li key={item}>{item}</li>)}</ul>}
          {mode==='test'&&current.accountBound&&<div className="stripe-replacement">
            <p>Move future Test payments to a different Stripe account. Earlier payments keep their original merchant and references.</p>
            {current.canReplaceAccount&&canEnter?<button className="adm-button" type="button" onClick={()=>configure('replace')}>Replace Test account</button>:
              <small>Pause Stripe Test checkout and finish open payments or refunds before changing accounts.</small>}
          </div>}
        </details>
      </div>
    </> : error ? <button type="button" className="adm-button" onClick={() => { setError(''); setRefresh(value => value + 1); }}>Retry</button> : <AdminSkeleton label="Loading Stripe status" />}
    {(panel === 'keys'||panel==='replace') && <CountryRecordDrawer title={panel==='replace'?'Replace Test account':'Configure Stripe'} description="United Kingdom · GBP" busy={busy} close={() => { setPanel(undefined); setError(''); }} guardChanges
      className="stripe-setup-drawer" focusAfterClose={() => configureButton.current ?? stripeHeading.current}>
      {modes}
      <section className="stripe-form-section" aria-labelledby="stripe-connect-heading"><h3 id="stripe-connect-heading"><span>1</span> Connect Stripe</h3><p>{connectionLabel}{connected&&current?.account?.displayName?' · '+current.account.displayName:''}</p></section>
      {!canEnter&&current&&<div className="stripe-setup-block"><strong>{mode==='live'?'Live setup unavailable here':'Stripe setup unavailable'}</strong><p>{blocker}</p>
        {mode==='live'&&<button type="button" className="adm-button-primary" onClick={()=>select('test')}>Use Test Mode</button>}
      </div>}
      {error && <AdminNotice error>{error}</AdminNotice>}
      {canEnter&&current ? <form ref={keyForm} className="market-form stripe-key-form" autoComplete="off" noValidate onSubmit={save} onInput={()=>setFieldError(undefined)}>
        <fieldset key={mode} disabled={busy}>
          <legend className="stripe-step-heading"><span>2</span> Enter payment keys</legend>
          {panel==='replace'&&<p>Use keys and a notification signing secret from the new UK Test account. Older payments and refunds stay with the previous merchant.</p>}
          <label>{modeLabel(mode)} Publishable Key <small>Optional for hosted Checkout</small>
            <input name="publishableKey" placeholder={'pk_' + mode + '_…'} autoComplete="off" spellCheck={false} maxLength={250} aria-invalid={fieldError?.name==='publishableKey'} aria-describedby={fieldError?.name==='publishableKey'?'stripe-publishable-error':undefined} />
            {fieldError?.name==='publishableKey'&&<span className="account-field-error" id="stripe-publishable-error" role="alert">{fieldError.message}</span>}
          </label>
          <PasswordField name="apiKey" label={modeLabel(mode) + ' Secret Key'} visibilityLabel="Stripe secret key" placeholder={'sk_' + mode + '_…'} maxLength={250} autoComplete="off" required
            help="Use the secret key for the selected mode." error={fieldError?.name==='apiKey'?fieldError.message:undefined} />
          <PasswordField name="signingSecret" label={modeLabel(mode) + ' Webhook Signing Secret'} visibilityLabel="webhook signing secret" placeholder="whsec_…" maxLength={250} autoComplete="off" required
            help="Copy this from the Stripe endpoint or CLI listener sending events to this store." error={fieldError?.name==='signingSecret'?fieldError.message:undefined} />
          {verificationRequired && <OwnerPasswordField name="password" label="Current owner password" />}
          {fieldError?.name==='password'&&<p className="account-field-error" role="alert">{fieldError.message}</p>}
        </fieldset>
        <section className="stripe-form-section" aria-labelledby="stripe-verify-heading"><h3 id="stripe-verify-heading"><span>3</span> Verify connection</h3>
          <p>{panel==='replace'?'We’ll verify the new Test account before saving. Then verify its payment notifications.':'After saving, check the connection and verify payment notifications on Payment Setup.'}</p>
        </section>
        <div className="country-row-actions">
          <Dialog.Close asChild><button type="button" className="adm-button" disabled={busy}>Cancel</button></Dialog.Close>
          <button type="submit" className="adm-button-primary" disabled={busy}><LockKeyhole size={15} aria-hidden="true" />{busy?'Saving…':panel==='replace'?'Verify and Replace Test Account':'Save Keys Securely'}</button>
        </div>
      </form> : !current&&!error&&<AdminSkeleton label="Loading selected mode" />}
    </CountryRecordDrawer>}
    {(panel === 'enable' || panel === 'pause') && <CountryRecordDrawer title={panel === 'enable' ? 'Enable live card payments' : 'Disable new card payments'}
      description="United Kingdom · GBP" busy={busy} close={() => { setPanel(undefined); setError(''); }}>
      <p>{panel === 'enable' ? 'Eligible UK customers will be able to pay by card.' : 'Existing orders will continue receiving Stripe updates.'}</p>
      {error && <AdminNotice error>{error}</AdminNotice>}
      <form className="market-form" autoComplete="off" onSubmit={toggle}>
        <OwnerPasswordField name="password" label="Current owner password" />
        <button className="adm-button-primary" disabled={busy}>{busy ? 'Saving…' : 'Confirm change'}</button>
      </form>
    </CountryRecordDrawer>}
  </section>;
}

