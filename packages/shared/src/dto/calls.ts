export type CallMode = 'audio' | 'video';

export interface CallParticipantDTO {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

export interface IceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type CallSignalPayload =
  | { type: 'offer' | 'answer'; sdp: string }
  | { type: 'ice-candidate'; candidate: IceCandidatePayload };

export interface CallInviteEvent {
  callId: string;
  conversationId: string;
  mode: CallMode;
  caller: CallParticipantDTO;
}

export interface CallResponseEvent {
  callId: string;
  conversationId: string;
  responderId: string;
  accepted: boolean;
  reason?: 'declined' | 'busy';
}

export interface CallEndedEvent {
  callId: string;
  conversationId: string;
  endedById: string;
  reason: 'hangup' | 'missed' | 'disconnected';
}

export interface CallSignalEvent {
  callId: string;
  conversationId: string;
  fromUserId: string;
  signal: CallSignalPayload;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceServersData {
  iceServers: IceServerConfig[];
}
