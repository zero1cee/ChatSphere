'use client';

import {
  ArrowLeft,
  BellOff,
  Info,
  Loader2,
  MessagesSquare,
  Phone,
  Search,
  Video,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { ConversationDetailsDialog } from '@/components/app/conversation-details-dialog';
import { MessageThread } from '@/components/app/message-thread';
import { UserAvatar } from '@/components/app/user-avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConversation } from '@/features/conversations/queries';
import { useMessageSearch } from '@/features/messages/queries';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ApiError } from '@/lib/api-client';
import { getConversationSubtitle, getConversationTitle, getOtherMember } from '@/lib/conversation';
import { formatConversationTime } from '@/lib/format-time';
import { isConversationMuted } from '@/lib/notifications';
import { useCall } from '@/providers/call-provider';
import { useSocket } from '@/providers/socket-provider';
import { useAuthStore } from '@/stores/auth-store';

export function ConversationView({
  conversationId,
  initialFocusId = null,
}: {
  conversationId: string;
  initialFocusId?: string | null;
}) {
  const user = useAuthStore((state) => state.user);
  const conversationQuery = useConversation(conversationId);
  const { presence } = useSocket();
  const { callState, startCall } = useCall();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [focusMessageId, setFocusMessageId] = useState<string | null>(initialFocusId);
  const debouncedQuery = useDebouncedValue(searchQuery, 250);
  const searchResults = useMessageSearch(debouncedQuery, conversationId);

  useEffect(() => {
    if (initialFocusId) {
      setFocusMessageId(initialFocusId);
    }
  }, [initialFocusId]);

  const clearFocus = useCallback(() => {
    setFocusMessageId(null);
  }, []);

  if (!user) {
    return null;
  }

  if (conversationQuery.isLoading) {
    return (
      <div className="grid h-full w-full place-items-center bg-canvas">
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" />
      </div>
    );
  }

  if (conversationQuery.isError || !conversationQuery.data) {
    const notFound =
      conversationQuery.error instanceof ApiError && conversationQuery.error.status === 404;

    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-canvas px-6 text-center">
        <span className="grid size-12 place-items-center rounded-2xl border border-border/80 bg-card text-muted-foreground">
          <MessagesSquare className="size-5" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-3xl">
          {notFound ? 'Conversation not found.' : 'This conversation could not load.'}
        </h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          {notFound
            ? 'It may have been removed, or you may not be a member.'
            : 'Check your connection and try again.'}
        </p>
        <div className="mt-5 flex gap-2">
          <Button asChild variant="outline" className="rounded-xl">
            <Link href="/chats">Back to chats</Link>
          </Button>
          {!notFound ? (
            <Button
              type="button"
              className="rounded-xl"
              onClick={() => void conversationQuery.refetch()}
            >
              Try again
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const conversation = conversationQuery.data;
  const title = getConversationTitle(conversation, user.id);
  const baseSubtitle = getConversationSubtitle(conversation, user.id);
  const other = conversation.type === 'DIRECT' ? getOtherMember(conversation, user.id) : null;
  const callPeer =
    conversation.members.length === 2
      ? (conversation.members.find((member) => member.userId !== user.id) ?? null)
      : null;
  const avatarName = other?.user.name ?? title;
  const avatarUrl = other ? other.user.avatarUrl : conversation.avatarUrl;
  const onlineCount = conversation.members.filter(
    (member) => member.userId !== user.id && presence[member.userId]?.online,
  ).length;
  const subtitle =
    conversation.type === 'DIRECT' && other && presence[other.userId]?.online
      ? `${baseSubtitle} · Online`
      : conversation.type === 'GROUP' && onlineCount > 0
        ? `${baseSubtitle} · ${onlineCount} online`
        : baseSubtitle;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border/70 bg-background px-3 sm:px-5">
        <Link
          href="/chats"
          aria-label="Back to conversations"
          className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Link>

        <UserAvatar name={avatarName} src={avatarUrl} />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h1 className="truncate text-sm font-semibold">{title}</h1>
            {isConversationMuted(conversation.mutedUntil) ? (
              <BellOff
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-label="Muted conversation"
              />
            ) : null}
          </div>
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
        </div>

        {callPeer ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 rounded-full"
              aria-label={`Voice call ${callPeer.user.name}`}
              title="Voice call"
              disabled={callState !== 'idle'}
              onClick={() =>
                void startCall({
                  conversationId: conversation.id,
                  peer: {
                    userId: callPeer.userId,
                    name: callPeer.user.name,
                    avatarUrl: callPeer.user.avatarUrl,
                  },
                  mode: 'audio',
                })
              }
            >
              <Phone className="size-4" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 rounded-full"
              aria-label={`Video call ${callPeer.user.name}`}
              title="Video call"
              disabled={callState !== 'idle'}
              onClick={() =>
                void startCall({
                  conversationId: conversation.id,
                  peer: {
                    userId: callPeer.userId,
                    name: callPeer.user.name,
                    avatarUrl: callPeer.user.avatarUrl,
                  },
                  mode: 'video',
                })
              }
            >
              <Video className="size-4" aria-hidden="true" />
            </Button>
          </>
        ) : null}

        <Button
          type="button"
          variant={searchOpen ? 'secondary' : 'ghost'}
          size="icon"
          className="size-9 rounded-full"
          aria-label="Search messages in conversation"
          aria-expanded={searchOpen}
          onClick={() => {
            setSearchOpen((current) => !current);
            if (searchOpen) {
              setSearchQuery('');
            }
          }}
        >
          <Search className="size-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="rounded-full"
          onClick={() => setDetailsOpen(true)}
        >
          <Info className="size-4" aria-hidden="true" />
          Details
        </Button>
      </header>

      {searchOpen ? (
        <div className="border-b border-border/70 bg-background/95 px-3 py-2.5 sm:px-5">
          <div className="mx-auto max-w-3xl space-y-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search messages in this conversation"
                aria-label="Search messages in this conversation"
                autoFocus
                className="h-9 pl-8 pr-8 text-sm"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear message search"
                  className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {debouncedQuery.trim().length >= 2 ? (
              <div className="max-h-56 overflow-y-auto rounded-xl border border-border/70 bg-card p-1">
                {searchResults.isFetching ? (
                  <p className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    Searching…
                  </p>
                ) : searchResults.isError ? (
                  <p className="px-3 py-2 text-xs text-destructive">
                    Messages could not be searched.
                  </p>
                ) : (searchResults.data?.results.length ?? 0) === 0 ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">
                    No messages matched “{debouncedQuery.trim()}”.
                  </p>
                ) : (
                  <ul className="divide-y divide-border/50">
                    {searchResults.data?.results.map((hit) => (
                      <li key={hit.message.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMessageId(hit.message.id);
                            setSearchOpen(false);
                          }}
                          className="flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-medium">
                              {hit.message.sender.name}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {hit.message.content}
                            </span>
                          </span>
                          <span className="shrink-0 text-[0.65rem] text-muted-foreground">
                            {formatConversationTime(hit.message.createdAt)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <MessageThread
        key={conversation.id}
        conversation={conversation}
        currentUserId={user.id}
        focusMessageId={focusMessageId}
        onFocusHandled={clearFocus}
      />

      <ConversationDetailsDialog
        conversation={conversation}
        currentUserId={user.id}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
      />
    </div>
  );
}
