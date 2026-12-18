import { lazy, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, X, PackageCheck, ShoppingBag } from 'lucide-react';
import { AdminEmptyState, AdminNotice, AdminSkeleton, StatusBadge } from '@/components/admin/AdminUI';
import { OperationalQueue, SetupPath, type OperationalTask } from '@/components/admin/OperationalWorkspace';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import { ChangeReasonField,OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';
import { adminMoney } from '@/components/admin/admin-format';
import { api } from '@/lib/api';
import './AdminMarkets.css';
import './AdminFriendly.css';

import { AdminMarketDelivery, type DeliveryPolicy } from './AdminMarketDelivery';
import { marketNames, roleDescriptions, type MarketAccess, type MarketCode, type MarketNavigation, type MarketRecordFocus } from '@/lib/adminMarkets';
import { BatchRecords, StockHistory, type StockLot } from './AdminStockRecords';

const MarketFinanceWorkspace = lazy(() => import('./MarketFinanceWorkspace'));
const AdminStripeSettings = lazy(() => import('./AdminStripeSettings'));
const AdminSslcommerzSettings = lazy(() => import('./AdminSslcommerzSettings'));
type Product = { _id: string; name: string; sku: string; price: number | null; planned: number; plannedExpiry?: string; received: number; verified: number; available: number; reserved: number; damaged: number; quarantined: number; dispatched: number; expiring?:number; inciStatus?: string; status: string;
  image?:string;description?:string;category?:string;weightGrams?:number; canSell?:boolean; priceUpdatedAt?:string;low?:boolean;
  onHand?:number;singleWarehouse?:number;byWarehouse?:{id:string;onHand:number;ready:number;held:number;onHold:number;dispatchEligible:boolean}[];
  listingDraft?:{description:string;image:string;visible?:boolean};listingRevision?:number;listingPublished?:boolean };
type Warehouse = { code: string; name: string; builtIn?: boolean; address?: string; stockLocation?: string; team?: string; active: boolean;
  locationCode?:string; addressDetails?:{line1:string;line2:string;city:string;region:string;postalCode:string};
  manager?:string; contactName?:string;contactPhone?:string;dispatchEnabled?:boolean;returnsEnabled?:boolean;addressConfirmed?:boolean;developmentOnly?:boolean };
type Lot = StockLot;
type Delivery = { name: string; rate: number; estimate: string; courier: string; trackingUrl: string };
type Snapshot = {
  code: MarketCode; name: string; currency: string; status: string; sandboxConfigured: boolean; taxStatus: string; taxDraft: { rateBasisPoints: number | null; treatment: string; notes: string }; requested: string[]; incomplete: string[];
  taxApproval?: {rateBasisPoints:number;treatment:'inclusive';reference:string;approvedAt:string};taxInCheckout?:boolean;
  metrics: { orders:number; sandbox:number; fulfilment:number; placedToday:number; awaitingPacking:number; packing:number;deliveryIssues:number;codAwaiting?:number;awaitingOnlinePayment?:number;paymentReview?:number;revenue?:number } | null;
  statuses: { _id: string; count: number }[];
  testData: boolean;
  stockVisible: boolean; support: number | null; promotionDrafts:number|null; products: Product[];
  returnWork: {review:number|null;inspection:number|null;approval:number|null;settlement:number|null};
  warehouses: Warehouse[]; lots: Lot[]; pendingStock?:PendingStock[]; settings: { sandbox: boolean; delivery: Delivery | null; deliveryPolicy?: DeliveryPolicy; policyRevision: number } | null;
  audit: { _id: string; action: string; reason: string; createdAt: string }[];
};
type Mutation = (path: string, method: string, fields: object) => Promise<boolean>;
type PendingStock = {_id:string;productId:string;receiptKey:string;batch:string;expiry:string;reason:string;quantity:number};
const count = new Intl.NumberFormat('en-GB');
const date = (value?: string) => value ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)) : '—';
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="market-card"><h2>{title}</h2>{children}</section>;
}
function Metric({ label, value }: { label: string; value: ReactNode }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}
function MarketSummary({ data, onSelect }: { data: Snapshot; onSelect?: () => void }) {
  const { code, name, currency, products, metrics } = data;
  return <article className="market-summary market-card">
    <div className="market-country"><span className="market-country-code">{code}</span><div><h2>{name}</h2><p>{currency}</p></div>
      {onSelect&&<button type="button" className="adm-button" aria-label={'Open '+name} onClick={onSelect}>Open market <ArrowRight size={14}/></button>}
    </div>
    {metrics?.revenue!==undefined&&<div className="market-headline-stat"><span>Confirmed net sales</span><strong>{adminMoney(metrics.revenue,currency)}</strong></div>}
    {(metrics||data.stockVisible)&&<dl className="market-metrics market-metrics-short">
      {metrics&&<><Metric label="Orders today" value={count.format(metrics.placedToday??0)}/><Metric label="Open orders" value={count.format(metrics.fulfilment)}/></>}
      {data.stockVisible&&<Metric label="Ready across warehouses" value={count.format(products.reduce((total,row)=>total+row.available,0))}/>}
    </dl>}
    {!metrics&&!data.stockVisible&&<p>Select Launch readiness to review the setup for this market.</p>}
  </article>;
}
const inventoryFilters = {
  receipts: {label:'Waiting for the first delivery', match:(product:Product)=>product.planned>0&&product.received===0},
  unavailable: {label:'No available stock', match:(product:Product)=>product.status==='published'&&product.received>0&&product.available===0},
  inspection: {label:'Stock on hold for inspection', match:(product:Product)=>product.quarantined>0},
  low: {label:'Stock running low', match:(product:Product)=>Boolean(product.low)},
  expiry: {label:'Stock nearing or past expiry', match:(product:Product)=>(product.expiring??0)>0},
};
function marketTasks(row:Snapshot, access:MarketAccess):OperationalTask[] {
  const {metrics,returnWork}=row;
  const pack = access.owner || access.capabilities[row.code]?.includes('orders.pack');
  const matchStock = (filter:keyof typeof inventoryFilters) => row.stockVisible ? row.products.filter(inventoryFilters[filter].match).length : null;
  return ([
    ['orders','Orders','to_pack','Ready for packing','Warehouse · Open the picking list',pack?metrics?.awaitingPacking:null],
    ['orders','Orders','ready_to_send','Ready to send','Order team · Review the courier booking',access.owner||access.capabilities[row.code]?.includes('orders.dispatch')?metrics?.packing:null],
    ['delivery','Shipments & tracking','shipment_issue','Delivery problems','Tracking · Review the latest carrier update',metrics?.deliveryIssues],
    ['customers','Contact enquiries','open','Open messages','Customer care · Review new and unresolved enquiries',row.support],
    ['stock','Inventory','receipts',inventoryFilters.receipts.label,'Inventory · Verify physical receipt against the opening allocation',matchStock('receipts')],
    ['stock','Inventory','unavailable',inventoryFilters.unavailable.label,'Inventory · Review reservations, verified batches and dispatch locations',matchStock('unavailable')],
    ['stock','Inventory','inspection',inventoryFilters.inspection.label,'Inventory · Check batches and returned items',matchStock('inspection')],
    ['stock','Inventory','low',inventoryFilters.low.label,'Inventory · Review the products below the saved stock level',matchStock('low')],
    ['stock','Inventory','expiry',inventoryFilters.expiry.label,'Inventory · Check verified batches expired or due within 90 days',matchStock('expiry')],
    ['customers','Returns & refunds','new','Returns requiring review','Returns team · Check the request and order details',returnWork?.review],
    ['customers','Returns & refunds','inspection','Returns awaiting inspection','Returns team · Record inspection and stock disposition',returnWork?.inspection],
    ['payments','Payments','waiting','Payments waiting','Check what still needs to be paid',metrics?.awaitingOnlinePayment],
    ['payments','Payments','problems','Payments to review','Resolve a payment problem',metrics?.paymentReview],
    ['payments','Payments','cod_pending','Confirm cash received','Finance · Match delivery and settlement records',metrics?.codAwaiting],
    ['payments','Returns & refunds','refund_approval','Refunds awaiting approval','Finance · Check the approved inspection and payment eligibility',returnWork?.approval],
    ['payments','Returns & refunds','refund_settlement','Refunds awaiting settlement','Finance · Check the available settlement method',returnWork?.settlement],
    ['stock','Promotions','drafts','Promotion drafts',access.owner?'Owner · Review draft offers':'Marketing · Prepare draft offers for owner review',row.promotionDrafts],
  ] as const).map(([group,page,queue,title,handoff,count])=>({group,page,queue,title,handoff,count,market:row.code}));
}
export default function AdminMarkets({ selection, access, select, view, navigate,openMarketPage,canOpenMarketPage,initialQueue,record }: { selection: 'all' | MarketCode; access: MarketAccess; select: (code: MarketCode) => void; view: string; navigate:(page:string)=>void;openMarketPage:MarketNavigation;canOpenMarketPage:(code:MarketCode,page:string)=>boolean;initialQueue?:string;record?:MarketRecordFocus }) {
  const [rows, setRows] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showImport, setShowImport] = useState(false);
  const codes = selection === 'all' ? access.markets.join(',') : selection;
  useEffect(() => {
    const controller = new AbortController();
    const allowed = codes ? codes.split(',') : [];
    void Promise.all(allowed.map(code => api<Snapshot>('/admin/markets/' + code, 'GET', undefined, {}, controller.signal)))
      .then(items => { if (!controller.signal.aborted) { setRows(items); setLoading(false); } })
      .catch(error => { if (!controller.signal.aborted) { setError(error.message); setLoading(false); } });
    return () => controller.abort();
  }, [codes, revision]);
  const mutate: Mutation = async (path, method, fields) => {
    if (busy) return false;
    setBusy(true); setError(''); setSuccess('');
    try { await api(path, method, fields); setSuccess('Changes saved.'); refresh(value => value + 1); return true; }
    catch (error) { setError((error as Error).message); return false; }
    finally { setBusy(false); }
  };
  if (loading) return <AdminSkeleton label="Loading market workspace"/>;
  if (!rows.length) return <AdminNotice error={Boolean(error)}>{error || 'Ask the store owner to assign an operating role and market to your account.'}</AdminNotice>;
  const data = rows[0];
  const capabilities = access.capabilities[data.code] || [];
  const can = (capability:string) => access.owner || capabilities.includes(capability);
  const openLocal=(page:string,focus:MarketRecordFocus)=>openMarketPage(data.code,page,undefined,focus);
  const canOpenLocal=(page:string)=>canOpenMarketPage(data.code,page);
  const work = <OperationalQueue tasks={rows.flatMap(row=>marketTasks(row,access)).filter(task=>canOpenMarketPage(task.market,task.page))} open={openMarketPage}/>;
  return <div className="market-workspace" aria-busy={busy}>
    {error && <AdminNotice error>{error} <button type="button" onClick={() => { setError(''); refresh(value => value + 1); }}>Refresh</button></AdminNotice>}
    {success && <AdminNotice>{success}</AdminNotice>}
    {selection === 'all' ? <>
      <div className="final-dashboard-banner"><div><h2>Your store at a glance</h2><p>See confirmed sales by country and open the work that needs your attention.</p></div></div>
      {rows.some(row=>row.testData)&&<p className="market-review-notice">Test store. Sandbox orders are excluded from confirmed sales.</p>}
      <div className="market-summary-grid">{rows.map(row => <MarketSummary key={row.code} data={row} onSelect={() => select(row.code)}/>)}</div>
      {work}
      {access.owner && rows.some(row => row.products.some(product => product.planned && !product.inciStatus)) && <Section title="Confirmed client information">
        <button type="button" className="adm-button" onClick={()=>setShowImport(true)}>Review import <ArrowRight size={15}/></button>
        <Dialog.Root open={showImport} onOpenChange={open=>{if(!busy)setShowImport(open);}}>
          <Dialog.Portal><Dialog.Overlay className="adm-dialog-overlay"/><Dialog.Content className="adm-record-drawer adm-staff-drawer">
            <Dialog.Close className="adm-dialog-close" aria-label="Close" disabled={busy}><X size={20}/></Dialog.Close>
            <header><Dialog.Title>Import confirmed client data</Dialog.Title><Dialog.Description>Apply approved UK pricing, record opening allocations and save ingredient lists as private drafts for packaging verification.</Dialog.Description></header>
            {error&&<AdminNotice error>{error}</AdminNotice>}
            <MarketForm action={async form=>{const saved=await mutate('/admin/markets/initialize','POST',{ownerPassword:form.get('ownerPassword')});if(saved)setShowImport(false);return saved;}} button="Import confirmed information" busy={busy}>
              <label>Owner password<input name="ownerPassword" type="password" autoComplete="current-password" required/></label>
            </MarketForm>
          </Dialog.Content></Dialog.Portal>
        </Dialog.Root>
      </Section>}
    </> : <>
      {view === 'Overview' && <>
        {data.testData&&<p className="market-review-notice">Test store</p>}
        <div className="final-dashboard-banner"><div><h2>{data.name} operations</h2><p>{access.owner?'Sales, stock and daily priorities':(access.access[data.code]??[]).map(role=>roleDescriptions[role]?.[0]??role).join(' · ')}</p></div></div>
        <MarketSummary data={data}/>
        {work}
      </>}
      {view==='Inventory' && data.lots.length===0 && <SetupPath title="Add your first stock" steps={['Open Products','Choose Add stock on a product','Enter the quantity and expiry date','The units are available on the website straight away']} action={()=>navigate('Products')} actionLabel="Open products"/>}
      {['Products','Inventory','Market pricing'].includes(view) && <MarketInventory data={data} busy={busy} error={error} mutate={mutate} canReceive={can('stock.receive')} canAdjust={can('stock.adjust')} canPrice={can('prices.write')} canList={can('catalog.write')} owner={access.owner} view={view} initialQueue={initialQueue} record={record} open={openLocal} canOpen={canOpenLocal} navigateMarket={openMarketPage} revision={revision}/>}
      {view === 'Warehouses' && <WarehouseWorkspace data={data} owner={access.owner} canWarehouse={can('warehouse.write')} busy={busy} mutate={mutate} record={record} open={openLocal} canOpen={canOpenLocal} error={error}/>}
      {['Shipping','Courier management','Market configuration','Taxes & currency'].includes(view) && <MarketConfiguration data={data} view={view} owner={access.owner} busy={busy} mutate={mutate} error={error} readiness={()=>openMarketPage(data.code,'Launch readiness')}/>}
      {view === 'Shipping' && data.incomplete.some(item=>/warehouse|courier|delivery/i.test(item)) && <SetupPath title="Set up delivery" steps={['Verify the dispatch warehouse','Add the approved courier','Configure service areas and charges','Verify and enable the delivery service']} action={()=>navigate('Warehouses')} actionLabel="Open warehouses"/>}
      {view === 'Payment methods' && <div className="market-workspace">
        {data.code==='GB'&&access.owner?<AdminStripeSettings testStore={data.testData} openActivity={()=>openMarketPage(data.code,'Payments')}/>:<>
          {access.owner&&data.code==='BD'&&<AdminSslcommerzSettings/>}
          <MarketPayments data={data} openCOD={()=>navigate('Cash on delivery')}/>
        </>}
      </div>}
      {view === 'Cash on delivery' && <AdminMarketDelivery {...marketDeliveryProps(data,access.owner,busy,mutate)} payments error={error}/>}
      {view === 'Payments' && <MarketFinanceWorkspace key={data.code+':'+initialQueue+':'+(record?.orderId??record?.returnId??'')} market={data.code} canCollect={Boolean(can('finance.collect'))} owner={access.owner} testAvailable={data.testData} initialQueue={initialQueue} record={record} openRecord={openMarketPage}/>}
    </>}
  </div>;
}
function MarketForm({ children, action, button, busy, cancel=false }: { children: ReactNode; action: (data: FormData) => Promise<boolean>; button: string; busy: boolean;cancel?:boolean }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await action(new FormData(form))) form.reset();
  }
  return <form className="market-form" autoComplete="off" onSubmit={submit}><fieldset disabled={busy}>{children}<div className="market-form-actions">{cancel&&<Dialog.Close type="button" className="adm-button">Cancel</Dialog.Close>}<button className="adm-button-primary">{button}</button></div></fieldset></form>;
}
function MarketInventory({data,busy,error,mutate,canReceive,canAdjust,canPrice,canList,owner,view,initialQueue,record,open,canOpen,navigateMarket,revision}:{
  data:Snapshot;busy:boolean;error:string;mutate:Mutation;canReceive:boolean;canAdjust:boolean;canPrice:boolean;canList:boolean;owner:boolean;
  view:string;initialQueue?:string;record?:MarketRecordFocus;open:(page:string,record:MarketRecordFocus)=>void;canOpen:(page:string)=>boolean;
  navigateMarket:MarketNavigation;revision:number;
}) {
  const endpoint='/admin/markets/'+data.code;
  const inventory=view==='Inventory';
  const pricing=view==='Market pricing';
  const [editor,setEditor]=useState<{kind:'receive'|'details'|'price'|'listing'|'adjust';productId?:string;lot?:StockLot;pending?:PendingStock}>();
  const [stockNotice,setStockNotice]=useState('');
  const [query,setQuery]=useState('');
  const [queue,setQueue]=useState(initialQueue??'');
  const [sort,setSort]=useState('name');
  const selected=data.products.find(p=>p._id===record?.productId);
  const editorProduct=data.products.find(p=>p._id===editor?.productId);
  const activeEditor=editor?.kind;
  const showRecords=inventory&&(record?.section==='history'||record?.section==='batches');
  const stockFilter=queue==='stock_attention'?{match:(product:Product)=>product.canSell&&(product.low||product.available<=0)}:
    inventory&&Object.hasOwn(inventoryFilters,queue)?inventoryFilters[queue as keyof typeof inventoryFilters]:undefined;
  const visible=data.products.filter(product=>{
    if(selected&&product._id!==selected._id)return false;
    if(record?.warehouseId&&!product.byWarehouse?.some(row=>row.id===record.warehouseId))return false;
    return (!stockFilter||stockFilter.match(product))&&[product.name,product.sku].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  }).sort((a,b)=>sort==='stock'?a.available-b.available:a.name.localeCompare(b.name));
  const showPrice=(id:string)=>setEditor({kind:'price',productId:id});
  const showReceive=()=>setEditor({kind:'receive',productId:selected?._id});
  const canCheckPrice=canPrice||canList;
  const getTitle=()=>activeEditor==='receive'?'Add stock':activeEditor==='price'?'Edit selling price':activeEditor==='listing'?'Edit website listing':activeEditor==='adjust'?'Adjust stock':'Product details';

  return <>
    <Section title={inventory?'Warehouse stock':pricing?data.name+' selling prices':'Products in '+data.name}>
      {stockNotice&&<AdminNotice>{stockNotice}</AdminNotice>}
      <p>{inventory?'Ready to sell counts checked stock across this country’s dispatch warehouses. One warehouse must send the whole order.':pricing?'A saved price applies to future orders in '+data.currency+'. Existing orders keep the price paid.':'Search products and open prices, stock or website details for this country.'}</p>
      <div className="country-toolbar">
        {!showRecords&&<div className="country-filters">
          <label>Find products<input value={query} placeholder="Product name or product code" onChange={event=>setQuery(event.target.value)}/></label>
          {view==='Products'&&data.stockVisible&&<label>Show<select value={queue} onChange={event=>setQueue(event.target.value)}>
            <option value="">All products</option><option value="stock_attention">Low or out of stock</option>
          </select></label>}
          {inventory&&<><label>Show<select value={queue} onChange={event=>setQueue(event.target.value)}><option value="">All products</option>{Object.entries(inventoryFilters).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></label>
          <label>Sort<select value={sort} onChange={event=>setSort(event.target.value)}><option value="name">Product name</option><option value="stock">Fewest ready to sell</option></select></label></>}
        </div>}
        {(inventory||view==='Products')&&canReceive&&<button type="button" className="adm-button-primary" onClick={showReceive}><PackageCheck size={17}/> Add stock</button>}
      </div>
      {selected&&<div className="country-focus">
        <strong>{selected.name}</strong>
        <button type="button" className="adm-text-button" onClick={()=>open(view,{})}>All products</button>
        {inventory&&<><button type="button" className="adm-button" onClick={()=>open('Inventory',{productId:selected._id,warehouseId:record?.warehouseId,section:'batches'})}>Batches and expiry</button>
          <button type="button" className="adm-button" onClick={()=>open('Inventory',{productId:selected._id,warehouseId:record?.warehouseId,section:'history'})}>Stock history</button></>}
      </div>}
      {!showRecords&&(visible.length?<div className="country-products">
        <div className="country-products-heading" aria-hidden="true"><span>Product</span><span>{inventory?'Ready to sell':'Selling price'}</span><span>{inventory?'Held for orders':'Website status'}</span><span>Action</span></div>
        <ul>{visible.map(product=><li key={product._id}>
          <div className="country-product-name">
            {product.image&&<img src={product.image} alt="" width={40} height={48}/>}
            <div><strong>{product.name}</strong><small>{product.sku}</small></div>
          </div>
          <div className="country-product-value"><small>{inventory?'Ready to sell':'Selling price'}</small><strong>{inventory?count.format(product.available):product.price===null?'Price needed':adminMoney(product.price,data.currency)}</strong>
            {inventory&&<small>{count.format(product.singleWarehouse??0)} max from one warehouse</small>}
            {view==='Products'&&data.stockVisible&&<small>{count.format(product.available)} ready to sell{product.canSell&&(product.low||product.available<=0)?' · '+(product.available?'Low stock':'Out of stock'):''}</small>}</div>
          <div className="country-product-value"><small>{inventory?'Held for orders':'Website status'}</small>{inventory?<><strong>{count.format(product.reserved)}</strong>{product.quarantined>0&&<small>{count.format(product.quarantined)} on hold</small>}</>:<StatusBadge value={product.status}/>}</div>
          <div className="country-row-actions">
            {pricing&&canPrice?<button className="adm-button" type="button" aria-label={'Edit price for '+product.name} onClick={()=>showPrice(product._id)}>Edit price</button>:
              <button className="adm-button" type="button" aria-label={'View '+product.name} onClick={()=>setEditor({kind:'details',productId:product._id})}>View details</button>}
            {view==='Products'&&canReceive&&<button className="adm-text-button" type="button" aria-label={'Add stock for '+product.name} onClick={()=>setEditor({kind:'receive',productId:product._id})}>Add stock</button>}
          </div>
        </li>)}</ul>
      </div>:<AdminEmptyState title="No products found" description="Try another product name or choose a different stock filter."/>)}
      {inventory&&!showRecords&&<button type="button" className="adm-text-button" onClick={()=>open('Inventory',{productId:selected?._id,warehouseId:record?.warehouseId,section:'history'})}>Stock history <ArrowRight size={15}/></button>}
      {showRecords&&record?.section==='history'&&<StockHistory key={revision} endpoint={endpoint} focus={record} warehouses={data.warehouses} open={open} canOpen={canOpen}/>}
      {showRecords&&record?.section==='batches'&&<BatchRecords key={revision} endpoint={endpoint} focus={record} warehouses={data.warehouses} open={open} canWarehouse={canOpen('Warehouses')}
        adjust={canAdjust?lot=>setEditor({kind:'adjust',productId:lot.productId,lot}):undefined}/>}
    </Section>
    {view==='Products'&&canReceive&&Boolean(data.pendingStock?.length)&&<details className="market-card stock-intake-list" open>
      <summary>Stock saved earlier, not yet on the website</summary>
      <ul>{data.pendingStock?.map(row=><li key={row._id}>
        <span>{data.products.find(item=>item._id===row.productId)?.name??'Archived product'} · {row.quantity} units · {row.batch}</span>
        <button type="button" className="adm-button" onClick={()=>setEditor({kind:'receive',productId:row.productId,pending:row})}>Add to website stock</button>
      </li>)}</ul>
    </details>}
    {view==='Products'&&canList&&data.products.some(product=>product.inciStatus)&&<Section title="More options"><IngredientDraft products={data.products} endpoint={endpoint}/></Section>}
    {(editor||record?.section==='price'&&selected&&canPrice||record?.section==='receive'&&canReceive||record?.section==='product'&&selected)&&<CountryRecordDrawer title={activeEditor?getTitle():record?.section==='price'?'Edit selling price':record?.section==='receive'?'Add stock':'Product details'}
      description={[data.name,(editorProduct??selected)?.name].filter(Boolean).join(' · ')} busy={busy}
      close={()=>{setEditor(undefined);if(!editor||['price','receive','product'].includes(record?.section??''))open(view,{productId:selected?._id});}}>
      {error&&<AdminNotice error>{error}</AdminNotice>}
      {activeEditor==='receive'||!activeEditor&&record?.section==='receive'?<ReceiveStock data={data} busy={busy} productId={editorProduct?._id??selected?._id} warehouseId={record?.warehouseId} pending={editor?.pending}
        save={fields=>mutate(endpoint+'/receipts','POST',fields)} done={(productId,warehouseId)=>{
          setEditor(undefined);
          if(view==='Products'&&activeEditor){setStockNotice(warehouseId===shopStock?'Stock added. It is available on the website now.':'Stock saved at the warehouse.');}
          else if(warehouseId)open('Inventory',{productId,warehouseId,section:'history'});
          else open('Products',{productId});
        }}/>:
      (activeEditor==='price'||!activeEditor&&record?.section==='price')&&(editorProduct??selected)?
        <PriceEditor product={(editorProduct??selected)!} data={data} busy={busy} action={async form=>{
          const product=(editorProduct??selected)!;
          const ok=await mutate(endpoint+'/products/'+product._id+'/price','PATCH',{price:form.get('price')===''?null:Math.round(Number(form.get('price'))*100),reason:form.get('reason')});
          if(ok){setEditor(undefined);if(record?.section==='price')open(view,{productId:product._id});}
          return ok;
        }}/>:activeEditor==='listing'&&editorProduct?
        <MarketListing item={editorProduct} endpoint={endpoint} busy={busy} mutate={mutate} owner={owner}/>:
        activeEditor==='adjust'&&editor?.lot?
        <StockAdjustment lot={editor.lot} data={data} busy={busy} save={async fields=>{
          const ok=await mutate(endpoint+'/lots/'+editor.lot!._id+'/adjust','POST',fields);
          if(ok)setEditor(undefined);
          return ok;
        }}/>: (editorProduct??selected)&&<ProductOverview product={(editorProduct??selected)!} data={data} canOpen={canOpen} canPrice={canCheckPrice&&canPrice} canList={canList} canReceive={canReceive}
          open={open} navigateMarket={navigateMarket} owner={owner}
          editPrice={showPrice} editListing={id=>setEditor({kind:'listing',productId:id})} receive={id=>setEditor({kind:'receive',productId:id})}/>}
    </CountryRecordDrawer>}
  </>;
}

function ProductOverview({product,data,canOpen,canPrice,canList,canReceive,open,navigateMarket,owner,editPrice,editListing,receive}:{
  product:Product;data:Snapshot;canOpen:(page:string)=>boolean;canPrice:boolean;canList:boolean;canReceive:boolean;
  open:(page:string,focus:MarketRecordFocus)=>void;navigateMarket:MarketNavigation;owner:boolean;
  editPrice:(id:string)=>void;editListing:(id:string)=>void;receive:(id:string)=>void;
}) {
  const byWarehouse=product.byWarehouse??[];
  const hasStock=canOpen('Inventory');
  const other=data.code==='GB'?'BD':'GB';
  const [tab,setTab]=useState('Overview');
  const tabs=['Overview','Price',...(hasStock?['Stock']:[]),...(canList?['Website Listing']:[]),...(canOpen('Products')?['History']:[])];
  return <div className="country-detail-stack">
    <div className="adm-tabs final-record-tabs" role="group" aria-label="Product details">{tabs.map(item=><button type="button" key={item} aria-pressed={tab===item} onClick={()=>setTab(item)}>{item}</button>)}</div>
    {tab==='Overview'&&<section><h3>Product overview</h3><div className="country-product-name">{product.image&&<img src={product.image} alt="" width={56} height={66}/>}<div><strong>{product.name}</strong><small>{product.sku}{product.category?' · '+product.category:''}</small><StatusBadge value={product.status}/></div></div>
      {product.description&&<details><summary>Product description</summary><p>{product.description}</p></details>}{product.inciStatus&&<p>Ingredient details are awaiting a packaging check.</p>}
      {canOpen('Orders')&&<button type="button" className="adm-button" onClick={()=>open('Orders',{productId:product._id})}>View related orders <ArrowRight size={15}/></button>}</section>}
    {tab==='Price'&&<section><h3>{data.name} selling price</h3><p>{product.price===null?'Price needed':adminMoney(product.price,data.currency)}</p>
      <div className="country-row-actions">{canPrice&&<button type="button" className="adm-button" onClick={()=>editPrice(product._id)}>Edit price</button>}
      {owner&&<button type="button" className="adm-text-button" onClick={()=>navigateMarket(other,'Products',undefined,{productId:product._id,section:'product'})}>View {marketNames[other]} product</button>}</div>
      {owner&&<ProductSummary code={other} productId={product._id}/>}
    </section>}
    {tab==='Stock'&&hasStock&&<section><h3>Stock in {data.name}</h3>
      <dl className="country-stock-stats country-stock-main"><Metric label="Ready to sell on the website" value={count.format(product.available)}/><Metric label="Held for open orders" value={count.format(product.reserved)}/><Metric label="Total in stock" value={count.format(product.onHand??0)}/></dl>
      <details className="stock-more-detail"><summary>More stock detail</summary><dl className="country-stock-stats"><Metric label="On hold for inspection" value={count.format(product.quarantined)}/><Metric label="Most one location can send" value={count.format(product.singleWarehouse??0)}/><Metric label="Planned first delivery" value={count.format(product.planned)}/></dl></details>
      <p className="stock-form-hint">Customers can buy the “ready to sell” units. Units in open orders are held until the order is sent or cancelled.</p>
      {!product.canSell&&<p>This product cannot currently be ordered in this country.</p>}
      <ul className="country-entry-list">{byWarehouse.map(location=><li key={location.id}><div><strong>{data.warehouses.find(w=>w.code===location.id)?.name??location.id}</strong><small>{location.ready} ready · {location.held} held for orders · {location.onHold} on hold</small></div>
        <div className="country-row-actions"><button type="button" className="adm-button" onClick={()=>open('Inventory',{productId:product._id,warehouseId:location.id,section:'batches'})}>View batches</button>
          {canOpen('Warehouses')&&<button type="button" className="adm-text-button" onClick={()=>open('Warehouses',{warehouseId:location.id,productId:product._id})}>Warehouse details</button>}</div></li>)}</ul>
      <div className="country-row-actions">{canReceive&&<button type="button" className="adm-button-primary" onClick={()=>receive(product._id)}>Add stock</button>}
        <button type="button" className="adm-button" onClick={()=>open('Inventory',{productId:product._id,section:'batches'})}>Batches and expiry</button>
        <button type="button" className="adm-button" onClick={()=>open('Inventory',{productId:product._id,section:'history'})}>Stock history</button></div>
    </section>}
    {tab==='Website Listing'&&canList&&<section><h3>Website listing</h3><p>{product.listingPublished?'A local listing is published.':'This country uses the shared product details.'}</p><button type="button" className="adm-button-primary" onClick={()=>editListing(product._id)}>Edit website listing</button></section>}
    {tab==='History'&&canOpen('Products')&&<section><ProductActivity code={data.code} productId={product._id}/></section>}
  </div>;
}

type ProductSummaryData={price:number|null;currency:string;items:{_id:string;action:string;createdAt:string;reason?:string}[]};
function useProductSummary(code:MarketCode,productId:string,active:boolean) {
  const [data,setData]=useState<ProductSummaryData>();
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!active)return;
    const request=new AbortController();
    void api<ProductSummaryData>('/admin/markets/'+code+'/products/'+productId+'/summary','GET',undefined,{},request.signal)
      .then(value=>{if(!request.signal.aborted)setData(value);})
      .catch(error=>{if(!request.signal.aborted)setError(error.message);});
    return ()=>request.abort();
  },[code,productId,active]);
  return {data,error};
}
function ProductSummary({code,productId}:{code:MarketCode;productId:string}) {
  const {data,error}=useProductSummary(code,productId,true);
  return <p>{marketNames[code]} selling price · {error?'Unable to load':!data?'Loading…':data.price===null?'Price needed':adminMoney(data.price,data.currency)}</p>;
}
const productActions:Record<string,string>={market_price_changed:'Selling price changed',market_listing_draft:'Website draft saved',market_listing_publish:'Website listing published',market_listing_restore:'Shared website details restored',product_created:'Shared product created',product_updated:'Shared product updated'};
function ProductActivity({code,productId}:{code:MarketCode;productId:string}) {
  const [opened,setOpened]=useState(false);
  const {data,error}=useProductSummary(code,productId,opened);
  return <details onToggle={event=>setOpened(event.currentTarget.open)}><summary>Product activity</summary>
    {opened&&(error?<AdminNotice error>{error}</AdminNotice>:!data?<p role="status">Loading recent changes…</p>:data.items.length?<ul className="country-entry-list">{data.items.map(item=><li key={item._id}><div><strong>{productActions[item.action]}</strong><small>{date(item.createdAt)}{item.reason?' · '+item.reason:''}</small></div></li>)}</ul>:<p>No changes recorded yet.</p>)}
  </details>;
}

