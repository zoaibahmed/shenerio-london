import { useEffect, useRef, useState } from 'react';
import { Paperclip, Send, X } from 'lucide-react';
import { attachmentAccept, attachmentHint, uploadAttachment, type Attachment } from '@/lib/attachments';
import AttachmentView from './AttachmentView';
import './Support.css';

export type ChatMessage = { sender: 'customer' | 'staff'; text: string; attachments?: Attachment[]; at: string };

/** A simple chat: messages in bubbles, and a box at the bottom to write, attach photos or videos, and send. */
export default function ChatThread({ messages, viewer, onSend, closed, closedNote, theirName }: {
  messages: ChatMessage[]; viewer: 'customer' | 'staff'; onSend: (text: string, attachments: Attachment[]) => Promise<void>;
  closed?: boolean; closedNote?: string; theirName: string;
}) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState<'' | 'upload' | 'send'>('');
  const [error, setError] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages.length]);
  const time = (value: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
  async function attach(chosen: FileList | null) {
    if (!chosen?.length) return;
    setError(''); setBusy('upload');
    const added: Attachment[] = [];
    try { for (const file of [...chosen].slice(0, 4 - files.length)) added.push(await uploadAttachment(file)); }
    catch (problem) { setError((problem as Error).message); }
    finally { setFiles(current => [...current, ...added]); setBusy(''); if (input.current) input.current.value = ''; }
  }
  async function send() {
    if (busy || (!text.trim() && !files.length)) return;
    setError(''); setBusy('send');
    try { await onSend(text.trim(), files); setText(''); setFiles([]); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(''); }
  }
  return <div className="chat">
    <ol className="chat-messages" ref={list} aria-label="Messages" aria-live="polite">
      {messages.map((message, index) => {
        const mine = message.sender === viewer;
        return <li key={index} className={'chat-message' + (mine ? ' chat-mine' : '')}>
          <span className="chat-author">{mine ? 'You' : message.sender === 'staff' ? theirName : theirName}</span>
          <div className="chat-bubble">
            {message.text && <p>{message.text}</p>}
            {!!message.attachments?.length && <div className="chat-files">{message.attachments.map(file => <AttachmentView key={file.id} file={file} />)}</div>}
          </div>
          <time dateTime={message.at}>{time(message.at)}</time>
        </li>;
      })}
    </ol>
    {closed ? <p className="chat-closed">{closedNote ?? 'This conversation is closed.'}</p> : <form className="chat-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      {files.length > 0 && <ul className="attachment-picker-list">{files.map(file => <li key={file.id}>
        <AttachmentView file={file} compact />
        <button type="button" className="attachment-remove" aria-label="Remove file" onClick={() => setFiles(files.filter(item => item.id !== file.id))}><X size={13} /></button>
      </li>)}</ul>}
      <div className="chat-input-row">
        <button type="button" className="chat-attach" title={attachmentHint} aria-label="Attach a photo or video" disabled={!!busy || files.length >= 4} onClick={() => input.current?.click()}>
          <Paperclip size={18} />
        </button>
        <textarea value={text} rows={1} maxLength={2000} placeholder={busy === 'upload' ? 'Uploading file…' : 'Write a message'} aria-label="Message"
          onChange={event => setText(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} />
        <button type="submit" className="chat-send" aria-label="Send message" disabled={!!busy || (!text.trim() && !files.length)}><Send size={17} /></button>
      </div>
      <input ref={input} type="file" hidden multiple accept={attachmentAccept} onChange={event => void attach(event.target.files)} />
      {error && <p className="attachment-error" role="alert">{error}</p>}
    </form>}
  </div>;
}
