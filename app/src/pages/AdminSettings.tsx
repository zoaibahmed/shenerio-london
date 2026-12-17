import { ArrowRight, LockKeyhole } from 'lucide-react';
import { Close } from '@radix-ui/react-dialog';
import { useEffect, useState, type FormEvent } from 'react';
import { AdminNotice, AdminSkeleton } from '@/components/admin/AdminUI';
import Drawer from '@/components/admin/CountryRecordDrawer';
import { ChangeReasonField } from '@/components/admin/OwnerConfirmationFields';
import { SensitiveAccess } from '@/components/admin/SensitiveAccess';
import { api } from '@/lib/api';
import { recordDate } from '@/lib/adminRecords';
import type { MarketCode } from '@/lib/adminMarkets';
import { settingsGroups } from '@/lib/settingsNavigation';
import './AdminSettings.css';

type Values = Record<string, string | boolean | string[]>;
type Setup = { value: Values; revision: number; updatedAt?: string; mailConfigured?: boolean; configuredSender?: string; senderMatches?: boolean; domainVerified?: boolean; deliveryAcceptedAt?: string };
type Publication = { body: string; publishedAt: string; revision: number; approval: string };
type Policy = { published: Publication | null; history: Publication[] };
type Field = { name: string; label: string; type?: 'checkbox' | 'textarea' | 'email' | 'url' | 'tel'; placeholder?: string; hint?: string; max?: number };
const path = '/admin/store-operations/setup/';
const panelData = {
  company: { description: 'Registered company information and the public website used for merchant setup.', action: 'Edit business details', secure: true, fields: [
    { name:'address', label:'Registered office address', type:'textarea', placeholder:'Street address, town or city, postcode and country', max:1500 },
    { name:'website', label:'Public store website', type:'url', placeholder:'https://www.example.com', max:500 },
  ] },
  support: { description: 'Record the approved business contacts customers can use for help.', action:'Edit support contact', secure:true, fields:[
    { name:'supportEmail',label:'Support email',type:'email',placeholder:'support@example.com',max:254 },
    { name:'supportPhone',label:'Support phone',type:'tel',placeholder:'+44 …',max:40 },
    { name:'supportPublic',label:'Show approved contacts on the Contact page',type:'checkbox',hint:'Only turn on after confirming these are public business contact details.' },
  ] },
  checkout: { description:'These preferences apply to both countries. Delivery rates and payment methods are managed separately.', action:'Edit checkout preferences', secure:true, fields:[
    {name:'accountCheckout',label:'Allow checkout with an account',type:'checkbox'},
    {name:'guestCheckout',label:'Allow guest checkout',type:'checkbox'},
    {name:'separateBilling',label:'Allow a separate billing address',type:'checkbox'},
    {name:'orderNotes',label:'Let customers add an order note',type:'checkbox'},
    {name:'discounts',label:'Allow eligible discount codes',type:'checkbox'},
    {name:'requireTerms',label:'Require agreement to published terms',type:'checkbox',hint:'Reviewed terms must already be published. Live UK card checkout always requires agreement.'},
  ] },
  sender: { description:'Choose the name and approved address for order updates. Replies can go to a separate inbox.', action:'Edit order sender', secure:true, fields:[
    {name:'senderName',label:'Sender display name',placeholder:'SHENERIO London',max:120},
    {name:'senderEmail',label:'Approved sender email',type:'email',placeholder:'orders@example.com',max:254,hint:'Use the address that your mail provider has authorised.'},
    {name:'replyTo',label:'Reply-to email',type:'email',placeholder:'support@example.com',max:254},
  ] },
  notifications: { description:'Choose which order events send an update. These settings apply to both countries.', action:'Edit notifications', secure:false, fields:[] },
  returns: { description:'Prepare and review the customer returns policy before it appears on the storefront.',action:'Edit draft',secure:false,fields:[
    {name:'policyDraft',label:'Return and refund policy draft',type:'textarea',max:12000},
    {name:'instructions',label:'Internal handling instructions',type:'textarea',max:3000,hint:'Visible only to authorised staff.'},
  ] },
  terms: { description:'Review the terms customers agree to before completing their purchase.',action:'Edit draft',secure:false,fields:[{name:'termsDraft',label:'Terms and conditions draft',type:'textarea',max:12000}] },
  privacy: { description:'Review the information customers see about their data and choices.',action:'Edit draft',secure:false,fields:[{name:'privacyDraft',label:'Privacy policy draft',type:'textarea',max:12000}] },
  shipping: { description:'Review approved delivery information before it appears on the Shipping & Delivery page.',action:'Edit draft',secure:false,fields:[{name:'shippingDraft',label:'Shipping policy draft',type:'textarea',max:12000}] },
} satisfies Record<string,{description:string;action:string;secure:boolean;fields:Field[]}>;
export type SettingsPanel = keyof typeof panelData;
const topics = ['returns','terms','privacy','shipping'] as const;
type Topic = (typeof topics)[number];
const policyTopic = (key: SettingsPanel): key is Topic => topics.some(topic => key === topic);
const events: Record<string,string> = {
  placed:'Order received',paymentConfirmed:'Payment confirmed',dispatched:'Order dispatched',
  trackingUpdated:'Tracking updated',delivered:'Order delivered',cancelled:'Order cancelled',returnUpdated:'Return update',refundCompleted:'Refund confirmed',
};
type Readiness = { code:MarketCode; liveCheckout:boolean; checks:{id:string;state:string;detail:string}[] };
type Stripe = { saved:boolean;checkoutEnabled:boolean;account?:{chargesEnabled:boolean};webhookVerifiedAt?:string };
type Summary = { company:Setup;support:Setup;sender:Setup;notifications:Setup;checkout:Setup;stripe:Stripe;bank:{draft?:unknown};markets:Readiness[];policies:Policy[] };
const get = <T,>(url:string,signal:AbortSignal) => api<T>(url,'GET',undefined,{},signal);
function mailStatus(data: Setup) {
  return !data.mailConfigured ? 'Sending service unavailable' : !data.senderMatches || !data.domainVerified ? 'Sender verification needed' :
    data.deliveryAcceptedAt ? 'Last message accepted by mail server' : 'Awaiting delivery evidence';
}
function overviewStatus(item:{page:string;market?:MarketCode},s:Summary) {
  const state = (id:string,code:MarketCode)=>s.markets.find(market=>market.code===code)?.checks.find(check=>check.id===id)?.state;
  const ready = (id:string)=>s.markets.some(market=>state(id,market.code)==='ready');
  const live = (code:MarketCode) => s.markets.some(market=>market.code===code&&market.liveCheckout);
  switch(item.page) {
    case 'Business information': return s.company.value.address ? 'Registered address saved' : 'Registered address needed';
    case 'Support contact': return s.support.value.supportEmail && s.support.value.supportPhone ? 'Business contacts saved' : 'Support details needed';
    case 'Market configuration': return live(item.market!)?'Card checkout live':'Live checkout closed';
    case 'Checkout settings': return s.checkout.revision?'Preferences saved':'Using store defaults';
    case 'Payment methods': {
      const uk=s.stripe.checkoutEnabled?'UK Stripe live':s.stripe.account?'UK Stripe verified':s.stripe.saved?'UK Stripe verification needed':'UK Stripe not connected';
      return uk+' · Bangladesh provider pending';
    }
    case 'Bank transfer': return s.bank.draft?'UK draft saved · checkout closed':'UK bank details needed';
    case 'Cash on delivery': return state('cod','BD')==='missing'?'Bangladesh · approval needed':'Bangladesh collection settings recorded';
    case 'Warehouses': return ['GB','BD'].filter(code=>state('warehouse',code as MarketCode)==='ready').length+' of 2 countries have an approved dispatch address';
    case 'Courier management':
    case 'Shipping': return 'UK '+(state('shipping','GB')==='missing'?'needs setup':'has services')+' · Bangladesh '+(state('shipping','BD')==='missing'?'needs setup':'has services');
    case 'Notifications': return mailStatus(s.sender);
    case 'Notification preferences': {
      const total=(s.notifications.value.events as string[]).length;
      return total+(total===1?' update selected':' updates selected');
    }
    case 'Taxes & currency': return ready('tax')?'Approval recorded in a country':'Adviser approval needed';
    case 'Policies':
    case 'Terms':
    case 'Privacy':
    case 'Shipping policy': return s.policies[['Policies','Terms','Privacy','Shipping policy'].indexOf(item.page)].published?'Published version available':'Awaiting publication';
    default: return '';
  }
}
export default function AdminSettings({ open,canDiagnose }:{open:(page:string,market?:MarketCode)=>void;canDiagnose:boolean}) {
  const [summary,setSummary]=useState<Summary>();
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const signal=controller.signal;
    void Promise.all([
      get<Setup>(path+'company',signal),get<Setup>(path+'support',signal),
      get<Setup>(path+'sender',signal),get<Setup>(path+'notifications',signal),get<Setup>(path+'checkout',signal),
      get<Stripe>('/admin/stripe/live',signal),get<{draft?:unknown}>('/admin/markets/GB/bank-transfer',signal),
      Promise.all(['GB','BD'].map(code=>get<Readiness>('/admin/markets/'+code+'/launch-readiness',signal))),
      Promise.all(topics.map(topic=>get<Policy>('/admin/store-policies/'+topic,signal))),
    ]).then(([company,support,sender,notifications,checkout,stripe,bank,markets,policies])=>{
      if(!signal.aborted)setSummary({company,support,sender,notifications,checkout,stripe,bank,markets,policies});
    }).catch(failure=>{if(!signal.aborted)setError(failure.message);});
    return ()=>controller.abort();
  },[attempt]);
  return <div className="settings-workspace">
    <div className="settings-intro">
      <div><h2>Manage the store</h2><p>Review what’s saved, complete approvals and choose the country for each local setting.</p></div>
      <button type="button" className="adm-button" onClick={()=>open('Launch readiness')}>See launch readiness <ArrowRight size={16}/></button>
    </div>
    {error&&<AdminNotice error>{error} <button type="button" className="adm-text-button" onClick={()=>{setError('');setAttempt(n=>n+1);}}>Reload status</button></AdminNotice>}
    {!summary&&!error&&<span className="sr-only" role="status">Checking configuration status</span>}
    <div className="settings-groups">
      {settingsGroups.map(group=><section key={group.title} className="settings-group">
        <header><span className="settings-icon"><group.icon size={19} strokeWidth={1.6} aria-hidden="true"/></span><div><h2>{group.title}</h2><p>{group.intro}</p></div></header>
        <ul>{group.items.filter(item=>item.page!=='Diagnostics'||canDiagnose).map(item=>{
          const status=summary?overviewStatus(item,summary):'';
          return <li key={item.label}><button type="button" onClick={()=>open(item.page,item.market)}>
            <span>{item.label}{status&&<small>{status}</small>}</span><ArrowRight size={16} aria-hidden="true"/>
          </button></li>;
        })}</ul>
      </section>)}
    </div>
  </div>;
}

