// Content loader: reads Markdown+frontmatter from /content/** at build time
// via import.meta.glob, parses frontmatter with js-yaml directly, and exposes
// the same typed arrays that the rest of the app imports from ../mockData.
//
// gray-matter was tried first but it pulls in Node's Buffer, which is absent
// in the browser runtime and crashed the deployed page. Splitting the
// `---\nyaml\n---\nbody` fence by hand is ~15 lines and keeps the bundle
// browser-safe.
//
// Encoding conventions (also documented in the migration guide):
//   - Frontmatter holds all scalar fields and any nested YAML lists/objects.
//   - The Markdown body (if non-empty) is used as the single "prose" field
//     for the record type:
//        courses       -> description
//        library       -> summary
//        contacts      -> summary
//        posts         -> content
//        notifications -> detail
//        conversations -> subtitle
//        announcement-details, announcement-archive, overview-sections,
//        digital-highlights, academy-tracks, admission-guide,
//        digital-programs, digital-schedule, quick-entries,
//        rebuild-milestones -> detail
//   - Voice rooms and chat-messages keep everything in frontmatter — the body
//     is ignored for those.
//   - Deterministic order is produced by sorting filenames
//     (numeric-prefixed files like "01-foo.md" sort before "02-foo.md"
//     regardless of which tree walks import.meta.glob returns).
//
// A parse error in any content file throws at module load time, failing
// the build/dev server start immediately rather than shipping broken data.

import yaml from 'js-yaml';
import type {
  ChatMessage,
  ChatMessageRecord,
  CommunityContact,
  CommunityNotification,
  CommunityPostPreview,
  ConversationPreview,
  CourseItem,
  LibraryResource,
  VoiceRoom,
} from '../../types/app';

type FrontmatterRecord = Record<string, unknown>;

type ParsedFile = {
  path: string;
  data: FrontmatterRecord;
  body: string;
};

function splitFrontmatter(raw: string): { yamlText: string; body: string } {
  // Accept an optional UTF-8 BOM and either LF or CRLF line endings.
  const normalized = raw.replace(/^\uFEFF/, '');
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { yamlText: '', body: normalized };
  }
  return { yamlText: match[1], body: match[2] };
}

function parseAll(files: Record<string, string>): ParsedFile[] {
  const entries = Object.entries(files).sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([path, raw]) => {
    const { yamlText, body } = splitFrontmatter(raw);
    try {
      const parsed = yamlText ? yaml.load(yamlText) : {};
      const data =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as FrontmatterRecord)
          : {};
      return { path, data, body: body.trim() };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`[content] Failed to parse frontmatter in ${path}: ${detail}`);
    }
  });
}

function requireString(source: string, data: FrontmatterRecord, key: string): string {
  const value = data[key];
  if (typeof value !== 'string') {
    throw new Error(`[content] ${source}: expected string field '${key}', got ${typeof value}`);
  }
  return value;
}

function optionalString(data: FrontmatterRecord, key: string): string | undefined {
  const value = data[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new Error(`[content] expected string or undefined for '${key}', got ${typeof value}`);
  }
  return value;
}

function requireNumber(source: string, data: FrontmatterRecord, key: string): number {
  const value = data[key];
  if (typeof value !== 'number') {
    throw new Error(`[content] ${source}: expected number field '${key}', got ${typeof value}`);
  }
  return value;
}

function requireBoolean(source: string, data: FrontmatterRecord, key: string): boolean {
  const value = data[key];
  if (typeof value !== 'boolean') {
    throw new Error(`[content] ${source}: expected boolean field '${key}', got ${typeof value}`);
  }
  return value;
}

function optionalBoolean(data: FrontmatterRecord, key: string): boolean | undefined {
  const value = data[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') {
    throw new Error(`[content] expected boolean or undefined for '${key}', got ${typeof value}`);
  }
  return value;
}

function requireStringArray(source: string, data: FrontmatterRecord, key: string): string[] {
  const value = data[key];
  if (!Array.isArray(value)) {
    throw new Error(`[content] ${source}: expected array field '${key}'`);
  }
  return value.map((item, index) => {
    if (typeof item !== 'string') {
      throw new Error(`[content] ${source}: '${key}[${index}]' must be string`);
    }
    return item;
  });
}

