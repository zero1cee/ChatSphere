import type { MessageAttachmentDTO } from '@chatsphere/shared';

import { apiUpload } from '@/lib/api-client';

export const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 5;
export const ALLOWED_ATTACHMENT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
]);

export const MAX_AVATAR_SIZE = 2 * 1024 * 1024;
export const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function uploadAttachment(file: File): Promise<MessageAttachmentDTO> {
  const data = await apiUpload<{ attachment: MessageAttachmentDTO }>('/api/attachments', file);
  return data.attachment;
}
