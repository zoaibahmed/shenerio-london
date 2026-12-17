import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowRight, Search, SlidersHorizontal, Package} from 'lucide-react';
import {api} from '@/lib/api';
import {adminDate,adminMoney} from '@/components/admin/admin-format';
import {AdminNotice,AdminEmptyState,AdminPagination,AdminSkeleton,StatusBadge} from '@/components/admin/AdminUI';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import {SensitiveAccess} from '@/components/admin/SensitiveAccess';
import {useAdminConfirm} from '@/components/admin/useAdminConfirm';
import {marketNames,type MarketCode,type MarketRecordFocus,type MarketNavigation} from '@/lib/adminMarkets';
import './MarketOrderWorkspace.css';

type Order={
  _id:string; reference:string; marketCode?:MarketCode; currency:string; createdAt:string; customerLabel?:string;
  status:string; paymentStatus:string; paymentMethod?:string; canPack:boolean; sandbox:boolean; hasPayment?:boolean; totalPence?:number;
  subtotalPence?:number;discountPence?:number;shippingPence?:number;taxPence?:number;paymentFeePence?:number;
  shippingMethod?:string; shippingDescription?:string; warehouseName?:string; warehouseId?:string; stockDisposition?:string; inventoryScheme?:string;
  packing?:{startedAt?:string;completedAt?:string;issue?:{type:string;note?:string}};
  shipment?:{stage?:string;bookingReference?:string;trackingReference?:string;trackingUrl?:string;handedOverAt?:string;labelReference?:string;pickupDate?:string;issue?:{note:string};parcel?:Record<string,number>};
  courierName?:string; trackingReference?:string; trackingUrl?:string; deliveryState?:string; codReconciliation?:string;
  lines?:{productId:string;name:string;qty:number;image?:string;sku?:string;pricePence?:number}[]; requests?:{_id:string;type:string;status:string;refundPence?:number}[];
  events?:{_id:string;action:string;createdAt:string}[];
};
type Result={items:Order[];total:number;page:number;limit:number;dataset:string};
type Picking={warehouse?:string;items:{lotId:string;productId:string;warehouseId:string;name?:string;batch?:string;qty:number;available:boolean}[]};
type Props={market:MarketCode;markets:MarketCode[];initialTab?:string;shipments:boolean;capabilities:string[];owner:boolean;record?:MarketRecordFocus;openRecord:MarketNavigation};
const orderViews=[['new','New Orders'],['to_pack','To Pack'],['ready_to_send','Ready to Send'],['on_the_way','On the Way'],['delivered','Delivered'],['problems','Problems'],['cancelled','Cancelled'],['all','All orders']];
const deliveryViews=[['ready_to_send','Ready to Send'],['booked','Booked'],['waiting_pickup','Waiting for Pickup'],['handed_over','Handed to Courier'],['on_the_way','On the Way'],['delivered','Delivered'],['shipment_issue','Problems']];
const initial={q:'',from:'',to:'',payment:'',returns:'',dataset:'all',staff:'',fulfilment:'',method:''};
const packingIssues={missing:'Product missing',damaged:'Damaged product',shortage:'Quantity shortage',partial:'Partial packing',incorrect:'Incorrect item',cancellation_requested:'Cancellation requested'};
const labels:Record<string,string>={pending:'New order',processing:'Packing',packed:'Packed',booked:'Booked',waiting_pickup:'Waiting for pickup',handed_to_courier:'Handed to courier',dispatched:'Handed to courier',in_transit:'On the way',out_for_delivery:'Out for delivery',delivered:'Delivered',failed:'Delivery failed',attempted:'Delivery attempted',delayed:'Delayed',refused:'Customer refused delivery',lost:'Parcel lost',damaged:'Parcel damaged',returned_to_sender:'Returned to sender',cancelled:'Order cancelled',fulfilled:'Completed'};
const paymentLabels:Record<string,string>={pending:'Payment needed',unpaid:'Payment needed',paid:'Payment received',failed:'Payment failed',sandbox_confirmed:'Test payment confirmed',sandbox_collected:'Test cash confirmed',refunded:'Refunded'};
const paymentMethods:Record<string,string>={card:'Card',sandbox:'Test card',CASH_ON_DELIVERY:'Cash on delivery',BANK_TRANSFER:'Bank transfer'};
const carrierNext:Record<string,string[]>={
  handed_to_courier:['in_transit','out_for_delivery','attempted','failed','delayed','refused','returned_to_sender','lost','damaged','delivered'],
  in_transit:['out_for_delivery','attempted','failed','delayed','refused','returned_to_sender','lost','damaged','delivered'],
  delayed:['in_transit','out_for_delivery','attempted','failed','returned_to_sender','lost','damaged','delivered'],
  out_for_delivery:['attempted','failed','delayed','refused','returned_to_sender','lost','damaged','delivered'],
  attempted:['out_for_delivery','failed','refused','returned_to_sender','lost','damaged','delivered'],
  failed:['in_transit','out_for_delivery','returned_to_sender','lost','damaged','delivered'],
  lost:['in_transit','returned_to_sender','delivered'],damaged:['returned_to_sender','delivered'],refused:['returned_to_sender','out_for_delivery'],
};
const events:Record<string,string>={order_processing:'Packing started',order_packed:'Packed',order_dispatched:'Parcel handed to courier',order_delivered:'Delivered',order_cancelled:'Order cancelled',shipment_booked:'Courier booking saved',shipment_waiting_pickup:'Waiting for pickup',shipment_booking_problem:'Courier booking problem reported',packing_problem_reported:'Packing problem reported',packing_problem_cleared:'Packing problem cleared',payment_hold_expired:'Unpaid order expired',verified_provider_payment_paid:'Payment received',sandbox_cod_collection_recorded:'Test cash receipt recorded',shipping_information_updated:'Tracking updated'};
const isCod=(order:Order)=>order.paymentMethod==='CASH_ON_DELIVERY';
const payment=(order:Order)=>isCod(order)&&['pending','unpaid'].includes(order.paymentStatus)?order.status==='delivered'?'Cash still pending':'Cash on delivery':paymentLabels[order.paymentStatus]??'Payment status unavailable';
function carrierTime(form:FormData) {
  const value=String(form.get('carrierTime')??'');
  return value?{deliveryOccurredAt:new Date(value).toISOString()}:{};
}
const delivery=(order:Order)=>labels[order.deliveryState||order.shipment?.stage||(order.packing?.completedAt&&order.status==='processing'?'packed':order.status)]??'Order received';
function next(order:Order,mayPack:boolean,mayDispatch:boolean){
  if(order.status==='cancelled')return 'View order';
  if(order.packing?.issue)return 'Review packing problem';
  if(order.shipment?.issue&&order.status==='processing')return 'Review booking';
  if(order.status==='delivered')return 'View delivery';
  if(order.status==='dispatched')return 'Track Parcel';
  if(!order.canPack)return 'Check payment';
  if(order.packing?.completedAt)return mayDispatch?(order.shipment?.stage?'Confirm handover':'Book courier'):'View packed order';
  return mayPack?'Pack order':'View order';
}
function useRecord<T>(path:string){
  const [data,setData]=useState<T>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    void api<T>(path,'GET',undefined,{},abort.signal).then(setData).catch(error=>{if(!abort.signal.aborted)setError(error.message);});
    return()=>abort.abort();
  },[path]);
  return {data,error};
}
export default function MarketOrderWorkspace({market,markets,initialTab,shipments,capabilities,owner,record,openRecord}:Props){
  const can=(key:string)=>owner||capabilities.includes(key);
  const views=shipments?deliveryViews:orderViews;
  const endpoint='/admin/markets/'+market+'/orders';
  const tz=market==='BD'?'Asia/Dhaka':'Europe/London';
  const [tab,setTab]=useState(initialTab??(record?.productId||record?.warehouseId?'all':views[0][0]));
  const [filters,setFilters]=useState({...initial,from:record?.from??'',to:record?.to??'',dataset:record?.dataset??initial.dataset});
  const [page,setPage]=useState(1);
  const [expanded,setExpanded]=useState(Boolean(record?.from||record?.to));
  const [list,setList]=useState<{key:string;data?:Result;error?:string}>();
  const [refresh,setRefresh]=useState(0);
  const [orderId,setOrderId]=useState(record?.orderId);
  const [detail,setDetail]=useState<Order>();
  const [detailError,setDetailError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [showAction,setShowAction]=useState('');
  const {confirm,dialog}=useAdminConfirm();
  const query=new URLSearchParams({...filters,tab:filters.q.trim()&&tab===views[0][0]?'all':tab,page:String(page),productId:record?.productId??'',warehouseId:record?.warehouseId??''}).toString();
  const listKey=endpoint+'?'+query+'#'+refresh;
  const result=list?.key===listKey?list:undefined;
  useEffect(()=>{
    const request=new AbortController();
    const timer=setTimeout(()=>{
      void api<Result>(endpoint+'?'+query,'GET',undefined,{},request.signal)
        .then(data=>{if(!request.signal.aborted)setList({key:listKey,data});})
        .catch(error=>{if(!request.signal.aborted)setList({key:listKey,error:error.message});});
    },180);
    return()=>{clearTimeout(timer);request.abort();};
  },[endpoint,query,listKey]);
  useEffect(()=>{
    if(!orderId)return;
    const request=new AbortController();
    void api<Order>(endpoint+'/'+orderId,'GET',undefined,{},request.signal)
      .then(value=>{if(!request.signal.aborted)setDetail(value);})
      .catch(error=>{if(!request.signal.aborted)setDetailError(error.message);});
    return()=>request.abort();
  },[endpoint,orderId,refresh]);
  function updateFilter(name:keyof typeof initial,value:string){setFilters(previous=>({...previous,[name]:value}));setPage(1);}
  function open(id:string){setDetail(undefined);setDetailError('');setNotice('');setShowAction('');setOrderId(id);}
  async function change(path:string,body:unknown){
    if(!orderId||busy)return;
    setBusy(true);setDetailError('');setNotice('');
    try{
      await api(endpoint+'/'+orderId+path,path?'POST':'PATCH',body);
      setDetail(await api<Order>(endpoint+'/'+orderId));
      const operation=body as {action?:string};
      setNotice('Saved.');setShowAction(path==='/packing'&&operation.action!=='confirm'?'pack':'');setRefresh(value=>value+1);
    }catch(error){setDetailError((error as Error).message);}
    finally{setBusy(false);}
  }
  const order=detail?._id===orderId?detail:undefined;
  const nextSection=showAction==='pack'?'packing':showAction?'shipment':record?.section;
  const openOrder=order?._id;
  useEffect(()=>{
    if(!openOrder||!nextSection)return;
    const frame=requestAnimationFrame(()=>{
      const target=document.querySelector<HTMLElement>('.market-order-drawer details[data-order-section="'+nextSection+'"] > summary');
      target?.focus();
    });
    return()=>cancelAnimationFrame(frame);
  },[nextSection,openOrder]);
  const mayPack=can('orders.pack'),mayDispatch=can('orders.dispatch');
  const mayCancel=can('orders.update')&&order&&['pending','processing'].includes(order.status)&&
    order.paymentMethod!=='card'&&(order.sandbox||isCod(order)&&['pending','unpaid'].includes(order.paymentStatus));
  const returnLink=(id:string)=>openRecord(market,'Returns & refunds',undefined,{returnId:id});
  const stockLink=(focus:MarketRecordFocus)=>openRecord(market,'Inventory',undefined,focus);
  const pickup=order?.shipment?.stage==='waiting_pickup';
  const nextLabel=order?next(order,mayPack,mayDispatch):'';
  const time=(value?:string)=>adminDate(value,tz);
  return <div className="market-orders">
    {dialog}
    <nav className="market-order-tabs" aria-label={shipments?'Delivery views':'Order views'}>
      {views.map(([value,label])=><button type="button" key={value} aria-pressed={tab===value} onClick={()=>{setTab(value);setPage(1);}}>{label}</button>)}
    </nav>
    <div className="market-order-list">
      <div className="market-order-search">
        <label className="adm-search"><Search size={17} aria-hidden="true"/><input aria-label="Search orders" placeholder="Order or tracking number" value={filters.q} onChange={e=>updateFilter('q',e.target.value)}/></label>
        <button type="button" className="adm-button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><SlidersHorizontal size={16} aria-hidden="true"/>Filter</button>
      </div>
      {expanded&&<div className="adm-order-filters">
        <label>Order view<select aria-label="Order view" value={tab} onChange={e=>{setTab(e.target.value);setPage(1);}}>{views.map(([key,label])=><option key={key} value={key}>{label}</option>)}{!views.some(([key])=>key==='all')&&<option value="all">All orders</option>}{!shipments&&<><option value="delivered">Delivered</option><option value="cancelled">Cancelled</option></>}</select></label>
        <label>Payment<select value={filters.payment} onChange={e=>updateFilter('payment',e.target.value)}><option value="">All payment states</option>{Object.entries(paymentLabels).filter(([key])=>!key.startsWith('sandbox')||result?.data?.dataset==='isolated-test'||filters.dataset==='sandbox').map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        {can('finance.read')&&<label>Method<select aria-label="Filter by payment method" value={filters.method} onChange={e=>updateFilter('method',e.target.value)}><option value="">All methods</option><option value="card">Card</option><option value="CASH_ON_DELIVERY">Cash on delivery</option></select></label>}
        <label>Returns<select aria-label="Returns" value={filters.returns} onChange={e=>updateFilter('returns',e.target.value)}><option value="">All orders</option><option value="return_requested">Open returns</option><option value="refund_pending">Refund pending</option><option value="refunded">Refunded</option></select></label>
        <label>From<input type="date" value={filters.from} onChange={e=>updateFilter('from',e.target.value)}/></label>
        <label>To<input type="date" value={filters.to} onChange={e=>updateFilter('to',e.target.value)}/></label>
        <label>Staff<select value={filters.staff} onChange={e=>updateFilter('staff',e.target.value)}><option value="">Everyone</option><option value="mine">Packed or booked by me</option></select></label>
        {(result?.data?.dataset==='isolated-test'||filters.dataset!=='all')&&<label>Order environment<select value={filters.dataset} onChange={e=>updateFilter('dataset',e.target.value)}><option value="all">All environments</option><option value="sandbox">Test orders</option><option value="production">Production orders</option></select></label>}
        {markets.length>1?<label>Country<select value={market} onChange={e=>openRecord(e.target.value as MarketCode,shipments?'Shipments & tracking':'Orders',tab)}>{markets.map(code=><option key={code} value={code}>{marketNames[code]}</option>)}</select></label>:<p>Country · {marketNames[market]}</p>}
        <button type="button" className="adm-text-button" onClick={()=>{setFilters(initial);setTab(views[0][0]);setPage(1);}}>Clear filters</button>
      </div>}
      {(record?.productId||record?.warehouseId)&&<p className="country-focus">Orders for the selected {record.productId?'product':'warehouse'}. <button className="adm-text-button" onClick={()=>openRecord(market,'Orders','all',{})}>View all orders</button></p>}
      {!result?<AdminSkeleton label="Loading orders"/>:result.error?<AdminNotice error>{result.error} <button className="adm-text-button" onClick={()=>setRefresh(value=>value+1)}>Try again</button></AdminNotice>:result.data?.items.length?<section aria-label="Orders table">
        <ul className="market-order-rows">
          {result.data.items.map(row=><li key={row._id}>
            <div><strong>{row.reference}</strong><small>{row.customerLabel} · {marketNames[market]}</small>{row.sandbox&&<small>Test order</small>}</div>
            <div><small>Date and total</small><span>{time(row.createdAt)}</span><strong>{typeof row.totalPence==='number'?adminMoney(row.totalPence,row.currency):row.currency+' · Restricted'}</strong></div>
            <div><small>Payment</small><span>{payment(row)}</span></div>
            <div><small>Delivery</small><span>{delivery(row)}</span></div>
            <button type="button" className="adm-button" aria-label={'View '+row.reference} onClick={()=>open(row._id)}>{next(row,mayPack,mayDispatch)}<ArrowRight size={15} aria-hidden="true"/></button>
          </li>)}
        </ul>
        <AdminPagination page={page} total={result.data.total} limit={result.data.limit} onPage={setPage}/>
      </section>:<AdminEmptyState icon={Package} title="No orders in this view" description={filters.q?'Try a different order or tracking number.':'Choose another view or clear the filters.'}/>}
    </div>
    {orderId&&<CountryRecordDrawer className="market-order-drawer" title={order?.reference??'Order details'} description={marketNames[market]+(order?' · '+time(order.createdAt):'')} busy={busy} close={()=>{setOrderId(undefined);setDetail(undefined);}}>
      {detailError&&<AdminNotice error>{detailError}</AdminNotice>}
      {notice&&<AdminNotice>{notice}</AdminNotice>}
      {!order&&!detailError&&<AdminSkeleton label="Opening order"/>}
      {order&&<div className="market-order-detail">
        <div className="order-work-summary">
          <div><small>{order.customerLabel}{order.sandbox?' · Test order':''}</small><strong>{delivery(order)}</strong><p>{payment(order)}</p></div>
          <strong>{typeof order.totalPence==='number'?adminMoney(order.totalPence,order.currency):order.currency}</strong>
        </div>
        {!['cancelled','delivered','fulfilled'].includes(order.status)&&<section className="order-work-next">
          <h3>{nextLabel}</h3>
          <p>{!order.canPack?'Wait for confirmed payment or review the payment before packing.':order.shipment?.issue?'Check the booking with the courier before handing over the parcel.':order.packing?.issue?'Check the stock or cancellation request before continuing.':order.status==='dispatched'?'Only record updates reported by the courier.':isCod(order)?'The customer will pay on delivery.':'Payment is confirmed. This order can be prepared.'}</p>
          {order.inventoryScheme==='market-lots'&&order.stockDisposition==='reserved'&&order.canPack&&!order.packing?.completedAt&&mayPack&&
            <button type="button" className="adm-button-primary" disabled={busy} onClick={()=>order.packing?.startedAt?setShowAction('pack'):void change('/packing',{action:'start'})}>{order.packing?.startedAt?'Open picking list':'Start packing'}</button>}
          {order.packing?.completedAt&&order.status==='processing'&&mayDispatch&&(order.shipment?.stage&&!order.shipment?.issue?
            <button type="button" className="adm-button-primary" onClick={()=>setShowAction('handover')}>Confirm handover</button>:
            <button type="button" className="adm-button-primary" onClick={()=>setShowAction('booking')}>Record courier booking</button>)}
          {order.status==='dispatched'&&mayDispatch&&carrierNext[order.deliveryState??'handed_to_courier']&&<button type="button" className="adm-button-primary" onClick={()=>setShowAction('tracking')}>Update tracking</button>}
        </section>}
        <section className="order-work-section"><h3>Products ordered</h3><ul className="order-work-items">{order.lines?.map(item=><li key={item.productId}>
          <div className="order-item-identity">{item.image&&<img src={item.image} alt="" width="43" height="49" loading="lazy"/>}<div><strong>{item.name}</strong>{item.sku&&<small>{item.sku}</small>}</div></div>
          <span>{item.qty} {item.qty===1?'unit':'units'}{item.pricePence!==undefined?' · '+adminMoney(item.pricePence,order.currency)+' each':''}</span>
        </li>)}</ul>
          <dl className="settings-facts">{[['Subtotal',order.subtotalPence],['Discount',order.discountPence],['Delivery',order.shippingPence],['Payment fee',order.paymentFeePence],['Tax included',order.taxPence],['Total',order.totalPence]].map(([label,value])=>
            typeof value==='number'&&<div key={String(label)}><dt>{label}</dt><dd>{adminMoney(value,order.currency)}</dd></div>)}</dl>
        </section>
        <Disclosure title="Customer and address">
          {can('orders.address')&&<SensitiveAccess title="Confirm your identity to view the address"><OrderAddress path={endpoint+'/'+order._id+'/delivery-address'}/></SensitiveAccess>}
          {!can('orders.address')&&<p>Delivery details are available to authorised order staff.</p>}
          {can('customers.masked')&&<Disclosure title="View Customer"><SensitiveAccess title="Confirm your identity to view the customer"><CustomerRecord path={endpoint+'/'+order._id+'/customer'}/></SensitiveAccess></Disclosure>}
        </Disclosure>
        <Disclosure title="Payment" section="payment" reveal={record?.section==='payment'}>
          {order.paymentMethod&&paymentMethods[order.paymentMethod]&&<p>{paymentMethods[order.paymentMethod]}</p>}
          <p>{payment(order)}{isCod(order)&&order.status==='delivered'&&order.paymentStatus!=='sandbox_collected'?'. Confirm the actual cash collection separately.':''}</p>
          {order.hasPayment&&(can('finance.read')||can('transaction.order')||can('transaction.returns'))&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Payments',undefined,{orderId:order._id,section:'transaction'})}>View Payment Transaction</button>}
          {can('finance.read')&&<>
            <Disclosure title="View Payment Record"><SensitiveAccess title="Confirm your identity to view payment">
              <PaymentRecord key={order.paymentStatus} path={endpoint+'/'+order._id+'/payment'}/>
            </SensitiveAccess></Disclosure>
          </>}
        </Disclosure>
        <Disclosure section="packing" title={order.stockDisposition&&order.inventoryScheme==='market-lots'?'Stock set aside for this order':'Packing and delivery'} reveal={showAction==='pack'}>
          {order.warehouseName&&<p>Dispatch location: {order.warehouseName}</p>}
          {order.inventoryScheme==='market-lots'&&(mayPack||can('stock.read')||mayDispatch)&&<Packing path={endpoint+'/'+order._id+'/picking'} order={order} enabled={mayPack&&order.canPack&&order.status==='processing'&&order.stockDisposition==='reserved'&&!order.packing?.completedAt} busy={busy} change={body=>change('/packing',body)} stockLink={can('stock.read')?stockLink:undefined}/>}
        </Disclosure>
        <Disclosure title="Tracking" section="shipment" reveal={['booking','handover','tracking'].includes(showAction)||record?.section==='shipment'}>
          {order.courierName&&<p>Courier: {order.courierName}</p>}
          {order.shippingDescription&&<p>{order.shippingDescription}</p>}
          {order.trackingReference&&<p>Tracking number · {order.trackingReference}</p>}
          {order.trackingUrl&&<a href={order.trackingUrl} target="_blank" rel="noreferrer">Open courier tracking</a>}
          {order.shipment?.bookingReference&&<p>Booking reference · {order.shipment.bookingReference}</p>}
          {order.shipment?.labelReference&&<p>Label reference · {order.shipment.labelReference}</p>}
          {order.shipment?.pickupDate&&<p>Scheduled pickup · {order.shipment.pickupDate}</p>}
          {order.shipment?.handedOverAt&&<p>Actual handover · {time(order.shipment.handedOverAt)}</p>}
          {order.shipment?.issue&&<AdminNotice error>{order.shipment.issue.note}</AdminNotice>}
          {order.packing?.completedAt&&order.status==='processing'&&mayDispatch&&<>
            <Disclosure title={order.shipment?.stage?'Edit courier booking':'Record courier booking'} reveal={showAction==='booking'}>
              <Booking order={order} busy={busy} change={body=>change('/shipment',body)}/>
            </Disclosure>
            {!!order.shipment?.stage&&!order.shipment.issue&&<>
              {!pickup&&<button className="adm-button" disabled={busy} onClick={()=>void change('/shipment',{action:'pickup'})}>Waiting for pickup</button>}
              <Disclosure title="Record actual handover" reveal={showAction==='handover'}>
                <form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void change('',{status:'dispatched',deliveryEvidence:form.get('evidence'),...carrierTime(form)});}}>
                  <p>Record this after the courier has taken the parcel. This removes the packed units from stock once.</p>
                  <label>Handover reference or confirmation<input name="evidence" required maxLength={500}/></label>
                  <label>Actual handover time (optional)<input name="carrierTime" type="datetime-local"/><small>Uses your device’s time zone. Leave blank to record it now.</small></label>
                  <button className="adm-button-primary" disabled={busy}>Record handover</button>
                </form>
              </Disclosure>
            </>}
          </>}
          {['dispatched','delivered'].includes(order.status)&&mayDispatch&&<Delivery order={order} change={body=>change('',body)} busy={busy}/>}
          {!shipments&&(order.packing?.completedAt||['dispatched','delivered'].includes(order.status))&&<button className="adm-text-button" onClick={()=>openRecord(market,'Shipments & tracking',undefined,{orderId:order._id,section:'shipment'})}>Open delivery workspace</button>}
        </Disclosure>
        <Disclosure title="Returns and cancellations">
          {order.requests?.length?<ul>{order.requests.map(request=><li key={request._id}>{request.type==='cancel'?'Cancellation':'Return'} · <StatusBadge value={request.status}/>
            {request.refundPence!==undefined&&<span> · {adminMoney(request.refundPence,order.currency)}</span>}
            {(can('returns.manage')||can('refund.approve'))&&<button className="adm-text-button" onClick={()=>returnLink(request._id)}>Open case</button>}</li>)}</ul>:<p>No requests recorded.</p>}
          {(can('returns.manage')||can('returns.request'))&&<RequestForm order={order} change={body=>change('/returns',body)} busy={busy}/>}
          {mayCancel&&<button className="adm-button-danger" disabled={busy} onClick={async()=>{if(await confirm({title:'Cancel this order?',description:'Any stock held for this order will be released once.',confirmLabel:'Cancel order',destructive:true}))await change('',{status:'cancelled'});}}>Cancel order</button>}
        </Disclosure>
        <Disclosure title="Activity history">
          <ol className="market-order-events">{order.events?.map(event=><li key={event._id}><strong>{events[event.action]??(event.action.startsWith('delivery_')?labels[event.action.slice(9)]:undefined)??'Order updated'}</strong><time dateTime={event.createdAt}>{time(event.createdAt)}</time></li>)}<li><strong>Order placed</strong><time dateTime={order.createdAt}>{time(order.createdAt)}</time></li></ol>
        </Disclosure>
      </div>}
    </CountryRecordDrawer>}
  </div>;
}

function Disclosure({title,reveal=false,section,children}:{title:string;reveal?:boolean;section?:string;children:ReactNode}){
  const [opened,setOpened]=useState(reveal);
  return <details className="order-work-section" data-order-section={section} open={opened||reveal} onToggle={event=>setOpened(event.currentTarget.open)}><summary>{title}</summary>{(opened||reveal)&&children}</details>;
}

function Packing({path,order,enabled,busy,change,stockLink}:{path:string;order:Order;enabled:boolean;busy:boolean;change:(body:unknown)=>Promise<void>;stockLink?:(focus:MarketRecordFocus)=>void}){
  const {data,error}=useRecord<Picking>(path);
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!data)return <AdminSkeleton label="Loading picking list"/>;
  return <>
    {!!order.packing?.issue&&<AdminNotice error>{packingIssues[order.packing.issue.type as keyof typeof packingIssues]}{order.packing.issue.note?' · '+order.packing.issue.note:''}</AdminNotice>}
    <form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void change({action:'confirm',items:data.items.filter(item=>form.has(item.lotId)).map(item=>({lotId:item.lotId,quantity:item.qty}))});}}>
      <ul className="order-work-items">{data.items.map(item=><li key={item.lotId}><div>
        {enabled?<label className="market-pack-check"><input type="checkbox" name={item.lotId} required disabled={!item.available||!!order.packing?.issue}/>{item.qty} × {item.name}</label>:<strong>{item.qty} × {item.name}</strong>}
        <small>{item.batch?'Batch '+item.batch:'Batch unavailable'}{order.stockDisposition==='reserved'&&!item.available?' · Check this batch':''}</small>
      </div>{stockLink&&item.batch&&<button type="button" className="adm-text-button" onClick={()=>stockLink({productId:item.productId,warehouseId:item.warehouseId,lotId:item.lotId,section:'batches'})}>Open stock batch</button>}</li>)}</ul>
      {!data.items.length&&<p>No batches are assigned to this order.</p>}
      {enabled&&!order.packing?.issue&&<button className="adm-button-primary" disabled={busy||!data.items.length||data.items.some(item=>!item.available)}>Confirm packing</button>}
    </form>
    {enabled&&<Disclosure title="Report packing problem"><form className="market-order-form" onSubmit={e=>{e.preventDefault();void change({action:'issue',...Object.fromEntries(new FormData(e.currentTarget))});}}>
      <label>Problem<select name="issue" required>{Object.entries(packingIssues).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>What happened?<textarea name="note" rows={2} required maxLength={500}/></label>
      <button className="adm-button" disabled={busy}>Save packing problem</button>
    </form></Disclosure>}
    {enabled&&order.packing?.issue&&<button className="adm-button" disabled={busy} onClick={()=>void change({action:'resume'})}>Resume packing</button>}
    {stockLink&&<div className="country-row-actions">{order.warehouseId&&<button className="adm-text-button" onClick={()=>stockLink({warehouseId:order.warehouseId,section:'batches'})}>Warehouse stock</button>}<button className="adm-text-button" onClick={()=>stockLink({orderId:order._id,section:'history'})}>Stock history for this order</button></div>}
  </>;
}

