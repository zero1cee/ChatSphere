import { z } from 'zod';

export const callModeSchema = z.enum(['audio', 'video']);

export const callInviteSchema = z
  .object({
    callId: z.uuid(),
    conversationId: z.uuid(),
    mode: callModeSchema,
  })
  .strict();

export const callRespondSchema = z
  .object({
    callId: z.uuid(),
    conversationId: z.uuid(),
    toUserId: z.uuid(),
    accepted: z.boolean(),
    reason: z.enum(['declined', 'busy']).optional(),
  })
  .strict();

export const callEndSchema = z
  .object({
    callId: z.uuid(),
    conversationId: z.uuid(),
    toUserId: z.uuid(),
    reason: z.enum(['hangup', 'missed', 'disconnected']).optional(),
  })
  .strict();

export const callSignalSchema = z
  .object({
    callId: z.uuid(),
    conversationId: z.uuid(),
    toUserId: z.uuid(),
    signal: z.discriminatedUnion('type', [
      z
        .object({
          type: z.literal('offer'),
          sdp: z.string().min(1).max(64_000),
        })
        .strict(),
      z
        .object({
          type: z.literal('answer'),
          sdp: z.string().min(1).max(64_000),
        })
        .strict(),
      z
        .object({
          type: z.literal('ice-candidate'),
          candidate: z
            .object({
              candidate: z.string().max(4096),
              sdpMid: z.string().max(128).nullable().optional(),
              sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
              usernameFragment: z.string().max(256).nullable().optional(),
            })
            .strict(),
        })
        .strict(),
    ]),
  })
  .strict();

export type CallInviteInput = z.infer<typeof callInviteSchema>;
export type CallRespondInput = z.infer<typeof callRespondSchema>;
export type CallEndInput = z.infer<typeof callEndSchema>;
export type CallSignalInput = z.infer<typeof callSignalSchema>;
