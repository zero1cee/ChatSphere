import type { Metadata } from 'next';

import { ConversationView } from '@/components/app/conversation-view';

export const metadata: Metadata = {
  title: 'Conversation',
  description: 'A ChatSphere conversation.',
};

export default async function ConversationPage({
  params,
  searchParams,
}: {
  params: Promise<{ conversationId: string }>;
  searchParams: Promise<{ focus?: string }>;
}) {
  const [{ conversationId }, { focus }] = await Promise.all([params, searchParams]);

  return <ConversationView conversationId={conversationId} initialFocusId={focus ?? null} />;
}
