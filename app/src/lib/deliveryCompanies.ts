/** UK delivery companies offered when adding one in Couriers. Links are only filled in where the company's public tracking address is known. */
export type DeliveryCompany={name:string;website:string;template:string;example:string;pattern:RegExp};
export const deliveryCompanies:DeliveryCompany[]=[
  {name:'Royal Mail',website:'https://www.royalmail.com',template:'https://www.royalmail.com/portal/rm/track?trackNumber={tracking}',example:'AB123456789GB',pattern:/^([A-Z]{2}\d{9}[A-Z]{2}|[A-Z0-9]{16}|[A-Z0-9]{21})$/},
  {name:'Parcelforce',website:'https://www.parcelforce.com',template:'https://www.parcelforce.com/portal/pw/track?trackNumber={tracking}',example:'AB1234567',pattern:/^([A-Z0-9]{9}|[A-Z0-9]{11}|[A-Z0-9]{13,14}|[A-Z0-9]{16}|[A-Z0-9]{21})$/},
  {name:'Evri',website:'https://www.evri.com',template:'https://www.evri.com/track/parcel/{tracking}',example:'16 letters and numbers',pattern:/^([A-Z0-9]{16}|\d{8})$/},
  {name:'DPD',website:'https://www.dpd.co.uk',template:'',example:'14 numbers',pattern:/^\d{10,15}$/},
  {name:'DHL',website:'https://www.dhl.com/gb-en/home.html',template:'',example:'10 or 14 numbers',pattern:/^([A-Z]{0,4}\d{10,20})$/},
  {name:'InPost',website:'https://inpost.co.uk',template:'',example:'the number on your label',pattern:/^[A-Z0-9]{8,30}$/},
  {name:'UPS',website:'https://www.ups.com',template:'https://www.ups.com/track?tracknum={tracking}',example:'1Z999AA10123456784',pattern:/^(1Z[A-Z0-9]{16}|\d{9,12}|T\d{10})$/},
];
export const companyFor=(name='')=>deliveryCompanies.find(row=>name.toLowerCase().replace(/\s/g,'').startsWith(row.name.toLowerCase().replace(/\s/g,'')));
/** Known companies print spaces in their numbers; tracking pages need them removed. */
export const cleanTracking=(company:DeliveryCompany|undefined,value:string)=>company?value.replace(/\s/g,'').toUpperCase():value.trim();
