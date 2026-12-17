import {useEffect,useState} from 'react';
import {AdminEmptyState,AdminNotice,AdminSkeleton} from '@/components/admin/AdminUI';
import {adminMoney} from '@/components/admin/admin-format';
import {api} from '@/lib/api';
import {marketNames,type MarketCode} from '@/lib/adminMarkets';

type Count = {_id:string;count:number};
type Report = {currency:string;outstanding:number;sales:{paid:number;gross:number;discounts:number;refunds:number;net:number};statuses:Count[];payment:Count[];products:{_id:string;name:string;quantity:number}[]};
const count=new Intl.NumberFormat('en-GB');

export default function AdminMarketAnalytics({market}:{market:MarketCode}) {
  const [days,setDays]=useState('30'),[refresh,setRefresh]=useState(0),[report,setReport]=useState<Report>(),[error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    void api<Report>(`/admin/markets/${market}/analytics?days=${days}`,'GET',undefined,{},controller.signal)
      .then(value=>{if(!controller.signal.aborted)setReport(value);})
      .catch(reason=>{if(!controller.signal.aborted)setError(reason.message);});
    return ()=>controller.abort();
  },[market,days,refresh]);
  return <div className="market-workspace">
    <div className="market-overview-intro"><p>Recorded performance for {marketNames[market]}. Figures use the local currency and market day.</p><label>Reporting period <select value={days} onChange={event=>{setReport(undefined);setError('');setDays(event.target.value);}}>{[7,30,90].map(day=><option key={day} value={day}>Last {day} days</option>)}</select></label></div>
    {error?<AdminNotice error>{error} <button className="adm-button" onClick={()=>{setError('');setRefresh(value=>value+1);}}>Try again</button></AdminNotice>:!report?<AdminSkeleton label="Loading market analytics"/>:<>
      <section className="market-card"><h2>Verified sales</h2><p>Net sales are paid merchandise less discounts and verified refunds. Delivery, tax and unpaid COD are excluded.</p>
        <dl className="market-report-totals">{[['Net sales',report.sales.net],['Gross merchandise sales',report.sales.gross],['Discounts',report.sales.discounts],['Verified refunds',report.sales.refunds]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{adminMoney(Number(value),report.currency)}</dd></div>)}</dl>
        <p>{count.format(report.sales.paid)} confirmed paid orders in this period. {count.format(report.outstanding)} COD orders currently awaiting reconciliation.</p>
        <p>Merchant payout data is unavailable until a verified provider shares settlement records.</p>
      </section>
      {report.statuses.length?<div className="market-detail-grid"><CountList title="Order statuses" items={report.statuses}/><CountList title="Payment states" items={report.payment}/></div>:<AdminEmptyState title="No orders in this period" description="Recorded orders and payment activity will appear here after launch."/>}
      {report.products.length>0&&<CountList title="Best-selling products by units" items={report.products.map(item=>({_id:item.name,count:item.quantity}))}/>}
    </>}
  </div>;
}
function CountList({title,items}:{title:string;items:Count[]}) {
  return <section className="market-card"><h2>{title}</h2><dl className="market-report-counts">{items.map(({_id,count:value},index)=><div key={`${_id}-${index}`}><dt>{_id?.replaceAll('_',' ')||'Unknown'}</dt><dd>{count.format(value)}</dd></div>)}</dl></section>;
}