function Booking({order,busy,change}:{order:Order;busy:boolean;change:(body:unknown)=>Promise<void>}){
  const parcel=order.shipment?.parcel;
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const measures=['weightGrams','lengthCm','widthCm','heightCm'].filter(key=>form.get(key));
    await change({action:'book',serviceId:order.shippingMethod,bookingReference:form.get('bookingReference'),trackingReference:form.get('trackingReference'),trackingUrl:form.get('trackingUrl'),labelReference:form.get('labelReference'),pickupDate:form.get('pickupDate'),...Object.fromEntries(measures.map(key=>[key,Number(form.get(key))]))});
  }
  return <>
    <form className="market-order-form" onSubmit={submit}>
      <p>Book through the approved courier’s portal before entering the reference here.</p>
      <label>Delivery service<select required defaultValue={order.shippingMethod??''}><option value="">No service assigned</option>{order.shippingMethod&&<option value={order.shippingMethod}>{order.shippingDescription??'Assigned service'}</option>}</select></label>
      <label>Booking reference<input name="bookingReference" defaultValue={order.shipment?.bookingReference} maxLength={120}/></label>
      <label>Tracking number (if issued)<input name="trackingReference" defaultValue={order.shipment?.trackingReference} maxLength={120}/></label>
      <label>Official tracking link (optional)<input type="url" name="trackingUrl" defaultValue={order.shipment?.trackingUrl} maxLength={500} placeholder="https://"/></label>
      <label>Scheduled pickup date (optional)<input name="pickupDate" type="date" defaultValue={order.shipment?.pickupDate}/></label>
      <details className="order-work-section"><summary>Parcel and label details</summary><div className="market-order-form">
        <label>Shipping label reference<input name="labelReference" defaultValue={order.shipment?.labelReference} maxLength={160}/></label>
        {Object.entries({weightGrams:'Weight (g)',lengthCm:'Length (cm)',widthCm:'Width (cm)',heightCm:'Height (cm)'}).map(([key,label])=><label key={key}>{label}<input name={key} type="number" min="1" max={key==='weightGrams'?100000:500} defaultValue={parcel?.[key]}/></label>)}
      </div></details>
      <button className="adm-button-primary" disabled={busy||!order.shippingMethod}>Save booking</button>
    </form>
    <Disclosure title="Report booking problem"><form className="market-order-form" onSubmit={e=>{e.preventDefault();void change({action:'problem',note:new FormData(e.currentTarget).get('note')});}}>
      <label>What happened?<input name="note" required maxLength={500}/></label><button className="adm-button" disabled={busy}>Save booking problem</button>
    </form></Disclosure>
  </>;
}

