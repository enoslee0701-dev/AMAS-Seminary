import bcrypt from 'bcryptjs';
import { AppDomainSnapshot, AuthSession } from '../types/app';
import {
  AppServiceContracts,
  ChangePasswordInput,
  CourseRuntimeSyncInput,
  LibraryRuntimeSyncInput,
  ProfessorApplicationInput,
  ProfessorApplicationReceipt,
  StudentAuthInput,
} from './appContracts';
import {
  createDefaultAppDomainSnapshot,
  normalizeAppDomainSnapshot,
  readAppDomainSnapshot,
  writeAppDomainSnapshot,
} from './appRepository';

const localGatewayStorageKey = 'amas_local_gateway_state_v1';
const anonymousAccount = '__anonymous__';
const localSessionTtlMs = 1000 * 60 * 60 * 12;
const localPasswordHashCostFactor = 10;

type LocalStoredUser = {
  account: string;
  passwordHash?: string;
  password?: string;
  degree: string;
  displayName: string;
  createdAt: string;
};

type LocalGatewayState = {
  version: 1;
  currentSession: AuthSession | null;
  snapshotsByAccount: Record<string, AppDomainSnapshot>;
  usersByAccount: Record<string, LocalStoredUser>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readStorageValue<T>(key: string): T | null {
  try {
    const stored = window.localStorage.getItem(key);
    return stored ? (JSON.parse(stored) as T) : null;
  } catch {
    return null;
  }
}

function writeStorageValue(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage failures in rebuild shell.
  }
}

function buildAuthSession(input: StudentAuthInput): AuthSession {
  const lastAuthenticatedAt = new Date().toISOString();
  return {
    account: input.account.trim(),
    role: 'student',
    degree: input.degree,
    lastAuthenticatedAt,
    expiresAt: new Date(Date.parse(lastAuthenticatedAt) + localSessionTtlMs).toISOString(),
  };
}

function refreshAuthSession(session: AuthSession): AuthSession {
  const lastAuthenticatedAt = new Date().toISOString();
  return {
    ...session,
    lastAuthenticatedAt,
    expiresAt: new Date(Date.parse(lastAuthenticatedAt) + localSessionTtlMs).toISOString(),
  };
}

function createProfessorReceipt(_input: ProfessorApplicationInput): ProfessorApplicationReceipt {
  return {
    submittedAt: new Date().toISOString(),
    status: 'submitted',
  };
}

function resolveAccountKey(account: string | null | undefined) {
  return account?.trim() || anonymousAccount;
}

function normalizeStoredSnapshot(snapshot: unknown) {
  return normalizeAppDomainSnapshot({
    ...normalizeAppDomainSnapshot(snapshot),
    authSession: null,
  });
}

function createSeedSnapshot(input: StudentAuthInput, snapshot?: AppDomainSnapshot | null, forceIdentity = false) {
  const baseSnapshot = normalizeStoredSnapshot(snapshot ?? createDefaultAppDomainSnapshot());
  const shouldApplyIdentity = forceIdentity || !snapshot;

  return normalizeAppDomainSnapshot({
    ...baseSnapshot,
    authSession: null,
    profile: {
      ...baseSnapshot.profile,
      name: shouldApplyIdentity ? input.displayName : baseSnapshot.profile.name,
      role: shouldApplyIdentity ? `${input.degree} 学员` : baseSnapshot.profile.role,
      email: input.account.trim(),
    },
  });
}

function normalizeStoredUser(value: unknown, accountKey: string): LocalStoredUser | null {
  if (!isRecord(value)) {
    return null;
  }

  const account = typeof value.account === 'string' && value.account.trim() ? value.account.trim() : accountKey;
  const passwordHash = typeof value.passwordHash === 'string' && value.passwordHash ? value.passwordHash : undefined;
  const legacyPassword = typeof value.password === 'string' && value.password ? value.password : undefined;
  if (!passwordHash && !legacyPassword) {
    return null;
  }

  return {
    account,
    passwordHash,
    password: legacyPassword,
    degree: typeof value.degree === 'string' ? value.degree : '',
    displayName: typeof value.displayName === 'string' && value.displayName ? value.displayName : account,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : new Date().toISOString(),
  };
}

function normalizeLocalGatewayState(value: unknown): LocalGatewayState {
  if (!isRecord(value) || !isRecord(value.snapshotsByAccount)) {
    return {
      version: 1,
      currentSession: null,
      snapshotsByAccount: {},
      usersByAccount: {},
    };
  }

  const usersByAccount: Record<string, LocalStoredUser> = {};
  if (isRecord(value.usersByAccount)) {
    for (const [account, entry] of Object.entries(value.usersByAccount)) {
      const normalizedUser = normalizeStoredUser(entry, account);
      if (normalizedUser) {
        usersByAccount[account] = normalizedUser;
      }
    }
  }

  return {
    version: 1,
    currentSession: value.currentSession === null || isRecord(value.currentSession) ? (value.currentSession as AuthSession | null) : null,
    snapshotsByAccount: Object.fromEntries(
      Object.entries(value.snapshotsByAccount).map(([account, snapshot]) => [account, normalizeStoredSnapshot(snapshot)]),
    ),
    usersByAccount,
  };
}

