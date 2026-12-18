import { useEffect, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { api } from '@/lib/api';
import { marketNames, type MarketCode, type MarketNavigation } from '@/lib/adminMarkets';
import './StoreSetupGuide.css';

type Snapshot = {
  products: { price: number | null; available: number; listingPublished?: boolean }[];
  settings: { sandbox: boolean; delivery: unknown; deliveryPolicy?: { couriers: { active: boolean }[]; services: { active: boolean }[] } } | null;
};
type Options = { sandbox: boolean; liveCardAvailable: boolean; stripeTestAvailable?: boolean };
type Step = { key: string; title: string; text: string; done: boolean; page: string; tab?: string; button: string };

/** A short, plain checklist so a new owner knows exactly what to set up, in order. */
export default function StoreSetupGuide({ code, open, testStore }: { code: MarketCode; open: MarketNavigation; testStore: boolean }) {
  const [state, setState] = useState<{ code: MarketCode; snapshot?: Snapshot; options?: Options; failed?: boolean }>();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('shenerio-setup-hidden-' + code) === '1');
  useEffect(() => {
    const abort = new AbortController();
    void Promise.all([
      api<Snapshot>('/admin/markets/' + code, 'GET', undefined, {}, abort.signal),
      api<Options>('/checkout/options?country=' + code, 'GET', undefined, {}, abort.signal).catch(() => undefined),
    ]).then(([snapshot, options]) => { if (!abort.signal.aborted) setState({ code, snapshot, options }); })
      .catch(() => { if (!abort.signal.aborted) setState({ code, failed: true }); });
    return () => abort.abort();
  }, [code]);
  const data = state?.code === code ? state : undefined;
  if (!data?.snapshot) return null; // staff without setup access simply don't see the guide
  const { products, settings } = data.snapshot;
  const policy = settings?.deliveryPolicy;
  const priced = products.length > 0 && products.every(product => product.price !== null);
  const steps: Step[] = [
    { key: 'prices', title: 'Set your selling prices', text: 'Every product needs a price for ' + marketNames[code] + '.', done: priced, page: 'Products', button: 'Open products' },
    { key: 'stock', title: 'Add stock', text: 'Add the units you have. They show on the website straight away.', done: products.some(product => product.available > 0), page: 'Products', button: 'Add stock' },
    { key: 'courier', title: 'Add your courier', text: 'For example Royal Mail. You book parcels with them yourself.', done: Boolean(policy?.couriers.some(row => row.active) || settings?.delivery), page: 'Courier management', button: 'Add courier' },
    { key: 'rate', title: 'Set your delivery price', text: 'The delivery option and price customers pick at checkout.', done: Boolean(policy?.services.some(row => row.active) || settings?.delivery), page: 'Shipping', button: 'Add delivery price' },
    { key: 'payments', title: 'Connect card payments', text: 'Connect Stripe so customers can pay by card on Stripe’s secure page.', done: Boolean(data.options?.stripeTestAvailable || data.options?.liveCardAvailable), page: 'Payment methods', button: 'Set up payments' },
    ...(testStore ? [{ key: 'checkout', title: 'Turn on test checkout', text: 'Lets you place test orders with test cards. No real money moves.', done: Boolean(settings?.sandbox), page: 'Market configuration', button: 'Turn on' }] : []),
  ];
  const done = steps.filter(step => step.done).length;
  const next = steps.find(step => !step.done);
  if (!next && hidden) return null;
  return <section className="setup-guide" aria-labelledby="setup-guide-title">
    <header>
      <div>
        <h2 id="setup-guide-title">{next ? 'Set up your ' + marketNames[code] + ' store' : 'Your ' + marketNames[code] + ' store is ready'}</h2>
        <p>{next ? 'Follow these steps in order. Each one ticks itself off when it is done.' : 'Customers can order. New orders appear under Orders.'}</p>
      </div>
      <div className="setup-guide-progress" aria-label={done + ' of ' + steps.length + ' steps done'}>
        <span><strong>{done}</strong> of {steps.length} done</span>
        <progress max={steps.length} value={done} aria-hidden="true" />
      </div>
    </header>
    <ol>{steps.map((step, index) => <li key={step.key} data-state={step.done ? 'done' : step === next ? 'current' : 'todo'}>
      <span className="setup-guide-marker" aria-hidden="true">{step.done ? <Check size={14} /> : index + 1}</span>
      <div><strong>{step.title}</strong><small>{step.done ? 'Done' : step.text}</small></div>
      {!step.done && <button type="button" className={step === next ? 'adm-button-primary' : 'adm-button'} onClick={() => open(code, step.page, step.tab)}>
        {step.button}{step === next && <ArrowRight size={15} aria-hidden="true" />}
      </button>}
    </li>)}</ol>
    {!next && <button type="button" className="adm-text-button" onClick={() => { sessionStorage.setItem('shenerio-setup-hidden-' + code, '1'); setHidden(true); }}>Hide this</button>}
  </section>;
}
