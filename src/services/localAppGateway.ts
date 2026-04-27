import bcrypt from 'bcryptjs';
import { AppDomainSnapshot, AuthSession, CommunityComment, CommunityPostPreview } from '../types/app';
import {
  AppServiceContracts,
  ChangePasswordInput,
  CourseRuntimeSyncInput,
  CreatePostInput,
  CreatePrayerInput,
  LibraryRuntimeSyncInput,
  PostLikeResult,
  PrayerIntercessionResult,
  PrayerRequest,
  ProfessorApplicationInput,
  ProfessorApplicationReceipt,
  StudentAuthInput,
  VoiceRoomState,
} from './appContracts';
import {
  createDefaultAppDomainSnapshot,
  normalizeAppDomainSnapshot,
  readAppDomainSnapshot,
  writeAppDomainSnapshot,
} from './appRepository';

const localGatewayStorageKey = 'amas_local_gateway_state_v1';
// Prayer board key — namespaced PER ACCOUNT (see resolvePrayerStorageKey).
// Local mode is fundamentally single-user: there's no server in between, so
// nothing is "shared" across accounts even in the same browser. Each account
// gets its own isolated localStorage bucket; the board for account A is not
// visible from account B's session.
const localPrayerStorageKeyPrefix = 'amas_local_prayer_v1';
const anonymousAccount = '__anonymous__';
const localSessionTtlMs = 1000 * 60 * 60 * 12;
const localPasswordHashCostFactor = 10;

function resolvePrayerStorageKey(account: string | null | undefined) {
  return `${localPrayerStorageKeyPrefix}::${resolveAccountKey(account)}`;
}

type LocalPrayerStored = Omit<PrayerRequest, 'currentUserPrayed' | 'isAuthor' | 'authorAccount'> & {
  authorAccount: string;
  intercessionAccounts: string[];
};

type LocalPrayerStateRecord = {
  version: 1;
  requests: LocalPrayerStored[];
};

function readPrayerState(account: string | null | undefined): LocalPrayerStateRecord {
  const stored = readStorageValue<LocalPrayerStateRecord>(resolvePrayerStorageKey(account));
  if (!stored || !Array.isArray(stored.requests)) {
    return { version: 1, requests: [] };
  }
  return {
    version: 1,
    requests: stored.requests
      .filter((item): item is LocalPrayerStored => Boolean(item) && typeof item.id === 'string')
      .map((item) => ({
        ...item,
        intercessionAccounts: Array.isArray(item.intercessionAccounts)
          ? item.intercessionAccounts.filter((a) => typeof a === 'string')
          : [],
        intercessionCount: Math.max(
          0,
          Array.isArray(item.intercessionAccounts) ? item.intercessionAccounts.length : 0,
        ),
      })),
  };
}

function writePrayerState(account: string | null | undefined, state: LocalPrayerStateRecord) {
  writeStorageValue(resolvePrayerStorageKey(account), state);
}

function projectPrayerRequest(stored: LocalPrayerStored, viewer: string | null): PrayerRequest {
  const isAuthor = Boolean(viewer) && stored.authorAccount === viewer;
  const isAnon = Boolean(stored.authorAnonymous);
  return {
    id: stored.id,
    authorName: isAnon && !isAuthor ? '匿名同工' : stored.authorName,
    authorAnonymous: isAnon,
    topic: stored.topic,
    title: stored.title,
    body: stored.body,
    status: stored.status,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
    intercessionCount: stored.intercessionAccounts.length,
    currentUserPrayed: viewer ? stored.intercessionAccounts.includes(viewer) : false,
    ...(isAuthor ? { authorAccount: stored.authorAccount, isAuthor: true } : {}),
  };
}

