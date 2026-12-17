import {useEffect, useRef, useState, type FormEvent} from 'react';
import {ArrowLeft, Check, ImagePlus, Link2, Trash2, Upload, X} from 'lucide-react';
import {api, apiBase, sessionHeaders} from '@/lib/api';
import {readableError} from '@/lib/notifications';
import {AdminNotice, StatusBadge} from '@/components/admin/AdminUI';
import {useAdminConfirm} from '@/components/admin/useAdminConfirm';
import './AdminProductEditor.css';

export type EditableProduct = {
  _id: string; name: string; sku: string; slug: string; pricePence: number;
  stock: number; reserved?: number; weightGrams?: number | null; stockByLocation?: Record<string,number>; lastMovementAt?: string; status: string; image?: string; description?: string;
};
type Fields = {name: string; sku: string; slug: string; description: string; weight: string; status: string};
function slugify(value: string) {return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160);}
function safeImage(value: string) {
  if (!value) return true;
  if (value.startsWith('/assets/') && !value.includes('..')) return true;
  try {const url = new URL(value); return !url.username && !url.password && (url.protocol === 'https:' || (['localhost','127.0.0.1'].includes(url.hostname) && import.meta.env.DEV && url.protocol === 'http:' && url.pathname.startsWith('/api/v1/uploads/')));} catch {return false;}
}
function Photograph({source}: {source: string}) {
  const [failed, setFailed] = useState(false);
  return <div className="adm-product-photo-preview">{source && !failed ? <img src={source} alt="Product photograph preview" onError={() => setFailed(true)}/> : <div><ImagePlus size={32} strokeWidth={1.25}/><strong>{failed ? 'Photograph could not be previewed' : 'Your product photograph'}</strong><p>{failed ? 'Check the image link or choose another file.' : 'Add a clear photograph on a simple background.'}</p></div>}</div>;
}
export default function AdminProductEditor({product, onCancel, onComplete}: {product: EditableProduct | null; onCancel: () => void; onComplete: (message: string) => void}) {
  const [fields, setFields] = useState<Fields>({name: product?.name || '', sku: product?.sku || '', slug: product?.slug || '', description: product?.description || '', weight: product?.weightGrams ? String(product.weightGrams) : '', status: product?.status || 'draft'});
  const [mode, setMode] = useState<'upload' | 'link'>('upload'), [uploaded, setUploaded] = useState(product?.image || ''), [link, setLink] = useState(product?.image || ''), [linkPreview, setLinkPreview] = useState(product?.image || '');
  const [busy, setBusy] = useState(false), [uploading, setUploading] = useState(false), [error, setError] = useState(''), [photoMessage, setPhotoMessage] = useState(''), [errors, setErrors] = useState<Record<string,string>>({});
  const form = useRef<HTMLFormElement>(null), fileInput = useRef<HTMLInputElement>(null), slugTouched = useRef(!!product), request = useRef<AbortController | null>(null), active = useRef(true);
  const {confirm, dialog} = useAdminConfirm();
  // Keep pending uploads from applying to another product or a closed editor.
  useEffect(() => {active.current = true; return () => {active.current = false; request.current?.abort();};}, []);
  const image = (mode === 'upload' ? uploaded : link).trim(), preview = mode === 'upload' ? uploaded : linkPreview;
  function change(key: keyof Fields, value: string) {
    setFields(previous => ({...previous, [key]: value, ...(key === 'name' && !slugTouched.current ? {slug: slugify(value)} : {})}));
    if (key === 'slug') slugTouched.current = true;
    setErrors(previous => ({...previous, [key]: ''})); setError('');
  }
  async function upload(file?: File) {
    if (!file) return;
    setError(''); setPhotoMessage('');
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {setErrors(previous => ({...previous, image: 'Choose a JPEG, PNG or WebP photograph up to 5 MB.'})); if (fileInput.current) fileInput.current.value = ''; return;}
    setErrors(previous => ({...previous, image: ''})); setUploading(true);
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    try {
      const body = new FormData(); body.append('file', file);
      const response = await fetch(apiBase + '/uploads', {method: 'POST', headers: sessionHeaders(), body, signal: controller.signal});
      const result = await response.json();
      if (!response.ok) throw Error(Array.isArray(result.message) ? result.message.join(', ') : result.message || 'The photograph could not be uploaded.');
      if (active.current && !controller.signal.aborted) {setUploaded(result.url); setPhotoMessage('Photograph uploaded. Save the product to apply it.');}
    } catch (error) {if (active.current && !controller.signal.aborted) setErrors(previous => ({...previous, image: readableError(error)}));}
    finally {if (active.current && !controller.signal.aborted) setUploading(false); if (fileInput.current) fileInput.current.value = '';}
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || uploading) return;
    const invalid: Record<string,string> = {};
    if (!fields.name.trim()) invalid.name = 'Enter the product name.';
    if (!fields.sku.trim()) invalid.sku = 'Enter a unique SKU.';
    if (!/^[a-z0-9-]{1,160}$/.test(fields.slug)) invalid.slug = 'Use lowercase letters, numbers and hyphens.';
    if (fields.weight && (!/^\d+$/.test(fields.weight) || Number(fields.weight) < 1 || Number(fields.weight) > 1000000)) invalid.weight = 'Enter the packaged weight in whole grams.';
    if (!safeImage(image) || image.length > 2000) invalid.image = 'Use an HTTPS image link, an existing asset path or an uploaded photograph.';
    setErrors(invalid); setError('');
    const first = Object.keys(invalid)[0];
    if (first) {form.current?.querySelector<HTMLElement>('[name="' + first + '"]')?.focus(); return;}
    setBusy(true);
    try {
      await api('/admin/products' + (product ? '/' + product._id : ''), product ? 'PATCH' : 'POST', {name: fields.name.trim(), sku: fields.sku.trim(), slug: fields.slug, description: fields.description, image, status: fields.status, weightGrams: fields.weight ? Number(fields.weight) : null});
      onComplete('Product saved.');
    } catch (error) {if (active.current) setError(readableError(error));}
    finally {if (active.current) setBusy(false);}
  }
  async function remove() {
    if (!product || busy || uploading || !await confirm({title: 'Delete ' + product.name + '?', description: 'This removes the product from your catalogue and storefront. Past orders and inventory history are retained. Products with reserved stock cannot be deleted.', confirmLabel: 'Delete product', destructive: true})) return;
    setBusy(true); setError('');
    try {await api('/admin/products/' + product._id, 'DELETE'); onComplete('Product deleted. Past order records have been preserved.');}
    catch (error) {if (active.current) setError(readableError(error));}
    finally {if (active.current) setBusy(false);}
  }
  function input(key: keyof Fields, label: string, options: {type?: string; hint?: string; maxLength?: number; placeholder?: string} = {}) {
    return <div className="adm-product-field"><label htmlFor={'product-' + key}>{label}</label><input id={'product-' + key} name={key} type={options.type || 'text'} inputMode={key === 'weight' ? 'numeric' : undefined} value={fields[key]} onChange={event => change(key, event.target.value)} maxLength={options.maxLength || 200} placeholder={options.placeholder} disabled={busy || uploading} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? 'product-' + key + '-error' : options.hint ? 'product-' + key + '-hint' : undefined}/>{options.hint && <p id={'product-' + key + '-hint'}>{options.hint}</p>}{errors[key] && <span id={'product-' + key + '-error'} className="adm-product-field-error">{errors[key]}</span>}</div>;
  }
  return <div className="adm-product-workspace">{dialog}<button className="adm-product-back" onClick={onCancel} disabled={busy}><ArrowLeft size={15}/>All products</button><p className="adm-product-intro">{product ? 'Update the product details and photograph shared by both countries.' : 'Start with the essentials. You can save a draft before publishing.'}</p>{error && <AdminNotice error>{error}</AdminNotice>}
    <form ref={form} onSubmit={save} noValidate aria-busy={busy || uploading}>
      <div className="adm-product-layout"><div className="adm-product-main">
        <section className="adm-product-section"><header><h2>Shared product details</h2><p>The information customers see in your collection.</p></header>{input('name', 'Product name', {maxLength: 200, placeholder: 'e.g. Lumiclear Target Serum'})}<div className="adm-product-fields">{input('sku', 'Product code', {hint: 'Your unique product reference.', maxLength: 100})}{input('slug', 'URL handle', {hint: 'Used in the product page link.', maxLength: 160})}</div><div className="adm-product-field"><label htmlFor="product-description">Description</label><textarea id="product-description" name="description" rows={5} value={fields.description} onChange={event => change('description', event.target.value)} maxLength={10000} disabled={busy || uploading} placeholder="Describe the product using approved information."/><p>Use approved product information and ingredient claims.</p></div></section>
        <section className="adm-product-section"><header><h2>Selling price and stock</h2><p>Choose a country from Shared product details to edit its selling price or receive stock at a warehouse.</p></header><details><summary>More options</summary>{input('weight','Packaged weight (grams, optional)',{hint:'Used for weight-based delivery services.',maxLength:7})}</details></section>
      </div><aside className="adm-product-side">
        <section className="adm-product-section adm-product-media"><header><h2>Product photograph</h2><p>Upload a file or use an image link.</p></header><div className="adm-photo-options" role="group" aria-label="Photograph source"><button type="button" aria-pressed={mode === 'upload'} disabled={busy || uploading} onClick={() => {setMode('upload'); setErrors(previous => ({...previous, image: ''}));}}><Upload size={15}/>Upload photograph</button><button type="button" aria-pressed={mode === 'link'} disabled={busy || uploading} onClick={() => {setMode('link'); setErrors(previous => ({...previous, image: ''}));}}><Link2 size={15}/>Use image link</button></div>
          <Photograph key={preview} source={safeImage(preview) ? preview : ''}/>
          {mode === 'upload' ? <div className="adm-upload-control"><input ref={fileInput} className="sr-only" id="product-photograph" name="image" type="file" aria-describedby={errors.image ? "product-photo-error" : undefined} accept="image/jpeg,image/png,image/webp" disabled={busy || uploading} onChange={event => void upload(event.target.files?.[0])}/><label htmlFor="product-photograph" className="adm-upload-label" aria-disabled={busy || uploading}><ImagePlus size={17}/>{uploading ? 'Uploading photograph…' : uploaded ? 'Choose another photograph' : 'Choose photograph'}</label><p>JPEG, PNG or WebP · up to 5 MB</p></div> : <div className="adm-product-field"><label htmlFor="product-image-link">Image link</label><input id="product-image-link" name="image" type="text" inputMode="url" value={link} disabled={busy} onChange={event => {setLink(event.target.value); setErrors(previous => ({...previous, image: ''}));}} onBlur={() => setLinkPreview(link.trim())} placeholder="https://example.com/product.jpg" aria-invalid={!!errors.image} aria-describedby={errors.image ? "product-photo-error product-photo-help" : "product-photo-help"}/><p id="product-photo-help">Use a direct HTTPS image link. Preview updates when you leave this field.</p></div>}
          {errors.image && <p id="product-photo-error" className="adm-product-field-error" role="alert">{errors.image}</p>}{photoMessage && mode === 'upload' && <p className="adm-photo-success" role="status"><Check size={14}/>{photoMessage}</p>}{image && <button className="adm-product-remove-image" type="button" disabled={busy || uploading} onClick={() => {setUploaded(''); setLink(''); setLinkPreview(''); setPhotoMessage('');}}><X size={14}/>Remove photograph</button>}
        </section>
        <section className="adm-product-section"><header className="adm-publication-heading"><h2>Visibility</h2><StatusBadge value={fields.status}/></header><label htmlFor="product-status">Publication</label><select id="product-status" name="status" value={fields.status} onChange={event => change('status', event.target.value)} disabled={busy || uploading}><option value="draft">Draft — keep private</option><option value="published">Published — show in the shop</option><option value="archived">Archived — hide from the shop</option></select><p className="adm-product-visibility-note">{fields.status === 'published' ? 'Customers can discover this product. It is purchasable only when stock is available.' : fields.status === 'archived' ? 'Hidden from the shop. Its records remain available to your team.' : 'Visible only to your team until you publish.'}</p></section>
      </aside></div><footer className="adm-product-actions"><p>{uploading ? 'Wait for the photograph to finish uploading.' : 'Changes take effect when you save.'}</p><button type="button" className="adm-button" onClick={onCancel} disabled={busy}>Cancel</button><button className="adm-button-primary" disabled={busy || uploading}>{busy ? 'Saving…' : 'Save product'}</button></footer>
    </form>{product && <section className="adm-product-delete"><div><h2>Remove this product</h2><p>Remove it from the catalogue while preserving past order records.</p></div><button className="adm-button-danger" disabled={busy || uploading} onClick={() => void remove()}><Trash2 size={15}/>Delete product</button></section>}
  </div>;
}
