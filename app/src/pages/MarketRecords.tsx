import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Mail, Tag, Users } from 'lucide-react';
import { AdminEmptyState, AdminNotice, AdminSkeleton, StatusBadge } from '@/components/admin/AdminUI';
import { SensitiveAccess } from '@/components/admin/SensitiveAccess';
import { api } from '@/lib/api';
import { marketNames, type MarketCode } from '@/lib/adminMarkets';
import { localDateInput,parseLocalDate } from '@/lib/adminRecords';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import { OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';

type RecordRow = { _id?:string; reference?:string; name?:string; subject?:string; email?:string; message?:string; status?:string; maskedContact?:string; orders?:number; lastOrder?:string; createdAt?:string; updatedAt?:string; code?:string; discountPercent?:number; minimumPence?:number; startsAt?:string;endsAt?:string;revision?:number; sandbox?:boolean; linkedOrder?:{reference:string} };
const routes:Record<string,string> = {'Customers':'customers','Contact enquiries':'enquiries','Promotions':'promotions'};
const icons = { customers:Users, enquiries:Mail, promotions:Tag };
const iconsFor = (kind:string) => icons[kind as keyof typeof icons];
const recordQueues: Record<string,[string,string]> = {enquiries:['open','Open enquiries'],promotions:['drafts','Promotion drafts']};
export default function MarketRecords({ market, page, owner, canSupport, initialQueue='' }: {market:MarketCode; page:string; owner?:boolean; canSupport?:boolean; initialQueue?:string}) {
  const kind=routes[page];
  const endpoint = '/admin/markets/'+market+'/'+kind;
  const [items,setItems]=useState<RecordRow[]>();
  const [total,setTotal]=useState(0);
  const [index,setIndex]=useState(1);
  const [queue,setQueue]=useState(initialQueue);
  const queueOption=recordQueues[kind];
  const [version,refresh]=useState(0);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState<string>();
  const [edit,setEdit]=useState<RecordRow>();
  const [promotion,setPromotion]=useState<RecordRow>();
  useEffect(()=>{
    const controller=new AbortController();
    void api<{items:RecordRow[];total?:number}>(endpoint+'?'+new URLSearchParams({page:String(index),queue}),'GET',undefined,{},controller.signal).then(result=>{
      if(!controller.signal.aborted){setItems(result.items);setTotal(result.total || 0);}
    }).catch(error=>{if(!controller.signal.aborted){setError(error.message);setItems([]);}});
    return ()=>controller.abort();
  },[endpoint,index,queue,version]);
  async function mutate(path:string,method:string,body:object) {
    if(busy)return false;
    setBusy(true);setError('');setNotice('');
    try{await api(endpoint+path,method,body);setNotice('Changes saved.');setEdit(undefined);refresh(value=>value+1);return true;}
    catch(error){setError((error as Error).message);return false;}
    finally{setBusy(false);}
  }
  async function promote(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const element=event.currentTarget,form=new FormData(element);
    const startsAt=parseLocalDate(String(form.get('startsAt'))),endsAt=parseLocalDate(String(form.get('endsAt')));
    if(!startsAt||!endsAt||endsAt<=startsAt){setError('Enter valid dates. The end time must be after the start time.');return;}
    const editing=Boolean(promotion?._id);
    if(await mutate(editing?'/'+promotion?._id:'',editing?'PATCH':'POST',{name:form.get('name'),code:form.get('code'),discountPercent:Number(form.get('percent')),minimumPence:Math.round(Number(form.get('minimum'))*100),startsAt:startsAt.toISOString(),endsAt:endsAt.toISOString(),...(editing?{revision:promotion?.revision??0}:{})})){
      setPromotion(undefined);element.reset();
    }
  }
  const unit=market==='GB'?'GBP':'BDT';
  return <div className="market-workspace">
    {error&&<AdminNotice error>{error}</AdminNotice>}{notice&&<AdminNotice>{notice}</AdminNotice>}
    <section className="market-card"><div className="final-section-head"><div><h2>{marketNames[market]+' '+(kind==='promotions'?'discounts':kind==='enquiries'?'customer inbox':'customers')}</h2>
      <p>{kind==='customers'?'Contacts are masked and based on local order history.':kind==='enquiries'?'Open an enquiry to view protected contact details.':'Draft local offers for owner review.'}</p></div>
      {kind==='promotions'&&<button type="button" className="adm-button-primary" onClick={()=>setPromotion({})}>New discount</button>}</div>
      {queueOption&&<div className="adm-tabs" role="group" aria-label="Record views">{[['','All records'],queueOption].map(([key,label])=><button type="button" key={key} aria-pressed={queue===key} onClick={()=>{if(key!==queue){setQueue(key);setIndex(1);setItems(undefined);setSelected(undefined);setEdit(undefined);setPromotion(undefined);setError('');}}}>{label}</button>)}</div>}
      {!items?<AdminSkeleton label="Loading records"/>:!items.length?<AdminEmptyState icon={iconsFor(kind)} title={queue?'No records match this queue':'No records in this market'} description={queue?'Choose All records to see the rest of this market.':'New records for this market will appear here.'}/>:
        <ul className="staff-audit-feed">{items.map((item,i)=><li key={item._id || i}>
          <div><strong>{item.reference || item.code || (item.maskedContact ? item.maskedContact : 'Enquiry '+item._id?.slice(-6).toUpperCase())}</strong>
            <small>{item.name || (typeof item.orders==='number' ? item.orders+' orders' : '')}{item.sandbox?' · Sandbox':''}</small></div>
          <div>{item.status&&<StatusBadge value={item.status}/>}
            {(item.createdAt || item.updatedAt || item.lastOrder) && <small>{new Date((item.createdAt || item.updatedAt || item.lastOrder)!).toLocaleDateString('en-GB')}</small>}</div>
          {kind==='enquiries' && canSupport && <button className="adm-button" onClick={()=>setSelected(item._id)}>Open enquiry<ArrowRight size={15}/></button>}
          {kind==='promotions'&&<div className="staff-actions">{item.status==='draft'&&<button className="adm-button" onClick={()=>{setEdit(undefined);setPromotion(item);}}>Edit draft</button>}
            {owner&&<button className="adm-button" onClick={()=>{setPromotion(undefined);setEdit(item);}}>{item.status==='draft'?'Review for approval':'Unpublish'}</button>}</div>}
        </li>)}</ul>}
      {kind==='customers' && total>25 && <div className="staff-actions"><button className="adm-button" disabled={index<=1} onClick={()=>setIndex(index-1)}>Previous</button><button className="adm-button" disabled={index*25>=total} onClick={()=>setIndex(index+1)}>Next</button></div>}
    </section>
    {selected&&<CountryRecordDrawer title="Customer enquiry" description={marketNames[market]} close={()=>{setSelected(undefined);refresh(value=>value+1);}}>
      <SensitiveAccess title="Verify to open enquiry"><Enquiry id={selected} endpoint={endpoint} onClose={()=>{setSelected(undefined);refresh(value=>value+1);}}/></SensitiveAccess>
    </CountryRecordDrawer>}
    {edit && <CountryRecordDrawer title={edit.status==='draft'?'Approve discount':'Unpublish discount'} description={edit.code||marketNames[market]} busy={busy} close={()=>setEdit(undefined)} className="final-edit-drawer">
      {error&&<AdminNotice error>{error}</AdminNotice>}
      <form className="market-form" autoComplete="off" onSubmit={event=>{
        event.preventDefault();const form=new FormData(event.currentTarget);
        void mutate('/'+edit._id+'/approval','PATCH',{status:edit.status==='draft'?'approved':'draft',ownerPassword:form.get('password'),revision:edit.revision??0});
      }}><fieldset>
        <OwnerPasswordField name="password"/>
        <div className="market-form-actions"><button className="adm-button" type="button" onClick={()=>setEdit(undefined)}>Cancel</button> <button className="adm-button-primary" disabled={busy}>Confirm change</button></div>
      </fieldset></form></CountryRecordDrawer>}
    {kind==='promotions'&&promotion&&<CountryRecordDrawer title={promotion._id?'Edit discount draft':'New discount draft'} description={marketNames[market]+' · '+unit} busy={busy} close={()=>setPromotion(undefined)} guardChanges className="final-edit-drawer">
      {error&&<AdminNotice error>{error}</AdminNotice>}
      <form key={promotion._id??'new'} className="market-form" autoComplete="off" onSubmit={promote}><fieldset disabled={busy}>
      <label>Offer name<input name="name" defaultValue={promotion?.name} maxLength={120} required/></label><label>Code<input name="code" defaultValue={promotion?.code} pattern="[A-Za-z0-9\-]{1,32}" required/></label><label>Discount (%)<input type="number" name="percent" defaultValue={promotion?.discountPercent} min={1} max={100} required/></label>
      <label>Minimum spend ({unit})<input type="number" name="minimum" min={0} step="0.01" defaultValue={(promotion?.minimumPence??0)/100} required/></label><label>Starts<input type="datetime-local" name="startsAt" defaultValue={localDateInput(promotion?.startsAt)} required/></label><label>Ends<input type="datetime-local" name="endsAt" defaultValue={localDateInput(promotion?.endsAt)} required/></label>
      <div className="market-form-actions"><button className="adm-button-primary" disabled={busy}>Save draft</button></div></fieldset></form></CountryRecordDrawer>}
  </div>;
}
function Enquiry({id,endpoint,onClose}:{id:string;endpoint:string;onClose:()=>void}) {
  const [record,setRecord]=useState<RecordRow>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void api<RecordRow>(endpoint+'/'+id,'GET',undefined,{},controller.signal).then(setRecord).catch(error=>{if(!controller.signal.aborted)setError(error.message);});
    return ()=>controller.abort();
  },[id,endpoint]);
  return <section className="market-card"><h2>{record?.subject || 'Customer enquiry'}</h2>{error&&<AdminNotice error>{error}</AdminNotice>}
    {record&&<><p><strong>{record.name}</strong> · {record.email}</p><p className="staff-enquiry-message">{record.message}</p>
      {record.linkedOrder&&<p>Linked order <strong>{record.linkedOrder.reference}</strong></p>}
      <details><summary>{record.linkedOrder?'Change linked order':'Link an order'}</summary>
        <form className="market-form market-policy-form" onSubmit={async event=>{
          event.preventDefault();
          const reference=new FormData(event.currentTarget).get('reference');
          setBusy(true);setError('');
          try {const result=await api<{linkedOrder:{reference:string}}>(endpoint+'/'+id+'/order-link','PATCH',{reference});setRecord(current=>current?{...current,linkedOrder:result.linkedOrder}:current);}
          catch(failure){setError((failure as Error).message);}
          finally{setBusy(false);}
        }}>
          <label>Order reference<input name="reference" maxLength={100} required/></label>
          <button className="adm-button" disabled={busy}>Link order</button>
        </form>
      </details></>}
    <div className="staff-actions"><button className="adm-button" onClick={onClose}>Close enquiry</button>{record&&<button disabled={busy} className="adm-button-primary" onClick={async()=>{
      setBusy(true);try{await api(endpoint+'/'+id,'PATCH',{status:record.status==='resolved'?'open':'resolved'});onClose();}
      catch(error){setError((error as Error).message);}finally{setBusy(false);}
    }}>{record.status==='resolved'?'Reopen enquiry':'Mark resolved'}</button>}</div>
  </section>;
}
