import type { IceServersData } from '@chatsphere/shared';

import { apiRequest } from '@/lib/api-client';

export const FALLBACK_ICE_SERVERS: IceServersData['iceServers'] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export async function fetchIceServers(): Promise<IceServersData['iceServers']> {
  try {
    const data = await apiRequest<IceServersData>('/api/calls/ice-servers');
    return data.iceServers.length > 0 ? data.iceServers : FALLBACK_ICE_SERVERS;
  } catch {
    return FALLBACK_ICE_SERVERS;
  }
}
