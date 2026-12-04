import type { MessageDTO } from '@chatsphere/shared';
import type { InfiniteData } from '@tanstack/react-query';
import {
  type QueryClient,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback } from 'react';

import {
  fetchMessagePage,
  fetchMessagesAfter,
  type MessagePage,
  searchMessagesRequest,
} from './api';

export const messageKeys = {
  all: ['messages'] as const,
  list: (conversationId: string) => ['messages', conversationId] as const,
};

function compareMessages(first: MessageDTO, second: MessageDTO): number {
  const timeDifference = new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime();

  return timeDifference !== 0 ? timeDifference : first.id.localeCompare(second.id);
}

export function useMessages(conversationId: string) {
  return useInfiniteQuery({
    queryKey: messageKeys.list(conversationId),
    queryFn: ({ pageParam }) => fetchMessagePage(conversationId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasMore && lastPage.meta.oldestCursor ? lastPage.meta.oldestCursor : undefined,
    enabled: Boolean(conversationId),
    staleTime: 10_000,
  });
}

export function flattenMessages(pages: readonly MessagePage[] | undefined): MessageDTO[] {
  const byId = new Map<string, MessageDTO>();

  for (const page of pages ?? []) {
    for (const message of page.messages) {
      byId.set(message.id, message);
    }
  }

  return [...byId.values()].sort(compareMessages);
}

export function useInsertMessage() {
  const queryClient = useQueryClient();

  return useCallback(
    (conversationId: string, message: MessageDTO) => {
      queryClient.setQueryData<InfiniteData<MessagePage>>(
        messageKeys.list(conversationId),
        (current) => {
          if (!current) {
            return current;
          }

          const alreadyPresent = current.pages.some((page) =>
            page.messages.some((existing) => existing.id === message.id),
          );

          if (alreadyPresent) {
            return current;
          }

          return {
            ...current,
            pages: current.pages.map((page, index) =>
              index === 0
                ? {
                    ...page,
                    messages: [...page.messages, message].sort(compareMessages),
                  }
                : page,
            ),
          };
        },
      );
    },
    [queryClient],
  );
}

export function updateMessageInCache(
  queryClient: QueryClient,
  conversationId: string,
  message: MessageDTO,
): void {
  queryClient.setQueryData<InfiniteData<MessagePage>>(
    messageKeys.list(conversationId),
    (current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        pages: current.pages.map((page) => ({
          ...page,
          messages: page.messages.map((existing) =>
            existing.id === message.id ? message : existing,
          ),
        })),
      };
    },
  );
}

export function mergeMessagesIntoCache(
  queryClient: QueryClient,
  conversationId: string,
  incoming: MessageDTO[],
  newestCursor?: string | null,
): void {
  if (incoming.length === 0) {
    return;
  }

  queryClient.setQueryData<InfiniteData<MessagePage>>(
    messageKeys.list(conversationId),
    (current) => {
      if (!current || current.pages.length === 0) {
        return current;
      }

      const existingIds = new Set(
        current.pages.flatMap((page) => page.messages.map((message) => message.id)),
      );
      const added = incoming.filter((message) => !existingIds.has(message.id));

      return {
        ...current,
        pages: current.pages.map((page, index) =>
          index === 0
            ? {
                ...page,
                messages:
                  added.length > 0
                    ? [...page.messages, ...added].sort(compareMessages)
                    : page.messages,
                meta: {
                  ...page.meta,
                  newestCursor: newestCursor ?? page.meta.newestCursor,
                },
              }
            : page,
        ),
      };
    },
  );
}

const MAX_CATCHUP_PAGES = 5;

export async function catchUpMessagesInCache(
  queryClient: QueryClient,
  conversationId: string,
): Promise<void> {
  const data = queryClient.getQueryData<InfiniteData<MessagePage>>(
    messageKeys.list(conversationId),
  );

  if (!data || data.pages.length === 0) {
    return;
  }

  let cursor = data.pages[0]?.meta.newestCursor;

  if (!cursor) {
    await queryClient.invalidateQueries({ queryKey: messageKeys.list(conversationId) });
    return;
  }

  for (let pageIndex = 0; pageIndex < MAX_CATCHUP_PAGES; pageIndex += 1) {
    const page = await fetchMessagesAfter(conversationId, cursor);

    if (page.messages.length > 0) {
      mergeMessagesIntoCache(queryClient, conversationId, page.messages, page.meta.newestCursor);
    }

    if (!page.meta.hasMore || !page.meta.newestCursor) {
      return;
    }

    cursor = page.meta.newestCursor;
  }

  await queryClient.invalidateQueries({ queryKey: messageKeys.list(conversationId) });
}

export function useMessageSearch(query: string, conversationId?: string) {
  const normalized = query.trim();

  return useQuery({
    queryKey: ['messages', 'search', conversationId ?? 'all', normalized],
    queryFn: () => searchMessagesRequest(normalized, conversationId),
    enabled: normalized.length >= 2,
    staleTime: 15_000,
  });
}
