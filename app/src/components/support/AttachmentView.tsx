import { useEffect, useState } from 'react';
import { ImageOff, Play } from 'lucide-react';
import { attachmentUrl, type Attachment } from '@/lib/attachments';
import './Support.css';

/** Shows a private photo or video. Click a photo to see it large. */
export default function AttachmentView({ file, compact = false }: { file: Attachment; compact?: boolean }) {
  const [state, setState] = useState<{ id: string; url?: string; failed?: boolean }>({ id: '' });
  const [large, setLarge] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url = '';
    attachmentUrl(file.id, controller.signal).then(value => { url = value; setState({ id: file.id, url: value }); })
      .catch(() => { if (!controller.signal.aborted) setState({ id: file.id, failed: true }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [file.id]);
  const ready = state.id === file.id ? state : undefined;
  const video = file.mime === 'video/mp4';
  if (ready?.failed) return <span className="attachment attachment-missing"><ImageOff size={18} aria-hidden="true" /><small>Unavailable</small></span>;
  if (!ready?.url) return <span className="attachment attachment-loading" role="status" aria-label="Loading file" />;
  return <>
    {video ? <video className={'attachment' + (compact ? ' attachment-compact' : '')} src={ready.url} controls={!compact} preload="metadata" aria-label={file.name ?? 'Video'} />
      : <button type="button" className={'attachment' + (compact ? ' attachment-compact' : '')} onClick={() => setLarge(true)} aria-label={'Open photo ' + (file.name ?? '')}>
        <img src={ready.url} alt={file.name ?? 'Photo'} />
      </button>}
    {video && compact && <Play className="attachment-play" size={16} aria-hidden="true" />}
    {large && <div className="attachment-lightbox" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setLarge(false)}
      onKeyDown={event => { if (event.key === 'Escape') setLarge(false); }}>
      <img src={ready.url} alt={file.name ?? 'Photo'} />
      <button type="button" autoFocus onClick={() => setLarge(false)}>Close</button>
    </div>}
  </>;
}
