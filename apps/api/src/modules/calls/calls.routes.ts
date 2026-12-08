import type { IceServerConfig, IceServersData } from '@chatsphere/shared';
import { Router } from 'express';

import { env } from '../../config/env.js';
import { sendSuccess } from '../../lib/api-response.js';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth.js';

export const callsRouter = Router();

callsRouter.use(requireAuth, requireVerifiedEmail);

callsRouter.get('/ice-servers', (_req, res) => {
  const iceServers: IceServerConfig[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  if (env.TURN_URL) {
    iceServers.push({
      urls: env.TURN_URL,
      ...(env.TURN_USERNAME ? { username: env.TURN_USERNAME } : {}),
      ...(env.TURN_CREDENTIAL ? { credential: env.TURN_CREDENTIAL } : {}),
    });
  }

  const data: IceServersData = { iceServers };
  sendSuccess(res, data);
});
