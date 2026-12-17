import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LockKeyhole } from 'lucide-react';
import { api } from '@/lib/api';
import { AdminNotice } from './AdminUI';
import { OwnerPasswordField } from './OwnerConfirmationFields';
import { setRecentVerification, verificationTimeRemaining } from '@/lib/recentVerification';

type Challenge = { challengeId:string; maskedEmail:string; resendAt:string };

export function SensitiveAccess({ children, title = 'Verify access', description = 'Confirm your identity to open this protected workspace for five minutes.' }: { children: ReactNode; title?: string; description?: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<Challenge>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const close = () => {
      window.clearTimeout(timer);
      pending.current?.abort();
      setOpen(false);
    };
    const update = () => {
      window.clearTimeout(timer);
      const remaining = verificationTimeRemaining();
      setOpen(remaining > 0);
      if (remaining > 0) timer = window.setTimeout(close, remaining);
    };
    function expire() {
      setChallenge(undefined);
      setRecentVerification();
      close();
    }
    window.addEventListener('shenerio:verified-access', update);
    window.addEventListener('shenerio:auth-expired', expire);
    window.addEventListener('shenerio:session', expire);
    update();
    return () => {
      pending.current?.abort();
      window.clearTimeout(timer);
      window.removeEventListener('shenerio:verified-access', update);
      window.removeEventListener('shenerio:auth-expired', expire);
      window.removeEventListener('shenerio:session', expire);
    };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const data = new FormData(event.currentTarget);
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError('');
    try {
      const response = challenge
        ? await api<{ sensitiveUntil:string }>('/auth/otp/verify','POST',{challengeId:challenge.challengeId,code:String(data.get('code')).trim()},{},controller.signal)
        : await api<{ sensitiveUntil:string } | Challenge>('/auth/verify-access','POST',{password:data.get('password')},{},controller.signal);
      if (controller.signal.aborted) return;
      if ('challengeId' in response) {setChallenge(response);return;}
      if (!controller.signal.aborted) {
        setChallenge(undefined);
        setRecentVerification(Date.parse(response.sensitiveUntil));
        window.dispatchEvent(new Event('shenerio:verified-access'));
      }
    } catch (error) {
      if (!controller.signal.aborted) setError((error as Error).message);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function resend() {
    if (!challenge || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);setError('');
    try {
      const result = await api<Challenge>('/auth/otp/resend','POST',{challengeId:challenge.challengeId},{},controller.signal);
      if (!controller.signal.aborted) setChallenge(result);
    } catch (error) {
      if (!controller.signal.aborted) setError((error as Error).message);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (open) return <>{children}</>;
  return <section className="market-card adm-sensitive-gate">
    <LockKeyhole size={20} aria-hidden="true"/><h2>{title}</h2><p>{challenge ? 'Enter the new email code sent to ' + challenge.maskedEmail + '.' : description}</p>
    {error && <AdminNotice error>{error}</AdminNotice>}
    <form onSubmit={submit} className="market-form" autoComplete="off">
      {challenge ? <label key="otp">Access verification code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy}/></label>
       : <OwnerPasswordField key="password" label="Current password" name="password" disabled={busy}/>}
      <button className="adm-button-primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify access'}</button>
      {challenge && <button type="button" className="adm-button" disabled={busy} onClick={()=>void resend()}>Request a new code</button>}
    </form>
  </section>;
}
