'use client';

import type {
  ClientToServerEvents,
  ConversationData,
  ConversationDTO,
  ConversationListData,
  ConversationUpdatedEvent,
  MessageDTO,
  NotificationDTO,
  PresenceState,
  ReceiptUpdate,
  ServerToClientEvents,
} from '@chatsphere/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

import { conversationKeys } from '@/features/conversations/queries';
import {
  catchUpMessagesInCache,
  messageKeys,
  updateMessageInCache,
} from '@/features/messages/queries';
import { notificationKeys } from '@/features/notifications/queries';
import { API_BASE_URL, refreshSession } from '@/lib/api-client';
import { showDesktopNotification } from '@/lib/notifications';
import { useAuthStore } from '@/stores/auth-store';

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type SocketStatus = 'connecting' | 'connected' | 'disconnected';

interface SocketContextValue {
  socket: ChatSocket | null;
  status: SocketStatus;
  presence: Record<string, PresenceState>;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  status: 'connecting',
  presence: {},
});

const SOCKET_URL =
  (process.env.NEXT_PUBLIC_SOCKET_URL ?? API_BASE_URL).replace(/\/$/, '') || undefined;

export function useSocket(): SocketContextValue {
  return useContext(SocketContext);
}

function applyReceipt(conversation: ConversationDTO, receipt: ReceiptUpdate): ConversationDTO {
  return {
    ...conversation,
    members: conversation.members.map((member) =>
      member.userId === receipt.userId
        ? {
            ...member,
            lastDeliveredAt: receipt.lastDeliveredAt,
            lastReadAt: receipt.lastReadAt,
          }
        : member,
    ),
  };
}

