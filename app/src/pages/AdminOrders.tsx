import {SensitiveAccess} from '@/components/admin/SensitiveAccess';
import {adminDate,adminMoney} from "@/components/admin/admin-format";
import {useAdminConfirm} from "@/components/admin/useAdminConfirm";
import {useEffect,useState,useRef,type FormEvent} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {Link} from 'react-router';
import {ShoppingBag,Search,SlidersHorizontal,RefreshCw,ArrowUpRight,X,Truck,CreditCard,Clock3,FileText} from 'lucide-react';
import {api} from '@/lib/api';
import {AdminEmptyState,AdminNotice,AdminPagination,AdminSkeleton,StatusBadge} from '@/components/admin/AdminUI';
import type { MarketNavigation, MarketRecordFocus } from '@/lib/adminMarkets';
type Order={_id:string;currency?:string;marketCode?:string;inventoryScheme?:string;reference:string;email?:string;createdAt:string;status:string;paymentStatus:string;paymentMethod?:string;sandbox:boolean;totalPence?:number;subtotalPence?:number;discountPence?:number;shippingPence?:number;paymentFeePence?:number;taxPence?:number;payment?:{provider?:string;method?:string};address?:string;country?:string;deliveryAddress?:{name:string;line1:string;line2?:string;city:string;postalCode:string;country:string};notes?:string;orderNote?:string;stockDisposition?:string;courierId?:string;courierName?:string;warehouseId?:string;warehouseName?:string;codReconciliation?:string;deliveryState?:string;paymentReviewRequired?:boolean;trackingReference?:string;trackingUrl?:string;lines?:{productId:string;name:string;qty:number;pricePence?:number;image?:string}[];events?:{_id:string;action:string;createdAt:string}[];requests?:{_id:string;type:string;status:string;refundPence?:number}[];notifications?:{_id:string;event:string;status:string}[]};
type Result={items:Order[];total:number;page:number;limit:number;metrics:{all:number;awaitingPayment:number;toFulfil:number;fulfilled:number;cancelled:number;sandbox:number};dataset:string};
const orderTabs=[['all','All orders'],['needs_action','Needs action'],['new','New'],['awaiting_payment','Awaiting payment'],['awaiting_packing','Awaiting packing'],['packing','Picking & packing'],['fulfilled','Shipped or completed'],['cancelled','Cancelled'],['return_requested','Returns'],['refund_pending','Refund pending'],['refunded','Refunded']];
const shipmentTabs=[['shipments','All shipments'],['handed_over','Handed to courier'],['in_transit','In transit'],['delivered','Delivered'],['shipment_issue','Delivery exceptions']];
const paymentQueues=[['online_payment','Awaiting online payment'],['payment_review','Payment verification']];
const initial={q:'',from:'',to:'',payment:'',fulfilment:'',sort:'newest',dataset:'all',method:'',delivery:''};
export default function AdminOrders({market, readOnly = false, canAddress = false, canFinance = true, shipments=false,initialTab,canStock=false,record,openRecord}: {market?: 'GB'|'BD'; readOnly?: boolean; canAddress?:boolean;canFinance?:boolean;shipments?:boolean;initialTab?:string;canStock?:boolean;record?:MarketRecordFocus;openRecord?:MarketNavigation} = {}){
  const timeZone = market === 'BD' ? 'Asia/Dhaka' : 'Europe/London';
  const tabs=shipments?shipmentTabs:market&&canFinance?[...orderTabs,...paymentQueues]:orderTabs, defaultTab=tabs[0][0];
  const endpoint = market ? '/admin/markets/' + market + '/orders' : '/admin/order-management';
  const [data,setData]=useState<Result|null>(null),[filters,setFilters]=useState(initial),[tab,setTab]=useState(initialTab&&tabs.some(([value])=>value===initialTab)?initialTab:defaultTab),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[expanded,setExpanded]=useState(false),[selected,setSelected]=useState<Order|null>(null),[detailLoading,setDetailLoading]=useState(false),[saving,setSaving]=useState(false);
  const {confirm,dialog}=useAdminConfirm();
  const returnFocus=useRef<HTMLElement|null>(null);
  const detailEpoch=useRef(0),detailRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>{detailEpoch.current++;detailRequest.current?.abort();},[]);
  const focusedOrder=record?.orderId;
  useEffect(()=>{
    if(!focusedOrder)return;
    const request=new AbortController();
    void api<Order>(endpoint+'/'+focusedOrder,'GET',undefined,{},request.signal)
      .then(order=>{if(!request.signal.aborted)setSelected(order);})
      .catch(error=>{if(!request.signal.aborted)setError(error.message);});
    return ()=>request.abort();
  },[endpoint,focusedOrder]);
  function closeDetail(){detailEpoch.current++;detailRequest.current?.abort();setSelected(null);setDetailLoading(false);}

  useEffect(()=>{const controller=new AbortController();const timer=setTimeout(()=>{
    void api<Result>(endpoint+'?'+new URLSearchParams({...filters,tab,page:String(page),productId:record?.productId??'',warehouseId:record?.warehouseId??''}),'GET',undefined,{},controller.signal).then(result=>{if(!controller.signal.aborted){setData(result);setLoading(false);}}).catch(e=>{if(!controller.signal.aborted){setError(e.message);setLoading(false);}});
  },200);return()=>{clearTimeout(timer);controller.abort();};},[endpoint,filters,tab,page,refresh,record?.productId,record?.warehouseId]);
  function filter(key:keyof typeof initial,value:string){setError('');setFilters(previous=>({...previous,[key]:value}));setPage(1);setLoading(true);}
  function clear(){setFilters({...initial});setTab(defaultTab);setPage(1);setLoading(true);}
  async function detail(id:string){if(!selected)returnFocus.current=document.activeElement as HTMLElement;const version=++detailEpoch.current;detailRequest.current?.abort();const controller=new AbortController();detailRequest.current=controller;setDetailLoading(true);setError('');try{const order=await api<Order>(endpoint+'/'+id,'GET',undefined,{},controller.signal);if(version===detailEpoch.current)setSelected(order);}catch(e){if(!controller.signal.aborted)setError((e as Error).message);}finally{if(version===detailEpoch.current)setDetailLoading(false);}}
  async function update(body:Record<string,unknown>){if(!selected||saving)return;const version=detailEpoch.current;setSaving(true);try{await api(endpoint+'/'+selected._id,'PATCH',body);setNotice('Order updated.');if(version===detailEpoch.current)await detail(selected._id);setRefresh(n=>n+1);}catch(e){setError((e as Error).message);}finally{setSaving(false);}}
  async function saveNotes(event:FormEvent<HTMLFormElement>){event.preventDefault();await update(Object.fromEntries(new FormData(event.currentTarget)));}
  const active=tab!==defaultTab||Object.entries(filters).some(([key,value])=>value!==initial[key as keyof typeof initial]);
  const stockLink=market&&canStock&&openRecord?(focus:MarketRecordFocus)=>openRecord(market,'Inventory',undefined,focus):undefined;
  return <div className="adm-orders">
    {dialog}
    <div className="adm-section-intro"><p>{shipments?'Find deliveries and record courier updates.':'Check payment, pack orders, and record when they are sent.'}</p><button className="adm-button" onClick={()=>{setError('');setLoading(true);setRefresh(n=>n+1);}}><RefreshCw size={15}/>{shipments?'Refresh deliveries':'Refresh orders'}</button></div>
    {(record?.productId||record?.warehouseId)&&<p className="country-focus">Showing orders for the {record.productId?'selected product':'selected warehouse'}. {market&&openRecord&&<button type="button" className="adm-text-button" onClick={()=>openRecord(market,'Orders',undefined,{})}>View all orders</button>}</p>}
    <div className="adm-order-metrics">{[['Total orders',data?.metrics.all,ShoppingBag],['Awaiting payment',data?.metrics.awaitingPayment,CreditCard],['Awaiting fulfilment',data?.metrics.toFulfil,Truck],['Shipped or completed',data?.metrics.fulfilled,Clock3]].map(([label,value,Icon])=>{const Symbol=Icon as typeof ShoppingBag;return <article key={String(label)}><span><Symbol size={17}/>{String(label)}</span><strong>{value===undefined?'—':String(value)}</strong></article>;})}</div>
    <div className="adm-orders-workspace">
      <div className="adm-tabs" role="group" aria-label="Order views">{tabs.map(([value,label])=><button key={value} aria-pressed={tab===value} onClick={()=>{if(value!==tab){setTab(value);setPage(1);setLoading(true);}}}>{label}</button>)}</div>
      <div className="adm-toolbar"><label className="adm-search"><Search size={17}/><input aria-label="Search orders" placeholder={market?'Order reference':'Order number, name or email'} value={filters.q} onChange={e=>filter('q',e.target.value)}/></label>{data?.dataset==='isolated-test'&&<select aria-label="Order environment" value={filters.dataset} onChange={e=>filter('dataset',e.target.value)}><option value="all">All environments</option><option value="production">Production only</option><option value="sandbox">Sandbox only</option></select>}<button className="adm-button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><SlidersHorizontal size={16}/>Filters</button>{active&&<button className="adm-text-button" onClick={clear}>Clear filters</button>}</div>
      {expanded&&<div className="adm-order-filters"><label>From<input aria-label="Orders from" type="date" value={filters.from} onChange={e=>filter('from',e.target.value)}/></label><label>To<input aria-label="Orders to" type="date" value={filters.to} onChange={e=>filter('to',e.target.value)}/></label><label>Payment<select aria-label="Filter by payment status" value={filters.payment} onChange={e=>filter('payment',e.target.value)}><option value="">Any payment state</option>{['pending','unpaid','paid','failed','refunded',...(data?.dataset==='isolated-test'?['sandbox_confirmed','sandbox_collected']:[])].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></label><label>Fulfilment<select aria-label="Filter by fulfilment status" value={filters.fulfilment} onChange={e=>filter('fulfilment',e.target.value)}><option value="">Any fulfilment state</option>{['pending','processing','dispatched','delivered','fulfilled','cancelled'].map(v=><option key={v}>{v}</option>)}</select></label><label>Delivery<select aria-label="Filter by carrier status" value={filters.delivery} onChange={e=>filter('delivery',e.target.value)}><option value="">Any carrier status</option>{['handed_to_courier','in_transit','out_for_delivery','attempted','failed','delayed','delivered','lost','damaged','returned_to_sender'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></label>{canFinance&&<label>Method<select aria-label="Filter by payment method" value={filters.method} onChange={e=>filter('method',e.target.value)}><option value="">All methods</option><option value="CASH_ON_DELIVERY">Cash on delivery</option>{data?.dataset==='isolated-test'&&<option value="sandbox">Sandbox card</option>}</select></label>}<label>Sort<select aria-label="Sort orders" value={filters.sort} onChange={e=>filter('sort',e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option>{canFinance&&<><option value="total_high">Highest total</option><option value="total_low">Lowest total</option></>}</select></label></div>}
      {data?.dataset==='isolated-test' && !loading && !error && <p className="market-review-notice">Isolated review workspace. Sandbox orders are excluded from revenue.</p>}
      {error&&<AdminNotice error>{error} <button onClick={()=>{setLoading(true);setRefresh(n=>n+1);}}>Retry</button></AdminNotice>}
      {notice&&<AdminNotice>{notice}</AdminNotice>}
      {loading?<AdminSkeleton label="Loading orders"/>:!error&&data?.items.length?<><p className="adm-table-hint">Swipe the table to review payment, fulfilment and actions.</p><div className="adm-table-scroll" role="region" aria-label="Orders table" tabIndex={0}><table className="adm-data-table adm-orders-table"><thead><tr>{['Order number','Customer','Date','Total','Payment','Fulfilment','Actions'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{data.items.map(order=><tr key={order._id}><td data-label="Order"><button className="adm-order-link" onClick={()=>void detail(order._id)}>{order.reference}</button><small>{order.currency&&<>{order.currency} · </>}{order.sandbox?'Sandbox · ':''}{order.paymentMethod==='CASH_ON_DELIVERY'?'Cash on delivery':order.sandbox?'Sandbox card':order.payment?.provider||'Payment method not recorded'}</small></td><td data-label="Customer"><strong>{order.deliveryAddress?.name||'Customer'}</strong><small>{order.email}</small></td><td data-label="Date">{adminDate(order.createdAt, timeZone)}</td><td data-label="Total" className="adm-money">{typeof order.totalPence==='number'?adminMoney(order.totalPence, order.currency):'Restricted'}</td><td data-label="Payment"><StatusBadge value={order.paymentStatus}/></td><td data-label="Fulfilment"><StatusBadge value={order.status==='pending'?'unfulfilled':order.status==='processing'?'packing':order.status}/></td><td data-label="Actions"><button className="adm-row-action" aria-label={'View '+order.reference} onClick={()=>void detail(order._id)}>View<ArrowUpRight size={15}/></button></td></tr>)}</tbody></table></div><AdminPagination page={page} total={data.total} limit={20} onPage={value=>{setPage(value);setLoading(true);}}/></>:!error?<AdminEmptyState icon={ShoppingBag} title={active?'No orders match your filters.':'No orders yet'} description={active?'Try a different search or clear the filters to see all orders.':'Orders will appear here when customers complete checkout.'} action={active?<button className="adm-button" onClick={clear}>Clear filters</button>:<Link className="adm-button-primary" to="/shop">View storefront<ArrowUpRight size={15}/></Link>}/>:null}
    </div>
    {detailLoading&&!selected&&<AdminNotice>Opening order details…</AdminNotice>}
    <Dialog.Root open={!!selected} onOpenChange={open=>{if(!open)closeDetail();}}><Dialog.Portal><Dialog.Overlay className="adm-dialog-overlay"/><Dialog.Content className="adm-order-drawer" onCloseAutoFocus={event=>{event.preventDefault();const target=returnFocus.current;if(target?.isConnected)target.focus({preventScroll:true});else document.querySelector<HTMLElement>(".admin-shell main h1")?.focus({preventScroll:true});returnFocus.current=null;}}><Dialog.Close className="adm-dialog-close" aria-label="Close order details"><X size={20}/></Dialog.Close><div className="adm-drawer-heading"><p>Order details</p><Dialog.Title>{selected?.reference}</Dialog.Title><Dialog.Description>{selected?.sandbox?'Sandbox order · ':''}{selected?.marketCode || selected?.country} · {selected?.currency} · {adminDate(selected?.createdAt, timeZone)}</Dialog.Description></div>{selected&&<><div className="adm-order-state-row"><StatusBadge value={selected.paymentStatus}/><StatusBadge value={selected.status==='pending'?'unfulfilled':selected.status==='processing'?'packing':selected.status}/><span>{selected.paymentMethod==='CASH_ON_DELIVERY'?'Cash on delivery':selected.sandbox?'Sandbox card test':'Card / provider payment'}</span></div><div className="adm-order-next"><strong>{nextAction(selected)}</strong>{selected.deliveryState&&<StatusBadge value={selected.deliveryState}/>}</div>{error&&<AdminNotice error>{error}</AdminNotice>}<div className="adm-order-detail-grid"><div><section className="adm-detail-panel"><h3>Items purchased</h3>{selected.lines?.map(line=><div className="adm-order-item" key={line.productId}>{line.image&&<img src={line.image} alt=""/>}<div><strong>{line.name}</strong><small>{line.qty}{line.pricePence!==undefined?' × '+adminMoney(line.pricePence, selected.currency):''}</small></div><strong>{line.pricePence!==undefined?adminMoney(line.pricePence*line.qty, selected.currency):''}</strong></div>)}{canFinance&&<dl className="adm-order-totals">{[['Subtotal',selected.subtotalPence],['Discount',-(selected.discountPence||0)],['Shipping',selected.shippingPence],['COD fee',selected.paymentFeePence||0],['Tax',selected.taxPence],['Total',selected.totalPence]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{typeof value==='number'?adminMoney(value, selected.currency):'Not recorded'}</dd></div>)}</dl>}</section><section className="adm-detail-panel"><h3>Order timeline</h3><ol className="adm-order-timeline">{selected.events?.map(event=><li key={event._id}><span/>{event.action.replaceAll('_',' ')}<time>{adminDate(event.createdAt, timeZone)}</time></li>)}<li><span/>Order placed<time>{adminDate(selected.createdAt, timeZone)}</time></li></ol></section><OrderFollowUp order={selected}/>{market&&canFinance&&openRecord&&selected.codReconciliation&&<button type="button" className="adm-button" onClick={()=>openRecord(market,'Payments','cod_pending')}>View cash payments</button>}</div><div>{market ? <section className="adm-detail-panel"><h3>Customer & delivery</h3>{canAddress?<ProtectedDeliveryDisclosure endpoint={endpoint} id={selected._id}/>:<p>This role has access to order status only.</p>}</section>:<section className="adm-detail-panel"><h3>Customer & delivery</h3><strong>{selected.deliveryAddress?.name||'Customer'}</strong><p>{selected.email}</p><address>{selected.deliveryAddress?<>{selected.deliveryAddress.line1}<br/>{selected.deliveryAddress.line2&&<>{selected.deliveryAddress.line2}<br/></>}{selected.deliveryAddress.city} {selected.deliveryAddress.postalCode}<br/>{selected.deliveryAddress.country}</>:<>{selected.address}<br/>{selected.country}</>}</address></section>}{!readOnly&&<form className="adm-detail-panel" onSubmit={saveNotes} key={selected._id+'-'+selected.notes+'-'+selected.trackingReference}><h3>Courier &amp; tracking</h3>{selected.warehouseName&&<p>Dispatch location: {selected.warehouseName}</p>}{selected.courierName&&<p>Courier: {selected.courierName}</p>}{selected.orderNote&&<p>Customer note: {selected.orderNote}</p>}{selected.stockDisposition&&<DispatchFields key={selected._id} order={selected} market={market}/>}{!market&&<label>Internal notes<textarea name="notes" rows={3} maxLength={4000} defaultValue={selected.notes}/></label>}<label>Carrier tracking reference<input name="trackingReference" defaultValue={selected.trackingReference} maxLength={100}/></label><label>Carrier tracking URL<input name="trackingUrl" type="url" defaultValue={selected.trackingUrl} placeholder="https://"/></label><button className="adm-button" disabled={saving}>Save notes & tracking</button></form>}{!readOnly&&selected.status==='dispatched'&&<DeliveryUpdate key={selected._id+':'+selected.deliveryState} order={selected} update={update} saving={saving}/>} {market&&(!readOnly||canStock)&&selected.inventoryScheme==='market-lots'&&<PickingDetails endpoint={endpoint} orderId={selected._id} stockLink={stockLink}/>} {!readOnly&&<StaffOrderRequest order={selected} market={market}/>}</div></div>{!readOnly&&<div className="adm-order-actionbar">{selected.status==='pending'&&<button disabled={saving} className="adm-button-primary" onClick={()=>void update({status:'processing'})}>Start packing<Truck size={16}/></button>}{selected.status==='processing'&&<button disabled={saving} className="adm-button-primary" onClick={async()=>{if(!selected.stockDisposition){await update({status:'fulfilled'});return;}if(await confirm({title:'Confirm handover to the courier?',description:'Confirm the carrier has the parcel and the recorded reference is correct. This deducts the dispatched stock once.',confirmLabel:'Record handover'}))await update({status:'dispatched'});}}>{selected.stockDisposition?'Mark as sent':'Mark fulfilled'}</button>}{!market&&selected.sandbox&&selected.paymentMethod==='CASH_ON_DELIVERY'&&['pending','unpaid'].includes(selected.paymentStatus)&&selected.status!=='cancelled'&&!selected.codReconciliation&&<form onSubmit={async e=>{e.preventDefault();const reference=new FormData(e.currentTarget).get('reference'),version=detailEpoch.current;if(!await confirm({title:'Record sandbox COD collection?',description:'This records test reconciliation only. It does not create confirmed revenue.',confirmLabel:'Record test collection'}))return;try{setSaving(true);await api(endpoint+'/'+selected._id+'/collection','POST',{reference});if(version===detailEpoch.current)await detail(selected._id);setRefresh(n=>n+1);}catch(e){setError((e as Error).message);}finally{setSaving(false);}}}><input name="reference" aria-label="Collection reference" placeholder="Collection reference" required minLength={3} maxLength={120}/><button className="adm-button" disabled={saving}>Record test collection</button></form>}{['pending','processing'].includes(selected.status)&&<button className="adm-button-danger" disabled={saving} onClick={async()=>{if(await confirm({title:'Cancel this order?',description:'The order will be cancelled and stock released or restored once. This cannot be undone.',confirmLabel:'Cancel order',destructive:true}))await update({status:'cancelled'});}}>Cancel order</button>}<p><FileText size={14}/>Payment and totals are controlled by the server.</p></div>}</>}</Dialog.Content></Dialog.Portal></Dialog.Root>
  </div>;
}

function nextAction(order:Order) {
  if(order.paymentReviewRequired)return 'Review the payment before fulfilling this order.';
  if(order.status==='pending')return 'Next · start packing';
  if(order.status==='processing')return 'Next · record the courier handover';
  if(order.status==='dispatched')return order.deliveryState==='returned_to_sender'?'Next · record the parcel return for inspection':'Next · record a carrier update';
  if(order.codReconciliation==='awaiting_reconciliation')return 'Next · confirm cash received in Payments';
  return order.status==='cancelled'?'Order cancelled':'No fulfilment action pending';
}

const deliveryOptions:Record<string,string[]> = {
  handed_to_courier:['in_transit','out_for_delivery','attempted','failed','delayed','returned_to_sender','lost','damaged','delivered'],
  in_transit:['out_for_delivery','attempted','failed','delayed','returned_to_sender','lost','damaged','delivered'],
  delayed:['in_transit','out_for_delivery','attempted','failed','returned_to_sender','lost','damaged','delivered'],
  out_for_delivery:['attempted','failed','delayed','returned_to_sender','lost','damaged','delivered'],
  attempted:['out_for_delivery','failed','returned_to_sender','lost','damaged','delivered'],
  failed:['in_transit','out_for_delivery','returned_to_sender','lost','damaged','delivered'],
  lost:['in_transit','returned_to_sender','delivered'],damaged:['returned_to_sender','delivered'],
};
function DeliveryUpdate({order,update,saving}:{order:Order;update:(body:Record<string,unknown>)=>Promise<void>;saving:boolean}) {
  const allowed=deliveryOptions[order.deliveryState||'handed_to_courier'];
  if(!allowed?.length)return null;
  return <form className="adm-detail-panel" onSubmit={async event=>{
    event.preventDefault();
    const form=new FormData(event.currentTarget),deliveryState=form.get('deliveryState');
    await update({deliveryState,deliveryEvidence:form.get('deliveryEvidence'),deliveryLocation:form.get('deliveryLocation'),...(deliveryState==='delivered'?{status:'delivered'}:{})});
  }}>
    <h3>Delivery update</h3>
    <label>Carrier status<select name="deliveryState" defaultValue="" required><option value="">Choose the reported status</option>{allowed.map(value=><option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select></label>
    <label>Carrier update or evidence reference<input name="deliveryEvidence" required maxLength={500}/></label>
    <label>Location reported by the carrier (optional)<input name="deliveryLocation" maxLength={120}/></label>
    <button className="adm-button" disabled={saving}>Record delivery update</button>
  </form>;
}

function PickingDetails({endpoint,orderId,stockLink}:{endpoint:string;orderId:string;stockLink?:(focus:MarketRecordFocus)=>void}) {
  const [active,setActive]=useState(false);
  return <details className="adm-detail-panel" onToggle={event=>setActive(event.currentTarget.open)}><summary>Stock set aside for this order</summary>{active&&<PickingList endpoint={endpoint} orderId={orderId} stockLink={stockLink}/>}</details>;
}
function PickingList({endpoint,orderId,stockLink}:{endpoint:string;orderId:string;stockLink?:(focus:MarketRecordFocus)=>void}) {
  const [record,setRecord]=useState<{warehouse?:string;state?:string;items:{lotId:string;productId:string;warehouseId:string;name?:string;sku?:string;batch?:string;qty:number;expiry?:string;expired:boolean}[]}>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    void api<NonNullable<typeof record>>(endpoint+'/'+orderId+'/picking','GET',undefined,{},abort.signal)
      .then(value=>{if(!abort.signal.aborted)setRecord(value);})
      .catch(failure=>{if(!abort.signal.aborted)setError(failure.message);});
    return()=>abort.abort();
  },[endpoint,orderId]);
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!record)return <p role="status">Loading the picking list…</p>;
  if(!record.items.length)return <p>No verified batches are assigned to this order.</p>;
  return <><p>{record.warehouse}{record.state==='dispatched'?' · Sent':''}</p><ul className="adm-picking-lines">{record.items.map(item=><li key={item.lotId}><strong>{item.qty} × {item.name||item.sku}</strong><small>{item.sku} · {item.batch||'Batch unavailable'} · {item.expiry||'Expiry unavailable'}</small>{item.expired&&<p>Check the batch before sending this order.</p>}
    {stockLink&&item.batch&&<button type="button" className="adm-text-button" onClick={()=>stockLink({productId:item.productId,warehouseId:item.warehouseId,lotId:item.lotId,section:'batches'})}>Open stock batch</button>}</li>)}</ul>
    {stockLink&&<button type="button" className="adm-button" onClick={()=>stockLink({orderId,section:'history'})}>Stock history for this order</button>}</>;
}

function ProtectedDeliveryDisclosure({endpoint,id}: {endpoint:string;id:string}) {
  const [open,setOpen]=useState(false);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>View protected delivery details</summary>{open&&<SensitiveAccess title="Verify to view the delivery address"><ProtectedDelivery endpoint={endpoint} id={id}/></SensitiveAccess>}</details>;
}

function ProtectedDelivery({endpoint,id}: {endpoint:string;id:string}) {
  const [address,setAddress]=useState<{deliveryAddress?:{name:string;line1:string;line2?:string;city:string;postalCode:string;phone?:string};address?:string;email?:string;orderNote?:string}>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    void api<NonNullable<typeof address>>(endpoint+'/'+id+'/delivery-address','GET',undefined,{},controller.signal).then(data=>{if(!controller.signal.aborted)setAddress(data);}).catch(error=>{if(!controller.signal.aborted)setError(error.message);});
    return ()=>controller.abort();
  },[endpoint,id]);
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!address)return <p role="status">Loading delivery details…</p>;
  const delivery=address.deliveryAddress;
  return <div><address>{delivery ? [delivery.name,delivery.line1,delivery.line2,delivery.city,delivery.postalCode,delivery.phone].filter(Boolean).map((value,index)=><div key={index}>{value}</div>) : address.address}</address><p>{address.email}</p>{address.orderNote&&<p>{address.orderNote}</p>}</div>;
}

function DispatchFields({order, market}: {order:Order; market?: 'GB'|'BD'}) {
  const [options,setOptions]=useState<{couriers:{id:string;name:string;service:string}[];locations:{id:string;name:string}[]}>()
  const [error,setError]=useState('')
  useEffect(()=>{
    const abort=new AbortController()
    const scoped = market || (order.inventoryScheme === 'market-lots' ? order.marketCode : undefined);
    const path = scoped ? '/admin/markets/'+scoped+'/dispatch?id='+order._id : '/admin/store-operations/dispatch-options?country='+encodeURIComponent(order.country||'');
    void api<typeof options>(path,'GET',undefined,{},abort.signal).then(setOptions).catch(e=>{if(!abort.signal.aborted)setError(e.message)})
    return()=>abort.abort()
  },[order.country,order.inventoryScheme,order.marketCode,order._id,market])
  if(error)return <p role="alert">{error}</p>
  if(!options)return <p role="status">Loading dispatch options…</p>
  return <>
    <label>Courier<select name="courierId" defaultValue={order.courierId||''}><option value="">Choose a courier</option>{options.couriers.map(item=><option key={item.id} value={item.id}>{item.name}{item.service?' · '+item.service:''}</option>)}</select></label>
    <label>Dispatch location<select name="warehouseId" defaultValue={order.warehouseId||''}><option value="">Choose a location</option>{options.locations.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
  </>
}

function StaffOrderRequest({order,market}:{order:Order;market?:'GB'|'BD'}){
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const type=['pending','processing'].includes(order.status)?'cancel':['dispatched','delivered','fulfilled'].includes(order.status)?'return':null;
  if(!type||type==='return'&&!order.lines?.length)return null;
  return <details className="adm-detail-panel"><summary>{type==='cancel'?'Record a cancellation request':'Record a return request'}</summary>
    {message&&<AdminNotice>{message}</AdminNotice>}{error&&<AdminNotice error>{error}</AdminNotice>}
    {!message&&<form className="adm-ops-action" onSubmit={async event=>{
      event.preventDefault();
      if(busy)return;
      const data=new FormData(event.currentTarget);
      setBusy(true);setError('');
      try{
        await api((market?'/admin/markets/'+market+'/orders':'/admin/orders')+'/'+order._id+'/returns','POST',{type,productId:String(data.get('product')||''),quantity:Number(data.get('quantity')||0),reason:String(data.get('reason')||'')});
        setMessage('Request recorded. Review it under Returns & refunds.');
      }catch(error){setError((error as Error).message);}
      finally{setBusy(false);}
    }}>
      {type==='return'&&<><label>Order item<select name="product" required>{order.lines?.map(line=><option key={line.productId} value={line.productId}>{line.name} · {line.qty} ordered</option>)}</select></label>
        <label>Quantity<input name="quantity" type="number" min="1" defaultValue="1" required/></label></>}
      <label>Customer’s reason (optional)<input name="reason" maxLength={500}/></label>
      <button className="adm-button" disabled={busy}>Record request</button>
    </form>}
  </details>;
}

const emailEventNames: Record<string,string> = {placed:'Order confirmation',paymentConfirmed:'Payment confirmation',dispatched:'Dispatch confirmation',trackingUpdated:'Tracking update',delivered:'Delivery confirmation',cancelled:'Cancellation confirmation',refundCompleted:'Refund confirmation'};
const emailStates: Record<string,string> = {captured_test_email:'Captured locally',accepted_by_mail_server:'Accepted by mail server',rejected_by_mail_server:'Rejected by mail server',queued:'Queued',sending:'Sending',needs_review:'Needs review',expired:'Expired',skipped:'Skipped'};
function OrderFollowUp({order}:{order:Order}) {
  return <section className="adm-detail-panel"><h3>Returns &amp; notifications</h3>
    {order.requests?.length ? <ul>{order.requests.map(item => <li key={item._id}>{item.type==='cancel'?'Cancellation':'Return'} · {item.status.replaceAll('_',' ')}{item.refundPence!==undefined?' · '+adminMoney(item.refundPence,order.currency):''}</li>)}</ul> : <p>No cancellation or return requests recorded.</p>}
    {order.notifications?.length ? <ul>{order.notifications.map(item => <li key={item._id}>{emailEventNames[item.event] || item.event} · {emailStates[item.status] || item.status}</li>)}</ul> : <p>No email notifications recorded.</p>}
  </section>;
}
