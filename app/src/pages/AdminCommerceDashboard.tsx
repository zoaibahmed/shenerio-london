import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Boxes, ChartNoAxesCombined, CircleAlert, CreditCard, Package, RefreshCw, RotateCcw, ShoppingBag, Wallet } from 'lucide-react';
import { AdminNotice, AdminSkeleton } from '@/components/admin/AdminUI';
import { adminDate, adminMoney, adminMonthDay as dayLabel } from '@/components/admin/admin-format';
import { api } from '@/lib/api';
import { marketNames, type MarketCode, type MarketNavigation } from '@/lib/adminMarkets';

import StoreSetupGuide from '@/components/admin/StoreSetupGuide';
const Trend = lazy(() => import('./DashboardTrend'));
type Days = 7 | 30 | 90;
type OrderSummary = { _id: string; reference: string; createdAt: string; status: string };
type PaymentSummary = { _id: string; reference: string; confirmedAt: string; totalPence: number; refund: number };
export type DashboardPoint = { date: string; orders?: number; net?: number };
type Dashboard = {
  code: MarketCode; currency: string; timeZone: string; days: Days; from: string; to: string; asOf: string;
  orders: { count: number; byStatus: { key: string; count: number }[]; recent: OrderSummary[] } | null;
  finance: { netTotal: number; paidOrders: number; refundTotal: number; paymentProblems: number;
    products: { _id: string; name: string; quantity: number }[]; recent: PaymentSummary[] } | null;
  stock: { products: number; low: number } | null; pendingReturns: number | null;
  series: DashboardPoint[]; dataset?: 'test' | 'business';
};
const periods: Days[] = [7, 30, 90];
const orderCategories: Record<string, { name: string; color: string }> = {
  new: { name: 'New', color: '#a26480' },
  processing: { name: 'Processing', color: '#61445d' },
  sent: { name: 'Sent', color: '#b68561' },
  delivered: { name: 'Delivered', color: '#657b65' },
  cancelled: { name: 'Cancelled', color: '#b6a9a6' },
  other: { name: 'Other', color: '#8a8187' },
};
const statuses: Record<string, string> = {
  pending: 'New', processing: 'Processing', dispatched: 'Sent', delivered: 'Delivered',
  fulfilled: 'Delivered', cancelled: 'Cancelled',
};
const quantity = new Intl.NumberFormat('en-GB');

