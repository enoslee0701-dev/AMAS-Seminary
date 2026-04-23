// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  authCredentialsSchema,
  professorApplicationSchema,
  snapshotPutSchema,
} from '../schemas.mjs';

describe('authCredentialsSchema', () => {
  it('accepts a minimal valid credential', () => {
    const parsed = authCredentialsSchema.parse({
      account: 'alice@amas.local',
      password: 'hunter2',
      degree: 'M.Div',
    });
    expect(parsed.account).toBe('alice@amas.local');
    expect(parsed.degree).toBe('M.Div');
  });

  it('rejects missing degree via safeParse', () => {
    const result = authCredentialsSchema.safeParse({
      account: 'alice',
      password: 'hunter2',
    });
    expect(result.success).toBe(false);
  });

  it('rejects empty-string account', () => {
    const result = authCredentialsSchema.safeParse({
      account: '',
      password: 'hunter2',
      degree: 'M.Div',
    });
    expect(result.success).toBe(false);
  });

  it('passthrough preserves extra fields (mode, displayName)', () => {
    const parsed = authCredentialsSchema.parse({
      account: 'alice',
      password: 'hunter2',
      degree: 'M.Div',
      mode: 'register',
      displayName: 'Alice',
      extra: 'kept',
    });
    expect(parsed.mode).toBe('register');
    expect(parsed.extra).toBe('kept');
  });
});

describe('professorApplicationSchema', () => {
  it('accepts a valid application', () => {
    const result = professorApplicationSchema.safeParse({
      name: 'Dr. Chen',
      email: 'chen@amas.local',
      focus: 'Missiology',
      institution: 'AMAS',
    });
    expect(result.success).toBe(true);
  });

  it('rejects missing focus', () => {
    const result = professorApplicationSchema.safeParse({
      name: 'Dr. Chen',
      email: 'chen@amas.local',
    });
    expect(result.success).toBe(false);
  });
});

describe('snapshotPutSchema', () => {
  it('accepts a minimal snapshot (empty object)', () => {
    const result = snapshotPutSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it('accepts a null authSession', () => {
    const result = snapshotPutSchema.safeParse({ authSession: null });
    expect(result.success).toBe(true);
  });

  it('accepts a shaped authSession and passes through extras', () => {
    const result = snapshotPutSchema.safeParse({
      version: 1,
      authSession: {
        account: 'alice',
        role: 'student',
        degree: 'M.Div',
        lastAuthenticatedAt: '2026-04-23T00:00:00Z',
        expiresAt: null,
      },
      profile: {
        name: 'Alice',
        role: 'M.Div 学员',
        bio: 'Hi.',
        email: 'alice@amas.local',
        location: 'Bangkok',
      },
      courseRuntime: { 'c-1': { any: 'thing' } },
      libraryRuntime: { 'r-1': { any: 'thing' } },
    });
    expect(result.success).toBe(true);
  });

  it('rejects a profile whose required string fields are missing', () => {
    const result = snapshotPutSchema.safeParse({
      profile: { name: 'incomplete' },
    });
    expect(result.success).toBe(false);
  });
});