function optionalStringArray(data: FrontmatterRecord, key: string): string[] | undefined {
  const value = data[key];
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw new Error(`[content] expected array or undefined for '${key}'`);
  }
  return value.map((item, index) => {
    if (typeof item !== 'string') {
      throw new Error(`[content] '${key}[${index}]' must be string`);
    }
    return item;
  });
}

function requireRecordArray(source: string, data: FrontmatterRecord, key: string): FrontmatterRecord[] {
  const value = data[key];
  if (!Array.isArray(value)) {
    throw new Error(`[content] ${source}: expected array field '${key}'`);
  }
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`[content] ${source}: '${key}[${index}]' must be object`);
    }
    return item as FrontmatterRecord;
  });
}

function optionalRecordArray(data: FrontmatterRecord, key: string): FrontmatterRecord[] | undefined {
  const value = data[key];
  if (value === undefined || value === null) return undefined;
  return requireRecordArray('', { [key]: value }, key);
}

// --------------------------------------------------------------------------
// courses
// --------------------------------------------------------------------------

const courseFiles = import.meta.glob('/content/courses/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const courses: CourseItem[] = parseAll(courseFiles).map(({ path, data, body }) => {
  const id = requireString(path, data, 'id');
  const category = requireString(path, data, 'category');
  if (!['mission', 'bible', 'pastoral', 'leadership'].includes(category)) {
    throw new Error(`[content] ${path}: invalid category '${category}'`);
  }
  const coverTone = requireString(path, data, 'coverTone');
  if (!['navy', 'emerald', 'indigo', 'violet'].includes(coverTone)) {
    throw new Error(`[content] ${path}: invalid coverTone '${coverTone}'`);
  }
  const degree = requireString(path, data, 'degree');
  if (!['B.Th', 'M.Div', 'M.P.Th', 'D.Min'].includes(degree)) {
    throw new Error(`[content] ${path}: invalid degree '${degree}'`);
  }
  const syllabus = requireRecordArray(path, data, 'syllabus').map((lesson) => {
    const videoUrl = optionalString(lesson, 'videoUrl');
    return {
      id: requireString(path, lesson, 'id'),
      title: requireString(path, lesson, 'title'),
      duration: requireString(path, lesson, 'duration'),
      completed: requireBoolean(path, lesson, 'completed'),
      ...(videoUrl !== undefined ? { videoUrl } : {}),
    };
  });
  const materials = requireRecordArray(path, data, 'materials').map((material) => {
    const format = requireString(path, material, 'format');
    if (!['PDF', 'Audio', 'Video', 'Worksheet'].includes(format)) {
      throw new Error(`[content] ${path}: invalid material format '${format}'`);
    }
    const status = requireString(path, material, 'status');
    if (!['ready', 'draft'].includes(status)) {
      throw new Error(`[content] ${path}: invalid material status '${status}'`);
    }
    const libraryResourceId = optionalString(material, 'libraryResourceId');
    return {
      id: requireString(path, material, 'id'),
      title: requireString(path, material, 'title'),
      format: format as 'PDF' | 'Audio' | 'Video' | 'Worksheet',
      status: status as 'ready' | 'draft',
      ...(libraryResourceId !== undefined ? { libraryResourceId } : {}),
    };
  });
  return {
    id,
    title: requireString(path, data, 'title'),
    instructor: requireString(path, data, 'instructor'),
    category: category as CourseItem['category'],
    degree: degree as CourseItem['degree'],
    lessons: requireNumber(path, data, 'lessons'),
    progress: requireNumber(path, data, 'progress'),
    recentLesson: requireString(path, data, 'recentLesson'),
    updatedAt: requireString(path, data, 'updatedAt'),
    summary: requireString(path, data, 'summary'),
    actionLabel: requireString(path, data, 'actionLabel'),
    coverTone: coverTone as CourseItem['coverTone'],
    description: body,
    goals: requireStringArray(path, data, 'goals'),
    syllabus,
    materials,
  };
});

// --------------------------------------------------------------------------
// library resources
// --------------------------------------------------------------------------

