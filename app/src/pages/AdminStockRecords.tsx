import { useEffect, useState } from 'react';
import { AdminEmptyState, AdminNotice, AdminPagination, AdminSkeleton } from '@/components/admin/AdminUI';
import { api } from '@/lib/api';
import type { MarketRecordFocus } from '@/lib/adminMarkets';

type Page<T>={items:T[];total:number;limit?:number;unfilteredTotal?:number;types?:string[]};
export type StockLot={_id:string; productId:string;warehouseId:string;batch:string;expiresOn?:string;expiresAt:string;verified:number;reserved:number;quarantined:number;damaged:number;returnInspected?:boolean};
type Movement={_id:string;sku:string;productId:string;warehouseId:string;batch:string;type:string;quantity:number;reason:string;createdAt:string;orderId?:string;returnId?:string};
type Locations={code:string;name:string;active:boolean}[];
type OpenRecord=(page:string,focus:MarketRecordFocus)=>void;
const movements:Record<string,string>={received:'Stock received',reserved:'Held for an order',reservation_released:'Released from an order',dispatched:'Sent with an order',return_quarantined:'Return held for inspection',return_verified:'Returned to stock',return_released_from_quarantine:'Return released from hold',return_damaged:'Returned items recorded as damaged',quarantine:'Placed on hold',release:'Released for sale',damage:'Marked damaged'};
const movementName=(type:string)=>movements[type]??type.replaceAll('_',' ');
const formatDate=(date:string)=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date));

function useStockRecords<T>(endpoint:string,params:URLSearchParams) {
  const url=endpoint+'?'+params;
  const [response,setResponse]=useState<{url:string;data?:Page<T>;error?:string}>();
  const [retry,reload]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();
    void api<Page<T>>(url,'GET',undefined,{},abort.signal).then(data=>{
      if(!abort.signal.aborted)setResponse({url,data});
    }).catch(error=>{if(!abort.signal.aborted)setResponse({url,error:error.message});});
    return ()=>abort.abort();
  },[url,retry]);
  const current=response?.url===url?response:undefined;
  return {...current,reload:()=>{setResponse(undefined);reload(n=>n+1);}};
}

export function BatchRecords({endpoint,focus,warehouses,open,canWarehouse,adjust}:{
  endpoint:string;focus:MarketRecordFocus;warehouses:Locations;open:OpenRecord;canWarehouse:boolean;adjust?:(lot:StockLot)=>void;
}) {
  const [page,setPage]=useState(1);
  const [specific,setSpecific]=useState(Boolean(focus.lotId||focus.batch));
  const query=new URLSearchParams({productId:focus.productId??'',warehouseId:focus.warehouseId??'',lotId:specific?focus.lotId??'':'',batch:specific?focus.batch??'':'',page:String(page)});
  const {data,error,reload}=useStockRecords<StockLot>(endpoint+'/stock-batches',query);
  return <section className="country-records" aria-label="Batches and expiry">
    <h3>Batches and expiry</h3>
    {specific&&<button className="adm-button" onClick={()=>{setPage(1);setSpecific(false);}}>See all matching batches</button>}
    {error?<AdminNotice error>{error} <button type="button" onClick={reload}>Try again</button></AdminNotice>:!data?<AdminSkeleton label="Loading batches"/>:!data.items.length?
      <AdminEmptyState title="No matching batches" description="Stock appears here once a receipt is recorded."/>:
      <ul className="country-entry-list">{data.items.map(lot=>{
        const heldReturn=lot.batch.startsWith('return-');
        return <li key={lot._id}>
          <div><strong>{heldReturn?'Returned stock':lot.batch}</strong><small>{warehouses.find(w=>w.code===lot.warehouseId)?.name??lot.warehouseId}{!heldReturn&&lot.expiresOn&&' · Expires '+formatDate(lot.expiresOn)}</small></div>
          <div><strong>{lot.verified} checked · {lot.reserved} held for orders</strong><small>{lot.quarantined} on hold · {lot.damaged??0} damaged</small></div>
          <div className="country-row-actions">
            <button type="button" className="adm-button" onClick={()=>open('Inventory',{productId:lot.productId,warehouseId:lot.warehouseId,batch:lot.batch,section:'history'})}>Stock history</button>
            {canWarehouse&&<button type="button" className="adm-text-button" onClick={()=>open('Warehouses',{warehouseId:lot.warehouseId})}>Warehouse</button>}
            {adjust&&(!heldReturn||lot.returnInspected)&&<button type="button" className="adm-button" onClick={()=>adjust(lot)}>{heldReturn?'Review held return':'Adjust stock'}</button>}
          </div>
        </li>;
      })}</ul>}
    {data&&<AdminPagination page={page} total={data.total} limit={25} onPage={setPage}/>}
  </section>;
}

