import { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Check, PackageOpen, RotateCcw, X } from 'lucide-react';
import { Link } from 'react-router';
import { api } from '@/lib/api';
import type { Attachment } from '@/lib/attachments';
import AttachmentPicker from '@/components/support/AttachmentPicker';
import AttachmentView from '@/components/support/AttachmentView';
import './AccountReturns.css';

type Policy = { windowDays: number; restockingPercent: number; returnShippingPence: number; waiveForFaulty: boolean; notes: string[]; currency: string };
type Line = { productId: string; name: string; image?: string; unitPence: number; ordered: number; remaining: number };
type Eligible = { orderId: string; reference: string; marketCode: string; currency: string; deliveredAt?: string; returnBy?: string; open: boolean; sandbox: boolean; lines: Line[] };
type Quote = { itemsPence: number; restockingPence: number; shippingPence: number; refundPence: number; waived: boolean };
type Case = {
  _id: string; reference: string; productName: string; quantity: number; status: string; step: number; declined: boolean; closed: boolean;
  reasonCode?: string; reason?: string; attachments: Attachment[]; quote?: Quote; refundPence?: number; currency: string; createdAt: string; updatedAt: string;
  disposition?: string; refundMethod?: string; testOrder?: boolean; refundSending?: boolean; refundFailed?: boolean; refundedAt?: string; timeline?: Update[];
};
type Update = { status: string; at: string; note?: string; disposition?: string; refundPence?: number };
type Data = { reasons: Record<string, string>; faultyReasons: string[]; policies: Record<string, Policy>; eligible: Eligible[]; cases: Case[] };

const howItWorks = [
  ['Ask for a return', 'Choose the item and tell us why. Add photos if it is damaged.'],
  ['We review it', 'We reply within 1–2 working days.'],
  ['Send it back', 'Post the item back to us with your order number inside.'],
  ['We check the item', 'We check it as soon as it arrives.'],
  ['You get your refund', 'Back to your original payment method.'],
];
const caseSteps = ['Requested', 'Accepted', 'Item received', 'Checked', 'Refund approved', 'Refunded'];
const caseText: Record<string, string> = {
  requested: 'We have your request and will reply within 1–2 working days.',
  authorised: 'Your return is accepted. Please post the item back to us with your order number inside the parcel.',
  received: 'Your parcel has arrived. We are checking the item.',
  inspected: 'We have checked the item and are preparing your refund.',
  refund_approved: 'Your refund is approved and on its way to your original payment method.',
  refunded: 'Your refund is complete. Banks can take 3–5 working days to show it.',
};

const updateTitles: Record<string, string> = {
  authorised: 'Return accepted', declined: 'Return declined', received: 'Parcel received', inspected: 'Item checked',
  refund_approved: 'Refund approved', refunded: 'Refund sent', closed: 'Return closed',
};
const conditionText: Record<string, [string, string]> = {
  quarantine: ['Good condition', 'We checked your item and it came back in good condition.'],
  sellable: ['Good condition', 'We checked your item and it came back in good condition.'],
  damaged: ['Damaged', 'We checked your item and found it damaged.'],
};