const libraryFiles = import.meta.glob('/content/library/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const libraryResources: LibraryResource[] = parseAll(libraryFiles).map(({ path, data, body }) => {
  const category = requireString(path, data, 'category');
  if (!['featured', 'research', 'audio', 'archive'].includes(category)) {
    throw new Error(`[content] ${path}: invalid category '${category}'`);
  }
  const format = requireString(path, data, 'format');
  if (!['eBook', 'Journal', 'Audio', 'Archive'].includes(format)) {
    throw new Error(`[content] ${path}: invalid format '${format}'`);
  }
  const relatedCourseId = optionalString(data, 'relatedCourseId');
  const fileUrl = optionalString(data, 'fileUrl');
  const externalUrl = optionalString(data, 'externalUrl');
  return {
    id: requireString(path, data, 'id'),
    title: requireString(path, data, 'title'),
    author: requireString(path, data, 'author'),
    category: category as LibraryResource['category'],
    format: format as LibraryResource['format'],
    summary: body,
    updatedAt: requireString(path, data, 'updatedAt'),
    ...(relatedCourseId !== undefined ? { relatedCourseId } : {}),
    ...(fileUrl !== undefined ? { fileUrl } : {}),
    ...(externalUrl !== undefined ? { externalUrl } : {}),
  };
});

// --------------------------------------------------------------------------
// community contacts
// --------------------------------------------------------------------------

const contactFiles = import.meta.glob('/content/community/contacts/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const communityContacts: CommunityContact[] = parseAll(contactFiles).map(({ path, data, body }) => {
  const status = requireString(path, data, 'status');
  if (!['在线', '可留言', '课程导师'].includes(status)) {
    throw new Error(`[content] ${path}: invalid status '${status}'`);
  }
  const relatedCourseId = optionalString(data, 'relatedCourseId');
  return {
    id: requireString(path, data, 'id'),
    name: requireString(path, data, 'name'),
    role: requireString(path, data, 'role'),
    region: requireString(path, data, 'region'),
    summary: body,
    status: status as CommunityContact['status'],
    ...(relatedCourseId !== undefined ? { relatedCourseId } : {}),
  };
});

// --------------------------------------------------------------------------
// community posts
// --------------------------------------------------------------------------

const postFiles = import.meta.glob('/content/community/posts/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const communityPosts: CommunityPostPreview[] = parseAll(postFiles).map(({ path, data, body }) => {
  const commentsRaw = requireRecordArray(path, data, 'comments');
  const comments = commentsRaw.map((comment) => ({
    id: requireString(path, comment, 'id'),
    author: requireString(path, comment, 'author'),
    content: requireString(path, comment, 'content'),
    time: requireString(path, comment, 'time'),
  }));
  const courseId = optionalString(data, 'courseId');
  const voiceRoomId = optionalString(data, 'voiceRoomId');
  const voiceRoomTitle = optionalString(data, 'voiceRoomTitle');
  return {
    id: requireString(path, data, 'id'),
    author: requireString(path, data, 'author'),
    role: requireString(path, data, 'role'),
    time: requireString(path, data, 'time'),
    content: body,
    badge: requireString(path, data, 'badge'),
    ...(courseId !== undefined ? { courseId } : {}),
    ...(voiceRoomId !== undefined ? { voiceRoomId } : {}),
    ...(voiceRoomTitle !== undefined ? { voiceRoomTitle } : {}),
    likes: requireNumber(path, data, 'likes'),
    liked: requireBoolean(path, data, 'liked'),
    comments,
  };
});

// --------------------------------------------------------------------------
// community notifications
// --------------------------------------------------------------------------