function PriceEditor({product,data,busy,action}:{product:Product;data:Snapshot;busy:boolean;action:(form:FormData)=>Promise<boolean>}) {
  return <>
    <dl className="country-stock-stats"><Metric label="Current selling price" value={product.price===null?'Price needed':adminMoney(product.price,data.currency)}/><Metric label="Last price change" value={product.priceUpdatedAt?date(product.priceUpdatedAt):'No dated change recorded'}/></dl>
    <p>Saving changes the price used for new orders in {data.name}. Existing orders keep their original price.</p>
    <MarketForm key={product._id} button="Save price" busy={busy} action={action}>
      <label>New price ({data.currency})<input name="price" type="number" min="0.01" max="999999.99" step="0.01" defaultValue={product.price===null?'':product.price/100} required/></label><ReasonField/>
    </MarketForm>
  </>;
}

const shopStock='shop-stock';
function ReceiveStock({data,busy,productId,warehouseId,save,done,pending}:{
  data:Snapshot;busy:boolean;productId?:string;warehouseId?:string;save:(fields:object)=>Promise<boolean>;pending?:PendingStock;
  done:(productId:string,warehouseId:string)=>void;
}) {
  const [receiptKey]=useState(()=>pending?.receiptKey??crypto.randomUUID());
  const [condition,setCondition]=useState('checked');
  const [error,setError]=useState('');
  // Warehouses are optional: stock goes straight to the built-in shop stock and is sellable at once.
  const warehouses=data.warehouses.filter(w=>w.active&&!w.builtIn&&w.code!==shopStock);
  const [warehouse,setWarehouse]=useState(warehouseId&&warehouseId!==shopStock?warehouseId:'');
  const [advanced,setAdvanced]=useState(Boolean(warehouse));
  return <form className="market-form stock-form" onSubmit={async event=>{
    event.preventDefault();if(busy)return;
    const values=new FormData(event.currentTarget);
    const received=Number(values.get('received'));
    const target=advanced?warehouse:'';
    const verified=!target||condition==='checked'?received:condition==='mixed'?Number(values.get('verified')):0;
    const damaged=target&&condition==='mixed'?Number(values.get('damaged')):0;
    if(!Number.isSafeInteger(received)||received<1){setError('Enter how many units you are adding.');return;}
    if(verified+damaged>received){setError('Checked and damaged units cannot be more than the quantity added.');return;}
    setError('');
    const product=String(values.get('product'));
    const fields={productId:product,warehouseId:target||shopStock,expiry:String(values.get('expiry')),received,verified,damaged,
      batch:String(values.get('batch')||'').trim(),reason:String(values.get('reason')||'').trim()};
    if(await save({...fields,receiptKey}))done(product,fields.warehouseId);
  }}>
    {error&&<AdminNotice error>{error}</AdminNotice>}
    <fieldset disabled={busy}>
      {pending&&<p className="stock-form-hint">This stock was saved earlier without a location. Confirm it to make it available on the website.</p>}
      <label>Product<select name="product" defaultValue={productId??''} required>{!productId&&<option value="">Choose a product</option>}{data.products.filter(product=>!pending||product._id===productId).map(product=><option key={product._id} value={product._id}>{product.name}</option>)}</select></label>
      <label>Quantity to add<input name="received" type="number" inputMode="numeric" min="1" max="1000000" defaultValue={pending?.quantity} readOnly={!!pending} required/>
        <small>{advanced&&warehouse?'Units become sellable once checked at this warehouse.':'These units can be bought on the website straight away.'}</small></label>
      <label>Expiry date<input name="expiry" type="date" defaultValue={pending?.expiry} readOnly={!!pending} required/><small>As printed on the pack. Expired stock is never sold.</small></label>
      <label><span>Batch number <span className="field-optional">(optional)</span></span><input name="batch" maxLength={100} defaultValue={pending?.batch} readOnly={!!pending}/></label>
      <label><span>Note <span className="field-optional">(optional)</span></span><input name="reason" maxLength={500} placeholder="e.g. Delivery from supplier" defaultValue={pending?.reason} readOnly={!!pending}/></label>
      {!pending&&warehouses.length>0&&<details className="stock-form-advanced" open={advanced} onToggle={event=>setAdvanced((event.currentTarget as HTMLDetailsElement).open)}>
        <summary>Advanced: keep this stock at a warehouse</summary>
        <label>Warehouse<select name="warehouse" value={warehouse} onChange={event=>setWarehouse(event.target.value)}><option value="">Shop stock (default)</option>{warehouses.map(row=><option key={row.code} value={row.code}>{row.name}</option>)}</select></label>
        {warehouse&&<label>Condition<select value={condition} onChange={event=>setCondition(event.target.value)}><option value="checked">All units checked and suitable</option><option value="hold">Put all units on hold for inspection</option><option value="mixed">Some units need checking or are damaged</option></select></label>}
        {warehouse&&condition==='mixed'&&<><label>Checked and suitable<input name="verified" type="number" min="0" defaultValue="0" required/></label><label>Damaged units<input name="damaged" type="number" min="0" defaultValue="0" required/></label></>}
      </details>}
    </fieldset>
    <div className="market-form-actions"><button className="adm-button-primary" disabled={busy}>{busy?'Saving…':pending?'Add to website stock':'Add stock'}</button></div>
  </form>;
}

