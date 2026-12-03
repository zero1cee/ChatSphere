import { describe, expect, it } from 'vitest';

import { AppError } from '../../src/lib/errors.js';
import { createAvatarFileName, extractAvatarStorageKey } from '../../src/lib/storage.js';
import { validateAvatarImage } from '../../src/modules/avatars/avatars.service.js';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
  'base64',
);

describe('avatar helpers and validation', () => {
  it('accepts supported avatar image magic bytes', async () => {
    await expect(validateAvatarImage(TINY_PNG)).resolves.toBe('image/png');
  });

  it('rejects empty or non-image buffers for avatars', async () => {
    await expect(validateAvatarImage(Buffer.alloc(0))).rejects.toMatchObject({
      code: 'EMPTY_FILE',
    });

    await expect(validateAvatarImage(Buffer.from('plain text', 'utf8'))).rejects.toBeInstanceOf(
      AppError,
    );
  });

  it('builds and parses avatar storage keys safely', () => {
    const fileName = createAvatarFileName('image/png');
    expect(fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(extractAvatarStorageKey(`/api/avatars/${fileName}`)).toBe(`avatars/${fileName}`);
    expect(extractAvatarStorageKey('/api/avatars/../secret.png')).toBeNull();
    expect(extractAvatarStorageKey('https://example.com/avatar.png')).toBeNull();
    expect(extractAvatarStorageKey(null)).toBeNull();
  });
});
