import OrderTrackingTimeline, { type CustomerOrderEvent, type CustomerRefund } from './OrderTrackingTimeline';
import { checkoutMoney, customerPaymentLabel, type CustomerPayment } from '@/lib/checkout';
import { marketCountries } from '@/lib/countries';

export type CustomerOrder = CustomerPayment & {
  marketCode?: string; courierName?: string; selfDelivery?: boolean; trackingReference?: string; trackingUrl?: string; deliveryEstimate?: string;
  createdAt?: string; address?: string; deliveryAddress?: { name?: string; line1?: string; line2?: string; city?: string; postalCode?: string; country?: string };
  lines?: { productId: string; name: string; qty: number }[]; timeline?: CustomerOrderEvent[]; refund?: CustomerRefund;
};

export default function CustomerOrderDetails({ order }: { order: CustomerOrder }) {
  const address = order.deliveryAddress;
  const date = order.createdAt ? new Date(order.createdAt) : undefined;
  const when = date && Number.isFinite(+date) ? new Intl.DateTimeFormat('en-GB', {
    dateStyle:'long', timeZone:order.marketCode==='BD'?'Asia/Dhaka':'Europe/London',
  }).format(date) : '';
  const shipping = address ? [address.name,address.line1,address.line2,address.city,address.postalCode,
    marketCountries.find(([country])=>country===address.country)?.[1] ?? address.country].filter(Boolean).join(', ') : order.address;
  return <div className="customer-order-details">
    <OrderTrackingTimeline order={order} />
    <dl className="customer-order-facts">
      {when && <div><dt>Ordered on</dt><dd><time dateTime={order.createdAt}>{when}</time></dd></div>}
      <div><dt>Payment</dt><dd>{customerPaymentLabel(order)}</dd></div>
      {typeof order.totalPence==='number'&&<div><dt>Total</dt><dd>{checkoutMoney(order.totalPence,order.currency)}</dd></div>}
      {shipping&&<div className="customer-order-address"><dt>Delivering to</dt><dd><address>{shipping}</address></dd></div>}
    </dl>
    {!!order.lines?.length&&<section className="customer-order-items" aria-label="Items ordered"><h4>Items</h4>
      <ul>{order.lines.map(item=><li key={item.productId}>{item.name}<span>Qty {item.qty}</span></li>)}</ul>
    </section>}
  </div>;
}