const valueText = (value: Values[string] | undefined) => typeof value==='boolean'?(value?'On':'Off'):String(value||'Not provided');
function Facts({ items }: {items:[string,string][]}) {
  return <dl className="settings-facts">{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function EditFields({ fields, data }: {fields:Field[];data:Setup}) {
  return <div className="settings-edit-fields">{fields.map(field=>{
    const value=data.value[field.name];
    if(field.type==='checkbox')return <label className="settings-option" key={field.name}><input name={field.name} type="checkbox" defaultChecked={Boolean(value)}/><span><strong>{field.label}</strong>{field.hint&&<small>{field.hint}</small>}</span></label>;
    return <label key={field.name}><span>{field.label} <small>Optional</small></span>
      {field.type==='textarea'?<textarea name={field.name} defaultValue={String(value??'')} placeholder={field.placeholder} maxLength={field.max} rows={field.max===12000?8:3}/>:<input name={field.name} type={field.type??'text'} defaultValue={String(value??'')} placeholder={field.placeholder} maxLength={field.max} autoComplete="off"/>}
      {field.hint&&<small>{field.hint}</small>}
    </label>;
  })}</div>;
}

export function SettingsForm({ panel }: { panel:SettingsPanel }) {
  const config=panelData[panel];
  const [data,setData]=useState<Setup>();
  const [history,setHistory]=useState<Policy>();
  const [drawer,open]=useState<'edit'|'preview'|'publish'>();
  const [reading,read]=useState<Publication>();
  const [busy,setBusy]=useState(false),[attempt,reload]=useState(0);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [needsVerification,requestVerification]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    void Promise.all([get<Setup>(path+panel,abort.signal),policyTopic(panel)?get<Policy>('/admin/store-policies/'+panel,abort.signal):undefined])
      .then(([settings,policy])=>{if(!abort.signal.aborted){setData(settings);setHistory(policy);}})
      .catch(failure=>{if(!abort.signal.aborted)setError(failure.message);});
    return ()=>abort.abort();
  },[panel,attempt]);
  function show(next:typeof drawer){setError('');requestVerification(false);open(next);}
  function close(){show(undefined);read(undefined);}
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!data||busy)return;
    const form=new FormData(event.currentTarget);
    const value=panel==='notifications'?{events:form.getAll('events')}:Object.fromEntries(config.fields.map(field=>[field.name,field.type==='checkbox'?form.has(field.name):form.get(field.name)]));
    setBusy(true);setError('');setNotice('');
    try {
      if(drawer==='publish'){
        await api('/admin/store-policies/'+panel+'/publish','POST',{revision:data.revision,reason:form.get('reason'),approvalReference:form.get('approvalReference')});
        reload(n=>n+1);
      }else{
        setData(await api<Setup>(path+panel,'PATCH',{revision:data.revision,value}));
      }
      setNotice(drawer==='publish'?'The reviewed policy is published.':policyTopic(panel)?'Private draft saved.':'Settings saved.');
      close();
    }catch(failure){
      const problem=failure as Error&{code?:string};
      if(problem.code==='STEP_UP_REQUIRED')requestVerification(true);
      else setError(problem.message);
    }finally{setBusy(false);}
  }
  const draft = policyTopic(panel) && data ? String(data.value[panel==='returns'?'policyDraft':panel+'Draft']??'') : '';
  const draftChanged = !!draft && history?.published?.body!==draft;
  let facts:[string,string][]=[];
  if(data){
    facts=config.fields.map(field=>[field.label,valueText(data.value[field.name])]);
    if(panel==='company')facts=[
      ['Legal name',valueText(data.value.legalName)],['Trading name',valueText(data.value.tradingName)],['UK registration number',valueText(data.value.companyNumber)],['Registered country',valueText(data.value.registrationCountry)],...facts,
    ];
    if(panel==='sender')facts=[
      ...facts,['Sending service',data.mailConfigured?'Configured':'Unavailable'],
      ['Sender domain',data.domainVerified?'Verified for the configured address':'Verification not recorded'],
      ['Delivery evidence',data.deliveryAcceptedAt&&data.senderMatches?recordDate(data.deliveryAcceptedAt,true)+' · accepted by mail server':'No verified delivery evidence'],
    ];
    if(panel==='notifications')facts=Object.entries(events).map(([key,label])=>[label,(data.value.events as string[]).includes(key)?'On':'Off']);
  }
  return <section className="settings-detail market-card">
    <header className="settings-detail-header"><div>
      <h2>{policyTopic(panel)?'Policy status':panel==='sender'?'Sender & delivery status':'Configuration'}</h2><p>{config.description}</p>
      {data&&<span className="settings-status">{policyTopic(panel)?draftChanged?'Draft awaiting review':history?.published?'Published':'Awaiting draft':panel==='sender'?mailStatus(data):data.updatedAt?'Saved '+recordDate(data.updatedAt,true):'No changes saved'}</span>}
    </div>{data&&<button type="button" className="adm-button-primary" onClick={()=>show('edit')}>{config.action}</button>}</header>
    {notice&&<AdminNotice>{notice}</AdminNotice>}
    {error&&!drawer&&<AdminNotice error>{error} <button type="button" className="adm-text-button" onClick={()=>{setError('');reload(n=>n+1);}}>Reload saved details</button></AdminNotice>}
    {!data&&!error&&<AdminSkeleton label="Loading settings"/>}
    {data&&!policyTopic(panel)&&<Facts items={facts}/>}
    {data&&panel==='sender'&&data.configuredSender&&<p className="settings-next">Configured sending address: {data.configuredSender}</p>}
    {data&&panel==='checkout'&&<p className="settings-next">A contact phone number is required for all UK and Bangladesh deliveries.</p>}
    {data&&policyTopic(panel)&&<>
      <Facts items={[['Private draft',draft?'Saved':'Awaiting wording'],['Current public version',history?.published?recordDate(history.published.publishedAt,true):'Unpublished'],['Legal review reference',history?.published?.approval||'Not recorded']]}/>
      <div className="settings-actions">
        {draft&&<button type="button" className="adm-button" onClick={()=>show('preview')}>Preview draft</button>}
        {draftChanged&&<button type="button" className="adm-button" onClick={()=>show('publish')}>Publish reviewed policy</button>}
        {history?.published&&<button type="button" className="adm-button" onClick={()=>{read(history.published??undefined);show('preview');}}>View published policy</button>}
      </div>
      {!!history?.history.length&&<section className="settings-history"><h3>Previous publications</h3>
        {history.history.map(revision=><button type="button" className="adm-text-button" key={revision.publishedAt} onClick={()=>{read(revision);show('preview');}}>{recordDate(revision.publishedAt,true)} <ArrowRight size={14}/></button>)}
      </section>}
    </>}
    {drawer&&data&&<Drawer title={drawer==='preview'?reading?'Published policy':'Draft preview':drawer==='publish'?'Publish reviewed policy':config.action}
      description={drawer==='publish'?'Enter the completed legal review reference. Publishing updates the storefront.':config.description}
      busy={busy} close={close} guardChanges={drawer!=='preview'} className="final-edit-drawer settings-drawer">
      {drawer==='preview'?<div className="settings-policy-copy">{reading?.body??draft}</div>:<>
        {error&&<AdminNotice error>{error}</AdminNotice>}
        <form className="market-form" autoComplete="off" onSubmit={save} hidden={needsVerification}>
          {drawer==='publish'?<>
            <label>Legal review reference <small>Required</small><input name="approvalReference" placeholder="Approval reference from your reviewer" maxLength={160} required autoComplete="off"/></label>
            <ChangeReasonField label="Reason for publication"/>
          </>:panel==='notifications'?<fieldset className="settings-edit-fields"><legend>Send updates for</legend>{Object.entries(events).map(([key,label])=>
            <label className="settings-option" key={key}><input type="checkbox" name="events" value={key} defaultChecked={(data.value.events as string[]).includes(key)}/><span>{label}</span></label>)}</fieldset>:
            <EditFields fields={config.fields} data={data}/>}
          {panel==='checkout'&&<p className="settings-next">Keep at least one checkout option available while the store is open.</p>}
          {(config.secure||drawer==='publish')&&<p className="settings-next"><LockKeyhole size={14}/> Sensitive changes use a five-minute owner verification.</p>}
          <div className="settings-actions"><Close type="button" className="adm-button">Cancel</Close>
            <button className="adm-button-primary" disabled={busy}>{busy?'Saving…':drawer==='publish'?'Publish policy':policyTopic(panel)?'Save draft':'Save changes'}</button></div>
        </form>
        {needsVerification&&<SensitiveAccess title="Verify your identity" description="Enter your current password to verify sensitive changes for five minutes.">
          <VerificationComplete onComplete={()=>requestVerification(false)}/>
        </SensitiveAccess>}
      </>}
    </Drawer>}
  </section>;
}
function VerificationComplete({onComplete}:{onComplete:()=>void}) {
  return <div className="settings-next"><p>Identity verified. Your changes are ready to save.</p><button type="button" className="adm-button-primary" onClick={onComplete}>Back to changes</button></div>;
}

