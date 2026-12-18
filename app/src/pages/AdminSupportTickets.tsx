import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, LifeBuoy, Search } from 'lucide-react';
import { AdminNotice } from '@/components/admin/AdminUI';
import ChatThread, { type ChatMessage } from '@/components/support/ChatThread';
import { api } from '@/lib/api';
import type { Attachment } from '@/lib/attachments';
import './AdminSupportTickets.css';

type Ticket = {
  _id: string; number: number; subject: string; topicLabel: string; orderReference?: string; status: 'open' | 'answered' | 'closed';
  customerName?: string; customerEmail?: string; unreadByStaff: boolean; messages: ChatMessage[]; createdAt: string; updatedAt: string;
  orders?: { _id: string; reference: string; status: string; createdAt: string }[];
};
type View = 'waiting' | 'answered' | 'closed' | 'all';
const views: { key: View; label: string; hint: string }[] = [
  { key: 'waiting', label: 'Waiting for reply', hint: 'Customers waiting for you' },
  { key: 'answered', label: 'Answered', hint: 'Waiting for the customer' },
  { key: 'closed', label: 'Closed', hint: 'Finished conversations' },
  { key: 'all', label: 'All', hint: 'Every ticket' },
];
const statusText = { open: 'Waiting for reply', answered: 'Answered', closed: 'Closed' };
const orderStatus: Record<string, string> = { pending: 'New', processing: 'Packing', dispatched: 'With courier', delivered: 'Delivered', fulfilled: 'Delivered', cancelled: 'Cancelled' };
const when = (value: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));

export default function AdminSupportTickets() {
  const [view, setView] = useState<View>('waiting');
  const [query, setQuery] = useState('');
  const [list, setList] = useState<{ items: Ticket[]; counts: Record<'waiting' | 'answered' | 'closed', number> }>();
  const [activeId, setActiveId] = useState<string>();
  const [active, setActive] = useState<Ticket>();
  const [error, setError] = useState('');
  const loadList = useCallback(async () => {
    try {
      setList(await api('/admin/support-tickets?' + new URLSearchParams({ status: view === 'all' ? '' : view, q: query })));
      setError('');
    } catch (problem) { setError((problem as Error).message); }
  }, [view, query]);
  const loadTicket = useCallback(async (id: string) => {
    try { setActive(await api<Ticket>('/admin/support-tickets/' + id)); } catch (problem) { setError((problem as Error).message); }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(() => void loadList(), query ? 300 : 0);
    const timer = window.setInterval(() => { if (!document.hidden) void loadList(); }, 15_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadList, query]);
  useEffect(() => {
    if (!activeId) return;
    const first = window.setTimeout(() => void loadTicket(activeId), 0);
    const timer = window.setInterval(() => { if (!document.hidden) void loadTicket(activeId); }, 8_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [activeId, loadTicket]);
  async function send(text: string, attachments: Attachment[]) {
    if (!active) return;
    setActive(await api<Ticket>('/admin/support-tickets/' + active._id + '/messages', 'POST', { message: text, attachments: attachments.map(file => file.id) }));
    void loadList();
  }
  async function status(next: 'open' | 'closed') {
    if (!active) return;
    try {
      const updated = await api<Ticket>('/admin/support-tickets/' + active._id + '/status', 'POST', { status: next });
      setActive({ ...active, ...updated }); void loadList();
    } catch (problem) { setError((problem as Error).message); }
  }
  const shown = active && active._id === activeId ? active : undefined;
  return <div className="support-admin">
    <header className="support-admin-head">
      <div><p>Customers open a ticket from their account. Reply here; they see your answer straight away and can send photos or videos.</p></div>
    </header>
    {error && <AdminNotice error>{error}</AdminNotice>}
    <div className={'support-admin-grid' + (activeId ? ' support-admin-open' : '')}>
      <section className="support-admin-list" aria-label="Tickets">
        <div className="support-admin-views" role="tablist">{views.map(item => <button key={item.key} type="button" role="tab" aria-selected={view === item.key} title={item.hint} onClick={() => setView(item.key)}>
          {item.label}{item.key !== 'all' && list && <span>{list.counts[item.key]}</span>}
        </button>)}</div>
        <label className="support-admin-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name, email, order or ticket number" aria-label="Search tickets" /></label>
        {!list ? <p className="support-admin-empty" role="status">Loading tickets…</p>
          : !list.items.length ? <div className="support-admin-empty"><LifeBuoy size={26} aria-hidden="true" /><strong>No tickets here</strong><p>{view === 'waiting' ? 'Nobody is waiting for a reply.' : 'Try another tab.'}</p></div>
          : <ul>{list.items.map(ticket => <li key={ticket._id}><button type="button" aria-current={ticket._id === activeId} onClick={() => setActiveId(ticket._id)}>
            <span className="support-admin-row-top"><strong>{ticket.subject}</strong>{ticket.unreadByStaff && <span className="support-dot" aria-label="New message" />}</span>
            <span className="support-admin-row-meta">#{ticket.number} · {ticket.customerName || ticket.customerEmail || 'Customer'} · {ticket.topicLabel}</span>
            <span className="support-admin-row-last">{ticket.messages.at(-1)?.sender === 'staff' ? 'You: ' : ''}{ticket.messages.at(-1)?.text || (ticket.messages.at(-1)?.attachments?.length ? 'Sent a file' : '')}</span>
            <span className="support-admin-row-foot"><span className={'support-status support-status-' + ticket.status}>{statusText[ticket.status]}</span><time dateTime={ticket.updatedAt}>{when(ticket.updatedAt)}</time></span>
          </button></li>)}</ul>}
      </section>
      <section className="support-admin-thread" aria-label="Conversation">
        {!activeId ? <div className="support-admin-empty support-admin-pick"><LifeBuoy size={30} aria-hidden="true" /><strong>Choose a ticket</strong><p>Pick a ticket on the left to read it and reply.</p></div>
          : !shown ? <p className="support-admin-empty" role="status">Opening ticket…</p>
          : <>
            <div className="support-admin-thread-head">
              <button type="button" className="adm-text-button support-admin-back" onClick={() => { setActiveId(undefined); setActive(undefined); }}><ArrowLeft size={15} /> All tickets</button>
              <div>
                <h3>{shown.subject}</h3>
                <p>#{shown.number} · {shown.topicLabel} · opened {when(shown.createdAt)}</p>
              </div>
              <div className="support-admin-actions">
                <span className={'support-status support-status-' + shown.status}>{statusText[shown.status]}</span>
                {shown.status === 'closed' ? <button type="button" className="adm-button" onClick={() => void status('open')}>Reopen</button>
                  : <button type="button" className="adm-button" onClick={() => void status('closed')}>Close ticket</button>}
              </div>
            </div>
            <div className="support-admin-customer">
              <div><small>Customer</small><strong>{shown.customerName || 'Customer'}</strong><span>{shown.customerEmail}</span></div>
              {shown.orderReference && <div><small>About order</small><strong>{shown.orderReference}</strong></div>}
              {!!shown.orders?.length && <div><small>Recent orders</small><span>{shown.orders.map(order => order.reference + ' (' + (orderStatus[order.status] ?? order.status) + ')').join(', ')}</span></div>}
            </div>
            <ChatThread messages={shown.messages} viewer="staff" theirName={shown.customerName || 'Customer'} onSend={send}
              closed={shown.status === 'closed'} closedNote="This ticket is closed. Reopen it to reply." />
          </>}
      </section>
    </div>
  </div>;
}
