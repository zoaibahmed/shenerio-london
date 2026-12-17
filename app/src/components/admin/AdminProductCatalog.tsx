import { useEffect, useState } from 'react';
import { Package, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { recordDate } from '@/lib/adminRecords';
import type { MarketCode } from '@/lib/adminMarkets';
import type { EditableProduct } from '@/pages/AdminProductEditor';
import { AdminEmptyState, AdminNotice, AdminPagination, AdminSkeleton, StatusBadge } from './AdminUI';
import CountryRecordDrawer from './CountryRecordDrawer';

type Movement={_id?:string;delta:number;reason?:string;createdAt:string;actorName?:string};
type Props={
  inventory:boolean;products:EditableProduct[];total:number;page:number;loading:boolean;
  query:string;sort:string;status:string;onQuery:(value:string)=>void;onSort:(value:string)=>void;
  onStatus:(value:string)=>void;onPage:(value:number)=>void;onAdd:()=>void;onEdit:(product:EditableProduct)=>void;
  onCountry?:(productId:string,code:MarketCode)=>void;
};

export default function AdminProductCatalog(props:Props) {
  const [history,setHistory]=useState<EditableProduct>();
  const filtered=Boolean(props.query||props.status);
  return <section className="market-card country-shared" aria-label={props.inventory?'Older stock records':'Shared product list'}>
    <p>{props.inventory?'These are older stock records. Choose the United Kingdom or Bangladesh to check or change stock used by checkout.':'Edit the product name, description, photographs and website status here. Open a country to edit its price or check stock.'}</p>
    <div className="country-toolbar">
      <div className="country-filters">
        <label>Find products<input aria-label="Search products" value={props.query} placeholder="Product name or product code" onChange={event=>props.onQuery(event.target.value)}/></label>
        <label>Website status<select value={props.status} onChange={event=>props.onStatus(event.target.value)}><option value="">All products</option><option value="published">On the website</option><option value="draft">Private draft</option><option value="archived">Hidden</option></select></label>
        <label>Sort<select value={props.sort} onChange={event=>props.onSort(event.target.value)}><option value="name">Product name</option><option value="newest">Newest first</option></select></label>
      </div>
      {!props.inventory&&<button type="button" className="adm-button-primary" onClick={props.onAdd}><Plus size={16}/>Add product</button>}
    </div>
    {props.loading?<AdminSkeleton label="Loading products"/>:!props.products.length?<AdminEmptyState icon={Package} title={filtered?'No products match':'No products yet'} description={filtered?'Try a different product name or website status.':'Add a product to enter the details shared by both countries.'}/>:<div className="country-products">
      <div className="country-products-heading" aria-hidden="true"><span>Product</span><span>{props.inventory?'Older stock count':'Website status'}</span><span>Country details</span><span>Action</span></div>
      <ul>{props.products.map(product=><li key={product._id}>
        <div className="country-product-name">{product.image&&<img src={product.image} alt="" width={40} height={48}/>}<div><strong>{product.name}</strong><small>{product.sku}</small></div></div>
        <div className="country-product-value"><small>{props.inventory?'Older stock count':'Website status'}</small>{props.inventory?<strong>{product.stock}</strong>:<StatusBadge value={product.status}/>}</div>
        <div className="country-row-actions">{props.onCountry&&<><button className="adm-button" type="button" onClick={()=>props.onCountry?.(product._id,'GB')}>United Kingdom</button><button className="adm-button" type="button" onClick={()=>props.onCountry?.(product._id,'BD')}>Bangladesh</button></>}</div>
        {props.inventory?<button className="adm-button" type="button" onClick={()=>setHistory(product)}>View older changes</button>:<button type="button" className="adm-button" onClick={()=>props.onEdit(product)}>Edit details</button>}
      </li>)}</ul>
    </div>}
    <AdminPagination page={props.page} total={props.total} onPage={props.onPage}/>
    {history&&<CountryRecordDrawer title="Older stock changes" description={history.name} close={()=>setHistory(undefined)}><LegacyStockHistory productId={history._id}/></CountryRecordDrawer>}
  </section>;
}

function LegacyStockHistory({productId}:{productId:string}) {
  const [rows,setRows]=useState<Movement[]>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const request=new AbortController();
    void api<Movement[]>('/admin/inventory-history/'+productId,'GET',undefined,{},request.signal)
      .then(data=>{if(!request.signal.aborted)setRows(data);})
      .catch(error=>{if(!request.signal.aborted)setError(error.message);});
    return ()=>request.abort();
  },[productId]);
  if(error)return <AdminNotice error>{error}</AdminNotice>;
  if(!rows)return <AdminSkeleton label="Loading older stock changes"/>;
  if(!rows.length)return <AdminEmptyState title="No older stock changes" description="Check the country warehouse for current stock history."/>;
  return <ul className="country-entry-list">{rows.map((row,index)=><li key={row._id??index}><div><strong>{row.delta>0?'+':''}{row.delta} units · {recordDate(row.createdAt,true)}</strong><small>{row.reason}{row.actorName?' · '+row.actorName:''}</small></div></li>)}</ul>;
}
