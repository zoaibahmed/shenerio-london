import { useEffect, useState } from 'react';
import { ArrowRight, CreditCard, Search, SlidersHorizontal } from 'lucide-react';
import { api } from '@/lib/api';
import { marketNames, type MarketCode, type MarketNavigation, type MarketRecordFocus } from '@/lib/adminMarkets';
import { AdminEmptyState, AdminNotice, AdminPagination, AdminSkeleton } from '@/components/admin/AdminUI';
import Drawer from '@/components/admin/CountryRecordDrawer';
import { SensitiveAccess } from '@/components/admin/SensitiveAccess';
import { adminMoney } from '@/components/admin/admin-format';
import './AdminTransactions.css';

type Status = 'pending'|'processing'|'successful'|'failed'|'partially_refunded'|'refunded';
type Transaction = {
  _id:string; orderId:string; reference:string; customerName?:string; email?:string; currency:string; sandbox:boolean;
  totalPence:number; paymentMethod:string; paymentReference?:string; payment?:{providerReference?:string;merchantAccountId?:string;failureCode?:string;lastAttemptFailedAt?:string};
  transactionStatus:Status; activityAt:string; refundTotal:number; refundStatus?:string; paymentReviewRequired?:boolean;
  refunds?:{_id:string;status:string;refundPence?:number;refundProcessingStatus?:string}[];
  history?:{_id:string;action:string;createdAt:string}[];
};
type Result={items:Transaction[];total:number;limit:number};
type Props={ market:MarketCode;testAvailable:boolean;record?:MarketRecordFocus;listAllowed:boolean;marketChoices:MarketCode[];canViewReturns:boolean;open:MarketNavigation;paymentOperations?:()=>void };
const states:Record<Status,string>={pending:'Pending',processing:'Processing',successful:'Successful',failed:'Failed',partially_refunded:'Partially refunded',refunded:'Refunded'};
const methods:Record<string,string>={card:'Card',sandbox:'Card rehearsal',sandbox_cod:'Cash on delivery',CASH_ON_DELIVERY:'Cash on delivery',BANK_TRANSFER:'Bank transfer'};
const historyLabels:Record<string,string>={
  verified_provider_payment_paid:'Payment confirmed',verified_provider_payment_failed:'Provider reported payment failed',verified_provider_payment_processing:'Payment processing',card_attempt_failed:'Stripe reported an unsuccessful card attempt',
  payment_after_stock_hold_review_required:'Payment received after the stock hold ended · owner review needed',
  provider_refund_verified:'Provider confirmed refund',provider_refund_failed:'Provider reported refund failure',provider_refund_pending:'Waiting for refund confirmation',
};
const refundLabels:Record<string,string>={
  requested:'Requested',authorised:'Return approved',received:'Received',inspected:'Inspected',refund_approved:'Refund approved',settled:'Refund confirmed',
  sandbox_refund_recorded:'Test refund confirmed',requesting:'Submitting to provider',pending:'Waiting for confirmation',failed:'Provider refund failed',confirmed:'Refund confirmed',
};
const money=(total:number,currency:string)=>adminMoney(total,currency);
function date(value:string,market:MarketCode) {
  const parsed=new Date(value);
  return Number.isFinite(+parsed)?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:market==='GB'?'Europe/London':'Asia/Dhaka'}).format(parsed):'Date unavailable';
}
function useTransactions<T>(url?:string) {
  const [state,setState]=useState<{url:string;data?:T;error?:string}>();
  useEffect(()=>{
    if(!url)return;
    const request=new AbortController();
    void api<T>(url,'GET',undefined,{},request.signal)
      .then(data=>{if(!request.signal.aborted)setState({url,data});})
      .catch(failure=>{if(!request.signal.aborted)setState({url,error:failure.message});});
    return ()=>request.abort();
  },[url]);
  return state?.url===url?state:undefined;
}
export default function AdminTransactions(props:Props) {
  return <SensitiveAccess title="Verify access to payment transactions"><Transactions {...props}/></SensitiveAccess>;
}
function Transactions({market,testAvailable,record,listAllowed,marketChoices,canViewReturns,open,paymentOperations}:Props) {
  const endpoint='/admin/markets/'+market+'/transactions';
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(1);
  const [filters,setFilters]=useState({status:'',from:record?.from??'',to:record?.to??'',dataset:testAvailable?'test':'production',attention:record?.attention?'1':'',captured:record?.captured?'1':''});
  const [selection,select]=useState(record?.orderId);
  const [refresh,reload]=useState(0);
  const [showFilters,toggleFilters]=useState(Boolean(record?.from||record?.to));
  useEffect(()=>{
    const timer=window.setTimeout(()=>setQuery(search.trim()),200);
    return ()=>window.clearTimeout(timer);
  },[search]);
  const request=new URLSearchParams({...filters,q:query,page:String(page),revision:String(refresh)});
  const rows=useTransactions<Result>(listAllowed?endpoint+'?'+request:undefined);
  const detail=useTransactions<Transaction>(selection?endpoint+'/'+selection:undefined);
  const currency=market==='GB'?'GBP':'BDT';
  return <section className="transaction-workspace market-card">
    <header className="settings-detail-header"><div><h2>{marketNames[market]} payments</h2><p>Find a payment and open the related order or return.</p></div>
      {paymentOperations&&<button className="adm-text-button" type="button" onClick={paymentOperations}>Payment operations</button>}
    </header>
    {listAllowed?<><div className="transaction-search-row">
      <label className="adm-search"><Search size={16} aria-hidden="true"/><input aria-label="Search transactions" placeholder="Order, customer or payment reference" value={search} onChange={event=>{setSearch(event.target.value);setPage(1);}}/></label>
      <button type="button" className="adm-button" aria-expanded={showFilters} aria-controls="transaction-filters" onClick={()=>toggleFilters(!showFilters)}><SlidersHorizontal size={15}/> Filters</button>
    </div>
    <div id="transaction-filters" hidden={!showFilters} className="transaction-filters">
      <label>Country<select value={market} onChange={event=>open(event.target.value as MarketCode,'Payments')}>
        {marketChoices.map(code=><option key={code} value={code}>{marketNames[code]}</option>)}</select></label>
      <label>Status<select value={filters.status} onChange={event=>{setFilters({...filters,status:event.target.value});setPage(1);}}>
        <option value="">All statuses</option>{Object.entries(states).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>
      <label>From<input type="date" value={filters.from} onChange={event=>{setFilters({...filters,from:event.target.value});setPage(1);}}/></label>
      <label>Through<input type="date" value={filters.to} onChange={event=>{setFilters({...filters,to:event.target.value});setPage(1);}}/></label>
      {testAvailable&&<label className="transaction-dataset">Records<select value={filters.dataset} onChange={event=>{setFilters({...filters,dataset:event.target.value});setPage(1);}}>
        <option value="production">Business records</option><option value="test">Isolated test records</option></select></label>}
    </div>
    {(filters.attention||filters.captured)&&<div className="country-filter-chip">
      <span>{filters.attention?'Payment problems':'Confirmed receipts'}</span>
      <button type="button" className="adm-text-button" onClick={()=>{setFilters({...filters,attention:'',captured:''});setPage(1);}}>Clear filter</button>
    </div>}
    {filters.dataset==='test'&&<p className="finance-test-note">Isolated test records. No money moved.</p>}
    {rows?.error?<AdminNotice error>{rows.error} <button type="button" className="adm-text-button" onClick={()=>reload(n=>n+1)}>Retry</button></AdminNotice>:
      !rows?.data?<AdminSkeleton label="Loading transactions"/>:
      !rows.data.items.length?<AdminEmptyState icon={CreditCard} title={query||filters.status||filters.from||filters.to||filters.attention||filters.captured?'No transactions match your filters':'No payment transactions yet'}
        description={query||filters.status||filters.from||filters.to||filters.attention||filters.captured?'Clear your filters or choose a different date range.':'Payment records for this country will appear here when orders are placed.'}/>:
      <>
        <div className="transaction-table-wrap"><table className="transaction-table">
          <thead><tr><th scope="col">Order number</th><th scope="col">Customer</th><th scope="col">Amount</th><th scope="col">Payment status</th><th scope="col">Method</th><th scope="col">Date</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{rows.data.items.map(row=><tr key={row._id}>
            <td data-label="Order number"><strong>{row.reference}</strong></td>
            <td data-label="Customer">{row.customerName||'Name unavailable'}{row.email&&<small>{row.email}</small>}</td>
            <td data-label="Amount"><strong>{money(row.totalPence,row.currency)}</strong></td>
            <td data-label="Payment status"><span className="transaction-state" data-state={row.transactionStatus}>{states[row.transactionStatus]}</span></td>
            <td data-label="Method">{methods[row.paymentMethod]||'Payment'}</td>
            <td data-label="Date">{date(row.activityAt,market)}</td>
            <td><button type="button" className="adm-button" onClick={()=>select(row.orderId)}>View transaction<span className="sr-only"> {row.reference}</span></button></td>
          </tr>)}</tbody>
        </table></div>
        <AdminPagination page={page} limit={rows.data.limit} total={rows.data.total} onPage={setPage}/>
      </>}
    </>:<p>Your access is limited to the payment linked to this order.</p>}
    {selection&&<Drawer title="Transaction details" description={marketNames[market]+' · '+currency} close={()=>select(undefined)} className="settings-drawer">
      {detail?.error?<AdminNotice error>{detail.error}</AdminNotice>:!detail?.data?<AdminSkeleton label="Loading transaction"/>:
        <TransactionDetails row={detail.data} market={market} open={open} canViewReturns={canViewReturns}/>}
    </Drawer>}
  </section>;
}

function TransactionDetails({row,market,open,canViewReturns}:{row:Transaction;market:MarketCode;open:MarketNavigation;canViewReturns:boolean}) {
  function order(){open(market,'Orders',undefined,{orderId:row.orderId,section:'payment'});}
  return <>
    <div className="finance-detail-summary"><strong>{money(row.totalPence,row.currency)}</strong><p>{states[row.transactionStatus]}{row.sandbox?' · Isolated test record':''}</p></div>
    <dl className="settings-facts">
      <div><dt>Transaction ID</dt><dd>{row.paymentReference||row._id}</dd></div>
      <div><dt>Order ID</dt><dd>{row.reference}<small className="transaction-id">{row.orderId}</small></dd></div>
      <div><dt>Customer name</dt><dd>{row.customerName||'Name unavailable'}</dd></div>
      {row.email&&<div><dt>Customer email</dt><dd>{row.email}</dd></div>}
      <div><dt>Payment method</dt><dd>{methods[row.paymentMethod]||'Payment'}</dd></div>
      <div><dt>Payment activity</dt><dd>{date(row.activityAt,market)}</dd></div>
      {row.payment?.providerReference&&<div><dt>Provider reference</dt><dd>{row.payment.providerReference}</dd></div>}
      {row.payment?.merchantAccountId&&<div><dt>Original Stripe account</dt><dd>Ending in {row.payment.merchantAccountId.slice(-8)}</dd></div>}
      {row.payment?.failureCode&&<div><dt>Last unsuccessful attempt</dt><dd>{row.payment.failureCode==='card_declined'?'Card declined':row.payment.failureCode==='expired_card'?'Expired card':row.payment.failureCode==='incorrect_cvc'?'Incorrect security code':'Provider declined the payment attempt'}</dd></div>}
      <div><dt>Refunds confirmed</dt><dd>{money(row.refundTotal,row.currency)}</dd></div>
      {row.refundStatus&&<div><dt>Refund status</dt><dd>{states[row.refundStatus as Status]||refundLabels[row.refundStatus]||'Refund recorded'}</dd></div>}
    </dl>
    {row.paymentReviewRequired&&<AdminNotice error>This payment needs review. Check the payment record before sending the order.</AdminNotice>}
    {row.transactionStatus==='failed'&&<AdminNotice error>The payment failed. Open the order to check the most recent status.</AdminNotice>}
    <div className="settings-actions"><button className="adm-button-primary" type="button" onClick={order}>View order <ArrowRight size={15}/></button></div>
    {!!row.refunds?.length&&<section className="transaction-related"><h3>Returns and refunds</h3>
      <ul className="country-entry-list">{row.refunds.map(refund=><li key={refund._id}><span>
        {refundLabels[refund.refundProcessingStatus||refund.status]||'Return recorded'}
        {refund.refundPence!==undefined&&<small>{money(refund.refundPence,row.currency)}</small>}</span>
        {canViewReturns&&<button type="button" className="adm-button" onClick={()=>open(market,'Returns & refunds',undefined,{returnId:refund._id})}>View related refund</button>}
      </li>)}</ul>
    </section>}
    {!!row.history?.length&&<section className="transaction-related"><h3>Payment activity</h3>
      <ol>{row.history.map(event=><li key={event._id}>{historyLabels[event.action]} <time dateTime={event.createdAt}>{date(event.createdAt,market)}</time></li>)}</ol>
    </section>}
  </>;
}
