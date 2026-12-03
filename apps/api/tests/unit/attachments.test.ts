import { describe, expect, it } from 'vitest';

import { AppError } from '../../src/lib/errors.js';
import { validateAttachmentContent } from '../../src/modules/attachments/attachments.service.js';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
  'base64',
);

describe('attachment magic-byte validation', () => {
  it('accepts valid PNG and UTF-8 plain text payloads', async () => {
    await expect(validateAttachmentContent('image/png', TINY_PNG)).resolves.toBe('image/png');
    await expect(
      validateAttachmentContent('text/plain', Buffer.from('Hello, ChatSphere!\n', 'utf8')),
    ).resolves.toBe('text/plain');
  });

  it('rejects spoofed MIME types that do not match buffer contents', async () => {
    await expect(
      validateAttachmentContent('image/png', Buffer.from('<script>alert(1)</script>', 'utf8')),
    ).rejects.toBeInstanceOf(AppError);

    await expect(validateAttachmentContent('application/pdf', TINY_PNG)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE_TYPE',
    });
  });

  it('rejects binary payloads masquerading as plain text', async () => {
    await expect(validateAttachmentContent('text/plain', TINY_PNG)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE_TYPE',
    });

    await expect(
      validateAttachmentContent('text/plain', Buffer.from([0x41, 0x00, 0x42])),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
  });
});