export function SocketProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [socket, setSocket] = useState<ChatSocket | null>(null);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [presence, setPresence] = useState<Record<string, PresenceState>>({});
  const recoveryInFlight = useRef<Promise<void> | null>(null);
  const routerRef = useRef(router);
  routerRef.current = router;

  useEffect(() => {
    let stopped = false;
    let recoveryAttempted = false;
    let hasConnectedOnce = false;
    const instance: ChatSocket = io(SOCKET_URL, {
      autoConnect: false,
      withCredentials: true,
      auth: (callback) => {
        callback({ token: useAuthStore.getState().accessToken });
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5_000,
    });

    setSocket(instance);
    setStatus('connecting');

    const recoverSession = (): Promise<void> => {
      if (recoveryInFlight.current) {
        return recoveryInFlight.current;
      }

      if (recoveryAttempted) {
        return Promise.resolve();
      }

      recoveryAttempted = true;

      const recovery = (async () => {
        const session = await refreshSession();

        if (stopped) {
          return;
        }

        if (!session) {
          setStatus('disconnected');
          return;
        }

        instance.auth = { token: session.accessToken };

        if (!instance.connected) {
          instance.connect();
        }
      })().finally(() => {
        recoveryInFlight.current = null;
      });

      recoveryInFlight.current = recovery;
      return recovery;
    };

    const handleConnect = () => {
      if (stopped) {
        return;
      }

      recoveryAttempted = false;
      setStatus('connected');

      if (hasConnectedOnce) {
        void queryClient.invalidateQueries({ queryKey: conversationKeys.all });
        void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
      }
      hasConnectedOnce = true;

      const cachedMessageQueries = queryClient
        .getQueryCache()
        .findAll({ queryKey: messageKeys.all, exact: false });

      for (const query of cachedMessageQueries) {
        const conversationId = query.queryKey[1];

        if (typeof conversationId === 'string') {
          void catchUpMessagesInCache(queryClient, conversationId).catch(() => {
            void queryClient.invalidateQueries({ queryKey: messageKeys.list(conversationId) });
          });
        }
      }
    };

    const handleDisconnect = (reason: string) => {
      if (stopped) {
        return;
      }

      setStatus('disconnected');
      setPresence((current) =>
        Object.fromEntries(
          Object.entries(current).map(([userId, state]) => [userId, { ...state, online: false }]),
        ),
      );

      if (reason === 'io server disconnect') {
        void recoverSession();
      }
    };

    const handleConnectError = (error: Error & { data?: { code?: string } }) => {
      if (stopped) {
        return;
      }

      setStatus('disconnected');
      const code = error.data?.code;

      if (code === 'AUTH_EXPIRED' || code === 'AUTH_REQUIRED' || code === 'EMAIL_NOT_VERIFIED') {
        void recoverSession();
      }
    };

    const handleAuthExpired = () => {
      recoveryAttempted = false;
      void recoverSession();
    };

    const handleConversationUpdated = (payload: ConversationUpdatedEvent) => {
      const list = queryClient.getQueryData<ConversationListData>(conversationKeys.all);
      const currentUserId = useAuthStore.getState().user?.id;
      const isViewingThread =
        typeof window !== 'undefined' &&
        window.location.pathname === `/chats/${payload.conversationId}` &&
        document.visibilityState === 'visible';

      if (list) {
        const index = list.conversations.findIndex(
          (conversation) => conversation.id === payload.conversationId,
        );

        if (index >= 0) {
          const existing = list.conversations[index];
          const isNewIncoming =
            Boolean(payload.lastMessage) &&
            payload.lastMessage?.id !== existing.lastMessage?.id &&
            payload.lastMessage?.sender.id !== currentUserId &&
            !isViewingThread;
          const conversations = [...list.conversations];
          conversations[index] = {
            ...existing,
            lastMessage: payload.lastMessage,
            updatedAt: payload.updatedAt,
            unreadCount: isNewIncoming ? existing.unreadCount + 1 : existing.unreadCount,
          };
          conversations.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
          queryClient.setQueryData<ConversationListData>(conversationKeys.all, { conversations });
        } else {
          void queryClient.invalidateQueries({ queryKey: conversationKeys.all });
        }
      }

      queryClient.setQueryData<ConversationData>(
        conversationKeys.detail(payload.conversationId),
        (current) =>
          current
            ? {
                conversation: {
                  ...current.conversation,
                  lastMessage: payload.lastMessage,
                  updatedAt: payload.updatedAt,
                },
              }
            : current,
      );
    };

    const handleConversationSynced = ({ conversation }: { conversation: ConversationDTO }) => {
      const list = queryClient.getQueryData<ConversationListData>(conversationKeys.all);
      let preservedUnread = conversation.unreadCount;
      let preservedMutedUntil = conversation.mutedUntil;

      if (list) {
        const index = list.conversations.findIndex((item) => item.id === conversation.id);
        const conversations = [...list.conversations];

        if (index >= 0) {
          preservedUnread = list.conversations[index].unreadCount;
          preservedMutedUntil = list.conversations[index].mutedUntil;
          conversations[index] = {
            ...conversation,
            unreadCount: preservedUnread,
            mutedUntil: preservedMutedUntil,
          };
        } else {
          conversations.push(conversation);
        }

        conversations.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
        queryClient.setQueryData<ConversationListData>(conversationKeys.all, { conversations });
      }

      queryClient.setQueryData<ConversationData>(conversationKeys.detail(conversation.id), {
        conversation: {
          ...conversation,
          unreadCount: preservedUnread,
          mutedUntil: preservedMutedUntil,
        },
      });
    };

    const handleConversationMuted = ({
      conversationId,
      mutedUntil,
    }: {
      conversationId: string;
      mutedUntil: string | null;
    }) => {
      const list = queryClient.getQueryData<ConversationListData>(conversationKeys.all);

      if (list) {
        queryClient.setQueryData<ConversationListData>(conversationKeys.all, {
          conversations: list.conversations.map((item) =>
            item.id === conversationId ? { ...item, mutedUntil } : item,
          ),
        });
      }

      queryClient.setQueryData<ConversationData>(
        conversationKeys.detail(conversationId),
        (current) =>
          current ? { conversation: { ...current.conversation, mutedUntil } } : current,
      );
    };

    const handleConversationRemoved = ({ conversationId }: { conversationId: string }) => {
      const list = queryClient.getQueryData<ConversationListData>(conversationKeys.all);

      if (list) {
        queryClient.setQueryData<ConversationListData>(conversationKeys.all, {
          conversations: list.conversations.filter((item) => item.id !== conversationId),
        });
      }

      void queryClient.invalidateQueries({
        queryKey: conversationKeys.detail(conversationId),
        refetchType: 'active',
      });
      queryClient.removeQueries({
        queryKey: conversationKeys.detail(conversationId),
        type: 'inactive',
      });
      queryClient.removeQueries({ queryKey: messageKeys.list(conversationId) });
    };

    const handleMessageUpdated = ({ message }: { message: MessageDTO }) => {
      updateMessageInCache(queryClient, message.conversationId, message);
    };

    const handleReceiptUpdated = (receipt: ReceiptUpdate) => {
      const isSelfRead =
        receipt.userId === useAuthStore.getState().user?.id && Boolean(receipt.lastReadAt);

      queryClient.setQueryData<ConversationData>(
        conversationKeys.detail(receipt.conversationId),
        (current) =>
          current
            ? {
                conversation: {
                  ...applyReceipt(current.conversation, receipt),
                  ...(isSelfRead ? { unreadCount: 0 } : {}),
                },
              }
            : current,
      );

      const list = queryClient.getQueryData<ConversationListData>(conversationKeys.all);

      if (list) {
        queryClient.setQueryData<ConversationListData>(conversationKeys.all, {
          conversations: list.conversations.map((conversation) =>
            conversation.id === receipt.conversationId
              ? {
                  ...applyReceipt(conversation, receipt),
                  ...(isSelfRead ? { unreadCount: 0 } : {}),
                }
              : conversation,
          ),
        });
      }
    };

    const handlePresenceSnapshot = ({ users }: { users: PresenceState[] }) => {
      setPresence((current) => {
        const next = { ...current };

        for (const user of users) {
          next[user.userId] = user;
        }

        return next;
      });
    };

    const handlePresenceUpdated = (state: PresenceState) => {
      setPresence((current) => ({ ...current, [state.userId]: state }));
    };

    const handleNotification = ({ notification }: { notification: NotificationDTO }) => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
      showDesktopNotification(notification, (conversationId) => {
        routerRef.current.push(`/chats/${conversationId}`);
      });
    };

    instance.on('connect', handleConnect);
    instance.on('disconnect', handleDisconnect);
    instance.on('connect_error', handleConnectError);
    instance.on('auth:expired', handleAuthExpired);
    instance.on('conversation:updated', handleConversationUpdated);
    instance.on('conversation:synced', handleConversationSynced);
    instance.on('conversation:removed', handleConversationRemoved);
    instance.on('conversation:muted', handleConversationMuted);
    instance.on('message:updated', handleMessageUpdated);
    instance.on('receipt:updated', handleReceiptUpdated);
    instance.on('presence:snapshot', handlePresenceSnapshot);
    instance.on('presence:updated', handlePresenceUpdated);
    instance.on('notification:new', handleNotification);
    instance.connect();

    return () => {
      stopped = true;
      instance.removeAllListeners();
      instance.disconnect();
      setSocket(null);
    };
  }, [queryClient]);

  return (
    <SocketContext.Provider value={{ socket, status, presence }}>{children}</SocketContext.Provider>
  );
}
