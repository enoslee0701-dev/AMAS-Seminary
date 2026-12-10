import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Bell, ChevronLeft } from 'lucide-react';
import type { Course } from '../types';
import { features } from '../services/features';
import { Toast, useToast } from './ui/Toast';
import { UserProfileModal, THEME_CONFIGS } from './VoiceRoom';
import PostCard, { type PersonRef } from './community/PostCard';
import RoomsTab from './community/RoomsTab';
import LiveNowSection from './community/LiveNowSection';
import UpcomingSection from './community/UpcomingSection';
import FeedTab from './community/FeedTab';
import PrayerTab from './community/PrayerTab';
import DirectoryTab from './community/DirectoryTab';
import CommentBar from './community/CommentBar';
import CreateGroupModal from './community/CreateGroupModal';
import UserFeed from './community/UserFeed';
import type { Room, RoomType } from './VoiceRoom';
import { registerRoom, validateRoomPassword, isBackendConfigured } from '../services/roomService';
import { needsSafetyMode, registerSafetyRoom } from './VoiceRoom/formats/missionSafety';
import { initialAvatar } from '../services/imageFallback';
import { addCustomGroup } from '../services/customGroups';
import { appendToChats } from '../services/chatMessages';
import { readScoped, writeScoped } from '../services/scopedLocalStore';
import { failed, failureMessage, type FailureReason } from '../services/apiResult';
/* 「能不能断言服务端没做」的判据与祷告室共用，见 services/writeOutcome.ts */
import { didNotHappen } from '../services/writeOutcome';
import { STOCK_PHOTOS } from '../services/stockPhotos';
import {
  listPosts as apiListPosts,
  createPost as apiCreatePost,
  deletePost as apiDeletePost,
  likePost as apiLikePost,
  addComment as apiAddComment,
} from '../services/postsService';
import {
  sendFriendRequest as apiSendFriendRequest,
  acceptFriendRequest as apiAcceptFriendRequest,
  rejectFriendRequest as apiRejectFriendRequest,
  listIncoming as apiListIncomingFriendRequests,
  listFriends as apiListFriends,
  isBackendConfigured as isFriendsBackendConfigured,
  type IncomingRequest as FriendIncomingRequest,
  /* 下面三个 `services/friendsService.ts` 早就写好了、后端端点也一直在，
     但**全应用没有任何地方调用** —— 结果是好友关系「只能加，不能退」：
     发出去的申请看不到也撤不回，加上了也解除不了。 */
  listOutgoing as apiListOutgoingFriendRequests,
  type OutgoingRequest as FriendOutgoingRequest,
} from '../services/friendsService';
/* 撤回与解除这两件**不可逆**的事挪进了 useFriendRelations：
   失败不先删关系、连点只算一次、请求迟到不串到新身份上。
   那三条全在异步与状态里，放 hook 里才验得动。 */
import { useFriendRelations } from './community/useFriendRelations';
import UnfriendConfirmDialog from './community/UnfriendConfirmDialog';
import FriendRequestsModal from './community/FriendRequestsModal';
import PostComposer from './community/PostComposer';
import {
  CreateRoomDialog, ImageViewer, JoinGroupDialog, LikersDialog, RoomPasswordDialog, SharePostDialog, type RoomDraft,
} from './community/CommunityDialogs';

// Types + seed data live in ./community/data so App.tsx can import the
// constants eagerly without pulling this big component into the main
// bundle. We re-export them here for back-compat with any other consumers.
export type {
  Liker,
  Comment,
  CommunityPost,
  Contact,
  ChatMessage,
  Conversation,
} from './community/data';
export {
  INITIAL_CONVERSATIONS,
  INITIAL_POSTS,
  INITIAL_CONTACTS,
} from './community/data';
import type {
  Liker,
  Comment,
  CommunityPost,
  Contact,
  
  Conversation,
} from './community/data';
import {
  INITIAL_CONTACTS,
  
} from './community/data';

/**
 * 通知列表。**这一版是空的，而且必须是空的。**
 *
 * 原来这里写死三条：「张彼得赞了你的动态」「Sarah Chen 评论: 加油！」
 * 「教务处发布了新公告」，还配着「5分钟前」。全仓没有任何通知面 ——
 * 没有 `/api/notifications`，也没有任何东西会把点赞 / 评论推到这里
 * （帖子那边确实有后端，但它不产生通知）。于是这三条把具体的行为
 * **安在了三个具名的人头上**，而那从未发生：每台设备、每个账号、
 * 每次打开都一模一样，铃铛上那颗红点也就常年亮着。
 *
 * 类型与下面的渲染 / 标已读分支都留着，真接上通知以后照常能用。
 */
interface AppNotification {
  id: string;
  user: string;
  avatar: string;
  action: string;
  text: string;
  time: string;
  isRead: boolean;
}

const INITIAL_NOTIFICATIONS: AppNotification[] = [];

/** 服务器上的好友并进列表：已有的标成好友，没有的补上。 */
export function mergeFriends(current: Contact[], friends: { id: string; name: string; avatar?: string; role: string }[]): Contact[] {
  const ids = new Set(friends.map(f => f.id));
  const known = new Set(current.map(c => c.id));
  return [
    ...friends.filter(f => !known.has(f.id)).map(f => ({
      id: f.id, name: f.name, role: '', avatar: f.avatar || initialAvatar(f.id, f.name), status: 'connected' as const,
    })),
    ...current.map(c => (ids.has(c.id) ? { ...c, status: 'connected' as const } : c)),
  ];
}

export interface CommunityViewProps {
  activeVoiceRoom: Room | null;
  setActiveVoiceRoom: (room: Room | null) => void;
  isRoomMinimized: boolean;
  setIsRoomMinimized: (v: boolean) => void;
  myRoom: Room | null;
  setMyRoom: (room: Room | null) => void;
  posts: CommunityPost[];
  setPosts: (posts: CommunityPost[]) => void;
  /** 学院课程目录，用来显示动态关联的课程。 */
  courses?: Course[];
  onCourseClick?: (courseId: string) => void;
  onChatClick?: (contactId: string) => void;
  initialTab?: 'rooms' | 'feed' | 'directory' | 'prayer';
  unreadCount?: number;
  conversations: Conversation[];
  setConversations: (v: Conversation[]) => void;
  /** 当前身份 id。自建群按身份分桶保存，没有它就只在内存里活着（见 services/customGroups.ts）。 */
  currentUserId?: string | null;
  /**
   * 当前用户用来署名的那几样（名字 / 头像 / 学位）。
   *
   * 这一屏原来一律用 `MOCK_USER` —— 源码里那个「张神学生 · M.Div」：封面上的
   * 名字、发帖入口的头像、你发的动态、你写的评论、你点的赞，全署他的名。
   * 也就是**你说的话被挂到一个不存在的人头上**。真实身份 App 里一直有，
   * 只是没传进来。不知道是谁时用「我」，不拿编出来的人顶上。
   */
  currentUserProfile?: { name?: string; avatar?: string; degree?: string } | null;
}

