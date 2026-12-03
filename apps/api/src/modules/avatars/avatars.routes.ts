import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { AppError } from '../../lib/errors.js';
import { createRateLimiter } from '../../lib/rate-limit.js';
import { avatarFileSizeLimit } from '../../lib/storage.js';
import { readAvatarObject } from './avatars.service.js';

export const avatarsRouter = Router();

export const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: avatarFileSizeLimit, files: 1 },
});

export const avatarUploadLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  prefix: 'avatars:upload',
});

const avatarFileSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/);

avatarsRouter.get('/:fileName', async (req, res) => {
  const parsed = avatarFileSchema.safeParse(req.params.fileName);

  if (!parsed.success) {
    throw new AppError(404, 'AVATAR_NOT_FOUND', 'Avatar not found.');
  }

  const object = await readAvatarObject(parsed.data);

  res.setHeader('Content-Type', object.contentType);
  res.setHeader('Content-Length', String(object.body.length));
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(object.body);
});
