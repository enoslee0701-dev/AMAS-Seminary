import type {
  CommunityContact,
  CommunityPostPreview,
  CourseItem,
  LibraryResource,
  VoiceRoom,
} from '../../types/app';

export type SearchResultType = 'course' | 'library' | 'post' | 'voice-room' | 'contact';

export type SearchResult = {
  id: string;
  type: SearchResultType;
  title: string;
  subtitle?: string;
  badge?: string;
  matchScore: number;
  /** Concatenated lowercased text used for full-text matching. */
  matchText: string;
  /** Lowercased title used for the title-hit boost. */
  titleText: string;
  /** Lowercased "secondary" text (subtitle/author/instructor) for the mid boost. */
  secondaryText: string;
};

export type SearchIndexInput = {
  courses: CourseItem[];
  libraryResources: LibraryResource[];
  communityPosts: CommunityPostPreview[];
  communityVoiceRooms: VoiceRoom[];
  communityContacts: CommunityContact[];
};

const MAX_RESULTS = 30;

function lower(value: string | undefined | null): string {
  return (value ?? '').toString().toLowerCase();
}

function joinFields(parts: Array<string | undefined | null>): string {
  return parts
    .map((value) => (value ?? '').toString().trim())
    .filter((value) => value.length > 0)
    .join(' • ')
    .toLowerCase();
}

export function buildSearchIndex(opts: SearchIndexInput): SearchResult[] {
  const results: SearchResult[] = [];

  for (const course of opts.courses) {
    const titleText = lower(course.title);
    const secondaryText = lower(course.instructor);
    const matchText = joinFields([
      course.title,
      course.instructor,
      course.summary,
      course.description,
    ]);
    results.push({
      id: course.id,
      type: 'course',
      title: course.title,
      subtitle: course.instructor,
      badge: course.degree,
      matchScore: 0,
      matchText,
      titleText,
      secondaryText,
    });
  }

  for (const resource of opts.libraryResources) {
    const titleText = lower(resource.title);
    const secondaryText = lower(resource.author);
    const matchText = joinFields([resource.title, resource.author, resource.summary]);
    results.push({
      id: resource.id,
      type: 'library',
      title: resource.title,
      subtitle: resource.author,
      badge: resource.format,
      matchScore: 0,
      matchText,
      titleText,
      secondaryText,
    });
  }

  for (const post of opts.communityPosts) {
    const titleText = lower(post.author);
    const secondaryText = lower(post.role);
    const matchText = joinFields([post.author, post.role, post.badge, post.content]);
    results.push({
      id: post.id,
      type: 'post',
      title: post.author,
      subtitle: post.content,
      badge: post.badge,
      matchScore: 0,
      matchText,
      titleText,
      secondaryText,
    });
  }

  for (const room of opts.communityVoiceRooms) {
    const titleText = lower(room.title);
    const secondaryText = lower(room.hostName);
    const matchText = joinFields([room.title, room.hostName, room.topic, room.summary]);
    results.push({
      id: room.id,
      type: 'voice-room',
      title: room.title,
      subtitle: room.hostName,
      badge: room.topic,
      matchScore: 0,
      matchText,
      titleText,
      secondaryText,
    });
  }

  for (const contact of opts.communityContacts) {
    const titleText = lower(contact.name);
    const secondaryText = lower(contact.role);
    const matchText = joinFields([contact.name, contact.role, contact.region, contact.summary]);
    results.push({
      id: contact.id,
      type: 'contact',
      title: contact.name,
      subtitle: contact.role,
      badge: contact.region,
      matchScore: 0,
      matchText,
      titleText,
      secondaryText,
    });
  }

  return results;
}

export function searchAll(index: SearchResult[], query: string): SearchResult[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return [];
  }

  const scored: SearchResult[] = [];
  for (const entry of index) {
    let score = 0;
    if (entry.titleText.includes(trimmed)) {
      score += 10;
    }
    if (entry.secondaryText && entry.secondaryText.includes(trimmed)) {
      score += 5;
    }
    if (entry.matchText.includes(trimmed)) {
      score += 3;
    }
    if (score <= 0) {
      continue;
    }
    scored.push({ ...entry, matchScore: score });
  }

  scored.sort((a, b) => {
    if (b.matchScore !== a.matchScore) {
      return b.matchScore - a.matchScore;
    }
    return a.title.localeCompare(b.title);
  });

  return scored.slice(0, MAX_RESULTS);
}
