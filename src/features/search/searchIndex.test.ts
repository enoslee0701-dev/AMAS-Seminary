import { describe, expect, it } from 'vitest';
import {
  communityContacts,
  communityPosts,
  communityVoiceRooms,
  courses,
  libraryResources,
} from '../../data/mockData';
import {
  SearchResult,
  buildSearchIndex,
  searchAll,
} from './searchIndex';

const FULL_INDEX = buildSearchIndex({
  courses,
  libraryResources,
  communityPosts,
  communityVoiceRooms,
  communityContacts,
});

describe('buildSearchIndex', () => {
  it('produces one entry per source item across all five entity types', () => {
    const expectedTotal =
      courses.length +
      libraryResources.length +
      communityPosts.length +
      communityVoiceRooms.length +
      communityContacts.length;
    expect(FULL_INDEX).toHaveLength(expectedTotal);

    const types = new Set(FULL_INDEX.map((entry) => entry.type));
    expect(types).toEqual(new Set(['course', 'library', 'post', 'voice-room', 'contact']));
  });

  it('initializes every entry with matchScore 0 and lowercased matchText', () => {
    for (const entry of FULL_INDEX) {
      expect(entry.matchScore).toBe(0);
      expect(entry.matchText).toBe(entry.matchText.toLowerCase());
      expect(entry.titleText).toBe(entry.titleText.toLowerCase());
    }
  });

  it('concatenates the indexed fields into matchText for each entity kind', () => {
    const course = courses[0];
    const courseEntry = FULL_INDEX.find(
      (entry) => entry.type === 'course' && entry.id === course.id,
    )!;
    expect(courseEntry.matchText).toContain(course.title.toLowerCase());
    expect(courseEntry.matchText).toContain(course.instructor.toLowerCase());
    expect(courseEntry.matchText).toContain(course.summary.toLowerCase());
    expect(courseEntry.matchText).toContain(course.description.toLowerCase());

    const library = libraryResources[0];
    const libraryEntry = FULL_INDEX.find(
      (entry) => entry.type === 'library' && entry.id === library.id,
    )!;
    expect(libraryEntry.matchText).toContain(library.title.toLowerCase());
    expect(libraryEntry.matchText).toContain(library.author.toLowerCase());
    expect(libraryEntry.matchText).toContain(library.summary.toLowerCase());

    const post = communityPosts[0];
    const postEntry = FULL_INDEX.find(
      (entry) => entry.type === 'post' && entry.id === post.id,
    )!;
    expect(postEntry.matchText).toContain(post.author.toLowerCase());
    expect(postEntry.matchText).toContain(post.role.toLowerCase());
    expect(postEntry.matchText).toContain(post.badge.toLowerCase());
    expect(postEntry.matchText).toContain(post.content.toLowerCase());

    const room = communityVoiceRooms[0];
    const roomEntry = FULL_INDEX.find(
      (entry) => entry.type === 'voice-room' && entry.id === room.id,
    )!;
    expect(roomEntry.matchText).toContain(room.title.toLowerCase());
    expect(roomEntry.matchText).toContain(room.hostName.toLowerCase());
    expect(roomEntry.matchText).toContain(room.topic.toLowerCase());
    expect(roomEntry.matchText).toContain(room.summary.toLowerCase());

    const contact = communityContacts[0];
    const contactEntry = FULL_INDEX.find(
      (entry) => entry.type === 'contact' && entry.id === contact.id,
    )!;
    expect(contactEntry.matchText).toContain(contact.name.toLowerCase());
    expect(contactEntry.matchText).toContain(contact.role.toLowerCase());
    expect(contactEntry.matchText).toContain(contact.region.toLowerCase());
    expect(contactEntry.matchText).toContain(contact.summary.toLowerCase());
  });
});