function generateLocalId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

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
  // Local mode prayer board. Cross-user features can't be shared without a
  // server, so each account in this browser sees only its own posts. The
  // localStorage key is account-scoped (resolvePrayerStorageKey) so logging
  // out and back in as a different user reveals a different board.
  prayer: {
    async list(status = 'open') {
      const state = readLocalGatewayState();
      const viewer = getCurrentAccount(state);
      const board = readPrayerState(viewer);
      const items = board.requests.map((stored) => projectPrayerRequest(stored, viewer));
      const filtered =
        status === 'all' ? items : items.filter((item) => item.status === status);
      // Open by createdAt DESC; answered by updatedAt DESC; mixed: open first.
      return filtered.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
        const left = a.status === 'open' ? a.createdAt : a.updatedAt;
        const right = b.status === 'open' ? b.createdAt : b.updatedAt;
        return right.localeCompare(left);
      });
    },
    async create(input: CreatePrayerInput) {
      const state = readLocalGatewayState();
      const viewer = getCurrentAccount(state);
      if (!viewer) {
        throw new Error('Authentication required.');
      }
      const board = readPrayerState(viewer);
      const now = new Date().toISOString();
      const stored = state.usersByAccount[resolveAccountKey(viewer)];
      const authorName = stored?.displayName?.trim() || viewer;
      const next: LocalPrayerStored = {
        id: generateLocalId(),
        authorAccount: viewer,
        authorName,
        authorAnonymous: Boolean(input.anonymous),
        topic: input.topic.trim(),
        title: input.title.trim(),
        body: input.body.trim(),
        status: 'open',
        createdAt: now,
        updatedAt: now,
        intercessionCount: 0,
        intercessionAccounts: [],
      };
      writePrayerState(viewer, { version: 1, requests: [next, ...board.requests] });
      return projectPrayerRequest(next, viewer);
    },
    async intercede(id: string): Promise<PrayerIntercessionResult> {
      const state = readLocalGatewayState();
      const viewer = getCurrentAccount(state);
      if (!viewer) {
        throw new Error('Authentication required.');
      }
      const board = readPrayerState(viewer);
      const target = board.requests.find((item) => item.id === id);
      if (!target) {
        throw new Error('Prayer request not found.');
      }
      if (!target.intercessionAccounts.includes(viewer)) {
        target.intercessionAccounts = [...target.intercessionAccounts, viewer];
      }
      writePrayerState(viewer, board);
      return {
        intercessionCount: target.intercessionAccounts.length,
        currentUserPrayed: true,
      };
    },
    async unintercede(id: string): Promise<PrayerIntercessionResult> {
      const state = readLocalGatewayState();
      const viewer = getCurrentAccount(state);
      if (!viewer) {
        throw new Error('Authentication required.');
      }
      const board = readPrayerState(viewer);
      const target = board.requests.find((item) => item.id === id);
      if (!target) {
        throw new Error('Prayer request not found.');
      }
      target.intercessionAccounts = target.intercessionAccounts.filter((a) => a !== viewer);
      writePrayerState(viewer, board);
      return {
        intercessionCount: target.intercessionAccounts.length,
        currentUserPrayed: false,
      };
    },
    async setAnswered(id: string, answered: boolean) {
      const state = readLocalGatewayState();
      const viewer = getCurrentAccount(state);
      if (!viewer) {
        throw new Error('Authentication required.');
      }
      const board = readPrayerState(viewer);
      const target = board.requests.find((item) => item.id === id);
      if (!target) {
        throw new Error('Prayer request not found.');
      }
      if (target.authorAccount !== viewer) {
        throw new Error('Only the author can change the status of this request.');
      }
      target.status = answered ? 'answered' : 'open';
      target.updatedAt = new Date().toISOString();
      writePrayerState(viewer, board);
    },
    async delete(id: string) {
      const state = readLocalGatewayState();
      const viewer = getCurrentAccount(state);
      if (!viewer) {
        throw new Error('Authentication required.');
      }
      const board = readPrayerState(viewer);
      const target = board.requests.find((item) => item.id === id);
      if (!target) {
        throw new Error('Prayer request not found.');
      }
      if (target.authorAccount !== viewer) {
        throw new Error('Only the author can delete this request.');
      }
      writePrayerState(viewer, {
        version: 1,
        requests: board.requests.filter((item) => item.id !== id),
      });
    },
  },
  // Local mode is single-user; cross-user features fall back to in-snapshot
  // storage. Posts mutated here are visible only to the current account, so
  // there's no cross-browser fan-out — the same fallback the legacy code
  // already shipped via the snapshot's `posts` array.
  posts: {
    async list() {
      const state = readLocalGatewayState();
      const snapshot = getSnapshotForAccount(state, getCurrentAccount(state));
      return snapshot.posts;
    },
    async create(input: CreatePostInput) {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      if (!account) {
        throw new Error('Authentication required.');
      }
      const snapshot = getSnapshotForAccount(state, account);
      const stored = state.usersByAccount[resolveAccountKey(account)];
      const authorName = stored?.displayName?.trim() || account;
      const authorRole = stored?.degree ? `${stored.degree} 学员` : '亚洲宣教神学院 学员';
      const post: CommunityPostPreview = {
        id: generateLocalId(),
        author: authorName,
        role: authorRole,
        time: new Date().toISOString(),
        content: input.content.trim(),
        badge: input.badge?.trim() || '校友动态',
        ...(input.courseId ? { courseId: input.courseId } : {}),
        ...(input.voiceRoomId ? { voiceRoomId: input.voiceRoomId } : {}),
        ...(input.voiceRoomTitle ? { voiceRoomTitle: input.voiceRoomTitle } : {}),
        likes: 0,
        liked: false,
        comments: [],
      };
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...snapshot,
        posts: [post, ...snapshot.posts],
      });
      persistAccountSnapshot(state, account, nextSnapshot);
      return post;
    },
    async delete(id: string) {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      if (!account) {
        throw new Error('Authentication required.');
      }
      const snapshot = getSnapshotForAccount(state, account);
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...snapshot,
        posts: snapshot.posts.filter((post) => post.id !== id),
      });
      persistAccountSnapshot(state, account, nextSnapshot);
    },
    async toggleLike(id: string): Promise<PostLikeResult> {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      if (!account) {
        throw new Error('Authentication required.');
      }
      const snapshot = getSnapshotForAccount(state, account);
      const target = snapshot.posts.find((post) => post.id === id);
      if (!target) {
        throw new Error('Post not found.');
      }
      const nextLiked = !target.liked;
      const nextLikes = Math.max(0, target.likes + (nextLiked ? 1 : -1));
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...snapshot,
        posts: snapshot.posts.map((post) =>
          post.id === id ? { ...post, liked: nextLiked, likes: nextLikes } : post,
        ),
      });
      persistAccountSnapshot(state, account, nextSnapshot);
      return { likes: nextLikes, liked: nextLiked };
    },
    async addComment(postId: string, content: string): Promise<CommunityComment> {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      if (!account) {
        throw new Error('Authentication required.');
      }
      const snapshot = getSnapshotForAccount(state, account);
      const target = snapshot.posts.find((post) => post.id === postId);
      if (!target) {
        throw new Error('Post not found.');
      }
      const stored = state.usersByAccount[resolveAccountKey(account)];
      const authorName = stored?.displayName?.trim() || account;
      const comment: CommunityComment = {
        id: generateLocalId(),
        author: authorName,
        content: content.trim(),
        time: new Date().toISOString(),
      };
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...snapshot,
        posts: snapshot.posts.map((post) =>
          post.id === postId ? { ...post, comments: [...post.comments, comment] } : post,
        ),
      });
      persistAccountSnapshot(state, account, nextSnapshot);
      return comment;
    },
    async deleteComment(postId: string, commentId: string) {
      const state = readLocalGatewayState();
      const account = getCurrentAccount(state);
      if (!account) {
        throw new Error('Authentication required.');
      }
      const snapshot = getSnapshotForAccount(state, account);
      const nextSnapshot = normalizeAppDomainSnapshot({
        ...snapshot,
        posts: snapshot.posts.map((post) =>
          post.id === postId
            ? { ...post, comments: post.comments.filter((c) => c.id !== commentId) }
            : post,
        ),
      });
      persistAccountSnapshot(state, account, nextSnapshot);
    },
  },
  // Local mode is fundamentally single-user — there's no LiveKit between
  // sessions, so the host/speaker/listener machinery has nothing real to
  // gate. We return a stable "current user is the host" state so the UI
  // renders correctly without ever seeing a 503-on-mutation. Mutations are
  // no-ops that just echo back the same state.
  voice: {
    async getState(_roomId: string): Promise<VoiceRoomState> {
      return readLocalVoiceState();
    },
    async requestSpeaker(_roomId: string) {
      return readLocalVoiceState();
    },
    async cancelSpeakerRequest(_roomId: string) {
      return readLocalVoiceState();
    },
    async promote(_roomId: string, _account: string) {
      return readLocalVoiceState();
    },
    async demote(_roomId: string, _account: string) {
      return readLocalVoiceState();
    },
    async declineRequest(_roomId: string, _account: string) {
      return readLocalVoiceState();
    },
  },
};

function readLocalVoiceState(): VoiceRoomState {
  const account = getCurrentAccount(readLocalGatewayState());
  return {
    hostAccount: account,
    speakers: [],
    pendingRequests: [],
    currentUserRole: account ? 'host' : null,
  };
}
