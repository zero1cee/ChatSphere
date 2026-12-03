import { fileTypeFromBuffer } from 'file-type';

import { AppError } from '../../lib/errors.js';
import {
  allowedAvatarTypes,
  avatarStorageKey,
  createAvatarFileName,
  deleteObject,
  getObjectBytes,
  uploadObject,
} from '../../lib/storage.js';

export async function validateAvatarImage(buffer: Buffer): Promise<string> {
  if (buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'That image is empty.');
  }

  const detected = await fileTypeFromBuffer(buffer);

  if (!detected || !allowedAvatarTypes.has(detected.mime)) {
    throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Choose a JPEG, PNG, or WebP image.');
  }

  return detected.mime;
}

export async function uploadAvatarObject(buffer: Buffer): Promise<{
  avatarUrl: string;
  storageKey: string;
}> {
  const mimeType = await validateAvatarImage(buffer);
  const fileName = createAvatarFileName(mimeType);
  const storageKey = avatarStorageKey(fileName);

  await uploadObject({
    storageKey,
    body: buffer,
    contentType: mimeType,
  });

  return {
    avatarUrl: `/api/avatars/${fileName}`,
    storageKey,
  };
}

export async function readAvatarObject(fileName: string): Promise<{
  body: Buffer;
  contentType: string;
}> {
  const object = await getObjectBytes(avatarStorageKey(fileName));

  if (!object) {
    throw new AppError(404, 'AVATAR_NOT_FOUND', 'Avatar not found.');
  }

  return object;
}

export async function deleteAvatarObjectBestEffort(storageKey: string | null): Promise<void> {
  if (!storageKey) {
    return;
  }

  await deleteObject(storageKey).catch(() => undefined);
}
