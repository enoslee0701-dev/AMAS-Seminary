import {
  AppDomainSnapshot,
  AuthDegree,
  AuthMode,
  AuthSession,
  CommunityComment,
  CommunityPostPreview,
  CourseRuntimeRecord,
  CourseRuntimeState,
  LibraryRuntimeRecord,
  LibraryRuntimeState,
  ProfileState,
} from '../types/app';

export type StudentAuthMode = Exclude<AuthMode, 'professor_apply'>;

export type StudentAuthInput = {
  account: string;
  password: string;
  degree: AuthDegree;
  displayName: string;
  mode: StudentAuthMode;
};

export type ProfessorApplicationInput = {
  name: string;
  email: string;
  institution: string;
  focus: string;
};

export type ProfessorApplicationReceipt = {
  submittedAt: string;
  status: 'submitted';
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type ProfileUpdateInput = ProfileState;

export type CourseRuntimeSyncInput = {
  courseId: string;
  runtime: CourseRuntimeState;
  source: 'manual' | 'quick_action' | 'restore';
};

export type LibraryRuntimeSyncInput = {
  resourceId: string;
  runtime: LibraryRuntimeState;
  source: 'view' | 'favorite' | 'download' | 'restore';
};

export interface AuthServiceContract {
  readSession(): Promise<AuthSession | null>;
  refreshSession(): Promise<AuthSession>;
  login(input: StudentAuthInput): Promise<AuthSession>;
  register(input: StudentAuthInput): Promise<AuthSession>;
  logout(): Promise<null>;
  submitProfessorApplication(input: ProfessorApplicationInput): Promise<ProfessorApplicationReceipt>;
  changePassword(input: ChangePasswordInput): Promise<void>;
  deleteAccount(confirmText: string): Promise<void>;
}

export interface ProfileServiceContract {
  read(): Promise<ProfileState>;
  update(input: ProfileUpdateInput): Promise<ProfileState>;
}

export interface LearningRuntimeServiceContract {
  readCourseRuntime(): Promise<CourseRuntimeRecord>;
  updateCourseRuntime(input: CourseRuntimeSyncInput): Promise<CourseRuntimeRecord>;
}

export interface LibraryRuntimeServiceContract {
  readLibraryRuntime(): Promise<LibraryRuntimeRecord>;
  updateLibraryRuntime(input: LibraryRuntimeSyncInput): Promise<LibraryRuntimeRecord>;
}

export interface AppSyncServiceContract {
  readSnapshot(): Promise<AppDomainSnapshot>;
  writeSnapshot(snapshot: AppDomainSnapshot): Promise<AppDomainSnapshot>;
}

export type PrayerStatus = 'open' | 'answered';

export type PrayerRequest = {
  id: string;
  authorName: string;
  authorAnonymous: boolean;
  topic: string;
  title: string;
  body: string;
  status: PrayerStatus;
  createdAt: string;
  updatedAt: string;
  intercessionCount: number;
  currentUserPrayed: boolean;
  /** Server marks this `true` when the current viewer is the author. */
  isAuthor?: boolean;
  /** Only present when the viewer is the author or a staff role. */
  authorAccount?: string;
};

export type CreatePrayerInput = {
  topic: string;
  title: string;
  body: string;
  anonymous: boolean;
};

export type PrayerIntercessionResult = {
  intercessionCount: number;
  currentUserPrayed: boolean;
};

export interface PrayerServiceContract {
  list(status?: 'open' | 'answered' | 'all'): Promise<PrayerRequest[]>;
  create(input: CreatePrayerInput): Promise<PrayerRequest>;
  intercede(id: string): Promise<PrayerIntercessionResult>;
  unintercede(id: string): Promise<PrayerIntercessionResult>;
  setAnswered(id: string, answered: boolean): Promise<void>;
  delete(id: string): Promise<void>;
}

export type VoiceRoomRoleAccount = {
  account: string;
  promotedAt: string;
};

export type VoiceRoomPendingRequest = {
  account: string;
  requestedAt: string;
};

export type VoiceRoomRole = 'host' | 'speaker' | 'listener';

export type VoiceRoomState = {
  hostAccount: string | null;
  speakers: VoiceRoomRoleAccount[];
  pendingRequests: VoiceRoomPendingRequest[];
  currentUserRole: VoiceRoomRole | null;
};

export type CreatePostInput = {
  content: string;
  badge?: string;
  courseId?: string;
  voiceRoomId?: string;
  voiceRoomTitle?: string;
};

export type PostLikeResult = {
  likes: number;
  liked: boolean;
};

export interface PostsServiceContract {
  list(): Promise<CommunityPostPreview[]>;
  create(input: CreatePostInput): Promise<CommunityPostPreview>;
  delete(id: string): Promise<void>;
  toggleLike(id: string): Promise<PostLikeResult>;
  addComment(postId: string, content: string): Promise<CommunityComment>;
  deleteComment(postId: string, commentId: string): Promise<void>;
}

export interface VoiceServiceContract {
  getState(roomId: string): Promise<VoiceRoomState>;
  requestSpeaker(roomId: string): Promise<VoiceRoomState>;
  cancelSpeakerRequest(roomId: string): Promise<VoiceRoomState>;
  promote(roomId: string, account: string): Promise<VoiceRoomState>;
  demote(roomId: string, account: string): Promise<VoiceRoomState>;
  declineRequest(roomId: string, account: string): Promise<VoiceRoomState>;
}

export interface AppServiceContracts {
  auth: AuthServiceContract;
  profile: ProfileServiceContract;
  learning: LearningRuntimeServiceContract;
  library: LibraryRuntimeServiceContract;
  sync: AppSyncServiceContract;
  prayer: PrayerServiceContract;
  voice: VoiceServiceContract;
  posts: PostsServiceContract;
}
