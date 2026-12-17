import {useEffect,useState,type FormEvent} from 'react';
import {Close} from '@radix-ui/react-dialog';
import {AdminNotice,AdminSkeleton} from '@/components/admin/AdminUI';
import Drawer from '@/components/admin/CountryRecordDrawer';
import {OwnerPasswordField} from '@/components/admin/OwnerConfirmationFields';
import {hasRecentVerification} from '@/lib/recentVerification';
import {api} from '@/lib/api';

type BankDraft={holder:string;bankName:string;accountEnding:string;sortCodeSaved:boolean;reference:string;deadlineHours:number|null;updatedAt:string};
type Setup={saved:boolean;sandboxEnabled:boolean;holdHours?:number;approvedAt?:string;testAvailable:boolean;liveAvailable:boolean;draft:BankDraft|null};
const endpoint='/admin/markets/GB/bank-transfer';

export default function AdminBankTransfer(){
  const [data,setData]=useState<Setup>(),[open,setOpen]=useState<'draft'|'test'>(),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[needsPassword,setNeedsPassword]=useState(true);
  useEffect(()=>{
    const request=new AbortController();
    void api<Setup>(endpoint,'GET',undefined,{},request.signal).then(value=>{if(!request.signal.aborted)setData(value);})
      .catch(failure=>{if(!request.signal.aborted)setError(failure.message);});
    return()=>request.abort();
  },[]);
  function show(mode:'draft'|'test'){
    setError('');setNotice('');setNeedsPassword(mode==='test'||!hasRecentVerification());setOpen(mode);
  }
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const form=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try{
      setData(open==='test'?await api<Setup>(endpoint,'POST',{
        instructions:form.get('instructions'),holdHours:Number(form.get('holdHours')),enabled:form.has('enabled'),password:form.get('password'),
      }):await api<Setup>(endpoint+'/draft','POST',{
        holder:form.get('holder'),bankName:form.get('bankName'),account:form.get('account'),sortCode:form.get('sortCode'),
        reference:form.get('reference'),deadlineHours:form.get('deadline')?Number(form.get('deadline')):null,password:form.get('password')||undefined,
        updatedAt:data?.draft?.updatedAt??null,
      }));
      setNotice(open==='test'?'Rehearsal setup saved.':'Private bank details saved. Customer checkout is closed for bank transfer.');
      setOpen(undefined);
    }catch(failure){
      const problem=failure as Error&{code?:string};
      setError(problem.code==='STEP_UP_REQUIRED'?'Your verification expired. Enter your current password.':problem.message);
      if(problem.code==='STEP_UP_REQUIRED')setNeedsPassword(true);
    }finally{setBusy(false);}
  }
  const draft=data?.draft;
  return <section className="market-card settings-detail">
    <header className="settings-detail-header"><div><h2>UK bank transfer</h2>
      <p>Record the business account and instructions for GBP payments. Finance must confirm cleared funds before a transfer order is paid.</p>
      {data&&<span className="settings-status">{draft?'Private draft saved · Disabled':'Bank details needed · Disabled'}</span>}
    </div>{data&&<button type="button" className="adm-button-primary" onClick={()=>show('draft')}>{draft?'Edit bank details':'Add bank details'}</button>}</header>
    {error&&!open&&<AdminNotice error>{error}</AdminNotice>}
    {notice&&<AdminNotice>{notice}</AdminNotice>}
    {!data&&!error&&<AdminSkeleton label="Loading bank transfer setup"/>}
    {draft&&<dl className="settings-facts">
      <div><dt>Account holder</dt><dd>{draft.holder}</dd></div>
      <div><dt>Bank</dt><dd>{draft.bankName}</dd></div>
      <div><dt>Account number</dt><dd>Ending {draft.accountEnding}</dd></div>
      <div><dt>Sort code</dt><dd>{draft.sortCodeSaved?'Saved · Hidden':'Not provided'}</dd></div>
      <div><dt>Payment reference</dt><dd>{draft.reference||'Not provided'}</dd></div>
      <div><dt>Payment deadline</dt><dd>{draft.deadlineHours===null?'Awaiting approval':draft.deadlineHours+' hours'}</dd></div>
    </dl>}
    <p className="settings-next">Customer-facing instructions require approval and a verified live funds process before they can be published.</p>
    {data?.testAvailable&&<details><summary>Isolated bank-transfer rehearsal</summary>
      <p>{data.sandboxEnabled?'Available in the test checkout':data.saved?'Test instructions saved · Disabled':'No test instructions saved'}</p>
      <button type="button" className="adm-button" onClick={()=>show('test')}>{data.saved?'Edit rehearsal':'Set up rehearsal'}</button>
    </details>}
    {open&&<Drawer title={open==='test'?'UK test bank transfer':draft?'Edit bank details':'Add bank details'}
      description={open==='test'?'Test orders only':'United Kingdom · GBP · Private draft'} close={()=>{setOpen(undefined);setError('');}} busy={busy} guardChanges className="final-edit-drawer settings-drawer">
      {error&&<AdminNotice error>{error}</AdminNotice>}
      <form className="market-form" autoComplete="off" onSubmit={save}>
        {open==='test'?<>
          <label>Test instructions <small>Required</small><textarea name="instructions" maxLength={1000} required/></label>
          <label>Stock hold in hours <small>Required</small><input name="holdHours" type="number" min={1} max={168} defaultValue={data?.holdHours} required/></label>
          <label className="settings-option"><input type="checkbox" name="enabled" defaultChecked={data?.sandboxEnabled}/> Enable in isolated checkout</label>
        </>:<>
          <label>Account holder <small>Required</small><input name="holder" maxLength={120} defaultValue={draft?.holder} placeholder="Registered account holder" required/></label>
          <label>Bank name <small>Required</small><input name="bankName" maxLength={120} defaultValue={draft?.bankName} placeholder="Name of the bank" required/></label>
          <label>UK account number <small>{draft?'Optional unless bank details change':'Required'}</small><input name="account" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required={!draft} placeholder={draft?'Saved account ending '+draft.accountEnding:'8 digits'}/></label>
          <label>UK sort code <small>{draft?'Optional unless bank details change':'Required'}</small><input name="sortCode" inputMode="numeric" maxLength={8} required={!draft} placeholder="6 digits, with or without hyphens"/></label>
          <label>Payment reference instructions <small>Optional</small><textarea name="reference" maxLength={500} rows={2} defaultValue={draft?.reference} placeholder="Tell customers which reference to include"/></label>
          <label>Approved payment deadline in hours <small>Optional</small><input name="deadline" type="number" min={1} max={168} defaultValue={draft?.deadlineHours??''}/></label>
        </>}
        {needsPassword&&<OwnerPasswordField name="password" label="Your current password"/>}
        <div className="settings-actions"><Close type="button" className="adm-button">Cancel</Close>
          <button className="adm-button-primary" disabled={busy}>{busy?'Saving…':open==='test'?'Save rehearsal':'Save private draft'}</button></div>
      </form>
    </Drawer>}
  </section>;
}

