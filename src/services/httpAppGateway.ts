import {
  AppDomainSnapshot,
  AuthSession,
  CommunityComment,
  CommunityPostPreview,
  CourseRuntimeRecord,
  LibraryRuntimeRecord,
  ProfileState,
} from '../types/app';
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
import { normalizeAppDomainSnapshot } from './appRepository';

type RequestOptions = {
  allowEmpty?: boolean;
};

function trimBaseUrl(baseUrl: string) {
  return baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
}

async function parseJsonResponse<T>(response: Response, options: RequestOptions = {}): Promise<T> {
  const raw = response.status === 204 ? '' : await response.text();

  if (!response.ok) {
    let message = `HTTP ${response.status}: ${response.statusText}`;

    if (raw) {
      try {
        const payload = JSON.parse(raw) as { error?: string };
        if (typeof payload.error === 'string' && payload.error.trim()) {
          message = payload.error;
        }
      } catch {
        message = raw;
      }
    }

    throw new Error(message);
  }

  if (response.status === 204 || options.allowEmpty) {
    return null as T;
  }

  return raw ? (JSON.parse(raw) as T) : (null as T);
}

export function createHttpAppGateway(baseUrl: string): AppServiceContracts {
  const normalizedBaseUrl = trimBaseUrl(baseUrl);

  const requestJson = async <T>(
    path: string,
    init?: RequestInit,
    options?: RequestOptions,
  ): Promise<T> => {
    const response = await fetch(`${normalizedBaseUrl}${path}`, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      ...init,
    });

    return parseJsonResponse<T>(response, options);
  };

  return {
    auth: {
      readSession() {
        return requestJson<AuthSession | null>('/auth/session');
      },
      refreshSession() {
        return requestJson<AuthSession>('/auth/refresh', {
          method: 'POST',
        });
      },
      login(input: StudentAuthInput) {
        return requestJson('/auth/login', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      },
      register(input: StudentAuthInput) {
        return requestJson('/auth/register', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      },
      logout() {
        return requestJson('/auth/logout', { method: 'POST' }, { allowEmpty: true });
      },
      submitProfessorApplication(input: ProfessorApplicationInput) {
        return requestJson<ProfessorApplicationReceipt>('/auth/professor-applications', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      },
      async changePassword(input: ChangePasswordInput) {
        await requestJson<{ ok: true }>('/auth/change-password', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      },
      async deleteAccount(confirmText: string) {
        await requestJson<null>(
          '/auth/account',
          {
            method: 'DELETE',
            body: JSON.stringify({ confirmText }),
          },
          { allowEmpty: true },
        );
      },
    },
    profile: {
      read() {
        return requestJson<ProfileState>('/profile');
      },
      update(input: ProfileState) {
        return requestJson<ProfileState>('/profile', {
          method: 'PUT',
          body: JSON.stringify(input),
        });
      },
    },
    learning: {
      readCourseRuntime() {
        return requestJson<CourseRuntimeRecord>('/learning/course-runtime');
      },
      updateCourseRuntime(input: CourseRuntimeSyncInput) {
        return requestJson<CourseRuntimeRecord>(`/learning/course-runtime/${input.courseId}`, {
          method: 'PUT',
          body: JSON.stringify(input),
        });
      },
    },
    library: {
      readLibraryRuntime() {
        return requestJson<LibraryRuntimeRecord>('/library/runtime');
      },
      updateLibraryRuntime(input: LibraryRuntimeSyncInput) {
        return requestJson<LibraryRuntimeRecord>(`/library/runtime/${input.resourceId}`, {
          method: 'PUT',
          body: JSON.stringify(input),
        });
      },
    },
    sync: {
      async readSnapshot() {
        const snapshot = await requestJson<AppDomainSnapshot>('/sync/snapshot');
        return normalizeAppDomainSnapshot(snapshot);
      },
      async writeSnapshot(snapshot: AppDomainSnapshot) {
        const nextSnapshot = await requestJson<AppDomainSnapshot>('/sync/snapshot', {
          method: 'PUT',
          body: JSON.stringify(snapshot),
        });
        return normalizeAppDomainSnapshot(nextSnapshot);
      },
    },
    prayer: {
      async list(status = 'open') {
        const data = await requestJson<{ items: PrayerRequest[] }>(
          `/prayer/requests?status=${encodeURIComponent(status)}`,
        );
        return data?.items ?? [];
      },
      create(input: CreatePrayerInput) {
        return requestJson<PrayerRequest>('/prayer/requests', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      },
      intercede(id: string) {
        return requestJson<PrayerIntercessionResult>(
          `/prayer/requests/${encodeURIComponent(id)}/intercede`,
          { method: 'POST' },
        );
      },
      unintercede(id: string) {
        return requestJson<PrayerIntercessionResult>(
          `/prayer/requests/${encodeURIComponent(id)}/intercede`,
          { method: 'DELETE' },
        );
      },
      async setAnswered(id: string, answered: boolean) {
        const path = answered
          ? `/prayer/requests/${encodeURIComponent(id)}/answered`
          : `/prayer/requests/${encodeURIComponent(id)}/reopen`;
        await requestJson<PrayerRequest>(path, { method: 'POST' });
      },
      async delete(id: string) {
        await requestJson<null>(
          `/prayer/requests/${encodeURIComponent(id)}`,
          { method: 'DELETE' },
          { allowEmpty: true },
        );
      },
    },
    posts: {
      async list() {
        const data = await requestJson<{ items: CommunityPostPreview[] }>('/posts');
        return data?.items ?? [];
      },
      create(input: CreatePostInput) {
        return requestJson<CommunityPostPreview>('/posts', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      },
      async delete(id: string) {
        await requestJson<null>(
          `/posts/${encodeURIComponent(id)}`,
          { method: 'DELETE' },
          { allowEmpty: true },
        );
      },
      toggleLike(id: string) {
        return requestJson<PostLikeResult>(`/posts/${encodeURIComponent(id)}/like`, {
          method: 'POST',
        });
      },
      addComment(postId: string, content: string) {
        return requestJson<CommunityComment>(
          `/posts/${encodeURIComponent(postId)}/comments`,
          {
            method: 'POST',
            body: JSON.stringify({ content }),
          },
        );
      },
      async deleteComment(postId: string, commentId: string) {
        await requestJson<null>(
          `/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
          { method: 'DELETE' },
          { allowEmpty: true },
        );
      },
    },
    voice: {
      getState(roomId: string) {
        return requestJson<VoiceRoomState>(`/voice/rooms/${encodeURIComponent(roomId)}/state`);
      },
      requestSpeaker(roomId: string) {
        return requestJson<VoiceRoomState>(
          `/voice/rooms/${encodeURIComponent(roomId)}/request-speaker`,
          { method: 'POST' },
        );
      },
      cancelSpeakerRequest(roomId: string) {
        return requestJson<VoiceRoomState>(
          `/voice/rooms/${encodeURIComponent(roomId)}/cancel-speaker-request`,
          { method: 'POST' },
        );
      },
      promote(roomId: string, account: string) {
        return requestJson<VoiceRoomState>(
          `/voice/rooms/${encodeURIComponent(roomId)}/promote/${encodeURIComponent(account)}`,
          { method: 'POST' },
        );
      },
      demote(roomId: string, account: string) {
        return requestJson<VoiceRoomState>(
          `/voice/rooms/${encodeURIComponent(roomId)}/demote/${encodeURIComponent(account)}`,
          { method: 'POST' },
        );
      },
      declineRequest(roomId: string, account: string) {
        return requestJson<VoiceRoomState>(
          `/voice/rooms/${encodeURIComponent(roomId)}/decline-request/${encodeURIComponent(account)}`,
          { method: 'POST' },
        );
      },
    },
  };
}
