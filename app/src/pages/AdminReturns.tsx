import { recordDate } from '@/lib/adminRecords'
import { ArrowRight, ClipboardList } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '@/lib/api'
import { AdminEmptyState, AdminPagination, AdminNotice, AdminSkeleton, StatusBadge } from '@/components/admin/AdminUI'
import { adminMoney } from '@/components/admin/admin-format'
import { useAuth } from '@/context/AuthContext'
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer'
import { OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields'
import type { MarketCode, MarketNavigation, MarketRecordFocus } from '@/lib/adminMarkets'
import AttachmentView from '@/components/support/AttachmentView'
import type { Attachment } from '@/lib/attachments'
import './AdminStoreOperations.css'

type ReturnCase = {
  _id: string; orderId: string; productId?:string;warehouseId?:string; currency?:string; reference: string; productName: string; type: 'return'|'cancel'; quantity: number;
  status: string; reason: string; reasonCode?:string; attachments?:Attachment[]; quote?:{itemsPence:number;restockingPence:number;shippingPence:number;refundPence:number;waived:boolean;faulty?:boolean}; createdAt?:string; updatedAt: string; sandbox: boolean; customerName?:string;disposition?: string; refundPence?: number; settlementReference?: string;refundSubmittedAt?:string;
}
const next: Record<string,string[]> = { requested:['authorise','decline'], authorised:['receive','decline'], received:['inspect'], inspected:['approveRefund','close'], refund_approved:['recordTestRefund'] }
const labels: Record<string,string> = {
  authorise:'Accept return', decline:'Decline request', receive:'Parcel has arrived', inspect:'Save condition',
  approveRefund:'Approve refund', close:'Close without refund', recordTestRefund:'Record test refund',
}
const secondary=new Set(['decline','close'])
const notePlaceholders:Record<string,string>={authorise:'e.g. Please post it to our London address within 7 days.',decline:'e.g. The return period for this order has ended.',
  receive:'e.g. Your parcel arrived today.',inspect:'e.g. The pump was broken, so we will refund you in full.',approveRefund:'e.g. Refund approved after fees in our return policy.',
  recordTestRefund:'e.g. Sent back to your card.',close:'e.g. Closed after talking to you.'}
const customerReasonText=new Set(['Changed my mind','Not suitable for my skin','Arrived damaged or broken','Wrong item sent','Not as described','Other reason'])
const reasonLabels:Record<string,string>={changed_mind:'Changed their mind',not_suitable:'Not suitable for their skin',damaged:'Arrived damaged or broken',wrong_item:'Wrong item sent',not_as_described:'Not as described',other:'Other reason'}
const guidance: Record<string,{title:string;text:string}> = {
  requested:{title:'Accept or decline the request',text:'The customer wants to send this back. Accept it so they can return the item, or decline it with a reason.'},
  authorised:{title:'Wait for the parcel',text:'When the returned parcel arrives, confirm it here. The item stays on hold until you check it.'},
  received:{title:'Check the item',text:'Open the parcel and record the condition. Units that can be sold again go back to stock after the batch check in Products.'},
  inspected:{title:'Decide the refund',text:'Enter how much to refund the customer, or close the case without a refund.'},
  refund_approved:{title:'Send the refund',text:'The refund is approved. Complete it so the customer gets their money back.'},
}
const cancelGuidance={title:'Cancellation request',text:'Cancel the order from Orders first (if it can still be cancelled), then close this request.'}
const returnSteps = [
  ['requested','Requested'], ['authorised','Accepted'], ['received','Parcel back'],
  ['inspected','Checked'], ['refund_approved','Refund approved'], ['sandbox_refund_recorded','Refund recorded'], ['settled','Refunded'],
] as const
const queues=[['new','New Requests'],['in_progress','In Progress'],['completed','Completed']];
type OrderContact = { email?: string; deliveryAddress?: { name?: string }; paymentStatus: string;paymentMethod?:string;warehouseId?:string;warehouseName?:string;payment?:{provider:string} }

export default function AdminReturns({market,canManage=false,canRefund=false,reviewWorkspace=false,initialQueue='',record,openRecord,canStock=false,canOrders=false,canPayment=false}:{market?:MarketCode;canManage?:boolean;canRefund?:boolean;reviewWorkspace?:boolean;initialQueue?:string;record?:MarketRecordFocus;openRecord?:MarketNavigation;canStock?:boolean;canOrders?:boolean;canPayment?:boolean} = {}) {
  const [dataset,setDataset]=useState<string>(record?.dataset??(reviewWorkspace?(market?'all':'sandbox'):'production'))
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
  const [policyOpen,setPolicyOpen]=useState(false)
  const [moreOpen,setMoreOpen]=useState(false)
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
  const primaryAction = availableActions.find(value=>!secondary.has(value)) ?? ''
  const chosen = action || primaryAction
  const steps = returnSteps.filter(([step])=>active?.sandbox&&order?.paymentMethod!=='card' ? step!=='settled' : step!=='sandbox_refund_recorded')
  const currentStep = steps.findIndex(([step]) => step === active?.status)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!active||busy)return
    const data=new FormData(event.currentTarget)
    const money=String(data.get('amount')||'')
    const chosenAction=action||primaryAction
    const typed=String(data.get('reason')||'').trim()
    const payload={action:chosenAction,reason:typed||labels[chosenAction],...(typed&&active.type==='return'?{note:typed}:{}),...(chosenAction==='inspect'?{disposition:data.get('disposition')}:{}),
      ...(chosenAction==='approveRefund'?{amountPence:Math.round(Number(money)*100)}:{}),
      ...(chosenAction==='recordTestRefund'?{reference:data.get('reference')}:{}),
      ...(!market && ['approveRefund','recordTestRefund'].includes(chosenAction)?{password:data.get('password')}:{}),
    }
    setBusy(true);setError('');setNotice('')
    try {
      await api(endpoint+'/'+active._id+'/action','POST',payload)
      setNotice(labels[chosenAction]+' · saved.');setAction('');refresh(value=>value+1)
      const updated=await api<{items:ReturnCase[]}>(endpoint+'?'+new URLSearchParams({dataset,queue:'',page:'1',caseId:active._id}))
      setActive(updated.items[0])
    } catch(error) {setError((error as Error).message)}
    finally {setBusy(false)}
  }
  async function checkStripe() {
    if(!active||busy||!market)return
    setBusy(true);setError('');setNotice('')
    try {
      const result=await api<{status:string}>('/admin/markets/'+market+'/returns/'+active._id+'/check-refund','POST',{})
      setNotice(result.status==='refunded'?'Stripe confirmed the refund. The return is complete and the customer can see it.':result.status==='refund_failed'?'Stripe says this refund failed. Check the payment in your Stripe dashboard.':'Stripe is still processing this refund. Check again in a few minutes.')
      refresh(value=>value+1)
      const updated=await api<{items:ReturnCase[]}>(endpoint+'?'+new URLSearchParams({dataset,queue:'',page:'1',caseId:active._id}))
      setActive(updated.items[0])
    } catch(error) {setError((error as Error).message)}
    finally {setBusy(false)}
  }
  return <section className="adm-ops-panel adm-returns-workspace">
    <header className="adm-ops-heading"><div><h2>Customer requests</h2><p>Check the request, record what came back, and decide whether to refund the customer.</p></div>
      <div className="adm-return-tools">
        {reviewWorkspace&&<div className="premium-switch" role="group" aria-label="Which requests">{[['sandbox','Test orders'],['production','Real orders'],...(market?[['all','Both']]:[])].map(([value,label])=>
          <button type="button" key={value} aria-pressed={dataset===value} onClick={()=>{setDataset(value);setPage(1);setResults(undefined);setActive(undefined);setError('')}}>{label}</button>)}</div>}
        {market&&canManage&&<button type="button" className="adm-button-primary" onClick={()=>setPolicyOpen(true)}>Return policy &amp; fees</button>}
      </div>
    </header>
    {policyOpen&&market&&<ReturnPolicyForm market={market} close={()=>setPolicyOpen(false)} saved={()=>{setPolicyOpen(false);setNotice('Return policy saved. Customers see it in their account straight away.')}}/>}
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
    {active&&<CountryRecordDrawer title={active.reference} description={(active.type==='cancel'?'Cancellation':'Return')+' · '+active.currency} busy={busy} close={()=>{setActive(undefined);setAction('');setError('');setMoreOpen(false);}}>
    <section className="adm-return-case" id="return-case-detail" tabIndex={-1} aria-label="Return details">
      {error&&<AdminNotice error>{error}</AdminNotice>}{notice&&<AdminNotice>{notice}</AdminNotice>}
      <div className="country-row-actions"><StatusBadge value={active.status}/>{active.sandbox&&<span>Test case</span>}</div>
      {active.type==='return'&&<section className="adm-return-customer">
        <h4>What the customer told us</h4>
        <p><strong>{active.quantity} × {active.productName}</strong> · {reasonLabels[active.reasonCode??'']??(active.reason||'No reason given')}</p>
        {active.reasonCode&&active.reason&&!customerReasonText.has(active.reason)&&active.reason!==reasonLabels[active.reasonCode??'']&&<blockquote>{active.reason}</blockquote>}
        {!!active.attachments?.length&&<div className="adm-return-photos">{active.attachments.map(file=><AttachmentView key={file.id} file={file}/>)}</div>}
        {active.quote&&<dl className="adm-return-quote">
          <div><dt>Item value</dt><dd>{adminMoney(active.quote.itemsPence,active.currency)}</dd></div>
          {active.quote.restockingPence>0&&<div><dt>Restocking fee</dt><dd>− {adminMoney(active.quote.restockingPence,active.currency)}</dd></div>}
          {active.quote.shippingPence>0&&<div><dt>Return delivery charge</dt><dd>− {adminMoney(active.quote.shippingPence,active.currency)}</dd></div>}
          <div className="adm-return-quote-total"><dt>Refund shown to customer</dt><dd>{adminMoney(active.quote.refundPence,active.currency)}</dd></div>
          {active.quote.waived&&<p>Fees are waived because the item was damaged, wrong or not as described.</p>}
        </dl>}
      </section>}
      {active.type==='return' && currentStep>=0 && <ol className="adm-return-steps" aria-label="Return progress">
        {steps.map(([step,label],index)=><li key={step} data-complete={index<currentStep} aria-current={index===currentStep?'step':undefined}>{label}</li>)}
      </ol>}
      {(guidance[active.status]||active.type==='cancel')&&!['closed','declined','settled','sandbox_refund_recorded'].includes(active.status)&&<section className="adm-return-next">
        <h4>Next: {(active.type==='cancel'?cancelGuidance:guidance[active.status]).title}</h4>
        <p>{(active.type==='cancel'?cancelGuidance:guidance[active.status]).text}</p>
        {order?.paymentMethod==='card'&&(active.status==='refund_approved'||active.status==='inspected'&&!availableActions.includes('approveRefund'))&&<>
          <p>{active.refundSubmittedAt?'Refund sent to Stripe. Stripe normally confirms within a minute. If this stays here, press the button below.':'Card refunds are sent back to the customer’s card through Stripe.'}</p>
          {active.refundSubmittedAt&&market==='GB'&&<button type="button" className="adm-button-primary" disabled={busy} onClick={()=>void checkStripe()}>{busy?'Checking…':'Check with Stripe now'}</button>}
          {canRefund&&market&&openRecord&&!active.refundSubmittedAt&&<button type="button" className="adm-button-primary" onClick={()=>openRecord(market,'Payments','refunds',{returnId:active._id})}>Send refund to card</button>}
        </>}
        {availableActions.length > 0 && <form className="adm-ops-action" autoComplete="off" onSubmit={submit} key={active._id+active.status}>
          {availableActions.filter(value=>!secondary.has(value)).length>1&&<div className="adm-return-actions" role="group" aria-label="Choose an action">
            {availableActions.filter(value=>!secondary.has(value)).map(value=><button type="button" className={(action||primaryAction)===value?'adm-button-primary':'adm-button'} aria-pressed={(action||primaryAction)===value} key={value} disabled={busy} onClick={()=>setAction(value)}>{labels[value]}</button>)}
          </div>}
          {chosen==='inspect'&&<fieldset className="adm-choice-cards"><legend>Condition of the returned item</legend>
            <label><input type="radio" name="disposition" value="quarantine" defaultChecked/><span><strong>Looks fine</strong><small>Check the batch, then it can be sold again</small></span></label>
            <label><input type="radio" name="disposition" value="damaged"/><span><strong>Damaged</strong><small>Cannot be sold again</small></span></label>
            {!market&&<label><input type="radio" name="disposition" value="sellable"/><span><strong>Approved for resale</strong><small>Goes straight back to stock</small></span></label>}
          </fieldset>}
          {chosen==='approveRefund'&&<label><span>Refund amount ({active.currency||'GBP'}){active.quote&&<small> · after the fees in your return policy</small>}</span><input name="amount" type="number" min="0.01" step="0.01" required placeholder="e.g. 29.90"
            defaultValue={active.quote?(active.quote.refundPence/100).toFixed(2):undefined}/></label>}
          {chosen==='approveRefund'&&active.quote&&<small className="adm-field-help">If you refund less than {(active.quote.refundPence/100).toFixed(2)}, explain why in the message so the customer understands.</small>}
          {chosen==='recordTestRefund'&&<label>Refund reference<input name="reference" required maxLength={120} placeholder="e.g. TEST-REFUND-1"/></label>}
          {chosen==='decline'&&<p>The customer will see that the request was declined. Add a reason below.</p>}
          {!market&&['approveRefund','recordTestRefund'].includes(chosen)&&<OwnerPasswordField name="password" label="Current password"/>}
          {chosen&&<label><span>{chosen==='decline'?'Reason for the customer':'Message to the customer'} {chosen!=='decline'&&<span className="field-optional">(optional)</span>}</span>
            <textarea name="reason" rows={2} maxLength={500} required={chosen==='decline'} autoComplete="off" placeholder={notePlaceholders[chosen]}/>
            {active.type==='return'&&<small className="adm-field-help">The customer sees this in their account, under this step.</small>}</label>}
          <div className="adm-return-buttons">
            {chosen&&!secondary.has(chosen)&&<button className="adm-button-primary" disabled={busy}>{busy?'Saving…':labels[chosen]}</button>}
            {chosen&&secondary.has(chosen)&&<><button className="adm-button-danger" disabled={busy}>{busy?'Saving…':labels[chosen]}</button>
              {primaryAction&&<button type="button" className="adm-text-button" onClick={()=>setAction(primaryAction)}>Back</button>}</>}
            {!secondary.has(chosen)&&availableActions.filter(value=>secondary.has(value)).map(value=><button type="button" key={value} className="adm-text-button" disabled={busy} onClick={()=>setAction(value)}>{labels[value]}</button>)}
          </div>
        </form>}
      </section>}
      {['sandbox_refund_recorded','settled','closed','declined'].includes(active.status)&&<section className="adm-return-next adm-return-done">
        <h4>{active.status==='declined'?'Request declined':active.status==='closed'?'Case closed':'Return complete'}</h4>
        <p>{active.status==='declined'?'The customer can see that this request was declined.':active.status==='closed'?'No refund was given for this case.':
          'The refund is recorded. If the item was in good condition, finish its batch check in Products so it can be sold again.'}</p>
      </section>}
      <button type="button" className="order-reveal-toggle" aria-expanded={moreOpen} onClick={()=>setMoreOpen(value=>!value)}>{moreOpen?'Hide case details':'Show case details'}</button>
      {moreOpen&&<div className="adm-return-more">
      {order?.warehouseName&&<p>Warehouse: {order.warehouseName}</p>}
      <dl className="adm-return-facts">
        <div><dt>Customer</dt><dd>{market?'Protected in Orders':order?.deliveryAddress?.name || order?.email || (orderUnavailable?'Customer details unavailable':'Loading customer details…')}</dd></div>
        <div><dt>Affected item</dt><dd>{active.productName ? active.quantity+' × '+active.productName : 'Entire order'}</dd></div>
        <div><dt>Request reason</dt><dd>{active.reason || 'No reason supplied'}</dd></div>
        <div><dt>Inspection</dt><dd>{active.disposition ? active.disposition.replaceAll('_',' ') : 'No outcome recorded'}</dd></div>
        <div><dt>Refund</dt><dd>{active.refundPence !== undefined ? adminMoney(active.refundPence, active.currency) + ' approved' : order && ['paid','sandbox_confirmed','sandbox_collected'].includes(order.paymentStatus) ? 'Subject to review and remaining balance' : order ? 'Requires confirmed payment' : 'No amount approved'}</dd></div>
        <div><dt>Settlement</dt><dd>{active.status==='settled'?'Verified by provider':active.settlementReference?'Sandbox · '+active.settlementReference:'No settlement recorded'}</dd></div>
      </dl>
      {market&&openRecord&&<div className="country-row-actions">
        {canOrders&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Orders',undefined,{orderId:active.orderId})}>Open original order</button>}
        {canPayment&&active.type==='return'&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Payments',undefined,{orderId:active.orderId,section:'transaction'})}>View payment</button>}
        {canStock&&active.type==='return'&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Inventory',undefined,{returnId:active._id,section:'history'})}>Stock history</button>}
      </div>}
      </div>}
    </section></CountryRecordDrawer>}
  </section>
}

type Policy={windowDays:number;restockingPercent:number;returnShippingPence:number;waiveForFaulty:boolean;notes:string[];currency:string}
function ReturnPolicyForm({market,close,saved}:{market:MarketCode;close:()=>void;saved:()=>void}){
  const [policy,setPolicy]=useState<Policy>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{const abort=new AbortController()
    void api<Policy>('/admin/markets/'+market+'/return-policy','GET',undefined,{},abort.signal).then(setPolicy).catch(problem=>{if(!abort.signal.aborted)setError(problem.message)})
    return()=>abort.abort()},[market])
  const symbol=policy?.currency==='BDT'?'৳':'£'
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const data=new FormData(event.currentTarget)
    setBusy(true);setError('')
    try{
      await api('/admin/markets/'+market+'/return-policy','POST',{windowDays:Number(data.get('windowDays')),restockingPercent:Number(data.get('restockingPercent')||0),
        returnShippingPence:Math.round(Number(data.get('returnShipping')||0)*100),waiveForFaulty:data.get('waiveForFaulty')==='on',
        notes:String(data.get('notes')||'').split('\n').map(line=>line.trim()).filter(Boolean)})
      saved()
    }catch(problem){setError((problem as Error).message)}finally{setBusy(false)}
  }
  return <CountryRecordDrawer title="Return policy & fees" description="Customers see this before they ask for a return, and their refund is worked out from it." busy={busy} guardChanges close={close}>
    {error&&<AdminNotice error>{error}</AdminNotice>}
    {!policy?!error&&<AdminSkeleton label="Loading return policy"/>:<form className="market-form adm-policy-form" onSubmit={submit}>
      <fieldset>
        <legend>1. Return period</legend>
        <label>Days the customer has to ask for a return<input name="windowDays" type="number" min={1} max={365} required defaultValue={policy.windowDays}/><small>Counted from the day the order is delivered. Common choice: 14 or 30 days.</small></label>
      </fieldset>
      <fieldset>
        <legend>2. Money taken off the refund</legend>
        <label>Restocking fee (% of the item price)<input name="restockingPercent" type="number" min={0} max={50} defaultValue={policy.restockingPercent}/><small>Use 0 for no fee.</small></label>
        <label>Return delivery charge ({symbol} per item returned)<input name="returnShipping" type="number" min={0} step="0.01" defaultValue={(policy.returnShippingPence/100).toFixed(2)}/><small>Use 0 if you pay for returns.</small></label>
        <label className="adm-check"><input type="checkbox" name="waiveForFaulty" defaultChecked={policy.waiveForFaulty}/><span>No fees when the item arrived damaged, was the wrong item, or was not as described</span></label>
      </fieldset>
      <fieldset>
        <legend>3. Policy points customers read</legend>
        <label>One point per line<textarea name="notes" rows={5} defaultValue={policy.notes.join('\n')} maxLength={2000}/><small>Short and clear, e.g. “Return unopened items in their original packaging.”</small></label>
      </fieldset>
      <div className="market-form-actions"><button type="button" className="adm-button" onClick={close} disabled={busy}>Cancel</button><button className="adm-button-primary" disabled={busy}>{busy?'Saving…':'Save return policy'}</button></div>
    </form>}
  </CountryRecordDrawer>
}
