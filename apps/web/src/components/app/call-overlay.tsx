'use client';

import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { useEffect, useRef } from 'react';

import { UserAvatar } from '@/components/app/user-avatar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useCall } from '@/providers/call-provider';

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function StreamVideo({
  stream,
  muted = false,
  className,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = videoRef.current;

    if (!element) {
      return;
    }

    element.srcObject = stream;
  }, [stream]);

  return <video ref={videoRef} autoPlay playsInline muted={muted} className={className} />;
}

export function CallOverlay() {
  const {
    callState,
    activeCall,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    isScreenSharing,
    minimized,
    durationSeconds,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
    setMinimized,
  } = useCall();

  if (callState === 'idle' || !activeCall) {
    return null;
  }

  const isVideo = activeCall.mode === 'video';
  const hasRemoteVideo = (remoteStream?.getVideoTracks().length ?? 0) > 0;
  const statusLabel =
    callState === 'calling'
      ? 'Calling…'
      : callState === 'ringing'
        ? isVideo
          ? 'Incoming video call'
          : 'Incoming voice call'
        : callState === 'connecting'
          ? 'Connecting…'
          : formatDuration(durationSeconds);

  if (callState === 'ringing') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Incoming call from ${activeCall.peer.name}`}
        className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:w-96"
      >
        <div className="flex items-center gap-3.5">
          <UserAvatar
            name={activeCall.peer.name}
            src={activeCall.peer.avatarUrl}
            size="lg"
            className="ring-2 ring-primary/30"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold">{activeCall.peer.name}</p>
            <p className="text-xs text-muted-foreground">{statusLabel}</p>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="rounded-xl"
            onClick={declineCall}
          >
            <PhoneOff className="size-4" aria-hidden="true" />
            Decline
          </Button>
          <Button type="button" size="sm" className="rounded-xl" onClick={() => void acceptCall()}>
            {isVideo ? (
              <Video className="size-4" aria-hidden="true" />
            ) : (
              <Phone className="size-4" aria-hidden="true" />
            )}
            Accept
          </Button>
        </div>
      </div>
    );
  }

  if (minimized) {
    return (
      <section
        aria-label="Active call"
        className="fixed bottom-4 right-4 z-50 w-72 overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        {isVideo && hasRemoteVideo ? (
          <div className="relative aspect-video bg-black">
            <StreamVideo stream={remoteStream} className="size-full object-cover" />
          </div>
        ) : (
          <div className="flex items-center gap-3 p-3">
            <UserAvatar name={activeCall.peer.name} src={activeCall.peer.avatarUrl} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{activeCall.peer.name}</p>
              <p className="text-xs text-muted-foreground">{statusLabel}</p>
            </div>
            {/* Keep audio playing while minimized */}
            <StreamVideo stream={remoteStream} className="sr-only" />
          </div>
        )}

        <div className="flex items-center justify-between border-t border-border/70 bg-background px-3 py-2">
          <span className="truncate text-xs font-medium text-muted-foreground">{statusLabel}</span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 rounded-full"
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              onClick={toggleMute}
            >
              {isMuted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 rounded-full"
              aria-label="Expand call"
              onClick={() => setMinimized(false)}
            >
              <Maximize2 className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="icon"
              className="size-8 rounded-full"
              aria-label="End call"
              onClick={endCall}
            >
              <PhoneOff className="size-3.5" />
            </Button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Call with ${activeCall.peer.name}`}
      className="fixed inset-0 z-50 flex flex-col bg-zinc-950 text-white"
    >
      <div className="flex items-center justify-between px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{activeCall.peer.name}</p>
          <p className="text-xs text-zinc-400">{statusLabel}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 rounded-full text-zinc-200 hover:bg-white/10 hover:text-white"
          aria-label="Minimize call"
          onClick={() => setMinimized(true)}
        >
          <Minimize2 className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        {isVideo && hasRemoteVideo ? (
          <StreamVideo
            stream={remoteStream}
            className="size-full max-h-full max-w-5xl rounded-2xl bg-zinc-900 object-cover"
          />
        ) : (
          <div className="flex flex-col items-center text-center">
            <UserAvatar
              name={activeCall.peer.name}
              src={activeCall.peer.avatarUrl}
              size="lg"
              className="size-24 text-2xl ring-4 ring-white/10"
            />
            <p className="mt-4 text-lg font-semibold">{activeCall.peer.name}</p>
            <p className="mt-1 text-sm text-zinc-400">{statusLabel}</p>
            <StreamVideo stream={remoteStream} className="sr-only" />
          </div>
        )}

        {isVideo && localStream ? (
          <div className="absolute bottom-6 right-6 w-36 overflow-hidden rounded-xl border border-white/15 bg-zinc-900 shadow-xl sm:w-48">
            <StreamVideo
              stream={localStream}
              muted
              className={cn(
                'aspect-video w-full object-cover',
                !isScreenSharing && '-scale-x-100',
                isCameraOff && !isScreenSharing && 'opacity-0',
              )}
            />
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-center gap-3 px-4 pb-8 pt-2">
        <Button
          type="button"
          variant={isMuted ? 'secondary' : 'ghost'}
          size="icon"
          className="size-12 rounded-full bg-white/10 text-white hover:bg-white/20"
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          onClick={toggleMute}
        >
          {isMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
        </Button>

        {isVideo ? (
          <>
            <Button
              type="button"
              variant={isCameraOff ? 'secondary' : 'ghost'}
              size="icon"
              className="size-12 rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
              onClick={toggleCamera}
            >
              {isCameraOff ? <VideoOff className="size-5" /> : <Video className="size-5" />}
            </Button>

            <Button
              type="button"
              variant={isScreenSharing ? 'secondary' : 'ghost'}
              size="icon"
              className="size-12 rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
              onClick={() => void toggleScreenShare()}
            >
              <MonitorUp className="size-5" />
            </Button>
          </>
        ) : null}

        <Button
          type="button"
          variant="destructive"
          size="icon"
          className="size-12 rounded-full"
          aria-label="End call"
          onClick={endCall}
        >
          <PhoneOff className="size-5" />
        </Button>
      </div>
    </div>
  );
}
