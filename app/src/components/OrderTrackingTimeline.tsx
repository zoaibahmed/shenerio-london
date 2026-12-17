import './OrderTrackingTimeline.css';
import {Link} from 'react-router';

export type CustomerOrderEvent = { status: string; time: string; location?: string };
export type CustomerRefund = {amount:number;currency:string;full:boolean;sandbox:boolean};
const labels: Record<string,string> = {
  placed:'Order placed', payment_on_delivery:'Payment on delivery', payment_confirmed:'Payment confirmed',
  preparing:'Preparing your order', packed:'Packed', handed_to_courier:'Handed to courier', in_transit:'In transit',
  out_for_delivery:'Out for delivery', delivered:'Delivered', attempted:'Delivery attempted',
  delayed:'Delayed', failed:'Delivery failed', lost:'Parcel reported lost', damaged:'Parcel reported damaged',
  returned_to_sender:'Returned to sender', refused:'Delivery refused', cancelled:'Cancelled', pending:'Order received',
  processing:'Packing', dispatched:'Dispatched', fulfilled:'Fulfilled',
  payment_failed:'Payment unsuccessful',payment_review:'Payment needs review',shipping_information:'Tracking details updated',
};

type OrderTracking = {
  status: string; marketCode?: string; courierName?: string;paymentMethod?:string;
  trackingReference?: string; trackingUrl?: string; deliveryEstimate?:string;timeline?: CustomerOrderEvent[];
  refund?:CustomerRefund;
};
export default function OrderTrackingTimeline({order}:{order:OrderTracking}) {
  const timeline=order.timeline ?? [];
  const latest=[...timeline].reverse().find(event=>!event.status.startsWith('payment_')&&event.status!=='shipping_information');
  const last=timeline.at(-1);
  const status=latest&&!(latest.status==='placed'&&order.status!=='pending')?latest.status:order.status;
  const formatter=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:order.marketCode==='BD'?'Asia/Dhaka':'Europe/London'});
  const stages=['placed',order.paymentMethod==='CASH_ON_DELIVERY'?'payment_on_delivery':'payment_confirmed','preparing','packed','handed_to_courier','in_transit','out_for_delivery','delivered'];
  const format=(value:string)=>formatter.format(new Date(value));
  return <div className="order-tracking-history">
    <p className="order-tracking-state">{labels[status] ?? 'Order received'}</p>
    {order.refund&&<p>{order.refund.sandbox?'Test refund recorded':order.refund.full?'Refund confirmed':'Partial refund confirmed'} · {new Intl.NumberFormat('en-GB',{style:'currency',currency:order.refund.currency}).format(order.refund.amount/100)}</p>}
    {last&&<p>Last updated <time dateTime={last.time}>{format(last.time)}</time></p>}
    {order.deliveryEstimate&&['placed','pending','preparing','packed','handed_to_courier','in_transit'].includes(status)&&<p>Delivery service estimate · {order.deliveryEstimate}</p>}
    {order.courierName&&<p>Courier · {order.courierName}</p>}
    {order.trackingReference&&<p>Courier tracking number · {order.trackingReference}</p>}
    {order.status==='dispatched'&&!order.trackingReference&&<p>The courier has not supplied a tracking number yet.</p>}
    {order.trackingUrl?.startsWith('https://')&&<a className="customer-text-link" href={order.trackingUrl} rel="noopener noreferrer" target="_blank">Open carrier tracking</a>}
    <ol className="order-tracking-stages" aria-label="Order progress">{stages.map(stage=>{
      const event=timeline.find(item=>item.status===stage);
      return <li key={stage} data-complete={!!event} aria-current={latest?.status===stage?'step':undefined}>
        <strong>{labels[stage]}</strong>{event?<time dateTime={event.time}>{format(event.time)}</time>:<small>Awaiting update</small>}
      </li>;
    })}</ol>
    {timeline.length>0&&<details className="order-tracking-events"><summary>Tracking history</summary><ol>{timeline.map((event,index)=><li key={`${event.status}-${event.time}-${index}`}>
      <strong>{labels[event.status] ?? event.status.replaceAll('_',' ')}</strong>
      <time dateTime={event.time}>{format(event.time)} {order.marketCode==='BD'?'Dhaka time':'UK time'}</time>
      {event.location&&<span>{event.location}</span>}
    </li>)}</ol></details>}
    <Link className="customer-text-link" to="/contact">Contact Customer Care</Link>
  </div>;
}
