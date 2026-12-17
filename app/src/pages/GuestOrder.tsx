import { useEffect, useState, type FormEvent } from 'react';
import { Link,useSearchParams } from 'react-router';
import OrderRequest, { type GuestOrderCredentials, type OrderRequestSummary } from '@/components/OrderRequest';
import CustomerOrderDetails, {type CustomerOrder} from '@/components/CustomerOrderDetails';
import BankTransferReport from '@/components/BankTransferReport';
import {rememberGuestOrder,rememberedGuestCode,type CustomerBankTransfer} from '@/lib/checkout';
import { api } from '@/lib/api';
import { useEditorialMetadata } from '@/lib/useEditorialMetadata';
import './CustomerPages.css';
import './CustomerAccount.css';
import './Checkout.css';

type GuestRecord = CustomerOrder & {
  lines:{productId:string;name:string;qty:number}[]; requests:OrderRequestSummary[];
  bankTransfer?:CustomerBankTransfer;
};

export default function GuestOrder() {
  useEditorialMetadata('Track your order', true);
  const [params]=useSearchParams();
  const [access,setAccess]=useState<{credentials:GuestOrderCredentials;order:GuestRecord}>();
  const [message,setMessage]=useState('');
  const [pending,setPending]=useState(false);
  const load=(credentials:GuestOrderCredentials)=>api<GuestRecord>('/guest-orders/access','POST',credentials);
  const linkedReference=(params.get('reference')??'').trim().slice(0,100);
  async function open(credentials:GuestOrderCredentials) {
    setPending(true);setMessage('');
    try {
      const order=await load(credentials);
      rememberGuestOrder(credentials.reference,credentials.accessCode);
      setAccess({credentials,order});
    }
    catch {setMessage('We could not find that order. Check the order number and the private access code from your order confirmation, then try again.');}
    finally {setPending(false);}
  }
  useEffect(()=>{
    // Coming straight from checkout in the same tab: open the order without asking for the code again.
    const code=linkedReference&&rememberedGuestCode(linkedReference);
    if(code)void open({reference:linkedReference,accessCode:code});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[linkedReference]);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending)return;
    const form=new FormData(event.currentTarget);
    await open({reference:String(form.get('reference')).trim().toUpperCase(),accessCode:String(form.get('trackingCode')).replace(/\s/g,'')});
  }
  const order=access?.order;
  return <div className="customer-page checkout-experience">
    <section className="customer-unavailable customer-shell">
      <p className="customer-kicker">Customer Care</p>
      <h1>Track your order.</h1>
      <p>Use the reference and private access code from your guest order confirmation. Orders placed through an account are available in <Link className="customer-text-link" to="/account">Your account</Link>.</p>
      {message&&<p className={access?'guest-track-status':'guest-track-error'} role={access?'status':'alert'}>{message}</p>}
      {pending&&!access&&linkedReference&&rememberedGuestCode(linkedReference)&&<p role="status">Opening your order…</p>}
      {access&&order ? <div className="checkout-panel">
        <h2>{order.reference}</h2>
        {order.sandbox&&<p>Test order · No live delivery or payment.</p>}
        <CustomerOrderDetails order={order}/>
        {order.bankTransfer&&<BankTransferReport key={order.reference} reference={order.reference} transfer={order.bankTransfer} accessCode={access.credentials.accessCode}/>}
        <OrderRequest key={order.reference} order={order} guest={access.credentials} onSaved={notice=>{
          setMessage(notice);
          void load(access.credentials).then(updated=>setAccess(current=>current?.order.reference===order.reference?{...current,order:updated}:current)).catch(()=>{});
        }}/>
        <button className="customer-text-link" type="button" disabled={pending} onClick={async()=>{
          setPending(true);setMessage('');
          try {setAccess({...access,order:await load(access.credentials)});}
          catch(error){setMessage((error as Error).message);}
          finally{setPending(false);}
        }}>{pending?'Checking…':'Refresh order updates'}</button>
        <button className="customer-text-link" type="button" onClick={()=>{setAccess(undefined);setMessage('');}}>Look up another order</button>
      </div> : <form className="checkout-panel guest-track-form" onSubmit={submit} aria-busy={pending} autoComplete="off">
        <div className="checkout-fields">
          <div><label htmlFor="guest-reference">Order number</label>
            <input id="guest-reference" name="reference" defaultValue={linkedReference} required maxLength={100} autoComplete="off" spellCheck={false}/>
            <small>Shown on your confirmation page and in your order email.</small></div>
          <div><label htmlFor="guest-code">Private access code</label>
            <input id="guest-code" name="trackingCode" type="text" required maxLength={80} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              data-1p-ignore data-lpignore="true" data-form-type="other" placeholder="Paste the code from your confirmation"/>
            <small>A long private code, different from your order number. It keeps your order details private.</small></div>
        </div>
        <button className="customer-button" type="submit" disabled={pending}>{pending?'Checking…':'Find order'}</button>
      </form>}
      <Link className="customer-text-link" to="/contact">Need help with your confirmation?</Link>
    </section>
  </div>;
}
