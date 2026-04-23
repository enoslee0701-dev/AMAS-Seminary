import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  communityContacts,
  communityConversations,
  communityNotifications,
  communityVoiceRooms,
} from '../../data/mockData';
import type { ChatMessage, CommunityNotification, VoiceRoom } from '../../types/app';
import {
  buildConversationFromContact,
  buildConversationNotification,
  createAutoReplyMessage,
  createContactIntroMessage,
  createOutgoingMessage,
  createVoiceRoomInviteMessage,
  createVoiceRoomRecapMessage,
  createVoiceRoomRecapPost,
  filterContacts,
  formatConversationTime,
  getChatMessagePreview,
  getContactConversationId,
  getDisplayTimeSortValue,
  sortConversations,
  sortNotifications,
} from './communityState';

const NOW = new Date('2024-06-05T08:30:00.000Z'); // Wed, 08:30 UTC

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getDisplayTimeSortValue', () => {
  it('returns 0 for empty/unknown strings', () => {
    expect(getDisplayTimeSortValue('')).toBe(0);
    expect(getDisplayTimeSortValue('  ')).toBe(0);
    expect(getDisplayTimeSortValue('未知')).toBe(0);
  });

  it('maps "刚刚" to now', () => {
    expect(getDisplayTimeSortValue('刚刚', NOW)).toBe(NOW.getTime());
  });

  it('subtracts minutes and hours from now', () => {
    expect(getDisplayTimeSortValue('5 分钟前', NOW)).toBe(NOW.getTime() - 5 * 60_000);
    expect(getDisplayTimeSortValue('2 小时前', NOW)).toBe(NOW.getTime() - 2 * 3_600_000);
  });

  it('parses "今天 HH:MM" and "昨天 HH:MM" relative to today', () => {
    const today = getDisplayTimeSortValue('今天 08:40', NOW);
    const yesterday = getDisplayTimeSortValue('昨天 19:20', NOW);
    expect(today).toBeGreaterThan(0);
    expect(yesterday).toBeGreaterThan(0);
    expect(today).toBeGreaterThan(yesterday);
  });

  it('parses bare clock strings as today', () => {
    expect(getDisplayTimeSortValue('08:40', NOW)).toBeGreaterThan(0);
  });

  it('parses weekday prefixes like 周一 and 星期三', () => {
    const monday = getDisplayTimeSortValue('周一 10:15', NOW);
    const wednesday = getDisplayTimeSortValue('星期三 09:00', NOW);
    expect(monday).toBeGreaterThan(0);
    expect(wednesday).toBeGreaterThan(0);
  });
});

