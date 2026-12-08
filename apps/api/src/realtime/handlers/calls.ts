import type {
  Ack,
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
} from '@chatsphere/shared';
import {
  callEndSchema,
  callInviteSchema,
  callRespondSchema,
  callSignalSchema,
} from '@chatsphere/shared';
import type { Server, Socket } from 'socket.io';

import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { getConversationMemberIds } from '../../modules/messages/messages.service.js';
import { replyWithError } from '../ack.js';
import { isUserOnline } from '../presence.js';
import { userRoom } from '../rooms.js';

type ChatServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
type ChatSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

async function resolveDirectPeer(conversationId: string, actorId: string): Promise<string> {
  const memberIds = await getConversationMemberIds(conversationId);

  if (!memberIds.includes(actorId)) {
    throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
  }

  const others = memberIds.filter((id) => id !== actorId);

  if (others.length !== 1 || !others[0]) {
    throw new AppError(400, 'CALL_UNSUPPORTED', 'Calls are supported in two-person chats only.');
  }

  return others[0];
}

async function assertCallParticipants(
  socket: ChatSocket,
  callId: string,
  conversationId: string,
  actorId: string,
  peerUserId: string,
): Promise<void> {
  const active = socket.data.activeCall;

  if (
    active &&
    active.callId === callId &&
    active.conversationId === conversationId &&
    active.peerUserId === peerUserId
  ) {
    return;
  }

  const memberIds = await getConversationMemberIds(conversationId);

  if (!memberIds.includes(actorId) || !memberIds.includes(peerUserId)) {
    throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
  }
}

export function cleanupActiveCallOnDisconnect(io: ChatServer, socket: ChatSocket): void {
  const auth = socket.data.auth;
  const activeCall = socket.data.activeCall;

  if (!auth || !activeCall) {
    return;
  }

  socket.data.activeCall = undefined;
  io.to(userRoom(activeCall.peerUserId)).emit('call:ended', {
    callId: activeCall.callId,
    conversationId: activeCall.conversationId,
    endedById: auth.userId,
    reason: 'disconnected',
  });
}

export function registerCallHandlers(io: ChatServer, socket: ChatSocket): void {
  socket.on(
    'call:invite',
    async (input, ack: (response: Ack<{ callId: string; peerUserId: string }>) => void) => {
      if (!socket.data.auth) {
        ack({ ok: false, error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
        return;
      }

      try {
        const parsed = callInviteSchema.parse(input);
        const peerUserId = await resolveDirectPeer(parsed.conversationId, socket.data.auth.userId);
        const online = await isUserOnline(peerUserId);

        if (!online) {
          ack({
            ok: false,
            error: { code: 'USER_OFFLINE', message: 'That person is currently offline.' },
          });
          return;
        }

        const caller = await prisma.user.findUniqueOrThrow({
          where: { id: socket.data.auth.userId },
          select: { id: true, name: true, avatarUrl: true },
        });

        socket.data.activeCall = {
          callId: parsed.callId,
          conversationId: parsed.conversationId,
          peerUserId,
        };

        io.to(userRoom(peerUserId)).emit('call:incoming', {
          callId: parsed.callId,
          conversationId: parsed.conversationId,
          mode: parsed.mode,
          caller: {
            userId: caller.id,
            name: caller.name,
            avatarUrl: caller.avatarUrl,
          },
        });

        ack({ ok: true, data: { callId: parsed.callId, peerUserId } });
      } catch (error) {
        replyWithError(ack, error);
      }
    },
  );

  socket.on('call:respond', async (input, ack: (response: Ack<null>) => void) => {
    if (!socket.data.auth) {
      ack({ ok: false, error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
      return;
    }

    try {
      const parsed = callRespondSchema.parse(input);
      const actorId = socket.data.auth.userId;

      await assertCallParticipants(
        socket,
        parsed.callId,
        parsed.conversationId,
        actorId,
        parsed.toUserId,
      );

      if (parsed.accepted) {
        socket.data.activeCall = {
          callId: parsed.callId,
          conversationId: parsed.conversationId,
          peerUserId: parsed.toUserId,
        };
      }

      if (parsed.reason !== 'busy') {
        socket.to(userRoom(actorId)).emit('call:ended', {
          callId: parsed.callId,
          conversationId: parsed.conversationId,
          endedById: actorId,
          reason: 'hangup',
        });
      }

      io.to(userRoom(parsed.toUserId)).emit('call:answered', {
        callId: parsed.callId,
        conversationId: parsed.conversationId,
        responderId: actorId,
        accepted: parsed.accepted,
        ...(parsed.reason ? { reason: parsed.reason } : {}),
      });

      ack({ ok: true, data: null });
    } catch (error) {
      replyWithError(ack, error);
    }
  });

  socket.on('call:signal', async (input) => {
    if (!socket.data.auth) {
      return;
    }

    try {
      const parsed = callSignalSchema.parse(input);
      const actorId = socket.data.auth.userId;

      await assertCallParticipants(
        socket,
        parsed.callId,
        parsed.conversationId,
        actorId,
        parsed.toUserId,
      );

      io.to(userRoom(parsed.toUserId)).emit('call:signal', {
        callId: parsed.callId,
        conversationId: parsed.conversationId,
        fromUserId: actorId,
        signal: parsed.signal,
      });
    } catch {
      // Ignore malformed or unauthorized signaling packets.
    }
  });

  socket.on('call:end', async (input, ack?: (response: Ack<null>) => void) => {
    if (!socket.data.auth) {
      ack?.({ ok: false, error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
      return;
    }

    try {
      const parsed = callEndSchema.parse(input);
      const actorId = socket.data.auth.userId;

      await assertCallParticipants(
        socket,
        parsed.callId,
        parsed.conversationId,
        actorId,
        parsed.toUserId,
      );

      if (socket.data.activeCall?.callId === parsed.callId) {
        socket.data.activeCall = undefined;
      }

      const payload = {
        callId: parsed.callId,
        conversationId: parsed.conversationId,
        endedById: actorId,
        reason: parsed.reason ?? ('hangup' as const),
      };

      io.to(userRoom(parsed.toUserId)).emit('call:ended', payload);
      socket.to(userRoom(actorId)).emit('call:ended', payload);
      ack?.({ ok: true, data: null });
    } catch (error) {
      if (ack) {
        replyWithError(ack, error);
      }
    }
  });
}