function StockAdjustment({lot,data,busy,save}:{lot:StockLot;data:Snapshot;busy:boolean;save:(fields:object)=>Promise<boolean>}) {
  const isReturn=lot.batch.startsWith('return-');
  const [openedAt]=useState(Date.now);
  const [draft,setDraft]=useState<{action:string;quantity:number;reason:FormDataEntryValue|null;targetLotId?:FormDataEntryValue|null}>();
  const batchOptions=data.lots.filter(batch=>!batch.batch.startsWith('return-')&&batch.productId===lot.productId&&batch.warehouseId===lot.warehouseId&&Date.parse(batch.expiresAt)>openedAt);
  return <form className="market-form" onSubmit={async event=>{
    event.preventDefault();if(busy)return;if(draft){await save(draft);return;}
    const values=new FormData(event.currentTarget);
    setDraft({action:isReturn?'verify_return':String(values.get('action')),quantity:Number(values.get('quantity')),reason:values.get('reason'),...(isReturn?{targetLotId:values.get('batch')}:{})});
  }}>
    <p>{isReturn?'Check the returned packaging against the original batch before putting the units back into stock.':lot.batch+' · '+lot.reserved+' units held for orders. Those units cannot be moved to inspection.'}</p>
    <fieldset disabled={busy||!!draft} hidden={!!draft}>
      {isReturn?<label>Original batch<select name="batch" required>{batchOptions.map(batch=><option key={batch._id} value={batch._id}>{batch.batch}</option>)}</select></label>:
        <label>What changed?<select name="action"><option value="quarantine">Put units on hold</option><option value="release">Release checked units for sale</option><option value="damage">Mark held units damaged</option></select></label>}
      <label>Quantity<input name="quantity" type="number" min="1" max="1000000" required/></label><ReasonField/>
    </fieldset>
    {draft&&<div className="country-confirm"><p>{draft.quantity} units will {draft.action==='quarantine'?'be put on hold':draft.action==='damage'?'be marked damaged':'be released after the stock checks'}.</p></div>}
    <div className="country-row-actions">{draft&&<button type="button" className="adm-button" disabled={busy} onClick={()=>setDraft(undefined)}>Edit change</button>}<button className="adm-button-primary" disabled={busy}>{draft?'Confirm stock change':'Review stock change'}</button></div>
  </form>;
}