const CommunityView: React.FC<CommunityViewProps> = ({
  activeVoiceRoom, setActiveVoiceRoom,
  isRoomMinimized, setIsRoomMinimized,
  myRoom, setMyRoom,
  posts, setPosts,
  courses = [],
  onCourseClick,
  onChatClick,
  initialTab = 'rooms',
  unreadCount = 0,
  conversations,
  setConversations,
  currentUserId,
  currentUserProfile,
}) => {
  /* 署名用这三样。没有身份信息时用「我」和一个按 id 生成的首字母头像 ——
     宁可少说，不替用户认领一个别人的名字。 */
  const meName = currentUserProfile?.name || '我';
  const meAvatar = currentUserProfile?.avatar || initialAvatar(currentUserId || 'me', meName);
  const meRole = currentUserProfile?.degree || '';
  const staticRooms: Room[] = ([
    ['prayer_room', 'prayer'],
    ['praise_room', 'praise'],
    ['bible_reading', 'bible'],
    ['preaching_room', 'preaching'],
    ['fellowship_room', 'fellowship'],
  ] as [string, RoomType][]).map(([id, type]) => {
    const { label, icon, color, bg, desc } = THEME_CONFIGS[type];
    return { id, type, label, icon, color, bg, desc, action: 'voice' };
  });
  
  const displayRooms = myRoom ? [myRoom, ...staticRooms] : staticRooms;

  const [activeTab, setActiveTab] = useState<'rooms' | 'feed' | 'directory' | 'prayer'>(initialTab);
  /** 聊天没接通时，通讯录只有好友这一栏。 */
  const firstDirectoryTab = features.chat ? 'messages' : 'contacts';
  const [directoryTab, setDirectoryTab] = useState<'messages' | 'groups' | 'contacts'>(firstDirectoryTab);
  const [contacts, setContacts] = useState<Contact[]>(() => (features.samples ? INITIAL_CONTACTS : []));
  // Backend-backed friend-request state. These are best-effort — the UI keeps
  // its existing local-only behavior when the backend is unconfigured.
  const [incomingRequests, setIncomingRequests] = useState<FriendIncomingRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendOutgoingRequest[]>([]);
  /** 好友申请这两栏是不是「没问到」。取不到时不许显示「暂无」（C-013）。 */
  const [requestsLoadFailed, setRequestsLoadFailed] = useState(false);
  /** 好友名单这次没取到：不许说成「还没有好友」。 */
  const [friendsLoadFailed, setFriendsLoadFailed] = useState(false);
  /** 这次没取到学院动态的原因；null = 没失败（C-016）。 */
  const [feedFailure, setFeedFailure] = useState<FailureReason | null>(null);
  /** 好友申请弹窗的分栏：收到的 / 我发出的。 */
  const [requestsTab, setRequestsTab] = useState<'incoming' | 'outgoing'>('incoming');
  /** 解除好友是不可逆的，先让人确认清楚跟谁解除。 */
  const [unfriendTarget, setUnfriendTarget] = useState<Contact | null>(null);
  const [showFriendRequests, setShowFriendRequests] = useState(false);
  const { message: toast, showToast } = useToast();
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [joinGroupModal, setJoinGroupModal] = useState<{show: boolean, groupId: string, groupName: string}>({show: false, groupId: '', groupName: ''});
  /* 「我加入了哪些群组」是**私人记录**，不是设备偏好 —— 原来存在不带身份的
     全局键上，同一台设备换个人登录就继承了上一个人的加入状态。
     现在经 services/scopedLocalStore.ts 按身份分桶。 */
  const [joinedGroupIds, setJoinedGroupIds] = useState<Set<string>>(() => {
      try { const saved = readScoped('amas_joined_groups'); return saved ? new Set(JSON.parse(saved)) : new Set(); }
      catch { return new Set(); }
  });
  const handleJoinGroup = (groupId: string, groupName: string) => {
      const next = new Set(joinedGroupIds); next.add(groupId); setJoinedGroupIds(next);
      const savedJoin = writeScoped('amas_joined_groups', JSON.stringify(Array.from(next)));
      const exists = conversations.some(c => c.id === groupId);
      if (!exists) {
          const newConv: Conversation = { id: groupId, userId: groupId, userName: groupName, userAvatar: initialAvatar(groupId, groupName), isOnline: false, lastMessage: '欢迎加入群组，开始交流吧', time: '刚刚', unread: 0, role: 'GROUP', isGroup: true };
          setConversations([newConv, ...conversations]);
      }
      setJoinGroupModal({show: false, groupId: '', groupName: ''});
      /* 写不成就照实说 —— 刷新之后会回到未加入，没提示的话显得像应用坏了。 */
      showToast(savedJoin
        ? `已加入 "${groupName}"`
        : `已加入 "${groupName}"（这台设备没能记住，下次打开可能要重新加入）`);
      setDirectoryTab('messages');
  };
  const [showPasswordPrompt, setShowPasswordPrompt] = useState(false);
  const [pendingRoom, setPendingRoom] = useState<Room | null>(null);
  const [inputPassword, setInputPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateMoment, setShowCreateMoment] = useState(false);
  const [activeCommentPostId, setActiveCommentPostId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState("");
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [viewingLikers, setViewingLikers] = useState<Liker[] | null>(null);
  const [postToShare, setPostToShare] = useState<CommunityPost | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);
  const [viewingUserFeed, setViewingUserFeed] = useState<{name: string, avatar: string, role: string, id: string} | null>(null);
  const [viewingUserProfile, setViewingUserProfile] = useState<{name: string, avatar: string, role: string, id: string} | null>(null);

  /* 封面图是自己挑的，属于私人记录，按身份分桶。 */
  const [feedCoverImage, setFeedCoverImage] = useState<string>(() => { try { return readScoped('amas_feed_cover') || STOCK_PHOTOS.campusCommunity; } catch { return STOCK_PHOTOS.campusCommunity; } });
  const handleFeedCoverChange = (e: React.ChangeEvent<HTMLInputElement>) => { if (e.target.files && e.target.files[0]) { const reader = new FileReader(); reader.onload = (event) => { const result = event.target?.result as string; setFeedCoverImage(result); /* 封面按身份分桶；图片是 dataURL，很容易把存储撑爆，所以写不成要说一声。 */ if (!writeScoped('amas_feed_cover', result)) { showToast('封面已换上，但这台设备没能保存（存储可能已满），下次打开会回到原来的封面'); } }; reader.readAsDataURL(e.target.files[0]); } };
  

  useEffect(() => { setActiveTab(initialTab); if(initialTab === 'directory') setDirectoryTab(firstDirectoryTab); }, [initialTab]);
  // Keep a ref to the latest posts list so async backend callbacks (which
  // close over the `posts` value at call time) can reconcile against the
  // current state instead of a stale snapshot.
  const postsRef = useRef<CommunityPost[]>(posts);
  useEffect(() => { postsRef.current = posts; }, [posts]);
  // Boot-time fetch: pull the live feed from the backend, falling back to
  // the props-provided INITIAL_POSTS when the request fails or returns
  // empty. Wrapped in try/catch + a `cancelled` guard so an in-flight
  // request can't clobber state after unmount.
  /**
   * 取学院动态。**取不到 ≠ 后端没接通**（C-016）：
   * 失败时记下原因，界面据此说「这次没能取到」并给重新加载；
   * 服务端答复了空才沿用「内置示例」那句话。
   */
  const loadFeed = useCallback(async (): Promise<void> => {
    try {
      const remote = await apiListPosts();
      if (failed(remote)) { setFeedFailure(remote.reason); return; }
      setFeedFailure(null);
      if (remote.data.length > 0) {
        // remote items are already in CommunityPost shape via the service
        // mapper, but they lack `connectionStatus` — coerce per item.
        setPosts(remote.data.map(p => ({
          ...p,
          connectionStatus: 'none' as const,
        })) as unknown as CommunityPost[]);
      }
    } catch (err) {
      console.warn('[CommunityView] listPosts failed:', err);
      setFeedFailure('network');
    }
  }, [setPosts]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const remote = await apiListPosts();
      if (cancelled) return;
      if (failed(remote)) { setFeedFailure(remote.reason); return; }
      setFeedFailure(null);
      if (remote.data.length > 0) {
        setPosts(remote.data.map(p => ({
          ...p,
          connectionStatus: 'none' as const,
        })) as unknown as CommunityPost[]);
      }
    })().catch(err => {
      console.warn('[CommunityView] listPosts failed:', err);
      if (!cancelled) setFeedFailure('network');
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Boot-time fetch for the directory tab: pull the user's friends + incoming
  // friend requests so contact-card statuses reflect server truth. Best-effort
  // — when the backend isn't configured we leave the existing decorative
  // contact statuses alone so nothing visually regresses.
  /** 读好友申请与好友清单；弹窗里的「重新加载」也调它。 */
  const loadFriendRelations = useCallback(async (): Promise<void> => {
    if (!isFriendsBackendConfigured()) return;
    try {
      const [incoming, outgoing, friends] = await Promise.all([
        apiListIncomingFriendRequests(),
        apiListOutgoingFriendRequests(),
        apiListFriends(),
      ]);
      if (!failed(incoming)) setIncomingRequests(incoming.data);
      if (!failed(outgoing)) setOutgoingRequests(outgoing.data);
      setRequestsLoadFailed(failed(incoming) || failed(outgoing));
      if (!failed(friends)) setContacts(prev => mergeFriends(prev, friends.data));
      setFriendsLoadFailed(failed(friends));
    } catch (err) {
      console.warn('[CommunityView] friends reload failed:', err);
      setRequestsLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'directory') return;
    if (!isFriendsBackendConfigured()) return;
    let cancelled = false;
    (async () => {
      try {
        const [incoming, outgoing, friends] = await Promise.all([
          apiListIncomingFriendRequests(),
          apiListOutgoingFriendRequests(),
          apiListFriends(),
        ]);
        if (cancelled) return;
        /* 三份都带原因回来：取不到就别把空清单当成「没有」（C-013） */
        if (!failed(incoming)) setIncomingRequests(incoming.data);
        if (!failed(outgoing)) setOutgoingRequests(outgoing.data);
        setRequestsLoadFailed(failed(incoming) || failed(outgoing));
        /* listFriends 现在带原因回来：拿不到就什么都不改（原来的装饰状态留着），
           不拿一个「空清单」当「没有好友」用。 */
        if (!failed(friends)) setContacts(prev => mergeFriends(prev, friends.data));
        setFriendsLoadFailed(failed(friends));
      } catch (err) {
        console.warn('[CommunityView] friends boot fetch failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [activeTab]);

  /**
   * Send a friend request to a contact and update the local card status.
   * Optimistic: set `status: 'sent'` first; on backend failure (only when a
   * backend is configured) revert and toast. With no backend configured this
   * is a UI-only "decorative" flip — same as the legacy behavior.
   */
  const handleSendFriendRequest = async (contactId: string, contactName: string) => {
    const prev = contacts;
    setContacts(prev.map(c => c.id === contactId ? { ...c, status: 'sent' } : c));
    showToast(`已向 ${contactName} 发送好友申请`);
    if (!isFriendsBackendConfigured()) return;
    const r = await apiSendFriendRequest(contactId);
    if (!failed(r)) {
      if (!r.data.conflict) return;              // 正常建成了，保持 sent
      /*
       * 409：两人之间已经有好友关系或待处理申请，**但服务端那句话不含方向** ——
       * `pendingBetween` 查的是任一方向（backend/src/staging/friendStore.ts）。
       * 上一版据此说「给对方的申请已经在了，等对方确认」，于是**双方互等**：
       * 如果其实是对方先申请的，真正该做的是当前用户去处理那条 incoming。
       *
       * 所以不猜，重新读一次真实状态再说话。读不到就如实说读不到。
       */
      const [incoming, outgoing, friendsRes] = await Promise.all([
        apiListIncomingFriendRequests().catch(() => null),
        apiListOutgoingFriendRequests().catch(() => null),
        apiListFriends().catch(() => null),
      ]);
      /* 读不出来就是 null —— 下面那几句「没查清是哪一种」正是为它准备的。 */
      const friends = friendsRes && !failed(friendsRes) ? friendsRes.data : null;
      if (friends?.some(f => f.id === contactId)) {
        setContacts(cs => cs.map(c => c.id === contactId ? { ...c, status: 'connected' } : c));
        showToast(`你和 ${contactName} 已经是好友了`);
        return;
      }
      const incomingList = incoming && !failed(incoming) ? incoming.data : null;
      const outgoingList = outgoing && !failed(outgoing) ? outgoing.data : null;
      const theirs = incomingList?.find(q => q.fromUserId === contactId);
      if (theirs) {
        /* 对方先发的。别再让两边互等 —— 把人带到待处理那一栏去确认。 */
        setContacts(prev);                        // 我并没有发出申请，状态还原
        setIncomingRequests(incomingList ?? []);
        showToast(`${contactName} 已经先给你发了好友申请，去「好友申请」里确认一下`);
        return;
      }
      if (outgoingList?.some(q => q.toUserId === contactId)) {
        showToast(`给 ${contactName} 的申请已经在了，等对方确认`);
        return;
      }
      /* 读不出来（请求失败，或三份都没命中）：不替服务端编一个方向。 */
      showToast(`服务器说你们之间已经有申请或好友关系了，但这次没查清是哪一种；刷新看看`);
      return;
    }
    if (didNotHappen(r.reason)) {
      // 服务端明确拒绝 / 请求没发出去：申请确实没建，回滚才对
      setContacts(prev);
      showToast(`${failureMessage(r.reason, '发送好友申请')}申请没有发出去。`);
      return;
    }
    /* 结果不明（连不上 / 5xx / 答复不成形）：申请**可能已经建了**。
       不回滚 —— 回滚会让用户以为没发出去而再点一次；也不说成功。 */
    showToast(`${failureMessage(r.reason, '发送好友申请')}是否已经发出去还不确定，刷新后再看一眼，先别重复发。`);
  };

  const handleAcceptFriendRequest = async (req: FriendIncomingRequest) => {
    const r = await apiAcceptFriendRequest(req.id);
    if (!failed(r) && r.data.gone) {
      /* 404：这条申请已经不在了（对方撤回，或已经处理过）——
         **不等于成为好友**，所以只把它从列表里去掉，不说「已成为好友」。 */
      setIncomingRequests(rs => rs.filter(r2 => r2.id !== req.id));
      showToast(`这条申请已经不在了，可能已被撤回或处理过`);
      return;
    }
    if (failed(r)) {
      showToast(didNotHappen(r.reason)
        ? `${failureMessage(r.reason, '接受好友申请')}这条申请还在。`
        : `${failureMessage(r.reason, '接受好友申请')}是否已接受还不确定，刷新后再看一眼。`);
      return;
    }
    setIncomingRequests(rs => rs.filter(r => r.id !== req.id));
    // Promote the sender's contact card (if it exists in the local list) to
    // 'connected'. Without a local match we just clear the request entry.
    setContacts(prev => prev.map(c =>
      c.id === req.fromUserId ? { ...c, status: 'connected' } : c,
    ));
    showToast(`已与 ${req.fromUserName} 成为好友`);
  };

  const handleRejectFriendRequest = async (req: FriendIncomingRequest) => {
    const r = await apiRejectFriendRequest(req.id);
    if (failed(r)) {
      showToast(didNotHappen(r.reason)
        ? `${failureMessage(r.reason, '拒绝好友申请')}这条申请还在。`
        : `${failureMessage(r.reason, '拒绝好友申请')}是否已处理还不确定，刷新后再看一眼。`);
      return;
    }
    setIncomingRequests(rs => rs.filter(r => r.id !== req.id));
  };
  
  /* 撤回申请 / 解除好友。两个都是不可逆操作，逻辑在 useFriendRelations 里：
     失败不先删关系、连点只算一次、请求迟到不串到新身份上。 */
  const friendRelations = useFriendRelations({
    currentUserId,
    showToast,
    onRequestCancelled: (id) => setOutgoingRequests(rs => rs.filter(r => r.id !== id)),
    onUnfriended: (userId) => setContacts(prev => prev.map(c =>
      c.id === userId ? { ...c, status: 'none' } : c)),
  });

  const handleCancelFriendRequest = (req: FriendOutgoingRequest) =>
    friendRelations.cancelRequest(req);

  const handleUnfriend = async (contact: Contact) => {
    await friendRelations.unfriendUser(contact.id, contact.name);
    setUnfriendTarget(null);
  };

  /* 建房弹窗没有「私密房间」开关，是故意的：进房密码在连不上服务器时会回落到本机明文比对，
     不能对外宣称私密（docs/VOICE_ROOMS_INVENTORY.md §3.4）。 */
  const handleCreateRoom = async (draft: RoomDraft) => {
    const { name, type, password } = draft;
    const config = THEME_CONFIGS[type];
    const newRoom: Room = {
      id: `custom-${Date.now()}`, type, label: name,
      icon: config.icon, color: config.color, bg: config.bg, desc: config.desc,
      action: 'voice', isCustom: true, hostId: 'me',
      password,
      // V-12：聚会形式、公告、是否在大厅显示。房主进房后由房间页按形式设台上、上报大厅。
      format: draft.format, notice: draft.notice, listed: draft.listed,
      // V-20：开房时改过的台上设置（高级设置）；没改就不带。
      ...(draft.stage ? { stageConfig: draft.stage } : {}),
    };
    /* V-11b 宣教分享（安全模式）：密码先登记到服务器、服务器确认有密码，才开房。
       登记不上就不开——不能回落成「只在本机有密码」的房间。 */
    if (needsSafetyMode(type)) {
      const why = await registerSafetyRoom(newRoom.id, password, { backend: isBackendConfigured(), register: registerRoom });
      if (why) { showToast(why); return; }
      setMyRoom(newRoom);
      setActiveVoiceRoom(newRoom);
      setIsRoomMinimized(false);
      setShowCreateRoom(false);
      showToast('宣教分享房已开启（安全模式）');
      return;
    }
    setMyRoom(newRoom);
    setActiveVoiceRoom(newRoom);
    setIsRoomMinimized(false);
    setShowCreateRoom(false);
    /* 把房间登记到后端，密码才会存在服务端、由 /api/rooms/validate 校验。
       没配 VITE_API_BASE_URL 时 registerRoom 直接返回 null —— 那是「本地模式」
       而不是失败，所以不报错。

       原来这里写的是 `result ? '房间创建成功！' : '房间创建成功！'`，
       两个分支一模一样：登记失败也照样说创建成功。房间本身确实建好了
       （它是本地对象），但带密码时「密码存到服务端了」这件事没成立，
       得分开说。 */
    if (!isBackendConfigured()) {
      showToast('房间创建成功！');
      return;
    }
    registerRoom({ roomId: newRoom.id, password }).then(result => {
      if (result) { showToast('房间创建成功！'); return; }
      showToast(password
        ? '房间已创建，但密码没能同步到服务器（仅本机生效）'
        : '房间已创建，但没能登记到服务器');
    });
  };
  const handleCreateGroupChat = (name: string, members: string[]) => { const newGroupId = `g-${Date.now()}`; const newGroup: Conversation = { id: newGroupId, userId: newGroupId, userName: name, userAvatar: initialAvatar(newGroupId, name), isOnline: false, lastMessage: '群组已创建，开始聊天吧', time: '刚刚', unread: 0, role: 'Group', isGroup: true }; setConversations([newGroup, ...conversations]); const saved = addCustomGroup(currentUserId, newGroup); setShowCreateGroup(false);
    /* 落盘失败（未登录没有归属、或配额满/隐私模式）就如实说出来，
       不拿「创建成功」盖过去 —— 群在这一次运行里看得见，刷新后就没了。 */
    showToast(saved.persisted ? `群组 "${name}" 创建成功` : `群组 "${name}" 已创建（仅本次使用，未能保存到本机）`);
    /* 原本建完跳到 'groups'，但那一栏列的是 OFFICIAL_GROUPS，新建的群是一条
       Conversation、只在「最近消息」里出现 —— 跳过去用户会以为没建成。
       改为留在/切到 'messages'，也就是新群真正出现的地方。 */
    if (directoryTab !== 'messages') { setDirectoryTab('messages'); } };
  const enterRoom = (room: Room) => {
    setActiveVoiceRoom(room);
    setIsRoomMinimized(false);
  };
  const handleJoinRoom = (room: Room) => {
    /* 别人分享的卡片点回自己的房间：用自己那一份（带着房主身份）。 */
    if (myRoom && room.id === myRoom.id) { enterRoom(myRoom); return; }
    if (room.isCustom && room.hostId === 'me') { enterRoom(room); return; }
    if (room.password || room.locked) { setPendingRoom(room); setInputPassword(""); setPasswordError(null); setShowPasswordPrompt(true); }
    else { enterRoom(room); }
  };
  const handleConfirmPassword = async () => {
    if (!pendingRoom) return;
    if (!inputPassword) { setPasswordError("请输入密码"); return; }
    const enter = () => {
      const room = { ...pendingRoom, password: inputPassword };
      setShowPasswordPrompt(false); setPendingRoom(null); setPasswordError(null);
      enterRoom(room);
    };
    // 服务器上有记录就以服务器为准（加盐哈希，定时安全比较）。
    if (isBackendConfigured()) {
      const result = await validateRoomPassword(pendingRoom.id, inputPassword);
      if (result.ok) { enter(); return; }
      const reason = (result as { ok: false; reason: string }).reason;
      if (reason === 'wrong' || reason === 'required') {
        setPasswordError("密码错误，请重试");
        setInputPassword("");
        return;
      }
      // 没登记 / 连不上：本机存着密码的房间还可以在本机比对；别人的房间比不了，如实说。
      if (!pendingRoom.password) {
        setPasswordError(reason === 'not-registered' ? '这间房间已经结束了' : '连不上服务器，暂时没法核对密码');
        return;
      }
    }
    if (inputPassword === pendingRoom.password) { enter(); return; }
    setPasswordError("密码错误，请重试");
    setInputPassword("");
  };
  const handleCreatePost = (content: string, images: string[], linkedCourseId?: string) => {
    const optimisticId = `post-${Date.now()}`;
    const newPost: CommunityPost = { id: optimisticId, userId: 'me', userName: meName, userAvatar: meAvatar, userRole: meRole, content: content, images: images, timestamp: '刚刚', likes: 0, comments: 0, likedByMe: false, likedByUsers: [], category: 'general', connectionStatus: 'none', linkedCourseId: linkedCourseId };
    // 1. Optimistic local insert so the UI updates instantly.
    setPosts([newPost, ...posts]);
    setShowCreateMoment(false);
    showToast("发布成功！");
    // 2. Sync to backend; on success replace the optimistic row with the
    //    server-canonical one (real id/timestamp). On failure leave the
    //    optimistic post in place and notify the user.
    (async () => {
      try {
        const server = await apiCreatePost({ content, images, category: 'general', linkedCourseId });
        if (failed(server)) {
          /* 两件事要分开：
             明确拒绝    服务端说了不行 —— 才敢说「只留在这台设备上」
             结果不明    网络断了 / 5xx / 响应读不出来 —— 服务器**可能已经收下了**，
                         说成「别人看不到」是没有依据的断言（监督 4d01 点名）。
             两种情况下那条乐观动态都留在本机，不丢用户写的东西。 */
          showToast(didNotHappen(server.reason)
            ? `${failureMessage(server.reason, '发布动态')}这条只留在这台设备上，别人看不到。`
            : `${failureMessage(server.reason, '发布动态')}是否已经发出去还不确定；这条先留在本机，刷新后再看一眼，别急着重发。`);
          return;
        }
        const merged: CommunityPost = {
          ...newPost,
          ...server.data,
          // Preserve fields the server didn't populate that the UI cares about.
          userAvatar: server.data.userAvatar || newPost.userAvatar,
          likedByUsers: newPost.likedByUsers,
          connectionStatus: 'none',
        } as CommunityPost;
        setPosts(postsRef.current.map(p => p.id === optimisticId ? merged : p));
      } catch (err) {
        console.warn('[CommunityView.handleCreatePost] backend error:', err);
        showToast('发布动态没有完成：连不上服务器。是否已经发出去还不确定；这条先留在本机，刷新后再看一眼，别急着重发。');
      }
    })();
  };
  const handleLikePost = (postId: string) => {
    // 1. Optimistic toggle.
    const beforeSnapshot = posts;
    setPosts(posts.map(post => { if (post.id === postId) { const isLiked = post.likedByMe; let newLikers = post.likedByUsers || []; if (isLiked) { newLikers = newLikers.filter(u => u.id !== 'me'); } else { newLikers = [{ id: 'me', name: meName, avatar: meAvatar }, ...newLikers]; } return { ...post, likes: newLikers.length, likedByMe: !isLiked, likedByUsers: newLikers }; } return post; }));
    // 2. Sync to backend. Sync `{likes, likedByMe}` on success, revert on
    //    failure. Skip the call entirely for transient optimistic ids
    //    (created before the backend round-trip finished) so we don't fire
    //    404s against the server.
    if (postId.startsWith('post-') || postId.startsWith('share-')) return;
    (async () => {
      try {
        const result = await apiLikePost(postId);
        if (failed(result)) {
          /* 退回乐观数字 —— 但**必须说一声**。原来一个字都不说，
             用户只看到那颗心自己跳回去，还以为是自己点错了。 */
          setPosts(beforeSnapshot);
          showToast(didNotHappen(result.reason)
            ? failureMessage(result.reason, '点赞')
            : `${failureMessage(result.reason, '点赞')}是否已记上还不确定，刷新后再看一眼。`);
          return;
        }
        setPosts(postsRef.current.map(p => p.id === postId ? { ...p, likes: result.data.likes, likedByMe: result.data.likedByMe } : p));
      } catch (err) {
        console.warn('[CommunityView.handleLikePost] backend error:', err);
        setPosts(beforeSnapshot);
      }
    })();
  };
  /**
   * 把一条帖子投递到选中的会话里。
   *
   * 用的是 `amas_chat_messages` —— ChatView 挂载时读的就是它，语音房的
   * 「分享给会话」写的也是它。**复用同一份，不另起一套。**
   *
   * 消息类型用 `text`：聊天的渲染分支只认得 text / audio / image / course /
   * verse / room-invite 几种，塞一个没人接的类型等于发一个空气泡
   * （那正是 #36 修掉的毛病）。
   *
   * 返回是否真的落盘了 —— `setItem` 不抛异常不代表写进去了。
   */
  const deliverPostToChats = (chatIds: string[], text: string): boolean => {
    /* 走 services/chatMessages.ts，跟 ChatView 读的是**同一个按身份分的桶**。
       原来这里直接写全局键 `amas_chat_messages`，跟 ChatView 当时一样不看身份 ——
       换个人登录就看得见上一个人的记录（实测复现过）。
       解析校验、读回核对、未登录不落盘都在那个服务里，这里不再各写一遍。 */
    return appendToChats(currentUserId, chatIds, {
      id: `share-post-${Date.now()}`,
      isMe: true,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'sent',
      type: 'text',
      text,
    }).persisted;
  };

  /**
   * 分享一条帖子。两条路此前都在说不实的话：
   *
   * ```
   * copy   写进剪贴板的是 `看这个帖子: 前20字...` —— 既不是链接，本应用也
   *        根本没有指向单条帖子的 URL（SPA，没有单帖路由）。而且
   *        writeText 是会 reject 的 Promise（非安全上下文、权限被拒），
   *        原来连 catch 都没有，失败照样弹「链接已复制」。
   * chat   **什么都没做**，只弹一句「已发送给 N 个会话」。
   *        打开那个会话，里面什么都没有。
   * ```
   */
  const handleSharePost = async (target: 'copy' | 'chat', selectedIds?: string[]) => {
    const post = postToShare;
    if (!post) { setPostToShare(null); return; }

    if (target === 'copy') {
      // 没有单帖链接可给，就复制真正有内容的东西，按钮也已改叫「复制内容」
      const text = `${post.userName}：${post.content}`;
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
      showToast(ok ? '帖子内容已复制' : '复制失败，请长按帖子文字手动复制');
      setPostToShare(null);
      return;
    }

    const ids = selectedIds ?? [];
    if (ids.length === 0) { showToast('请至少选择一个会话'); return; }
    const ok = deliverPostToChats(ids, `分享自校友圈 · ${post.userName}：${post.content}`);
    /* **措辞要守住的一条线**：这是往本机的会话记录里写一条，
       不是把消息投递给对方。这一版的会话没有任何传输层，
       写进 localStorage 只意味着「你自己再打开那个会话时看得到」。
       所以不说「已发送」「已送达」，只说放进了本机的哪几个会话。 */
    showToast(ok
      ? `已放入 ${ids.length} 个会话（仅本机，未发送给对方）`
      : '没能放进会话：本机存储写不进去');
    setPostToShare(null);
  };
  const handleCommentSubmit = (postId: string) => {
    if (!commentInput.trim()) return;
    const safeContent = commentInput.slice(0, 500);
    const optimisticCommentId = `c-${Date.now()}`;
    // 1. Optimistic append.
    setPosts(posts.map(post => { if (post.id === postId) { const newComment: Comment = { id: optimisticCommentId, userId: 'me', userName: meName, content: safeContent, userAvatar: meAvatar, userRole: meRole }; return { ...post, comments: post.comments + 1, commentList: [...(post.commentList || []), newComment] }; } return post; }));
    setCommentInput("");
    setActiveCommentPostId(null);
    showToast("评论已发送");
    // 2. Sync to backend. Skip optimistic-only post ids (they don't exist
    //    server-side yet) so we don't waste an obvious 404.
    if (postId.startsWith('post-') || postId.startsWith('share-')) return;
    (async () => {
      try {
        const server = await apiAddComment(postId, safeContent);
        if (failed(server)) {
          // 评论仍留在本机；但「只留在本机」这句只有确定被拒时才说得出口
          showToast(didNotHappen(server.reason)
            ? `${failureMessage(server.reason, '发表评论')}这条评论只留在这台设备上。`
            : `${failureMessage(server.reason, '发表评论')}是否已经发出去还不确定；这条先留在本机，刷新后再看一眼。`);
          return;
        }
        setPosts(postsRef.current.map(p => {
          if (p.id !== postId) return p;
          return {
            ...p,
            commentList: (p.commentList || []).map(c => c.id === optimisticCommentId ? {
              id: server.data.id,
              userId: server.data.userId,
              userName: server.data.userName,
              userAvatar: server.data.userAvatar,
              content: server.data.content,
            } : c),
          };
        }));
      } catch (err) {
        console.warn('[CommunityView.handleCommentSubmit] backend error:', err);
        showToast('未连接服务器，评论暂存本地');
      }
    })();
  };
  const handleDeletePost = (postId: string) => {
    if (!confirm("确定要删除这条动态吗？")) return;
    // 1. Optimistic remove. Snapshot the original list so we can restore
    //    it if the backend rejects the delete.
    const beforeSnapshot = posts;
    setPosts(posts.filter(p => p.id !== postId));
    showToast("动态已删除");
    // 2. Sync to backend. For optimistic-only posts (not yet persisted)
    //    skip the network round-trip; the local removal is sufficient.
    if (postId.startsWith('post-') || postId.startsWith('share-')) return;
    (async () => {
      try {
        const ok = await apiDeletePost(postId);
        if (failed(ok)) {
          /* 403 / 501 之下「稍后重试」是错的建议；而网络断了 / 5xx 之下
             「这条动态没有改动」同样是没有依据的 —— 可能已经删掉了。
             本机先还原（看得见的东西要与已知一致），但话不能说死。 */
          setPosts(beforeSnapshot);
          showToast(didNotHappen(ok.reason)
            ? `${failureMessage(ok.reason, '删除动态')}这条动态没有改动。`
            : `${failureMessage(ok.reason, '删除动态')}是否已删除还不确定，刷新后再看一眼。`);
        }
      } catch (err) {
        console.warn('[CommunityView.handleDeletePost] backend error:', err);
        setPosts(beforeSnapshot);
        showToast('删除动态没有完成：连不上服务器。是否已删除还不确定，刷新后再看一眼。');
      }
    })();
  };
  const handleMarkAllNotificationsAsRead = () => { setNotifications(prev => prev.map(n => ({ ...n, isRead: true }))); showToast("已全部标为已读"); };
  const unreadNotifications = notifications.some(n => !n.isRead);

  const openPrayerRoom = () => handleJoinRoom(staticRooms.find(r => r.type === 'prayer')!);
  const isMine = (post: CommunityPost) => post.userId === 'me' || (Boolean(currentUserId) && post.userId === currentUserId);
  const openPerson = (person: PersonRef) => setViewingUserProfile({
    ...person, avatar: person.avatar || initialAvatar(person.id, person.name),
  });
  const postProps = (post: CommunityPost) => ({
    post,
    courses,
    commenting: activeCommentPostId === post.id,
    onLike: handleLikePost,
    onComment: (id: string) => setActiveCommentPostId(activeCommentPostId === id ? null : id),
    onShare: setPostToShare,
    onDelete: isMine(post) ? handleDeletePost : undefined,
    onPreviewImage: setPreviewImage,
    onPerson: openPerson,
    onCourse: onCourseClick,
    onJoinRoom: handleJoinRoom,
  });

  return (
    <div
      className="min-h-screen bg-slate-50 pb-24 relative animate-fade-in"
      style={{ paddingTop: 'calc(var(--safe-top) + 56px)' }}
    >
        {/* Global UI Components */}
        <Toast message={toast} />

        {previewImage && <ImageViewer src={previewImage} onClose={() => setPreviewImage(null)} />}
        
        {showCreateMoment && <PostComposer courses={courses} onClose={() => setShowCreateMoment(false)} onPost={handleCreatePost} />}
        
        {showCreateRoom && <CreateRoomDialog onClose={() => setShowCreateRoom(false)} onCreate={(d) => { void handleCreateRoom(d); }} />}

        {showCreateGroup && <CreateGroupModal onClose={() => setShowCreateGroup(false)} onCreate={handleCreateGroupChat} contacts={contacts} />}

        {joinGroupModal.show && <JoinGroupDialog onClose={() => setJoinGroupModal({show: false, groupId: '', groupName: ''})} onConfirm={() => handleJoinGroup(joinGroupModal.groupId, joinGroupModal.groupName)} groupName={joinGroupModal.groupName} />}

        {/* 好友申请弹窗抽成了独立组件，好把两栏切换、空态、撤回、处理中禁用
            真的挂起来验。逻辑在 useFriendRelations 里。 */}
        <FriendRequestsModal
          open={showFriendRequests}
          incoming={incomingRequests}
          outgoing={outgoingRequests}
          tab={requestsTab}
          onTabChange={setRequestsTab}
          busyIds={friendRelations.busyIds}
          onClose={() => setShowFriendRequests(false)}
          onAccept={handleAcceptFriendRequest}
          onReject={handleRejectFriendRequest}
          onCancel={handleCancelFriendRequest}
          loadFailed={requestsLoadFailed}
          onRetry={() => { void loadFriendRelations(); }}
        />

        {/* 解除好友的确认弹窗抽成了独立组件，好把「取消」「确认」两条路真的挂起来验。
            真正调服务、判成败、挡连点、防止请求迟到串身份都在 useFriendRelations 里。 */}
        <UnfriendConfirmDialog
          target={unfriendTarget}
          busy={!!unfriendTarget && friendRelations.busyIds.has(unfriendTarget.id)}
          onCancel={() => setUnfriendTarget(null)}
          onConfirm={() => { if (unfriendTarget) void handleUnfriend(unfriendTarget); }}
        />

        {showPasswordPrompt && (
          <RoomPasswordDialog
            roomName={pendingRoom?.label ?? ''}
            value={inputPassword}
            error={passwordError}
            onChange={(v) => { setInputPassword(v); if (passwordError) setPasswordError(null); }}
            onClose={() => setShowPasswordPrompt(false)}
            onConfirm={handleConfirmPassword}
          />
        )}

        {viewingLikers && <LikersDialog likers={viewingLikers} onClose={() => setViewingLikers(null)} />}

        {postToShare && (
            <SharePostDialog 
                post={postToShare} 
                onClose={() => setPostToShare(null)} 
                conversations={conversations} 
                onShare={handleSharePost}
            />
        )}

        {showNotifications && (
            <div className="fixed inset-0 z-[150] bg-white flex flex-col animate-slide-in-right">
                <div className="bg-white px-4 py-3 flex items-center border-b border-slate-100 pt-safe-top">
                    <button aria-label="返回" onClick={() => setShowNotifications(false)} className="tap p-1 -ml-2 rounded-full hover:bg-slate-100 transition text-slate-800"><ChevronLeft size={24} /></button>
                    <h2 className="ml-2 font-bold text-lg text-slate-900">消息通知</h2>
                    {notifications.length > 0 && (
                      <button onClick={handleMarkAllNotificationsAsRead} className="ml-auto text-xs font-bold text-blue-600">全部标为已读</button>
                    )}
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {notifications.length === 0 && (
                        <p className="text-xs text-slate-500 leading-relaxed bg-slate-50 border border-slate-100 rounded-2xl p-4">
                            这一版还没有接通知：别人点赞、评论、发公告都不会送到这里，
                            这里也就始终是空的。要看新公告请去首页的公告栏。
                        </p>
                    )}
                    {notifications.map(n => (
                        <div key={n.id} className={`flex items-start p-3 rounded-2xl border ${n.isRead ? 'bg-white border-slate-100' : 'bg-blue-50 border-blue-100'}`}>
                            <img src={n.avatar} className="w-10 h-10 rounded-squircle mr-3" alt={n.user} />
                            <div className="flex-1">
                                <div className="flex justify-between items-start">
                                    <span className="text-sm font-bold text-slate-900">{n.user}</span>
                                    <span className="text-[12px] text-slate-500">{n.time}</span>
                                </div>
                                <p className="text-xs text-slate-600 mt-0.5">{n.text}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        )}

        {viewingUserFeed && (
            <UserFeed user={viewingUserFeed} onBack={() => setViewingUserFeed(null)}>
                {posts.filter(p => p.userId === viewingUserFeed.id || (viewingUserFeed.id === 'me' && isMine(p)))
                  .map(p => <PostCard key={p.id} {...postProps(p)} onPerson={undefined} />)}
            </UserFeed>
        )}

        {viewingUserProfile && (
            <UserProfileModal 
                user={viewingUserProfile} 
                onClose={() => setViewingUserProfile(null)} 
                meId={currentUserId}
                onChat={onChatClick}
                onViewFeed={(id) => {
                    setViewingUserProfile(null);
                    setViewingUserFeed(viewingUserProfile);
                }}
            />
        )}

        {/* 1. Page Header — Tab bar serves as the header (title row removed) */}
        <div
          className="bg-white fixed top-0 left-0 right-0 max-w-md mx-auto z-[50] border-b border-slate-100 shadow-sm px-4"
          style={{ paddingTop: 'var(--safe-top)' }}
        >
            <div role="tablist" aria-label="校友圈" className="grid grid-cols-4">
                {([
                  ['rooms', '房间'],
                  ['feed', '校友动态'],
                  ['prayer', '代祷事项'],
                  ['directory', '通讯录'],
                ] as const).map(([tab, label]) => {
                    const active = activeTab === tab;
                    return (
                        <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => { setActiveTab(tab); if (tab === 'directory') setDirectoryTab(firstDirectoryTab); }}
                            className={`relative h-14 text-[16px] ${active ? 'font-bold text-navy-900' : 'text-slate-600'}`}
                        >
                            {label}
                            {tab === 'directory' && unreadCount > 0 && <span className="absolute top-3 right-2 w-2 h-2 bg-rose-600 rounded-full" aria-label="有未读消息" />}
                            {active && <span aria-hidden="true" className="absolute inset-x-5 bottom-0 h-[3px] rounded-full bg-navy-900" />}
                        </button>
                    );
                })}
            </div>
        </div>

        {/* 通知还没有接通，正式版不放铃铛。 */}
        {features.samples && <button
            onClick={() => setShowNotifications(true)}
            className="fixed right-4 z-[60] w-12 h-12 rounded-full bg-white shadow-lg shadow-slate-900/15 border border-slate-200 flex items-center justify-center active:scale-95 transition-all"
            style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 80px)' }}
            aria-label="通知"
        >
            <Bell size={20} className="text-slate-700" />
            {unreadNotifications && <span className="absolute top-2 right-2 w-2.5 h-2.5 bg-rose-500 rounded-full border-2 border-white"></span>}
        </button>}

        {/* --- Content Area --- */}
        <div>
            
            {/* Rooms View */}
            {activeTab === 'rooms' && (
                <RoomsTab rooms={displayRooms} onJoin={handleJoinRoom} onCreate={() => setShowCreateRoom(true)} liveNow={theme => <><LiveNowSection theme={theme} onJoin={handleJoinRoom} /><UpcomingSection theme={theme} onJoin={handleJoinRoom} /></>} />
            )}

            {/* Feed View */}
            {activeTab === 'feed' && (
                <FeedTab
                    coverImage={feedCoverImage}
                    onCoverChange={handleFeedCoverChange}
                    meName={meName}
                    meAvatar={meAvatar}
                    onOpenMe={() => setViewingUserProfile({ id: 'me', name: meName, avatar: meAvatar, role: meRole })}
                    onCompose={() => setShowCreateMoment(true)}
                    failure={feedFailure}
                    onRetry={() => { void loadFeed(); }}
                    posts={posts}
                    postProps={postProps}
                />
            )}

            {/* Prayer View */}
            {activeTab === 'prayer' && (
                <PrayerTab onOpenPrayerRoom={openPrayerRoom} />
            )}

            {/* Directory View */}
            {activeTab === 'directory' && (
                <DirectoryTab
                    tab={directoryTab}
                    onTab={setDirectoryTab}
                    query={searchQuery}
                    onQuery={setSearchQuery}
                    conversations={conversations}
                    contacts={contacts}
                    joinedGroupIds={joinedGroupIds}
                    incomingCount={incomingRequests.length}
                    outgoingCount={outgoingRequests.length}
                    friendsLoadFailed={friendsLoadFailed}
                    onChat={(id) => onChatClick?.(id)}
                    onJoinGroup={(groupId, groupName) => setJoinGroupModal({ show: true, groupId, groupName })}
                    onCreateGroup={() => setShowCreateGroup(true)}
                    onShowFriendRequests={() => setShowFriendRequests(true)}
                    onViewProfile={(c) => setViewingUserProfile({ id: c.id, name: c.name, avatar: c.avatar, role: c.role })}
                    onUnfriend={setUnfriendTarget}
                    onAddFriend={handleSendFriendRequest}
                />
            )}
        </div>

        {/* Floating Comment Input Bar */}
        {activeCommentPostId && (
            <CommentBar
                replyTo={posts.find(p => p.id === activeCommentPostId)?.userName}
                value={commentInput}
                onChange={setCommentInput}
                onSubmit={() => handleCommentSubmit(activeCommentPostId)}
                onClose={() => { setActiveCommentPostId(null); setCommentInput(""); }}
            />
        )}
    </div>
  );
};

export default CommunityView;