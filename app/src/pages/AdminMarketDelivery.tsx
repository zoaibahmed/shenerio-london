import { useState, type FormEvent, type ReactNode } from 'react';
import { adminMoney } from '@/components/admin/admin-format';
import type { MarketCode } from '@/lib/adminMarkets';
import { marketNames } from '@/lib/adminMarkets';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import { ChangeReasonField,OwnerPasswordField } from '@/components/admin/OwnerConfirmationFields';
import { AdminNotice } from '@/components/admin/AdminUI';
import { Close } from '@radix-ui/react-dialog';
import { deliveryCompanies } from '@/lib/deliveryCompanies';
import { hasRecentVerification } from '@/lib/recentVerification';

type Courier = { id: string; name: string; trackingTemplate: string; active: boolean;contact?:string;serviceType?:string;contactPerson?:string;phone?:string;email?:string;website?:string };
type Service = { id: string; name: string; courierId: string; warehouseId: string; rate?: number; estimate: string; prefixes: string[]; active: boolean;codContracted?:boolean;returnService?:boolean;maxGrams?:number|null;dimensionNotes?:string };
type Cod = { courierId: string; enabled: boolean; partner: string; reconciliation: string; terms: string; prefixes: string[]; fee: number; minimum: number; maximum: number };
export type DeliveryPolicy = { couriers: Courier[]; services: Service[]; cod: Cod | null; freeDelivery: { threshold: number; basis: string; serviceIds: string[] } | null };
type Props = {
  market: MarketCode; currency: string; owner: boolean; busy: boolean; sandbox: boolean; reviewWorkspace:boolean; revision: number;
  warehouses: { code: string; name: string; active: boolean }[];
  policy?: DeliveryPolicy; payments?: boolean; area?:'couriers'|'services';error?:string;
  save: (payload: object, draftOnly?:boolean) => Promise<boolean>;
};
const empty: DeliveryPolicy = { couriers: [], services: [], cod: null, freeDelivery: null };
const minor = (form: FormData, key: string) => Math.round(Number(form.get(key)) * 100);
const prefixes = (form: FormData) => String(form.get('prefixes') ?? '').split(',').map(item => item.trim()).filter(Boolean);

function PolicyForm({ label, busy, children, submit,market,controlled,sensitive=false,error }: { label: string; busy: boolean; children: ReactNode; submit: (form: FormData) => Promise<boolean>;market?:MarketCode;controlled?:()=>void;sensitive?:boolean;error?:string }) {
  const [open, setOpen] = useState(false);
  const [failed,setFailed]=useState(false);
  const close=controlled??(()=>setOpen(false));
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await submit(new FormData(event.currentTarget))) {setFailed(false);close();}
    else setFailed(true);
  }
  return <>
    {!controlled&&<button type="button" className={label.startsWith('Add ')?'adm-button-primary':'adm-button'} onClick={()=>setOpen(true)}>{label}</button>}
    {(open||controlled)&&<CountryRecordDrawer title={label} description={market?marketNames[market]:'Market delivery settings'} busy={busy} close={close} guardChanges className="final-edit-drawer">
      <form className="market-form market-policy-form" autoComplete="off" onSubmit={onSubmit}>
        {failed&&error&&<AdminNotice error>{error}</AdminNotice>}{children}
        {sensitive&&<fieldset className="final-confirm-fields"><legend>Approve active settings</legend><ChangeReasonField/>{!hasRecentVerification()&&<OwnerPasswordField/>}</fieldset>}
        <div className="settings-actions"><Close type="button" className="adm-button">Cancel</Close><button className="adm-button-primary" disabled={busy}>{busy?'Saving…':'Save changes'}</button></div>
      </form>
    </CountryRecordDrawer>}
  </>;
}