function MarketListing({item,endpoint,busy,mutate,owner}:{item:Product;endpoint:string;busy:boolean;mutate:Mutation;owner:boolean}) {
  const save=(payload:object)=>mutate(endpoint+'/products/'+item._id+'/listing','PATCH',{revision:item.listingRevision??0,...payload});
  return <div className="market-listing-editor">
    <p>{item.listingPublished?'This country uses a published local listing.':'This country uses the shared product details.'} The owner reviews local changes before they appear in the shop.</p>
    <MarketForm key={item._id+':'+item.listingRevision} button="Save private draft" busy={busy} action={form=>save({action:'draft',description:form.get('description'),image:form.get('image'),visible:form.has('visible'),reason:form.get('reason')})}>
      <label>Local description<textarea name="description" rows={4} maxLength={4000} defaultValue={item.listingDraft?.description}/></label>
      <label>Product image link<input name="image" maxLength={2000} defaultValue={item.listingDraft?.image}/></label>
      <label className="market-checkbox"><input type="checkbox" name="visible" defaultChecked={item.listingDraft?.visible!==false}/> Show this product in this country</label>
      <p>Leave a field empty to use the shared description or image.</p><ReasonField/>
    </MarketForm>
    {owner&&(item.listingDraft||item.listingPublished)&&<details><summary>More options</summary><MarketForm button="Confirm website change" busy={busy} action={form=>save({action:form.get('action'),ownerPassword:form.get('ownerPassword'),reason:form.get('reason')})}>
      <label>Website action<select name="action" required><option value="">Choose an action</option>{item.listingDraft&&<option value="publish">Publish reviewed listing</option>}{item.listingPublished&&<option value="restore">Use shared product details</option>}</select></label>
      <label>Owner password<input name="ownerPassword" type="password" autoComplete="current-password" required/></label><ReasonField label="Approval reference or reason"/>
    </MarketForm></details>}
  </div>;
}