export default function AdminCommerceDashboard({ selection, markets, open, reviewWorkspace }: {
  selection: MarketCode | 'all'; markets: MarketCode[]; open: MarketNavigation; reviewWorkspace: boolean; review: boolean;
}) {
  const [comparisonMarket, setComparisonMarket] = useState<MarketCode>(markets[0] ?? 'GB');
  const [days, setDays] = useState<Days>(30);
  const [result, setResult] = useState<{ key: string; data?: Dashboard; error?: string }>();
  const [refreshing, setRefreshing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [figures, setFigures] = useState<'test' | 'business'>(reviewWorkspace ? 'test' : 'business');
  const market = selection === 'all' ? comparisonMarket : selection;
  const supported = markets.includes(market);
  const key = market + ':' + days + ':' + figures;
  useEffect(() => {
    if (!supported) return;
    const controller = new AbortController();
    let current: AbortController | undefined;
    const load = () => {
      if (document.hidden || controller.signal.aborted || current) return;
      const request = new AbortController();
      current = request;
      setRefreshing(true);
      void api<Dashboard>('/admin/markets/' + market + '/dashboard?days=' + days + '&dataset=' + figures, 'GET', undefined, {}, request.signal)
        .then(data => { if (!request.signal.aborted) setResult({ key, data }); })
        .catch(error => { if (!request.signal.aborted) setResult({ key, error: error.message }); })
        .finally(() => { current = undefined; if (!request.signal.aborted) setRefreshing(false); });
    };
    load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener('focus', load);
    return () => {
      controller.abort();
      current?.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [market, days, figures, key, refresh, supported]);
  const visible = result?.key === key ? result : undefined;
  const currency = market === 'GB' ? 'GBP' : 'BDT';
  return <div className="premium-dashboard">
    {supported && <StoreSetupGuide key={market} code={market} open={open} testStore={reviewWorkspace} />}
    <header className="premium-intro">
      <div><div className="premium-context"><span className="premium-market-dot" /> {marketNames[market]} <span aria-hidden="true">/</span> {currency}</div>
        <h2>Business at a glance</h2>
        <p>{figures === 'test' ? 'Showing test orders and test payments from this test store. Real sales are shown separately.' : 'Sales, orders and the work that needs your attention.'}</p>
      </div>
      <div className="premium-dashboard-tools">
        {reviewWorkspace && <div role="group" aria-label="Which figures" className="premium-switch">
          <button type="button" aria-pressed={figures === 'test'} onClick={() => setFigures('test')}>Test orders</button>
          <button type="button" aria-pressed={figures === 'business'} onClick={() => setFigures('business')}>Real sales</button>
        </div>}
        {selection === 'all' && markets.length > 1 && <div role="group" aria-label="Dashboard country" className="premium-switch">
          {markets.map(code => <button type="button" aria-pressed={market === code} key={code} onClick={() => setComparisonMarket(code)}>
            {code === 'GB' ? 'UK' : 'Bangladesh'}
          </button>)}
        </div>}
        <button className="premium-refresh" type="button" aria-label="Refresh dashboard" disabled={refreshing} onClick={() => setRefresh(count => count + 1)}>
          <RefreshCw size={17} aria-hidden="true" />
        </button>
      </div>
    </header>
    {!supported ? <div className="premium-empty"><Package /><strong>No country assigned</strong><p>Ask the owner to grant access to a country.</p></div>
    : visible?.error ? <AdminNotice error>{visible.error} <button className="adm-text-button" onClick={() => setRefresh(count => count + 1)}>Retry</button></AdminNotice>
    : <>
      <div className="premium-period"><p>{visible?.data ? dayLabel(visible.data.from) + ' – ' + dayLabel(visible.data.to) : 'Reporting period'}</p>
        <div className="premium-switch" role="group" aria-label="Reporting period">
          {periods.map(period => <button type="button" key={period} aria-pressed={period === days} onClick={() => setDays(period)}>{period} days</button>)}
        </div>
      </div>
      {visible?.data ? <DashboardContent data={visible.data} open={open} /> : <div className="premium-loading"><AdminSkeleton label="Loading dashboard figures" /></div>}
    </>}
  </div>;
}

function DashboardContent({ data, open }: { data: Dashboard; open: MarketNavigation }) {
  const { code, currency, orders, stock, finance, pendingReturns } = data;
  const money = (value: number) => adminMoney(value, currency);
  const dataset = data.dataset === 'test' ? 'sandbox' as const : 'production' as const;
  const orderFilter = { from: data.from, to: data.to, dataset };
  const metrics = [
    ...(finance ? [
      { label: 'Confirmed net sales', value: money(finance.netTotal), icon: Wallet, emphasis: true, note: finance.paidOrders ? 'After refunds' : 'No confirmed sales yet', details: 'Confirmed order receipts, including delivery and tax on the original order, less verified refunds. Based on the local payment confirmation date.',
        action: () => open(code, 'Payments', undefined, {...orderFilter,captured:true}) },
      { label: 'Payments received', value: quantity.format(finance.paidOrders), icon: CreditCard, note: 'Confirmed in this period', details: 'One confirmed receipt per order. Sandbox and pending cash collections are excluded.',
        action: () => open(code, 'Payments', undefined, { ...orderFilter, captured: true }) },
    ] : []),
    ...(orders ? [{ label: 'Orders placed', value: quantity.format(orders.count), icon: ShoppingBag, note: 'Placed in this period', details: 'Every order placed in this period, including unpaid and cancelled ones.',
      action: () => open(code, 'Orders', 'all', orderFilter) },
      { label: 'New orders', value: quantity.format(orders.byStatus.find(row=>row.key==='new')?.count??0), icon: ShoppingBag, note:'Still in the new orders queue',
        details:'Orders placed in this period that are still new.',
        action:()=>open(code,'Orders','new',orderFilter) }] : []),
    ...(stock ? [{ label: 'Products', value: quantity.format(stock.products), icon: Package, note: 'In the catalogue', details: 'Current active catalogue, including drafts.', action: () => open(code, 'Products') }] : []),
    ...(pendingReturns !== null ? [{ label: 'Pending returns', value: quantity.format(pendingReturns), icon: RotateCcw, note: 'Open across all dates', details: 'Return requests waiting for review, receipt, inspection or confirmed refund.',
      action: () => open(code, 'Returns & refunds', 'pending', { dataset }) }] : []),
  ];
  const tasks = [
    ...(orders ? [{ label: 'Orders to pack', icon: Package, action: () => open(code, 'Orders', 'to_pack', { dataset }) }] : []),
    ...(stock ? [{ label: 'Low or out of stock', icon: Boxes, count: stock.low, action: () => open(code, 'Products', 'stock_attention') }] : []),
    ...(finance ? [{ label: 'Payment problems', icon: CircleAlert, count: finance.paymentProblems, action: () => open(code, 'Payments', undefined, { attention: true }) }] : []),
    ...(pendingReturns !== null ? [{ label: 'Review returns', icon: RotateCcw, count: pendingReturns, action: () => open(code, 'Returns & refunds', 'pending', {dataset}) }] : []),
  ];
  if (!metrics.length) return <div className="premium-empty"><Package /><strong>No business metrics assigned</strong><p>Use the navigation to open the tools available to your role.</p></div>;
  return <>
    <section className="premium-kpis" aria-label="Business figures">
      {metrics.map(metric => <article key={metric.label} className="premium-kpi" data-accent={'emphasis' in metric || undefined}>
        <button type="button" onClick={metric.action} title={metric.details} aria-label={metric.label + ': ' + metric.value + '. ' + metric.details}>
          <span className="premium-kpi-top"><metric.icon size={17} aria-hidden="true" /><ArrowUpRight size={15} aria-hidden="true" /></span>
          <span className="premium-kpi-label">{metric.label}</span>
          <strong key={metric.value}>{metric.value}</strong>
          <span className="premium-kpi-note">{metric.note}</span>
        </button>
      </article>)}
    </section>
    <div className="premium-main-grid">
      {(finance || orders) && <Performance data={data} />}
      <section className="premium-panel premium-priorities" aria-labelledby="dashboard-priorities">
        <div className="premium-panel-heading"><div><h3 id="dashboard-priorities">Needs attention</h3><p>Open a queue to see what’s next.</p></div></div>
        <ul>{tasks.map(task => <li key={task.label}><button type="button" onClick={task.action}>
          <span className="premium-task-icon"><task.icon size={17} aria-hidden="true" /></span><span>{task.label}</span>
          {'count' in task && <strong data-attention={Boolean(task.count)}>{task.count ?? 0}</strong>}<ArrowRight size={15} aria-hidden="true" />
        </button></li>)}</ul>
      </section>
    </div>
    {(orders || finance) && <div className="premium-insights-grid">
      {orders && <OrderStatus data={orders} />}
      {finance && <section className="premium-panel">
        <div className="premium-panel-heading"><div><h3>Popular products</h3><p>Units from confirmed sales, after recorded returns.</p></div></div>
        {finance.products.length ? <ol className="premium-products">{finance.products.map(product => <li key={product._id}>
          <span>{product.name}</span><strong>{quantity.format(product.quantity)}</strong>
          <progress aria-label={product.name + ' · units sold'} max={finance.products[0].quantity} value={product.quantity} />
        </li>)}</ol> : <div className="premium-inline-empty">Product rankings appear after verified sales.</div>}
      </section>}
      {finance && <section className="premium-panel premium-period-notes">
        <div className="premium-panel-heading"><div><h3>About these figures</h3><p>{currency} · {data.timeZone.replaceAll('_', ' ')}</p></div></div>
        <dl><div><dt>Verified refunds on these sales</dt><dd>{money(finance.refundTotal)}</dd></div><div><dt>Average net receipt</dt><dd>{finance.paidOrders ? money(Math.round(finance.netTotal / finance.paidOrders)) : '—'}</dd></div></dl>
        <p>Sales count on the day the payment was confirmed. Orders count on the day they were placed. Refunds reduce the original sale. Test and real figures are never mixed.</p>
      </section>}
    </div>}
    {(orders || finance) && <div className="premium-records-grid">
      {orders && <section className="premium-panel">
        <div className="premium-panel-heading"><div><h3>Recent orders</h3><p>Latest orders in this period.</p></div><button className="premium-view-all" onClick={() => open(code, 'Orders', 'all', orderFilter)}>View orders <ArrowRight size={15} /></button></div>
        {orders.recent.length ? <ul className="premium-records">{orders.recent.map(order => <li key={order._id}>
          <button onClick={() => open(code, 'Orders', 'all', { orderId: order._id, dataset })}>
            <span className="premium-task-icon"><ShoppingBag size={16} aria-hidden="true" /></span><span><strong>{order.reference}</strong><small>{adminDate(order.createdAt, data.timeZone)}</small></span>
            <span className="premium-state">{statuses[order.status] ?? 'Other'}</span><ArrowRight size={15} aria-hidden="true" />
          </button>
        </li>)}</ul> : <div className="premium-inline-empty">No orders were placed in this period.</div>}
      </section>}
      {finance && <section className="premium-panel">
        <div className="premium-panel-heading"><div><h3>Recent transactions</h3><p>Latest confirmed receipts in this period.</p></div><button className="premium-view-all" onClick={() => open(code, 'Payments', undefined, {...orderFilter, captured:true})}>View payments <ArrowRight size={15} /></button></div>
        {finance.recent.length ? <ul className="premium-records">{finance.recent.map(payment => <li key={payment._id}>
          <button onClick={() => open(code, 'Payments', undefined, { orderId: payment._id })}>
            <span className="premium-task-icon">{payment.refund ? <ArrowDownRight size={16} aria-hidden="true" /> : <CreditCard size={16} aria-hidden="true" />}</span>
            <span><strong>{payment.reference}</strong><small>{adminDate(payment.confirmedAt, data.timeZone)}{payment.refund > 0 && ' · refund recorded'}</small></span>
            <strong>{money(payment.totalPence - payment.refund)}</strong><ArrowRight size={15} aria-hidden="true" />
          </button>
        </li>)}</ul> : <div className="premium-inline-empty">No confirmed transactions in this period.</div>}
      </section>}
    </div>}
  </>;
}

function Performance({ data }: { data: Dashboard }) {
  const [requested, select] = useState<'net' | 'orders'>(data.finance ? 'net' : 'orders');
  const metric = data.finance ? requested : 'orders';
  const sales = metric === 'net';
  const available = sales ? Boolean(data.finance?.paidOrders) : Boolean(data.orders?.count);
  return <section className="premium-panel premium-performance" aria-labelledby="performance-heading">
    <div className="premium-panel-heading"><div><h3 id="performance-heading">Business performance</h3><p>{sales ? 'Confirmed sales after verified refunds' : 'Orders placed by local date'}</p></div>
      {data.finance && data.orders && <div className="premium-switch" role="group" aria-label="Chart metric">
        <button type="button" aria-pressed={sales} onClick={() => select('net')}>Net sales</button>
        <button type="button" aria-pressed={!sales} onClick={() => select('orders')}>Orders</button>
      </div>}
    </div>
    {available ? <>
      <Suspense fallback={<div className="premium-chart-empty" role="status">Loading chart…</div>}>
        <Trend data={data.series} metric={metric} currency={data.currency} />
      </Suspense>
      <details className="premium-chart-data"><summary>View daily figures</summary>
        <table><caption className="sr-only">{sales ? 'Daily net sales in ' + data.currency : 'Daily orders placed'}</caption>
          <thead><tr><th scope="col">Date</th><th scope="col">{sales ? 'Net sales' : 'Orders'}</th></tr></thead>
          <tbody>{data.series.map(point => <tr key={point.date}><th scope="row">{dayLabel(point.date)}</th>
            <td>{sales ? adminMoney(point.net ?? 0, data.currency) : quantity.format(point.orders ?? 0)}</td></tr>)}</tbody>
        </table>
      </details>
    </> : <div className="premium-chart-empty"><div><span><ChartNoAxesCombined size={23} aria-hidden="true" /></span>
      <strong>{sales ? 'No confirmed sales in this period' : 'No orders in this period'}</strong>
      <p>{sales ? 'Verified payments will appear here when they are recorded.' : 'Daily totals will appear after orders are placed.'}</p>
    </div></div>}
  </section>;
}

function OrderStatus({ data }: { data: NonNullable<Dashboard['orders']> }) {
  const { segments } = data.byStatus.filter(row => row.count > 0).reduce(({position, segments}, row) => {
    const end = position + row.count / data.count * 100;
    return { position:end, segments:[...segments,orderCategories[row.key].color + ' ' + position + '% ' + end + '%'] };
  }, { position:0, segments:[] as string[] });
  return <section className="premium-panel">
    <div className="premium-panel-heading"><div><h3>Order status</h3><p>Current status of orders placed in this period.</p></div></div>
    <div className="premium-distribution">
      {data.count > 0 && <div className="premium-donut" aria-hidden="true" style={{ background: 'conic-gradient(' + segments.join(', ') + ')' }}>
        <span><strong>{quantity.format(data.count)}</strong><small>orders</small></span>
      </div>}
      {data.count > 0 ? <ul aria-label="Order status counts">{data.byStatus.map(row => <li key={row.key}>
        <span style={{ background: orderCategories[row.key].color }} aria-hidden="true" />{orderCategories[row.key].name}<strong>{quantity.format(row.count)}</strong>
      </li>)}</ul> : <div className="premium-inline-empty">No order statuses to show yet.</div>}
    </div>
  </section>;
}