const notificationFiles = import.meta.glob('/content/community/notifications/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const communityNotifications: CommunityNotification[] = parseAll(notificationFiles).map(({ path, data, body }) => {
  const type = requireString(path, data, 'type');
  if (!['interaction', 'system'].includes(type)) {
    throw new Error(`[content] ${path}: invalid type '${type}'`);
  }
  const conversationId = optionalString(data, 'conversationId');
  const courseId = optionalString(data, 'courseId');
  const postId = optionalString(data, 'postId');
  const voiceRoomId = optionalString(data, 'voiceRoomId');
  const voiceRoomTitle = optionalString(data, 'voiceRoomTitle');
  return {
    id: requireString(path, data, 'id'),
    title: requireString(path, data, 'title'),
    detail: body,
    time: requireString(path, data, 'time'),
    type: type as CommunityNotification['type'],
    read: requireBoolean(path, data, 'read'),
    ...(conversationId !== undefined ? { conversationId } : {}),
    ...(courseId !== undefined ? { courseId } : {}),
    ...(postId !== undefined ? { postId } : {}),
    ...(voiceRoomId !== undefined ? { voiceRoomId } : {}),
    ...(voiceRoomTitle !== undefined ? { voiceRoomTitle } : {}),
  };
});

// --------------------------------------------------------------------------
// community conversations
// --------------------------------------------------------------------------

const conversationFiles = import.meta.glob('/content/community/conversations/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const communityConversations: ConversationPreview[] = parseAll(conversationFiles).map(({ path, data, body }) => {
  const role = optionalString(data, 'role');
  const pinned = optionalBoolean(data, 'pinned');
  const muted = optionalBoolean(data, 'muted');
  const contactId = optionalString(data, 'contactId');
  return {
    id: requireString(path, data, 'id'),
    name: requireString(path, data, 'name'),
    subtitle: body,
    time: requireString(path, data, 'time'),
    unread: requireNumber(path, data, 'unread'),
    ...(role !== undefined ? { role } : {}),
    ...(pinned !== undefined ? { pinned } : {}),
    ...(muted !== undefined ? { muted } : {}),
    ...(contactId !== undefined ? { contactId } : {}),
  };
});

// --------------------------------------------------------------------------
// community voice rooms
// --------------------------------------------------------------------------

