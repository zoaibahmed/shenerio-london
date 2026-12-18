export type CustomerOrderEvent = { status: string; time: string; location?: string };
export const labels: Record<string,string> = {
  placed:'Order placed', payment_on_delivery:'Payment on delivery', payment_confirmed:'Payment confirmed',
  preparing:'Preparing your order', packed:'Packed', handed_to_courier:'Handed to courier', in_transit:'In transit',
  out_for_delivery:'Out for delivery', delivered:'Delivered', attempted:'Delivery attempted',
  delayed:'Delayed', failed:'Delivery failed', lost:'Parcel reported lost', damaged:'Parcel reported damaged',
  returned_to_sender:'Returned to sender', refused:'Delivery refused', cancelled:'Cancelled', pending:'Order received',
  processing:'Preparing your order', dispatched:'Handed to courier', fulfilled:'Completed',
  payment_failed:'Payment unsuccessful',payment_review:'Payment needs review',shipping_information:'Tracking details updated',
};
export const headlines: Record<string,string> = {
  placed:'We have your order', pending:'We have your order', payment_confirmed:'Payment received', payment_on_delivery:'We have your order',
  preparing:'We are preparing your order', processing:'We are preparing your order', packed:'Packed and ready to send',
  handed_to_courier:'On its way', dispatched:'On its way', in_transit:'On its way', out_for_delivery:'Out for delivery today',
  delivered:'Delivered', fulfilled:'Delivered', cancelled:'Order cancelled',
  attempted:'Delivery attempted', delayed:'Your parcel is delayed', failed:'Delivery was not successful', lost:'There is a problem with your parcel',
  damaged:'There is a problem with your parcel', returned_to_sender:'Your parcel is coming back to us', refused:'Delivery was refused',
  payment_failed:'Payment was not successful', payment_review:'We are checking your payment',
};
export const problems=new Set(['attempted','delayed','failed','lost','damaged','returned_to_sender','refused','payment_failed']);

/** Plain status for a customer, e.g. "On its way", with a tone for colour. */
export function orderHeadline(order:{status:string;timeline?:CustomerOrderEvent[]}){
  const latest=[...(order.timeline??[])].reverse().find(event=>event.status!=='shipping_information');
  const status=latest&&!(latest.status==='placed'&&order.status!=='pending')?latest.status:order.status;
  const tone=problems.has(status)?'problem':['delivered','fulfilled'].includes(status)?'done':status==='cancelled'?'cancelled':'active';
  return {text:headlines[status]??labels[status]??'We have your order',tone};
}
