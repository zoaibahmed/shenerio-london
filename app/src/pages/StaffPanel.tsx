import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Search, Shield, UserPlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { AdminEmptyState, AdminNotice, AdminPagination, AdminSkeleton } from '@/components/admin/AdminUI';
import { SensitiveAccess } from '@/components/admin/SensitiveAccess';
import { marketNames, marketRoles, roleDescriptions, type MarketCode } from '@/lib/adminMarkets';
import { OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';
import './StaffSecurity.css';

type Assignments = Partial<Record<MarketCode, string[]>>;
type Person = { _id: string; name?: string; email: string; role: string; staffStatus?: string; globalAccess?: boolean; assignments: Assignments;lastSignedInAt?:string };
type Mode = 'invite' | 'profile' | 'permissions' | 'security' | 'activity';
const countries = Object.keys(marketNames) as MarketCode[];
const labels: Record<string,string> = { invited:'Invitation pending', recovery:'Recovery pending', active:'Active', suspended:'Suspended' };
const actionLabels: Record<string,string> = { sendInvite:'Send a new invitation', recover:'Reset staff sign-in', revoke:'Sign out all sessions', suspend:'Suspend account', activate:'Reactivate account' };
const actions:Record<string,string>={
  'orders.read':'View orders','orders.update':'Process orders','orders.pack':'Pick and pack orders','orders.dispatch':'Record courier handover','orders.address':'View delivery addresses after verifying identity',
  'returns.manage':'Manage returns','stock.read':'View stock','stock.adjust':'Adjust stock','stock.receive':'Receive stock','warehouse.write':'Edit warehouse details','shipping.read':'View delivery settings',
  'catalog.read':'View the product catalogue','catalog.write':'Draft local website listings','prices.write':'Change selling prices','customers.masked':'View masked customer records',
  'support.read':'View customer enquiries','support.write':'Manage customer enquiries','finance.read':'View protected finance records','finance.collect':'Confirm eligible payments','refund.approve':'Approve eligible refunds',
  'payments.read':'View payment setup status','promotions.read':'View discounts','promotions.write':'Draft discounts','market.status':'View store readiness',
  'transaction.order':'View the payment linked to an order','transaction.returns':'View payments linked to return cases','returns.request':'Open a customer request from an order',
};

function Drawer({ title, description, close, restoreFocus, children }: { title:string; description:string; close:()=>void; restoreFocus:()=>void; children:ReactNode }) {
  return <Dialog.Root open onOpenChange={open=>{if(!open)close()}}><Dialog.Portal>
    <Dialog.Overlay className="adm-dialog-overlay"/>
    <Dialog.Content className="adm-record-drawer adm-staff-drawer" onCloseAutoFocus={event=>{event.preventDefault();requestAnimationFrame(restoreFocus);}}>
      <Dialog.Close className="adm-dialog-close" aria-label="Close"><X size={20}/></Dialog.Close>
      <header><Dialog.Title>{title}</Dialog.Title><Dialog.Description>{description}</Dialog.Description></header>
      {children}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
function Permissions({ value, onChange, advanced }: {value:Assignments;onChange:(assignments:Assignments)=>void;advanced:boolean}) {
  const [code,setCode]=useState<MarketCode>(()=>countries.find(market=>value[market]?.length)??'GB');
  return <div className="staff-permissions">
    <div className="staff-market-choice" role="group" aria-label="Choose market to edit">
      {countries.map(market=><button type="button" className="adm-button" key={market} aria-pressed={code===market} onClick={()=>setCode(market)}>
        {marketNames[market]} <span aria-label={(value[market]?.length??0)+' assigned roles'}>{value[market]?.length??0}</span>
      </button>)}
    </div>
    <fieldset><legend>{marketNames[code]}</legend><div className="staff-permissions-grid">
    {marketRoles.filter(role=>advanced||['products','orders','returns'].includes(role)).map(role=><label key={role} className="staff-role-option">
      <input type="checkbox" checked={value[code]?.includes(role) ?? false} onChange={event=>{
        const roles=value[code] || [];
        onChange({...value,[code]:event.target.checked ? [...roles,role] : roles.filter(item=>item!==role)});
      }}/><span><strong>{roleDescriptions[role][0]}</strong><small>{roleDescriptions[role][1]}</small></span>
    </label>)}
    </div></fieldset>
  </div>;
}
export default function StaffPanel({securityOnly=false,rolesOnly=false}:{securityOnly?:boolean;rolesOnly?:boolean}) {
  const [people,setPeople] = useState<Person[]>();
  const [revision,refresh] = useState(0);
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('');
  const [page,setPage]=useState(1),[total,setTotal]=useState(0),[limit,setLimit]=useState(20);
  const [grants,setGrants]=useState<Record<string,readonly string[]>>({});
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [mode,setMode] = useState<Mode>();
  const [selected,setSelected] = useState<Person>();
  const [assignments,setAssignments] = useState<Assignments>({});
  const [action,setAction] = useState('revoke');
  const [dirty,setDirty] = useState(false);
  const [discard,setDiscard] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const discardChoice = useRef<HTMLButtonElement | null>(null);
  const cancel = useRef<HTMLButtonElement | null>(null);
  useEffect(()=>{
    if(discard)discardChoice.current?.focus();
  },[discard]);
  useEffect(()=>{
    const controller = new AbortController();
    const timer=window.setTimeout(()=>{
      const search=new URLSearchParams({q:query,status:filter,page:String(page)});
      void api<{items:Person[];total:number;limit:number;roleGrants:Record<string,readonly string[]>}>('/admin/staff?'+search,'GET',undefined,{},controller.signal)
        .then(data=>{if(!controller.signal.aborted){setPeople(data.items);setTotal(data.total);setLimit(data.limit);setGrants(data.roleGrants);}})
        .catch(error=>{if(!controller.signal.aborted)setError(error.message)});
    },150);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[revision,query,filter,page]);
  function edit(source:HTMLElement, next:Mode, person?:Person) {
    trigger.current = source;
    setDirty(false);
    setDiscard(false);
    setError(''); setNotice(''); setSelected(person); setMode(next); setAssignments(person?.assignments || {});
    setAction(person?.staffStatus === 'invited' || person?.staffStatus === 'recovery' ? 'sendInvite' : 'revoke');
  }
  function restoreFocus() {
    if(trigger.current?.isConnected) trigger.current.focus({preventScroll:true});
  }
  function dismiss() {
    setMode(undefined);
    setError('');
    setDiscard(false);
  }
  function keepEditing() {
    setDiscard(false);
    requestAnimationFrame(()=>cancel.current?.focus());
  }
  function close() {
    if(busy)return;
    if(discard) keepEditing();
    else if(dirty) setDiscard(true);
    else dismiss();
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(busy)return;
    setError('');setNotice('');
    const input = new FormData(event.currentTarget), ownerPassword = input.get('ownerPassword');
    if(mode==='invite' && !countries.some(code=>assignments[code]?.length)) {setError('Assign at least one market role.');return;}
    setBusy(true);
    try {
      if(mode==='invite') await api('/admin/staff','POST',{name:input.get('name'),email:input.get('email'),assignments,ownerPassword});
      else if(mode==='permissions') await api('/admin/markets/staff/'+selected?._id,'PATCH',{assignments,ownerPassword});
      else await api('/admin/staff/'+selected?._id+'/security','POST',{action,email:input.get('replacementEmail') || undefined,ownerPassword});
      setNotice(mode==='invite'?'Staff invitation sent.':mode==='permissions'?'Permissions updated. Previous sessions were revoked.':'Staff security action saved.');
      setDirty(false);setMode(undefined);refresh(value=>value+1);
    } catch(error) {setError((error as Error).message);refresh(value=>value+1);}
    finally {setBusy(false);}
  }
  const selectableTabs: [Mode,string][]=[['profile','Profile'],['permissions','Roles & Country Access'],['security','Security'],['activity','Activity']];
  const savedName=selected?.name||selected?.email||'Staff details';
  return <div className="adm-team-workspace market-workspace">
    <div className="adm-module-header"><p>{securityOnly?'Review staff access state, revoke sessions and manage account recovery.':rolesOnly?'Choose what each team member can do in the UK and Bangladesh.':'Invite individual staff and control their access by market.'}</p>{!securityOnly&&!rolesOnly&&<button className="adm-button-primary" onClick={event=>edit(event.currentTarget,'invite')}><UserPlus size={16}/>Invite staff</button>}</div>
    {error && !mode && <AdminNotice error>{error}</AdminNotice>}{notice && <AdminNotice>{notice}</AdminNotice>}
    <section className="adm-record-surface">
        <div className="adm-record-toolbar"><label className="adm-record-search"><Search size={16}/><input aria-label="Search staff" placeholder="Name or email" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/></label>
        <select aria-label="Staff account status" value={filter} onChange={event=>{setFilter(event.target.value);setPage(1);}}><option value="">All states</option>{Object.entries(labels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select>
      </div>
      {!people&&!error ? <AdminSkeleton label="Loading staff accounts"/> : !people?.length ? <AdminEmptyState title="No staff match this view" description="Adjust the filters or invite a team member."/> :
        <ul className="staff-directory">{people.map(person=><li key={person._id}>
          <div className="staff-identity"><span className="adm-person-avatar" aria-hidden="true">{(person.name || person.email).slice(0,2).toUpperCase()}</span><div><strong>{person.name || person.email}</strong><small>{person.email}</small></div></div>
          <div className="staff-assigned">{person.role==='SUPER_ADMIN' ? <span>Global owner</span> : person.globalAccess ? <span>Delegated global administrator</span> :
            countries.filter(code=>person.assignments[code]?.length).map(code=><span key={code}>{marketNames[code]} <small>{person.assignments[code]?.map(role=>roleDescriptions[role]?.[0] || role).join(', ')}</small></span>)}
            {person.role!=='SUPER_ADMIN' && !person.globalAccess && !countries.some(code=>person.assignments[code]?.length) && <span>Awaiting market assignment</span>}</div>
          <div><span className="adm-access-badge"><Shield size={14}/>{labels[person.staffStatus || 'active']}</span><small className="final-staff-date">{person.lastSignedInAt?'Last sign-in '+new Date(person.lastSignedInAt).toLocaleDateString('en-GB'):'No recorded sign-in'}</small></div>
          <div className="staff-actions"><button className="adm-button" onClick={event=>edit(event.currentTarget,rolesOnly&&person.role!=='SUPER_ADMIN'&&!person.globalAccess?'permissions':securityOnly&&person.role!=='SUPER_ADMIN'?'security':'profile',person)}>View staff<span className="sr-only"> {person.name||person.email}</span><ArrowRight size={14}/></button></div>
        </li>)}</ul>}
    </section>
    <AdminPagination page={page} total={total} limit={limit} onPage={setPage}/>
    {mode && <Drawer title={mode==='invite'?'Invite staff':savedName} description={mode==='invite'?'Staff choose a password from a one-time email link. Sign-in also requires an email code.':selected?.email||''} close={close} restoreFocus={restoreFocus}>
      {error && <AdminNotice error>{error}</AdminNotice>}
      {selected&&<div className="adm-tabs final-record-tabs" role="group" aria-label="Staff details">
        {selectableTabs.filter(([tab])=>(tab!=='permissions'||selected.role!=='SUPER_ADMIN'&&!selected.globalAccess)&&(tab!=='security'||selected.role!=='SUPER_ADMIN'))
          .map(([tab,label])=><button key={tab} type="button" aria-pressed={mode===tab} disabled={busy||dirty&&mode!==tab} onClick={()=>{setMode(tab);setError('');}}>{label}</button>)}
      </div>}
      {mode==='profile'&&selected&&<dl className="country-stock-stats">
        <div><dt>Status</dt><dd>{labels[selected.staffStatus||'active']}</dd></div>
        <div><dt>Access</dt><dd>{selected.role==='SUPER_ADMIN'?'Owner · both countries':selected.globalAccess?'Delegated administrator':'Assigned country roles'}</dd></div>
        <div><dt>Last sign-in</dt><dd>{selected.lastSignedInAt?new Date(selected.lastSignedInAt).toLocaleString('en-GB'):'No recorded sign-in'}</dd></div>
        <div><dt>Sign-in protection</dt><dd>Verified staff sign-in required</dd></div>
      </dl>}
      {mode==='activity'&&selected&&<StaffAudit staff={selected._id}/>}
      {['invite','permissions','security'].includes(mode)&&<form key={mode} onSubmit={submit} autoComplete="off" onChange={event=>{if((event.target as HTMLInputElement).name!=='ownerPassword')setDirty(true);}} className="adm-staff-form">
        {mode==='invite' && <div className="staff-invite-identities"><label>Full name<input name="name" autoComplete="name" maxLength={120} required/></label><label>Staff email<input type="email" name="email" autoComplete="off" maxLength={254} required/></label></div>}
        {mode!=='security' ? <><h3>Market roles</h3><p>Choose roles independently for each country. Saving changes signs the staff member out of their previous sessions.</p><Permissions value={assignments} onChange={setAssignments} advanced={rolesOnly}/>
          <section className="staff-preview"><h3>Effective access</h3>{countries.map(code=>{
            const allowed=new Set((assignments[code]??[]).flatMap(role=>grants[role]??[]));
            return <div key={code}><strong>{marketNames[code]}</strong>
              {allowed.size?<><ul>{Array.from(allowed).map(actionName=><li key={actionName}>{actions[actionName]??'View approved country setup'}</li>)}</ul>
                <small>{allowed.has('refund.approve')?'Provider credentials and team permissions remain owner-only.':'Refund approval, provider credentials and team permissions remain restricted.'}</small></>:<small>No access</small>}</div>;
          })}</section></> : <>
          <label>Security action<select value={action} onChange={event=>setAction(event.target.value)}>
            {Object.entries(actionLabels).filter(([value])=>value==='activate' ? selected?.staffStatus==='suspended' : value==='sendInvite' ? ['invited','recovery'].includes(selected?.staffStatus || '') : value==='suspend' ? selected?.staffStatus!=='suspended' : true).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></label>
          {action==='recover' && <label>Verified replacement email (optional)<input type="email" name="replacementEmail" maxLength={254}/><small>Verify the staff member’s identity separately before changing where their codes are sent.</small></label>}
          {action==='suspend' && <p>The account will be signed out immediately. An owner can restore access.</p>}
        </>}
        <OwnerPasswordField label="Your current password" disabled={busy}/>
        {discard ? <section className="staff-discard" aria-label="Discard staff changes?">
          <h3>Discard staff changes?</h3><p>The edits in this drawer will be lost.</p>
          <div className="adm-drawer-actions"><button type="button" className="adm-button" ref={discardChoice} onClick={keepEditing}>Keep editing</button><button type="button" className="adm-button-danger" onClick={dismiss}>Discard changes</button></div>
        </section> : <div className="adm-drawer-actions"><button type="button" className="adm-button" ref={cancel} disabled={busy} onClick={close}>Cancel</button><button className="adm-button-primary" disabled={busy}>{busy?'Saving…':mode==='invite'?'Send invitation':mode==='permissions'?'Save permissions':'Apply security action'}</button></div>}
      </form>}
    </Drawer>}
  </div>;
}

type Log = { _id:string; actor?:string; action:string; marketCode?:MarketCode; recordId?:string; createdAt:string };
export function StaffAudit({ staff }: { staff?:string }) {
  return <SensitiveAccess title="Verify to view activity"><AuditRecords staff={staff}/></SensitiveAccess>;
}
function AuditRecords({ staff }: { staff?:string }) {
  const [people,setPeople] = useState<Person[]>([]);
  const [items,setItems] = useState<Log[]>();
  const [search,setSearch] = useState({staff:staff || '',market:'',action:'',from:'',to:''});
  const [page,setPage] = useState(1);
  const [more,setMore] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{
    const controller=new AbortController();
    void api<{items:Person[]}>('/admin/staff','GET',undefined,{},controller.signal).then(result=>setPeople(result.items)).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    const params=new URLSearchParams({...search,page:String(page)});
    void api<{items:Log[];hasMore:boolean}>('/admin/staff/activity?'+params,'GET',undefined,{},controller.signal).then(result=>{
      if(!controller.signal.aborted){setItems(result.items);setMore(result.hasMore);setError('');}
    }).catch(error=>{if(!controller.signal.aborted){setItems([]);setError(error.message);}});
    return ()=>controller.abort();
  },[search,page]);
  return <section className="market-card staff-audit"><h2>Activity log</h2>
    <form className="market-form" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);setPage(1);setSearch({staff:String(form.get('staff')||staff||''),market:String(form.get('market')||''),action:String(form.get('action')||'').trim(),from:String(form.get('from')||''),to:String(form.get('to')||'')});}}>
      <fieldset>{!staff && <label>Staff member<select name="staff"><option value="">All staff</option>{people.map(person=><option key={person._id} value={person._id}>{person.name || person.email}</option>)}</select></label>}
      <label>Market<select name="market"><option value="">All markets and global</option>{countries.map(code=><option value={code} key={code}>{marketNames[code]}</option>)}</select></label><label>Action<input name="action" placeholder="e.g. staff_invited" maxLength={80}/></label>
      <label>From<input type="date" name="from"/></label><label>To<input type="date" name="to"/></label><div className="market-form-actions"><button className="adm-button">Apply filters</button></div></fieldset>
    </form>
    {error && <AdminNotice error>{error}</AdminNotice>}
    {!items ? <AdminSkeleton label="Loading audit events"/> : !items.length ? <p>No events match the selected filters.</p> :
      <ul className="staff-audit-feed">{items.map(item=><li key={item._id}><div><strong>{item.action.replaceAll('_',' ')}</strong><small>{item.marketCode ? marketNames[item.marketCode] : 'Global'} · {people.find(person=>person._id===item.actor)?.name || item.actor || 'System'}</small></div><div><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('en-GB')}</time>{item.recordId && <small>{item.recordId}</small>}</div></li>)}</ul>}
    {(page>1 || more) && <div className="staff-actions"><button disabled={page<=1} className="adm-button" onClick={()=>setPage(value=>value-1)}>Previous</button><button disabled={!more} className="adm-button" onClick={()=>setPage(value=>value+1)}>Next</button></div>}
  </section>;
}
