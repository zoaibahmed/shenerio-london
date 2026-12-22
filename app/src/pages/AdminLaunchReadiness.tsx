import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, CircleDashed } from 'lucide-react';
import { AdminNotice, AdminSkeleton } from '@/components/admin/AdminUI';
import { api } from '@/lib/api';
import { marketNames, type MarketCode } from '@/lib/adminMarkets';
import './AdminMarkets.css';

type State='ready'|'missing'|'sandbox'|'external'|'review';
type LaunchReport={code:MarketCode;currency:string;liveCheckout:boolean;checks:{id:string;title:string;state:State;detail:string;target?:string}[]};
const states:Record<State,string>={ready:'Done',missing:'To do',sandbox:'Test only',external:'To do',review:'Optional'};

export default function AdminLaunchReadiness({codes,open,canOpen}:{codes:MarketCode[];open:(code:MarketCode,target:string)=>void;canOpen:(code:MarketCode,target:string)=>boolean}) {
  const [reports,setReports]=useState<LaunchReport[]>();
  const [error,setError]=useState('');
  const [version,refresh]=useState(0);
  const marketKey=codes.join(',');
  useEffect(()=>{
    const abort=new AbortController();
    void Promise.all(marketKey.split(',').filter(Boolean).map(code=>api<LaunchReport>('/admin/markets/'+code+'/launch-readiness','GET',undefined,{},abort.signal)))
      .then(result=>{if(!abort.signal.aborted)setReports(result)})
      .catch(error=>{if(!abort.signal.aborted)setError(error.message)});
    return ()=>abort.abort();
  },[marketKey,version]);
  function retry(){setError('');setReports(undefined);refresh(value=>value+1);}
  if(error)return <AdminNotice error>{error} <button type="button" className="adm-text-button" onClick={retry}>Retry</button></AdminNotice>;
  if(!reports)return <AdminSkeleton label="Checking market readiness"/>;
  return <div className="market-workspace">
    <div className="market-intro"><div><strong>Checkout readiness</strong><p>Review payment, delivery and store details for each country.</p></div><button className="adm-button" onClick={retry}>Refresh</button></div>
    {!reports.length&&<AdminNotice>No market has been assigned to your account.</AdminNotice>}
    <div className="market-summary-grid">
      {reports.map(report=><section className="market-card market-launch-card" key={report.code}>
        <header><h2>{marketNames[report.code]}</h2><p>{report.currency} · {report.liveCheckout?'Live card checkout available':'Live card checkout closed'} · {report.checks.filter(row=>row.state!=='ready').length} items to review</p></header>
        <ul className="market-launch-checks">{report.checks.map(row=><li key={row.id}>
          {row.state==='ready'?<CheckCircle2 size={17} aria-hidden="true"/>:<CircleDashed size={17} aria-hidden="true"/>}
          <div><div className="market-launch-label"><strong>{row.title}</strong><span data-state={row.state}>{states[row.state]}</span></div><p>{row.detail}</p>
            {row.target&&canOpen(report.code,row.target)&&<button className="adm-text-button" onClick={()=>open(report.code,row.target!)}>{row.target}<ArrowRight size={14} aria-hidden="true"/></button>}
          </div>
        </li>)}</ul>
      </section>)}
    </div>
  </div>;
}