describe('formatConversationTime', () => {
  it('formats HH:mm in 24-hour style', () => {
    const formatted = formatConversationTime(new Date('2024-01-01T03:04:00.000Z'));
    expect(formatted).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe('sortConversations', () => {
  it('keeps pinned conversations on top regardless of unread/time', () => {
    const sorted = sortConversations(communityConversations, '');
    expect(sorted[0].id).toBe('conv-1'); // conv-1 is pinned in the seed data
  });

  it('filters by keyword against name/subtitle/role', () => {
    const filtered = sortConversations(communityConversations, '教务');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe('conv-1');
  });

  it('returns an empty list when no conversation matches the keyword', () => {
    expect(sortConversations(communityConversations, 'zzz-not-a-real-match')).toEqual([]);
  });

  it('does not mutate the input array', () => {
    const snapshot = communityConversations.map((conv) => conv.id);
    sortConversations(communityConversations, '');
    expect(communityConversations.map((conv) => conv.id)).toEqual(snapshot);
  });

  it('breaks ties on unread count then recency when neither is pinned', () => {
    const sorted = sortConversations(communityConversations, '');
    // conv-3 has unread=3, conv-2 has unread=0; both are unpinned, so conv-3 comes first
    const nonPinned = sorted.filter((c) => !c.pinned);
    expect(nonPinned[0].id).toBe('conv-3');
    expect(nonPinned[1].id).toBe('conv-2');
  });
});

describe('sortNotifications', () => {
  it('respects the "unread" filter', () => {
    const unread = sortNotifications(communityNotifications, 'unread');
    expect(unread.every((n) => !n.read)).toBe(true);
  });

  it('respects the type filters', () => {
    const systemOnly = sortNotifications(communityNotifications, 'system');
    expect(systemOnly.every((n) => n.type === 'system')).toBe(true);

    const interactionOnly = sortNotifications(communityNotifications, 'interaction');
    expect(interactionOnly.every((n) => n.type === 'interaction')).toBe(true);
  });

  it('places unread notifications before read ones under the "all" filter', () => {
    const all = sortNotifications(communityNotifications, 'all');
    const firstReadIndex = all.findIndex((n) => n.read);
    const lastUnreadIndex = [...all].reverse().findIndex((n) => !n.read);
    const lastUnreadForwardIndex = lastUnreadIndex === -1 ? -1 : all.length - 1 - lastUnreadIndex;
    expect(lastUnreadForwardIndex).toBeLessThan(
      firstReadIndex === -1 ? all.length : firstReadIndex,
    );
  });

  it('alpha-sorts as a final tiebreaker', () => {
    const sample: CommunityNotification[] = [
      { id: '1', title: '乙通知', detail: '', time: '今天 08:00', type: 'system', read: false },
      { id: '2', title: '甲通知', detail: '', time: '今天 08:00', type: 'system', read: false },
    ];
    const sorted = sortNotifications(sample, 'all');
    expect(sorted[0].title).toBe('甲通知');
  });
});

describe('createOutgoingMessage / createAutoReplyMessage / createContactIntroMessage', () => {
  it('stamps outgoing messages with sender "me" and a HH:mm time', () => {
    const message = createOutgoingMessage('hello there');
    expect(message.sender).toBe('me');
    expect(message.content).toBe('hello there');
    expect(message.type).toBe('text');
    expect(message.time).toMatch(/^\d{2}:\d{2}$/);
    expect(message.id).toMatch(/^msg-\d+$/);
  });

  it('returns a conversation-specific auto-reply when the id matches', () => {
    const conv = communityConversations.find((c) => c.id === 'conv-1')!;
    const reply = createAutoReplyMessage(conv);
    expect(reply.sender).toBe('other');
    expect(reply.content).toContain('教务');
  });

  it('falls back to a generic auto-reply with the conversation name', () => {
    const reply = createAutoReplyMessage({
      id: 'conv-custom',
      name: '恢复小组',
      subtitle: '',
      time: '刚刚',
      unread: 0,
    });
    expect(reply.content).toContain('恢复小组');
  });

  it('tailors the contact intro message based on relatedCourseId', () => {
    const withCourse = communityContacts.find((c) => c.relatedCourseId)!;
    const noCourse = { ...withCourse, relatedCourseId: undefined };
    expect(createContactIntroMessage(withCourse).content).toContain('课程资料');
    expect(createContactIntroMessage(noCourse).content).toContain('已上线');
  });
});

describe('voice room message + post helpers', () => {
  const liveRoom = communityVoiceRooms.find((room) => room.status === 'live')!;

  it('creates an invite message with voice-room metadata', () => {
    const invite = createVoiceRoomInviteMessage(liveRoom);
    expect(invite.type).toBe('voice_room_invite');
    expect(invite.voiceRoomId).toBe(liveRoom.id);
    expect(invite.voiceRoomTitle).toBe(liveRoom.title);
    expect(invite.content).toContain(liveRoom.title);
    expect(getChatMessagePreview(invite)).toContain('语音房邀请');
  });

  it('requires a recap to build a recap message/post', () => {
    expect(() => createVoiceRoomRecapMessage(liveRoom)).toThrow(/recap/);
    expect(() => createVoiceRoomRecapPost(liveRoom, 'Host', 'Role')).toThrow(/recap/);
  });

  it('derives a recap message and post when the room has a recap', () => {
    const room: VoiceRoom = {
      ...liveRoom,
      recap: {
        headline: '这次复盘的三个重点',
        highlights: ['第一点', '第二点', '第三点'],
        generatedAt: NOW.toISOString(),
      },
    };

    const recapMessage = createVoiceRoomRecapMessage(room);
    expect(recapMessage.type).toBe('voice_room_recap');
    expect(recapMessage.voiceRoomRecapHeadline).toBe('这次复盘的三个重点');
    expect(recapMessage.voiceRoomRecapHighlights).toEqual(['第一点', '第二点', '第三点']);
    expect(getChatMessagePreview(recapMessage)).toContain('会后摘要');

    const post = createVoiceRoomRecapPost(room, '林恩典', 'M.Div 2022');
    expect(post.author).toBe('林恩典');
    expect(post.role).toBe('M.Div 2022');
    expect(post.voiceRoomId).toBe(room.id);
    expect(post.content).toContain('1. 第一点');
    expect(post.content).toContain('3. 第三点');
    expect(post.likes).toBe(0);
    expect(post.liked).toBe(false);
    expect(post.comments).toEqual([]);
    // Topic is "课程复盘" with a courseId => badge should be "课程感悟"
    expect(post.badge).toBe('课程感悟');
  });

  it('uses 代祷实践 badge for prayer-topic rooms and 恢复记录 as a catch-all', () => {
    const baseRoom = {
      ...liveRoom,
      recap: { headline: 'x', highlights: ['y'], generatedAt: NOW.toISOString() },
    };
    const prayerRoom: VoiceRoom = { ...baseRoom, topic: '代祷陪伴' };
    expect(createVoiceRoomRecapPost(prayerRoom, 'a', 'b').badge).toBe('代祷实践');

    const fallbackRoom: VoiceRoom = { ...baseRoom, topic: '同工交通', courseId: undefined };
    expect(createVoiceRoomRecapPost(fallbackRoom, 'a', 'b').badge).toBe('恢复记录');
  });
});

describe('getChatMessagePreview', () => {
  it('returns the raw content for plain text messages', () => {
    const message: ChatMessage = {
      id: '1',
      sender: 'me',
      content: 'hi',
      time: '08:00',
      type: 'text',
    };
    expect(getChatMessagePreview(message)).toBe('hi');
  });
});

describe('contact helpers', () => {
  it('filterContacts matches across name/role/region/summary and is case-insensitive', () => {
    expect(filterContacts(communityContacts, '')).toHaveLength(communityContacts.length);
    expect(filterContacts(communityContacts, 'daniel').map((c) => c.id)).toEqual([
      'contact-daniel',
    ]);
    expect(filterContacts(communityContacts, 'BANGKOK').map((c) => c.id)).toEqual([
      'contact-peter',
    ]);
  });

  it('getContactConversationId namespaces contact conversations', () => {
    expect(getContactConversationId('contact-foo')).toBe('conv-contact-contact-foo');
  });

  it('buildConversationFromContact copies over name/role/summary', () => {
    const contact = communityContacts[0];
    const conversation = buildConversationFromContact(contact);
    expect(conversation.id).toBe(getContactConversationId(contact.id));
    expect(conversation.name).toBe(contact.name);
    expect(conversation.role).toBe(contact.role);
    expect(conversation.contactId).toBe(contact.id);
    expect(conversation.pinned).toBe(false);
    expect(conversation.unread).toBe(0);
  });
});

describe('buildConversationNotification', () => {
  it('echoes conversation and message metadata', () => {
    const conv = communityConversations[0];
    const message: ChatMessage = {
      id: 'm1',
      sender: 'other',
      content: '新消息内容',
      time: '09:00',
      type: 'text',
    };
    const notice = buildConversationNotification(conv, message);
    expect(notice.type).toBe('interaction');
    expect(notice.read).toBe(false);
    expect(notice.conversationId).toBe(conv.id);
    expect(notice.detail).toBe('新消息内容');
    expect(notice.title).toContain(conv.name);
    expect(notice.voiceRoomId).toBeUndefined();
  });

  it('carries voice-room metadata when the message is a voice-room invite', () => {
    const conv = communityConversations[0];
    const invite: ChatMessage = {
      id: 'm2',
      sender: 'me',
      content: '邀请加入语音房',
      time: '09:00',
      type: 'voice_room_invite',
      voiceRoomId: 'room-foo',
      voiceRoomTitle: '恢复答疑',
    };
    const notice = buildConversationNotification(conv, invite);
    expect(notice.voiceRoomId).toBe('room-foo');
    expect(notice.voiceRoomTitle).toBe('恢复答疑');
    expect(notice.detail).toContain('语音房邀请');
  });
});