export default function AccountReturns() {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState('');
  const [start, setStart] = useState<{ order: Eligible; line: Line }>();
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    try { setData(await api<Data>('/account/returns')); setError(''); } catch (problem) { setError((problem as Error).message); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const money = (pence: number, currency: string) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(pence / 100);
  const date = (value?: string) => value ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(value)) : '';
  const policy = data ? Object.values(data.policies)[0] : undefined;
  const openOrders = data?.eligible.filter(order => order.open) ?? [];
  const closedOrders = data?.eligible.filter(order => !order.open) ?? [];
  return <div className="returns">
    <header className="returns-head">
      <h2>Returns &amp; refunds</h2>
      <p>Return a delivered item, follow your return, and see exactly how much you will get back.</p>
    </header>
    {notice && <p className="returns-notice" role="status"><Check size={16} aria-hidden="true" />{notice}</p>}
    {error && <p className="returns-error" role="alert">{error}</p>}

    <section className="returns-how" aria-labelledby="returns-how">
      <h3 id="returns-how">How returns work</h3>
      <ol>{howItWorks.map(([title, text], index) => <li key={title}><span>{index + 1}</span><strong>{title}</strong><small>{text}</small></li>)}</ol>
    </section>

    {policy && <section className="returns-policy" aria-labelledby="returns-policy">
      <h3 id="returns-policy">Our return policy</h3>
      <ul className="returns-policy-facts">
        <li><strong>{policy.windowDays} days</strong><span>to ask for a return, from the day it was delivered</span></li>
        <li><strong>{policy.restockingPercent ? policy.restockingPercent + '%' : 'No'} restocking fee</strong><span>{policy.restockingPercent ? 'taken off the item price' : 'nothing taken off for restocking'}</span></li>
        <li><strong>{policy.returnShippingPence ? money(policy.returnShippingPence, policy.currency) : 'Free'} return delivery</strong><span>{policy.returnShippingPence ? 'taken off your refund per item' : 'we cover the return delivery'}</span></li>
      </ul>
      {policy.waiveForFaulty && (policy.restockingPercent > 0 || policy.returnShippingPence > 0) && <p className="returns-waived">If your item arrived damaged, was the wrong item, or was not as described, you pay no fees.</p>}
      {!!policy.notes.length && <ul className="returns-policy-notes">{policy.notes.map(note => <li key={note}>{note}</li>)}</ul>}
    </section>}

    <section aria-labelledby="returns-yours">
      <h3 id="returns-yours">Your returns</h3>
      {!data ? <p role="status">Loading…</p> : !data.cases.length ? <p className="returns-empty">You have no returns yet.</p>
        : <ul className="returns-cases">{data.cases.map(item => <li key={item._id} className="returns-case">
          <div className="returns-case-head">
            <div><strong>{item.quantity} × {item.productName}</strong><small>Order {item.reference} · requested {date(item.createdAt)}</small></div>
            <span className={'returns-pill' + (item.declined || item.closed ? ' returns-pill-ended' : item.status === 'refunded' ? ' returns-pill-done' : '')}>
              {item.declined ? 'Declined' : item.closed ? 'Closed' : caseSteps[Math.max(0, item.step)]}</span>
          </div>
          {!item.declined && !item.closed && <ol className="returns-steps" aria-label="Return progress">{caseSteps.map((label, index) =>
            <li key={label} data-done={index <= item.step} aria-current={index === item.step ? 'step' : undefined}><span aria-hidden="true" />{label}</li>)}</ol>}
          <p className="returns-case-text">{item.declined ? 'We could not accept this return. Contact Support if you have questions.' : item.closed ? 'This return was closed without a refund. Contact Support if you have questions.' : statusText(item)}</p>
          {item.disposition && conditionText[item.disposition] && <p className={'returns-condition' + (item.disposition === 'damaged' ? ' returns-condition-damaged' : '')}>
            <strong>Item condition: {conditionText[item.disposition][0]}</strong><span>{conditionText[item.disposition][1]}</span></p>}
          {item.quote && !item.declined && <Breakdown item={item} quote={item.quote} money={money} />}
          {!!item.timeline?.length && <section className="returns-updates" aria-label="Updates from our team">
            <h4>Updates from our team</h4>
            <ol>{item.timeline.map((entry, index) => <li key={index}>
              <span className="returns-update-dot" aria-hidden="true" />
              <div><strong>{updateTitles[entry.status] ?? entry.status}</strong><small>{date(entry.at)}</small>
                {entry.disposition && conditionText[entry.disposition] && <span className="returns-update-meta">Condition: {conditionText[entry.disposition][0]}</span>}
                {entry.refundPence !== undefined && <span className="returns-update-meta">Refund approved: {money(entry.refundPence, item.currency)}</span>}
                {entry.note && <p>“{entry.note}”</p>}</div>
            </li>)}</ol>
          </section>}
          {!!item.attachments.length && <div className="returns-photos">{item.attachments.map(file => <AttachmentView key={file.id} file={file} compact />)}</div>}
        </li>)}</ul>}
    </section>

    <section aria-labelledby="returns-start">
      <h3 id="returns-start">Return an item</h3>
      <p className="returns-sub">Only delivered orders can be returned. Choose the item you want to send back.</p>
      {!data ? null : !data.eligible.length ? <div className="returns-empty-box"><PackageOpen size={28} strokeWidth={1.3} aria-hidden="true" />
        <strong>Nothing to return yet</strong><p>Items appear here once your order has been delivered.</p></div>
        : <>
          {openOrders.map(order => <article key={order.orderId} className="returns-order">
            <header><div><strong>Order {order.reference}</strong><small>Delivered {date(order.deliveredAt)} · return by {date(order.returnBy)}</small></div></header>
            <ul>{order.lines.map(line => <li key={line.productId}>
              {line.image ? <img src={line.image} alt="" width="52" height="60" loading="lazy" /> : <span className="returns-thumb" aria-hidden="true" />}
              <div><strong>{line.name}</strong><small>{money(line.unitPence, order.currency)} each · {line.remaining ? line.remaining + ' of ' + line.ordered + ' can be returned' : 'Already being returned'}</small></div>
              <button type="button" className="returns-button" disabled={!line.remaining} onClick={() => { setNotice(''); setStart({ order, line }); }}>
                <RotateCcw size={15} aria-hidden="true" />Return this item</button>
            </li>)}</ul>
          </article>)}
          {closedOrders.length > 0 && <p className="returns-sub">{closedOrders.length === 1 ? 'One older order is' : closedOrders.length + ' older orders are'} past the {policy?.windowDays ?? ''}-day return period or fully returned. Need help? <Link to="/account?section=support">Contact Support</Link>.</p>}
        </>}
    </section>
    {start && data && <ReturnForm data={data} order={start.order} line={start.line} close={() => setStart(undefined)}
      done={() => { setStart(undefined); setNotice('Return request sent. You can follow it under “Your returns”.'); void load(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
  </div>;
}

function ReturnForm({ data, order, line, close, done }: { data: Data; order: Eligible; line: Line; close: () => void; done: () => void }) {
  const policy = data.policies[order.marketCode];
  const [step, setStep] = useState(1);
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const money = (pence: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: order.currency }).format(pence / 100);
  const faulty = data.faultyReasons.includes(reason);
  const items = line.unitPence * quantity;
  const waived = policy?.waiveForFaulty && faulty;
  const restocking = waived ? 0 : Math.round(items * (policy?.restockingPercent ?? 0) / 100);
  const shipping = waived ? 0 : Math.min(policy?.returnShippingPence ?? 0, Math.max(0, items - restocking));
  const refund = Math.max(0, items - restocking - shipping);
  const photoNeeded = reason === 'damaged';
  const stepTwoReady = reason && (reason !== 'other' || details.trim()) && (!photoNeeded || files.length > 0);
  async function send() {
    setBusy(true); setError('');
    try {
      await api('/orders/' + order.orderId + '/returns', 'POST', { type: 'return', productId: line.productId, quantity, reasonCode: reason, reason: details.trim() || undefined, attachments: files.map(file => file.id) });
      done();
    } catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  }
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="returns-overlay" />
      <Dialog.Content className="returns-dialog">
        <header>
          <Dialog.Title>Return an item</Dialog.Title>
          <Dialog.Description>{line.name} · Order {order.reference}</Dialog.Description>
          <Dialog.Close className="returns-close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
        </header>
        <ol className="returns-form-steps" aria-label="Steps">{['Item', 'Reason', 'Check and send'].map((label, index) =>
          <li key={label} data-done={index + 1 < step} aria-current={index + 1 === step ? 'step' : undefined}><span>{index + 1 < step ? <Check size={13} /> : index + 1}</span>{label}</li>)}</ol>
        <div className="returns-dialog-body">
          {step === 1 && <>
            <h3>How many do you want to return?</h3>
            <div className="returns-qty" role="group" aria-label="Quantity">
              <button type="button" onClick={() => setQuantity(value => Math.max(1, value - 1))} disabled={quantity <= 1} aria-label="One less">−</button>
              <output aria-live="polite">{quantity}</output>
              <button type="button" onClick={() => setQuantity(value => Math.min(line.remaining, value + 1))} disabled={quantity >= line.remaining} aria-label="One more">+</button>
              <small>of {line.remaining} you can return</small>
            </div>
            <p className="returns-sub">Item value: <strong>{money(items)}</strong></p>
          </>}
          {step === 2 && <>
            <h3>Why are you returning it?</h3>
            <div className="returns-reasons" role="radiogroup" aria-label="Reason">{Object.entries(data.reasons).map(([key, label]) =>
              <button type="button" role="radio" key={key} aria-checked={reason === key} onClick={() => setReason(key)}>{label}</button>)}</div>
            {reason && <label className="returns-field">
              <span>{reason === 'other' ? 'Tell us what happened' : 'Anything else we should know?'} {reason !== 'other' && <em>(optional)</em>}</span>
              <textarea rows={3} maxLength={500} value={details} onChange={event => setDetails(event.target.value)}
                placeholder={reason === 'damaged' ? 'e.g. The pump was broken when I opened the box.' : 'Write a few words'} />
            </label>}
            {reason && <div className="returns-field">
              <span>{photoNeeded ? 'Photos of the damage' : 'Photos'} {!photoNeeded && <em>(optional)</em>}</span>
              {photoNeeded && <small className="returns-help">Please add at least one clear photo of the item and the box so we can help quickly.</small>}
              <AttachmentPicker files={files} onChange={setFiles} max={5} label="Add photos or a short video" />
            </div>}
          </>}
          {step === 3 && <>
            <h3>Check and send</h3>
            <dl className="returns-summary">
              <div><dt>Item</dt><dd>{quantity} × {line.name}</dd></div>
              <div><dt>Reason</dt><dd>{data.reasons[reason]}{details.trim() ? ' — ' + details.trim() : ''}</dd></div>
              {files.length > 0 && <div><dt>Photos</dt><dd>{files.length} added</dd></div>}
            </dl>
            <dl className="returns-breakdown">
              <div><dt>Item value</dt><dd>{money(items)}</dd></div>
              <div><dt>Restocking fee{policy?.restockingPercent && !waived ? ' (' + policy.restockingPercent + '%)' : ''}</dt><dd>{restocking ? '− ' + money(restocking) : money(0)}</dd></div>
              <div><dt>Return delivery</dt><dd>{shipping ? '− ' + money(shipping) : money(0)}</dd></div>
              <div className="returns-breakdown-total"><dt>Expected refund</dt><dd>{money(refund)}</dd></div>
              {waived && (policy.restockingPercent > 0 || policy.returnShippingPence > 0) && <p>No fees, because the item was damaged, wrong or not as described.</p>}
            </dl>
            <p className="returns-sub">The final amount is confirmed after we check the item.</p>
            <label className="returns-agree"><input type="checkbox" checked={agree} onChange={event => setAgree(event.target.checked)} />
              <span>I have read the return policy ({policy?.windowDays} days from delivery).</span></label>
          </>}
          {error && <p className="returns-error" role="alert">{error}</p>}
        </div>
        <footer>
          {step > 1 ? <button type="button" className="returns-back" onClick={() => setStep(step - 1)} disabled={busy}>Back</button> : <span />}
          {step < 3 ? <button type="button" className="returns-button" disabled={step === 2 && !stepTwoReady} onClick={() => setStep(step + 1)}>Continue <ArrowRight size={15} aria-hidden="true" /></button>
            : <button type="button" className="returns-button" disabled={!agree || busy} onClick={() => void send()}>{busy ? 'Sending…' : 'Send return request'}</button>}
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function statusText(item: Case) {
  const card = item.refundMethod === 'card';
  const to = card ? 'your card' : 'your original payment method';
  if (item.status === 'refunded') return item.testOrder
    ? 'Your refund is complete. This was a test order, so no real money was moved.'
    : `Your refund has been sent to ${to}. Banks usually take 5–10 working days to show it on your statement.`;
  if (item.status === 'refund_approved') {
    if (item.refundFailed) return 'There was a problem sending your refund. Our team is sorting it out — you do not need to do anything.';
    if (item.refundSending) return `We have sent your refund to ${to}. We are waiting for the bank to confirm it.`;
    return `Your refund is approved. We will send it to ${to} shortly.`;
  }
  return caseText[item.status] ?? '';
}

function Breakdown({ item, quote, money }: { item: Case; quote: Quote; money: (pence: number, currency: string) => string }) {
  const final = item.refundPence ?? quote.refundPence;
  const adjustment = final - quote.refundPence;
  const percent = quote.itemsPence ? Math.round(quote.restockingPence / quote.itemsPence * 100) : 0;
  const total = item.status === 'refunded' ? 'Refunded to you' : item.refundPence !== undefined ? 'Your refund' : 'Expected refund';
  return <section className="returns-breakdown" aria-label="How your refund is worked out">
    <h4>How your refund is worked out</h4>
    <dl>
      <div><dt>{item.quantity} × {item.productName}<small>What you paid for the item</small></dt><dd>{money(quote.itemsPence, item.currency)}</dd></div>
      <div><dt>Restocking fee<small>{quote.restockingPence ? `${percent}% of the item price` : quote.waived ? 'Not charged — the item was faulty or wrong' : 'No restocking fee'}</small></dt>
        <dd>{quote.restockingPence ? '− ' + money(quote.restockingPence, item.currency) : money(0, item.currency)}</dd></div>
      <div><dt>Return delivery<small>{quote.shippingPence ? 'Cost of the return delivery' : quote.waived ? 'Not charged — the item was faulty or wrong' : 'Free return delivery'}</small></dt>
        <dd>{quote.shippingPence ? '− ' + money(quote.shippingPence, item.currency) : money(0, item.currency)}</dd></div>
      {adjustment !== 0 && <div className="returns-breakdown-adjust"><dt>{adjustment < 0 ? 'Taken off after checking the item' : 'Added by our team'}<small>See the message from our team below</small></dt>
        <dd>{adjustment < 0 ? '− ' : '+ '}{money(Math.abs(adjustment), item.currency)}</dd></div>}
      <div className="returns-breakdown-total"><dt>{total}</dt><dd>{money(final, item.currency)}</dd></div>
    </dl>
  </section>;
}
