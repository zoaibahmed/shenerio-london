export const deliveryCountries=[['GB','United Kingdom'],['BD','Bangladesh'],['IE','Ireland'],['FR','France'],['DE','Germany'],['NL','Netherlands'],['ES','Spain'],['IT','Italy'],['BE','Belgium'],['SE','Sweden'],['DK','Denmark'],['NO','Norway'],['CH','Switzerland'],['US','United States'],['CA','Canada'],['AU','Australia'],['NZ','New Zealand'],['KR','South Korea'],['JP','Japan'],['SG','Singapore'],['AE','United Arab Emirates'],['SA','Saudi Arabia'],['PK','Pakistan']] as const;
export type DeliveryDetails={email:string;name:string;line1:string;line2:string;city:string;postalCode:string;country:string;phone:string};
export function validateDelivery(details:DeliveryDetails){
  const errors:Partial<Record<keyof DeliveryDetails,string>>={};
  for(const key of ['email','name','line1','city'] as const)if(!details[key].trim())errors[key]=({email:'Enter your contact email.',name:'Enter the recipient’s full name.',line1:'Enter your street address.',city:'Enter your town or city.'})[key];
  const postal=details.postalCode.replace(/\s/g,'').toUpperCase();
  if(!postal)errors.postalCode=details.country==='BD'?'Enter your four-digit postal code.':'Enter your postcode.';
  else if(details.country==='BD'&&!/^\d{4}$/.test(postal))errors.postalCode='Enter a four-digit Bangladesh postal code.';
  else if(details.country==='GB'&&!/^(?:GIR0AA|[A-Z]{1,2}[0-9][0-9A-Z]?[0-9][A-Z]{2})$/.test(postal))errors.postalCode='Enter a valid UK postcode.';
  if(!details.country.trim())errors.country='Choose a delivery country.';
  if(details.phone.trim()&&(!/^\+?[\d(). -]{7,30}$/.test(details.phone.trim())||details.phone.replace(/\D/g,'').length<7))errors.phone='Enter a valid telephone number.';
  if(details.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim()))errors.email='Enter a valid email address.';
  for(const key of Object.keys(details) as (keyof DeliveryDetails)[])if(details[key].length>(key==='email'?254:200))errors[key]='Please shorten this field.';
  if(details.country&&!/^[A-Z]{2}$/.test(details.country))errors.country='Choose a valid delivery country.';
  return errors;
}
export type CheckoutQuote={currency:'GBP'|'BDT';country:string;lines:{productId:string;name:string;qty:number;pricePence:number}[];subtotalPence:number;discountPence:number;shippingPence:number;paymentFeePence:number;taxPence:number;taxConfigured:boolean;totalPence:number;shippingMethod:string;shippingDescription:string;deliveryMethods:{id:string;name:string;amountPence:number;sandbox:boolean;estimate?:string}[];paymentMethods:{card:{enabled:boolean;reason:string};sandbox:{enabled:boolean};bank?:{enabled:boolean};cod:{enabled:boolean;eligible:boolean;reason:string;feePence:number;terms?:string}};canPlace:boolean;sandbox:boolean};
export type CustomerBankTransfer={state:string;instructions?:string;holdExpiresAt?:string};
export type AcceptedOrder={currency:'GBP'|'BDT';reference:string;totalPence:number;paymentStatus:string;paymentMethod:string;sandbox:boolean;guestAccessCode?:string;redirectUrl?:string;paymentLaunchUnavailable?:boolean;bankTransfer?:CustomerBankTransfer;payment?:{provider?:string}};
export type StripeReceipt = { reference:string; guestAccessCode?:string; ownerId?:string; sandbox?:boolean; provider?:string };
export const stripeReceiptKey = 'shenerio-stripe-receipt';
export function saveStripeReceipt(order:AcceptedOrder,ownerId?:string) {
  const receipt:StripeReceipt={reference:order.reference,guestAccessCode:order.guestAccessCode,sandbox:order.sandbox,ownerId,provider:order.payment?.provider};
  sessionStorage.setItem(stripeReceiptKey,JSON.stringify(receipt));
  if(order.guestAccessCode)rememberGuestOrder(order.reference,order.guestAccessCode);
}
const guestOrdersKey='shenerio-guest-orders';
function guestOrders():Record<string,string>{
  try{const saved=JSON.parse(sessionStorage.getItem(guestOrdersKey)??'{}');return saved&&typeof saved==='object'?saved:{};}catch{return {};}
}
/** Keeps a guest's private order code in this browser tab only, so the tracking page can open the order without retyping it. */
export function rememberGuestOrder(reference:string,code:string){
  try{sessionStorage.setItem(guestOrdersKey,JSON.stringify({...guestOrders(),[reference]:code}));}catch{/* storage unavailable */}
}
export function rememberedGuestCode(reference:string){
  const code=guestOrders()[reference];
  return typeof code==='string'?code:undefined;
}
export function openHostedPaymentPage(url:string,provider?:string) {
  const target=new URL(url);
  const expectedOrigin=provider==='sslcommerz_test'?'https://sandbox.sslcommerz.com':'https://checkout.stripe.com';
  if(target.origin!==expectedOrigin||target.username||target.password)
    throw new Error('The secure payment page could not be opened. Check your order before trying again.');
  window.location.assign(target.href);
}
export type CustomerPayment = {reference:string; status:string; paymentStatus?:string; paymentMethod?:string; sandbox?:boolean;
  totalPence?:number; currency?:string; paymentReviewRequired?:boolean; paymentHoldExpiresAt?:string;lastPaymentAttemptFailed?:boolean};
export const checkoutMoney=(minor:number,currency?:string)=>new Intl.NumberFormat('en-GB',{style:'currency',currency:currency==='BDT'?'BDT':'GBP'}).format(minor/100);
export function customerPaymentLabel(order: CustomerPayment) {
  if(order.paymentReviewRequired)return 'Payment needs review.';
  if(order.paymentStatus==='paid'||order.paymentStatus==='sandbox_confirmed'||order.paymentStatus==='sandbox_collected')
    return order.sandbox?'Test payment confirmed.':'Payment confirmed.';
  if(order.paymentStatus==='refunded')return 'Refund confirmed.';
  if(order.status==='cancelled')return 'Order closed without confirmed payment.';
  if(order.paymentMethod==='CASH_ON_DELIVERY')return 'Payment on delivery.';
  if(order.paymentStatus==='failed')return 'Payment unsuccessful.';
  if(order.lastPaymentAttemptFailed)return 'Your last card attempt was unsuccessful. You can resume payment while your stock hold is active.';
  return 'Awaiting payment confirmation.';
}