function Delivery({order,change,busy}:{order:Order;change:(body:unknown)=>Promise<void>;busy:boolean}){
  const options=carrierNext[order.deliveryState??'handed_to_courier'];
  return <>
    {order.status==='dispatched'&&!!options?.length&&<form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);const date=carrierTime(form);form.delete('carrierTime');const data=Object.fromEntries(form);void change({...data,...date,...(data.deliveryState==='delivered'?{status:'delivered'}:{})});}}>
      <label>Courier update<select name="deliveryState" aria-label="Courier update" required defaultValue=""><option value="">Choose the reported status</option>{options.map(value=><option key={value} value={value}>{labels[value]}</option>)}</select></label>
      <label>Carrier update or evidence reference<input name="deliveryEvidence" required maxLength={500}/></label>
      <label>Time reported by the courier (optional)<input name="carrierTime" type="datetime-local"/><small>Uses your device’s time zone.</small></label>
      <label>Location reported by the courier (optional)<input name="deliveryLocation" maxLength={120}/></label>
      <button className="adm-button-primary" disabled={busy}>Save delivery update</button>
    </form>}
    <Disclosure title="Edit tracking details"><form className="market-order-form" onSubmit={e=>{e.preventDefault();void change(Object.fromEntries(new FormData(e.currentTarget)));}}>
      <label>Tracking number<input name="trackingReference" defaultValue={order.trackingReference} maxLength={120}/></label>
      <label>Official tracking link<input name="trackingUrl" type="url" defaultValue={order.trackingUrl} maxLength={500} /></label>
      <button className="adm-button" disabled={busy}>Save tracking details</button>
    </form></Disclosure>
  </>;
}

