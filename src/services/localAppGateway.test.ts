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
