import { recordDate } from '@/lib/adminRecords'
import { ArrowRight, ClipboardList } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '@/lib/api'
import { AdminEmptyState, AdminPagination, AdminNotice, AdminSkeleton, StatusBadge } from '@/components/admin/AdminUI'
import { adminMoney } from '@/components/admin/admin-format'
import { useAuth } from '@/context/AuthContext'
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer'
import { ChangeReasonField,OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields'
import type { MarketCode, MarketNavigation, MarketRecordFocus } from '@/lib/adminMarkets'
import './AdminStoreOperations.css'

type ReturnCase = {
  _id: string; orderId: string; productId?:string;warehouseId?:string; currency?:string; reference: string; productName: string; type: 'return'|'cancel'; quantity: number;
  status: string; reason: string; createdAt?:string; updatedAt: string; sandbox: boolean; customerName?:string;disposition?: string; refundPence?: number; settlementReference?: string;refundSubmittedAt?:string;
}
const next: Record<string,string[]> = { requested:['authorise','decline'], authorised:['receive','decline'], received:['inspect'], inspected:['approveRefund','close'], refund_approved:['recordTestRefund'] }
const labels: Record<string,string> = {
  authorise:'Authorise return', decline:'Decline request', receive:'Confirm receipt', inspect:'Record inspection',
  approveRefund:'Approve refund amount', close:'Close case', recordTestRefund:'Record sandbox settlement',
}
const returnSteps = [
  ['requested','Requested'], ['authorised','Authorised'], ['received','Received'],
  ['inspected','Inspected'], ['refund_approved','Refund approved'], ['sandbox_refund_recorded','Sandbox settlement'], ['settled','Provider settlement'],
] as const
const queues=[['new','New Requests'],['in_progress','In Progress'],['completed','Completed']];
type OrderContact = { email?: string; deliveryAddress?: { name?: string }; paymentStatus: string;paymentMethod?:string;warehouseId?:string;warehouseName?:string;payment?:{provider:string} }

export default function AdminReturns({market,canManage=false,canRefund=false,reviewWorkspace=false,initialQueue='',record,openRecord,canStock=false,canOrders=false,canPayment=false}:{market?:MarketCode;canManage?:boolean;canRefund?:boolean;reviewWorkspace?:boolean;initialQueue?:string;record?:MarketRecordFocus;openRecord?:MarketNavigation;canStock?:boolean;canOrders?:boolean;canPayment?:boolean} = {}) {
  const [dataset,setDataset]=useState(record?.dataset??(market&&reviewWorkspace&&(initialQueue||record?.returnId)?'all':'production'))
  const [queue,setQueue]=useState(initialQueue||'new')
  const [page,setPage]=useState(1)
  const [version,refresh]=useState(0)
  const [results,setResults]=useState<{items:ReturnCase[];total:number}>()
  const [active,setActive]=useState<ReturnCase>()
  const [order,setOrder]=useState<OrderContact>()
  const [orderUnavailable,setOrderUnavailable]=useState(false)
  const [action,setAction]=useState('')
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const owner=['ADMIN','SUPER_ADMIN'].includes(useAuth().user?.role||'')
  const endpoint=market?'/admin/markets/'+market+'/returns':'/admin/returns'
  const ordersEndpoint=market?'/admin/markets/'+market+'/orders':'/admin/order-management'
  const returnId=record?.returnId
  useEffect(()=>{
    const abort=new AbortController()
    void api<{items:ReturnCase[];total:number}>(endpoint+'?'+new URLSearchParams({dataset,queue:returnId?'':queue,page:String(page),...(returnId?{caseId:returnId}:{})}),'GET',undefined,{},abort.signal)
      .then(result=>{if(!abort.signal.aborted){setResults(result);if(returnId)setActive(result.items[0]);}}).catch(error=>{if(!abort.signal.aborted)setError(error.message)})
    return()=>abort.abort()
  },[dataset,queue,page,version,endpoint,returnId])
  const activeId=active?._id
  useEffect(()=>{
    if(returnId&&activeId===returnId)document.getElementById('return-case-detail')?.focus()
  },[activeId,returnId])
  const orderId = active?.orderId
  useEffect(() => {
    if (!orderId) return
    const abort = new AbortController()
    void api<OrderContact>(ordersEndpoint+'/'+orderId,'GET',undefined,{},abort.signal)
      .then(setOrder).catch(()=>{if(!abort.signal.aborted)setOrderUnavailable(true)})
    return () => abort.abort()
  },[orderId,ordersEndpoint])
  const availableActions = active
    ? (active.type === 'cancel' ? active.status === 'requested' ? ['close','decline'] : [] : next[active.status] || [])
      .filter(value => value === 'approveRefund' ? owner || Boolean(market && canRefund && active.sandbox&&order&&order.paymentMethod!=='card') :
        value === 'recordTestRefund' ? active.sandbox && order&&order.paymentMethod!=='card'&&(owner || Boolean(market && canRefund)) : !market || canManage)
    : []
  const steps = returnSteps.filter(([step])=>active?.sandbox&&order?.paymentMethod!=='card' ? step!=='settled' : step!=='sandbox_refund_recorded')
  const currentStep = steps.findIndex(([step]) => step === active?.status)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!active||busy)return
    const data=new FormData(event.currentTarget)
    const money=String(data.get('amount')||'')
    const payload={action,reason:data.get('reason'),...(action==='inspect'?{disposition:data.get('disposition')}:{}),
      ...(action==='approveRefund'?{amountPence:Math.round(Number(money)*100)}:{}),
      ...(action==='recordTestRefund'?{reference:data.get('reference')}:{}),
      ...(!market && ['approveRefund','recordTestRefund'].includes(action)?{password:data.get('password')}:{}),
    }
    setBusy(true);setError('');setNotice('')
    try {
      await api(endpoint+'/'+active._id+'/action','POST',payload)
      setNotice('Case updated.');setActive(undefined);setAction('');refresh(value=>value+1)
    } catch(error) {setError((error as Error).message)}
    finally {setBusy(false)}
  }
  return <section className="adm-ops-panel adm-returns-workspace">
    <header className="adm-ops-heading"><div><h2>Customer requests</h2><p>Check the request, record what came back, and decide whether to refund the customer.</p></div>
      {reviewWorkspace&&<label>Order environment <select value={dataset} onChange={event=>{setDataset(event.target.value);setPage(1);setResults(undefined);setActive(undefined);setError('')}}><option value="production">Production</option><option value="sandbox">Sandbox</option>{market&&<option value="all">All review records</option>}</select></label>}
    </header>
    <div className="adm-tabs" role="group" aria-label="Return queues">{queues.map(([value,label])=><button type="button" key={value} aria-pressed={queue===value} onClick={()=>{if(queue===value)return;setQueue(value);setPage(1);setResults(undefined);setActive(undefined);setError('');}}>{label}</button>)}</div>
    {queue==='pending'&&<p className="country-filter-chip">Showing open returns across all three views.</p>}
    {error&&<AdminNotice error>{error}</AdminNotice>}{notice&&<AdminNotice>{notice}</AdminNotice>}
    {!results ? !error&&<AdminSkeleton label="Loading requests"/> : !results.items.length ? <AdminEmptyState icon={ClipboardList} title={dataset==='sandbox'?'No sandbox requests':'No return requests in this view'} description={queue==='new'?'New customer return and cancellation requests will appear here.':queue==='completed'?'Closed requests and confirmed refunds will appear here.':'Open requests will appear here as they move through the return process.'} /> : <div className="adm-table-scroll" role="region" aria-label="Return and cancellation requests" tabIndex={0}>
      <table className="adm-data-table"><thead><tr>{['Order and customer','Item','Request','Status','Requested','Action'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>
        {results.items.map(item=><tr key={item._id}><td data-label="Order and customer"><strong>{item.reference}</strong>{item.customerName&&<small className="return-row-note">{item.customerName}</small>}</td><td data-label="Item">{item.productName ? item.quantity+' × '+item.productName:'Entire order'}</td><td data-label="Request">{item.type==='cancel'?'Cancellation':'Return'}{item.reason&&<small className="return-row-note">{item.reason.slice(0,90)}{item.reason.length>90?'…':''}</small>}</td><td data-label="Status"><StatusBadge value={item.status}/></td><td data-label="Requested">{recordDate(item.createdAt??item.updatedAt)}</td><td><button className="adm-button" aria-expanded={active?._id === item._id} onClick={()=>{
          if(active?._id === item._id){document.getElementById('return-case-detail')?.focus();return}
          setActive(item);setOrder(undefined);setOrderUnavailable(false);setAction('');setError('');setNotice('');
          requestAnimationFrame(()=>document.getElementById('return-case-detail')?.focus())
        }}>Review <ArrowRight size={15} aria-hidden="true" /></button></td></tr>)}
      </tbody></table>
    </div>}
    {results&&<AdminPagination page={page} total={results.total} limit={25} onPage={value=>{setPage(value);setActive(undefined);setResults(undefined)}}/>}
    {active&&<CountryRecordDrawer title={active.reference} description={(active.type==='cancel'?'Cancellation':'Return')+' · '+active.currency} busy={busy} guardChanges close={()=>{setActive(undefined);setAction('');setError('');}}>
    <section className="adm-return-case" id="return-case-detail" tabIndex={-1} aria-label="Return details">
      {error&&<AdminNotice error>{error}</AdminNotice>}{notice&&<AdminNotice>{notice}</AdminNotice>}
      <div className="country-row-actions"><StatusBadge value={active.status}/>{active.sandbox&&<span>Test case</span>}</div>
      {market&&openRecord&&<div className="country-row-actions">
        {canOrders&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Orders',undefined,{orderId:active.orderId})}>Open original order</button>}
        {canPayment&&active.type==='return'&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Payments',undefined,{orderId:active.orderId,section:'transaction'})}>View Payment Transaction</button>}
        {canRefund&&active.type==='return'&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Payments','refunds',{returnId:active._id})}>Manage refund</button>}
        {canStock&&active.type==='return'&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Inventory',undefined,{returnId:active._id,section:'history'})}>Stock history for this return</button>}
      </div>}
      {order?.warehouseName&&<p>Warehouse: {order.warehouseName}</p>}
      {active.type==='return' && currentStep>=0 && <ol className="adm-return-steps" aria-label="Return progress">
        {steps.map(([step,label],index)=><li key={step} data-complete={index<currentStep} aria-current={index===currentStep?'step':undefined}>{label}</li>)}
      </ol>}
      <dl className="adm-return-facts">
        <div><dt>Customer</dt><dd>{market?'Protected in Orders':order?.deliveryAddress?.name || order?.email || (orderUnavailable?'Customer details unavailable':'Loading customer details…')}</dd></div>
        <div><dt>Affected item</dt><dd>{active.productName ? active.quantity+' × '+active.productName : 'Entire order'}</dd></div>
        <div><dt>Request reason</dt><dd>{active.reason || 'No reason supplied'}</dd></div>
        <div><dt>Inspection</dt><dd>{active.disposition ? active.disposition.replaceAll('_',' ') : 'No outcome recorded'}</dd></div>
        <div><dt>Refund</dt><dd>{active.refundPence !== undefined ? adminMoney(active.refundPence, active.currency) + ' approved' : order && ['paid','sandbox_confirmed','sandbox_collected'].includes(order.paymentStatus) ? 'Subject to review and remaining balance' : order ? 'Requires confirmed payment' : 'No amount approved'}</dd></div>
        <div><dt>Settlement</dt><dd>{active.status==='settled'?'Verified by provider':active.settlementReference?'Sandbox · '+active.settlementReference:'No settlement recorded'}</dd></div>
      </dl>
      {active.status==='refund_approved'&&!active.sandbox&&<p>{active.refundSubmittedAt?'Refund sent to Stripe. Waiting for confirmation.':'Refund approved. Payment confirmation will appear here.'}</p>}
      {availableActions.length > 0 && <form className="adm-ops-action" autoComplete="off" onSubmit={submit} key={active._id}>
        <div><h4>Next permitted action</h4><div className="adm-return-actions" role="group" aria-label="Next action">
          {availableActions.map(value=><button type="button" className={action===value?'adm-button-primary':'adm-button'} aria-pressed={action===value} key={value} disabled={busy} onClick={()=>setAction(value)}>{labels[value]}</button>)}
        </div></div>
        {action==='close'&&active.type==='cancel'&&<p>Cancel the eligible order from Orders first, then close this request.</p>}
        {action==='receive'&&market&&<p>Confirm the parcel has arrived. Its stock stays on hold until it is checked.</p>}
        {action==='inspect'&&<label>Returned item condition<select name="disposition"><option value="quarantine">Waiting for batch verification</option><option value="damaged">Damaged or unsellable</option>{!market&&<option value="sellable">Inspected and approved for resale</option>}</select></label>}
        {action==='approveRefund'&&<label>Refund amount<input name="amount" type="number" min="0.01" step="0.01" required/></label>}
        {action==='recordTestRefund'&&<label>Sandbox settlement reference<input name="reference" required maxLength={120}/></label>}
        {!market&&['approveRefund','recordTestRefund'].includes(action)&&<OwnerPasswordField name="password" label="Current password"/>}
        {action&&<><ChangeReasonField label="Reason for this action"/><button className="adm-button-primary" disabled={busy}>{busy?'Saving…':labels[action]}</button></>}
      </form>}
    </section></CountryRecordDrawer>}
  </section>
}
