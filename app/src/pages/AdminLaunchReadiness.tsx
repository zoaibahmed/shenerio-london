import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, CircleDashed } from 'lucide-react';
import { AdminNotice, AdminSkeleton } from '@/components/admin/AdminUI';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import { OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';
import { api } from '@/lib/api';
import { marketNames, type MarketCode } from '@/lib/adminMarkets';
import './AdminMarkets.css';

type State='ready'|'missing'|'sandbox'|'external'|'review';
type Action='sendEmail'|'verifyEmail'|'approve'|'pause';
type LaunchReport={code:MarketCode;currency:string;liveCheckout:boolean;checks:{id:string;title:string;state:State;detail:string;target?:string}[];
  launchControl?:{enabled:boolean;canApprove:boolean;canTestEmail:boolean;approval?:{reference:string}}};
const states:Record<State,string>={ready:'Recorded',missing:'Missing information',sandbox:'Sandbox only',external:'External dependency',review:'Owner review'};
const actions:Record<Action,{label:string;description:string;success:string}>={
  sendEmail:{label:'Send launch email',description:'Send a verification code to your owner inbox using the configured order sender.',success:'Check your owner inbox and enter the code within ten minutes.'},
  verifyEmail:{label:'Verify email receipt',description:'Enter the six-digit code from the order sender.',success:'Order email receipt verified.'},
  approve:{label:'Record launch approval',description:'Approve the reviewed UK release. Live card checkout remains closed until you enable it in Payment Setup.',success:'Approval recorded. Use Payment Setup when you are ready to enable live card checkout.'},
  pause:{label:'Pause UK launch',description:'Close new UK card checkout and clear this release approval. Existing payments can still be managed.',success:'UK live card checkout is closed and release approval was cleared.'},
};

export default function AdminLaunchReadiness({codes,open,canOpen}:{codes:MarketCode[];open:(code:MarketCode,target:string)=>void;canOpen:(code:MarketCode,target:string)=>boolean}) {
  const [reports,setReports]=useState<LaunchReport[]>();
  const [error,setError]=useState('');
  const [version,refresh]=useState(0);
  const [action,setAction]=useState<Action>();
  const [busy,setBusy]=useState(false);
  const [actionError,setActionError]=useState('');
  const [notice,setNotice]=useState('');
  const marketKey=codes.join(',');
  useEffect(()=>{
    const abort=new AbortController();
    void Promise.all(marketKey.split(',').filter(Boolean).map(code=>api<LaunchReport>('/admin/markets/'+code+'/launch-readiness','GET',undefined,{},abort.signal)))
      .then(result=>{if(!abort.signal.aborted)setReports(result)})
      .catch(error=>{if(!abort.signal.aborted)setError(error.message)});
    return ()=>abort.abort();
  },[marketKey,version]);
  function retry(){setError('');setReports(undefined);refresh(value=>value+1);}
  function choose(next:Action){setActionError('');setAction(next);}
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!action||busy)return;
    const values=Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setActionError('');
    try {
      const result=await api<{verified?:boolean}>('/admin/markets/GB/launch-control','POST',{action,...values});
      setNotice(action==='sendEmail'&&result.verified?'Order email receipt already verified.':actions[action].success);
      setAction(undefined);
      refresh(value=>value+1);
    } catch(error){setActionError(error instanceof Error?error.message:'The change could not be saved. Try again.');}
    finally{setBusy(false);}
  }
  if(error)return <AdminNotice error>{error} <button type="button" className="adm-text-button" onClick={retry}>Retry</button></AdminNotice>;
  if(!reports)return <AdminSkeleton label="Checking market readiness"/>;
  return <div className="market-workspace">
    <div className="market-intro"><div><strong>Checkout readiness</strong><p>Review payment, delivery and store details for each country.</p></div><button className="adm-button" onClick={retry}>Refresh</button></div>
    {notice&&<div role="status"><AdminNotice>{notice}</AdminNotice></div>}
    {!reports.length&&<AdminNotice>No market has been assigned to your account.</AdminNotice>}
    <div className="market-summary-grid">
      {reports.map(report=><section className="market-card market-launch-card" key={report.code}>
        <header><h2>{marketNames[report.code]}</h2><p>{report.currency} · {report.liveCheckout?'Live card checkout available':'Live card checkout closed'} · {report.checks.filter(row=>row.state!=='ready').length} items to review</p></header>
        {report.launchControl?.enabled&&<div className="country-row-actions">
          {report.launchControl.canTestEmail&&<><button className="adm-button" onClick={()=>choose('sendEmail')}>Send launch email</button><button className="adm-button" onClick={()=>choose('verifyEmail')}>Verify email receipt</button></>}
          {report.launchControl.canApprove&&!report.launchControl.approval&&<button className="adm-button-primary" onClick={()=>choose('approve')}>Record launch approval</button>}
          {(report.launchControl.approval||report.liveCheckout)&&<button className="adm-button" onClick={()=>choose('pause')}>Pause UK launch</button>}
        </div>}
        <ul className="market-launch-checks">{report.checks.map(row=><li key={row.id}>
          {row.state==='ready'?<CheckCircle2 size={17} aria-hidden="true"/>:<CircleDashed size={17} aria-hidden="true"/>}
          <div><div className="market-launch-label"><strong>{row.title}</strong><span data-state={row.state}>{states[row.state]}</span></div><p>{row.detail}</p>
            {row.target&&canOpen(report.code,row.target)&&<button className="adm-text-button" onClick={()=>open(report.code,row.target!)}>{row.target}<ArrowRight size={14} aria-hidden="true"/></button>}
          </div>
        </li>)}</ul>
      </section>)}
    </div>
    {action&&<CountryRecordDrawer title={actions[action].label} description={actions[action].description} busy={busy} close={()=>setAction(undefined)}>
      <form className="market-form" autoComplete="off" onSubmit={submit}>
        {actionError&&<AdminNotice error>{actionError}</AdminNotice>}
        {action==='approve'&&<label>Approval reference<input name="reference" required maxLength={120} placeholder="Approved release review reference"/></label>}
        {action==='verifyEmail'&&<label>Email verification code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required/></label>}
        <OwnerPasswordField name="password" label="Current owner password" disabled={busy}/>
        <div className="country-row-actions"><button className={action==='pause'?'adm-button-danger':'adm-button-primary'} disabled={busy}>{busy?'Working…':actions[action].label}</button><button className="adm-button" type="button" disabled={busy} onClick={()=>setAction(undefined)}>Cancel</button></div>
      </form>
    </CountryRecordDrawer>}
  </div>;
}
