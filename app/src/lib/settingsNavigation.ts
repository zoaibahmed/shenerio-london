import { Building2, CreditCard, FileText, Mail, ShieldCheck } from 'lucide-react';
import type { MarketCode } from './adminMarkets';

type Item = { page: string; label: string; market?: MarketCode };
type Group = { title: string; intro: string; icon: typeof Building2; items: Item[] };
/** The settings the store uses today. Pages not listed here stay reachable from their own links. */
export const settingsGroups: Group[] = [
  {title:'Your store',intro:'Company details and how customers place an order.', icon:Building2,items:[
    {page:'Business information',label:'Business Details'},
    {page:'Market configuration',label:'United Kingdom Setup',market:'GB'},
    {page:'Checkout settings',label:'Checkout Options'},
  ]},
  {title:'Payments & Delivery',intro:'How customers pay and how orders reach them.', icon:CreditCard,items:[
    {page:'Payment methods',label:'Card Payments (turn on or off)',market:'GB'},
    {page:'Courier management',label:'Couriers',market:'GB'},
    {page:'Shipping',label:'Delivery Rates',market:'GB'},
    {page:'Warehouses',label:'Pickup Address',market:'GB'},
  ]},
  {title:'Customer Emails & Help',intro:'Order emails and how customers contact you.', icon:Mail,items:[
    {page:'Notifications',label:'Order Emails'},
    {page:'Notification preferences',label:'Which Emails to Send'},
    {page:'Support contact',label:'Customer Support Contact'},
  ]},
  {title:'Policies',intro:'What customers agree to and read before buying.', icon:FileText,items:[
    {page:'Policies',label:'Returns and Refunds Policy'},
    {page:'Terms',label:'Terms and Conditions'},
    {page:'Privacy',label:'Privacy Policy'},
    {page:'Shipping policy',label:'Delivery Policy'},
    {page:'Taxes & currency',label:'Tax Setup',market:'GB'},
  ]},
  {title:'Your Account & Team',intro:'Your password and the people who help run the store.', icon:ShieldCheck,items:[
    {page:'Change password',label:'Change Your Password'},
    {page:'Staff & permissions',label:'Team Members'},
  ]},
];
/** Kept working for links elsewhere in Admin, but hidden from Store Settings for now. */
const otherSettingsPages = ['Bank transfer','Cash on delivery','Roles','Security','Audit logs','Technical integrations','Diagnostics'];
export const settingsDestinations=[...new Set([...settingsGroups.flatMap(group=>group.items.map(item=>item.page)),...otherSettingsPages])];