const voiceRoomFiles = import.meta.glob('/content/community/voice-rooms/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const VOICE_ROOM_TOPICS = ['课程复盘', '代祷陪伴', '导师答疑', '同工交通'] as const;
const VOICE_ROOM_MEMBER_ROLES = ['host', 'speaker', 'listener'] as const;
const VOICE_ROOM_MEMBER_STATES = ['speaking', 'muted', 'listening'] as const;
const VOICE_ROOM_MEMBER_PRESENCES = ['online', 'reconnecting', 'away'] as const;
const VOICE_ROOM_ACTIVITY_TYPES = ['system', 'member', 'request', 'moderation'] as const;

export const communityVoiceRooms: VoiceRoom[] = parseAll(voiceRoomFiles).map(({ path, data }) => {
  const topic = requireString(path, data, 'topic');
  if (!VOICE_ROOM_TOPICS.includes(topic as (typeof VOICE_ROOM_TOPICS)[number])) {
    throw new Error(`[content] ${path}: invalid topic '${topic}'`);
  }
  const status = requireString(path, data, 'status');
  if (!['live', 'ended'].includes(status)) {
    throw new Error(`[content] ${path}: invalid status '${status}'`);
  }
  const joinPolicy = optionalString(data, 'joinPolicy');
  if (joinPolicy !== undefined && !['open', 'approval'].includes(joinPolicy)) {
    throw new Error(`[content] ${path}: invalid joinPolicy '${joinPolicy}'`);
  }
  const courseId = optionalString(data, 'courseId');
  const speakerRequestMemberIds = optionalStringArray(data, 'speakerRequestMemberIds');
  const joinRequestsRaw = optionalRecordArray(data, 'joinRequests');
  const joinRequests = joinRequestsRaw?.map((req) => {
    const contactId = optionalString(req, 'contactId');
    const isLocal = optionalBoolean(req, 'isLocal');
    return {
      id: requireString(path, req, 'id'),
      name: requireString(path, req, 'name'),
      badge: requireString(path, req, 'badge'),
      time: requireString(path, req, 'time'),
      ...(contactId !== undefined ? { contactId } : {}),
      ...(isLocal !== undefined ? { isLocal } : {}),
    };
  });
  const activityRaw = optionalRecordArray(data, 'activity');
  const activity = activityRaw?.map((act) => {
    const actType = requireString(path, act, 'type');
    if (!VOICE_ROOM_ACTIVITY_TYPES.includes(actType as (typeof VOICE_ROOM_ACTIVITY_TYPES)[number])) {
      throw new Error(`[content] ${path}: invalid activity type '${actType}'`);
    }
    return {
      id: requireString(path, act, 'id'),
      type: actType as (typeof VOICE_ROOM_ACTIVITY_TYPES)[number],
      title: requireString(path, act, 'title'),
      detail: requireString(path, act, 'detail'),
      time: requireString(path, act, 'time'),
    };
  });
  const members = requireRecordArray(path, data, 'members').map((member) => {
    const role = requireString(path, member, 'role');
    if (!VOICE_ROOM_MEMBER_ROLES.includes(role as (typeof VOICE_ROOM_MEMBER_ROLES)[number])) {
      throw new Error(`[content] ${path}: invalid member role '${role}'`);
    }
    const state = requireString(path, member, 'state');
    if (!VOICE_ROOM_MEMBER_STATES.includes(state as (typeof VOICE_ROOM_MEMBER_STATES)[number])) {
      throw new Error(`[content] ${path}: invalid member state '${state}'`);
    }
    const presence = optionalString(member, 'presence');
    if (presence !== undefined && !VOICE_ROOM_MEMBER_PRESENCES.includes(presence as (typeof VOICE_ROOM_MEMBER_PRESENCES)[number])) {
      throw new Error(`[content] ${path}: invalid member presence '${presence}'`);
    }
    const contactId = optionalString(member, 'contactId');
    const isLocal = optionalBoolean(member, 'isLocal');
    return {
      id: requireString(path, member, 'id'),
      name: requireString(path, member, 'name'),
      badge: requireString(path, member, 'badge'),
      role: role as (typeof VOICE_ROOM_MEMBER_ROLES)[number],
      state: state as (typeof VOICE_ROOM_MEMBER_STATES)[number],
      ...(presence !== undefined
        ? { presence: presence as (typeof VOICE_ROOM_MEMBER_PRESENCES)[number] }
        : {}),
      ...(contactId !== undefined ? { contactId } : {}),
      ...(isLocal !== undefined ? { isLocal } : {}),
    };
  });
  return {
    id: requireString(path, data, 'id'),
    title: requireString(path, data, 'title'),
    summary: requireString(path, data, 'summary'),
    topic: topic as (typeof VOICE_ROOM_TOPICS)[number],
    status: status as VoiceRoom['status'],
    ...(joinPolicy !== undefined ? { joinPolicy: joinPolicy as VoiceRoom['joinPolicy'] } : {}),
    time: requireString(path, data, 'time'),
    hostName: requireString(path, data, 'hostName'),
    ...(courseId !== undefined ? { courseId } : {}),
    joined: requireBoolean(path, data, 'joined'),
    speakerCount: requireNumber(path, data, 'speakerCount'),
    participantCount: requireNumber(path, data, 'participantCount'),
    members,
    ...(joinRequests !== undefined ? { joinRequests } : {}),
    ...(speakerRequestMemberIds !== undefined ? { speakerRequestMemberIds } : {}),
    ...(activity !== undefined ? { activity } : {}),
  };
});

// --------------------------------------------------------------------------
// community chat messages (Record<conversationId, ChatMessage[]>)
// One file per conversation under content/community/chat-messages/
// Frontmatter holds: conversationId, messages: ChatMessage[]
// --------------------------------------------------------------------------

const chatMessageFiles = import.meta.glob('/content/community/chat-messages/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const CHAT_MESSAGE_TYPES = ['text', 'voice_room_invite', 'voice_room_recap'] as const;
const VOICE_ROOM_TOPIC_VALUES = VOICE_ROOM_TOPICS;

export const communityChatMessages: ChatMessageRecord = parseAll(chatMessageFiles).reduce<ChatMessageRecord>(
  (acc, { path, data }) => {
    const conversationId = requireString(path, data, 'conversationId');
    const rawMessages = requireRecordArray(path, data, 'messages');
    const messages: ChatMessage[] = rawMessages.map((msg) => {
      const sender = requireString(path, msg, 'sender');
      if (sender !== 'me' && sender !== 'other') {
        throw new Error(`[content] ${path}: invalid sender '${sender}'`);
      }
      const type = optionalString(msg, 'type');
      if (type !== undefined && !CHAT_MESSAGE_TYPES.includes(type as (typeof CHAT_MESSAGE_TYPES)[number])) {
        throw new Error(`[content] ${path}: invalid message type '${type}'`);
      }
      const voiceRoomId = optionalString(msg, 'voiceRoomId');
      const voiceRoomTitle = optionalString(msg, 'voiceRoomTitle');
      const voiceRoomSummary = optionalString(msg, 'voiceRoomSummary');
      const voiceRoomTopic = optionalString(msg, 'voiceRoomTopic');
      if (
        voiceRoomTopic !== undefined &&
        !VOICE_ROOM_TOPIC_VALUES.includes(voiceRoomTopic as (typeof VOICE_ROOM_TOPIC_VALUES)[number])
      ) {
        throw new Error(`[content] ${path}: invalid voiceRoomTopic '${voiceRoomTopic}'`);
      }
      const voiceRoomRecapHeadline = optionalString(msg, 'voiceRoomRecapHeadline');
      const voiceRoomRecapHighlights = optionalStringArray(msg, 'voiceRoomRecapHighlights');
      return {
        id: requireString(path, msg, 'id'),
        sender,
        content: requireString(path, msg, 'content'),
        time: requireString(path, msg, 'time'),
        ...(type !== undefined ? { type: type as (typeof CHAT_MESSAGE_TYPES)[number] } : {}),
        ...(voiceRoomId !== undefined ? { voiceRoomId } : {}),
        ...(voiceRoomTitle !== undefined ? { voiceRoomTitle } : {}),
        ...(voiceRoomSummary !== undefined ? { voiceRoomSummary } : {}),
        ...(voiceRoomTopic !== undefined
          ? { voiceRoomTopic: voiceRoomTopic as ChatMessage['voiceRoomTopic'] }
          : {}),
        ...(voiceRoomRecapHeadline !== undefined ? { voiceRoomRecapHeadline } : {}),
        ...(voiceRoomRecapHighlights !== undefined ? { voiceRoomRecapHighlights } : {}),
      };
    });
    acc[conversationId] = messages;
    return acc;
  },
  {},
);

// --------------------------------------------------------------------------
// home editorial content
// --------------------------------------------------------------------------

type ActionTarget = 'notifications' | 'course' | 'resource' | 'profile' | 'conversations';
const ACTION_TARGETS: readonly ActionTarget[] = [
  'notifications',
  'course',
  'resource',
  'profile',
  'conversations',
] as const;

function parseActionTarget(path: string, value: string): ActionTarget {
  if (!ACTION_TARGETS.includes(value as ActionTarget)) {
    throw new Error(`[content] ${path}: invalid actionTarget '${value}'`);
  }
  return value as ActionTarget;
}

const announcementFiles = import.meta.glob('/content/home/announcements/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeAnnouncements = parseAll(announcementFiles).map(({ path, data }) => {
  const tone = requireString(path, data, 'tone');
  if (!['alert', 'info', 'calm'].includes(tone)) {
    throw new Error(`[content] ${path}: invalid tone '${tone}'`);
  }
  return {
    id: requireString(path, data, 'id'),
    title: requireString(path, data, 'title'),
    date: requireString(path, data, 'date'),
    tone: tone as 'alert' | 'info' | 'calm',
  };
});

const quickEntryFiles = import.meta.glob('/content/home/quick-entries/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeQuickEntries = parseAll(quickEntryFiles).map(({ path, data }) => ({
  id: requireString(path, data, 'id'),
  title: requireString(path, data, 'title'),
  detail: requireString(path, data, 'detail'),
  badge: requireString(path, data, 'badge'),
}));

