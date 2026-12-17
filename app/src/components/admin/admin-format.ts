export const adminMoney=(pence:number,currency = 'GBP')=>new Intl.NumberFormat('en-GB',{style:'currency',currency}).format(pence/100);
export const adminDate=(date?:string,timeZone='Europe/London')=>date?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone}).format(new Date(date)):'—';
const monthDay=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
export const adminMonthDay=(date:string)=>monthDay.format(new Date(date+'T00:00:00Z'));
