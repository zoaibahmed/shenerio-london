import { useEffect, useState, type FormEvent } from 'react';
import { AdminNotice, AdminSkeleton } from '@/components/admin/AdminUI';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import { OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';
import { api } from '@/lib/api';

type Mode = 'test' | 'live';
type Status = { allowed: boolean; saved: boolean; storageReady: boolean; sandboxCheckoutAvailable: boolean; verifiedAt?: string; ipnUrl?: string };

export default function AdminSslcommerzSettings() {
  const [mode, setMode] = useState<Mode>(() => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ? 'test' : 'live');
  const [status, setStatus] = useState<Status>();
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = '/admin/sslcommerz/' + mode;

  useEffect(() => {
    const abort = new AbortController();
    void api<Status>(endpoint, 'GET', undefined, {}, abort.signal).then(setStatus).catch(failure => {
      if (!abort.signal.aborted) setError(failure.message);
    });
    return () => abort.abort();
  }, [endpoint]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api<Status>(endpoint, 'POST', Object.fromEntries(new FormData(event.currentTarget)));
      setStatus(result);
      setIsOpen(false);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="market-card market-launch-card">
    <header><h2>SSLCOMMERZ</h2><p>Bangladesh · BDT</p></header>
    <div className="country-row-actions" role="group" aria-label="SSLCOMMERZ mode">
      {(['test', 'live'] as const).map(next => <button type="button" key={next}
        className={next === mode ? 'adm-button-primary' : 'adm-button'} aria-pressed={next === mode}
        onClick={() => { if (next !== mode) { setStatus(undefined); setError(''); setMode(next); } }}>
        {next === 'test' ? 'Sandbox' : 'Live'}
      </button>)}
    </div>
    {error && !isOpen && <AdminNotice error>{error}</AdminNotice>}
    {!status && !error && <AdminSkeleton label="Checking gateway settings"/>}
    {status && <>
      <p>{status.verifiedAt ? 'Sandbox notification validated with SSLCOMMERZ.' :
        status.saved ? 'Credentials saved. Gateway verification is pending.' : 'Credentials have not been saved.'}</p>
      <p>{mode === 'test'
        ? status.sandboxCheckoutAvailable ? 'Hosted checkout is available for isolated test orders.' : 'Use the isolated test store to rehearse hosted checkout.'
        : 'Live checkout awaits verified merchant onboarding, payment and refund tests, and owner approval.'}</p>
      {status.ipnUrl && <label className="market-form">Sandbox notification URL<input readOnly value={status.ipnUrl}/></label>}
      {status.allowed && status.storageReady && <button type="button" className="adm-button" onClick={() => { setError(''); setIsOpen(true); }}>
        {status.saved ? 'Update credentials' : 'Enter credentials'}
      </button>}
      {status.allowed && !status.storageReady && <AdminNotice>Configure the server encryption key before saving credentials.</AdminNotice>}
      {!status.allowed && mode === 'live' && <AdminNotice>Use the authorised HTTPS Admin site after the SHENERIO store ID is approved.</AdminNotice>}
    </>}
    {isOpen && <CountryRecordDrawer title={mode === 'test' ? 'SSLCOMMERZ Sandbox credentials' : 'SSLCOMMERZ Live credentials'}
      description="Bangladesh · Credentials are stored encrypted." busy={busy} close={() => setIsOpen(false)}>
      <form className="market-form" autoComplete="off" onSubmit={save}>
        {error && <AdminNotice error>{error}</AdminNotice>}
        <label>Store ID<input required name="storeId" maxLength={30} autoComplete="off" disabled={busy}/></label>
        <label>Store Password<input required name="storePassword" type="password" maxLength={120} autoComplete="new-password" disabled={busy}/></label>
        <OwnerPasswordField name="password" label="Current owner password" disabled={busy}/>
        <div className="country-row-actions"><button type="submit" className="adm-button-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save credentials'}
        </button></div>
      </form>
    </CountryRecordDrawer>}
  </section>;
}
