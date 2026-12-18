import { apiBase, sessionHeaders } from './api';

export type Attachment = { id: string; mime: string; name?: string };
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
export const attachmentAccept = 'image/jpeg,image/png,image/webp,video/mp4';
export const attachmentHint = 'Photos up to 5 MB or short MP4 videos up to 15 MB.';

export function checkAttachment(file: File) {
  const video = file.type === 'video/mp4';
  if (!video && !imageTypes.includes(file.type)) return 'Use a JPEG, PNG or WebP photo, or an MP4 video.';
  if (file.size > (video ? 15 : 5) * 1024 * 1024) return video ? 'Videos must be 15 MB or smaller.' : 'Photos must be 5 MB or smaller.';
  return '';
}

export async function uploadAttachment(file: File): Promise<Attachment> {
  const problem = checkAttachment(file);
  if (problem) throw Error(problem);
  const data = new FormData();
  data.append('file', file);
  const response = await fetch(apiBase + '/support/attachments', { method: 'POST', headers: sessionHeaders(), body: data });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.message || 'The file could not be uploaded.');
  return result as Attachment;
}

export async function attachmentUrl(id: string, signal?: AbortSignal) {
  const response = await fetch(apiBase + '/support/attachments/' + id, { headers: sessionHeaders(), signal });
  if (!response.ok) throw Error('Preview unavailable');
  return URL.createObjectURL(await response.blob());
}