type HistoryFilters={query:string;type:string;warehouse:string;page:number};
export function StockHistory({endpoint,focus,warehouses,open,canOpen}:{
  endpoint:string;focus:MarketRecordFocus;warehouses:Locations;open:OpenRecord;canOpen:(page:string)=>boolean;
}) {
  const cacheKey='shenerio-stock-history:'+endpoint+':'+JSON.stringify(focus);
  const [filters,setFilters]=useState<HistoryFilters>(()=>{
    const saved=sessionStorage.getItem(cacheKey);
    return saved ? JSON.parse(saved) as HistoryFilters : {query:'',type:'',warehouse:focus.warehouseId??'',page:1};
  });
  function update(values:Partial<HistoryFilters>) {
    const next={...filters,page:1,...values};
    setFilters(next);
    sessionStorage.setItem(cacheKey,JSON.stringify(next));
  }
  const {data,error,reload}=useStockRecords<Movement>(endpoint+'/inventory-history',new URLSearchParams({
    q:filters.query,type:filters.type,warehouseId:filters.warehouse,productId:focus.productId??'',batch:focus.batch??'',
    orderId:focus.orderId??'',returnId:focus.returnId??'',page:String(filters.page),
  }));
  return <section className="country-records" aria-labelledby="country-stock-history">
    <h3 id="country-stock-history">Stock history</h3>
    <div className="country-filters">
      <label>Search stock history<input value={filters.query} placeholder="Product code, batch or reason" onChange={e=>update({query:e.target.value})}/></label>
      <label>Warehouse<select value={filters.warehouse} onChange={e=>update({warehouse:e.target.value})}><option value="">All warehouses</option>{warehouses.map(w=><option key={w.code} value={w.code}>{w.name}</option>)}</select></label>
      <label>What changed<select value={filters.type} onChange={e=>update({type:e.target.value})}><option value="">All changes</option>{[...new Set([...(data?.types??Object.keys(movements)),...(filters.type?[filters.type]:[])])].map(type=><option key={type} value={type}>{movementName(type)}</option>)}</select></label>
    </div>
    {error?<AdminNotice error>{error} <button type="button" onClick={reload}>Try again</button></AdminNotice>:!data?<AdminSkeleton label="Loading stock history"/>:<>
      <p role="status">{data.total} matching {data.total===1?'record':'records'} of {data.unfilteredTotal??data.total}</p>
      {data.items.length?<ul className="country-entry-list">{data.items.map(row=><li key={row._id}>
        <div><strong>{movementName(row.type)} · {row.quantity} units</strong><small>{row.sku} · {row.batch} · {formatDate(row.createdAt)}</small><p>{row.reason}</p></div>
        <div className="country-row-actions">
          {row.orderId&&canOpen('Orders')&&<button type="button" className="adm-button" onClick={()=>open('Orders',{orderId:row.orderId})}>Open order</button>}
          {row.orderId&&row.type==='dispatched'&&canOpen('Shipments & tracking')&&<button type="button" className="adm-text-button" onClick={()=>open('Shipments & tracking',{orderId:row.orderId})}>Track delivery</button>}
          {row.returnId&&canOpen('Returns & refunds')&&<button type="button" className="adm-button" onClick={()=>open('Returns & refunds',{returnId:row.returnId})}>Open return</button>}
          {canOpen('Products')&&<button type="button" className="adm-text-button" onClick={()=>open('Products',{productId:row.productId,section:'product'})}>Product</button>}
          <button type="button" className="adm-text-button" onClick={()=>open('Inventory',{productId:row.productId,warehouseId:row.warehouseId,batch:row.batch,section:'batches'})}>Batch</button>
        </div>
      </li>)}</ul>:<AdminEmptyState title="No stock changes match" description="Try a different batch, warehouse or search."/>}
      <AdminPagination page={filters.page} total={data.total} limit={data.limit} onPage={page=>update({page})}/>
    </>}
  </section>;
}
