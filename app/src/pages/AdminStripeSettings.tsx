import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, CreditCard, LockKeyhole } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { AdminNotice, AdminSkeleton } from '@/components/admin/AdminUI';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import PasswordField from '@/components/PasswordField';
import { OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';
import { api, apiBase } from '@/lib/api';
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
const liveSetupMessage = 'This is the test store. Live card payments are set up on the live store after launch.';

export default function AdminStripeSettings({ openActivity, testStore = false }: { openActivity: () => void; testStore?: boolean }) {
  const [mode, setMode] = useState<Mode>(() => localHost() || testStore ? 'test' : 'live');
  const [status, setStatus] = useState<StripeStatus>();
  const [panel, setPanel] = useState<'keys' | 'replace' | 'enable' | 'pause'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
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
      { name: 'password', invalid: !input.password, message: 'Enter your current password to save the keys.' },
    ].find(field => field.invalid);
    if (invalid) {
      setFieldError(invalid);
      event.currentTarget.querySelector<HTMLInputElement>('[name="'+invalid.name+'"]')?.focus();
      return;
    }
    setFieldError(undefined);
    void perform(panel==='replace'?'/replace-account':'', 'POST', { ...input, publishableKey: input.publishableKey || undefined, password: input.password || undefined }, () => {
      setPanel(undefined);
      setNotice(panel==='replace'?'The new test account is verified. Check payment updates next.':'Keys saved securely. Now press Check connection.');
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

  const liveOn = mode === 'live' && Boolean(current?.checkoutEnabled);
  const steps = current ? [
    { done: Boolean(current.saved && !current.recoveryNeeded), title: 'Connect your Stripe account',
      text: current.saved ? 'Your Stripe keys are saved securely.' : 'Copy your keys from Stripe → Developers → API keys and paste them here.',
      action: <button ref={configureButton} type="button" className={current.saved ? 'adm-button' : 'adm-button-primary'} onClick={() => configure()} disabled={busy}>{current.saved ? 'Change keys' : 'Add Stripe keys'}</button> },
    { done: connected, title: 'Check the connection',
      text: connected ? 'Stripe confirmed your account' + (current.account?.displayName ? ': ' + current.account.displayName : '') + '.' : 'We ask Stripe to confirm the account is yours and can take payments.',
      action: <button type="button" className={current.saved && !connected ? 'adm-button-primary' : 'adm-button'} disabled={busy || !canEnter || !current.saved || current.recoveryNeeded}
        onClick={() => void perform('/check', 'POST', undefined, () => setNotice('Stripe account checked.'))}>Check connection</button> },
    { done: notificationsVerified, title: 'Turn on payment updates from Stripe',
      text: notificationsVerified ? 'Stripe tells your store automatically when a payment or refund goes through.' : 'In Stripe → Developers → Webhooks, add the address below, then press Check.',
      extra: current.webhookUrl && !notificationsVerified ? <p className="stripe-step-code"><code>{current.webhookUrl}</code>
        <button type="button" className="adm-text-button" onClick={() => void navigator.clipboard?.writeText(current.webhookUrl ?? '').then(() => setNotice('Address copied.'))}>Copy</button></p> : undefined,
      action: <button type="button" className="adm-button" disabled={busy}
        onClick={() => void perform('', 'GET', undefined, result => setNotice(result.webhookVerifiedAt && !result.recoveryNeeded ? 'Stripe payment updates are working.' : 'Nothing received from Stripe yet. Check the address and events in Stripe, then try again.'))}>Check</button> },
    ...(mode === 'live' ? [{ done: launchBlockers.length === 0, title: 'Finish the launch checks',
      text: launchBlockers.length ? launchBlockers.length + ' thing' + (launchBlockers.length === 1 ? '' : 's') + ' left before card payments can be turned on.' : 'Everything needed for live payments is in place.',
      extra: launchBlockers.length ? <ul className="stripe-step-list">{launchBlockers.map(item => <li key={item}>{item}</li>)}</ul> : undefined, action: undefined }] : []),
  ] : [];

  return <section className="market-card stripe-settings stripe-simple" aria-labelledby="stripe-settings-title">
    <header className="stripe-simple-heading">
      <span className="stripe-simple-icon"><CreditCard size={21} aria-hidden="true" /></span>
      <div><h2 id="stripe-settings-title" tabIndex={-1} ref={stripeHeading}>Card payments</h2><p>United Kingdom · GBP · through Stripe</p></div>
      {testStore && modes}
    </header>
    {!panel && error && <AdminNotice error>{error}</AdminNotice>}
    {!panel && notice && <AdminNotice>{notice}</AdminNotice>}
    {current ? <>
      <div className={'stripe-power' + (mode === 'test' ? current.testCheckoutReady ? ' is-on' : '' : liveOn ? ' is-on' : '')} role="status">
        <div>
          <strong>{mode === 'test' ? (current.testCheckoutReady ? 'Test card payments are on' : 'Test card payments are off') : liveOn ? 'Card payments are ON' : 'Card payments are OFF'}</strong>
          <p>{blocker || (mode === 'test' ? 'Test mode: no real money is taken.'
            : liveOn ? 'Customers can pay by card at checkout. Money goes to your Stripe account.'
            : current.canEnable ? 'Everything is ready. Turn card payments on when you want to start selling.'
            : 'Finish the steps below, then turn card payments on.')}</p>
        </div>
        {mode === 'live' && (current.enabledByOwner || current.canEnable) && <button type="button" className={current.enabledByOwner ? 'adm-button' : 'adm-button-primary'}
          onClick={() => { setError(''); setPanel(current.enabledByOwner ? 'pause' : 'enable'); }} disabled={busy}>
          {current.enabledByOwner ? 'Turn off card payments' : 'Turn on card payments'}
        </button>}
      </div>
      <ol className="stripe-steps">{steps.map((step, index) => <li key={step.title} data-done={step.done}>
        <span className="stripe-step-number" aria-hidden="true">{step.done ? '✓' : index + 1}</span>
        <div><strong>{step.title}</strong><p>{step.text}</p>{step.extra}</div>
        {step.action}
      </li>)}</ol>
      <section className="stripe-accepted" aria-labelledby="stripe-accepted-title">
        <h3 id="stripe-accepted-title">Cards customers can use</h3>
        <ul><li>Visa</li><li>Mastercard</li><li>American Express</li><li>Apple Pay</li><li>Google Pay</li></ul>
        <p>Stripe shows the cards and wallets you have turned on in your Stripe account. To allow or block one, open Stripe → Settings → Payment methods.</p>
        <a className="adm-text-button" href="https://dashboard.stripe.com/settings/payment_methods" target="_blank" rel="noreferrer">Open Stripe payment methods <ArrowUpRight size={14} aria-hidden="true" /></a>
      </section>
      <div className="stripe-simple-links">
        <button type="button" className="adm-text-button" onClick={openActivity}>View payments and refunds <ArrowUpRight size={14} /></button>
        {mode==='test'&&current.accountBound&&testStore&&<details>
          <summary>Use a different Stripe test account</summary>
          <div className="stripe-replacement">
            <p>Future test payments will use the new account. Earlier payments keep their original account.</p>
            {current.canReplaceAccount&&canEnter?<button className="adm-button" type="button" onClick={()=>configure('replace')}>Replace test account</button>:
              <small>Pause test checkout and finish open payments or refunds before changing accounts.</small>}
          </div>
        </details>}
      </div>
    </> : error ? <button type="button" className="adm-button" onClick={() => { setError(''); setRefresh(value => value + 1); }}>Retry</button> : <AdminSkeleton label="Loading card payment status" />}
    {(panel === 'keys'||panel==='replace') && <CountryRecordDrawer title={panel==='replace'?'Replace Stripe test account':'Configure Stripe payments'} description={'Securely connect your payment account · United Kingdom · GBP'} busy={busy} close={() => { setPanel(undefined); setError(''); }} guardChanges
      className="stripe-setup-drawer" focusAfterClose={() => configureButton.current ?? stripeHeading.current}>
      {testStore && <div className="stripe-modal-modes">
        {modes}
        <p>{mode === 'test' ? 'Test mode: try payments without charging real money.' : 'Live mode: accept payments from real customers.'}</p>
      </div>}
      {!canEnter&&current&&<div className="stripe-setup-block"><strong>{mode==='live'?'Live setup is not available here':'Stripe setup is not available'}</strong><p>{blocker}</p>
        {mode==='live'&&testStore&&<button type="button" className="adm-button-primary" onClick={()=>select('test')}>Use test mode</button>}
      </div>}
      {error && <AdminNotice error>{error}</AdminNotice>}
      {canEnter&&current ? <form ref={keyForm} className="market-form stripe-key-form" autoComplete="off" noValidate onSubmit={save} onInput={()=>setFieldError(undefined)}>
        <fieldset key={mode} disabled={busy} className="stripe-modal-section">
          <legend><span>A</span> Stripe keys</legend>
          <p className="stripe-modal-help">In Stripe, open Developers → API keys{mode==='test'?' (with Test mode on)':''}. Copy both keys below.{current.saved?' Saved keys are never shown again — paste them only if you want to change them.':''}</p>
          {panel==='replace'&&<p className="stripe-modal-help">Use keys from the new test account. Older payments and refunds stay with the previous account.</p>}
          <label>Publishable key <small>starts with pk_{mode}_</small>
            <input name="publishableKey" placeholder={'pk_' + mode + '_…'} autoComplete="off" spellCheck={false} maxLength={250} aria-invalid={fieldError?.name==='publishableKey'} aria-describedby={fieldError?.name==='publishableKey'?'stripe-publishable-error':undefined} />
            {fieldError?.name==='publishableKey'&&<span className="account-field-error" id="stripe-publishable-error" role="alert">{fieldError.message}</span>}
          </label>
          <PasswordField name="apiKey" label="Secret key" visibilityLabel="Stripe secret key" placeholder={'sk_' + mode + '_…'} maxLength={250} autoComplete="off" required
            help={'Starts with sk_'+mode+'_ (or rk_'+mode+'_ for a restricted key). Keep it private.'} error={fieldError?.name==='apiKey'?fieldError.message:undefined} />
        </fieldset>
        <fieldset disabled={busy} className="stripe-modal-section">
          <legend><span>B</span> Payment updates from Stripe</legend>
          <p className="stripe-modal-help">Stripe uses this connection to tell SHENERIO when a payment succeeds, fails or is refunded. In Stripe, open Developers → Webhooks, add this address, then copy its signing secret below.</p>
          {current.webhookUrl && <div className="stripe-step-code"><code>{current.webhookUrl}</code>
            <button type="button" className="adm-button" onClick={() => void navigator.clipboard?.writeText(current.webhookUrl ?? '')}>Copy address</button></div>}
          <PasswordField name="signingSecret" label="Signing secret" visibilityLabel="webhook signing secret" placeholder="whsec_…" maxLength={250} autoComplete="off" required
            help="Starts with whsec_. Shown in Stripe after you add the address." error={fieldError?.name==='signingSecret'?fieldError.message:undefined} />
        </fieldset>
        <fieldset disabled={busy} className="stripe-modal-section">
          <legend><span>C</span> Confirm it’s you</legend>
          <OwnerPasswordField name="password" label="Your current password" />
          <p className="stripe-modal-help">Confirm your identity to save payment settings.</p>
          {fieldError?.name==='password'&&<p className="account-field-error" role="alert">{fieldError.message}</p>}
        </fieldset>
        <div className="stripe-modal-footer">
          <Dialog.Close asChild><button type="button" className="adm-button" disabled={busy}>Cancel</button></Dialog.Close>
          <button type="submit" className="adm-button-primary" disabled={busy}><LockKeyhole size={15} aria-hidden="true" />{busy?'Saving…':panel==='replace'?'Verify and replace account':'Save keys securely'}</button>
        </div>
      </form> : !current&&!error&&<AdminSkeleton label="Loading selected mode" />}
    </CountryRecordDrawer>}
    {(panel === 'enable' || panel === 'pause') && <CountryRecordDrawer title={panel === 'enable' ? 'Turn on card payments' : 'Turn off card payments'}
      description="United Kingdom · GBP" busy={busy} close={() => { setPanel(undefined); setError(''); }}>
      <p>{panel === 'enable' ? 'From now on, UK customers can pay by card and real money will be taken. Enter your password to confirm.' : 'Customers will not be able to pay by card until you turn it back on. Orders already paid are not affected.'}</p>
      {error && <AdminNotice error>{error}</AdminNotice>}
      <form className="market-form" autoComplete="off" onSubmit={toggle}>
        <OwnerPasswordField name="password" label="Current owner password" />
        <button className="adm-button-primary" disabled={busy}>{busy ? 'Saving…' : 'Confirm change'}</button>
      </form>
    </CountryRecordDrawer>}
  </section>;
}