function WarehouseForm({endpoint,busy,mutate,warehouse,market,owner,review}:{
  endpoint:string;busy:boolean;mutate:Mutation;warehouse?:Warehouse;market:MarketCode;owner:boolean;review:boolean;
}) {
  const [confirm,setConfirm]=useState(false);
  const [testOnly,setTestOnly]=useState(warehouse?.developmentOnly??review);
  const address=warehouse?.addressDetails;
  return <MarketForm button={warehouse?'Save warehouse':'Add warehouse'} busy={busy} cancel action={form=>mutate(endpoint+'/warehouses','POST',{
    ...(warehouse?{code:warehouse.code}:{}),name:form.get('name'),...(form.get('locationCode')?{locationCode:form.get('locationCode')}:{}),
    addressDetails:{line1:form.get('line1'),line2:form.get('line2'),city:form.get('city'),region:form.get('region'),postalCode:form.get('postalCode')},
    contactName:form.get('contactName'),contactPhone:form.get('contactPhone'),manager:form.get('manager'),stockLocation:form.get('stockLocation'),team:form.get('team'),
    active:form.has('active'),dispatchEnabled:form.has('dispatch'),returnsEnabled:form.has('returns'),developmentOnly:testOnly,
    ...(confirm?{addressConfirmed:true,ownerPassword:form.get('ownerPassword')}:{}),reason:String(form.get('reason')??'').trim()||(warehouse?'Warehouse details updated':'Warehouse added'),
  })}>
    <label>Warehouse name<input name="name" defaultValue={warehouse?.name} maxLength={100} placeholder="Name your team uses for this warehouse" required/></label>
    <p className="final-muted">Country {marketNames[market]}. This physical address is used for courier collection only when you assign it to a delivery service.</p>
    <label>Street address<input name="line1" autoComplete="off" defaultValue={address?.line1} maxLength={120} placeholder="Building number and street" required/></label>
    <label>{market==='GB'?'Town or city':'City or upazila'}<input name="city" defaultValue={address?.city} maxLength={80} required/></label>
    <label>{market==='GB'?'Postcode':'Postal code (optional)'}<input name="postalCode" defaultValue={address?.postalCode} placeholder={market==='GB'?'SW1A 1AA':'Four digits'} inputMode={market==='BD'?'numeric':undefined} maxLength={12} required={market==='GB'}/></label>
    {testOnly&&<p className="market-review-notice">Test warehouse. It cannot send real orders.</p>}
    {!testOnly&&<p>Stock can be received once saved. The owner must approve the address before it can send real orders.</p>}
    <details className="country-wide"><summary>More options</summary>
      <div className="market-field-pairs">
        <label>Address line 2 (optional)<input name="line2" defaultValue={address?.line2} maxLength={120}/></label>
        <label>{market==='GB'?'County (optional)':'District (optional)'}<input name="region" defaultValue={address?.region} maxLength={80}/></label>
        <label>Pickup contact name (optional)<input name="contactName" defaultValue={warehouse?.contactName} maxLength={100}/></label>
        <label>Pickup phone {confirm?'(required for approval)':'(optional)'}<input type="tel" name="contactPhone" defaultValue={warehouse?.contactPhone} required={confirm} placeholder={market==='GB'?'+44 …':'+880 …'} maxLength={30}/></label>
        <label>Warehouse manager<input name="manager" defaultValue={warehouse?.manager} maxLength={100}/></label>
        <label>Shelf or storage area<input name="stockLocation" defaultValue={warehouse?.stockLocation} maxLength={100}/></label>
        <label>Team<input name="team" defaultValue={warehouse?.team} maxLength={100}/></label>
        <label>Location code<input name="locationCode" defaultValue={warehouse?.locationCode} maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9-]*" placeholder="Set automatically if blank"/></label>
      </div>
      <label className="market-checkbox"><input name="active" type="checkbox" defaultChecked={warehouse?.active??true}/> Active warehouse</label>
      <label className="market-checkbox"><input name="dispatch" type="checkbox" defaultChecked={warehouse?.dispatchEnabled??false}/> Can send orders</label>
      <label className="market-checkbox"><input name="returns" type="checkbox" defaultChecked={warehouse?.returnsEnabled??false}/> Can receive returns</label>
      <p className="final-muted">Allowing the team to receive returns does not publish this warehouse as the customer return address.</p>
      {review&&!warehouse&&<label className="market-checkbox"><input type="checkbox" checked={testOnly} onChange={event=>{setTestOnly(event.target.checked);if(event.target.checked)setConfirm(false);}}/> Test warehouse</label>}
      {owner&&!testOnly&&<label className="market-checkbox"><input type="checkbox" checked={confirm} onChange={event=>setConfirm(event.target.checked)}/> Approve this address for sending real orders</label>}
      {confirm&&<OwnerPasswordField label="Your current password"/>}
      <label>Change note (optional)<input name="reason" maxLength={500}/></label>
    </details>
  </MarketForm>;
}