function getCurrentAccount(state: LocalGatewayState) {
  return state.currentSession?.account ?? null;
}

function getSnapshotForAccount(state: LocalGatewayState, account: string | null | undefined) {
  const accountKey = resolveAccountKey(account);
  return normalizeStoredSnapshot(state.snapshotsByAccount[accountKey] ?? createDefaultAppDomainSnapshot());
}

function buildResponseSnapshot(state: LocalGatewayState, account: string | null | undefined) {
  return normalizeAppDomainSnapshot({
    ...getSnapshotForAccount(state, account),
    authSession: account ? state.currentSession : null,
  });
}

function saveLocalGatewayState(state: LocalGatewayState) {
  const normalizedState = normalizeLocalGatewayState(state);
  writeStorageValue(localGatewayStorageKey, normalizedState);
  writeAppDomainSnapshot(buildResponseSnapshot(normalizedState, getCurrentAccount(normalizedState)));
  return normalizedState;
}

function createMigratedGatewayState(): LocalGatewayState {
  const snapshot = readAppDomainSnapshot();
  const migratedState = {
    version: 1,
    currentSession: snapshot.authSession,
    snapshotsByAccount: {
      [resolveAccountKey(snapshot.authSession?.account ?? snapshot.profile.email ?? null)]: normalizeStoredSnapshot(snapshot),
    },
    usersByAccount: {},
  } satisfies LocalGatewayState;

  return saveLocalGatewayState(migratedState);
}

function readLocalGatewayState() {
  const storedState = readStorageValue<LocalGatewayState>(localGatewayStorageKey);
  if (!storedState) {
    return createMigratedGatewayState();
  }

  const normalizedState = normalizeLocalGatewayState(storedState);
  writeAppDomainSnapshot(buildResponseSnapshot(normalizedState, getCurrentAccount(normalizedState)));
  return normalizedState;
}

function persistAccountSnapshot(
  state: LocalGatewayState,
  account: string | null | undefined,
  snapshot: AppDomainSnapshot,
  nextSession = state.currentSession,
) {
  return saveLocalGatewayState({
    ...state,
    currentSession: nextSession,
    snapshotsByAccount: {
      ...state.snapshotsByAccount,
      [resolveAccountKey(account)]: normalizeStoredSnapshot(snapshot),
    },
  });
}

