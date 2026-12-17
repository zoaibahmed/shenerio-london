import { ArrowRight, CheckCircle2, ClipboardList, PackageCheck, Wallet, Truck, MessagesSquare } from 'lucide-react';
import type { MarketCode, MarketNavigation } from '@/lib/adminMarkets';
export type OperationalTask = {
  market: MarketCode;
  page: string;
  queue?: string;
  title: string;
  handoff: string;
  count?: number | null;
  group: 'orders' | 'stock' | 'payments' | 'delivery' | 'customers';
};

const lanes = [
  { id: 'orders', title: 'Orders to pack or send', icon: ClipboardList },
  { id: 'payments', title: 'Payments to check', icon: Wallet },
  { id: 'stock', title: 'Products & stock', icon: PackageCheck },
  { id: 'delivery', title: 'Deliveries', icon: Truck },
  { id: 'customers', title: 'Customer requests', icon: MessagesSquare },
] as const;
const formatNumber = new Intl.NumberFormat('en-GB');

export function OperationalQueue({ tasks, open }: { tasks: OperationalTask[]; open: MarketNavigation }) {
  const known=tasks.filter(task=>typeof task.count==='number');
  return <section aria-labelledby="operational-work" className="market-card operational-queue">
    <header className="operational-heading">
      <div><h2 id="operational-work">Needs attention</h2><p>Choose a task to see what to do next.</p></div>
    </header>
    {!known.length&&<div className="operational-empty"><CheckCircle2 size={19} aria-hidden="true"/><span>No daily queues are assigned to this role.</span></div>}
    {lanes.map(({ id, title, icon: Icon }) => {
      const group=known.filter(task=>task.group===id);
      if(!group.length)return null;
      const work=group.filter(task=>(task.count??0)>0);
      return <div className="operational-lane" key={id}>
        <h3><Icon size={16} aria-hidden="true"/>{title}</h3>
        {work.length?<ul>{work.map(task => <li key={task.market + task.title}>
          <button type="button" onClick={() => open(task.market, task.page, task.queue)}>
            <span className="operational-location">{task.market}</span>
            <span className="operational-task-copy"><strong>{task.title}</strong></span>
            <b aria-label={task.count + ' records'}>{formatNumber.format(task.count ?? 0)}</b>
            <ArrowRight size={15} aria-hidden="true"/>
          </button>
        </li>)}</ul>:<p className="final-queue-empty">No items need attention.</p>}
      </div>;
    })}
  </section>;
}

export function SetupPath({ title, steps, action, actionLabel }: {
  title: string; steps: string[]; action?: () => void; actionLabel?: string;
}) {
  return <section className="market-card operational-setup" aria-label={title}>
    <h2>{title}</h2>
    <ol>{steps.map(step => <li key={step}>{step}</li>)}</ol>
    {action && <button className="adm-button" type="button" onClick={action}>{actionLabel}<ArrowRight size={15} aria-hidden="true"/></button>}
  </section>;
}