function RequestForm({order,change,busy}:{order:Order;change:(body:unknown)=>Promise<void>;busy:boolean}){
  const cancel=['pending','processing'].includes(order.status);
  if(order.status==='cancelled'||!cancel&&!order.lines?.length)return null;
  return <Disclosure title={cancel?'Record cancellation request':'Request Return'}><form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void change({type:cancel?'cancel':'return',productId:String(form.get('product')??''),quantity:Number(form.get('quantity')??0),reason:String(form.get('reason')??'')});}}>
    {!cancel&&<><label>Product<select name="product" required>{order.lines?.map(item=><option key={item.productId} value={item.productId}>{item.name}</option>)}</select></label><label>Quantity<input type="number" name="quantity" min="1" defaultValue="1" required/></label></>}
    <label>Reason<input name="reason" maxLength={500}/></label><button className="adm-button" disabled={busy}>Save request</button>
  </form></Disclosure>;
}

type OrderAddressData={name:string;line1:string;line2?:string;city:string;region?:string;postalCode:string;phone?:string;country?:MarketCode};
const formatAddress=(address:OrderAddressData)=>[address.name,address.line1,address.line2,address.city,address.region,address.postalCode,address.country&&marketNames[address.country]].filter(Boolean).join(', ');
function OrderAddress({path}:{path:string}){
  const {data,error}=useRecord<{deliveryAddress?:OrderAddressData;billingAddress?:OrderAddressData;address?:string;email?:string;orderNote?:string}>(path);
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!data)return <AdminSkeleton label="Loading address"/>;
  const address=data.deliveryAddress;
  return <><address>{address?formatAddress(address):data.address}</address>{address?.phone&&<p>{address.phone}</p>}{data.email&&<p>{data.email}</p>}
    {data.orderNote&&<p>Order note · {data.orderNote}</p>}
    {data.billingAddress&&<div className="order-billing-address"><strong>Billing address</strong><address>{formatAddress(data.billingAddress)}</address></div>}</>;
}
function CustomerRecord({path}:{path:string}){
  const {data,error}=useRecord<{reference:string;guest:boolean;orderCount:number;maskedContact?:string}>(path);
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!data)return <AdminSkeleton label="Loading customer record"/>;
  return <p>{data.guest?'Guest customer':'Store account'}{data.maskedContact?' · '+data.maskedContact:''} · {data.orderCount} {data.orderCount===1?'order':'orders'} in this country</p>;
}
function PaymentRecord({path}:{path:string}){
  const {data,error}=useRecord<Order&{collection?:{reference?:string;amountMinor?:number};payment?:{provider?:string;providerReference?:string}}>(path);
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!data)return <AdminSkeleton label="Loading payment record"/>;
  return <>
    <p>{data.reference} · {payment(data)}{typeof data.totalPence==='number'?' · '+adminMoney(data.totalPence,data.currency):''}</p>
    {data.payment?.providerReference&&<p>Provider reference · {data.payment.providerReference}</p>}
    {data.collection?.reference&&<p>Cash receipt · {data.collection.reference}</p>}
  </>;
}
