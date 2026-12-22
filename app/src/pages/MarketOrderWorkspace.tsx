import {Fragment,useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowRight, Check, Search, SlidersHorizontal, Package} from 'lucide-react';
import {api} from '@/lib/api';
import {adminDate,adminMoney} from '@/components/admin/admin-format';
import {AdminNotice,AdminEmptyState,AdminPagination,AdminSkeleton,StatusBadge} from '@/components/admin/AdminUI';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import {SensitiveAccess} from '@/components/admin/SensitiveAccess';
import {useAdminConfirm} from '@/components/admin/useAdminConfirm';
import {marketNames,type MarketCode,type MarketRecordFocus,type MarketNavigation} from '@/lib/adminMarkets';
import {cleanTracking,companyFor} from '@/lib/deliveryCompanies';
import './MarketOrderWorkspace.css';

type Order={
  _id:string; reference:string; marketCode?:MarketCode; currency:string; createdAt:string; customerLabel?:string;
  status:string; paymentStatus:string; paymentMethod?:string; canPack:boolean; sandbox:boolean; hasPayment?:boolean; totalPence?:number;
  subtotalPence?:number;discountPence?:number;shippingPence?:number;taxPence?:number;paymentFeePence?:number;
  shippingMethod?:string; shippingDescription?:string; warehouseName?:string; warehouseId?:string; stockDisposition?:string; inventoryScheme?:string;
  packing?:{startedAt?:string;completedAt?:string;issue?:{type:string;note?:string}};
  shipment?:{stage?:string;selfDelivery?:boolean;courierId?:string;courierName?:string;bookingReference?:string;trackingReference?:string;trackingUrl?:string;handedOverAt?:string;labelReference?:string;pickupDate?:string;issue?:{note:string};parcel?:Record<string,number>};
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
const events:Record<string,string>={order_processing:'Packing started',order_packed:'Packed',order_dispatched:'Parcel sent',order_delivered:'Delivered',order_cancelled:'Order cancelled',shipment_booked:'Delivery details saved',shipment_waiting_pickup:'Waiting for pickup',shipment_booking_problem:'Delivery problem reported',packing_problem_reported:'Packing problem reported',packing_problem_cleared:'Packing problem cleared',payment_hold_expired:'Unpaid order expired',verified_provider_payment_paid:'Payment received',sandbox_cod_collection_recorded:'Test cash receipt recorded',shipping_information_updated:'Tracking updated'};
const isCod=(order:Order)=>order.paymentMethod==='CASH_ON_DELIVERY';
const payment=(order:Order)=>isCod(order)&&['pending','unpaid'].includes(order.paymentStatus)?order.status==='delivered'?'Cash still pending':'Cash on delivery':paymentLabels[order.paymentStatus]??'Payment status unavailable';
function carrierTime(form:FormData) {
  const value=String(form.get('carrierTime')??'');
  return value?{deliveryOccurredAt:new Date(value).toISOString()}:{};
}
const carrier=(order:Order)=>order.shipment?.courierName||order.courierName;
const delivery=(order:Order)=>order.shipment?.selfDelivery&&order.shipment.stage==='booked'?'Ready for you to deliver':labels[order.deliveryState||order.shipment?.stage||(order.packing?.completedAt&&order.status==='processing'?'packed':order.status)]??'Order received';
function next(order:Order,mayPack:boolean,mayDispatch:boolean){
  if(order.status==='cancelled')return 'View order';
  if(order.packing?.issue)return 'Review packing problem';
  if(order.shipment?.issue&&order.status==='processing')return 'Review booking';
  if(order.status==='delivered')return 'View delivery';
  if(order.status==='dispatched')return 'Track Parcel';
  if(!order.canPack)return 'Check payment';
  if(order.packing?.completedAt)return mayDispatch?(order.shipment?.stage?order.shipment.selfDelivery?'Start delivery':'Confirm handover':'Arrange delivery'):'View packed order';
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
  const [more,setMore]=useState<MoreKey|'menu'|undefined>(()=>record?.section==='payment'?'payment':record?.section==='shipment'?'courier':undefined);
  const [detail,setDetail]=useState<Order>();
  const [detailError,setDetailError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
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
  function open(id:string){setDetail(undefined);setDetailError('');setNotice('');setOrderId(id);}
  async function change(path:string,body:unknown){
    if(!orderId||busy)return;
    setBusy(true);setDetailError('');setNotice('');
    try{
      await api(endpoint+'/'+orderId+path,path?'POST':'PATCH',body);
      setDetail(await api<Order>(endpoint+'/'+orderId));
      setNotice('');setRefresh(value=>value+1);
    }catch(error){setDetailError((error as Error).message);}
    finally{setBusy(false);}
  }
  const order=detail?._id===orderId?detail:undefined;
  const nextSection=record?.section;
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
    {orderId&&<CountryRecordDrawer className="market-order-drawer" title={order?.reference??'Order details'} description={marketNames[market]+(order?' · '+time(order.createdAt):'')} busy={busy} close={()=>{setOrderId(undefined);setDetail(undefined);setMore(undefined);}}>
      {detailError&&!order&&<AdminNotice error>{detailError}</AdminNotice>}
      {notice&&<AdminNotice>{notice}</AdminNotice>}
      {!order&&!detailError&&<AdminSkeleton label="Opening order"/>}
      {order&&<div className="market-order-detail">
        {more?<OrderMore more={more} setMore={setMore} stock={Boolean(order.stockDisposition&&order.inventoryScheme==='market-lots')} panels={{
          items:<section><ul className="order-work-items">{order.lines?.map(item=><li key={item.productId}>
          <div className="order-item-identity">{item.image&&<img src={item.image} alt="" width="43" height="49" loading="lazy"/>}<div><strong>{item.name}</strong>{item.sku&&<small>{item.sku}</small>}</div></div>
          <span>{item.qty} {item.qty===1?'unit':'units'}{item.pricePence!==undefined?' · '+adminMoney(item.pricePence,order.currency)+' each':''}</span>
        </li>)}</ul>
          <dl className="settings-facts">{[['Subtotal',order.subtotalPence],['Discount',order.discountPence],['Delivery',order.shippingPence],['Payment fee',order.paymentFeePence],['Tax included',order.taxPence],['Total',order.totalPence]].map(([label,value])=>
            typeof value==='number'&&<div key={String(label)}><dt>{label}</dt><dd>{adminMoney(value,order.currency)}</dd></div>)}</dl>
        </section>,
          customer:<>
          {can('orders.address')&&<SensitiveAccess title="Confirm your identity to view the address"><OrderAddress path={endpoint+'/'+order._id+'/delivery-address'}/></SensitiveAccess>}
          {!can('orders.address')&&<p>Delivery details are available to authorised order staff.</p>}
          {can('customers.masked')&&<SensitiveAccess title="Confirm your identity to view the customer"><CustomerRecord path={endpoint+'/'+order._id+'/customer'}/></SensitiveAccess>}
        </>,
          payment:<>
          {order.paymentMethod&&paymentMethods[order.paymentMethod]&&<p>{paymentMethods[order.paymentMethod]}</p>}
          <p>{payment(order)}{isCod(order)&&order.status==='delivered'&&order.paymentStatus!=='sandbox_collected'?'. Confirm the actual cash collection separately.':''}</p>
          {order.hasPayment&&(can('finance.read')||can('transaction.order')||can('transaction.returns'))&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Payments',undefined,{orderId:order._id,section:'transaction'})}>View Payment Transaction</button>}
          {can('finance.read')&&<SensitiveAccess title="Confirm your identity to view payment"><PaymentRecord key={order.paymentStatus} path={endpoint+'/'+order._id+'/payment'}/></SensitiveAccess>}
        </>,
          stock:<>
          {order.warehouseName&&<p>Dispatch location: {order.warehouseName}</p>}
          {order.inventoryScheme==='market-lots'&&(mayPack||can('stock.read')||mayDispatch)&&<Packing path={endpoint+'/'+order._id+'/picking'} order={order} enabled={false} busy={busy} change={body=>change('/packing',body)} stockLink={can('stock.read')?stockLink:undefined}/>}
</>,
          courier:<>
          {carrier(order)&&<p>{order.shipment?.selfDelivery?'Delivered by your store ('+carrier(order)+')':'Courier: '+carrier(order)}</p>}
          {order.shippingDescription&&<p>{order.shippingDescription}</p>}
          {order.trackingReference&&<p>Tracking number · {order.trackingReference}</p>}
          {order.trackingUrl&&<a href={order.trackingUrl} target="_blank" rel="noreferrer">Open courier tracking</a>}
          {order.shipment?.bookingReference&&<p>Booking reference · {order.shipment.bookingReference}</p>}
          {order.shipment?.labelReference&&<p>Label reference · {order.shipment.labelReference}</p>}
          {order.shipment?.pickupDate&&<p>Scheduled pickup · {order.shipment.pickupDate}</p>}
          {order.shipment?.handedOverAt&&<p>Actual handover · {time(order.shipment.handedOverAt)}</p>}
          {order.shipment?.issue&&<AdminNotice error>{order.shipment.issue.note}</AdminNotice>}
          {['dispatched','delivered'].includes(order.status)&&mayDispatch&&!order.shipment?.selfDelivery&&<EditTracking order={order} change={body=>change('',body)} busy={busy}/>}
          {!shipments&&(order.packing?.completedAt||['dispatched','delivered'].includes(order.status))&&<button className="adm-text-button" onClick={()=>openRecord(market,'Shipments & tracking',undefined,{orderId:order._id,section:'shipment'})}>Open delivery workspace</button>}
</>,
          returns:<>
          {order.requests?.length?<ul>{order.requests.map(request=><li key={request._id}>{request.type==='cancel'?'Cancellation':'Return'} · <StatusBadge value={request.status}/>
            {request.refundPence!==undefined&&<span> · {adminMoney(request.refundPence,order.currency)}</span>}
            {(can('returns.manage')||can('refund.approve'))&&<button className="adm-text-button" onClick={()=>returnLink(request._id)}>Open case</button>}</li>)}</ul>:<p>No requests recorded.</p>}
          {(can('returns.manage')||can('returns.request'))&&<RequestForm order={order} change={body=>change('/returns',body)} busy={busy}/>}
          {mayCancel&&<button className="adm-button-danger" disabled={busy} onClick={async()=>{if(await confirm({title:'Cancel this order?',description:'Any stock held for this order will be released once.',confirmLabel:'Cancel order',destructive:true}))await change('',{status:'cancelled'});}}>Cancel order</button>}
</>,
          history:<>
          <ol className="market-order-events">{order.events?.map(event=><li key={event._id}><strong>{events[event.action]??(event.action.startsWith('delivery_')?labels[event.action.slice(9)]:undefined)??'Order updated'}</strong><time dateTime={event.createdAt}>{time(event.createdAt)}</time></li>)}<li><strong>Order placed</strong><time dateTime={order.createdAt}>{time(order.createdAt)}</time></li></ol>
</>,
        }}/>:<>
        <div className="order-work-summary">
          <div><small>{order.customerLabel}{order.sandbox?' · Test order':''}</small><strong>{delivery(order)}</strong><p>{payment(order)}</p></div>
          <strong>{typeof order.totalPence==='number'?adminMoney(order.totalPence,order.currency):order.currency}</strong>
        </div>
        <OrderSteps order={order} choicesPath={'/admin/markets/'+market+'/dispatch?id='+order._id} busy={busy} mayPack={mayPack} mayDispatch={mayDispatch} pickingPath={endpoint+'/'+order._id+'/picking'}
          change={change} time={time} error={detailError}/>
        {!more&&<button type="button" className="order-more-open" onClick={()=>setMore('menu')}>
          <span><strong>Additional details</strong><small>Products, customer, payment, courier, returns and history</small></span><ArrowRight size={16} aria-hidden="true"/>
        </button>}
        </>}
      </div>}
    </CountryRecordDrawer>}
  </div>;
}

type MoreKey='items'|'customer'|'payment'|'stock'|'courier'|'returns'|'history';
const moreChoices:{key:MoreKey;title:string;text:string}[]=[
  {key:'items',title:'Products and totals',text:'What was ordered, prices, delivery and total'},
  {key:'customer',title:'Customer and address',text:'Who ordered and where it goes'},
  {key:'payment',title:'Payment',text:'How it was paid and the payment record'},
  {key:'stock',title:'Stock for this order',text:'Which stock was set aside'},
  {key:'courier',title:'Courier and tracking',text:'Booking, tracking number and handover'},
  {key:'returns',title:'Returns and cancellations',text:'Requests from the customer and cancelling'},
  {key:'history',title:'Activity history',text:'Everything that happened, with times'},
];
function OrderMore({more,setMore,panels,stock}:{more:MoreKey|'menu';setMore:(value:MoreKey|'menu'|undefined)=>void;panels:Record<MoreKey,ReactNode>;stock:boolean}){
  const chosen=moreChoices.find(choice=>choice.key===more);
  return <section className="order-more" aria-live="polite">
    <div className="order-more-bar">
      <button type="button" className="adm-text-button" onClick={()=>setMore(chosen?'menu':undefined)}>← {chosen?'All details':'Back to order steps'}</button>
      {chosen&&<button type="button" className="adm-text-button" onClick={()=>setMore(undefined)}>Back to order steps</button>}
    </div>
    {chosen?<>
      <h3>{chosen.title}</h3>
      <div className="order-more-panel">{panels[chosen.key]}</div>
    </>:<>
      <h3>Which details do you need?</h3>
      <div className="order-more-grid">{moreChoices.filter(choice=>stock||choice.key!=='stock').map(choice=><button type="button" key={choice.key} onClick={()=>setMore(choice.key)}>
        <strong>{choice.title}</strong><small>{choice.text}</small><ArrowRight size={15} aria-hidden="true"/>
      </button>)}</div>
    </>}
  </section>;
}

function Disclosure({title,reveal=false,section,children}:{title:string;reveal?:boolean;section?:string;children:ReactNode}){
  const [opened,setOpened]=useState(reveal);
  return <div className="order-reveal" data-order-section={section} data-open={opened||reveal}>
    <button type="button" className="order-reveal-toggle" aria-expanded={opened||reveal} onClick={()=>setOpened(value=>!value)}>{opened||reveal?'Hide: ':''}{title}</button>
    {(opened||reveal)&&<div className="order-reveal-body">{children}</div>}
  </div>;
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

function EditTracking({order,change,busy}:{order:Order;change:(body:unknown)=>Promise<void>;busy:boolean}){
  return <Disclosure title="Edit tracking number"><form className="market-order-form" onSubmit={e=>{e.preventDefault();void change(Object.fromEntries(new FormData(e.currentTarget)));}}>
    <label>Tracking number<input name="trackingReference" defaultValue={order.trackingReference} maxLength={120}/></label>
    <label>Official tracking link<input name="trackingUrl" type="url" defaultValue={order.trackingUrl} maxLength={500} /></label>
    <button className="adm-button" disabled={busy}>Save tracking details</button>
  </form></Disclosure>;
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

type Change=(path:string,body:unknown)=>Promise<void>;
type StepKey='payment'|'pack'|'book'|'handover'|'deliver';
const stepTitles:Record<StepKey,string>={payment:'Payment',pack:'Pack the order',book:'Choose how to deliver',handover:'Hand the parcel to the courier',deliver:'Delivery'};
const stepTitle=(key:StepKey,order:Order)=>key==='handover'&&order.shipment?.selfDelivery?'Take the parcel out':stepTitles[key];
function currentStep(order:Order):StepKey|'done'|'cancelled'{
  if(order.status==='cancelled')return 'cancelled';
  if(['delivered','fulfilled'].includes(order.status))return 'done';
  if(order.status==='dispatched')return 'deliver';
  if(!order.canPack)return 'payment';
  if(!order.packing?.completedAt)return 'pack';
  if(!order.shipment?.stage||order.shipment.issue)return 'book';
  return 'handover';
}
function stepSummary(key:StepKey,order:Order,time:(value?:string)=>string){
  switch(key){
    case 'payment':return payment(order);
    case 'pack':return order.packing?.completedAt?'Packed · '+time(order.packing.completedAt):'';
    case 'book':return order.shipment?.stage?order.shipment.selfDelivery?'You deliver it yourself':[carrier(order),order.shipment.trackingReference||order.shipment.bookingReference].filter(Boolean).join(' · '):'';
    case 'handover':return order.shipment?.handedOverAt?(order.shipment.selfDelivery?'Out for delivery · ':'Collected · ')+time(order.shipment.handedOverAt):['dispatched','delivered'].includes(order.status)?'Collected by courier':'';
    case 'deliver':return order.status==='delivered'?'Delivered':'';
  }
}
function OrderSteps({order,choicesPath,busy,mayPack,mayDispatch,pickingPath,change,time,error}:{order:Order;choicesPath:string;busy:boolean;mayPack:boolean;mayDispatch:boolean;pickingPath:string;change:Change;time:(value?:string)=>string;error?:string}){
  const current=currentStep(order);
  const keys:StepKey[]=['payment','pack','book','handover','deliver'];
  const index=current==='done'?keys.length:current==='cancelled'?-1:keys.indexOf(current);
  if(current==='cancelled')return <section className="order-steps order-steps-ended"><h3>This order was cancelled.</h3><p>Any stock held for it has been released. See the activity history below.</p></section>;
  return <section className="order-steps" aria-label="Order progress">
    <div className="order-steps-head">
      <h3>{current==='done'?'Order complete':'Next: '+stepTitle(current,order)}</h3>
      <span>{Math.min(index,keys.length)} of {keys.length} done</span>
    </div>
    <ol>{keys.map((key,position)=>{
      const state=position<index?'done':position===index?'current':'upcoming';
      return <li key={key} className={'order-step order-step-'+state} aria-current={state==='current'?'step':undefined}>
        <span className="order-step-marker" aria-hidden="true">{state==='done'?<Check size={14}/>:position+1}</span>
        <div className="order-step-body">
          <strong>{stepTitle(key,order)}</strong>
          {state==='done'&&<small>{stepSummary(key,order,time)}</small>}
          {state==='upcoming'&&<small>{({payment:'',pack:'After payment is confirmed',book:'After packing',handover:'After you choose how to deliver',deliver:order.shipment?.selfDelivery?'After you take the parcel out':'After the courier collects the parcel'} as Record<StepKey,string>)[key]}</small>}
          {state==='current'&&<div className="order-step-work">
            {error&&<AdminNotice error>{error}</AdminNotice>}
            {key==='payment'&&<PaymentStep order={order}/>}
            {key==='pack'&&<PackStep order={order} busy={busy} mayPack={mayPack} pickingPath={pickingPath} change={change}/>}
            {key==='book'&&<BookStep order={order} choicesPath={choicesPath} busy={busy} mayDispatch={mayDispatch} change={change}/>}
            {key==='handover'&&<HandoverStep order={order} choicesPath={choicesPath} busy={busy} mayDispatch={mayDispatch} change={change}/>}
            {key==='deliver'&&<DeliverStep order={order} busy={busy} mayDispatch={mayDispatch} change={change}/>}
          </div>}
        </div>
      </li>;
    })}</ol>
    {current==='done'&&<p className="order-steps-done">The parcel has been delivered. If the customer asks for a return, it appears in Returns &amp; Refunds.</p>}
  </section>;
}
function PaymentStep({order}:{order:Order}){
  if(isCod(order))return <p>The customer pays cash on delivery. You can pack this order now.</p>;
  return <p>{order.paymentStatus==='failed'?'The payment failed. Wait for the customer to pay again before packing.':'Waiting for the payment to be confirmed. This page updates when the payment arrives.'}</p>;
}
function PackStep({order,busy,mayPack,pickingPath,change}:{order:Order;busy:boolean;mayPack:boolean;pickingPath:string;change:Change}){
  if(!mayPack)return <p>A team member with packing access packs this order.</p>;
  if(order.inventoryScheme!=='market-lots'||order.stockDisposition!=='reserved')return <p>This order has no stock set aside. Check the stock before packing.</p>;
  if(!order.packing?.startedAt)return <>
    <p>Collect the products listed under Order details, then tick each one as you put it in the parcel.</p>
    <button type="button" className="adm-button-primary" disabled={busy} onClick={()=>void change('/packing',{action:'start'})}>Start packing</button>
  </>;
  return <>
    <p>Tick each item as you put it in the parcel, then confirm.</p>
    <Packing path={pickingPath} order={order} enabled busy={busy} change={body=>change('/packing',body)}/>
  </>;
}
type DeliveryChoice={id:string;name:string;trackingTemplate:string};
function BookStep({order,busy,mayDispatch,choicesPath,change}:{order:Order;busy:boolean;mayDispatch:boolean;choicesPath:string;change:Change}){
  if(!mayDispatch)return <p>A team member with delivery access arranges the delivery.</p>;
  return <BookChoices order={order} busy={busy} choicesPath={choicesPath} change={change}/>;
}
function BookChoices({order,busy,choicesPath,change}:{order:Order;busy:boolean;choicesPath:string;change:Change}){
  const {data,error}=useRecord<{couriers:DeliveryChoice[]}>(choicesPath);
  const saved=order.shipment;
  const [method,setMethod]=useState<''|'self'|'company'>(saved?.stage?saved.selfDelivery?'self':'company':'');
  const [companyId,setCompanyId]=useState<string>();
  const [number,setNumber]=useState(saved?.trackingReference??'');
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!data)return <AdminSkeleton label="Loading delivery options"/>;
  const own=data.couriers.find(row=>row.id==='self');
  const companies=data.couriers.filter(row=>row.id!=='self');
  const preferred=companyId??(saved?.selfDelivery?undefined:saved?.courierId);
  const company=companies.find(row=>row.id===preferred)??(companies.length===1?companies[0]:undefined);
  const known=companyFor(company?.name);
  const typed=cleanTracking(known,number);
  const unusual=Boolean(known&&typed&&!known.pattern.test(typed));
  const issue=saved?.issue;
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(method==='self')return change('/shipment',{action:'book',serviceId:order.shippingMethod,courierId:'self'});
    if(!company)return;
    const form=new FormData(e.currentTarget);
    const text=(key:string)=>String(form.get(key)??'').trim();
    const measures=['weightGrams','lengthCm','widthCm','heightCm'].filter(key=>form.get(key));
    await change('/shipment',{action:'book',serviceId:order.shippingMethod,courierId:company.id,bookingReference:text('bookingReference'),trackingReference:typed,
      trackingUrl:text('trackingUrl'),labelReference:text('labelReference'),pickupDate:text('pickupDate'),...Object.fromEntries(measures.map(key=>[key,Number(form.get(key))]))});
  }
  return <>
    {issue&&<AdminNotice error>Delivery problem: {issue.note}. Fix it, then save the delivery again.</AdminNotice>}
    <form className="market-order-form" onSubmit={submit}>
      <fieldset className="delivery-choice"><legend>How will this parcel be delivered?</legend>
        {own&&<label data-selected={method==='self'}><input type="radio" name="method" checked={method==='self'} onChange={()=>setMethod('self')}/>
          <span><strong>I’ll deliver it myself</strong><small>You or your team take it to the customer. No courier details needed.</small></span></label>}
        <label data-selected={method==='company'}><input type="radio" name="method" checked={method==='company'} onChange={()=>setMethod('company')}/>
          <span><strong>Send with a delivery company</strong><small>Royal Mail, Evri, DPD or any company you have added.</small></span></label>
      </fieldset>
      {method==='company'&&(companies.length?<>
        <label>Delivery company<select required value={company?.id??''} onChange={e=>setCompanyId(e.target.value)}><option value="">Choose a company…</option>
          {companies.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select>
          <small>Add more companies in Store Settings → Couriers.</small></label>
        {company&&<Fragment key={company.id}>
          <p>Book the parcel on {known?<a href={known.website} target="_blank" rel="noreferrer">{company.name}’s website</a>:company.name+'’s website'}, then enter the tracking number you are given.</p>
          <label>Tracking number<input name="trackingReference" value={number} onChange={e=>setNumber(e.target.value)} maxLength={120} autoComplete="off" placeholder={known?'e.g. '+known.example:''} aria-describedby={unusual?'tracking-check':undefined}/></label>
          {unusual&&<p id="tracking-check" className="delivery-check" role="status">This does not look like a usual {known?.name} number ({known?.example}). Please check it. You can still save it if it is correct.</p>}
          {company.trackingTemplate?<small>The customer’s tracking link is added automatically.</small>
            :<label><span>Tracking link <span className="field-optional">(optional)</span></span><input type="url" name="trackingUrl" defaultValue={saved?.courierId===company.id?saved.trackingUrl:''} maxLength={500} placeholder="https://"/>
              <small>Paste the tracking page address so the customer can follow the parcel.</small></label>}
          <details className="order-step-more"><summary>More details (optional)</summary><div className="market-order-form">
            <label>Booking reference<input name="bookingReference" defaultValue={saved?.bookingReference} maxLength={120}/><small>Use this if you do not have a tracking number yet.</small></label>
            <label>Collection date<input name="pickupDate" type="date" defaultValue={saved?.pickupDate}/></label>
            <label>Shipping label reference<input name="labelReference" defaultValue={saved?.labelReference} maxLength={160}/></label>
            {Object.entries({weightGrams:'Weight (g)',lengthCm:'Length (cm)',widthCm:'Width (cm)',heightCm:'Height (cm)'}).map(([key,label])=><label key={key}>{label}<input name={key} type="number" min="1" max={key==='weightGrams'?100000:500} defaultValue={saved?.parcel?.[key]}/></label>)}
          </div></details>
        </Fragment>}
      </>:<p>No delivery company is saved yet. Add one in Store Settings → Couriers.</p>)}
      {(method==='self'||method==='company'&&company)&&<button className="adm-button-primary" disabled={busy||!order.shippingMethod}>{method==='self'?'Continue':'Save delivery details'}</button>}
      {!order.shippingMethod&&<small>This order has no delivery service. Check Delivery Rates in Store Settings.</small>}
    </form>
  </>;
}
function HandoverStep({order,choicesPath,busy,mayDispatch,change}:{order:Order;choicesPath:string;busy:boolean;mayDispatch:boolean;change:Change}){
  const [editing,setEditing]=useState(false);
  if(!mayDispatch)return <p>A team member with delivery access records the handover.</p>;
  if(editing)return <><BookStep order={order} choicesPath={choicesPath} busy={busy} mayDispatch change={async(path,body)=>{await change(path,body);setEditing(false);}}/>
    <button type="button" className="adm-text-button" onClick={()=>setEditing(false)}>Keep the current choice</button></>;
  if(order.shipment?.selfDelivery)return <>
    <p>Press this when you or your team leave with the parcel. The units leave your stock and the customer sees “Out for delivery”.</p>
    <form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);
      void change('',{status:'dispatched',deliveryEvidence:String(form.get('evidence')||'').trim()||'Delivered by the store'});}}>
      <label><span>Note for your team <span className="field-optional">(optional)</span></span><input name="evidence" maxLength={500} placeholder="e.g. Sam is delivering on Tuesday"/></label>
      <button className="adm-button-primary" disabled={busy}>Out for delivery</button>
    </form>
    <div className="order-step-secondary"><button type="button" className="adm-text-button" onClick={()=>setEditing(true)}>Use a delivery company instead</button></div>
  </>;
  return <>
    <p>When the courier collects the parcel (or you drop it off), confirm it here. The units then leave your stock and the customer sees “Handed to courier”.</p>
    <form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);
      void change('',{status:'dispatched',deliveryEvidence:String(form.get('evidence')||'').trim()||'Collected by '+(carrier(order)||'courier'),...carrierTime(form)});}}>
      <label><span>Note <span className="field-optional">(optional, e.g. drop-off receipt number)</span></span><input name="evidence" maxLength={500}/></label>
      <details className="order-step-more"><summary>It was collected earlier</summary><label>Collection time<input name="carrierTime" type="datetime-local"/><small>Leave empty to use the current time.</small></label></details>
      <button className="adm-button-primary" disabled={busy}>Courier has the parcel</button>
    </form>
    <div className="order-step-secondary">
      <button type="button" className="adm-text-button" onClick={()=>setEditing(true)}>Change delivery choice or details</button>
      <Disclosure title="Report a booking problem"><form className="market-order-form" onSubmit={e=>{e.preventDefault();void change('/shipment',{action:'problem',note:new FormData(e.currentTarget).get('note')});}}>
        <label>What happened?<input name="note" required maxLength={500}/></label><button className="adm-button" disabled={busy}>Save problem</button>
      </form></Disclosure>
    </div>
  </>;
}
function DeliverStep({order,busy,mayDispatch,change}:{order:Order;busy:boolean;mayDispatch:boolean;change:Change}){
  if(!mayDispatch)return <p>The parcel is with the courier.</p>;
  const state=order.deliveryState??'handed_to_courier';
  const self=Boolean(order.shipment?.selfDelivery);
  const options=(carrierNext[state]??[]).filter(value=>value!=='delivered'&&!(self&&value==='in_transit'));
  return <>
    {self?<p>{state==='out_for_delivery'?'You are delivering this parcel.':labels[state]+'.'} When the customer has it, confirm it here.</p>:<p>The parcel is with {carrier(order)||'the courier'}{state!=='handed_to_courier'?' · '+labels[state]:''}. When the courier’s tracking shows it was delivered, confirm it here.</p>}
    {order.trackingUrl&&<a className="adm-text-button" href={order.trackingUrl} target="_blank" rel="noreferrer">Check the courier’s tracking</a>}
    <form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);
      void change('',{status:'delivered',deliveryState:'delivered',deliveryEvidence:String(form.get('evidence')||'').trim()||(self?'Delivered by the store':'Delivered (courier tracking)'),...carrierTime(form)});}}>
      <label><span>Proof of delivery <span className="field-optional">(optional)</span></span><input name="evidence" maxLength={500} placeholder="e.g. Signed by customer"/></label>
      <button className="adm-button-primary" disabled={busy}>Mark as delivered</button>
    </form>
    {!!options.length&&<div className="order-step-secondary"><Disclosure title="Something else happened (delay, failed delivery…)">
      <form className="market-order-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);const date=carrierTime(form);form.delete('carrierTime');
        void change('',{...Object.fromEntries(form),...date});}}>
        <label>{self?'What happened?':'What did the courier report?'}<select name="deliveryState" required defaultValue=""><option value="">Choose…</option>{options.map(value=><option key={value} value={value}>{labels[value]}</option>)}</select></label>
        <label>{self?'Details':'Courier message or reference'}<input name="deliveryEvidence" required maxLength={500}/></label>
        <label><span>Where <span className="field-optional">(optional)</span></span><input name="deliveryLocation" maxLength={120}/></label>
        <button className="adm-button" disabled={busy}>Save update</button>
      </form>
    </Disclosure></div>}
  </>;
}
