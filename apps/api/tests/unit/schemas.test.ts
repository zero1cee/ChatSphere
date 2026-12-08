import {
  callInviteSchema,
  callRespondSchema,
  callSignalSchema,
  messageSearchQuerySchema,
  muteConversationSchema,
  registerSchema,
} from '@chatsphere/shared';
import { describe, expect, it } from 'vitest';

describe('auth schemas', () => {
  it('normalizes email and username casing', () => {
    const parsed = registerSchema.parse({
      name: '  Ada Lovelace  ',
      username: '  Ada_1  ',
      email: '  ADA@Example.COM  ',
      password: 'CorrectHorse123',
    });

    expect(parsed.name).toBe('Ada Lovelace');
    expect(parsed.username).toBe('ada_1');
    expect(parsed.email).toBe('ada@example.com');
  });

  it('rejects a weak password', () => {
    expect(() =>
      registerSchema.parse({
        name: 'Ada',
        username: 'ada',
        email: 'ada@example.com',
        password: 'short',
      }),
    ).toThrow();
  });

  it('rejects an invalid email and unknown fields', () => {
    expect(() =>
      registerSchema.parse({
        name: 'Ada',
        username: 'ada',
        email: 'not-an-email',
        password: 'CorrectHorse123',
      }),
    ).toThrow();

    expect(() =>
      registerSchema.parse({
        name: 'Ada',
        username: 'ada',
        email: 'ada@example.com',
        password: 'CorrectHorse123',
        isAdmin: true,
      }),
    ).toThrow();
  });
});

describe('message search schema', () => {
  it('trims valid search queries and enforces minimum length', () => {
    expect(messageSearchQuerySchema.parse({ q: '  hello world  ', limit: '15' })).toEqual({
      q: 'hello world',
      limit: 15,
    });

    expect(() => messageSearchQuerySchema.parse({ q: 'a' })).toThrow();
    expect(() => messageSearchQuerySchema.parse({ q: 'hello', limit: '50' })).toThrow();
  });
});

describe('mute conversation schema', () => {
  it('accepts ISO timestamps or null and rejects invalid strings', () => {
    expect(muteConversationSchema.parse({ mutedUntil: null })).toEqual({ mutedUntil: null });
    const iso = '2026-12-31T23:59:59.000Z';
    expect(muteConversationSchema.parse({ mutedUntil: iso })).toEqual({ mutedUntil: iso });
    expect(() => muteConversationSchema.parse({ mutedUntil: 'tomorrow' })).toThrow();
  });
});

describe('call signaling schemas', () => {
  it('validates call invite, response, and signal payloads', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(callInviteSchema.parse({ callId: id, conversationId: id, mode: 'video' })).toMatchObject(
      { mode: 'video' },
    );

    expect(
      callRespondSchema.parse({ callId: id, conversationId: id, toUserId: id, accepted: true }),
    ).toMatchObject({ accepted: true });

    expect(
      callSignalSchema.parse({
        callId: id,
        conversationId: id,
        toUserId: id,
        signal: { type: 'offer', sdp: 'v=0\r\n' },
      }),
    ).toMatchObject({ signal: { type: 'offer' } });

    expect(() =>
      callInviteSchema.parse({ callId: id, conversationId: id, mode: 'screen' }),
    ).toThrow();
  });
});
