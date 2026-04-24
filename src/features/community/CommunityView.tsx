import { useEffect, useMemo, useRef } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { communityContacts } from '../../data/mockData';
import { useScopedPersistentState } from '../../hooks/usePersistentState';
import {
  ChatMessage,
  ChatMessageRecord,
  CommunityContact,
  CommunityNotification,
  CommunityNotificationType,
  CommunityPostPreview,
  ConversationPreview,
  ProfileState,
  VoiceRoom,
  WorkspaceStatus,
} from '../../types/app';
import { ChatView } from './ChatView';
import { VoiceRoomsPanel } from './VoiceRoomsPanel';
import { createProcessedQueueLogItem } from '../profile/profileState';
import { useProcessedQueueLog } from '../profile/useProcessedQueueLog';
import {
  buildConversationFromContact,
  buildConversationNotification,
  createAutoReplyMessage,
  createContactIntroMessage,
  createVoiceRoomRecapMessage,
  createVoiceRoomRecapPost,
  createVoiceRoomInviteMessage,
  getChatMessagePreview,
  getContactConversationId,
} from './communityState';
import {
  ArrowRightIcon,
  Avatar,
  ChevronRightIcon,
  GlobeIcon,
  MicBroadcastIcon,
  PlusIcon,
  PrayingHandsIcon,
  UsersIcon,
  resolveRoomVariant,
  variantIcon,
} from './communityVisuals';

// Sub-tab model: the Community tab surfaces four top-level destinations.
// `'voice'` is the default. The other three are lighter-weight scaffolds.
type CommunityTab = 'voice' | 'feed' | 'prayer' | 'contacts';

