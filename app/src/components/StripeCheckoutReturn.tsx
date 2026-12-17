import { useEffect, useEffectEvent, useState } from 'react';
import { ArrowUpRight, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import { checkoutMoney, customerPaymentLabel, openHostedPaymentPage, stripeReceiptKey, type AcceptedOrder, type CustomerPayment, type StripeReceipt } from '@/lib/checkout';

function readReceipt() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(stripeReceiptKey) ?? 'null') as StripeReceipt | null;
    return saved && typeof saved.reference === 'string' ? saved : null;
  } catch { return null; }
}
export default function StripeCheckoutReturn({ reason }: { reason: string }) {
  const { user } = useAuth();
  const { refresh } = useCart();
  const refreshPaidBag=useEffectEvent(()=>void refresh());
  const [stored] = useState(readReceipt);
  const receipt = stored && (stored.ownerId ? stored.ownerId === user?._id : stored.guestAccessCode) ? stored : null;
  const reference = receipt?.reference;
  const guestAccessCode = receipt?.guestAccessCode;
  const [order, setOrder] = useState<CustomerPayment>();
  const [error, setError] = useState('');
  const [request, checkAgain] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!reference) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let checks = 0;
    async function check() {
      if (!reference || controller.signal.aborted) return;
      try {
        const data = guestAccessCode
          ? await api<CustomerPayment>('/guest-orders/access', 'POST', { reference, accessCode: guestAccessCode }, {}, controller.signal)
          : await api<CustomerPayment>('/orders/' + encodeURIComponent(reference), 'GET', undefined, {}, controller.signal);
        if (controller.signal.aborted) return;
        setOrder(data);
        setError('');
        if (data.paymentStatus === 'paid') refreshPaidBag();
        if (data.paymentStatus !== 'paid' && !data.paymentReviewRequired && data.status !== 'cancelled' && ++checks < 20 && reason !== 'cancelled')
          timer = window.setTimeout(check, document.hidden ? 12_000 : 4_000);
      } catch (failure) {
        if (!controller.signal.aborted) setError((failure as Error).message);
      }
    }
    void check();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [reference, guestAccessCode, reason, request]);

  async function resume() {
    if (!reference || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<AcceptedOrder>('/checkout/card/resume', 'POST', { reference },
        { 'x-cart-token': localStorage.getItem('shenerio-api-cart') ?? '' });
      if (result.redirectUrl) openHostedPaymentPage(result.redirectUrl, result.payment?.provider);
      else if (result.paymentLaunchUnavailable) setError('The provider could not open the payment page. Your order reference is saved.');
      else checkAgain(value => value + 1);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  const paid = order?.paymentStatus === 'paid';
  const ended = order?.status === 'cancelled';
  const review = order?.paymentReviewRequired;
  const failed = order?.paymentStatus === 'failed';
  const expired = order?.paymentHoldExpiresAt && Date.parse(order.paymentHoldExpiresAt) <= Date.now();
  const canResume = order?.paymentStatus === 'pending' && !review && !ended && !expired;
  return <section className="checkout-confirmation" aria-labelledby="stripe-return-title">
    <p className="checkout-kicker">{receipt?.provider==='sslcommerz_test'?'SSLCOMMERZ test payment':order?.sandbox || receipt?.sandbox ? 'Stripe test payment' : 'Card payment'}</p>
    <h2 id="stripe-return-title">{paid ? 'Payment confirmed.' : review ? 'Your payment is being reviewed.' : ended ? 'This payment window closed.' :
      failed ? 'Payment could not be completed.' : canResume && order?.lastPaymentAttemptFailed ? 'You can retry your card payment.' :
      reason === 'cancelled' ? 'Payment page closed.' : reason === 'pending' ? 'Your order is saved.' : 'Checking your payment.'}</h2>
    <div role="status" aria-live="polite">
      {order ? <><p>{customerPaymentLabel(order)}</p><p>Order reference <strong>{order.reference}</strong></p>
        {typeof order.totalPence === 'number' && <p>Order total <strong>{checkoutMoney(order.totalPence, order.currency)}</strong></p>}</>
        : receipt ? <p>Order reference <strong>{receipt.reference}</strong></p> : <p>Open your order history or use the private code from your order confirmation.</p>}
    </div>
    {error && <p role="alert">{error}</p>}
    {paid && <p>Follow packing and delivery updates from your order.</p>}
    {receivedNote(reason, Boolean(receipt), Boolean(order), Boolean(paid), Boolean(review), Boolean(ended))}
    {guestAccessCode && <><p>Keep your private tracking code.</p><code className="checkout-guest-code">{guestAccessCode}</code></>}
    <div className="checkout-return-actions">
      {canResume && <button type="button" className="account-primary" onClick={() => void resume()} disabled={busy}><LockKeyhole size={15} />{busy?'Opening payment page…':'Resume secure payment'}</button>}
      {reference && !paid && <button type="button" className="customer-text-link" onClick={() => checkAgain(value => value + 1)}>Check payment status</button>}
      {ended && !review && <Link className="customer-text-link" to="/checkout">Return to checkout</Link>}
      <Link className="account-primary" to={user ? '/account?section=orders'+(reference?'&order='+encodeURIComponent(reference):'') :
        '/order-tracking'+(reference?'?reference='+encodeURIComponent(reference):'')}>{user ? 'View your order' : 'Track your order'}<ArrowUpRight size={16} /></Link>
    </div>
  </section>;
}
function receivedNote(reason:string,hasReceipt:boolean,hasOrder:boolean,paid:boolean,review:boolean,ended:boolean) {
  if (review) return <p>Contact Customer Care with your order reference before trying to pay again.</p>;
  if (paid || ended || !hasReceipt) return null;
  if (reason==='cancelled') return <p>You can resume payment while your stock hold is active.</p>;
  if (reason==='pending') return <p>You can resume payment when the provider is available.</p>;
  if (!hasOrder) return <p>Waiting for the latest update from your order.</p>;
  return null;
}
