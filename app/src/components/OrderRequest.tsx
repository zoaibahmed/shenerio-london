import { useState } from 'react';
import { api } from '@/lib/api';

export type OrderRequestSummary = { _id:string; type:'return'|'cancel'; productName?:string; quantity?:number; status:string };
type RequestOrder = { _id?:string; status:string; lines?:{productId:string;name:string;qty:number}[]; requests?:OrderRequestSummary[] };
export type GuestOrderCredentials = { reference:string; accessCode:string };

const statusLabel: Record<string,string> = {
  requested:'Awaiting review', authorised:'Authorised', received:'Received', inspected:'Inspected',
  declined:'Declined', closed:'Closed', refund_approved:'Refund approved',
  sandbox_refund_recorded:'Sandbox refund recorded', settled:'Refunded',
};

export default function OrderRequest({ order, guest, onSaved }: {order:RequestOrder; guest?:GuestOrderCredentials; onSaved:(message:string)=>void}) {
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState('');
  const [product,setProduct]=useState(order.lines?.[0]?.productId||'');
  const item=order.lines?.find(line=>line.productId===product);
  const cancelling=['pending','processing'].includes(order.status);
  const returning=['dispatched','delivered','fulfilled'].includes(order.status) && Boolean(item);
  const cancellationExists=order.requests?.some(request=>request.type==='cancel' && request.status!=='declined');
  const type=cancelling&&!cancellationExists?'cancel':returning?'return':null;
  return <div className="account-order-request">
    {Boolean(order.requests?.length) && <ul aria-label="Order request history">{order.requests?.map(request=>
      <li key={request._id}>{request.type==='cancel'?'Cancellation':request.productName || 'Return'} · {statusLabel[request.status] || request.status.replaceAll('_',' ')}</li>
    )}</ul>}
    {sent ? <p role="status" className="order-request-sent">Request sent. Customer Care will review it, and you can follow its progress here.</p> : type && <details>
      <summary>{type==='cancel'?'Request cancellation':'Request a return'}</summary>
      <form onSubmit={async event=>{
        event.preventDefault();
        if(busy)return;
        const data=new FormData(event.currentTarget);
        setBusy(true);setError('');
        const request={type,productId:type==='return'?product:'',quantity:type==='return'?Number(data.get('quantity')):0,reason:String(data.get('reason')||'')};
        try {
          if(guest) await api('/guest-orders/requests','POST',{...guest,request});
          else await api('/orders/'+order._id+'/returns','POST',request);
          setSent(true);onSaved('Your request is ready for Customer Care to review.');
        } catch(error) { setError((error as Error).message); }
        finally { setBusy(false); }
      }}>
        {error&&<p role="alert">{error}</p>}
        {type==='return'&&<>
          <label>Item<select value={product} onChange={event=>setProduct(event.target.value)}>{order.lines?.map(line=><option key={line.productId} value={line.productId}>{line.name}</option>)}</select></label>
          <label>Quantity<input name="quantity" type="number" min={1} max={item?.qty} defaultValue={1} required/></label>
        </>}
        <label>Reason (optional)<textarea name="reason" maxLength={500} rows={2}/></label>
        <button type="submit" disabled={busy} className="order-request-submit">{busy?'Sending…':type==='cancel'?'Send cancellation request':'Send return request'}</button>
      </form>
    </details>}
  </div>;
}
