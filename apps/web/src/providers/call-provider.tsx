'use client';

import type {
  CallEndedEvent,
  CallInviteEvent,
  CallMode,
  CallParticipantDTO,
  CallResponseEvent,
  CallSignalEvent,
  IceCandidatePayload,
} from '@chatsphere/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { CallOverlay } from '@/components/app/call-overlay';
import { fetchIceServers } from '@/features/calls/api';
import { useSocket } from '@/providers/socket-provider';
import { useAuthStore } from '@/stores/auth-store';

export type CallState = 'idle' | 'calling' | 'ringing' | 'connecting' | 'connected';

export interface ActiveCallInfo {
  callId: string;
  conversationId: string;
  mode: CallMode;
  peer: CallParticipantDTO;
  direction: 'outgoing' | 'incoming';
}

interface CallContextValue {
  callState: CallState;
  activeCall: ActiveCallInfo | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraOff: boolean;
  isScreenSharing: boolean;
  minimized: boolean;
  durationSeconds: number;
  startCall: (input: {
    conversationId: string;
    peer: CallParticipantDTO;
    mode: CallMode;
  }) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  toggleScreenShare: () => Promise<void>;
  setMinimized: (minimized: boolean) => void;
}

const CallContext = createContext<CallContextValue | null>(null);