function WarehouseWorkspace({data,owner,canWarehouse,busy,mutate,record,open,canOpen,error}:{
  data:Snapshot;owner:boolean;canWarehouse?:boolean;busy:boolean;mutate:Mutation;record?:MarketRecordFocus;
  open:(page:string,focus:MarketRecordFocus)=>void;canOpen:(page:string)=>boolean;error:string;
}) {
  const [opened,setOpened]=useState(record?.warehouseId??'');
  const [form,setForm]=useState<Warehouse | 'new'>();
  const focused=data.warehouses.find(row=>row.code===opened);
  const warehouseState=(row:Warehouse)=>row.developmentOnly?'Test warehouse':!row.active?'Inactive':row.addressConfirmed?'Address confirmed':'Address needs approval';
  const endpoint='/admin/markets/'+data.code;
  return <>
    <Section title={data.name+' warehouses'}>
      <p>See where stock is kept and which warehouses can send orders or receive returns.</p>
      {canWarehouse&&<div className="country-toolbar"><button type="button" className="adm-button-primary" onClick={()=>setForm('new')}>Add warehouse</button></div>}
      {!data.warehouses.length?<AdminEmptyState title="No warehouses yet" description="Add a warehouse before receiving stock."/>:
        <ul className="country-entry-list">{data.warehouses.map(row=><li key={row.code}>
          <div><strong>{row.name}</strong><small>{warehouseState(row)}</small></div>
          <button type="button" className="adm-button" onClick={()=>setOpened(row.code)} aria-label={'View '+row.name}>View details</button>
        </li>)}</ul>}
    </Section>
    {focused&&!form&&<CountryRecordDrawer title={focused.name} description={data.name+' · '+warehouseState(focused)} close={()=>setOpened('')}>
      <div className="country-detail-stack">
        <section><h3>Address and team</h3><p>{focused.address||'Address details are unavailable for your role.'}</p>
          {focused.team&&<p>{focused.team}</p>}<p>{focused.active&&focused.dispatchEnabled!==false?'Can send orders':'Sending orders is disabled'} · {focused.active&&focused.returnsEnabled!==false?'Can receive returns':'Receiving returns is disabled'}</p>
          {canWarehouse&&!focused.builtIn&&<button type="button" className="adm-button" onClick={()=>setForm(focused)}>Edit warehouse</button>}
          {focused.builtIn&&<p className="stock-form-hint">Built-in stock location. Stock added without choosing a warehouse is kept here and sold on the website.</p>}
        </section>
        {data.stockVisible&&<section><h3>Stock at this warehouse</h3><ul className="country-entry-list">{data.products.flatMap(product=>(product.byWarehouse??[]).filter(location=>location.id===focused.code).map(location=><li key={product._id}>
          <div><strong>{product.name}</strong><small>{location.ready} ready · {location.held} held for orders · {location.onHand} on site</small></div><button type="button" className="adm-button" onClick={()=>open('Inventory',{productId:product._id,warehouseId:focused.code,section:'batches'})}>View batches</button>
        </li>))}</ul><div className="country-row-actions"><button type="button" className="adm-button" onClick={()=>open('Inventory',{warehouseId:focused.code,section:'history'})}>Stock history</button><button type="button" className="adm-button" onClick={()=>open('Inventory',{warehouseId:focused.code,section:'batches'})}>All batches</button></div></section>}
        <section><h3>Delivery services</h3>{data.settings?.deliveryPolicy?.services.filter(service=>service.warehouseId===focused.code).map(service=><p key={service.id}>{service.name} · {service.active?'Active':'Disabled'}</p>)}
          {!data.settings?.deliveryPolicy?.services.some(service=>service.warehouseId===focused.code)&&<p>No assigned delivery services are shown.</p>}
          <div className="country-row-actions"><button type="button" className="adm-button" onClick={()=>open('Shipping',{warehouseId:focused.code})}>Delivery settings</button>
          {canOpen('Orders')&&<button type="button" className="adm-button" onClick={()=>open('Orders',{warehouseId:focused.code})}>Orders at this warehouse</button>}</div>
        </section>
      </div>
    </CountryRecordDrawer>}
    {form&&<CountryRecordDrawer title={form==='new'?'Add warehouse':'Edit warehouse'} description={data.name+' · '+data.currency} busy={busy} close={()=>setForm(undefined)} guardChanges className="final-edit-drawer">
      {error&&<AdminNotice error>{error}</AdminNotice>}
      <WarehouseForm endpoint={endpoint} busy={busy} mutate={async(...args)=>{const saved=await mutate(...args);if(saved)setForm(undefined);return saved;}} warehouse={form==='new'?undefined:form} market={data.code} owner={owner} review={data.testData}/>
    </CountryRecordDrawer>}
  </>;
}

