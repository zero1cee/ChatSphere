import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import { env } from '../config/env.js';

const s3 = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  },
});

function safeExtension(fileName: string): string {
  return extname(fileName)
    .slice(0, 16)
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '');
}

const avatarExtensions: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function createAttachmentKey(userId: string, fileName: string): string {
  return `${userId}/${randomUUID()}${safeExtension(fileName)}`;
}

export function createAvatarFileName(mimeType: string): string {
  const ext = avatarExtensions[mimeType] ?? '.png';
  return `${randomUUID()}${ext}`;
}

export function avatarStorageKey(fileName: string): string {
  return `avatars/${fileName}`;
}

export function extractAvatarStorageKey(avatarUrl: string | null | undefined): string | null {
  if (!avatarUrl?.startsWith('/api/avatars/')) {
    return null;
  }

  const fileName = avatarUrl.slice('/api/avatars/'.length);
  return /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(fileName) ? avatarStorageKey(fileName) : null;
}

export async function uploadObject(input: {
  storageKey: string;
  body: Buffer;
  contentType: string;
}): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: input.storageKey,
      Body: input.body,
      ContentType: input.contentType,
      ContentLength: input.body.length,
    }),
  );
}

export async function getObjectBytes(storageKey: string): Promise<{
  body: Buffer;
  contentType: string;
} | null> {
  try {
    const response = await s3.send(
      new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: storageKey,
      }),
    );

    if (!response.Body) {
      return null;
    }

    const bytes = await response.Body.transformToByteArray();
    return {
      body: Buffer.from(bytes),
      contentType: response.ContentType ?? 'application/octet-stream',
    };
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number }; name?: string }).$metadata
      ?.httpStatusCode;
    const name = (error as { name?: string }).name;

    if (status === 404 || name === 'NoSuchKey' || name === 'NotFound') {
      return null;
    }

    throw error;
  }
}

export function getAttachmentUrl(storageKey: string): Promise<string> {
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: storageKey,
    }),
    { expiresIn: env.S3_URL_TTL_SECONDS },
  );
}

export const allowedAttachmentTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
]);

export const allowedAvatarTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const attachmentFileSizeLimit = env.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024;
export const avatarFileSizeLimit = 2 * 1024 * 1024;

export async function deleteObject(storageKey: string): Promise<void> {
  await s3.send(
    new DeleteObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: storageKey,
    }),
  );
}

export async function deleteObjectsBestEffort(storageKeys: string[]): Promise<void> {
  if (storageKeys.length === 0) {
    return;
  }

  await Promise.allSettled(storageKeys.map((storageKey) => deleteObject(storageKey)));
}