const RING_TIMEOUT_MS = 35_000;

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);

  if (!ctx) {
    throw new Error('useCall must be used inside CallProvider.');
  }

  return ctx;
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }

  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function mediaErrorMessage(error: unknown, mode: CallMode): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return mode === 'video'
        ? 'Allow camera and microphone access to place a video call.'
        : 'Allow microphone access to place a voice call.';
    }

    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return mode === 'video'
        ? 'No camera or microphone was found on this device.'
        : 'No microphone was found on this device.';
    }
  }

  return 'Could not access your camera or microphone.';
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { socket, status } = useSocket();
  const user = useAuthStore((state) => state.user);

  const [callState, setCallState] = useState<CallState>('idle');
  const [activeCall, setActiveCall] = useState<ActiveCallInfo | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);

  const callStateRef = useRef<CallState>('idle');
  const activeCallRef = useRef<ActiveCallInfo | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const pendingCandidatesRef = useRef<IceCandidatePayload[]>([]);
  const ringTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  callStateRef.current = callState;
  activeCallRef.current = activeCall;

  const cleanupCall = useCallback(() => {
    if (ringTimerRef.current) {
      clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }

    stopMediaStream(localStreamRef.current);
    stopMediaStream(screenStreamRef.current);
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    screenStreamRef.current = null;
    cameraTrackRef.current = null;
    pendingCandidatesRef.current = [];

    setLocalStream(null);
    setRemoteStream(null);
    setActiveCall(null);
    setCallState('idle');
    setIsMuted(false);
    setIsCameraOff(false);
    setIsScreenSharing(false);
    setMinimized(false);
    setDurationSeconds(0);
  }, []);

  const endCall = useCallback(() => {
    const current = activeCallRef.current;

    if (current && socket?.connected) {
      socket.emit('call:end', {
        callId: current.callId,
        conversationId: current.conversationId,
        toUserId: current.peer.userId,
        reason: 'hangup',
      });
    }

    cleanupCall();
  }, [cleanupCall, socket]);

  const flushCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current.splice(0);

    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // Ignore stale ICE candidates during teardown.
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    async (info: ActiveCallInfo, stream: MediaStream): Promise<RTCPeerConnection> => {
      const iceServers = await fetchIceServers();
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      const incomingStream = new MediaStream();
      remoteStreamRef.current = incomingStream;
      setRemoteStream(incomingStream);

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      pc.ontrack = (event) => {
        const tracks = event.streams[0]?.getTracks() ?? (event.track ? [event.track] : []);

        for (const track of tracks) {
          if (!incomingStream.getTracks().some((existing) => existing.id === track.id)) {
            incomingStream.addTrack(track);
          }
        }

        setRemoteStream(new MediaStream(incomingStream.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !socket?.connected) {
          return;
        }

        const json = event.candidate.toJSON();
        socket.emit('call:signal', {
          callId: info.callId,
          conversationId: info.conversationId,
          toUserId: info.peer.userId,
          signal: {
            type: 'ice-candidate',
            candidate: {
              candidate: json.candidate ?? '',
              sdpMid: json.sdpMid ?? null,
              sdpMLineIndex: json.sdpMLineIndex ?? null,
              usernameFragment: json.usernameFragment ?? null,
            },
          },
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setCallState('connected');
        } else if (pc.connectionState === 'failed') {
          toast.error('Call connection was lost.');
          endCall();
        }
      };

      return pc;
    },
    [endCall, socket],
  );

  const requestMedia = useCallback(async (mode: CallMode): Promise<MediaStream | null> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Camera and microphone access require HTTPS or localhost.');
      return null;
    }

    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === 'video',
      });
    } catch (error) {
      toast.error(mediaErrorMessage(error, mode));
      return null;
    }
  }, []);

  const startCall = useCallback(
    async ({
      conversationId,
      peer,
      mode,
    }: {
      conversationId: string;
      peer: CallParticipantDTO;
      mode: CallMode;
    }) => {
      if (!socket || status !== 'connected') {
        toast.error('Still reconnecting. Try again in a moment.');
        return;
      }

      if (callStateRef.current !== 'idle') {
        toast.error('Finish your current call before starting another.');
        return;
      }

      const stream = await requestMedia(mode);

      if (!stream) {
        return;
      }

      const callId = crypto.randomUUID();
      const info: ActiveCallInfo = {
        callId,
        conversationId,
        mode,
        peer,
        direction: 'outgoing',
      };

      localStreamRef.current = stream;
      cameraTrackRef.current = stream.getVideoTracks()[0] ?? null;
      setLocalStream(stream);
      setActiveCall(info);
      setCallState('calling');

      try {
        const response = await socket.timeout(8_000).emitWithAck('call:invite', {
          callId,
          conversationId,
          mode,
        });

        if (!response.ok) {
          toast.error(response.error.message);
          cleanupCall();
          return;
        }

        ringTimerRef.current = setTimeout(() => {
          if (callStateRef.current === 'calling' && activeCallRef.current?.callId === callId) {
            socket.emit('call:end', {
              callId,
              conversationId,
              toUserId: peer.userId,
              reason: 'missed',
            });
            toast.info(`${peer.name} did not answer.`);
            cleanupCall();
          }
        }, RING_TIMEOUT_MS);
      } catch {
        toast.error('Could not reach the call server.');
        cleanupCall();
      }
    },
    [cleanupCall, requestMedia, socket, status],
  );

  const acceptCall = useCallback(async () => {
    const current = activeCallRef.current;

    if (!current || !socket?.connected || callStateRef.current !== 'ringing') {
      return;
    }

    const stream = await requestMedia(current.mode);

    if (!stream) {
      socket.emit(
        'call:respond',
        {
          callId: current.callId,
          conversationId: current.conversationId,
          toUserId: current.peer.userId,
          accepted: false,
          reason: 'declined',
        },
        () => {},
      );
      cleanupCall();
      return;
    }

    localStreamRef.current = stream;
    cameraTrackRef.current = stream.getVideoTracks()[0] ?? null;
    setLocalStream(stream);
    setCallState('connecting');

    try {
      await createPeerConnection(current, stream);
      const response = await socket.timeout(8_000).emitWithAck('call:respond', {
        callId: current.callId,
        conversationId: current.conversationId,
        toUserId: current.peer.userId,
        accepted: true,
      });

      if (!response.ok) {
        toast.error(response.error.message);
        cleanupCall();
      }
    } catch {
      toast.error('Call could not be connected.');
      cleanupCall();
    }
  }, [cleanupCall, createPeerConnection, requestMedia, socket]);

  const declineCall = useCallback(() => {
    const current = activeCallRef.current;

    if (current && socket?.connected) {
      socket.emit(
        'call:respond',
        {
          callId: current.callId,
          conversationId: current.conversationId,
          toUserId: current.peer.userId,
          accepted: false,
          reason: 'declined',
        },
        () => {},
      );
    }

    cleanupCall();
  }, [cleanupCall, socket]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;

    if (!stream) {
      return;
    }

    const nextMuted = !isMuted;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setIsMuted(nextMuted);
  }, [isMuted]);

  const stopScreenShare = useCallback(async () => {
    const pc = pcRef.current;
    const cameraTrack = cameraTrackRef.current;
    const local = localStreamRef.current;

    stopMediaStream(screenStreamRef.current);
    screenStreamRef.current = null;
    setIsScreenSharing(false);

    if (pc && cameraTrack) {
      const sender = pc.getSenders().find((entry) => entry.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(cameraTrack);
      }
    }

    if (local && cameraTrack) {
      const audioTracks = local.getAudioTracks();
      const restored = new MediaStream([...audioTracks, cameraTrack]);
      localStreamRef.current = restored;
      setLocalStream(restored);
    }
  }, []);

  const toggleCamera = useCallback(() => {
    const track = cameraTrackRef.current;

    if (!track) {
      return;
    }

    const nextOff = !isCameraOff;
    track.enabled = !nextOff;
    setIsCameraOff(nextOff);
  }, [isCameraOff]);

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharing) {
      await stopScreenShare();
      return;
    }

    const pc = pcRef.current;
    const local = localStreamRef.current;

    if (!pc || !local || !navigator.mediaDevices?.getDisplayMedia) {
      toast.error('Screen sharing is unavailable in this browser.');
      return;
    }

    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];

      if (!screenTrack) {
        stopMediaStream(screenStream);
        return;
      }

      const sender = pc.getSenders().find((entry) => entry.track?.kind === 'video');
      if (!sender) {
        stopMediaStream(screenStream);
        toast.error('Screen sharing requires an active video call.');
        return;
      }

      await sender.replaceTrack(screenTrack);
      screenStreamRef.current = screenStream;
      setIsScreenSharing(true);

      const preview = new MediaStream([...local.getAudioTracks(), screenTrack]);
      localStreamRef.current = preview;
      setLocalStream(preview);

      screenTrack.onended = () => {
        void stopScreenShare();
      };
    } catch {
      // User cancelled the browser screen picker.
    }
  }, [isScreenSharing, stopScreenShare]);

  useEffect(() => {
    if (callState !== 'connected') {
      return;
    }

    const timer = setInterval(() => {
      setDurationSeconds((current) => current + 1);
    }, 1_000);

    return () => {
      clearInterval(timer);
    };
  }, [callState]);

  useEffect(() => {
    if (!socket || !user) {
      return;
    }

    const handleIncoming = (payload: CallInviteEvent) => {
      if (callStateRef.current !== 'idle') {
        socket.emit(
          'call:respond',
          {
            callId: payload.callId,
            conversationId: payload.conversationId,
            toUserId: payload.caller.userId,
            accepted: false,
            reason: 'busy',
          },
          () => {},
        );
        return;
      }

      setActiveCall({
        callId: payload.callId,
        conversationId: payload.conversationId,
        mode: payload.mode,
        peer: payload.caller,
        direction: 'incoming',
      });
      setCallState('ringing');
    };

    const handleAnswered = async (payload: CallResponseEvent) => {
      const current = activeCallRef.current;

      if (!current || current.callId !== payload.callId) {
        return;
      }

      if (ringTimerRef.current) {
        clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
      }

      if (!payload.accepted) {
        toast.info(
          payload.reason === 'busy'
            ? `${current.peer.name} is on another call.`
            : `${current.peer.name} declined the call.`,
        );
        cleanupCall();
        return;
      }

      const stream = localStreamRef.current;

      if (!stream) {
        cleanupCall();
        return;
      }

      setCallState('connecting');

      try {
        const pc = await createPeerConnection(current, stream);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        if (offer.sdp) {
          socket.emit('call:signal', {
            callId: current.callId,
            conversationId: current.conversationId,
            toUserId: current.peer.userId,
            signal: { type: 'offer', sdp: offer.sdp },
          });
        }
      } catch {
        toast.error('Could not establish call connection.');
        endCall();
      }
    };

    const handleSignal = async (payload: CallSignalEvent) => {
      const current = activeCallRef.current;
      const pc = pcRef.current;

      if (!current || !pc || current.callId !== payload.callId) {
        return;
      }

      try {
        if (payload.signal.type === 'offer') {
          await pc.setRemoteDescription({ type: 'offer', sdp: payload.signal.sdp });
          await flushCandidates(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          if (answer.sdp) {
            socket.emit('call:signal', {
              callId: current.callId,
              conversationId: current.conversationId,
              toUserId: payload.fromUserId,
              signal: { type: 'answer', sdp: answer.sdp },
            });
          }
          return;
        }

        if (payload.signal.type === 'answer') {
          await pc.setRemoteDescription({ type: 'answer', sdp: payload.signal.sdp });
          await flushCandidates(pc);
          return;
        }

        if (payload.signal.type === 'ice-candidate') {
          if (pc.remoteDescription) {
            await pc.addIceCandidate(payload.signal.candidate);
          } else {
            pendingCandidatesRef.current.push(payload.signal.candidate);
          }
        }
      } catch {
        toast.error('Call signaling failed.');
        endCall();
      }
    };

    const handleEnded = (payload: CallEndedEvent) => {
      const current = activeCallRef.current;

      if (!current || current.callId !== payload.callId) {
        return;
      }

      if (payload.endedById !== user.id) {
        if (payload.reason === 'disconnected') {
          toast.info(`${current.peer.name} disconnected.`);
        } else if (payload.reason === 'missed') {
          toast.info(`Missed call from ${current.peer.name}.`);
        } else {
          toast.info('Call ended.');
        }
      }

      cleanupCall();
    };

    socket.on('call:incoming', handleIncoming);
    socket.on('call:answered', (payload) => void handleAnswered(payload));
    socket.on('call:signal', (payload) => void handleSignal(payload));
    socket.on('call:ended', handleEnded);

    return () => {
      socket.off('call:incoming', handleIncoming);
      socket.off('call:answered');
      socket.off('call:signal');
      socket.off('call:ended', handleEnded);
    };
  }, [cleanupCall, createPeerConnection, endCall, flushCandidates, socket, user]);

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  return (
    <CallContext.Provider
      value={{
        callState,
        activeCall,
        localStream,
        remoteStream,
        isMuted,
        isCameraOff,
        isScreenSharing,
        minimized,
        durationSeconds,
        startCall,
        acceptCall,
        declineCall,
        endCall,
        toggleMute,
        toggleCamera,
        toggleScreenShare,
        setMinimized,
      }}
    >
      {children}
      <CallOverlay />
    </CallContext.Provider>
  );
}