describe('searchAll', () => {
  it('returns an empty array for an empty or whitespace-only query', () => {
    expect(searchAll(FULL_INDEX, '')).toEqual([]);
    expect(searchAll(FULL_INDEX, '   ')).toEqual([]);
  });

  it('is case-insensitive', () => {
    // Pick an instructor name (English) so toLowerCase/toUpperCase actually differ.
    const target = courses.find((entry) => /[a-zA-Z]/.test(entry.instructor)) ?? courses[0];
    const lowered = searchAll(FULL_INDEX, target.instructor.toLowerCase());
    const uppered = searchAll(FULL_INDEX, target.instructor.toUpperCase());
    const mixed = searchAll(FULL_INDEX, target.instructor);
    expect(lowered.length).toBeGreaterThan(0);
    expect(uppered.length).toBeGreaterThan(0);
    expect(mixed.length).toBeGreaterThan(0);
    expect(lowered[0].id).toBe(uppered[0].id);
    expect(lowered[0].id).toBe(mixed[0].id);
  });

  it('ranks a title hit higher than a body-only hit', () => {
    // Construct a tiny synthetic index where one entry has the term in its
    // title and another only in its body, so we can assert ordering.
    const synthetic: SearchResult[] = [
      {
        id: 'body-only',
        type: 'course',
        title: 'Other Course',
        matchScore: 0,
        matchText: 'other course • mentor • includes the keyword apple deep in body',
        titleText: 'other course',
        secondaryText: 'mentor',
      },
      {
        id: 'title-hit',
        type: 'course',
        title: 'Apple Theology',
        matchScore: 0,
        matchText: 'apple theology • mentor • a course about apples',
        titleText: 'apple theology',
        secondaryText: 'mentor',
      },
    ];
    const ranked = searchAll(synthetic, 'apple');
    expect(ranked[0].id).toBe('title-hit');
    expect(ranked[0].matchScore).toBeGreaterThan(ranked[1].matchScore);
  });

  it('ranks a subtitle/secondary hit above a body-only hit', () => {
    const synthetic: SearchResult[] = [
      {
        id: 'body',
        type: 'library',
        title: 'Body Match',
        matchScore: 0,
        matchText: 'body match • someone • lorem ipsum keyword zeta deep inside',
        titleText: 'body match',
        secondaryText: 'someone',
      },
      {
        id: 'secondary',
        type: 'library',
        title: 'Untitled',
        matchScore: 0,
        matchText: 'untitled • zeta author • placeholder summary',
        titleText: 'untitled',
        secondaryText: 'zeta author',
      },
    ];
    const ranked = searchAll(synthetic, 'zeta');
    expect(ranked[0].id).toBe('secondary');
  });

  it('finds entries from each of the five entity types when queried by their data', () => {
    const checks: Array<{ type: SearchResult['type']; query: string }> = [
      { type: 'course', query: courses[0].title },
      { type: 'library', query: libraryResources[0].title },
      { type: 'post', query: communityPosts[0].author },
      { type: 'voice-room', query: communityVoiceRooms[0].title },
      { type: 'contact', query: communityContacts[0].name },
    ];
    for (const check of checks) {
      const ranked = searchAll(FULL_INDEX, check.query);
      const matched = ranked.find((entry) => entry.type === check.type);
      expect(matched, `expected ${check.type} hit for query "${check.query}"`).toBeTruthy();
    }
  });

  it('caps the result list at 30 entries', () => {
    const synthetic: SearchResult[] = Array.from({ length: 50 }, (_, i) => ({
      id: `item-${i}`,
      type: 'course',
      title: `Item ${i} keyword`,
      matchScore: 0,
      matchText: `item ${i} keyword • body`,
      titleText: `item ${i} keyword`,
      secondaryText: '',
    }));
    const ranked = searchAll(synthetic, 'keyword');
    expect(ranked).toHaveLength(30);
  });

  it('filters out entries that do not match the query at all', () => {
    const ranked = searchAll(FULL_INDEX, 'zzzz-nonexistent-token-zzzz');
    expect(ranked).toEqual([]);
  });

  it('returns matchScore > 0 for every returned entry', () => {
    const ranked = searchAll(FULL_INDEX, courses[0].title.split(' ')[0]);
    expect(ranked.length).toBeGreaterThan(0);
    for (const entry of ranked) {
      expect(entry.matchScore).toBeGreaterThan(0);
    }
  });

  it('sorts the returned list by matchScore descending', () => {
    // Use a query that is likely to hit multiple things at varying scores.
    const ranked = searchAll(FULL_INDEX, '神学');
    for (let i = 1; i < ranked.length; i += 1) {
      expect(ranked[i - 1].matchScore).toBeGreaterThanOrEqual(ranked[i].matchScore);
    }
  });

  it('does not mutate the original index entries when scoring a query', () => {
    const before = FULL_INDEX.map((entry) => entry.matchScore);
    searchAll(FULL_INDEX, 'theology');
    const after = FULL_INDEX.map((entry) => entry.matchScore);
    expect(after).toEqual(before);
    for (const entry of FULL_INDEX) {
      expect(entry.matchScore).toBe(0);
    }
  });
});
