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
  processing:'Preparing your order', dispatched:'Handed to courier', fulfilled:'Completed',
  payment_failed:'Payment unsuccessful',payment_review:'Payment needs review',shipping_information:'Tracking details updated',
};
const headlines: Record<string,string> = {
  placed:'We have your order', pending:'We have your order', payment_confirmed:'Payment received', payment_on_delivery:'We have your order',
  preparing:'We are preparing your order', processing:'We are preparing your order', packed:'Packed and ready to send',
  handed_to_courier:'On its way', dispatched:'On its way', in_transit:'On its way', out_for_delivery:'Out for delivery today',
  delivered:'Delivered', fulfilled:'Delivered', cancelled:'Order cancelled',
  attempted:'Delivery attempted', delayed:'Your parcel is delayed', failed:'Delivery was not successful', lost:'There is a problem with your parcel',
  damaged:'There is a problem with your parcel', returned_to_sender:'Your parcel is coming back to us', refused:'Delivery was refused',
  payment_failed:'Payment was not successful', payment_review:'We are checking your payment',
};
const problems=new Set(['attempted','delayed','failed','lost','damaged','returned_to_sender','refused','payment_failed']);

type OrderTracking = {
  status: string; marketCode?: string; courierName?: string;paymentMethod?:string;
  trackingReference?: string; trackingUrl?: string; deliveryEstimate?:string;timeline?: CustomerOrderEvent[];
  refund?:CustomerRefund;
};
export default function OrderTrackingTimeline({order}:{order:OrderTracking}) {
  const timeline=order.timeline ?? [];
  const latest=[...timeline].reverse().find(event=>event.status!=='shipping_information');
  const status=latest&&!(latest.status==='placed'&&order.status!=='pending')?latest.status:order.status;
  const formatter=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:order.marketCode==='BD'?'Asia/Dhaka':'Europe/London'});
  const format=(value:string)=>formatter.format(new Date(value));
  const has=(...names:string[])=>timeline.find(event=>names.includes(event.status));
  const cod=order.paymentMethod==='CASH_ON_DELIVERY';
  const sent=['dispatched','delivered','fulfilled'].includes(order.status);
  const delivered=['delivered','fulfilled'].includes(order.status);
  const steps=[
    {label:'Ordered',event:has('placed'),done:true},
    {label:cod?'Pay on delivery':'Paid',event:has('payment_confirmed','payment_on_delivery'),done:cod||!!has('payment_confirmed')||sent},
    {label:'Packed',event:has('packed'),done:!!has('packed')||sent},
    {label:'With courier',event:has('handed_to_courier','in_transit','out_for_delivery'),done:sent},
    {label:'Delivered',event:has('delivered'),done:delivered},
  ];
  const cancelled=order.status==='cancelled';
  const reached=steps.filter(step=>step.done).length;
  return <div className="order-tracking-history">
    <div className={'order-tracking-headline'+(problems.has(status)?' order-tracking-problem':'')}>
      <p className="order-tracking-state">{headlines[status]??labels[status]??'We have your order'}</p>
      {latest&&<p>Last update <time dateTime={latest.time}>{format(latest.time)}</time></p>}
    </div>
    {!cancelled&&<ol className="order-progress" aria-label="Order progress" style={{'--order-progress':String((Math.max(reached,1)-1)/(steps.length-1))} as React.CSSProperties}>
      {steps.map((step,index)=><li key={step.label} data-complete={step.done} aria-current={index===reached-1?'step':undefined}>
        <span aria-hidden="true"/>
        <strong>{step.label}</strong>
        {step.event&&<time dateTime={step.event.time}>{formatter.format(new Date(step.event.time)).split(',')[0]}</time>}
      </li>)}
    </ol>}
    {order.refund&&<p className="order-tracking-note">{order.refund.sandbox?'Test refund recorded':order.refund.full?'Refund confirmed':'Partial refund confirmed'} · {new Intl.NumberFormat('en-GB',{style:'currency',currency:order.refund.currency}).format(order.refund.amount/100)}</p>}
    {(order.courierName||order.trackingReference||order.deliveryEstimate)&&<div className="order-tracking-card">
      {order.courierName&&<div><small>Courier</small><span>{order.courierName}</span></div>}
      {order.trackingReference&&<div><small>Tracking number</small><span>{order.trackingReference}</span></div>}
      {order.deliveryEstimate&&!delivered&&!cancelled&&<div><small>Delivery time</small><span>{order.deliveryEstimate}</span></div>}
      {order.trackingUrl?.startsWith('https://')&&<a className="order-tracking-button" href={order.trackingUrl} rel="noopener noreferrer" target="_blank">Track with {order.courierName||'the courier'}</a>}
      {order.status==='dispatched'&&!order.trackingReference&&<p>The courier has not given a tracking number yet.</p>}
    </div>}
    {timeline.length>0&&<details className="order-tracking-events"><summary>Full order history</summary><ol>{[...timeline].reverse().map((event,index)=><li key={`${event.status}-${event.time}-${index}`}>
      <strong>{labels[event.status] ?? event.status.replaceAll('_',' ')}</strong>
      <time dateTime={event.time}>{format(event.time)} {order.marketCode==='BD'?'Dhaka time':'UK time'}</time>
      {event.location&&<span>{event.location}</span>}
    </li>)}</ol></details>}
    <p className="order-tracking-help">Questions about this order? <Link className="customer-text-link" to="/contact">Contact Customer Care</Link></p>
  </div>;
}
