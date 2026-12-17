import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowRight, Eye, FileText, Megaphone } from 'lucide-react';
import { api, apiBase, sessionHeaders } from '@/lib/api';
import { editorialDefaults } from '@/data/editorialDefaults';
import type { EditorialContent, EditorialSection } from '@/lib/editorialContent';
import { AdminNotice, AdminSkeleton, StatusBadge } from '@/components/admin/AdminUI';
import CountryRecordDrawer from '@/components/admin/CountryRecordDrawer';
import { useAdminConfirm } from '@/components/admin/useAdminConfirm';
import './EditorialAdmin.css';

type RecordValue = {
  revision: number; draft: EditorialContent | null; published: EditorialContent | null;
  unpublished?: boolean; history: { revision: number; at: string; draft: EditorialContent | null }[];
};
type Action = 'save' | 'publish' | 'unpublish' | 'restore';
const labels: Record<string, string> = {
  'homepage-campaign': 'Homepage campaign', 'our-story': 'Our Story', 'our-future': 'Our Future',
  'founders-letter': 'Our Founder', 'formulation-note': 'A Note on Our Formulations',
  'ingredient-atlas': 'Ingredient Atlas', 'newsletter-home': 'Homepage newsletter',
  'newsletter-popup': 'Newsletter popup', footer: 'Footer and social links',
};
const messages: Record<Action, string> = {
  save: 'Draft saved.', publish: 'Reviewed content published.', unpublish: 'Published changes withdrawn.', restore: 'Earlier draft restored.',
};
const confirmations = {
  publish: { title: 'Publish reviewed content?', description: 'Confirm the copy, claims and image rights before this version appears on the store.', confirmLabel: 'Publish content' },
  unpublish: { title: 'Withdraw this version?', description: 'The storefront will use its approved defaults where available.', confirmLabel: 'Withdraw changes' },
  restore: { title: 'Restore this draft?', description: 'Restore an earlier draft for review before publishing it.', confirmLabel: 'Restore draft' },
};
const initialKey = 'homepage-campaign';

