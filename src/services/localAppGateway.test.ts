import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localAppGateway } from './localAppGateway';

const localGatewayStorageKey = 'amas_local_gateway_state_v1';
const appDomainStorageKey = 'amas_app_domain_state_v1';

type StoredLocalGatewayState = {
  version: 1;
  currentSession: unknown;
  snapshotsByAccount: Record<string, unknown>;
  usersByAccount: Record<string, { account: string; passwordHash?: string; password?: string; degree: string; displayName: string; createdAt: string }>;
};

function readStoredState(): StoredLocalGatewayState | null {
  const raw = window.localStorage.getItem(localGatewayStorageKey);
  return raw ? (JSON.parse(raw) as StoredLocalGatewayState) : null;
}

function writeStoredState(state: StoredLocalGatewayState) {
  window.localStorage.setItem(localGatewayStorageKey, JSON.stringify(state));
}

const baseRegisterInput = {
  account: 'alice@amas.local',
  password: 'open-sesame',
  degree: 'M.Div' as const,
  displayName: 'Alice',
  mode: 'register' as const,
};

describe('localAppGateway auth hashing', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('stores only a bcrypt hash on register', async () => {
    await localAppGateway.auth.register(baseRegisterInput);

    const state = readStoredState();
    expect(state).not.toBeNull();
    const user = state?.usersByAccount[baseRegisterInput.account];
    expect(user).toBeDefined();
    expect(user?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(user?.password).toBeUndefined();
    expect(JSON.stringify(state)).not.toContain(baseRegisterInput.password);
  });

  it('succeeds on login with the correct password', async () => {
    await localAppGateway.auth.register(baseRegisterInput);
    await localAppGateway.auth.logout();

    const session = await localAppGateway.auth.login({ ...baseRegisterInput, mode: 'login' });
    expect(session.account).toBe(baseRegisterInput.account);
  });

  it('rejects login with the wrong password', async () => {
    await localAppGateway.auth.register(baseRegisterInput);
    await localAppGateway.auth.logout();

    await expect(
      localAppGateway.auth.login({ ...baseRegisterInput, password: 'wrong-password', mode: 'login' }),
    ).rejects.toThrow(/invalid/i);
  });

  it('upgrades a legacy plaintext user on first successful login', async () => {
    const legacyAccount = 'legacy@amas.local';
    const legacyPassword = 'legacy-secret';
    writeStoredState({
      version: 1,
      currentSession: null,
      snapshotsByAccount: {
        [legacyAccount]: {
          version: 1,
          authSession: null,
          profile: { name: 'Legacy', role: 'Legacy', bio: '', email: legacyAccount, location: '' },
          courseRuntime: {},
          libraryRuntime: {},
          posts: [],
          conversations: [],
          notifications: [],
          chatMessages: {},
          voiceRooms: [],
        },
      },
      usersByAccount: {
        [legacyAccount]: {
          account: legacyAccount,
          password: legacyPassword,
          degree: 'M.Div',
          displayName: 'Legacy',
          createdAt: new Date().toISOString(),
        },
      },
    });
    window.localStorage.removeItem(appDomainStorageKey);

    const session = await localAppGateway.auth.login({
      account: legacyAccount,
      password: legacyPassword,
      degree: 'M.Div',
      displayName: 'Legacy',
      mode: 'login',
    });
    expect(session.account).toBe(legacyAccount);

    const upgraded = readStoredState()?.usersByAccount[legacyAccount];
    expect(upgraded?.passwordHash).toBeDefined();
    expect(upgraded?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(upgraded?.password).toBeUndefined();
    expect(await bcrypt.compare(legacyPassword, upgraded?.passwordHash ?? '')).toBe(true);
  });
});

describe('localAppGateway changePassword', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('rejects when there is no current session', async () => {
    await expect(
      localAppGateway.auth.changePassword({ currentPassword: 'x', newPassword: 'newsecret' }),
    ).rejects.toThrow(/authentication required/i);
  });

  it('rejects when the currentPassword does not match', async () => {
    await localAppGateway.auth.register(baseRegisterInput);
    await expect(
      localAppGateway.auth.changePassword({ currentPassword: 'wrong', newPassword: 'newsecret' }),
    ).rejects.toThrow(/current password is incorrect/i);
  });

  it('rejects when the new password is too short', async () => {
    await localAppGateway.auth.register(baseRegisterInput);
    await expect(
      localAppGateway.auth.changePassword({ currentPassword: baseRegisterInput.password, newPassword: 'abc' }),
    ).rejects.toThrow(/at least 6/i);
  });

  it('rotates the hash so login fails with the old password and succeeds with the new', async () => {
    await localAppGateway.auth.register(baseRegisterInput);
    const newPassword = 'totally-new-secret';
    await localAppGateway.auth.changePassword({
      currentPassword: baseRegisterInput.password,
      newPassword,
    });

    // Stored hash actually differs from the original.
    const stored = readStoredState()?.usersByAccount[baseRegisterInput.account];
    expect(stored?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(await bcrypt.compare(newPassword, stored?.passwordHash ?? '')).toBe(true);

    await localAppGateway.auth.logout();

    // Old password no longer works.
    await expect(
      localAppGateway.auth.login({ ...baseRegisterInput, mode: 'login' }),
    ).rejects.toThrow(/invalid/i);

    // New password does.
    const session = await localAppGateway.auth.login({
      ...baseRegisterInput,
      password: newPassword,
      mode: 'login',
    });
    expect(session.account).toBe(baseRegisterInput.account);
  });
});

describe('localAppGateway deleteAccount', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('rejects without an authenticated session', async () => {
    await expect(localAppGateway.auth.deleteAccount('DELETE')).rejects.toThrow(/authentication required/i);
  });

  it('rejects when confirmText is not the literal "DELETE"', async () => {
    await localAppGateway.auth.register(baseRegisterInput);
    await expect(localAppGateway.auth.deleteAccount('delete')).rejects.toThrow(/DELETE/);
  });

  it('drops the user row + snapshot, clears the session, and lets the account re-register', async () => {
    await localAppGateway.auth.register(baseRegisterInput);

    // Sanity: data is present pre-delete.
    const before = readStoredState();
    expect(before?.usersByAccount[baseRegisterInput.account]).toBeDefined();
    expect(before?.snapshotsByAccount[baseRegisterInput.account]).toBeDefined();
    expect(before?.currentSession).not.toBeNull();

    await localAppGateway.auth.deleteAccount('DELETE');

    const after = readStoredState();
    expect(after?.currentSession).toBeNull();
    expect(after?.usersByAccount[baseRegisterInput.account]).toBeUndefined();
    expect(after?.snapshotsByAccount[baseRegisterInput.account]).toBeUndefined();

    // Re-register works (no duplicate-account clash).
    const session = await localAppGateway.auth.register(baseRegisterInput);
    expect(session.account).toBe(baseRegisterInput.account);
  });
});

describe('register does not confuse snapshot rows with user rows', () => {
  it('registers a fresh account even when localStorage has a leftover snapshot for it', async () => {
    const { localAppGateway } = await import('./localAppGateway');
    const account = `leftover-${Date.now()}@amas.local`;

    // Simulate localStorage that carries a snapshot under the account key
    // but no user row — e.g. from anonymous browsing or a legacy app version.
    window.localStorage.setItem(
      'amas_local_gateway_state_v1',
      JSON.stringify({
        version: 1,
        currentSession: null,
        usersByAccount: {},
        snapshotsByAccount: {
          [account]: { version: 1, profile: { name: '', role: '', bio: '', email: '', location: '' } },
        },
      }),
    );

    const session = await localAppGateway.auth.register({
      account,
      password: 'correct-horse',
      degree: 'M.Div',
      displayName: 'Fresh User',
      mode: 'register',
    });

    expect(session.account).toBe(account);
  });
});