function IngredientDraft({ products, endpoint }: { products: Product[]; endpoint: string }) {
  const [draft, setDraft] = useState<{ text: string; source: string } | null>(null);
  const [product, setProduct] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!product) return;
    const controller = new AbortController();
    void api<{ text: string; source: string }>(endpoint + '/products/' + product + '/ingredients','GET',undefined,{},controller.signal)
      .then(result => { if (!controller.signal.aborted) setDraft(result); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [endpoint,product]);
  return <details><summary>Review private ingredient drafts</summary><div className="market-form market-draft">
    <label>Product<select value={product} onChange={event => { setProduct(event.target.value); setDraft(null); setError(''); }}><option value="">Choose a product</option>
      {products.filter(row => row.inciStatus).map(row => <option value={row._id} key={row._id}>{row.name}</option>)}
    </select></label>
    {error && <AdminNotice error>{error}</AdminNotice>}
    {draft ? <><p><strong>{draft.source} · Awaiting packaging verification</strong></p><p>{draft.text}</p></> : product && !error ? <p role="status">Loading ingredient draft…</p> : null}
  </div></details>;
}
function ReasonField({ label = 'Reason for change' }: { label?: string }) {
  return <ChangeReasonField label={label}/>;
}
function MarketConfiguration({data,view,owner,busy,mutate,error,readiness}:{data:Snapshot;view:string;owner:boolean;busy:boolean;mutate:Mutation;error:string;readiness:()=>void}) {
  const [editor,setEditor]=useState<'draft'|'approve'|'review'>();
  if(view==='Shipping'||view==='Courier management')return <div className="market-workspace">
    <AdminMarketDelivery {...marketDeliveryProps(data,owner,busy,mutate)} area={view==='Shipping'?'services':'couriers'} error={error}/>
  </div>;
  const tax=view==='Taxes & currency';
  const endpoint='/admin/markets/'+data.code;
  const revision=data.settings?.policyRevision??0;
  const draft=data.taxDraft;
  return <div className="market-workspace"><Section title={tax?'Tax treatment':'Local market availability'}>
    <p>{tax?'Record the treatment confirmed by your adviser. Checkout can only use an approved setting.':'Review this country’s readiness for customer orders.'}</p>
    {tax?<><dl className="country-stock-stats">
      <Metric label="Country and currency" value={data.name+' · '+data.currency}/>
      <Metric label="Approval" value={data.taxStatus}/>
      <Metric label="Approved rule" value={data.taxApproval?data.taxApproval.rateBasisPoints/100+'% included in prices':'Pending adviser confirmation'}/>
      <Metric label="Used at checkout" value={data.taxInCheckout?'Yes':'No'}/>
    </dl>
      {data.taxApproval&&<p>Approval {data.taxApproval.reference} · {date(data.taxApproval.approvedAt)}</p>}
      <div className="country-row-actions">{owner&&<button className="adm-button-primary" type="button" onClick={()=>setEditor('draft')}>Edit tax draft</button>}
        {owner&&data.code==='GB'&&draft.treatment==='inclusive'&&draft.rateBasisPoints!==null&&<button className="adm-button" type="button" onClick={()=>setEditor('approve')}>Record tax approval</button>}</div>
      {draft.treatment!=='unconfirmed'&&<p>Saved draft · {draft.treatment==='inclusive'?'Tax inclusive':'Tax exclusive'}{draft.rateBasisPoints!==null?' · '+draft.rateBasisPoints/100+'%':''}</p>}
    </>:<>
      <dl className="country-stock-stats"><Metric label="Country" value={data.name}/><Metric label="Checkout currency" value={data.currency}/>
        <Metric label="Approved dispatch locations" value={data.warehouses.filter(row=>row.active&&row.dispatchEnabled!==false&&row.addressConfirmed&&!row.developmentOnly).length}/>
        <Metric label="Enabled delivery services" value={data.settings?.deliveryPolicy?.services.filter(row=>row.active).length??0}/></dl>
      <div className="settings-actions"><button type="button" className="adm-button-primary" onClick={readiness}>Review launch readiness</button>
      {owner&&data.testData&&<button className="adm-button" type="button" onClick={()=>setEditor('review')}>Manage test checkout</button>}</div></>}
    {editor&&<CountryRecordDrawer title={editor==='draft'?'Edit tax draft':editor==='approve'?'Record tax approval':'Test checkout'} description={data.name+' · '+data.currency} close={()=>setEditor(undefined)} busy={busy} guardChanges className="final-edit-drawer">
      {error&&<AdminNotice error>{error}</AdminNotice>}
      <MarketForm button={editor==='approve'?'Confirm approval':'Save changes'} busy={busy} cancel action={async form=>{
        const saved=editor==='approve'?await mutate(endpoint+'/tax/approve','POST',{policyRevision:revision,reference:form.get('reference'),ownerPassword:form.get('ownerPassword')}):
          await mutate(endpoint+'/settings'+(editor==='draft'?'/draft':''),'PATCH',{ownerPassword:form.get('ownerPassword')||undefined,sandbox:editor==='review'?form.has('sandbox'):data.settings?.sandbox===true,
            reason:form.get('reason')||'Saved tax draft for adviser review',policyRevision:revision,...(editor==='draft'?{taxDraft:{rateBasisPoints:form.get('taxRate')===''?null:Math.round(Number(form.get('taxRate'))*100),treatment:form.get('taxTreatment'),notes:form.get('taxNotes')}}:{})});
        if(saved)setEditor(undefined);
        return saved;
      }}>
        {editor==='draft'?<><label>Draft tax rate (%)<input name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={draft.rateBasisPoints===null?'':draft.rateBasisPoints/100}/></label>
          <label>Draft price treatment<select name="taxTreatment" defaultValue={draft.treatment}><option value="unconfirmed">Awaiting advice</option><option value="inclusive">Tax inclusive</option><option value="exclusive">Tax exclusive</option></select></label>
          <label>Adviser notes<textarea name="taxNotes" rows={2} maxLength={1000} defaultValue={draft.notes}/></label></>:
          editor==='approve'?<><p>Approve {(draft.rateBasisPoints??0)/100}% tax included in future UK checkout prices. Only proceed after adviser confirmation.</p><ChangeReasonField label="Adviser approval reference" name="reference" maxLength={150}/></>:
          <label className="market-checkbox"><input name="sandbox" type="checkbox" defaultChecked={data.settings?.sandbox===true}/> Enable test checkout</label>}
        {editor==='review'&&<ReasonField/>}{editor!=='draft'&&<OwnerPasswordField/>}
      </MarketForm>
    </CountryRecordDrawer>}
  </Section></div>;
}
function marketDeliveryProps(data: Snapshot, owner: boolean, busy: boolean, mutate: Mutation) {
  return { market: data.code, currency: data.currency, owner, busy, warehouses: data.warehouses, policy: data.settings?.deliveryPolicy,
    sandbox: data.settings?.sandbox === true, reviewWorkspace:data.testData,revision: data.settings?.policyRevision ?? 0,
    save: (payload: object,draftOnly?:boolean) => mutate('/admin/markets/' + data.code + '/settings'+(draftOnly?'/draft':''), 'PATCH', payload) };
}
function MarketPayments({ data, openCOD }: {data:Snapshot;openCOD:()=>void}) {
  if(data.code==='BD')return <div className="market-workspace">
    <Section title="Online Payment Provider Not Configured">
      <p>Bangladesh online payments require an approved local merchant arrangement. Orders in this market use BDT.</p>
    </Section>
    <Section title="Cash on delivery">
      <p>Review the courier, delivery areas and collection rules for cash payments.</p>
      <button type="button" className="adm-button-primary" onClick={openCOD}>Open cash on delivery setup</button>
    </Section>
  </div>;
  const methods=data.requested.filter(method=>method!=='Bank transfer'&&method!=='Cash on delivery');
  return <div className="market-workspace"><Section title="Other payment methods">
      <p>UK card payments are managed in Stripe setup.</p>
      <p>Currency · {data.currency}</p>
      <ul className="market-payment-grid">{methods.map(method => <li key={method}><ShoppingBag size={16}/><div><strong>{method}</strong><p>Awaiting merchant approval</p><p>Requires a verified provider and merchant account.</p></div></li>)}</ul>
      <p>{data.testData&&data.sandboxConfigured?'Sandbox checkout is available for eligible orders. ':''}Payments awaiting launch approval are unavailable to customers.</p>
    </Section>
  </div>;
}
