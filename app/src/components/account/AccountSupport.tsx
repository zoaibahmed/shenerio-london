import { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, LifeBuoy, MessageSquarePlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import type { Attachment } from '@/lib/attachments';
import AttachmentPicker from '@/components/support/AttachmentPicker';
import ChatThread, { type ChatMessage } from '@/components/support/ChatThread';
import './AccountReturns.css';
import './AccountSupport.css';

type Ticket = { _id: string; number: number; subject: string; topicLabel: string; orderReference?: string; status: 'open' | 'answered' | 'closed';
  unreadByCustomer: boolean; messages: ChatMessage[]; createdAt: string; updatedAt: string };
const statusText = { open: 'Waiting for our reply', answered: 'We replied', closed: 'Closed' };
const when = (value: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));

export default function AccountSupport({ orders }: { orders: { reference: string; createdAt?: string }[] }) {
  const [list, setList] = useState<{ items: Ticket[]; topics: Record<string, string> }>();
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string>();
  const [ticket, setTicket] = useState<Ticket>();
  const [creating, setCreating] = useState(false);
  const loadList = useCallback(async () => {
    try { setList(await api('/support/tickets')); setError(''); } catch (problem) { setError((problem as Error).message); }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(() => void loadList(), 0);
    const timer = window.setInterval(() => { if (!document.hidden) void loadList(); }, 20_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadList]);
  useEffect(() => {
    if (!openId) return;
    const load = () => api<Ticket>('/support/tickets/' + openId).then(setTicket).catch(problem => setError(problem.message));
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 8_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [openId]);
  const shown = ticket && ticket._id === openId ? ticket : undefined;
  if (openId) return <div className="support">
    <button type="button" className="support-back" onClick={() => { setOpenId(undefined); setTicket(undefined); void loadList(); }}><ArrowLeft size={16} /> All your tickets</button>
    {error && <p className="returns-error" role="alert">{error}</p>}
    {!shown ? <p role="status">Opening…</p> : <>
      <header className="support-ticket-head">
        <div><h2>{shown.subject}</h2><p>Ticket #{shown.number} · {shown.topicLabel}{shown.orderReference ? ' · Order ' + shown.orderReference : ''}</p></div>
        <span className={'support-pill support-pill-' + shown.status}>{statusText[shown.status]}</span>
      </header>
      <ChatThread messages={shown.messages} viewer="customer" theirName="SHENERIO Support" closed={shown.status === 'closed'}
        closedNote="This ticket is closed. Send a new ticket if you need more help."
        onSend={async (text, attachments) => setTicket(await api<Ticket>('/support/tickets/' + shown._id + '/messages', 'POST', { message: text, attachments: attachments.map(file => file.id) }))} />
      {shown.status !== 'closed' && <button type="button" className="support-close" onClick={async () => {
        try { setTicket(await api<Ticket>('/support/tickets/' + shown._id + '/close', 'POST')); } catch (problem) { setError((problem as Error).message); }
      }}>My problem is solved – close this ticket</button>}
    </>}
  </div>;
  return <div className="support">
    <header className="support-head">
      <div><h2>Support</h2><p>Ask us anything about an order, a delivery, a return or our products. We usually reply within one working day.</p></div>
      <button type="button" className="returns-button" onClick={() => setCreating(true)}><MessageSquarePlus size={16} aria-hidden="true" />New ticket</button>
    </header>
    <ol className="support-how">
      <li><span>1</span>Open a ticket and tell us what you need</li>
      <li><span>2</span>We reply here — you also see a dot when there is a new answer</li>
      <li><span>3</span>Chat with us and send photos or short videos</li>
    </ol>
    {error && <p className="returns-error" role="alert">{error}</p>}
    {!list ? <p role="status">Loading…</p> : !list.items.length ? <div className="returns-empty-box"><LifeBuoy size={28} strokeWidth={1.3} aria-hidden="true" />
      <strong>No tickets yet</strong><p>When you need help, open a ticket and we will reply here.</p>
      <button type="button" className="returns-button" onClick={() => setCreating(true)}>Open a ticket</button></div>
      : <ul className="support-list">{list.items.map(item => <li key={item._id}><button type="button" onClick={() => setOpenId(item._id)}>
        <span className="support-list-top"><strong>{item.subject}</strong>{item.unreadByCustomer && <span className="support-new">New reply</span>}</span>
        <small>#{item.number} · {item.topicLabel}{item.orderReference ? ' · ' + item.orderReference : ''} · updated {when(item.updatedAt)}</small>
        <span className="support-list-last">{item.messages.at(-1)?.sender === 'staff' ? 'SHENERIO Support: ' : 'You: '}{item.messages.at(-1)?.text || 'Sent a file'}</span>
        <span className={'support-pill support-pill-' + item.status}>{statusText[item.status]}</span>
      </button></li>)}</ul>}
    {creating && list && <NewTicket topics={list.topics} orders={orders} close={() => setCreating(false)}
      created={created => { setCreating(false); setOpenId(created._id); setTicket(created); void loadList(); }} />}
  </div>;
}

function NewTicket({ topics, orders, close, created }: { topics: Record<string, string>; orders: { reference: string }[]; close: () => void; created: (ticket: Ticket) => void }) {
  const [topic, setTopic] = useState('');
  const [order, setOrder] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const aboutOrder = ['order', 'delivery', 'return'].includes(topic);
  async function send() {
    setBusy(true); setError('');
    try {
      created(await api<Ticket>('/support/tickets', 'POST', { topic, subject: subject.trim() || topics[topic], message, orderReference: aboutOrder ? order || undefined : undefined, attachments: files.map(file => file.id) }));
    } catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  }
  return <Dialog.Root open onOpenChange={value => { if (!value && !busy) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="returns-overlay" />
      <Dialog.Content className="returns-dialog">
        <header>
          <Dialog.Title>New support ticket</Dialog.Title>
          <Dialog.Description>Tell us what you need. We reply in your account.</Dialog.Description>
          <Dialog.Close className="returns-close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
        </header>
        <div className="returns-dialog-body">
          <div className="returns-field"><span>What is it about?</span>
            <div className="returns-reasons" role="radiogroup" aria-label="Topic">{Object.entries(topics).map(([key, label]) =>
              <button type="button" role="radio" key={key} aria-checked={topic === key} onClick={() => setTopic(key)}>{label}</button>)}</div>
          </div>
          {topic && aboutOrder && orders.length > 0 && <div className="returns-field"><span>Which order? <em>(optional)</em></span>
            <div className="support-orders" role="radiogroup" aria-label="Order">
              {orders.slice(0, 6).map(item => <button type="button" role="radio" key={item.reference} aria-checked={order === item.reference} onClick={() => setOrder(order === item.reference ? '' : item.reference)}>{item.reference}</button>)}
            </div>
          </div>}
          {topic && <>
            <label className="returns-field"><span>Subject <em>(optional)</em></span>
              <input className="support-input" value={subject} maxLength={120} onChange={event => setSubject(event.target.value)} placeholder={topics[topic]} /></label>
            <label className="returns-field"><span>Your message</span>
              <textarea rows={5} maxLength={2000} value={message} onChange={event => setMessage(event.target.value)} placeholder="Tell us what happened and how we can help." /></label>
            <div className="returns-field"><span>Photos or video <em>(optional)</em></span>
              <AttachmentPicker files={files} onChange={setFiles} max={4} /></div>
          </>}
          {error && <p className="returns-error" role="alert">{error}</p>}
        </div>
        <footer>
          <button type="button" className="returns-back" onClick={close} disabled={busy}>Cancel</button>
          <button type="button" className="returns-button" disabled={!topic || !message.trim() || busy} onClick={() => void send()}>{busy ? 'Sending…' : 'Send ticket'}</button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
