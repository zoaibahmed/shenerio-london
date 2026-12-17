import {useState,type FormEvent} from 'react';
import {api} from '@/lib/api';
import type {CustomerBankTransfer} from '@/lib/checkout';
import {Feedback} from '@/components/Feedback';

const statuses:Record<string,string>={
  awaiting:'Awaiting test transfer',reported:'Transfer reported. Finance will check the receipt.',
  mismatch:'Finance is checking the amount.',late:'Finance is reviewing a payment after the order closed.',
  confirmed:'Test transfer confirmed',expired:'The payment window has expired.',cancelled:'This order is cancelled.',
};
export default function BankTransferReport({reference,transfer,accessCode}:{reference:string;transfer:CustomerBankTransfer;accessCode?:string}){
  const [submitted,setSubmitted]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const state=submitted?'reported':transfer.state;
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;
    const form=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try{
      await api(accessCode?'/guest-orders/bank-transfer/report':'/orders/bank-transfer/report','POST',{
        orderReference:reference,bankReference:form.get('bankReference'),...(accessCode?{accessCode}:{}),
      });
      setSubmitted(true);
    }catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  return <section className="checkout-panel" aria-label="Test bank transfer">
    <strong role="status">{statuses[state]??'Bank transfer under review'}</strong>
    {transfer.instructions&&state==='awaiting'&&<>
      <p style={{whiteSpace:'pre-wrap'}}>{transfer.instructions}</p>
      <p>This is a test order. Do not send real money.</p>
      {transfer.holdExpiresAt&&<p>Test stock hold ends {new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'}).format(new Date(transfer.holdExpiresAt))} UK time.</p>}
      <form className="checkout-fields" onSubmit={send}>
        <label>Test transfer reference<input name="bankReference" maxLength={100} required/></label>
        <button type="submit" className="account-primary" disabled={busy}>{busy?'Reporting…':'Report test transfer'}</button>
      </form>
    </>}
    {error&&<Feedback tone="error" title="Transfer report">{error}</Feedback>}
  </section>;
}