const visionPointFiles = import.meta.glob('/content/home/vision-points/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeVisionPoints: string[] = parseAll(visionPointFiles).map(({ path, data }) =>
  requireString(path, data, 'text'),
);

type CardWithAction<Extra extends object = object> = {
  id: string;
  eyebrow: string;
  title: string;
  detail: string;
  actionLabel: string;
  actionTarget: ActionTarget;
  courseId?: string;
  resourceId?: string;
} & Extra;

function parseCard<Extra extends object = object>(
  { path, data, body }: ParsedFile,
  extra?: (data: FrontmatterRecord) => Extra,
): CardWithAction<Extra> {
  const courseId = optionalString(data, 'courseId');
  const resourceId = optionalString(data, 'resourceId');
  const actionTarget = parseActionTarget(path, requireString(path, data, 'actionTarget'));
  const base = {
    id: requireString(path, data, 'id'),
    eyebrow: requireString(path, data, 'eyebrow'),
    title: requireString(path, data, 'title'),
    detail: body,
    actionLabel: requireString(path, data, 'actionLabel'),
    actionTarget,
    ...(courseId !== undefined ? { courseId } : {}),
    ...(resourceId !== undefined ? { resourceId } : {}),
  };
  return { ...base, ...(extra ? extra(data) : ({} as Extra)) } as CardWithAction<Extra>;
}

