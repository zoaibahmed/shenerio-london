import { Building2, CreditCard, FileText, Mail, Settings2, ShieldCheck } from 'lucide-react';
import type { MarketCode } from './adminMarkets';

type Item = { page: string; label: string; market?: MarketCode };
type Group = { title: string; intro: string; icon: typeof Building2; items: Item[] };
export const settingsGroups: Group[] = [
  {title:'Store & Countries',intro:'Company details and how customers place an order.', icon:Building2,items:[
    {page:'Business information',label:'Business Details'},
    {page:'Market configuration',label:'United Kingdom Setup',market:'GB'},
    {page:'Market configuration',label:'Bangladesh Setup',market:'BD'},
    {page:'Checkout settings',label:'Checkout Preferences'},
  ]},
  {title:'Payments & Delivery',intro:'How customers pay and how orders reach them.', icon:CreditCard,items:[
    {page:'Payment methods',label:'Payment Providers'},
    {page:'Bank transfer',label:'Bank Transfer'},
    {page:'Cash on delivery',label:'Cash on Delivery',market:'BD'},
    {page:'Courier management',label:'Couriers'},
    {page:'Warehouses',label:'Warehouses and Pickup Addresses'},
    {page:'Shipping',label:'Delivery Rates'},
  ]},
  {title:'Customer Communication',intro:'Sender details, customer help and order updates.', icon:Mail,items:[
    {page:'Notifications',label:'Order Emails'},
    {page:'Support contact',label:'Customer Support Contact'},
    {page:'Notification preferences',label:'Notification Preferences'},
  ]},
  {title:'Policies & Compliance',intro:'Tax decisions and customer policies.', icon:FileText,items:[
    {page:'Taxes & currency',label:'Tax Setup'},
    {page:'Policies',label:'Returns and Refunds Policy'},
    {page:'Terms',label:'Terms and Conditions'},
    {page:'Privacy',label:'Privacy Policy'},
    {page:'Shipping policy',label:'Shipping Policy'},
  ]},
  {title:'Staff & Security',intro:'People, country access and sign-in protection.', icon:ShieldCheck,items:[
    {page:'Staff & permissions',label:'Team Members'},
    {page:'Roles',label:'Roles and Permissions'},
    {page:'Security',label:'Security and MFA'},
  ]},
  {title:'Advanced',intro:'Recorded activity and integration details.', icon:Settings2,items:[
    {page:'Audit logs',label:'Activity History'},
    {page:'Technical integrations',label:'Technical Integrations'},
    {page:'Diagnostics',label:'Diagnostics'},
  ]},
];
export const settingsDestinations=[...new Set(settingsGroups.flatMap(group=>group.items.map(item=>item.page)))];