export function SettingsIntegrations({open,market}:{open:(page:string,market?:MarketCode)=>void;market?:MarketCode}) {
  const [health,setHealth]=useState<{status:string;database?:string}>();
  const [error,setError]=useState('');
  const [attempt,reload]=useState(0);
  useEffect(()=>{
    if(!market)return;
    const abort=new AbortController();
    void get<{status:string;database?:string}>('/admin/markets/'+market+'/diagnostics',abort.signal).then(result=>{if(!abort.signal.aborted)setHealth(result);})
      .catch(failure=>{if(!abort.signal.aborted)setError(failure.message);});
    return ()=>abort.abort();
  },[market,attempt]);
  const diagnostics=!!market;
  return <section className="settings-detail market-card">
    <header className="settings-detail-header"><div><h2>{diagnostics?'System health':'Connection settings'}</h2>
      <p>{diagnostics?'Refresh to check the current application and database connection.':'Manage each provider from its setup page.'}</p></div>
      {diagnostics&&<button type="button" className="adm-button" onClick={()=>{setError('');setHealth(undefined);reload(n=>n+1);}}>Refresh</button>}</header>
    {diagnostics?error?<AdminNotice error>{error}</AdminNotice>:health?<Facts items={[['Application',health.status],['Database',health.database??'Unavailable']]}/>:<AdminSkeleton label="Checking system health"/>:
      <div className="settings-actions">{[['Payment methods','Stripe'],['Courier management','Courier connections'],['Notifications','Email delivery']].map(([page,name])=><button key={page} type="button" className="adm-button" onClick={()=>open(page,page==='Payment methods'?'GB':undefined)}>{name}<ArrowRight size={15}/></button>)}</div>}
  </section>;
}