export function CommunityView({
  onOpenCourse,
  profile,
  storageScopeKey,
  inboxIntent,
  posts,
  onUpdatePosts,
  conversations,
  onUpdateConversations,
  notifications,
  onUpdateNotifications,
  chatMessages,
  onUpdateChatMessages,
  voiceRooms,
  onUpdateVoiceRooms,
  workspaceMode,
  workspaceStatusTone,
  // Accepted for back-compat — AppShell still passes these. Not used today.
  onOpenResource: _onOpenResource,
  courseFocus: _courseFocus,
}: {
  onOpenCourse: (courseId: string) => void;
  onOpenResource: (resourceId: string) => void;
  profile: ProfileState;
  storageScopeKey: string;
  courseFocus: { courseId: string; token: number; mode: 'feed' | 'compose'; draft?: string } | null;
  inboxIntent: { token: number; section: 'conversations' | 'notifications'; conversationId?: string; notificationId?: string } | null;
  posts: CommunityPostPreview[];
  onUpdatePosts: Dispatch<SetStateAction<CommunityPostPreview[]>>;
  conversations: ConversationPreview[];
  onUpdateConversations: Dispatch<SetStateAction<ConversationPreview[]>>;
  notifications: CommunityNotification[];
  onUpdateNotifications: Dispatch<SetStateAction<CommunityNotification[]>>;
  chatMessages: ChatMessageRecord;
  onUpdateChatMessages: Dispatch<SetStateAction<ChatMessageRecord>>;
  voiceRooms: VoiceRoom[];
  onUpdateVoiceRooms: Dispatch<SetStateAction<VoiceRoom[]>>;
  workspaceMode: 'local' | 'remote';
  workspaceStatusTone: WorkspaceStatus['tone'] | null;
}) {
  const [activeTab, setActiveTab] = useScopedPersistentState<CommunityTab>('amas_community_tab_v2', storageScopeKey, 'voice');
  const [selectedConversationId, setSelectedConversationId] = useScopedPersistentState<string | null>('amas_community_selected_conversation', storageScopeKey, null);
  const [selectedRoomId, setSelectedRoomId] = useScopedPersistentState<string | null>('amas_community_selected_voice_room', storageScopeKey, null);
  const [chatReturnTab, setChatReturnTab] = useScopedPersistentState<CommunityTab>('amas_community_chat_return_tab_v2', storageScopeKey, 'contacts');

  const [, , appendProcessedQueueLog] = useProcessedQueueLog(storageScopeKey);
  const selectedConversationIdRef = useRef<string | null>(selectedConversationId);
  const conversationsRef = useRef<ConversationPreview[]>(conversations);
  const replyTimersRef = useRef<number[]>([]);

  const selectedConversation = useMemo(
    () => conversations.find((item) => item.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );
  const unreadReminderCount = useMemo(
    () => notifications.filter((n) => !n.read).length + conversations.reduce((sum, c) => sum + c.unread, 0),
    [notifications, conversations],
  );
  const contactsDotActive = unreadReminderCount > 0;

  const currentUserIdentity = useMemo(
    () => ({
      name: profile.name.trim() || 'AMAS 学员',
      role: profile.role.trim() || '亚洲宣教神学院 学员',
    }),
    [profile.name, profile.role],
  );

  const communitySyncSummary = useMemo(() => {
    if (workspaceMode === 'local') return '当前所有动态、语音房壳子、消息和通知都保存在本地恢复工作区。';
    if (workspaceStatusTone === 'degraded' || workspaceStatusTone === 'expired')
      return '当前变更会先保存在本地，连接恢复后再通过统一快照写回远端。';
    return '当前变更会通过统一快照跟随账号一起写回远端，但真实语音与独立互动服务仍在后续恢复清单里。';
  }, [workspaceMode, workspaceStatusTone]);

  const truncate = (value: string, max = 36) => (value.length > max ? `${value.slice(0, max).trim()}...` : value);
  const makeNotification = (
    title: string,
    detail: string,
    type: CommunityNotificationType,
    extras?: Partial<CommunityNotification>,
  ): CommunityNotification => ({
    id: `notice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    detail,
    time: '刚刚',
    type,
    read: false,
    ...extras,
  });
  const prependNotification = (n: CommunityNotification) => onUpdateNotifications((current) => [n, ...current]);
  const logLearning = (title: string, detail: string, actionLabel: string) =>
    appendProcessedQueueLog(createProcessedQueueLogItem({ category: 'learning', title, detail, actionLabel }));
  const logReminder = (title: string, detail: string, actionLabel: string, impactCount = 1) =>
    appendProcessedQueueLog(createProcessedQueueLogItem({ category: 'reminder', title, detail, actionLabel, impactCount }));

  const touchConversation = (conversationId: string, patch: Partial<(typeof conversations)[number]>) => {
    onUpdateConversations((current) => {
      const target = current.find((item) => item.id === conversationId);
      if (!target) return current;
      return [{ ...target, ...patch }, ...current.filter((item) => item.id !== conversationId)];
    });
  };
  const updateConversationFlags = (conversationId: string, patch: Partial<(typeof conversations)[number]>) =>
    onUpdateConversations((current) => current.map((item) => (item.id === conversationId ? { ...item, ...patch } : item)));

  const handleOpenConversation = (conversationId: string) => {
    const conversation = conversations.find((item) => item.id === conversationId) ?? null;
    setChatReturnTab(activeTab);
    setSelectedConversationId(conversationId);
    onUpdateConversations((current) => current.map((item) => (item.id === conversationId ? { ...item, unread: 0 } : item)));
    onUpdateNotifications((current) =>
      current.map((item) => (item.conversationId === conversationId ? { ...item, read: true } : item)),
    );
    if (conversation && conversation.unread > 0) {
      logReminder(`处理会话未读：${conversation.name}`, truncate(conversation.subtitle), '清空未读', conversation.unread);
    }
  };

  const handleStartConversation = (contact: CommunityContact) => {
    const existing =
      conversations.find((item) => item.contactId === contact.id) ??
      conversations.find((item) => item.id === getContactConversationId(contact.id));
    const conversationId = existing?.id ?? getContactConversationId(contact.id);
    if (!existing) {
      const introMessage = createContactIntroMessage(contact);
      onUpdateConversations((current) => [
        buildConversationFromContact(contact),
        ...current.filter((item) => item.id !== conversationId),
      ]);
      onUpdateChatMessages((current) => ({
        ...current,
        [conversationId]: current[conversationId] ?? [introMessage],
      }));
      prependNotification(
        makeNotification(
          `已建立联系：${contact.name}`,
          '新的联系人会话已经加入最近消息，后续可以继续补真实联系人映射和会话同步。',
          'system',
          {
            conversationId,
            ...(contact.relatedCourseId ? { courseId: contact.relatedCourseId } : undefined),
          },
        ),
      );
    }
    setChatReturnTab('contacts');
    handleOpenConversation(conversationId);
  };

  const handleSendMessage = (conversationId: string, message: ChatMessage) => {
    onUpdateChatMessages((current) => ({
      ...current,
      [conversationId]: [...(current[conversationId] ?? []), message],
    }));
    touchConversation(conversationId, { subtitle: getChatMessagePreview(message), time: message.time, unread: 0 });
    const conversation = conversationsRef.current.find((item) => item.id === conversationId);
    if (!conversation) return;
    logLearning(`回复会话：${conversation.name}`, truncate(getChatMessagePreview(message)), '发送消息');

    const timer = window.setTimeout(() => {
      const latest = conversationsRef.current.find((item) => item.id === conversationId) ?? conversation;
      const reply = createAutoReplyMessage(latest);
      onUpdateChatMessages((current) => ({
        ...current,
        [conversationId]: [...(current[conversationId] ?? []), reply],
      }));
      onUpdateConversations((current) => {
        const target = current.find((item) => item.id === conversationId);
        if (!target) return current;
        const isOpen = selectedConversationIdRef.current === conversationId;
        return [
          { ...target, subtitle: reply.content, time: reply.time, unread: isOpen ? 0 : target.unread + 1 },
          ...current.filter((item) => item.id !== conversationId),
        ];
      });
      if (selectedConversationIdRef.current !== conversationId && !latest.muted) {
        prependNotification(buildConversationNotification(latest, reply));
      }
      replyTimersRef.current = replyTimersRef.current.filter((item) => item !== timer);
    }, 1200);
    replyTimersRef.current.push(timer);
  };

  const handleOpenVoiceRoom = (roomId: string) => {
    setSelectedConversationId(null);
    setSelectedRoomId(roomId);
    setActiveTab('voice');
  };

  // Preserve the voice-room invite / publish / share-recap semantics so
  // VoiceRoomsPanel's deep-dive actions still work exactly as before.
  const handleShareVoiceRoom = (roomId: string, conversationId: string) => {
    const room = voiceRooms.find((item) => item.id === roomId) ?? null;
    const conversation = conversations.find((item) => item.id === conversationId) ?? null;
    if (!room || !conversation) return;
    const inviteMessage = createVoiceRoomInviteMessage(room);
    onUpdateChatMessages((current) => ({
      ...current,
      [conversationId]: [...(current[conversationId] ?? []), inviteMessage],
    }));
    touchConversation(conversationId, { subtitle: getChatMessagePreview(inviteMessage), time: inviteMessage.time, unread: 0 });
    prependNotification(
      makeNotification(
        `已发送语音房邀请：${room.title}`,
        `这条邀请已经发送到 ${conversation.name}，对方可从会话里直接打开语音房。`,
        'system',
        {
          conversationId,
          ...(room.courseId ? { courseId: room.courseId } : undefined),
          voiceRoomId: room.id,
          voiceRoomTitle: room.title,
        },
      ),
    );
    logLearning(`分享语音房：${room.title}`, `${conversation.name} · ${room.title}`, '发送邀请');
  };

  const handlePublishVoiceRoomRecap = (roomId: string) => {
    const room = voiceRooms.find((item) => item.id === roomId) ?? null;
    if (!room?.recap) return null;
    const recapPost = createVoiceRoomRecapPost(room, currentUserIdentity.name, currentUserIdentity.role);
    onUpdatePosts((current) => [recapPost, ...current]);
    prependNotification(
      makeNotification(
        `已发布会后摘要：${room.title}`,
        '这份会后摘要已经回流到校友动态，可继续联动课程讨论与评论。',
        'system',
        {
          postId: recapPost.id,
          ...(room.courseId ? { courseId: room.courseId } : undefined),
          voiceRoomId: room.id,
          voiceRoomTitle: room.title,
        },
      ),
    );
    logLearning(`发布会后摘要：${room.title}`, truncate(room.recap.headline), '发布摘要');
    return recapPost.id;
  };

  const handleShareVoiceRoomRecap = (roomId: string, conversationId: string) => {
    const room = voiceRooms.find((item) => item.id === roomId) ?? null;
    const conversation = conversations.find((item) => item.id === conversationId) ?? null;
    if (!room?.recap || !conversation) return false;
    const recapMessage = createVoiceRoomRecapMessage(room);
    onUpdateChatMessages((current) => ({
      ...current,
      [conversationId]: [...(current[conversationId] ?? []), recapMessage],
    }));
    touchConversation(conversationId, { subtitle: getChatMessagePreview(recapMessage), time: recapMessage.time, unread: 0 });
    prependNotification(
      makeNotification(
        `已发送会后摘要：${room.title}`,
        `这份会后摘要已经发送到 ${conversation.name}，对方可从会话里直接查看并回到房间。`,
        'system',
        {
          conversationId,
          ...(room.courseId ? { courseId: room.courseId } : undefined),
          voiceRoomId: room.id,
          voiceRoomTitle: room.title,
        },
      ),
    );
    logLearning(`分享会后摘要：${room.title}`, `${conversation.name} · ${room.recap.headline}`, '发送摘要');
    return true;
  };

  useEffect(() => {
    selectedConversationIdRef.current = selectedConversationId;
  }, [selectedConversationId]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);
  useEffect(
    () => () => {
      replyTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  // Home / Profile inbox intents land on the contacts sub-tab, or open a
  // specific conversation directly via ChatView.
  useEffect(() => {
    if (!inboxIntent) return;
    if (inboxIntent.section === 'notifications') {
      setSelectedConversationId(null);
      setActiveTab('contacts');
      setChatReturnTab('contacts');
      return;
    }
    if (inboxIntent.conversationId) {
      setActiveTab('contacts');
      setChatReturnTab('contacts');
      setSelectedConversationId(inboxIntent.conversationId);
      onUpdateConversations((current) =>
        current.map((item) => (item.id === inboxIntent.conversationId ? { ...item, unread: 0 } : item)),
      );
      onUpdateNotifications((current) =>
        current.map((item) => (item.conversationId === inboxIntent.conversationId ? { ...item, read: true } : item)),
      );
      return;
    }
    setSelectedConversationId(null);
    setActiveTab('contacts');
  }, [inboxIntent, onUpdateConversations, onUpdateNotifications, setActiveTab, setChatReturnTab, setSelectedConversationId]);

  // ---- Drill-in: chat view -----------------------------------------------
  if (selectedConversation) {
    return (
      <ChatView
        storageScopeKey={storageScopeKey}
        conversation={selectedConversation}
        messages={chatMessages[selectedConversation.id] ?? []}
        onBack={() => {
          setSelectedConversationId(null);
          setActiveTab(chatReturnTab);
        }}
        onSend={(message) => handleSendMessage(selectedConversation.id, message)}
        onTogglePinned={() => updateConversationFlags(selectedConversation.id, { pinned: !selectedConversation.pinned })}
        onToggleMuted={() => updateConversationFlags(selectedConversation.id, { muted: !selectedConversation.muted })}
        onOpenVoiceRoom={handleOpenVoiceRoom}
      />
    );
  }

  // ---- Drill-in: voice-room panel ----------------------------------------
  // A non-null selectedRoomId hands control to VoiceRoomsPanel.
  if (selectedRoomId) {
    return (
      <VoiceRoomsPanel
        profile={profile}
        storageScopeKey={storageScopeKey}
        communitySyncSummary={communitySyncSummary}
        selectedRoomId={selectedRoomId}
        onSelectRoomId={setSelectedRoomId}
        voiceRooms={voiceRooms}
        onUpdateVoiceRooms={onUpdateVoiceRooms}
        onUpdateNotifications={onUpdateNotifications}
        conversations={conversations}
        onShareVoiceRoom={handleShareVoiceRoom}
        onPublishVoiceRoomRecap={handlePublishVoiceRoomRecap}
        onShareVoiceRoomRecap={handleShareVoiceRoomRecap}
        onOpenCourse={onOpenCourse}
      />
    );
  }

  const subTabs: Array<{ key: CommunityTab; label: string; icon: ReactNode; dot?: boolean }> = [
    { key: 'voice', label: '语音房间', icon: <MicBroadcastIcon /> },
    { key: 'feed', label: '校友动态', icon: <GlobeIcon /> },
    { key: 'prayer', label: '代祷事项', icon: <PrayingHandsIcon /> },
    { key: 'contacts', label: '通讯录', icon: <UsersIcon />, dot: contactsDotActive },
  ];

  return (
    <section className="community-v2-page">
      <div className="community-v2-topstrip" aria-hidden="true" />

      <nav className="community-v2-subtabs" aria-label="社区分区">
        {subTabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              className={`community-v2-subtab ${active ? 'community-v2-subtab--active' : ''}`}
              onClick={() => setActiveTab(tab.key)}
              aria-pressed={active}
            >
              <span className="community-v2-subtab-icon" aria-hidden="true">{tab.icon}</span>
              <span className="community-v2-subtab-label">{tab.label}</span>
              {tab.dot && <span className="community-v2-subtab-dot" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>

      {activeTab === 'voice' && <VoiceSubTab voiceRooms={voiceRooms} onSelectRoom={handleOpenVoiceRoom} />}
      {activeTab === 'feed' && <FeedSubTab posts={posts} />}
      {activeTab === 'prayer' && <PrayerSubTab />}
      {activeTab === 'contacts' && (
        <ContactsSubTab contacts={communityContacts} onOpenContact={handleStartConversation} />
      )}
    </section>
  );
}

// ---- Voice sub-tab --------------------------------------------------------

function VoiceSubTab({ voiceRooms, onSelectRoom }: { voiceRooms: VoiceRoom[]; onSelectRoom: (roomId: string) => void }) {
  const sampleAvatars = useMemo(() => {
    const names = new Set<string>();
    for (const room of voiceRooms) {
      for (const member of room.members) {
        names.add(member.name);
        if (names.size >= 4) break;
      }
      if (names.size >= 4) break;
    }
    return Array.from(names);
  }, [voiceRooms]);
  const totalListeners = useMemo(() => voiceRooms.reduce((sum, r) => sum + r.participantCount, 0), [voiceRooms]);

  return (
    <>
      <div className="community-v2-top-cards">
        <button type="button" className="community-v2-create-room">
          <span className="community-v2-create-room-icon" aria-hidden="true"><PlusIcon /></span>
          <strong className="community-v2-create-room-title">创建房间</strong>
          <span className="community-v2-create-room-caption">开始你的团契互动</span>
        </button>
        <div className="community-v2-quick-join">
          <div className="community-v2-quick-join-avatars">
            {sampleAvatars.slice(0, 3).map((name) => (
              <Avatar key={name} name={name} size={30} />
            ))}
            <span className="community-v2-quick-join-overlay" aria-hidden="true">
              +{Math.max(12, totalListeners - sampleAvatars.length)}
            </span>
          </div>
          <strong className="community-v2-quick-join-title">快速加入</strong>
          <span className="community-v2-quick-join-caption">发现活跃的讨论</span>
        </div>
      </div>

      <h2 className="community-v2-section-title">热门讨论房间</h2>

      <div className="community-v2-room-list">
        {voiceRooms.map((room, index) => {
          const variant = resolveRoomVariant(room, index);
          const avatarNames = room.members.slice(0, 4).map((m) => m.name);
          return (
            <button key={room.id} type="button" className="community-v2-room-card" onClick={() => onSelectRoom(room.id)}>
              <span className={`community-v2-room-icon community-v2-room-icon--${variant}`} aria-hidden="true">
                {variantIcon[variant]}
              </span>
              <span className="community-v2-room-copy">
                <strong className="community-v2-room-title">{room.title}</strong>
                <span className="community-v2-room-subtitle">{room.time} · {room.topic}</span>
                <span className="community-v2-room-meta">
                  <span className="community-v2-room-avatars">
                    {avatarNames.map((name) => (
                      <Avatar key={name} name={name} size={22} />
                    ))}
                  </span>
                  <span className="community-v2-room-listeners">{room.participantCount} 人在听</span>
                  {room.status === 'live' && (
                    <span className="community-v2-room-live" aria-label="直播中">
                      <span className="community-v2-room-live-dot" aria-hidden="true" />
                      语音中
                    </span>
                  )}
                </span>
              </span>
              <span className={`community-v2-room-chevron ${room.joined ? 'community-v2-room-chevron--owned' : ''}`} aria-hidden="true">
                <ArrowRightIcon />
              </span>
            </button>
          );
        })}
        {voiceRooms.length === 0 && (
          <div className="community-v2-empty">
            <strong>当前没有活跃的语音房间</strong>
            <span>可以稍后再来，或创建一个新的房间开始团契互动。</span>
          </div>
        )}
      </div>
    </>
  );
}

// ---- Feed / Prayer / Contacts --------------------------------------------

function FeedSubTab({ posts }: { posts: CommunityPostPreview[] }) {
  if (posts.length === 0) {
    return (
      <div className="community-v2-empty">
        <strong>暂无校友动态</strong>
        <span>可以先从通讯录发起一场对谈，或在代祷事项里留下邀请。</span>
      </div>
    );
  }
  return (
    <div className="community-v2-feed">
      {posts.map((post) => (
        <article key={post.id} className="community-v2-feed-card">
          <header className="community-v2-feed-head">
            <Avatar name={post.author} size={40} />
            <div className="community-v2-feed-meta">
              <strong>{post.author}</strong>
              <span>{post.role} · {post.time}</span>
            </div>
            <span className="community-v2-feed-badge">{post.badge}</span>
          </header>
          <p className="community-v2-feed-content">{post.content}</p>
          <footer className="community-v2-feed-footer">
            <span>赞 {post.likes}</span>
            <span>评论 {post.comments.length}</span>
          </footer>
        </article>
      ))}
    </div>
  );
}

function PrayerSubTab() {
  return (
    <div className="community-v2-prayer-placeholder">
      <div className="community-v2-prayer-icon" aria-hidden="true"><PrayingHandsIcon /></div>
      <strong>代祷事项功能即将上线</strong>
      <p>暂可通过 校友动态 发布代祷邀请，系统会在正式发布前保留现有链路。</p>
    </div>
  );
}

function ContactsSubTab({
  contacts,
  onOpenContact,
}: {
  contacts: CommunityContact[];
  onOpenContact: (contact: CommunityContact) => void;
}) {
  if (contacts.length === 0) {
    return (
      <div className="community-v2-empty">
        <strong>通讯录为空</strong>
        <span>后续会接入同工与导师目录。</span>
      </div>
    );
  }
  return (
    <div className="community-v2-contact-list">
      {contacts.map((contact) => (
        <button key={contact.id} type="button" className="community-v2-contact-card" onClick={() => onOpenContact(contact)}>
          <Avatar name={contact.name} size={44} />
          <span className="community-v2-contact-copy">
            <strong>{contact.name}</strong>
            <span>{contact.role} · {contact.region}</span>
          </span>
          <span className="community-v2-contact-tag">{contact.status}</span>
          <span className="community-v2-contact-chevron" aria-hidden="true"><ChevronRightIcon /></span>
        </button>
      ))}
    </div>
  );
}
