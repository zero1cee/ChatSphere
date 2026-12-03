import type { MessageAttachmentDTO } from '@chatsphere/shared';
import { fileTypeFromBuffer } from 'file-type';

import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import {
  allowedAttachmentTypes,
  createAttachmentKey,
  deleteObject,
  getAttachmentUrl,
  uploadObject,
} from '../../lib/storage.js';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export async function validateAttachmentContent(
  declaredMimeType: string,
  buffer: Buffer,
): Promise<string> {
  if (!allowedAttachmentTypes.has(declaredMimeType)) {
    throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Choose an image, PDF, or plain text file.');
  }

  const detected = await fileTypeFromBuffer(buffer);

  if (declaredMimeType === 'text/plain') {
    if (detected || buffer.includes(0)) {
      throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Choose an image, PDF, or plain text file.');
    }

    try {
      utf8Decoder.decode(buffer);
    } catch {
      throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Choose an image, PDF, or plain text file.');
    }

    return 'text/plain';
  }

  if (
    !detected ||
    !allowedAttachmentTypes.has(detected.mime) ||
    detected.mime !== declaredMimeType
  ) {
    throw new AppError(
      400,
      'UNSUPPORTED_FILE_TYPE',
      'File contents do not match the declared file type.',
    );
  }

  return detected.mime;
}

export async function createAttachment(input: {
  userId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  buffer: Buffer;
}): Promise<MessageAttachmentDTO> {
  if (input.fileSize <= 0) {
    throw new AppError(400, 'EMPTY_FILE', 'That file is empty.');
  }

  const verifiedMimeType = await validateAttachmentContent(input.mimeType, input.buffer);

  const fileName = input.fileName
    .replace(/[^\w.\- ()]/g, '')
    .trim()
    .slice(0, 255);
  const storageKey = createAttachmentKey(input.userId, fileName || 'attachment');

  await uploadObject({
    storageKey,
    body: input.buffer,
    contentType: verifiedMimeType,
  });

  try {
    const attachment = await prisma.messageAttachment.create({
      data: {
        uploadedById: input.userId,
        storageKey,
        fileName: fileName || 'attachment',
        mimeType: verifiedMimeType,
        fileSize: input.fileSize,
      },
    });

    return {
      id: attachment.id,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      fileSize: attachment.fileSize,
      url: await getAttachmentUrl(attachment.storageKey),
    };
  } catch (error) {
    await deleteObject(storageKey).catch(() => undefined);
    throw error;
  }
}

function isMissingObjectError(error: unknown): boolean {
  const status = (error as { $metadata?: { httpStatusCode?: number }; name?: string }).$metadata
    ?.httpStatusCode;
  const name = (error as { name?: string }).name;
  return status === 404 || name === 'NoSuchKey' || name === 'NotFound';
}

export async function cleanupOrphanAttachments(maxAgeHours = 24): Promise<number> {
  const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000);
  const orphans = await prisma.messageAttachment.findMany({
    where: {
      messageId: null,
      createdAt: { lt: cutoff },
    },
    select: {
      id: true,
      storageKey: true,
    },
    orderBy: { createdAt: 'asc' },
    take: 100,
  });

  if (orphans.length === 0) {
    return 0;
  }

  const deletedIds: string[] = [];

  await Promise.all(
    orphans.map(async (orphan) => {
      try {
        await deleteObject(orphan.storageKey);
        deletedIds.push(orphan.id);
      } catch (error) {
        if (isMissingObjectError(error)) {
          deletedIds.push(orphan.id);
          return;
        }

        logger.warn(
          { err: error, attachmentId: orphan.id, storageKey: orphan.storageKey },
          'Failed to delete orphan attachment object',
        );
      }
    }),
  );

  if (deletedIds.length === 0) {
    return 0;
  }

  const deleted = await prisma.messageAttachment.deleteMany({
    where: {
      id: { in: deletedIds },
      messageId: null,
    },
  });

  return deleted.count;
}
