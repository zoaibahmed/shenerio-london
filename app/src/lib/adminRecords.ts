export type AdminRecord = {
  _id: string;
  name?: string;
  email?: string;
  status?: string;
  createdAt?: string;
  [key: string]: unknown;
};
export type RecordField = {key: string; label: string; type?: 'number' | 'date' | 'textarea' | 'media' | 'product' | 'countries'; help?: string; required?: boolean; max?: number};
export type RecordGroup = {title: string; description: string; fields: RecordField[]};
export const recordNames: Record<string, {title: string; singular: string; description: string; action?: string}> = {
  promotions: {title: 'Promotions', singular: 'promotion', description: 'Plan considered offers, manage their dates and review what customers will see.', action: 'Create promotion'},
  shipping: {title: 'Shipping', singular: 'delivery service', description: 'Define delivery destinations, rates and free-delivery thresholds.', action: 'Add delivery service'},
  announcements: {title: 'Announcements', singular: 'announcement', description: 'Manage the messages and links in your storefront announcement bar.', action: 'Add announcement'},
  reviews: {title: 'Reviews', singular: 'reviewed experience', description: 'Read customer experiences and verify permission before publication.', action: 'Add reviewed experience'},
  media: {title: 'Customer media', singular: 'customer contribution', description: 'Review original photographs and films with their consent and evidence.', action: 'Add customer media'},
  comparisons: {title: 'Before & After', singular: 'comparison', description: 'Compare original images and review evidence before publishing results.', action: 'Add comparison'},
  users: {title: 'Customers', singular: 'customer', description: 'A clear view of customer accounts, contact details and saved addresses.'},
  subscribers: {title: 'Newsletter', singular: 'subscriber', description: 'Manage subscriber records and recorded consent. Email campaign delivery is not connected.'},
  enquiries: {title: 'Contact enquiries', singular: 'enquiry', description: 'Read, resolve and reopen customer enquiries from one focused inbox.'},
  conversations: {title: 'Live chat', singular: 'conversation', description: 'Keep customer context, conversation history and your replies together.'},
  audit_logs: {title: 'Audit logs', singular: 'activity', description: 'A recorded history of who changed what, and when. Activity cannot be edited.'},
  settings: {title: 'Store preferences', singular: 'preference', description: 'Review the store preferences your team has explicitly configured.', action: 'Add preference'},
};
const evidence: RecordGroup = {title: 'Permission & evidence', description: 'Customer content stays private until these records have been reviewed.', fields: [
  {key: 'consentRecord', label: 'Consent reference', help: 'Reference the permission to publish this contribution.'},
  {key: 'evidenceRecord', label: 'Evidence reference', help: 'Reference the original submission and reviewed supporting evidence.'},
]};
export const recordGroups: Record<string, RecordGroup[]> = {
  promotions: [
    {title: 'Offer details', description: 'Give the offer a useful name and define the customer benefit.', fields: [
      {key: 'name', label: 'Promotion name', required: true}, {key: 'code', label: 'Discount code', help: 'The code customers enter at checkout, if this offer uses one.'},
      {key: 'discountPercent', label: 'Discount (%)', type: 'number', max: 100, help: '10 means 10% off. 100 means a full merchandise discount.'}, {key: 'minimumPence', label: 'Minimum spend (GBP)', type: 'number', help: 'Leave at zero when there is no minimum spend.'},
    ]},
    {title: 'Schedule', description: 'Times use the time zone of this browser. Both dates are required to publish.', fields: [
      {key: 'startsAt', label: 'Starts', type: 'date', help: 'Use a four-digit year, for example 2026.'}, {key: 'endsAt', label: 'Ends', type: 'date', help: 'Must be later than the start date.'},
    ]},
    {title: 'Customer message', description: 'Use approved offer copy and commercial terms.', fields: [{key: 'text', label: 'Popup message', type: 'textarea'}]},
  ],
  shipping: [
    {title: 'Delivery service', description: 'A clear name and the destinations you actually serve.', fields: [{key: 'name', label: 'Delivery service', required: true}, {key: 'countries', label: 'Eligible destinations', type: 'countries', required: true}]},
    {title: 'Delivery rates', description: 'Enter approved amounts in pounds. No delivery promise is generated automatically.', fields: [{key: 'amountPence', label: 'Delivery charge (GBP)', type: 'number', required: true}, {key: 'minimumPence', label: 'Free delivery threshold (GBP)', type: 'number', help: 'Zero means there is no free-delivery threshold.'}]},
  ],
  announcements: [{title: 'Announcement content', description: 'Keep the message under 180 characters. An optional schedule uses your local time.', fields: [{key: 'name', label: 'Announcement name', required: true}, {key: 'text', label: 'Announcement', type: 'textarea', required: true}, {key: 'url', label: 'Destination link', help: 'A local route such as /shop or a full HTTPS link.'}, {key: 'position', label: 'Display order', type: 'number', help: 'Lower numbers appear first.'},{key:'startsAt',label:'Starts (optional)',type:'date'},{key:'endsAt',label:'Ends (optional)',type:'date'}]}],
  reviews: [
    {title: 'Customer experience', description: 'Keep the original words and approved attribution.', fields: [{key: 'name', label: 'Customer attribution', required: true}, {key: 'productId', label: 'Related product', type: 'product'}, {key: 'text', label: 'Customer words', type: 'textarea', required: true}]}, evidence,
  ],
  media: [
    {title: 'Contribution details', description: 'Associate the original submission with the right product.', fields: [{key: 'name', label: 'Customer attribution', required: true}, {key: 'productId', label: 'Related product', type: 'product'}, {key: 'caption', label: 'Caption', type: 'textarea'}]},
    {title: 'Original media', description: 'Use the original secured submission link or approved media URL.', fields: [{key: 'image', label: 'Photograph URL', type: 'media'}, {key: 'video', label: 'Video URL', type: 'media'}]}, evidence,
  ],
  comparisons: [
    {title: 'Comparison details', description: 'Keep the original context and the relevant formulation together.', fields: [{key: 'name', label: 'Customer attribution', required: true}, {key: 'productId', label: 'Related product', type: 'product'}, {key: 'caption', label: 'Original routine context', type: 'textarea'}]},
    {title: 'Before & after images', description: 'Review both original images. Do not substitute illustrative product pictures for customer evidence.', fields: [{key: 'before', label: 'Before photograph URL', type: 'media'}, {key: 'after', label: 'After photograph URL', type: 'media'}]}, evidence,
  ],
  settings: [{title: 'Store preference', description: 'Use a recognisable name and an approved value. Do not store credentials here.', fields: [{key: 'name', label: 'Setting name', required: true}, {key: 'text', label: 'Setting value', type: 'textarea'}]}],
};
export function localDateInput(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value));
  if (!Number.isFinite(+date) || date.getFullYear() < 1 || date.getFullYear() > 9999) return '';
  const pad = (number: number) => String(number).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function parseLocalDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const parts = value.match(/\d+/g)!.map(Number), date = new Date(value);
  if (!Number.isFinite(+date) || parts[0] < 1 || date.getFullYear() !== parts[0] || date.getMonth() + 1 !== parts[1] || date.getDate() !== parts[2] || date.getHours() !== parts[3] || date.getMinutes() !== parts[4]) return null;
  return date;
}
export function recordValues(kind: string, record?: AdminRecord | null): Record<string, string> {
  return Object.fromEntries((recordGroups[kind] || []).flatMap(group => group.fields).map(field => {
    const value = record?.[field.key];
    return [field.key, field.type === 'date' ? localDateInput(value) : field.key.endsWith('Pence') ? String(typeof value === 'number' ? value / 100 : 0) : value === undefined || value === null ? (field.type === 'number' ? '0' : '') : String(value)];
  }));
}
export function validateRecord(kind: string, values: Record<string, string>, status: string) {
  const errors: Record<string, string> = {};
  for (const field of (recordGroups[kind] || []).flatMap(group => group.fields)) {
    const value = (values[field.key] || '').trim();
    if (field.required && !value) errors[field.key] = 'Complete this field.';
    if (value.length > 10000) errors[field.key] = 'Please shorten this field.';
    if (field.type === 'number' && value && (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > (field.max ?? 1000000))) errors[field.key] = field.key === 'discountPercent' ? 'Enter a discount from 0 to 100.' : 'Enter a valid non-negative amount.';
    if (field.key === 'position' && value && !Number.isSafeInteger(Number(value))) errors[field.key] = 'Enter a whole number for the display order.';
    if (field.type === 'date' && value && !parseLocalDate(value)) errors[field.key] = 'Enter a valid date and time with a four-digit year, for example 2026.';
    if (['url', 'image', 'video', 'before', 'after'].includes(field.key) && value && !/^(https:\/\/|\/(?!\/)|http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/api\/v1\/customer-assets\/)/.test(value)) errors[field.key] = 'Use a local path or a full HTTPS link.';
    if (field.type === 'countries' && value && value.split(',').some(code => !/^[A-Z]{2}$/.test(code.trim()))) errors[field.key] = 'Choose destinations using two-letter country codes.';
  }
  const start = parseLocalDate(values.startsAt || ''), end = parseLocalDate(values.endsAt || '');
  if(kind==='announcements'){
    if(values.text && values.text.trim().length>180)errors.text='Keep the announcement within 180 characters.';
    if(start&&end&&end<=start)errors.endsAt='Choose an end date after the start date.';
  }
  if (kind === 'promotions') {
    if (start && end && end <= start) errors.endsAt = 'Choose an end date after the start date.';
    if (status === 'approved') {
      if (!values.startsAt?.trim()) errors.startsAt = 'Choose a start date before publishing.';
      if (!values.endsAt?.trim()) errors.endsAt = 'Choose an end date before publishing.';
      if (!values.text?.trim()) errors.text = 'Add the approved offer message before publishing.';
    }
  }
  return errors;
}
export function recordPayload(kind: string, values: Record<string, string>, status: string, claimsApproved: boolean) {
  const body: Record<string, unknown> = {status};
  for (const field of (recordGroups[kind] || []).flatMap(group => group.fields)) {
    const value = (values[field.key] || '').trim();
    body[field.key] = field.type === 'date' ? (value ? parseLocalDate(value)?.toISOString() : '') : field.type === 'number' ? (field.key.endsWith('Pence') ? Math.round(Number(value || 0) * 100) : Number(value || 0)) : value;
  }
  if (['media', 'comparisons', 'reviews'].includes(kind)) body.claimsApproved = claimsApproved;
  return body;
}
export function activityLabel(value: unknown) {return String(value || 'Recorded activity').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());}
export function recordDate(value: unknown, withTime = false) {
  if (!value || !Number.isFinite(+new Date(String(value)))) return 'Not set';
  return new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', ...(withTime ? {timeStyle: 'short'} : {}), timeZone: 'Europe/London'}).format(new Date(String(value)));
}
