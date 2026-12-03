import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/storage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/storage.js')>();
  const uploadObject = vi.fn(async () => undefined);
  const deleteObject = vi.fn(async (_storageKey: string) => undefined);

  return {
    ...actual,
    uploadObject,
    getAttachmentUrl: vi.fn(async () => 'https://files.test/attachment'),
    getObjectBytes: vi.fn(async () => ({
      body: Buffer.from('avatar-bytes'),
      contentType: 'image/png',
    })),
    deleteObject,
    deleteObjectsBestEffort: vi.fn(async (keys: string[]) => {
      await Promise.allSettled(keys.map((key) => deleteObject(key)));
    }),
  };
});

import { createApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import * as storage from '../../src/lib/storage.js';
import { cleanupOrphanAttachments } from '../../src/modules/attachments/attachments.service.js';
import { createMessage, deleteMessage } from '../../src/modules/messages/messages.service.js';
import { resetDatabase } from '../helpers/db.js';
import { createVerifiedUser } from '../helpers/users.js';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
  'base64',
);

const app = createApp();

async function directConversation(firstUserId: string, secondUserId: string) {
  return prisma.conversation.create({
    data: {
      type: 'DIRECT',
      directKey: [firstUserId, secondUserId].sort().join(':'),
      members: {
        create: [{ userId: firstUserId }, { userId: secondUserId }],
      },
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('attachments', () => {
  it('uploads allowed files and attaches them to a message', async () => {
    const ada = await createVerifiedUser({
      name: 'Ada',
      username: 'ada',
      email: 'ada@example.com',
    });
    const ben = await createVerifiedUser({
      name: 'Ben',
      username: 'ben',
      email: 'ben@example.com',
    });
    const conversation = await directConversation(ada.user.id, ben.user.id);

    const upload = await request(app)
      .post('/api/attachments')
      .set('Authorization', ada.auth)
      .attach('file', Buffer.from('hello from a file'), {
        filename: 'note.txt',
        contentType: 'text/plain',
      });

    expect(upload.status).toBe(201);
    expect(upload.body.data.attachment).toMatchObject({
      fileName: 'note.txt',
      mimeType: 'text/plain',
      url: 'https://files.test/attachment',
    });

    const attachmentId = upload.body.data.attachment.id as string;
    const stored = await prisma.messageAttachment.findUniqueOrThrow({
      where: { id: attachmentId },
    });
    expect(stored.uploadedById).toBe(ada.user.id);
    expect(stored.messageId).toBeNull();

    const result = await createMessage({
      conversationId: conversation.id,
      senderId: ada.user.id,
      clientMessageId: randomUUID(),
      attachmentIds: [attachmentId],
    });

    expect(result.message.attachments).toHaveLength(1);
    expect(result.message.attachments[0]?.fileName).toBe('note.txt');
    expect(result.message.content).toBeNull();

    const attached = await prisma.messageAttachment.findUniqueOrThrow({
      where: { id: attachmentId },
    });
    expect(attached.messageId).toBe(result.message.id);
  });

  it('rejects unsupported file types and unauthenticated uploads', async () => {
    const ada = await createVerifiedUser({
      name: 'Ada',
      username: 'ada',
      email: 'ada@example.com',
    });

    const unsupported = await request(app)
      .post('/api/attachments')
      .set('Authorization', ada.auth)
      .attach('file', Buffer.from('zip data'), {
        filename: 'archive.zip',
        contentType: 'application/zip',
      });

    expect(unsupported.status).toBe(400);
    expect(unsupported.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    await request(app)
      .post('/api/attachments')
      .attach('file', Buffer.from('hello'), {
        filename: 'note.txt',
        contentType: 'text/plain',
      })
      .expect(401);
  });

  it('rejects files larger than the configured limit', async () => {
    const ada = await createVerifiedUser({
      name: 'Ada',
      username: 'ada',
      email: 'ada@example.com',
    });

    const response = await request(app)
      .post('/api/attachments')
      .set('Authorization', ada.auth)
      .attach('file', Buffer.alloc(10 * 1024 * 1024 + 1, 'a'), {
        filename: 'too-large.txt',
        contentType: 'text/plain',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('UPLOAD_INVALID');
  });

  it('cleans up attachment objects on message delete and removes expired orphans', async () => {
    vi.mocked(storage.deleteObject).mockClear();

    const ada = await createVerifiedUser({
      name: 'Ada',
      username: 'ada',
      email: 'ada@example.com',
    });
    const ben = await createVerifiedUser({
      name: 'Ben',
      username: 'ben',
      email: 'ben@example.com',
    });
    const conversation = await directConversation(ada.user.id, ben.user.id);

    const attached = await prisma.messageAttachment.create({
      data: {
        uploadedById: ada.user.id,
        storageKey: 'ada/attached.txt',
        fileName: 'attached.txt',
        mimeType: 'text/plain',
        fileSize: 12,
      },
    });
    const sent = await createMessage({
      conversationId: conversation.id,
      senderId: ada.user.id,
      clientMessageId: randomUUID(),
      attachmentIds: [attached.id],
    });

    await deleteMessage(sent.message.id, ada.user.id);
    expect(storage.deleteObject).toHaveBeenCalledWith('ada/attached.txt');

    const staleTime = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await prisma.messageAttachment.create({
      data: {
        uploadedById: ada.user.id,
        storageKey: 'ada/stale-orphan.txt',
        fileName: 'stale.txt',
        mimeType: 'text/plain',
        fileSize: 10,
        createdAt: staleTime,
      },
    });
    const fresh = await prisma.messageAttachment.create({
      data: {
        uploadedById: ada.user.id,
        storageKey: 'ada/fresh-orphan.txt',
        fileName: 'fresh.txt',
        mimeType: 'text/plain',
        fileSize: 10,
      },
    });

    const cleaned = await cleanupOrphanAttachments(24);
    expect(cleaned).toBe(1);
    expect(storage.deleteObject).toHaveBeenCalledWith('ada/stale-orphan.txt');
    expect(await prisma.messageAttachment.findUnique({ where: { id: fresh.id } })).toBeTruthy();
  });

  it('uploads, serves, and deletes user and group avatars', async () => {
    vi.mocked(storage.deleteObject).mockClear();

    const ada = await createVerifiedUser({
      name: 'Ada',
      username: 'ada',
      email: 'ada@example.com',
    });
    const ben = await createVerifiedUser({
      name: 'Ben',
      username: 'ben',
      email: 'ben@example.com',
    });

    const uploadedUserAvatar = await request(app)
      .post('/api/users/me/avatar')
      .set('Authorization', ada.auth)
      .attach('file', TINY_PNG, { filename: 'avatar.png', contentType: 'image/png' })
      .expect(200);

    const userAvatarUrl = uploadedUserAvatar.body.data.user.avatarUrl as string;
    expect(userAvatarUrl).toMatch(/^\/api\/avatars\/[0-9a-f-]{36}\.png$/);

    await request(app).get(userAvatarUrl).expect(200);

    const removedUserAvatar = await request(app)
      .delete('/api/users/me/avatar')
      .set('Authorization', ada.auth)
      .expect(200);
    expect(removedUserAvatar.body.data.user.avatarUrl).toBeNull();
    expect(storage.deleteObject).toHaveBeenCalledWith(`avatars/${userAvatarUrl.split('/').at(-1)}`);

    const groupRes = await request(app)
      .post('/api/conversations')
      .set('Authorization', ada.auth)
      .send({ type: 'GROUP', title: 'Media team', memberIds: [ben.user.id] })
      .expect(201);
    const groupId = groupRes.body.data.conversation.id as string;

    await request(app)
      .post(`/api/conversations/${groupId}/avatar`)
      .set('Authorization', ben.auth)
      .attach('file', TINY_PNG, { filename: 'group.png', contentType: 'image/png' })
      .expect(403);

    const groupAvatarRes = await request(app)
      .post(`/api/conversations/${groupId}/avatar`)
      .set('Authorization', ada.auth)
      .attach('file', TINY_PNG, { filename: 'group.png', contentType: 'image/png' })
      .expect(200);
    const groupAvatarUrl = groupAvatarRes.body.data.conversation.avatarUrl as string;
    expect(groupAvatarUrl).toMatch(/^\/api\/avatars\/[0-9a-f-]{36}\.png$/);

    const clearedGroupAvatar = await request(app)
      .delete(`/api/conversations/${groupId}/avatar`)
      .set('Authorization', ada.auth)
      .expect(200);
    expect(clearedGroupAvatar.body.data.conversation.avatarUrl).toBeNull();
  });
});
