import { useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { attachmentAccept, attachmentHint, uploadAttachment, type Attachment } from '@/lib/attachments';
import AttachmentView from './AttachmentView';

/** Add photos or short videos. Each file uploads straight away and shows a preview. */
export default function AttachmentPicker({ files, onChange, max = 4, label = 'Add photos or a video', disabled }: {
  files: Attachment[]; onChange: (files: Attachment[]) => void; max?: number; label?: string; disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function add(list: FileList | null) {
    if (!list?.length) return;
    setError('');
    setBusy(true);
    const added: Attachment[] = [];
    try {
      for (const file of [...list].slice(0, max - files.length)) added.push(await uploadAttachment(file));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
      onChange([...files, ...added]);
      if (input.current) input.current.value = '';
    }
  }
  return <div className="attachment-picker">
    {files.length > 0 && <ul className="attachment-picker-list">{files.map(file => <li key={file.id}>
      <AttachmentView file={file} compact />
      <button type="button" className="attachment-remove" aria-label="Remove file" onClick={() => onChange(files.filter(item => item.id !== file.id))}><X size={13} /></button>
    </li>)}</ul>}
    {files.length < max && <button type="button" className="attachment-add" disabled={busy || disabled} onClick={() => input.current?.click()}>
      <Paperclip size={16} aria-hidden="true" />{busy ? 'Uploading…' : label}
    </button>}
    <input ref={input} type="file" hidden accept={attachmentAccept} multiple onChange={event => void add(event.target.files)} />
    <small className="attachment-hint">{attachmentHint} Up to {max} files.</small>
    {error && <p className="attachment-error" role="alert">{error}</p>}
  </div>;
}