export function AdminMarketDelivery({ market, currency, owner, busy, policy = empty, sandbox, reviewWorkspace,warehouses, save, payments, revision, area,error }: Props) {
  const [viewCourier,setViewCourier]=useState<string>();
  const [editCourier,setEditCourier]=useState<string>();
  const [activeCourier,setActiveCourier]=useState(false);
  const [preset,setPreset]=useState<number>();
  // The store can always deliver orders itself unless this entry is saved as off.
  const own:Courier=policy.couriers.find(row=>row.id==='self')??{id:'self',name:'SHENERIO',trackingTemplate:'',active:true};
  const companies=policy.couriers.filter(row=>row.id!=='self');
  const [serviceDraft,setServiceDraft]=useState<Service|'new'>();
  const [activeService,setActiveService]=useState(false);
  const selected=policy.couriers.find(row=>row.id===viewCourier);
  const editor = (form: FormData, next: Partial<DeliveryPolicy>, draftOnly=false) => save({
    sandbox, deliveryPolicy: { ...policy, ...next }, policyRevision: revision,
    reason: form.get('reason')||'Saved delivery setup draft', ownerPassword: form.get('ownerPassword')||undefined,
  },draftOnly);
  const optional = (form:FormData,key:string)=>String(form.get(key)??'');
  const replaceCourier = (form: FormData, row?:Courier) => editor(form, { couriers: [
    ...policy.couriers.filter(item => item.id !== row?.id), { id:row?.id??crypto.randomUUID(), name: String(form.get('name')), trackingTemplate: optional(form,'template'),
      active: form.has('active'),contact:row?.contact??'',serviceType:optional(form,'serviceType'),contactPerson:optional(form,'contactPerson'),
      phone:optional(form,'phone'),email:optional(form,'email'),website:optional(form,'website') },
  ] },!row?.active&&!form.has('active'));
  const replaceService = (form: FormData, row?: Service) => editor(form, { services: [
    ...policy.services.filter(item => item.id !== row?.id), { id:row?.id??crypto.randomUUID(), name: String(form.get('name')), courierId: String(form.get('courier')), warehouseId: String(form.get('warehouse')), rate: minor(form, 'rate'), estimate: String(form.get('estimate')), prefixes: prefixes(form), active: form.has('active'),
      codContracted:market==='BD'?form.has('codContracted'):undefined,returnService:form.has('returnService'),
      maxGrams:form.get('maxGrams')?Number(form.get('maxGrams')):null,dimensionNotes:optional(form,'dimensionNotes') },
  ] },!row?.active&&!form.has('active'));
  const filled=preset===undefined?undefined:deliveryCompanies[preset];
  const courierForm = (row?: Courier) => <PolicyForm key={row?.id ?? 'add'} label={row ? 'Edit delivery company' : 'Add delivery company'} market={market} busy={busy}
    controlled={()=>setEditCourier(undefined)} error={error} sensitive={activeCourier||row?.active} submit={form=>replaceCourier(form,row)}>
    {!row&&market==='GB'&&<label>Company<select value={preset??''} onChange={event=>setPreset(event.target.value===''?undefined:Number(event.target.value))}><option value="">Another company (type the name)</option>{deliveryCompanies.map((item,index)=><option key={item.name} value={index}>{item.name}</option>)}</select></label>}
    <label>Name customers see <small>Required</small><input key={'name'+preset} name="name" required maxLength={100} placeholder="Delivery company name" defaultValue={row?.name??filled?.name}/></label>
    <label>Tracking link <small>Optional</small><input key={'link'+preset} name="template" placeholder="https://company.example/track/{tracking}" defaultValue={row?.trackingTemplate??filled?.template} maxLength={500}/></label>
    <small>{filled&&!filled.template?'We do not have a confirmed link for '+filled.name+'. Leave this empty and paste the tracking link on each order, or add the link here: ':'The customer’s link is made from this. '}Put {'{tracking}'} where the tracking number goes.</small>
    <details><summary>Contact details (optional)</summary>
      <label>Service type <small>Optional</small><input name="serviceType" maxLength={100} placeholder="For example, domestic parcel delivery" defaultValue={row?.serviceType}/></label>
      <label>Contact person <small>Optional</small><input name="contactPerson" maxLength={100} placeholder="Courier account contact" defaultValue={row?.contactPerson}/></label>
      <label>Contact phone <small>Optional</small><input name="phone" type="tel" maxLength={40} defaultValue={row?.phone}/></label>
      <label>Business email <small>Optional</small><input name="email" type="email" autoComplete="off" maxLength={254} placeholder="service@example.com" defaultValue={row?.email}/></label>
      <label>Official website <small>Optional</small><input key={'site'+preset} name="website" type="url" placeholder="https://www.example.com" maxLength={500} defaultValue={row?.website??filled?.website}/></label>
    </details>
    <label className="market-checkbox"><input name="active" type="checkbox" checked={activeCourier} onChange={event=>setActiveCourier(event.target.checked)}/> Use this company for orders</label>
  </PolicyForm>;
  const ownForm = () => <PolicyForm key="self" label="Deliver it yourself" market={market} busy={busy} controlled={()=>setEditCourier(undefined)} error={error} sensitive submit={form=>replaceCourier(form,own)}>
    <label>Name customers see <small>Required</small><input name="name" required maxLength={100} defaultValue={own.name}/></label>
    <label className="market-checkbox"><input name="active" type="checkbox" checked={activeCourier} onChange={event=>setActiveCourier(event.target.checked)}/> Offer “I’ll deliver it myself” on orders</label>
  </PolicyForm>;
  const serviceForm = (row?: Service) => <PolicyForm key={row?.id ?? 'add'} label={row ? 'Edit ' + row.name : 'Add delivery service'} market={market} busy={busy} controlled={()=>setServiceDraft(undefined)}
    error={error} sensitive={activeService||row?.active} submit={form => replaceService(form,row)}>
    <label>Service name <small>Required</small><input name="name" required maxLength={100} placeholder="Approved service name" defaultValue={row?.name}/></label>
    <label>Delivery charge ({currency}) <small>Required</small><input name="rate" type="number" required min="0" max="999999.99" step="0.01" defaultValue={row?.rate !== undefined ? row.rate / 100 : ''}/></label>
    <label>Delivery estimate <small>Required</small><input name="estimate" required maxLength={120} placeholder="Approved delivery window" defaultValue={row?.estimate}/></label>
    <label>Eligible postal prefixes<input name="prefixes" placeholder="Blank allows all areas in this market" defaultValue={row?.prefixes.join(', ')}/></label>
    <label>Courier<select name="courier" required defaultValue={row?.courierId || ''}><option value="">Choose a courier</option>{policy.couriers.map(item => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' (inactive)'}</option>)}</select></label>
    <label>Sends from <small>Required</small><select name="warehouse" required defaultValue={row?.warehouseId || (warehouses.some(item=>item.code==='shop-stock')?'shop-stock':'')}><option value="">Choose where orders are sent from</option>{warehouses.map(item => <option key={item.code} value={item.code}>{item.name}{item.code==='shop-stock'?' (default)':''}{item.active ? '' : ' (inactive)'}</option>)}</select></label>
    <p className="final-muted">Most stores send everything from Shop stock. Choose a warehouse only if you keep stock there.</p>
    {market==='BD'&&<label className="market-checkbox"><input name="codContracted" type="checkbox" defaultChecked={row?.codContracted??Boolean(row&&policy.cod?.courierId===row.courierId)}/> Contracted for cash on delivery</label>}
    <details><summary>Parcel limits and returns</summary>
      <label>Maximum weight in grams <small>Optional</small><input name="maxGrams" type="number" min={1} max={100000000} defaultValue={row?.maxGrams??''}/></label>
      <label>Parcel dimensions <small>Optional, shown as staff guidance</small><input name="dimensionNotes" placeholder="Courier’s approved size limits" maxLength={160} defaultValue={row?.dimensionNotes}/></label>
      <label className="market-checkbox"><input name="returnService" type="checkbox" defaultChecked={row?.returnService}/> Courier offers a returns service</label>
    </details>
    <label className="market-checkbox"><input name="active" type="checkbox" checked={activeService} onChange={event=>setActiveService(event.target.checked)}/> Enable the approved service</label>
  </PolicyForm>;
  if (payments) {
    const cod = policy.cod;
    return <section className="market-card" id="market-cod"><h2>Cash on delivery</h2>
      <p>{reviewWorkspace && cod?.enabled && sandbox ? 'Sandbox enabled. Finance reconciles test collections after delivery.' : 'Unavailable until this market has eligible delivery and collection settings.'}</p>
      {cod && <dl className="market-checklist"><div><dt>Collection partner</dt><dd>{cod.partner}</dd></div><div><dt>Order limits</dt><dd>{adminMoney(cod.minimum, currency)}–{adminMoney(cod.maximum, currency)} before delivery and COD fees</dd></div><div><dt>Fee</dt><dd>{adminMoney(cod.fee, currency)}</dd></div></dl>}
      {owner && (policy.couriers.length ? <PolicyForm label={reviewWorkspace?'Configure sandbox COD':'Edit cash on delivery setup'} market={market} busy={busy} sensitive error={error} submit={form => editor(form, { cod: {
        courierId: String(form.get('courier')), partner: String(form.get('partner')), reconciliation: String(form.get('reconciliation')), terms: String(form.get('terms')),
        fee: minor(form, 'fee'), minimum: minor(form, 'min'), maximum: minor(form, 'max'), prefixes: prefixes(form), enabled: reviewWorkspace ? form.has('active') : cod?.enabled===true,
      } })}>
        <label>Courier<select name="courier" required defaultValue={cod?.courierId || ''}><option value="">Choose a courier</option>{policy.couriers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Collection partner<input name="partner" required maxLength={120} defaultValue={cod?.partner}/></label>
        <label>Who confirms collected cash, and how?<textarea name="reconciliation" required maxLength={500} placeholder="Describe how Finance checks the courier’s remittance" defaultValue={cod?.reconciliation}/></label>
        <label>Customer terms<textarea name="terms" required maxLength={500} defaultValue={cod?.terms}/></label>
        <label>Eligible postal prefixes<input name="prefixes" defaultValue={cod?.prefixes.join(', ')} placeholder="Blank allows all areas served by the courier"/></label>
        <div className="market-policy-amounts">{([['fee','COD fee',cod?.fee],['min','Minimum order',cod?.minimum],['max','Maximum order',cod?.maximum]] as const).map(([key, label, amount]) => <label key={key}>{label} ({currency})<input name={key} type="number" required min={key === 'max' ? '0.01' : '0'} max="999999.99" step="0.01" defaultValue={amount === undefined ? '' : amount / 100}/></label>)}</div>
        {reviewWorkspace&&<label className="market-checkbox"><input name="active" type="checkbox" defaultChecked={cod?.enabled}/> Enable sandbox COD</label>}
      </PolicyForm> : <p>Add an approved collection partner in Couriers first.</p>)}
    </section>;
  }
  return <>
    {area!=='couriers'&&<section className="market-card">
      <div className="final-section-head"><div><h2>Delivery services</h2><p>Set approved rates, postal areas and the courier pickup location.</p></div>
        {owner&&!!policy.couriers.length&&!!warehouses.length&&<button type="button" className="adm-button-primary" onClick={()=>{setActiveService(false);setServiceDraft('new');}}>Add delivery service</button>}
      </div>
      {policy.services.length ? <ul className="country-entry-list">{policy.services.map(row => <li key={row.id}>
        <div><strong>{row.name}</strong><small>{row.active ? 'Enabled' : 'Disabled'} · {row.estimate}{row.rate !== undefined && ' · ' + adminMoney(row.rate, currency)}<br/>{row.prefixes.length ? row.prefixes.join(', ') : 'All postal areas'}</small></div>
        {owner&&<button type="button" className="adm-button" onClick={()=>{setActiveService(row.active);setServiceDraft(row);}}>Edit service<span className="sr-only"> {row.name}</span></button>}
      </li>)}</ul> : <p className="final-empty">No market delivery services configured.</p>}
      {owner&&(!policy.couriers.length||!warehouses.length)&&<p>Add a courier before creating a delivery service.</p>}
      {serviceDraft&&serviceForm(serviceDraft==='new'?undefined:serviceDraft)}
    </section>}
    {area!=='services'&&<section className="market-card">
      <div className="final-section-head"><div><h2>Who delivers your orders?</h2><p>These choices appear on each order when it is ready to send.</p></div>
        {owner&&<button type="button" className="adm-button-primary" onClick={()=>{setActiveCourier(true);setPreset(undefined);setEditCourier('new');}}>Add delivery company</button>}</div>
      <ul className="country-entry-list"><li>
        <div><strong>Deliver it yourself</strong><small>{own.active?'On':'Off'} · Customers see “{own.name}” · No courier details needed</small></div>
        {owner&&<button type="button" className="adm-button" onClick={()=>{setActiveCourier(own.active);setEditCourier('self');}}>Change<span className="sr-only"> own delivery</span></button>}
      </li>{companies.map(row => <li key={row.id}>
        <div><strong>{row.name}</strong><small>{row.active?'On':'Off'} · {row.trackingTemplate?'Tracking link added automatically':'Tracking link typed on each order'} · {policy.services.filter(service=>service.courierId===row.id).length} delivery services</small></div>
        <button type="button" className="adm-button" onClick={()=>setViewCourier(row.id)}>View details<span className="sr-only"> for {row.name}</span></button>
      </li>)}</ul>
      {!companies.length&&<p className="final-empty">No delivery company added yet. Add Royal Mail, Evri, DPD or any other company you use.</p>}
      {selected&&!editCourier&&<CountryRecordDrawer title={selected.name} description={marketNames[market]+' · Manual booking'} close={()=>setViewCourier(undefined)}>
        <dl className="country-stock-stats">
          <div><dt>Status</dt><dd>{selected.active?'Enabled':'Inactive'}</dd></div><div><dt>Contact</dt><dd>{[selected.contactPerson,selected.phone,selected.email].filter(Boolean).join(' · ')||selected.contact||'Not provided'}</dd></div>
          <div><dt>Tracking</dt><dd>{selected.trackingTemplate?'Official tracking link configured':'Enter the tracking number in Orders'}</dd></div>
          <div><dt>Website</dt><dd>{selected.website?<a href={selected.website} target="_blank" rel="noreferrer">Visit courier website</a>:'Not provided'}</dd></div>
        </dl>
        <h3>Delivery services</h3>
        {policy.services.some(row=>row.courierId===selected.id)?<ul>{policy.services.filter(row=>row.courierId===selected.id).map(row=><li key={row.id}>{row.name} · {row.active?'Active':'Disabled'}</li>)}</ul>:<p>Configure a delivery service in Delivery Setup.</p>}
        {owner&&<button type="button" className="adm-button-primary" onClick={()=>{setActiveCourier(selected.active);setEditCourier(selected.id);}}>Edit courier</button>}
      </CountryRecordDrawer>}
      {editCourier&&(editCourier==='self'?ownForm():courierForm(policy.couriers.find(row=>row.id===editCourier)))}
    </section>}
    {area!=='couriers' && market === 'GB' && <section className="market-card"><h2>Free UK delivery</h2>
      <p>{policy.freeDelivery ? 'The saved threshold applies above ' + adminMoney(policy.freeDelivery.threshold, currency) + ' for the selected services.' : 'Proposed threshold £50. Awaiting approval of the calculation basis and eligible services.'}</p>
      {owner && policy.services.length > 0 && <PolicyForm label="Configure free delivery" market={market} busy={busy} sensitive error={error} submit={form => editor(form, { freeDelivery: form.has('active') ? { threshold: minor(form, 'threshold'), basis: String(form.get('basis')), serviceIds: form.getAll('service').map(String) } : null })}>
        <label className="market-checkbox"><input name="active" type="checkbox" defaultChecked={!!policy.freeDelivery}/> Save this delivery rule</label>
        <label>Threshold (GBP)<input name="threshold" type="number" min="0.01" max="999999.99" step="0.01" placeholder="50.00 if approved" defaultValue={policy.freeDelivery ? policy.freeDelivery.threshold / 100 : ''}/></label>
        <label>Calculation basis<select name="basis" defaultValue={policy.freeDelivery?.basis || 'after_discount'}><option value="after_discount">Merchandise after discount</option><option value="subtotal">Merchandise before discount</option></select></label>
        <fieldset><legend>Eligible services</legend>{policy.services.map(row => <label key={row.id} className="market-checkbox"><input name="service" value={row.id} type="checkbox" defaultChecked={policy.freeDelivery?.serviceIds.includes(row.id)}/>{row.name}</label>)}</fieldset>
      </PolicyForm>}
    </section>}
  </>;
}

