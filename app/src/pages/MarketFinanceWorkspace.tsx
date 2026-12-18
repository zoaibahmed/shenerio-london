import {useEffect,useState,type FormEvent} from 'react';
import {ArrowRight, CircleDollarSign, Search, SlidersHorizontal} from 'lucide-react';
import {adminDate,adminMoney} from '@/components/admin/admin-format';
import {AdminEmptyState,AdminNotice,AdminPagination,AdminSkeleton} from '@/components/admin/AdminUI';
import Drawer from '@/components/admin/CountryRecordDrawer';
import {SensitiveAccess} from '@/components/admin/SensitiveAccess';
import {api} from '@/lib/api';
import {marketNames,type MarketCode,type MarketNavigation,type MarketRecordFocus} from '@/lib/adminMarkets';
import './MarketFinanceWorkspace.css';

const views=[['received','Money Received'],['waiting','Waiting for Payment'],['cash','Cash to Confirm'],['refunds','Refund Requests'],['payouts','Payouts to Bank'],['problems','Payment Problems']] as const;
type View=typeof views[number][0];
type Base={_id:string;reference:string;currency:string;sandbox:boolean;createdAt:string;status:string};
type Payment=Base&{totalPence:number;paymentStatus:string;paymentMethod:string;guest?:boolean;courierName?:string;codReconciliation?:string;paymentReviewRequired?:boolean;
  deliveryState?:string;refundedPence?:number;sandboxRefundedPence?:number;payment?:{provider?:string;providerReference?:string};paymentDispute?:{status:string};
  courierCollection?:{reference:string;amountMinor:number;reportedOn:string;difference:number};
  collection?:{reference:string;amountMinor?:number;settledOn?:string};collectionException?:{amountMinor:number};
  bankTransfer?:{state:string;reportedReference?:string;receipt?:{reference:string;amountMinor:number;receivedOn?:string}}};
type Refund=Base&{orderId:string;refundPence?:number;refundProcessingStatus?:string;refundSubmittedAt?:string;settledAt?:string;paymentProvider?:string};
type Index={items:(Payment|Refund)[];counts:Record<Exclude<View,'payouts'>,number>;gross:number;verifiedRefunds:number;testAvailable:boolean;total:number;limit:number};
type Payout={reference:string;amountMinor:number;currency:string;status:string;expectedAt?:string;included:boolean};
type PayoutEntry={reference:string;category:string;currency:string;amountMinor:number;feeMinor:number;netMinor:number};
type ProviderRows<T>={available:boolean;items:T[];next?:string;accessUnavailable?:boolean};
type Props={market:MarketCode;canCollect:boolean;owner:boolean;testAvailable:boolean;initialQueue?:string;record?:MarketRecordFocus;openRecord:MarketNavigation};
const methodNames:Record<string,string>={card:'Card',sandbox:'Card rehearsal',CASH_ON_DELIVERY:'Cash on delivery',BANK_TRANSFER:'Bank transfer'};
const paymentNames:Record<string,string>={paid:'Paid',pending:'Waiting for payment',unpaid:'Unpaid',processing:'Payment processing',failed:'Payment failed',sandbox_confirmed:'Test payment confirmed',sandbox_collected:'Test money received'};
const bankNames:Record<string,string>={awaiting:'Waiting for transfer',reported:'Transfer reported. Check the bank statement.',mismatch:'Payment Amount Does Not Match',late:'Funds recorded after cancellation or expiry',confirmed:'Test transfer confirmed',expired:'Transfer expired'};
const refundNames:Record<string,string>={requested:'Requested',authorised:'Return approved',received:'Return received',inspected:'Refund needs approval',refund_approved:'Refund approved',sandbox_refund_recorded:'Test refund confirmed',settled:'Refund confirmed',requesting:'Sending to provider',pending:'Waiting for provider confirmation',failed:'Provider refund failed',confirmed:'Refund confirmed'};
const deliveryNames:Record<string,string>={delivered:'Delivered',dispatched:'Sent',processing:'Packing',pending:'New order',cancelled:'Cancelled',fulfilled:'Completed',handed_to_courier:'Handed to courier',in_transit:'On the way',out_for_delivery:'Out for delivery',returned_to_sender:'Returned to sender',failed:'Delivery failed',refused:'Delivery refused',attempted:'Delivery attempted',delayed:'Delayed',damaged:'Parcel damaged',lost:'Parcel reported lost'};
const payoutNames:Record<string,string>={pending:'Pending',in_transit:'On the way to bank',paid:'Sent to bank per Stripe',failed:'Payout failed',canceled:'Payout cancelled'};
const currencyFor=(market:MarketCode)=>market==='GB'?'GBP':'BDT';
const payable=(row:Payment)=>['pending','unpaid','processing'].includes(row.paymentStatus);
const paymentLabel=(row:Payment)=>row.paymentStatus==='sandbox_collected'?'Test money received':row.paymentMethod==='CASH_ON_DELIVERY'&&payable(row)?'Waiting for cash confirmation':paymentNames[row.paymentStatus]??'Payment status unavailable';
const refundLabel=(row:Refund)=>row.status==='sandbox_refund_recorded'?'Test refund confirmed':(refundNames[row.refundProcessingStatus??'']??refundNames[row.status]??'Refund recorded');

