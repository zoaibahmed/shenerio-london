import { useState, type FormEvent } from 'react';
import { Check, LockKeyhole } from 'lucide-react';
import PasswordField from '@/components/PasswordField';
import { AdminNotice } from '@/components/admin/AdminUI';
import { api } from '@/lib/api';
import './ChangePassword.css';

export default function ChangePassword() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget, data = new FormData(form);
    const currentPassword = String(data.get('currentPassword') ?? ''), newPassword = String(data.get('newPassword') ?? ''), repeat = String(data.get('repeatPassword') ?? '');
    if (newPassword.length < 12) return setError('Use a new password of at least 12 characters.');
    if (newPassword !== repeat) return setError('The two new passwords do not match.');
    setBusy(true); setError(''); setDone(false);
    try {
      await api('/auth/change-password', 'POST', { currentPassword, newPassword });
      form.reset(); setDone(true);
    } catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  }
  return <section className="market-card change-password" aria-labelledby="change-password-title">
    <header><span className="change-password-icon"><LockKeyhole size={20} aria-hidden="true" /></span>
      <div><h2 id="change-password-title">Change your password</h2><p>You stay signed in here. Any other devices are signed out.</p></div></header>
    {error && <AdminNotice error>{error}</AdminNotice>}
    {done && <AdminNotice><Check size={15} aria-hidden="true" /> Your password has been changed.</AdminNotice>}
    <form className="market-form" autoComplete="off" onSubmit={submit} onInput={() => setError('')}>
      <PasswordField name="currentPassword" label="Current password" visibilityLabel="current password" autoComplete="current-password" required maxLength={200} />
      <PasswordField name="newPassword" label="New password" visibilityLabel="new password" autoComplete="new-password" required maxLength={72} help="At least 12 characters. A short sentence is easy to remember." />
      <PasswordField name="repeatPassword" label="Type the new password again" visibilityLabel="repeated password" autoComplete="new-password" required maxLength={72} />
      <button className="adm-button-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  </section>;
}