const announcementDetailFiles = import.meta.glob('/content/home/announcement-details/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeAnnouncementDetails = parseAll(announcementDetailFiles).map((file) => parseCard(file));

const overviewSectionFiles = import.meta.glob('/content/home/overview-sections/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeOverviewSections = parseAll(overviewSectionFiles).map((file) => parseCard(file));

const digitalHighlightFiles = import.meta.glob('/content/home/digital-highlights/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeDigitalHighlights = parseAll(digitalHighlightFiles).map((file) => parseCard(file));

const announcementArchiveFiles = import.meta.glob('/content/home/announcement-archive/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeAnnouncementArchive = parseAll(announcementArchiveFiles).map((file) =>
  parseCard<{ meta: string }>(file, (data) => ({ meta: requireString(file.path, data, 'meta') })),
);

type BadgeCard = {
  id: string;
  badge: string;
  title: string;
  detail: string;
  actionLabel: string;
  actionTarget: ActionTarget;
  courseId?: string;
  resourceId?: string;
};

function parseBadgeCard({ path, data, body }: ParsedFile): BadgeCard {
  const courseId = optionalString(data, 'courseId');
  const resourceId = optionalString(data, 'resourceId');
  const actionTarget = parseActionTarget(path, requireString(path, data, 'actionTarget'));
  return {
    id: requireString(path, data, 'id'),
    badge: requireString(path, data, 'badge'),
    title: requireString(path, data, 'title'),
    detail: body,
    actionLabel: requireString(path, data, 'actionLabel'),
    actionTarget,
    ...(courseId !== undefined ? { courseId } : {}),
    ...(resourceId !== undefined ? { resourceId } : {}),
  };
}

const academyTrackFiles = import.meta.glob('/content/home/academy-tracks/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeAcademyTracks = parseAll(academyTrackFiles).map(parseBadgeCard);

const digitalProgramFiles = import.meta.glob('/content/home/digital-programs/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeDigitalPrograms = parseAll(digitalProgramFiles).map(parseBadgeCard);

const admissionGuideFiles = import.meta.glob('/content/home/admission-guide/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeAdmissionGuide = parseAll(admissionGuideFiles).map(({ path, data, body }) => ({
  id: requireString(path, data, 'id'),
  step: requireString(path, data, 'step'),
  title: requireString(path, data, 'title'),
  detail: body,
}));

const digitalScheduleFiles = import.meta.glob('/content/home/digital-schedule/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const homeDigitalSchedule = parseAll(digitalScheduleFiles).map(({ path, data, body }) => ({
  id: requireString(path, data, 'id'),
  time: requireString(path, data, 'time'),
  title: requireString(path, data, 'title'),
  detail: body,
}));

// --------------------------------------------------------------------------
// rebuild milestones
// --------------------------------------------------------------------------

const rebuildMilestoneFiles = import.meta.glob('/content/rebuild-milestones/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export const rebuildMilestones = parseAll(rebuildMilestoneFiles).map(({ path, data, body }) => ({
  title: requireString(path, data, 'title'),
  detail: body,
}));