function useFinance<T>(path:string|null){
  const [state,setState]=useState<{path:string;data?:T;error?:string}>();
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    void api<T>(path,'GET',undefined,{},controller.signal).then(data=>{if(!controller.signal.aborted)setState({path,data});})
      .catch(error=>{if(!controller.signal.aborted)setState({path,error:error.message});});
    return()=>controller.abort();
  },[path]);
  return state?.path===path?state:undefined;
}

export default function MarketFinanceWorkspace(props:Props){
  return <SensitiveAccess title="Confirm your identity to view payments"><Finance {...props}/></SensitiveAccess>;
}

function Finance({market,canCollect,owner,testAvailable,initialQueue,record,openRecord}:Props){
  const country=marketNames[market],currency=currencyFor(market),endpoint='/admin/markets/'+market+'/finance';
  const [view,setView]=useState<View>(initialQueue==='cod_pending'?'cash':initialQueue==='refunds'||initialQueue==='waiting'||initialQueue==='problems'?initialQueue:'received');
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(1);
  const [test,setTest]=useState(false),[expanded,setExpanded]=useState(false);
  const [filters,setFilters]=useState({from:'',to:'',method:''});
  const [selected,setSelected]=useState(record?.orderId),[refundId,setRefundId]=useState(record?.returnId);
  const [version,reload]=useState(0);
  const date=(value?:string)=>adminDate(value,market==='GB'?'Europe/London':'Asia/Dhaka');
  const money=(value:number|undefined)=>typeof value==='number'?adminMoney(value,currency):'—';
  useEffect(()=>{const timer=window.setTimeout(()=>setSearch(query),180);return()=>window.clearTimeout(timer);},[query]);
  const request=new URLSearchParams({view, q:search,page:String(page),dataset:test?'test':'production',...filters,revision:String(version)});
  const result=useFinance<Index>(view==='payouts'?null:endpoint+'?'+request);
  const data=result?.data;
  const detail=useFinance<Payment>(selected?endpoint+'/'+selected+'?revision='+version:null);
  const refund=useFinance<Refund>(refundId?endpoint+'/refunds/'+refundId+'?revision='+version:null);
  const linkedOrder=(id:string)=>openRecord(market,'Orders',undefined,{orderId:id,section:'payment'});
  const linkedReturn=(id:string)=>openRecord(market,'Returns & refunds',undefined,{returnId:id});
  function choose(next:View){setView(next);setPage(1);}
  function filter(key:keyof typeof filters,value:string){setFilters(current=>({...current,[key]:value}));setPage(1);}
  return <section className="finance-workspace" aria-label={country+' payments'}>
    <header className="finance-intro"><div><h2>{country} payments</h2><p>Review how customers paid and confirm what reached the business.</p></div><span>{currency}{test?' · Test records':''}</span></header>
    {view!=='payouts'&&data&&<div className="finance-metrics">
      <div><span>{test?'Test money received':'Money received'}</span><strong>{money(data.gross)}</strong><small>Before refunds and fees</small></div>
      <div><span>{test?'Confirmed test refunds':'Confirmed refunds'}</span><strong>{money(data.verifiedRefunds)}</strong></div>
      <div><span>Cash to confirm</span><strong>{data.counts.cash}</strong></div>
    </div>}
    <nav className="finance-views" aria-label="Payment views">
      {views.map(([value,label])=><button type="button" aria-pressed={view===value} onClick={()=>choose(value)} key={value}>{label}</button>)}
    </nav>
    {view==='payouts'?<Payouts market={market} endpoint={endpoint}/>:<div className="finance-list">
      <div className="finance-toolbar">
        <label className="adm-search"><Search size={17} aria-hidden="true"/><input aria-label="Search payments" placeholder="Order or payment reference" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/></label>
        <button type="button" className="adm-button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><SlidersHorizontal size={16} aria-hidden="true"/>Filter</button>
        {testAvailable&&<button type="button" className="adm-button" aria-pressed={test} onClick={()=>{setTest(value=>!value);setPage(1);}}>{test?'Show live records':'Show test records'}</button>}
      </div>
      {expanded&&<div className="adm-order-filters">
        <label>From<input aria-label="Payments from" type="date" value={filters.from} onChange={event=>filter('from',event.target.value)}/></label>
        <label>To<input aria-label="Payments through" type="date" value={filters.to} onChange={event=>filter('to',event.target.value)}/></label>
        {view!=='refunds'&&<label>Payment method<select aria-label="Payment method" value={filters.method} onChange={event=>filter('method',event.target.value)}>
          <option value="">All methods</option>{Object.entries(methodNames).filter(([key])=>key!=='sandbox'||test).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
      </div>}
      {test&&<p className="finance-test-note" role="note">Isolated test records. No money moved.</p>}
      {result?.error?<AdminNotice error>{result.error}</AdminNotice>:!data?<AdminSkeleton label="Loading payments"/>:!data.items.length?
        <AdminEmptyState icon={CircleDollarSign} title="No payments in this view" description={query?'Try another reference.':'Records appear here when they reach this stage.'}/>:
        <><ul className="finance-rows">{data.items.map(row=>{
          const isRefund='orderId' in row;
          const status=isRefund?refundLabel(row):paymentLabel(row);
          return <li key={row._id}><div><strong>{row.reference}</strong><small>{isRefund?'Return case':methodNames[row.paymentMethod]??'Payment'} · {date(row.createdAt)}</small></div>
            <div><small>Amount</small><strong>{money(isRefund?row.refundPence:row.totalPence)}</strong></div>
            <div><small>Status</small><span>{status}</span></div>
            <button className="adm-button" type="button" onClick={()=>isRefund?setRefundId(row._id):setSelected(row._id)}>{isRefund?'View refund':'View payment'}<ArrowRight size={15} aria-hidden="true"/></button>
          </li>;
        })}</ul><AdminPagination page={page} total={data.total} limit={data.limit} onPage={setPage}/></>}
    </div>}
    {selected&&<Drawer title={detail?.data?.reference??'Payment record'} description={country+' · '+currency} close={()=>setSelected(undefined)}>
      {detail?.error?<AdminNotice error>{detail.error}</AdminNotice>:detail?.data?<PaymentDetail key={detail.data._id} row={detail.data} money={money} endpoint={endpoint} canCollect={canCollect} owner={owner}
        openOrder={()=>linkedOrder(detail.data!._id)} updated={()=>reload(value=>value+1)}/>:<AdminSkeleton label="Opening payment record"/>}
    </Drawer>}
    {refundId&&<Drawer title="Refund record" description={(refund?.data?.reference??country)+' · '+currency} close={()=>setRefundId(undefined)}>
      {refund?.error?<AdminNotice error>{refund.error}</AdminNotice>:refund?.data?<RefundDetail row={refund.data} market={market} money={money} date={date} canCollect={canCollect} owner={owner} openReturn={()=>linkedReturn(refundId)}
        openPayment={()=>{setRefundId(undefined);setSelected(refund.data!.orderId);}} updated={()=>{setRefundId(undefined);reload(value=>value+1);}}/>:<AdminSkeleton label="Opening refund record"/>}
    </Drawer>}
  </section>;
}

type DetailProps={row:Payment;money:(value?:number)=>string;endpoint:string;canCollect:boolean;owner:boolean;openOrder:()=>void;updated:()=>void};
function PaymentDetail({row,money,endpoint,canCollect,owner,openOrder,updated}:DetailProps){
  const [action,setAction]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const cash=row.paymentMethod==='CASH_ON_DELIVERY',bank=row.paymentMethod==='BANK_TRANSFER';
  const difference=row.collectionException?row.collectionException.amountMinor-row.totalPence:row.courierCollection?.difference;
  const settlement=bank?row.bankTransfer?.state==='confirmed'?'Test money received':'Awaiting bank verification':cash?row.collection?'Test money received':'Awaiting business receipt':'See payouts to bank';
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;
    const data=new FormData(event.currentTarget),reference=data.get('reference'),amountMinor=Math.round(Number(data.get('amount'))*100),date=data.get('date');
    const body=action==='courier-report'?{reference,amountMinor,reportedOn:date}:action==='bank-receipt'?{reference,amountMinor,receivedOn:date}:
      action==='cancel-card-payment'?{password:data.get('password')}:{reference,amountMinor,settledOn:date,recordDiscrepancy:amountMinor!==row.totalPence};
    setBusy(true);setError('');setNotice('');
    try {
      const response=await api<{status:string}>(endpoint+'/'+row._id+'/'+action,'POST',body);
      setNotice(response.status==='collection_exception'||response.status==='mismatch'?'Payment Amount Does Not Match. The order stays unpaid.':
        response.status==='late'?'Funds recorded for review. The cancelled or expired order stays closed.':
        action==='cancel-card-payment'?'The provider has closed the payment page.':'Saved.');
      setAction('');updated();
    }catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  const canReportCash=canCollect&&row.sandbox&&cash&&payable(row)&&row.status==='delivered';
  return <div className="finance-detail">
    <div className="finance-detail-summary"><strong>{money(row.totalPence)}</strong><p>{paymentLabel(row)}{row.sandbox?' · Test record':''}</p></div>
    <dl className="finance-facts">
      <div><dt>Method</dt><dd>{methodNames[row.paymentMethod]??'Payment method unavailable'}</dd></div>
      <div><dt>Customer reference</dt><dd>{row.reference}{row.guest?' · Guest':''}</dd></div>
      <div><dt>Order</dt><dd>{deliveryNames[row.status]??'Order recorded'}</dd></div>
      <div><dt>Delivery</dt><dd>{deliveryNames[row.deliveryState??'']??'Awaiting courier update'}</dd></div>
      <div><dt>Business settlement</dt><dd>{settlement}</dd></div>
      {row.courierName&&<div><dt>Courier</dt><dd>{row.courierName}</dd></div>}
      {cash&&<><div><dt>Cash reported by courier</dt><dd>{money(row.courierCollection?.amountMinor)}</dd></div>
        <div><dt>Money received</dt><dd>{money(row.collection?.amountMinor)}</dd></div></>}
      {bank&&<div><dt>Transfer</dt><dd>{bankNames[row.bankTransfer?.state??'']??'Waiting for bank verification'}</dd></div>}
      <div><dt>Refunds confirmed</dt><dd>{money(row.sandbox?row.sandboxRefundedPence??0:row.refundedPence??0)}</dd></div>
    </dl>
    {(difference!==undefined&&difference!==0||row.codReconciliation==='collection_exception')&&
      <AdminNotice error>Payment Amount Does Not Match{difference!==undefined?' · '+money(Math.abs(difference))+' '+(difference<0?'short':'over'):''}</AdminNotice>}
    {row.paymentDispute&&<AdminNotice error>Provider dispute · {row.paymentDispute.status==='open'?'Needs review':row.paymentDispute.status==='lost'?'Dispute lost':'Closed'}</AdminNotice>}
    {row.paymentReviewRequired&&<AdminNotice error>Finance review required before processing.</AdminNotice>}
    {notice&&<AdminNotice>{notice}</AdminNotice>}
    {error&&<AdminNotice error>{error}</AdminNotice>}
    <details className="finance-evidence"><summary>References and proof</summary>
      {row.courierCollection&&<p>Courier report {row.courierCollection.reference} · {row.courierCollection.reportedOn}</p>}
      {row.collection&&<p>Business receipt {row.collection.reference}{row.collection.settledOn?' · '+row.collection.settledOn:''}</p>}
      {row.bankTransfer?.reportedReference&&<p>Customer transfer reference {row.bankTransfer.reportedReference}</p>}
      {row.bankTransfer?.receipt&&<p>Bank statement {row.bankTransfer.receipt.reference} · {money(row.bankTransfer.receipt.amountMinor)} · {row.bankTransfer.receipt.receivedOn}</p>}
      {row.payment?.providerReference&&<p>Provider reference {row.payment.providerReference}</p>}
    </details>
    {!action&&<div className="country-row-actions">
      {canReportCash&&<button type="button" className={row.courierCollection?'adm-button':'adm-button-primary'} onClick={()=>setAction('courier-report')}>{row.courierCollection?'Update courier report':'Record courier cash report'}</button>}
      {canReportCash&&row.courierCollection&&<button type="button" className="adm-button-primary" onClick={()=>setAction('cash-receipt')}>Confirm Money Received</button>}
      {canCollect&&row.sandbox&&bank&&payable(row)&&<button type="button" className="adm-button-primary" onClick={()=>setAction('bank-receipt')}>Check bank receipt</button>}
      {owner&&!row.sandbox&&row.paymentMethod==='card'&&row.payment?.providerReference&&row.status==='pending'&&row.paymentStatus==='pending'&&
        <button type="button" className="adm-button" onClick={()=>setAction('cancel-card-payment')}>Close unpaid payment page</button>}
      <button type="button" className="adm-button" onClick={openOrder}>View Order<ArrowRight size={15} aria-hidden="true"/></button>
    </div>}
    {action&&<form className="finance-form" onSubmit={send}>
      <h3>{action==='courier-report'?'Courier cash report':action==='cancel-card-payment'?'Close unpaid payment page':'Confirm Money Received'}</h3>
      <p>{action==='courier-report'?'Use the courier’s report. This records what was collected.':action==='cancel-card-payment'?'Only proceed after checking that the customer has not paid.':'Enter the amount and reference from the actual settlement record.'}</p>
      {action==='cancel-card-payment'?<label>Your current password<input type="password" autoComplete="current-password" name="password" required/></label>:
        <><label>{action==='courier-report'?'Courier report reference':'Receipt reference'}<input name="reference" required maxLength={100}/></label>
          <label>Amount ({row.currency})<input name="amount" type="number" min={action==='bank-receipt'?0.01:0} step="0.01" required/></label>
          <label>Recorded date<input name="date" type="date" required/></label></>}
      <div className="country-row-actions"><button type="button" className="adm-button" disabled={busy} onClick={()=>setAction('')}>Back</button>
        <button className="adm-button-primary" disabled={busy}>{busy?'Saving…':action==='courier-report'?'Save courier report':action==='cancel-card-payment'?'Confirm closure':'Confirm test receipt'}</button></div>
    </form>}
  </div>;
}

function RefundDetail({row,market,money,date,canCollect,owner,openReturn,openPayment,updated}:{
  row:Refund;market:MarketCode;money:(value?:number)=>string;date:(value?:string)=>string;canCollect:boolean;owner:boolean;openReturn:()=>void;openPayment:()=>void;updated:()=>void;
}){
  const [mode,setMode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const stripe=row.paymentProvider==='stripe'||row.paymentProvider==='stripe_test';
  const sslcommerz=market==='BD'&&row.sandbox&&row.paymentProvider==='sslcommerz_test';
  const providerRefund=stripe||sslcommerz;
  const endpoint='/admin/markets/'+market+'/returns/'+row._id;
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;const form=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try{
      if(mode==='provider'){
        const result=await api<{status:string}>(endpoint+'/submit-refund','POST',{password:form.get('password')});
        setMode('');setNotice(result.status==='failed'?'The provider reported that the refund failed.':'Refund sent to Stripe. Stripe usually confirms it within a minute, then the return is marked complete and the customer sees it in their account.');
      }else{
        await api(endpoint+'/action','POST',{action:mode,reason:form.get('reason'),amountPence:mode==='approveRefund'?Math.round(Number(form.get('amount'))*100):row.refundPence,
          ...(mode==='recordTestRefund'?{reference:form.get('reference'),reimbursedOn:form.get('date')}:{})});
        updated();
      }
    }catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  async function checkProviderStatus(){
    if(busy)return;
    setError('');setBusy(true);
    try{
      const result=await api<{status:string}>(endpoint+'/check-refund','POST');
      if(result.status==='refund_pending')setNotice('SSLCOMMERZ is still processing the sandbox refund.');
      else updated();
    }catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  return <div className="finance-detail">
    <div className="finance-detail-summary"><strong>{money(row.refundPence)}</strong><p>{refundLabel(row)}</p></div>
    {row.refundSubmittedAt&&<p>Submitted {date(row.refundSubmittedAt)}</p>}
    {row.settledAt&&<p>Confirmed {date(row.settledAt)}</p>}
    {error&&<AdminNotice error>{error}</AdminNotice>}{notice&&<AdminNotice>{notice}</AdminNotice>}
    <div className="country-row-actions"><button className="adm-button" onClick={openReturn}>View return</button><button className="adm-button" onClick={openPayment}>View original payment</button></div>
    {sslcommerz&&owner&&row.status==='refund_approved'&&(row.refundSubmittedAt||notice)&&row.refundProcessingStatus!=='failed'&&
      <button type="button" className="adm-button" disabled={busy} onClick={()=>void checkProviderStatus()}>{busy?'Checking…':'Check SSLCOMMERZ refund'}</button>}
    {!mode&&!notice&&<div className="country-row-actions">
      {row.status==='inspected'&&canCollect&&(row.sandbox&&!providerRefund||owner)&&<button className="adm-button-primary" onClick={()=>setMode('approveRefund')}>Approve amount</button>}
      {row.status==='refund_approved'&&canCollect&&row.sandbox&&!providerRefund&&<button className="adm-button-primary" onClick={()=>setMode('recordTestRefund')}>Record test reimbursement</button>}
      {row.status==='refund_approved'&&owner&&(sslcommerz||stripe&&market==='GB')&&!row.refundSubmittedAt&&
        <button className="adm-button-primary" onClick={()=>setMode('provider')}>{sslcommerz?'Request SSLCOMMERZ test refund':row.sandbox?'Request Stripe test refund':'Request Stripe refund'}</button>}
    </div>}
    {mode&&<form className="finance-form" onSubmit={save}>
      <p>{mode==='approveRefund'?'Approval reserves the amount. It does not send money.':mode==='provider'?'A request is recorded separately from provider confirmation.':'Save the verified test reimbursement receipt.'}</p>
      {mode==='provider'?<label>Your current password<input name="password" type="password" autoComplete="current-password" required/></label>:<>
        {mode==='approveRefund'?<label>Refund amount ({row.currency})<input name="amount" type="number" min="0.01" step="0.01" required/></label>:<>
          <label>Receipt reference<input name="reference" maxLength={120} required/></label><label>Reimbursement date<input name="date" type="date" required/></label></>}
        <label>Reason<input name="reason" maxLength={500} required/></label>
      </>}
      <div className="country-row-actions"><button type="button" className="adm-button" onClick={()=>setMode('')} disabled={busy}>Back</button>
        <button className="adm-button-primary" disabled={busy}>{busy?'Saving…':'Confirm'}</button></div>
    </form>}
  </div>;
}

function Payouts({market,endpoint}:{market:MarketCode;endpoint:string}){
  const [pages,setPages]=useState(['']),[selected,setSelected]=useState<Payout>(),[entryPages,setEntryPages]=useState(['']);
  const result=useFinance<ProviderRows<Payout>>(endpoint+'/payouts?after='+pages.at(-1));
  const entries=useFinance<ProviderRows<PayoutEntry>>(selected?.included?endpoint+'/payouts/'+selected.reference+'?after='+entryPages.at(-1):null);
  const date=(value?:string)=>adminDate(value,'Europe/London');
  return <div className="finance-list payouts-list">
    <h3>Payouts to Bank</h3><p>A customer payment and a bank payout are separate records.</p>
    {result?.error?<AdminNotice error>{result.error}</AdminNotice>:!result?<AdminSkeleton label="Loading payouts"/>:!result.data?.available?
      <div className="finance-payout-empty"><p>Payout details are managed in your payment provider account.</p>{market==='GB'&&<a className="adm-button" href="https://dashboard.stripe.com/payouts" target="_blank" rel="noreferrer">Open Stripe payout records</a>}</div>:
      <>{!result.data.items.length?<p>No GBP payouts on this page.</p>:<ul className="finance-rows">{result.data.items.map(row=><li key={row.reference}><div><strong>{adminMoney(row.amountMinor,row.currency)}</strong><small>Stripe · {row.currency}</small></div>
        <div><small>Status</small><span>{payoutNames[row.status]??'Awaiting provider status'}</span></div><div><small>Expected arrival</small><span>{row.expectedAt?date(row.expectedAt):'Not provided'}</span></div>
        <button type="button" className="adm-button" onClick={()=>{setSelected(row);setEntryPages(['']);}}>View payout</button></li>)}</ul>}
        <PageNavigation pages={pages} next={result.data.next} step={setPages}/></>}
    {selected&&<Drawer title="Stripe payout" description={adminMoney(selected.amountMinor,selected.currency)} close={()=>setSelected(undefined)}>
      <div className="finance-detail"><p>{payoutNames[selected.status]??'Status unavailable'}</p><p>Expected arrival {selected.expectedAt?date(selected.expectedAt):'not provided'}. Confirm receipt with the business bank statement.</p>
        <details className="finance-evidence"><summary>Provider reference</summary><p>{selected.reference}</p></details>
        {selected.included?<><h3>Included transactions</h3>
          {entries?.error?<AdminNotice error>{entries.error}</AdminNotice>:!entries?<AdminSkeleton label="Loading transactions"/>:!entries.data?.available?<p>Included transactions are available in Stripe.</p>:
            <><ul className="finance-entry-list">{entries.data.items.map((item,index)=><li key={item.reference+'-'+index}><strong>{item.category.replaceAll('_',' ')} · {adminMoney(item.amountMinor,item.currency)}</strong>
              <span>Fee {adminMoney(item.feeMinor,item.currency)} · Net {adminMoney(item.netMinor,item.currency)}</span><small>{item.reference}</small></li>)}</ul>
              <PageNavigation pages={entryPages} next={entries.data.next} step={setEntryPages}/></>}
        </>:<p>Stripe has not provided an included transaction list for this payout.</p>}
      </div>
    </Drawer>}
  </div>;
}
function PageNavigation({pages,next,step}:{pages:string[];next?:string;step:(values:string[])=>void}){
  if(pages.length<2&&!next)return null;
  return <div className="finance-page-buttons"><button className="adm-button" disabled={pages.length<2} onClick={()=>step(pages.slice(0,-1))}>Previous page</button>
    <button className="adm-button" disabled={!next} onClick={()=>{if(next)step([...pages,next]);}}>Next page</button></div>;
}
