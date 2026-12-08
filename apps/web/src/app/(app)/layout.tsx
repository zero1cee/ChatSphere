import type { ReactNode } from 'react';

import { AuthGate } from '@/providers/auth-gate';
import { CallProvider } from '@/providers/call-provider';
import { SocketProvider } from '@/providers/socket-provider';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <SocketProvider>
        <CallProvider>{children}</CallProvider>
      </SocketProvider>
    </AuthGate>
  );
}