export default function EditorialAdmin({ open, managePolicies }: { open: (page: string) => void; managePolicies?: boolean }) {
  const [key, setKey] = useState(initialKey);
  const [row, setRow] = useState<RecordValue | null>(null);
  const [draft, setDraft] = useState(editorialDefaults[initialKey]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [approval, setApproval] = useState('');
  const dirty = useRef(false);
  const { confirm, dialog } = useAdminConfirm();

  useEffect(() => {
    const controller = new AbortController();
    void api<RecordValue>('/admin/editorial/' + key, 'GET', undefined, {}, controller.signal)
      .then(value => {
        setRow(value);
        setDraft(value.draft ?? value.published ?? editorialDefaults[key]);
        dirty.current = false;
      })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [key]);

  function change(value: EditorialContent) {
    setDraft(value);
    dirty.current = true;
    setMessage('');
    setReviewed(false);
  }
  async function leaveDraft() {
    return !dirty.current || await confirm({ title: 'Leave this draft?', description: 'Save your draft to keep your changes.', confirmLabel: 'Leave draft' });
  }
  async function select(next: string) {
    if (next === key || !await leaveDraft()) return;
    setLoading(true);
    setKey(next);
    setRow(null);
    setError('');
    setReviewed(false);
    setApproval('');
    setMessage('');
  }
  async function navigate(page: string) {
    if (await leaveDraft()) open(page);
  }
  async function action(kind: Action, revision?: number) {
    if (!row || busy || kind !== 'save' && !await confirm(confirmations[kind])) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const path = kind === 'save' ? '' : kind === 'restore' ? '/restore/' + revision : '/' + kind;
      const result = await api<RecordValue>('/admin/editorial/' + key + path, kind === 'save' ? 'PUT' : 'POST',
        kind === 'save' ? { revision: row.revision, content: draft } : { revision: row.revision, reviewed, approvalReference: approval });
      setRow(result);
      setDraft(result.draft ?? editorialDefaults[key]);
      dirty.current = false;
      setReviewed(false);
      setMessage(messages[kind]);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function upload(event: ChangeEvent<HTMLInputElement>, index: number) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const data = new FormData();
      data.append('file', file);
      const response = await fetch(apiBase + '/uploads', { method: 'POST', headers: sessionHeaders(), body: data });
      const result = await response.json();
      if (!response.ok) throw Error(result.message || 'Upload failed');
      change({ ...draft, images: draft.images.map((image, i) => i === index ? { ...image, src: result.url } : image) });
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  function updateSection(index: number, patch: Partial<EditorialSection>) {
    change({ ...draft, sections: draft.sections.map((section, i) => i === index ? { ...section, ...patch } : section) });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void action('save');
  }

  const hero = key === 'homepage-campaign';
  const footer = key === 'footer';
  const atlas = key === 'ingredient-atlas';
  return <div className="adm-editorial">
    {dialog}
    <div className="market-card website-content-intro">
      <div><h2>Manage the storefront</h2><p>Preview and review changes before publishing. Drafts are visible to authorised staff only.</p></div>
      <div className="country-row-actions">
        <button type="button" className="adm-button" disabled={busy} onClick={() => void navigate('Announcements')}><Megaphone size={16} /> Announcement bar</button>
        {managePolicies && <button type="button" className="adm-button" disabled={busy} onClick={() => void navigate('Support contact')}>Support contacts</button>}
      </div>
    </div>
    {managePolicies && <details className="market-card website-policy-links"><summary><FileText size={16} /> Customer policies</summary>
      <div className="country-row-actions">{[['Privacy', 'Privacy Policy'], ['Terms', 'Terms and Conditions'], ['Shipping policy', 'Shipping Policy'], ['Policies', 'Returns and Refunds']].map(([page, label]) =>
        <button key={page} type="button" className="adm-text-button" disabled={busy} onClick={() => void navigate(page)}>{label}<ArrowRight size={14} /></button>)}</div>
    </details>}
    <div className="adm-editorial-selector"><label htmlFor="editorial-key">Choose content</label>
      <select id="editorial-key" value={key} onChange={event => void select(event.target.value)} disabled={busy}>
        {Object.keys(editorialDefaults).map(id => <option key={id} value={id}>{labels[id] ?? editorialDefaults[id].title}</option>)}
      </select>
      <StatusBadge value={row?.unpublished ? 'archived' : row?.published ? 'published' : 'draft'} />
    </div>
    {error && <AdminNotice error>{error}</AdminNotice>}{message && <AdminNotice>{message}</AdminNotice>}
    {loading ? <AdminSkeleton label="Loading storefront content" /> : row && <div className="adm-editorial-layout">
      <form id="editorial-form" onSubmit={submit}>
        <fieldset disabled={busy}>
          {!hero && !atlas && <section className="adm-form-section">
            <h2>{footer ? 'Brand description' : 'Opening'}</h2>
            {!footer && <><label>Title<input value={draft.title} maxLength={200} required onChange={event => change({ ...draft, title: event.target.value })} /></label>
              <label>Supporting heading<input value={draft.subtitle} maxLength={500} onChange={event => change({ ...draft, subtitle: event.target.value })} /></label></>}
            <label>{footer ? 'Footer description' : 'Introduction'}<textarea value={draft.intro} maxLength={2000} onChange={event => change({ ...draft, intro: event.target.value })} rows={3} /></label>
          </section>}
          {draft.sections.map((section, index) => <details className="adm-form-section website-content-fields" key={index} open={hero ? index === 0 : undefined}>
            <summary>{hero ? 'Campaign ' + (index + 1) : footer ? index < 4 ? 'Customer Care link ' + (index + 1) : 'Social link ' + (index - 3) : section.heading || 'Section ' + (index + 1)}</summary>
            <label>{footer ? 'Link name' : hero ? 'Headline' : 'Heading'}<input value={section.heading} maxLength={hero ? 88 : footer ? 56 : 300}
              placeholder={footer && index >= 4 ? 'Instagram' : undefined} onChange={event => updateSection(index, { heading: event.target.value })} /></label>
            <label>{footer ? 'Link address' : hero ? 'Short line above headline' : 'Section introduction'}<input value={section.subheading} maxLength={hero ? 80 : 500}
              placeholder={footer ? index < 4 ? '/shipping-delivery' : 'https://www.instagram.com/your-brand/' : undefined} onChange={event => updateSection(index, { subheading: event.target.value })} /></label>
            {!footer && <label>{hero ? 'Description' : 'Paragraphs'}<textarea rows={hero ? 3 : 6} maxLength={hero ? 220 : undefined} value={section.paragraphs.join('\n\n')}
              onChange={event => updateSection(index, { paragraphs: event.target.value.split('\n\n') })} /></label>}
          </details>)}
          {draft.images.length > 0 && <section className="adm-form-section"><h2>Photographs</h2>
            {draft.images.map((image, index) => <div className="adm-editorial-image" key={image.slot}>
              <div>{image.src ? <img src={image.src} alt={image.alt || 'Image preview'} /> : <span>No image selected</span>}<span>{image.slot.replaceAll('-', ' ')}</span></div>
              <div><label>Image link<input value={image.src} onChange={event => change({ ...draft, images: draft.images.map((item, i) => i === index ? { ...item, src: event.target.value } : item) })} /></label>
                <label>Or upload a photograph<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => void upload(event, index)} /></label>
                <label>Alternative text<input value={image.alt} onChange={event => change({ ...draft, images: draft.images.map((item, i) => i === index ? { ...item, alt: event.target.value } : item) })} /></label>
                {!hero && !atlas && key !== 'newsletter-popup' && <label>Caption<input value={image.caption} onChange={event => change({ ...draft, images: draft.images.map((item, i) => i === index ? { ...item, caption: event.target.value } : item) })} /></label>}
              </div>
            </div>)}
          </section>}
        </fieldset>
      </form>
      <aside>
        <section className="adm-form-section"><h2>Publication</h2>
          <p>{row.published ? 'Published content is live on the store.' : 'The store uses the currently approved default where available.'}</p>
          <div className="country-row-actions">
            <button className="adm-button-primary" type="submit" form="editorial-form" disabled={busy}>Save draft</button>
            <button className="adm-button" type="button" onClick={() => setPreview(true)}><Eye size={16} /> Preview draft</button>
          </div>
          <label className="adm-editorial-review"><input type="checkbox" checked={reviewed} disabled={busy} onChange={event => setReviewed(event.target.checked)} /> Copy, claims and image rights reviewed</label>
          <label>Approval reference<input value={approval} onChange={event => setApproval(event.target.value)} placeholder="Review or sign-off reference" /></label>
          <button className="adm-button" type="button" disabled={busy || dirty.current || !row.draft || !reviewed || approval.trim().length < 3}
            onClick={() => void action('publish')}>Publish reviewed content</button>
          {row.published && <button className="adm-text-button" type="button" disabled={busy} onClick={() => void action('unpublish')}>Withdraw published changes</button>}
        </section>
        {row.history.length > 0 && <details className="adm-form-section website-content-fields"><summary>Earlier revisions</summary><ul>
          {[...row.history].reverse().map(item => <li key={item.revision}>Revision {item.revision} <button className="adm-text-button" type="button"
            disabled={busy || !item.draft} onClick={() => void action('restore', item.revision)}>Restore draft</button></li>)}
        </ul></details>}
      </aside>
    </div>}
    {preview && <CountryRecordDrawer title={draft.title} description="Private draft preview" close={() => setPreview(false)}>
      {draft.subtitle && <h3>{draft.subtitle}</h3>}{draft.intro && <p>{draft.intro}</p>}
      <div className="website-preview-images">{draft.images.filter(image => image.src).map(image => <img key={image.slot} src={image.src} alt={image.alt} />)}</div>
      {draft.sections.filter(section => section.heading || section.subheading || section.paragraphs.some(Boolean)).map((section, index) => <section key={index}>
        <h3>{section.heading}</h3>{section.subheading && <p>{section.subheading}</p>}
        {section.paragraphs.filter(Boolean).map((paragraph, i) => <p key={i}>{paragraph}</p>)}
      </section>)}
    </CountryRecordDrawer>}
  </div>;
}
