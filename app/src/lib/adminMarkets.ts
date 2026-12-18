export const marketNames = { GB: 'United Kingdom', BD: 'Bangladesh' } as const;
export type MarketCode = keyof typeof marketNames;
export type MarketSelection = MarketCode | 'all' | 'global';
export const marketRoles = ['products','orders','returns','operations','inventory','support','marketing','finance','developer'] as const;
export type MarketAccess = { owner: boolean; globalAccess: boolean; reviewWorkspace:boolean; clientReview?:boolean; capabilities: Partial<Record<MarketCode, string[]>>; markets: MarketCode[]; access: Partial<Record<MarketCode, string[]>> };
export type MarketRecordFocus = {
  productId?:string; warehouseId?:string; lotId?:string; batch?:string; orderId?:string; returnId?:string;
  from?:string; to?:string; dataset?:'production'|'sandbox'|'all'; attention?:boolean; captured?:boolean;
  section?:'batches'|'history'|'receive'|'price'|'product'|'shipment'|'payment'|'transaction';
};
export type MarketNavigation = (code:MarketCode,page:string,queue?:string,record?:MarketRecordFocus)=>void;

export const roleDescriptions: Record<string,[string,string]> = {
  operations: ['Operations manager','Manage fulfilment, returns, warehouses and stock. Review enquiry counts and delivery setup.'],
  inventory: ['Inventory manager','Receive and adjust domestic stock. Pick and pack orders in your country.'],
  products: ['Product manager','Edit local descriptions, image links and visibility drafts. Set approved local prices. The owner approves publication and manages shared products.'],
  orders: ['Order manager','Process and dispatch domestic orders. Verify before opening delivery addresses.'],
  returns: ['Returns & Refunds Manager','Review returns and the related payment. Record inspection results for the owner to approve.'],
  support: ['Customer support','Review masked customer records and manage domestic enquiries.'],
  finance: ['Finance manager','Review local payments, COD records and analytics. Live collection and refund settlement require approved arrangements.'],
  marketing: ['Marketing manager','Draft domestic promotions for owner approval.'],
  developer: ['Restricted developer','View assigned market setup status.'],
};