export const localAppGateway: AppServiceContracts = {
  auth: {
    async readSession() {
      return readLocalGatewayState().currentSession;
    },
    async refreshSession() {
      const state = readLocalGatewayState();
      if (!state.currentSession) {
        throw new Error('Authentication required.');
      }

      const nextSession = refreshAuthSession(state.currentSession);
      saveLocalGatewayState({
        ...state,
        currentSession: nextSession,
      });

      return nextSession;
    },
    async login(input) {
      const state = readLocalGatewayState();
      const accountKey = resolveAccountKey(input.account);
      const storedUser = state.usersByAccount[accountKey] ?? null;

      let passwordMatches = false;
      let upgradedUser: LocalStoredUser | null = null;
      if (storedUser) {
        if (storedUser.passwordHash) {
          passwordMatches = await bcrypt.compare(input.password, storedUser.passwordHash);
        } else if (typeof storedUser.password === 'string' && storedUser.password) {
          passwordMatches = storedUser.password === input.password;
          if (passwordMatches) {
            const upgradedHash = await bcrypt.hash(input.password, localPasswordHashCostFactor);
            upgradedUser = {
              account: storedUser.account,
              degree: storedUser.degree,
              displayName: storedUser.displayName,
              createdAt: storedUser.createdAt,
              passwordHash: upgradedHash,
            };
          }
        }
      }

      if (!storedUser || !passwordMatches) {
        throw new Error('Invalid account or password.');
      }

      const nextSession = buildAuthSession(input);
      const nextUsersByAccount = upgradedUser
        ? { ...state.usersByAccount, [accountKey]: upgradedUser }
        : state.usersByAccount;
      const nextState = saveLocalGatewayState({
        ...state,
        currentSession: nextSession,
        snapshotsByAccount: {
          ...state.snapshotsByAccount,
          [accountKey]: createSeedSnapshot(input, state.snapshotsByAccount[accountKey]),
        },
        usersByAccount: nextUsersByAccount,
      });

      return nextState.currentSession as AuthSession;
    },
    async register(input) {
      const state = readLocalGatewayState();
      const accountKey = resolveAccountKey(input.account);
      // The source of truth for "account exists" is the user row, not the
      // snapshot row. Snapshots are also keyed by account, but anonymous
      // browsing and legacy localStorage shapes can leave snapshot rows
      // behind without a corresponding user — trusting them blocks
      // legitimate registrations after the first page visit.
      if (state.usersByAccount[accountKey]) {
        throw new Error('Account already exists.');
      }

      const passwordHash = await bcrypt.hash(input.password, localPasswordHashCostFactor);
      const nextSession = buildAuthSession(input);
      const trimmedAccount = input.account.trim();
      const nextUser: LocalStoredUser = {
        account: trimmedAccount,
        passwordHash,
        degree: input.degree,
        displayName: input.displayName?.trim() || trimmedAccount,
        createdAt: new Date().toISOString(),
      };
      const nextState = saveLocalGatewayState({
        ...state,
        currentSession: nextSession,
        snapshotsByAccount: {
          ...state.snapshotsByAccount,
          [accountKey]: createSeedSnapshot(input, null, true),
        },
        usersByAccount: {
          ...state.usersByAccount,
          [accountKey]: nextUser,
        },
      });

      return nextState.currentSession as AuthSession;
    },
    async logout() {
      saveLocalGatewayState({
        ...readLocalGatewayState(),
        currentSession: null,
      });

      return null;
    },
    async submitProfessorApplication(input) {
      return createProfessorReceipt(input);
    },
    async changePassword(input: ChangePasswordInput) {
      if (typeof input.newPassword !== 'string' || input.newPassword.length < 6) {
        throw new Error('New password must be at least 6 characters.');
      }
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      if (!account) {
        throw new Error('Authentication required.');
      }
      const accountKey = resolveAccountKey(account);
      const storedUser = state.usersByAccount[accountKey] ?? null;
      if (!storedUser) {
        throw new Error('Authentication required.');
      }

      // Verify currentPassword against the stored hash (or legacy plaintext).
      let matches = false;
      if (storedUser.passwordHash) {
        matches = await bcrypt.compare(input.currentPassword, storedUser.passwordHash);
      } else if (typeof storedUser.password === 'string' && storedUser.password) {
        matches = storedUser.password === input.currentPassword;
      }
      if (!matches) {
        throw new Error('Current password is incorrect.');
      }

      const nextHash = await bcrypt.hash(input.newPassword, localPasswordHashCostFactor);
      const nextUser: LocalStoredUser = {
        account: storedUser.account,
        degree: storedUser.degree,
        displayName: storedUser.displayName,
        createdAt: storedUser.createdAt,
        passwordHash: nextHash,
      };
      saveLocalGatewayState({
        ...state,
        usersByAccount: {
          ...state.usersByAccount,
          [accountKey]: nextUser,
        },
      });
    },
    async deleteAccount(confirmText: string) {
      // Mirror the server contract: only the literal sentinel triggers the cascade.
      if (confirmText !== 'DELETE') {
        throw new Error('Confirmation text must be "DELETE".');
      }
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      if (!account) {
        throw new Error('Authentication required.');
      }
      const accountKey = resolveAccountKey(account);

      // Drop the user row + scoped snapshot, then clear the session pointer.
      const nextSnapshotsByAccount: Record<string, AppDomainSnapshot> = { ...state.snapshotsByAccount };
      delete nextSnapshotsByAccount[accountKey];
      const nextUsersByAccount: Record<string, LocalStoredUser> = { ...state.usersByAccount };
      delete nextUsersByAccount[accountKey];

      saveLocalGatewayState({
        ...state,
        currentSession: null,
        snapshotsByAccount: nextSnapshotsByAccount,
        usersByAccount: nextUsersByAccount,
      });
    },
  },
  profile: {
    async read() {
      const state = readLocalGatewayState();
      return buildResponseSnapshot(state, getCurrentAccount(state)).profile;
    },
    async update(input) {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...getSnapshotForAccount(state, account),
        profile: input,
      });

      persistAccountSnapshot(state, account, nextSnapshot);
      return nextSnapshot.profile;
    },
  },
  learning: {
    async readCourseRuntime() {
      const state = readLocalGatewayState();
      return buildResponseSnapshot(state, getCurrentAccount(state)).courseRuntime;
    },
    async updateCourseRuntime(input: CourseRuntimeSyncInput) {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      const snapshot = getSnapshotForAccount(state, account);
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...snapshot,
        courseRuntime: {
          ...snapshot.courseRuntime,
          [input.courseId]: input.runtime,
        },
      });

      persistAccountSnapshot(state, account, nextSnapshot);
      return nextSnapshot.courseRuntime;
    },
  },
  library: {
    async readLibraryRuntime() {
      const state = readLocalGatewayState();
      return buildResponseSnapshot(state, getCurrentAccount(state)).libraryRuntime;
    },
    async updateLibraryRuntime(input: LibraryRuntimeSyncInput) {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      const snapshot = getSnapshotForAccount(state, account);
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...snapshot,
        libraryRuntime: {
          ...snapshot.libraryRuntime,
          [input.resourceId]: input.runtime,
        },
      });

      persistAccountSnapshot(state, account, nextSnapshot);
      return nextSnapshot.libraryRuntime;
    },
  },
  sync: {
    async readSnapshot() {
      const state = readLocalGatewayState();
      return buildResponseSnapshot(state, getCurrentAccount(state));
    },
    async writeSnapshot(snapshot) {
      const state = readLocalGatewayState();
      const targetSession = snapshot.authSession ?? state.currentSession;
      const nextState = persistAccountSnapshot(state, targetSession?.account ?? null, snapshot, targetSession);

      return buildResponseSnapshot(nextState, targetSession?.account ?? null);
    },
  },
};
