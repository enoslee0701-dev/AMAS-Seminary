import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PrayerRoomPanel from './PrayerRoomPanel';
import RoomMembers from './RoomMembers';
import { useRoomPresence } from './useRoomPresence';
import { useSharedReading } from './useSharedReading';
import { formatLocation } from '../../services/roomReadingService';
import SharedReadingBar from './SharedReadingBar';
import { getCurrentUser } from '../../services/authService';
import { registerRoom, isBackendConfigured } from '../../services/roomService';
import { appendToChats } from '../../services/chatMessages';
import SermonNotesPanel from './SermonNotesPanel';
import {
  readPersonalReadingPosition, writePersonalReadingPosition,
} from '../../services/personalReadingPosition';
import { getScopedIdentity } from '../../services/scopedLocalStore';
import { failed, failureMessage } from '../../services/apiResult';
import { didNotHappen } from '../../services/writeOutcome';
import { VARIANT, MODAL_WIDTH, type RoomVariant } from './prayerTheme';
import {
  Heart, MessageCircle, Share2, MoreHorizontal,
  HandHeart, Music, BookOpen, UserPlus, Check, Mic,
  MicOff, X, Hand, PhoneOff, Plus,
  Search, Send, ChevronDown, Users,
  Gift, MessageSquare, CheckCircle,
  Play, Pause, Minimize2, ListMusic,
  UserPlus2, LogOut, Loader2,
  Palette, Edit2, Shield, UserMinus,
  ChevronLeft, FileText, HelpCircle,
  Lock, ChevronRight, Crown,
  Minus, Plus as PlusIcon, Mic2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { loadScripture } from '../../services/scriptureService';
import type { Room, RoomType, Participant, GiftEffect, BibleChapter } from './types';
import type { Conversation, ChatMessage, Contact } from '../CommunityView';
import {
  THEME_CONFIGS,
  PRAISE_SONGS,
  INITIAL_BIBLE_DATA,
  BIBLE_STRUCTURE,
  GIFT_ITEMS,
  QUICK_RESPONSES,
  PRAYER_RESPONSES,
} from './constants';
import { useGeminiLive } from './useGeminiLive';
import { createVoiceTransport } from '../../services/voiceTransport';
import { initialAvatar } from '../../services/imageFallback';
import { SermonRecorder, uploadRecording, formatDuration, formatSize, type CapturedRecording } from '../../services/recordingService';
import GiftAnimationLayer from './modals/GiftAnimationLayer';
import UserProfileModal from './modals/UserProfileModal';
import ShareRoomModal from './modals/ShareRoomModal';
import PasswordSettingsModal from './modals/PasswordSettingsModal';

export interface VoiceRoomOverlayProps {
  activeVoiceRoom: Room;
  isRoomMinimized: boolean;
  setIsRoomMinimized: (v: boolean) => void;
  setActiveVoiceRoom: (v: Room | null) => void;
  isMicOn: boolean;
  setIsMicOn: (v: boolean) => void;
  showToast: (msg: string) => void;
  contacts: Contact[];
  conversations: Conversation[];
  initialChats: ChatMessage[];
  onUpdateRoom: (updatedRoom: Room) => void;
  onShareToFeed: (room: Room, comment: string) => void;
  onEndRoom: () => void;
  onViewProfile?: (user: { id: string; name: string; avatar: string; role: string }) => void;
  onChat?: (contactId: string) => void;
  /**
   * 当前身份。「分享给会话」写的是本机聊天记录，那份记录按身份分桶 ——
   * 改之前写的是不带身份的全局键，换个人登录就看得见上一个人的记录。
   * 见 services/chatMessages.ts。
   */
  currentUserId?: string | null;
}

export const VoiceRoomOverlay: React.FC<VoiceRoomOverlayProps> = ({
  activeVoiceRoom, isRoomMinimized, setIsRoomMinimized, setActiveVoiceRoom,
  isMicOn, setIsMicOn, showToast, contacts, conversations, initialChats, onUpdateRoom, onShareToFeed, onEndRoom, onViewProfile, onChat, currentUserId
}) => {
    const { t } = useTranslation();
    const [chatInput, setChatInput] = useState("");
    const [showMenu, setShowMenu] = useState(false);
    const [showGiftPanel, setShowGiftPanel] = useState(false);
    const [showRoomInfo, setShowRoomInfo] = useState(false);
    const [showThemeSwitcher, setShowThemeSwitcher] = useState(false);
    const [showResponsePanel, setShowResponsePanel] = useState(false);
    const [showPasswordSettings, setShowPasswordSettings] = useState(false);
    const [activeGiftEffects, setActiveGiftEffects] = useState<GiftEffect[]>([]);
    const [showShareModal, setShowShareModal] = useState(false);
    const [showGuide, setShowGuide] = useState(false);
    const [showPlaylist, setShowPlaylist] = useState(false);
    const [showInvite, setShowInvite] = useState(false);
    const [currentBibleChapter, setCurrentBibleChapter] = useState(INITIAL_BIBLE_DATA[0]);
    /**
     * 我自己翻到了哪里。**纯本地状态，永远不写服务器。**
     * 用 ref 是为了让「带领大家读这里」的回调随时读到最新值，
     * 而不必把它塞进依赖数组导致轮询重建。
     */
    const localBrowseRef = useRef({ book: INITIAL_BIBLE_DATA[0].book, chapter: INITIAL_BIBLE_DATA[0].chapter });
    /* 我正看着第几节（纯本地）。点一下经文行就选中，再点一下取消。
       **选节不会发布给房间** —— 发布仍只在主持人显式点「带领大家读」时发生。
       后端与 roomReadingService 早就支持 verse，缺的只是这个入口
       （docs/project-memory/CURRENT_STATE.md「当前未实现」记的那条）。 */
    const [selectedVerse, setSelectedVerse] = useState<number | null>(null);
    /**
     * 每一节那一行的 DOM 节点，用来把它滚到眼前。
     *
     * 只在**不是我自己点的**那几条路上滚：房间跟随、回到房间进度、进房恢复。
     * 自己点的那一节本来就在手指底下，页面再跳一下只会打断阅读。
     */
    const verseNodesRef = useRef(new Map<number, HTMLElement>());
    /** 等着被滚到眼前的那一节（正文还没画出来时先记着）。 */
    const pendingScrollVerseRef = useRef<number | null>(null);
    const [publishingReading, setPublishingReading] = useState(false);
    /**
     * 「同步我的位置」—— 主持人**主动开启**的共享（原需求里的共享滚动位置，有界版）。
     *
     * ## 边界
     *
     * 开着的时候，我自己翻到哪一章 / 选中哪一节，就把那个位置发布为房间位置；
     * 关着完全是原来的行为（翻页不广播，只有点「带领大家读」才发布）。
     *
     * ```
     * 复用的通道   PUT /api/rooms/:id/reading-position + 3s 轮询（没有新通道）
     * 复用的角色   服务端 requireRoomManager 判定的 canPublish（没有新权限）
     * 粒度         书 / 章 / 节 —— 后端本来就校验这三样，**不发滚动像素**
     * 节流         最快 3 秒一次，且只发最新位置
     * ```
     *
     * 节流不是为了好看：后端 `sessionCommandLimiter` 是 **30 次/分钟/人**，
     * 逐次翻页都发一遍，主持人会把自己打成 429。
     *
     * 像素级共享滚动与多人光标仍然没做 —— 那要实时通道，不在本包范围。
     */
    const AUTO_SHARE_MIN_INTERVAL_MS = 3_000;
    const [autoShare, setAutoShare] = useState(false);
    /** 自动同步停下来的原因（失败时如实说，不谎称还在同步）。 */
    const [autoShareNote, setAutoShareNote] = useState<string | null>(null);
    /** 开关的最新值 —— 节流回调里读的是闭包，state 比不出变化。 */
    const autoShareRef = useRef(false);
    useEffect(() => { autoShareRef.current = autoShare; }, [autoShare]);
    const lastShareAtRef = useRef(0);
    /**
     * 这一轮共享的**代号**。每次开启 / 关闭 / 换房 / 换人 / 卸载都换一代。
     *
     * 监督复现（`eventb7d-stale-response-probe.mjs`）：在 A 房发布卡在网络上时
     * 换到 B 房并重新打开共享，A 那个 409 晚回来，`stopAutoShare` 把**B 的新共享**
     * 关掉了 —— await 之后只比了「开关还开着吗」和「还是同一个人吗」，
     * 这两样在新一代里恰好都成立。只加房间判据也不够：**同一间房关掉再打开**
     * 同样是新一代，房间号一个字没变。
     *
     * 所以发送前后都比代号：旧代的响应既不许关新代的开关，也不许改它的提示。
     */
    const shareGenRef = useRef(0);
    const pendingShareRef = useRef<{ gen: number; roomId: string; book: string; chapter: number; verse: number | null } | null>(null);
    const shareTimerRef = useRef(0);
    /**
     * OPEN_ISSUES #4：我自己读到哪，退出再进来还得在。
     *
     * 只碰本机存储，按身份 + 房间分桶（services/personalReadingPosition.ts）。
     * **不发布、不修改房间共同位置** —— 那是另一条显式路径（publishReading）。
     */
    const [readingSaveFailed, setReadingSaveFailed] = useState(false);
    /**
     * 已经给哪一间房 + 哪个人恢复过位置了（`<roomId>::<userId>`）。
     *
     * 原来是个裸 boolean：同一个实例换房间或换身份时它还是 true，新房间的
     * 位置就永远不恢复了。改成记「给谁恢复的」，换房/换人自然会再恢复一次，
     * StrictMode 里同一组合重复跑也只恢复一次。
     */
    const restoredForRef = useRef<string | null>(null);
    /**
     * 这个实例还活着吗。
     *
     * **卸载 = 撤销写入权。** 监督二次复审复现：手动选罗马书 8 → 请求挂住
     * → 退出房间（unmount）→ 同一个账号重新进来 → 选诗篇 23 并已正确落盘
     * → 旧实例那个请求这时才返回，把存储改回罗马书 8。屏幕当时还是诗篇 23，
     * **下次进来就回到错的位置了**。
     *
     * 上一版的三重判据（请求代次 / 房间 / 身份）拦不住它：那三个都是**实例内**
     * 的 ref，旧实例里它们统统没变；而 localStorage 是全局的。
     * 所以要有一条实例级的活性判据 —— 卸载之后，UI、落盘、副作用一律不许再做。
     *
     * 置 true 写在 effect 里而不是只靠初值：StrictMode 下会 mount → unmount →
     * mount，只有 effect 会在重新挂载时把它扶正。
     */
    const aliveRef = useRef(true);
    useEffect(() => {
      aliveRef.current = true;
      return () => { aliveRef.current = false; };
    }, []);
    /**
     * 每次翻页领一个号，**只有最新那一号有权把结果画到屏幕上**。
     *
     * 监督复现出来的那条：预存罗马书 8 → 进房触发恢复、请求挂住 →
     * 用户自己选了内置的诗篇 23（同步，立刻显示）→ 那个旧的恢复请求这时才返回
     * → 画面被拽回罗马书 8。用户明明刚刚翻过去，屏幕自己跳走了。
     *
     * 根因是 `handleSelectScripture` 在 await 之后无条件 setState，
     * 谁后返回谁赢。加恢复只是把这条路径**暴露**出来：主持人跟随的新位置、
     * 换房间、换身份，同样都能被一个回来晚的旧请求盖掉。
     */
    const readingReqRef = useRef(0);
    /** 当前房间 id 的最新值 —— 闭包里那个是发起时的快照，比不出变化。 */
    const currentRoomIdRef = useRef(activeVoiceRoom.id);
    useEffect(() => { currentRoomIdRef.current = activeVoiceRoom.id; }, [activeVoiceRoom.id]);
    /** 跟随房间位置时调用的加载函数。定义在下方，这里先占位。 */
    /**
     * 返回**这次到底有没有真的应用**（以及应用的是哪一卷哪一章）。
     *
     * 原来返回 void：请求过期、加载失败都只是 `return`，Promise 照样 resolve ——
     * 调用方（恢复个人位置那条）分不出「应用了」和「早退了」，于是晚到的那次
     * 恢复照样把旧节套到新账号 / 新房间 / 别的章上（实测见
     * tests/components/VoiceRoom/personalReadingPosition.test.tsx）。
     */
    type ApplyResult = { applied: boolean; book: string; chapter: number };
    const applyScriptureRef = useRef<
      ((book: string, chapter: number, silent?: boolean, verse?: number | null) => Promise<ApplyResult>) | null
    >(null);
    const [showBibleSelector, setShowBibleSelector] = useState(false);
    const [bibleViewMode, setBibleViewMode] = useState(true);
    const [bibleSelectionStep, setBibleSelectionStep] = useState<'books' | 'chapters'>('books');
    const [selectedBook, setSelectedBook] = useState<{name: string, chapters: number} | null>(null);
    const [bibleTab, setBibleTab] = useState<'OT' | 'NT'>('OT');
    const [isFetchingScripture, setIsFetchingScripture] = useState(false);
    const [fontSize, setFontSize] = useState(16);
    /* 讲道大纲的状态与落盘都搬进了 SermonNotesPanel —— 它不碰麦克风与
       传输通道，所以能在组件级单独验证。这里不再留副本。 */
    const [isRecordingSermon, setIsRecordingSermon] = useState(false);
    const [showShareRecordingModal, setShowShareRecordingModal] = useState(false);
    const [lastRecording, setLastRecording] = useState<CapturedRecording | null>(null);
    const [recordingUploadState, setRecordingUploadState] = useState<'idle' | 'uploading' | 'done' | 'failed'>('idle');
    const sermonRecorderRef = useRef<SermonRecorder | null>(null);
    if (!sermonRecorderRef.current) sermonRecorderRef.current = new SermonRecorder();
    const [selectedParticipant, setSelectedParticipant] = useState<Participant | null>(null);
    const [showUserManageModal, setShowUserManageModal] = useState(false);
    const [showParticipantsList, setShowParticipantsList] = useState(false);
    const [isEditingDesc, setIsEditingDesc] = useState(false);
    const [tempDesc, setTempDesc] = useState("");
    const [roomChats, setRoomChats] = useState<ChatMessage[]>(initialChats);
    const [isEditingAnnouncement, setIsEditingAnnouncement] = useState(false);
    const [announcementDraft, setAnnouncementDraft] = useState("");
    const [pillPos, setPillPos] = useState<{x: number, y: number} | null>(null);
    const isDraggingPill = useRef(false);

    // Gemini Live audio session.
    const {
      connectToGemini,
      disconnectFromGemini,
      isAiConnected,
      isAiSpeaking,
      isAiLoading,
      safeSetTimeout,
      isMicOnRef,
    } = useGeminiLive({ showToast });

    // Keep latest isMicOn readable from inside audio worklet callback (avoids stale closure).
    useEffect(() => { isMicOnRef.current = isMicOn; }, [isMicOn, isMicOnRef]);
    // Release the sermon recorder when the overlay unmounts.
    useEffect(() => () => { sermonRecorderRef.current?.cancel(); }, []);



    // NOTE(realtime): The participant list below is local mock state. There is no real
    // multi-user voice transport yet — only the local user + Gemini AI pastor produce audio.
    // For multi-user, integrate Agora / LiveKit / 声网 and replace this useState with a
    // subscription to the room's participant feed from the server.
    //
    // NOTE(security): activeVoiceRoom.password is compared client-side (CommunityView gate)
    // and is stored in localStorage. Replace with server-side password validation before
    // shipping any "private room" claim.
    //
    // Only the actual room creator is host. Otherwise current user joins as listener.
    const meIsRoomHost = !activeVoiceRoom.hostId || activeVoiceRoom.hostId === 'me';
    // Remote participants are populated from the active VoiceTransport (mock by default,
    // swappable to LiveKit/Agora via services/voiceTransport/index.ts). The local user
    // 'me' is always present and managed locally.
    const [participants, setParticipants] = useState<Participant[]>(() => ([
        { id: 'me', name: '我', avatar: initialAvatar('me', '我'), isSpeaking: false, role: meIsRoomHost ? 'host' : 'listener', degree: 'M.Div 2023' },
    ]));
    const me = participants.find(p => p.id === 'me');

    /**
     * P1-1 真实在线成员。
     *
     * 祷告室走 PrayerRoomPanel 自己的一套 presence，这里必须关掉，
     * 否则同一个房间会有两条心跳链路。
     */
    const authUser = getCurrentUser();
    const presence = useRoomPresence(activeVoiceRoom.id, authUser?.id, activeVoiceRoom.type !== 'prayer');

    /**
     * 房间花名册。**唯一来源是后端 room_presence。**
     *
     * 之前这里用的是本地 `participants`，里面永远只有写死的「我」一个人；
     * 更早的版本还会合并 MockTransport 的虚拟 peer。现在两者都不再进入 UI：
     * 名单里的每一个人都对应数据库里的一行真实记录。
     *
     * isSpeaking 恒为 false —— 没有实时语音，没有人在说话，
     * 这个字段只是为了兼容既有的 Participant 类型，不驱动任何「正在讲话」显示。
     */
    /**
     * P1-2 共享阅读位置。只在读经室启用；其它房间该接口返回 404。
     * onFollow 只在「跟随中」时被调用，用来把阅读器带到房间位置。
     */
    const reading = useSharedReading(
      activeVoiceRoom.id,
      activeVoiceRoom.type === 'bible',
      // 走 ref：真正的加载函数在下面才定义，这里不能直接引用。
      /* p.verse 必须一路带到阅读器：主持人发布的是「约翰福音 3:16」，
         跟随者只换到第 3 章、不落到第 16 节，等于让人自己在整章里找。 */
      React.useCallback((p: { book: string; chapter: number; verse?: number | null }) => {
        void applyScriptureRef.current?.(p.book, p.chapter, true, p.verse ?? null);
      }, []),
    );

    const roster: Participant[] = React.useMemo(() => presence.members.map(m => ({
      id: m.userId,
      name: m.userId === authUser?.id ? '我' : m.name,
      avatar: m.avatar || initialAvatar(m.userId, m.name),
      isSpeaking: false,
      role: (m.role === 'host' ? 'host' : 'listener') as Participant['role'],
    })), [presence.members, authUser?.id]);
    const isOnStage = me?.role !== 'listener';
    const canManage = me?.role === 'host' || me?.role === 'admin';
    const isHost = me?.role === 'host';
    const [reactions, setReactions] = useState<{id: number, emoji: string, text?: string, left: number}[]>([]);
    const [viewingUserProfileInRoom, setViewingUserProfileInRoom] = useState<{name: string, avatar: string, role: string, id: string} | null>(null);
    const chatContainerRef = useRef<HTMLDivElement>(null);
    const currentType = activeVoiceRoom.type;
    const isPrayerRoom = currentType === 'prayer';
    /** 共用弹窗的主题变体：祷告室走浅色，其余四种房间保持原深色。 */
    const roomVariant: RoomVariant = isPrayerRoom ? 'prayer' : 'default';
    const V = VARIANT[roomVariant];
    const isPraiseRoom = currentType === 'praise';
    const isBibleRoom = currentType === 'bible';
    const isPreachingRoom = currentType === 'preaching';
    const getBgGradient = () => {
       switch(currentType) {
          // 祷告室为浅色晨光版，底色与 PrayerRoomPanel 的 C.page 一致
          case 'prayer': return 'bg-[#FAF6F0]';
          case 'praise': return 'bg-gradient-to-b from-amber-950 via-slate-900 to-black';
          case 'bible': return 'bg-gradient-to-b from-[#0f172a] via-[#1a1a2e] to-black';
          case 'fellowship': return 'bg-gradient-to-b from-emerald-950 via-slate-900 to-black';
          case 'preaching': return 'bg-gradient-to-b from-purple-950 via-slate-900 to-black';
          default: return 'bg-gradient-to-b from-slate-900 via-blue-950 to-black';
       }
    };
    const bgGradient = getBgGradient();

    const handlePillPointersDown = (e: React.PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        const el = e.currentTarget as HTMLElement;
        const rect = el.getBoundingClientRect();
        const offsetX = e.clientX - rect.left;
        const offsetY = e.clientY - rect.top;
        const startX = e.clientX;
        const startY = e.clientY;
        isDraggingPill.current = false;
        const onPointerMove = (ev: PointerEvent) => {
             const dx = ev.clientX - startX;
             const dy = ev.clientY - startY;
             if (Math.abs(dx) > 3 || Math.abs(dy) > 3) isDraggingPill.current = true;
             let newX = ev.clientX - offsetX;
             let newY = ev.clientY - offsetY;
             const maxX = window.innerWidth - rect.width;
             const maxY = window.innerHeight - rect.height;
             newX = Math.max(0, Math.min(newX, maxX));
             newY = Math.max(0, Math.min(newY, maxY));
             setPillPos({ x: newX, y: newY });
        };
        const onPointerUp = () => {
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onPointerUp);
        };
        document.addEventListener('pointermove', onPointerMove);
        document.addEventListener('pointerup', onPointerUp);
    };

    const handleRoomViewFeed = (id: string) => {
        showToast("请在校友圈主页查看个人动态");
    };

    useEffect(() => {
      setParticipants(prev => {
        let changed = false;
        const next = prev.map(p => {
          if (p.id === 'pastor') {
            if (p.isSpeaking === isAiSpeaking) return p;
            changed = true;
            return { ...p, isSpeaking: isAiSpeaking };
          }
          if (p.id === 'me') {
            if (p.isSpeaking === isMicOn) return p;
            changed = true;
            return { ...p, isSpeaking: isMicOn };
          }
          return p;
        });
        return changed ? next : prev;
      });
    }, [isAiSpeaking, isMicOn]);

    useEffect(() => {
      try {
        const isHidden = localStorage.getItem(`amas_hide_guide_${currentType}`);
        if (!isHidden) setShowGuide(true);
      } catch {
        setShowGuide(true);
      }
    }, [currentType]);

    // Auto-connect to AI pastor when entering a prayer room.
    useEffect(() => {
      if (currentType === 'prayer' && !isAiConnected && !isAiLoading) {
        connectToGemini();
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentType]);

    // Connect to the voice transport (mock by default; LiveKit/Agora swappable).
    // Initial participants come from the transport; speaking events update local state.
    // Local management actions (mute/kick) stay authoritative — we do NOT re-apply
    // every subsequent onParticipantsChange snapshot to avoid clobbering them.
    const transportRef = useRef<ReturnType<typeof createVoiceTransport> | null>(null);
    useEffect(() => {
      const transport = createVoiceTransport();
      transportRef.current = transport;
      let seeded = false;
      const unsub = transport.subscribe({
        onParticipantsChange: (remotes) => {
          if (seeded) return;
          seeded = true;
          setParticipants(prev => {
            const me = prev.find(p => p.id === 'me');
            const localIsHost = me?.role === 'host';
            const mapped: Participant[] = remotes
              .filter(r => r.id !== 'me' && r.id !== (me?.id ?? 'me'))
              .map(r => ({
                id: r.id,
                name: r.name,
                avatar: r.avatar,
                isSpeaking: r.isSpeaking,
                // If the local user is the actual room host, demote any
                // remote "host" the transport reports to 'speaker' so the
                // room never has two hosts.
                role: (localIsHost && r.role === 'host') ? 'speaker' : r.role,
                isMutedByHost: r.isMuted,
              }));
            return me ? [me, ...mapped] : mapped;
          });
        },
        onSpeakingChange: (id, isSpeaking) => {
          if (id === 'me') return; // local mic state owns 'me'
          setParticipants(prev => {
            const idx = prev.findIndex(p => p.id === id);
            if (idx < 0 || prev[idx].isSpeaking === isSpeaking) return prev;
            const next = prev.slice();
            next[idx] = { ...next[idx], isSpeaking };
            return next;
          });
        },
      });
      transport.join(activeVoiceRoom.id, 'me', '我').catch(err => {
        console.warn('[voiceRoom] transport join failed:', err);
      });
      return () => {
        unsub();
        transport.leave().catch(() => {});
        transportRef.current = null;
      };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeVoiceRoom.id]);

    // Keep transport mic state in sync with local isMicOn.
    useEffect(() => {
      transportRef.current?.setMicEnabled(isMicOn).catch(() => {});
    }, [isMicOn]);

    useEffect(() => {
      if (chatContainerRef.current) {
        chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
      }
    }, [roomChats]);

    const handleSendChat = () => {
      if (!chatInput.trim()) return;
      setRoomChats([...roomChats, { id: `m-${Date.now()}`, user: '我', userAvatar: initialAvatar('me', '我'), text: chatInput, type: 'text' }]);
      setChatInput("");
    };

    const handleQuickResponse = (item: {text: string, icon: string}) => {
      setRoomChats(prev => [...prev, {
        id: `m-${Date.now()}`,
        user: '我',
        userAvatar: me?.avatar,
        text: `${item.text} ${item.icon}`,
        type: 'text'
      }]);
      triggerReaction(item.icon, item.text);
      setShowResponsePanel(false);
    };

    /**
     * 举手申请上麦。
     *
     * 这里曾经是一段脚本：弹「已举手申请…」，等 1 秒，把自己的 role 本地改成
     * speaker，再弹一句「主持人邀请您上麦」。没有请求、没有审批、没有主持人——
     * 是自己邀请自己。
     *
     * 举手是一条需要对方看见的信号。在真实语音接入（Phase 4B，仍 BLOCKED）
     * 之前，房间里没有任何其他人收得到它，所以这里如实说明，不做任何状态变更。
     * 真实语音上线后，把这里换成向服务端发一条 raise-hand 请求即可。
     */
    const handleRaiseHand = () => {
        showToast('举手需要主持人看到并同意。实时语音尚未开放，暂时无法送达。');
    };

    const handleLeaveStage = () => {
        setParticipants(prev => prev.map(p => { if (p.id === 'me') return { ...p, role: 'listener', isSpeaking: false }; return p; }));
        setRoomChats(prev => [...prev, { id: `sys-${Date.now()}`, user: '系统', text: '我 下麦了', type: 'system' }]);
        setIsMicOn(false);
        showToast('已下麦');
    };

    const toggleMic = () => {
        if (!isOnStage) return;
        const myData = participants.find(p => p.id === 'me');
        if (myData?.isMutedByHost) {
            showToast('您已被主持人禁言');
            return;
        }
        setIsMicOn(!isMicOn);
    };

    const triggerReaction = (emoji: string = '❤️', text?: string) => {
      const newReaction = { id: Date.now() + Math.random(), emoji: emoji, text, left: Math.random() * 60 + 20 };
      setReactions(prev => {
        const base = prev.length >= 40 ? prev.slice(10) : prev;
        return [...base, newReaction];
      });
      safeSetTimeout(() => {
         setReactions(prev => prev.filter(r => r.id !== newReaction.id));
      }, 3500);
    };

    const triggerGiftAnimation = (gift: any) => {
      const id = Date.now();
      const count = gift.cost >= 50 ? 15 : (gift.cost >= 20 ? 5 : 1);
      const newEffects: GiftEffect[] = Array.from({ length: count }).map((_, i) => ({
        id: id + i,
        icon: gift.icon,
        type: gift.effect,
        color: gift.theme,
        x: Math.random() * 60 + 20,
        y: Math.random() * 40 + 30
      }));
      if (gift.effect === 'fly') {
         newEffects.length = 0;
         newEffects.push({ id: id, icon: gift.icon, type: 'fly', color: 'white', x: 0, y: 50 });
      }
      setActiveGiftEffects(prev => [...prev, ...newEffects]);
      safeSetTimeout(() => {
        setActiveGiftEffects(prev => prev.filter(e => e.id < id || e.id >= id + count));
      }, 4000);
    };

    const handleSendGift = (gift: any) => {
      setRoomChats([...roomChats, {
        id: `g-${Date.now()}`,
        user: '我',
        userAvatar: initialAvatar('me', '我'),
        text: `送出了 ${gift.name}`,
        type: 'gift',
        giftData: { name: gift.name, icon: gift.icon, theme: gift.theme }
      }]);
      setShowGiftPanel(false);
      triggerGiftAnimation(gift);
    };

    const handleSwitchTheme = (newType: RoomType) => {
      const config = THEME_CONFIGS[newType];
      const isDefaultLabel = Object.values(THEME_CONFIGS).some(c => c.label === activeVoiceRoom.label);
      const shouldUpdateLabel = !activeVoiceRoom.isCustom || isDefaultLabel;
      const updatedRoom: Room = {
        ...activeVoiceRoom,
        type: newType,
        icon: config.icon,
        color: config.color,
        bg: config.bg,
        desc: config.desc,
        label: shouldUpdateLabel ? config.label : activeVoiceRoom.label
      };
      onUpdateRoom(updatedRoom);
      setShowThemeSwitcher(false);
      showToast(`已切换至 ${config.label} 模式`);
      // Leaving prayer: tear down Gemini Live session.
      if (currentType === 'prayer' && newType !== 'prayer') disconnectFromGemini();
      // Entering prayer: auto-connect to AI pastor.
      if (currentType !== 'prayer' && newType === 'prayer') {
        connectToGemini();
      }
      if (currentType === 'preaching' && newType !== 'preaching') {
          setIsRecordingSermon(false);
      }
    };

    const toggleRecording = async () => {
        const recorder = sermonRecorderRef.current!;
        if (isRecordingSermon) {
            try {
                const captured = await recorder.stop();
                setLastRecording(captured);
                setIsRecordingSermon(false);
                setRecordingUploadState('idle');
                setShowShareRecordingModal(true);
            } catch (err) {
                console.warn('[sermon] stop failed:', err);
                showToast('录制结束失败');
                setIsRecordingSermon(false);
            }
        } else {
            try {
                await recorder.start();
                setIsRecordingSermon(true);
                showToast('开始录制讲道');
            } catch (err) {
                console.warn('[sermon] start failed:', err);
                showToast('无法访问麦克风，无法录制');
            }
        }
    };

    const handleShareRecording = async () => {
        if (!lastRecording) { setShowShareRecordingModal(false); return; }
        const me = participants.find(p => p.id === 'me');
        setRecordingUploadState('uploading');
        const result = await uploadRecording(lastRecording, activeVoiceRoom.id, me?.id ?? 'me');
        /* 双保险：服务层已经确认过响应里有 id，这里再挡一次 ——
           「已上传并分享」是对用户的承诺，没有拿到那条记录的 id 就不能说。 */
        if (!failed(result) && result.data?.id) {
            setRecordingUploadState('done');
            showToast('录音已上传并分享至校友圈');
        } else {
            /* 原来无论什么原因都说「未连接后端」—— 503 是服务器答了，401/403 更不是
               没连上；而网络断了 / 5xx / 响应读不出来时，录音**可能已经传上去并分享了**，
               说成没传是没有依据的断言（见 services/writeOutcome.ts）。
               不管哪种都把文件存到本机，别让录下来的东西丢掉。 */
            setRecordingUploadState('failed');
            const url = URL.createObjectURL(lastRecording.blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `sermon-${Date.now()}.${lastRecording.mimeType.includes('webm') ? 'webm' : 'm4a'}`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            const reason = failed(result) ? result.reason : 'server-error';
            showToast(didNotHappen(reason)
                ? `${failureMessage(reason, '上传录音')}录音没有上传，已下载到本机保存。`
                : `${failureMessage(reason, '上传录音')}是否已经上传并分享还不确定；录音已下载到本机保存，去校友圈看一眼再决定要不要重发。`);
        }
        setShowShareRecordingModal(false);
    };

    const handleStartEditDesc = () => {
        setTempDesc(activeVoiceRoom.desc);
        setIsEditingDesc(true);
    };

    const handleSaveDesc = () => {
        onUpdateRoom({ ...activeVoiceRoom, desc: tempDesc });
        setIsEditingDesc(false);
        showToast("房间标题已更新");
    };

    /**
     * 自动同步停下来时说什么。
     *
     * 措辞按「只说得准的那一句」：网络/服务不确定时**不断言服务端没收到** ——
     * 请求可能已经到了。只有服务端明确拒绝（403/409/400/429）才说得出原因。
     */
    const autoShareStopNote = (code?: string): string => {
      if (code === 'CONFLICT') return '另一位主持人刚刚也设置了房间位置，已停止同步我的位置，免得两个人互相顶掉。';
      if (code === 'FORBIDDEN') return '你现在没有设置房间阅读位置的权限，已停止同步我的位置。';
      if (code === 'RATE_LIMITED') return '位置更新太频繁，服务器这一次没有接受，已停止同步我的位置；过一会儿可以再打开。';
      if (code === 'INVALID') return '这个经文位置无效，已停止同步我的位置。';
      return '没能确认这次同步的结果，已停止同步我的位置；房间进度可能还停在上一次成功的位置。';
    };

    /**
     * 停掉自动同步并说明原因。开关回到关闭，界面不再说「正在同步」。
     *
     * **换一代**：还在飞的那次发布回来之后，不许再改任何开关 / 提示 / 排队项。
     */
    const stopAutoShare = (note: string | null) => {
      shareGenRef.current += 1;
      autoShareRef.current = false;
      pendingShareRef.current = null;
      if (shareTimerRef.current) { window.clearTimeout(shareTimerRef.current); shareTimerRef.current = 0; }
      setAutoShare(false);
      setAutoShareNote(note);
    };

    /**
     * 把排着的那个位置真的发出去。
     *
     * 守卫和别处一样：卸载 = 撤销写入权；开关关了就不发；换房 / 换人之后
     * 那个位置与现在这间房、这个人无关，一律丢掉（不是「发到新房间去」）。
     */
    const flushAutoShare = async () => {
      const pos = pendingShareRef.current;
      pendingShareRef.current = null;
      if (!pos) return;
      /* 发送前：这一项还属于当前这一代吗。 */
      if (!aliveRef.current || !autoShareRef.current) return;
      if (pos.gen !== shareGenRef.current) return;
      if (pos.roomId !== currentRoomIdRef.current) return;
      const owner = getScopedIdentity();
      lastShareAtRef.current = Date.now();
      const r = await reading.publish(pos.book, pos.chapter, pos.verse);
      /*
       * 发送后：同一套判据再验一遍，**代号是其中最要紧的那一条**。
       * 这段时间里可能换了房、换了人、关掉又打开 —— 那都是另一代的事，
       * 这次的结果（成功或失败）与它无关，一个字都不许改到它头上。
       */
      if (!aliveRef.current) return;
      if (pos.gen !== shareGenRef.current) return;
      if (!autoShareRef.current) return;
      if (pos.roomId !== currentRoomIdRef.current) return;
      if (getScopedIdentity() !== owner) return;          // 等待期间换了人
      if (r.ok) { setAutoShareNote(null); return; }
      stopAutoShare(autoShareStopNote(r.code));
    };

    /**
     * 我自己的位置变了，排一次同步。
     *
     * 只排最新那一个：连着翻三章不会发三次请求，而是合并成「最后停在哪」。
     * 跟随房间跳转（silent）不会走到这里 —— 那是**房间**带我走的，
     * 再把它发回去只会和别的主持人打架。
     */
    const queueAutoShare = (book: string, chapter: number, verse: number | null) => {
      if (!autoShareRef.current || !isBibleRoom) return;
      pendingShareRef.current = { gen: shareGenRef.current, roomId: activeVoiceRoom.id, book, chapter, verse };
      if (shareTimerRef.current) return;                  // 已经排着了，合并进去
      const wait = Math.max(0, AUTO_SHARE_MIN_INTERVAL_MS - (Date.now() - lastShareAtRef.current));
      shareTimerRef.current = window.setTimeout(() => {
        shareTimerRef.current = 0;
        void flushAutoShare();
      }, wait);
    };

    /** 主持人点开关。打开时立刻把当前位置发出去 —— 他打开它就是这个意思。 */
    const toggleAutoShare = () => {
      if (autoShareRef.current) { stopAutoShare(null); return; }
      /* 重新打开 = 新的一代：上一轮还在飞的那次发布回来后碰不到这一轮。
         同一间房关掉再打开也是新一代 —— 房间号比不出这件事。 */
      shareGenRef.current += 1;
      autoShareRef.current = true;
      setAutoShare(true);
      setAutoShareNote(null);
      const { book, chapter } = localBrowseRef.current;
      queueAutoShare(book, chapter, selectedVerse);
    };

    /* 换房间 / 换人：开关跟着本人本房，不跟着组件实例走。挂起的那一次也作废，
       已经发出去、还没回来的那一次也就此与界面无关（换代）。 */
    useEffect(() => {
      shareGenRef.current += 1;
      autoShareRef.current = false;
      pendingShareRef.current = null;
      if (shareTimerRef.current) { window.clearTimeout(shareTimerRef.current); shareTimerRef.current = 0; }
      setAutoShare(false);
      setAutoShareNote(null);
    }, [activeVoiceRoom.id, currentUserId]);

    /* 离开房间就不再替任何人发布位置；在飞的那一次回来也碰不到任何界面。 */
    useEffect(() => () => {
      shareGenRef.current += 1;
      autoShareRef.current = false;
      if (shareTimerRef.current) { window.clearTimeout(shareTimerRef.current); shareTimerRef.current = 0; }
      pendingShareRef.current = null;
    }, []);

    /**
     * 加载并显示某章。
     *
     * `silent` 用于「跟随房间进度」自动跳转：跟随时不该刷 toast，
     * 更不该在讲道室把经文重新播报进聊天。
     *
     * **这个函数只改本地阅读器，永远不写服务器。**
     * 发布房间位置是另一条显式路径（publishReading）。
     */
    const handleSelectScripture = async (
      book: string,
      chapter: number,
      silent = false,
      /** 这次要落到第几节（房间发布的位置 / 恢复我上次读到的那一节）。没有就是整章。 */
      verse: number | null = null,
    ): Promise<ApplyResult> => {
      /* 发起这次翻页的上下文。下面可能要 await 取经文，回来之后这三样都可能变了。 */
      const owner = getScopedIdentity();
      const roomId = activeVoiceRoom.id;
      const reqId = ++readingReqRef.current;
      /**
       * 这次请求还算不算数。
       *
       * 三个条件缺一不可，**UI 应用和落盘都要过这一关** ——
       * 只拦住「别写进别人的桶」是不够的：屏幕被一个旧请求拽走，
       * 和把位置存错人一样是错的。
       */
      const stillCurrent = () =>
        aliveRef.current
        && readingReqRef.current === reqId
        && currentRoomIdRef.current === roomId
        && getScopedIdentity() === owner;

      setShowBibleSelector(false);
      const local = INITIAL_BIBLE_DATA.find(b => b.book === book && b.chapter === chapter);
      let scriptureContent: string[] = [];
      if (local) {
        scriptureContent = local.content;
        /* 内置章是同步拿到的。上一次请求可能还挂在网络上、转圈还亮着 ——
           这次既然立刻就能显示，就把那个转圈收掉，否则正文被它挡着。 */
        setIsFetchingScripture(false);
      } else {
        setIsFetchingScripture(true);
        showToast(`正在获取 ${book} 第${chapter}章...`);
        try {
           scriptureContent = await loadScripture(book, chapter);
        } catch (e) {
           /* 旧请求失败了就闷声退场：用户早翻到别处了，不该再弹一句「获取失败」，
              更不该把转圈关掉 —— 那个转圈现在归新请求管。 */
           if (!stillCurrent()) return { applied: false, book, chapter };
           showToast("获取失败，请重试");
           setIsFetchingScripture(false);
           return { applied: false, book, chapter };
        }
        /* 回来晚了：丢掉这份结果。屏幕上是用户更新的选择 / 房间的新位置。 */
        if (!stillCurrent()) return { applied: false, book, chapter };
        setIsFetchingScripture(false);
      }
      if (!stillCurrent()) return { applied: false, book, chapter };
      const newChapterData: BibleChapter = { book, chapter, content: scriptureContent };
      setCurrentBibleChapter(newChapterData);
      // 记录「我自己主动翻到了哪里」。这只是本地状态，绝不写服务器——
      // 普通成员浏览别处不该把整个房间拖走。
      localBrowseRef.current = { book, chapter };
      /*
       * 落盘我自己的位置（OPEN_ISSUES #4）。
       *
       * 只记 `silent === false` 那一次 —— 也就是我自己点出来的。
       * 跟随房间跳转走的是 silent 分支：那是**房间**的位置，服务器已经存着，
       * 下次进来跟随会再带我过去；把它写成「我的位置」，等于用主持人的进度
       * 悄悄盖掉我自己读到哪。
       *
       * owner 在函数最开头就取了：上面 await 过网络，这段时间足够换一个人登录。
       */
      /* 换章就不该再停在上一章的某一节 —— **跟随房间那条（silent）也一样**。
         原来只在 `!silent && owner` 里清，于是跟随换章 / 没有身份时，
         上一章的节会跟到新章，主持人一发布就是错的节（实测见
         tests/components/VoiceRoom/personalReadingPosition.test.tsx）。

         `verse` 是这次**明确要去的那一节**（房间发布的位置 / 回到房间进度）；
         没给就还是清空。这一句在 `stillCurrent()` 之后，所以过期的请求
         既改不了屏幕，也套不上节。 */
      setSelectedVerse(verse);
      /* 高亮还不够：整章二十几行，那一节可能在屏幕外。请求把它带到眼前。
         只有这条路（房间跟随 / 恢复）会请求滚动，用户自己点的那一下不滚。 */
      if (verse !== null) pendingScrollVerseRef.current = verse;
      if (!silent && isBibleRoom && owner) {
        setReadingSaveFailed(!writePersonalReadingPosition(activeVoiceRoom.id, { book, chapter }, owner));
      }
      if (silent) return { applied: true, book, chapter };
      /* 「同步我的位置」开着时，我自己翻到哪，房间就到哪（节流 + 只发最新）。
         关着的话这一句什么都不做 —— 翻页不广播的原契约不变。 */
      queueAutoShare(book, chapter, verse);
      if (isPreachingRoom) {
         setRoomChats(prev => [...prev, {
            id: `sys-${Date.now()}`,
            user: '系统',
            text: `讲员分享了经文：${book} 第${chapter}章`,
            type: 'system'
         }]);
         setRoomChats(prev => [...prev, {
            id: `v-${Date.now()}`,
            user: '我',
            userAvatar: me?.avatar,
            text: scriptureContent.join('\n'),
            type: 'verse'
         }]);
         showToast('经文已分享到聊天室');
      } else {
         showToast(`已切换至 ${book} 第${chapter}章`);
      }
      return { applied: true, book, chapter };
    };

    // 让 useSharedReading 的 onFollow 能调到上面的加载函数
    useEffect(() => { applyScriptureRef.current = handleSelectScripture; });

    /**
     * 进房时把我自己上次读到的地方带回来（OPEN_ISSUES #4）。
     *
     * ## 为什么要等 reading.status
     *
     * 房间共同位置是异步问出来的。不等就恢复，会和跟随跳转抢同一个阅读器，
     * 谁后返回谁赢 —— 那是个竞态，不是行为。所以：
     *
     * ```
     * status === 'loading'                还没问出来，等着，先不动
     * 有共同位置 且 我在跟随               房间赢，这次不恢复我的位置
     * 其余（没共同位置 / 没跟随 / 问不到）  恢复我自己的
     * ```
     *
     * 「问不到」也恢复：那时候房间位置根本是未知的，不会有人来带我走，
     * 更不该因此把我扔回创世记 1。
     *
     * 恢复走 silent 分支：不刷 toast、不发布、不写服务器。
     */
    /* 换房间 / 换身份：先把选中的节清掉，再走下面的恢复 ——
       否则乙进来看到的是甲选的那一节。 */
    useEffect(() => {
      setSelectedVerse(null);
    }, [activeVoiceRoom.id, currentUserId]);

    useEffect(() => {
      if (!isBibleRoom) return;
      const restoreKey = `${activeVoiceRoom.id}::${currentUserId ?? ''}`;
      if (restoredForRef.current === restoreKey) return;
      if (reading.status === 'loading') return;
      restoredForRef.current = restoreKey;
      if (reading.position && reading.following) return;
      const saved = readPersonalReadingPosition(activeVoiceRoom.id);
      if (!saved) return;
      /* 取经文要等网络。回来之前可能换了人、换了房、用户自己翻到别处，
         或者干脆取失败 —— 这几种情况下**这次恢复一律不算数**，
         尤其不能把上一个账号存的节套到新账号 / 新房间 / 别的章上。 */
      let cancelled = false;
      const restoreOwner = getScopedIdentity();
      const restoreRoom = activeVoiceRoom.id;
      void applyScriptureRef.current?.(saved.book, saved.chapter, true).then(r => {
        if (cancelled) return;                                   // effect 已经重来了
        if (!r?.applied) return;                                 // 加载失败 / 被更新的请求顶掉
        if (r.book !== saved.book || r.chapter !== saved.chapter) return;
        if (currentRoomIdRef.current !== restoreRoom) return;    // 换房了
        if (getScopedIdentity() !== restoreOwner) return;        // 换人了
        /* 存过第几节就把那一节也选回来 —— 只恢复「我自己的」那一份，
           不碰房间共同位置（applyScripture 走的是 silent 分支）。
           选中还不算「回到原处」：屏幕也得停在那一行，否则存的是第 16 节，
           回来看到的还是章首。滚动请求跟着这几道守卫一起发，晚到的那份到不了这里。 */
        if (saved.verse) pendingScrollVerseRef.current = saved.verse;
        setSelectedVerse(saved.verse ?? null);
      });
      return () => { cancelled = true; };
    }, [isBibleRoom, activeVoiceRoom.id, currentUserId, reading.status, reading.position, reading.following]);

    /**
     * 把请求过的那一节滚到眼前。
     *
     * 分两步是有原因的：请求滚动的时候（跟随 / 恢复）正文可能还在网络上，
     * 那一行根本还没进 DOM。所以先记下想去第几节，等这一帧渲染完再滚。
     *
     * 三道闸：
     *   还在取经文        等下一帧，别对着上一章的行滚
     *   选中的节已经变了   说明有更新的一次选择/跟随顶掉了它，这次作废
     *   这一章没有这一行   （章比节号短）不滚，也不再等——请求就此了结
     */
    useEffect(() => {
      const want = pendingScrollVerseRef.current;
      if (want === null) return;
      if (isFetchingScripture) return;
      pendingScrollVerseRef.current = null;
      if (selectedVerse !== want) return;
      verseNodesRef.current.get(want)?.scrollIntoView?.({ block: 'center' });
    });

    /**
     * 点某一节：本地选中 + 记进我自己的位置（不发布给房间）。
     * 再点同一节就取消选中，位置回到整章。
     */
    const selectVerse = (verse: number) => {
      const owner = getScopedIdentity();
      const next = selectedVerse === verse ? null : verse;
      setSelectedVerse(next);
      if (!isBibleRoom || !owner) return;
      const { book, chapter } = localBrowseRef.current;
      setReadingSaveFailed(!writePersonalReadingPosition(
        activeVoiceRoom.id,
        next === null ? { book, chapter } : { book, chapter, verse: next },
        owner,
      ));
      /* 开着共享时，选中哪一节房间就跟到哪一节；关着时选节仍然只是我自己的事。 */
      queueAutoShare(book, chapter, next);
    };

    /**
     * 主持人显式发布房间共同阅读位置。
     * **只有点击才会触发**——翻页、搜索、跟随都不会调用它。
     */
    const publishReading = async () => {
      const { book, chapter } = localBrowseRef.current;
      const verse = selectedVerse;            // 选了哪一节就带哪一节，没选就是整章
      setPublishingReading(true);
      const r = await reading.publish(book, chapter, verse);
      setPublishingReading(false);
      if (r.ok) {
        showToast(verse ? `已带领大家读 ${book} ${chapter}:${verse}` : `已带领大家读 ${book} 第${chapter}章`);
        return;
      }
      // 失败绝不显示「已同步」
      if (r.code === 'CONFLICT') showToast('另一位主持人刚刚更新了位置，已为你刷新');
      else if (r.code === 'FORBIDDEN') showToast('只有房间主持人可以设置共同阅读位置');
      else if (r.code === 'INVALID') showToast('这个经文位置无效');
      else if (r.code === 'RATE_LIMITED') showToast('位置更新太频繁，这一次没有被接受，过一会儿再试');
      else showToast('同步失败，房间阅读进度未改变');
    };

    const handleUserClick = (participant: Participant) => {
        if (participant.id === 'me' || participant.id === 'pastor') return;
        if (!canManage) return;
        setSelectedParticipant(participant);
        setShowUserManageModal(true);
    };

    const handleManageAction = (action: 'mute' | 'kick' | 'role' | 'stage') => {
        if (!selectedParticipant) return;
        setParticipants(prev => prev.map(p => {
            if (p.id !== selectedParticipant.id) return p;
            if (action === 'mute') {
                const newMuteState = !p.isMutedByHost;
                showToast(newMuteState ? `已禁言 ${p.name}` : `已解除 ${p.name} 禁言`);
                return { ...p, isMutedByHost: newMuteState, isSpeaking: false };
            }
            if (action === 'role') {
                const newRole = p.role === 'admin' ? 'member' : 'admin';
                showToast(p.role === 'admin' ? `已取消 ${p.name} 管理员` : `已设 ${p.name} 为管理员`);
                return { ...p, role: newRole };
            }
            if (action === 'stage') {
                const newRole = p.role === 'speaker' ? 'listener' : 'speaker';
                showToast(p.role === 'speaker' ? `已将 ${p.name} 移至观众席` : `已邀请 ${p.name} 上麦`);
                return { ...p, role: newRole };
            }
            return p;
        }));
        if (action === 'kick') {
            setParticipants(prev => prev.filter(p => p.id !== selectedParticipant.id));
            showToast(`已将 ${selectedParticipant.name} 踢出房间`);
        }
        setShowUserManageModal(false);
        setSelectedParticipant(null);
    };

    const handleSaveAnnouncement = () => {
        onUpdateRoom({ ...activeVoiceRoom, announcement: announcementDraft });
        setIsEditingAnnouncement(false);
        showToast("公告已更新");
    };

    const handleShareConfirm = (type: 'feed' | 'chat', comment: string, selectedIds: string[]) => {
        if (type === 'chat') {
            if (selectedIds.length === 0) {
                showToast("请至少选择一个会话");
                return;
            }
            {
                /* 走 services/chatMessages.ts，跟 ChatView 读的是**同一个按身份
                   分的桶**。原来这里直接写全局键 `amas_chat_messages`，不看身份 ——
                   换个人登录就看得见上一个人的聊天记录（实测复现过）。

                   措辞上：写进本机存储只是「你自己再打开那个会话时看得到」，
                   这一版的会话没有传输层，对方收不到。 */
                const saved = appendToChats(currentUserId, selectedIds, {
                    id: `share-${Date.now()}`,
                    isMe: true,
                    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                    status: 'sent',
                    type: 'room-invite',
                    content: comment || `邀请加入：${activeVoiceRoom.label}`,
                    meta: { roomId: activeVoiceRoom.id, label: activeVoiceRoom.label, type: activeVoiceRoom.type },
                });
                showToast(saved.persisted
                    ? `已放入 ${selectedIds.length} 个会话（仅本机，未发送给对方）`
                    : '没能放进会话：本机存储写不进去');
            }
        } else {
            onShareToFeed(activeVoiceRoom, comment);
        }
        setShowShareModal(false);
        setShowRoomInfo(false);
    };

    /* 房间密码。这里原本是「改本地 state → 弹一句『房间密码已设置』」，
       中间**从来没有调过 registerRoom** —— 服务端那份记录（进房时
       handleConfirmPassword 要查的 /api/rooms/validate 用的就是它）压根没动过。
       roomService 顶上的注释写的是「创建房间时调用，房间设置里改密码时再调一次」，
       第二次一直没兑现。

       没配后端（VITE_API_BASE_URL 为空）时本地生效就是设计本身，那不叫失败；
       配了后端却没推上去就必须说出来，不能拿「已设置」盖过去。

       措辞上不说「私密房间已开启」之类的话：docs/VOICE_ROOMS_INVENTORY.md §3.4
       写明进房校验在 not-registered / network 时会回落到客户端明文比对，
       所以这个能力**不对外宣称私密**，只如实说服务端那份同步上没上去。 */
    const handleSavePassword = async (newPass: string) => {
        const next: Room = { ...activeVoiceRoom, password: newPass ? newPass : undefined };
        onUpdateRoom(next);
        setShowPasswordSettings(false);
        if (!isBackendConfigured()) {
            showToast(newPass ? "房间密码已设置（本机生效）" : "房间密码已取消（本机生效）");
            return;
        }
        const synced = await registerRoom({
            roomId: next.id,
            hostId: next.hostId ?? 'me',
            password: next.password,
        });
        if (synced) {
            showToast(newPass ? "房间密码已设置" : "房间密码已取消");
        } else {
            showToast(newPass
                ? "密码已在本机生效，但没能同步到服务器（服务端仍是原来的设置）"
                : "密码已在本机取消，但没能同步到服务器（服务端仍是原来的设置）");
        }
    };

    const RoomGuideModal = () => {
        const [dontShowAgain, setDontShowAgain] = useState(false);
        const handleClose = () => {
            if (dontShowAgain) {
                try { localStorage.setItem(`amas_hide_guide_${currentType}`, 'true'); } catch {}
            }
            setShowGuide(false);
        };
        return (
            <div className="absolute inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in">
            <div className="bg-white w-full max-sm rounded-3xl p-6 animate-scale-in relative shadow-2xl">
                <button onClick={handleClose} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"><X size={20}/></button>
                <div className="flex flex-col items-center mb-6">
                    <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 ${THEME_CONFIGS[currentType].bg} ${THEME_CONFIGS[currentType].color} bg-opacity-30`}>
                        {React.createElement(THEME_CONFIGS[currentType].icon, { size: 32 })}
                    </div>
                    <h3 className="text-xl font-bold text-slate-900">{THEME_CONFIGS[currentType].label}房间指南</h3>
                    <p className="text-sm text-slate-500 text-center mt-2 px-4">{THEME_CONFIGS[currentType].desc}</p>
                </div>
                <div className="space-y-4 mb-6">
                    {THEME_CONFIGS[currentType].guide.map((tip, i) => (
                        <div key={i} className="flex items-start bg-slate-50 p-3 rounded-xl border border-slate-100">
                        <div className="bg-blue-600 text-white w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold mr-3 shrink-0 mt-0.5">{i+1}</div>
                        <p className="text-sm text-slate-700 leading-relaxed">{tip}</p>
                        </div>
                    ))}
                </div>
                <div className="flex items-center justify-center mb-4 cursor-pointer" onClick={() => setDontShowAgain(!dontShowAgain)}>
                    <div className={`w-5 h-5 rounded border mr-2 flex items-center justify-center transition-colors ${dontShowAgain ? 'bg-blue-600 border-blue-600' : 'border-slate-300 bg-white'}`}>
                        {dontShowAgain && <Check size={14} className="text-white" strokeWidth={3} />}
                    </div>
                    <span className="text-xs text-slate-500 select-none">不再自动弹出此指南</span>
                </div>
                <button
                    onClick={handleClose}
                    className="w-full py-3.5 bg-slate-900 text-white rounded-xl font-bold shadow-lg hover:bg-slate-800 transition"
                >
                    我明白了
                </button>
            </div>
            </div>
        );
    };

    const UserManageModal = () => {
        if (!selectedParticipant) return null;
        const isTargetMuted = selectedParticipant.isMutedByHost;
        const isTargetAdmin = selectedParticipant.role === 'admin';
        const isTargetSpeaker = selectedParticipant.role === 'speaker' || selectedParticipant.role === 'host';
        return (
            <div className="absolute inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-end animate-fade-in" onClick={() => setShowUserManageModal(false)}>
                <div className="bg-[#12121e] w-full rounded-t-3xl p-6 animate-slide-up border-t border-white/10" onClick={e => e.stopPropagation()}>
                    <div className="flex flex-col items-center mb-6">
                        <div className="relative group cursor-pointer" onClick={() => {
                            setShowUserManageModal(false);
                            setViewingUserProfileInRoom({
                                id: selectedParticipant.id,
                                name: selectedParticipant.name,
                                avatar: selectedParticipant.avatar,
                                role: selectedParticipant.role
                            });
                        }}>
                            <img src={selectedParticipant.avatar} className="w-16 h-16 rounded-xl border-2 border-white/20 mb-3 transition-transform group-hover:scale-105" />
                        </div>
                        <h3 className="text-white font-bold text-lg">{selectedParticipant.name}</h3>
                        <p className="text-slate-400 text-[10px] uppercase font-bold tracking-widest">{selectedParticipant.role.toUpperCase()}</p>
                    </div>
                    <div className="grid grid-cols-4 gap-3 px-2">
                        <button onClick={() => handleManageAction('mute')} className="flex flex-col items-center gap-2">
                            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${isTargetMuted ? 'bg-rose-500 text-white' : 'bg-slate-800 text-slate-400'}`}>
                                {isTargetMuted ? <MicOff size={22} /> : <Mic size={22} />}
                            </div>
                            <span className="text-[10px] font-bold text-slate-400">禁言</span>
                        </button>
                        <button onClick={() => handleManageAction('stage')} className="flex flex-col items-center gap-2">
                            <div className="w-12 h-12 rounded-2xl bg-slate-800 text-slate-400 flex items-center justify-center">
                                {isTargetSpeaker ? <UserMinus size={22} /> : <UserPlus size={22} />}
                            </div>
                            <span className="text-[10px] font-bold text-slate-400">{isTargetSpeaker ? '下麦' : '上麦'}</span>
                        </button>
                        <button onClick={() => handleManageAction('role')} className="flex flex-col items-center gap-2">
                            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${isTargetAdmin ? 'bg-amber-500 text-white' : 'bg-slate-800 text-slate-400'}`}>
                                <Shield size={22} />
                            </div>
                            <span className="text-[10px] font-bold text-slate-400">设管</span>
                        </button>
                        <button onClick={() => handleManageAction('kick')} className="flex flex-col items-center gap-2">
                            <div className="w-12 h-12 rounded-2xl bg-slate-800 text-rose-400 flex items-center justify-center">
                                <LogOut size={22} />
                            </div>
                            <span className="text-[10px] font-bold text-rose-500">踢出</span>
                        </button>
                    </div>
                    <button onClick={() => setShowUserManageModal(false)} className="w-full mt-8 py-3.5 bg-slate-800/80 rounded-xl text-white font-bold text-sm hover:bg-slate-800 transition">
                        取消
                    </button>
                </div>
            </div>
        );
    };

    const ParticipantsListModal = () => {
        const [searchTerm, setSearchTerm] = useState("");
        const filtered = roster.filter(p => p.name.toLowerCase().includes(searchTerm.toLowerCase()));

        return (
            <div className={`fixed inset-0 z-[120] ${MODAL_WIDTH} flex flex-col animate-slide-up h-[100dvh]`}
                 style={{ background: V.pageBg, color: V.text }}>
                {/* Header - 移除英文标注 */}
                <div className="px-5 pt-safe-top pb-4 flex items-center justify-between shrink-0">
                    <div className="flex items-center">
                        <div className="w-9 h-9 flex items-center justify-center mr-3" style={{ color: V.accent }}>
                            <Users size={26} />
                        </div>
                        <div>
                            <h3 className="font-black text-lg leading-none tracking-tight" style={{ color: V.text }}>房间成员</h3>
                        </div>
                    </div>
                    <button
                        onClick={() => setShowParticipantsList(false)}
                        className="p-1.5 rounded-full transition-all active:scale-90"
                        style={{ background: V.itemHover, color: V.subText }}
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Search Bar - 翻译占位符 */}
                <div className="px-5 mb-4 shrink-0">
                    <div className="rounded-xl flex items-center px-3.5 h-10 transition-all"
                         style={{ background: V.inputBg, border: `1px solid ${V.divider}` }}>
                        <Search size={16} className="mr-2.5" style={{ color: V.subText }} />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="搜寻成员姓名..."
                            className="bg-transparent border-none outline-none text-xs w-full font-bold"
                            style={{ color: V.text }}
                        />
                    </div>
                </div>

                {/* Participant List - 移除英文，显示学位 */}
                <div className="flex-1 overflow-y-auto px-5 pb-safe-area scrollbar-hide">
                    <div className="space-y-2 pb-10">
                        {filtered.map(p => {
                            let roleName = "听众";
                            let badgeColor = "bg-[#3b82f6]/10 text-[#3b82f6] border border-[#3b82f6]/20";
                            let icon = <Users size={10} className="mr-1" />;

                            if (p.role === 'host') {
                                roleName = "房主";
                                badgeColor = "bg-[#f59e0b]/10 text-[#f59e0b] border border-[#f59e0b]/20";
                                icon = <Crown size={10} className="mr-1" fill="currentColor" />;
                            } else if (p.role === 'admin' || p.role === 'speaker') {
                                roleName = "房管";
                                badgeColor = "bg-[#a855f7]/10 text-[#a855f7] border border-[#a855f7]/20";
                                icon = <Shield size={10} className="mr-1" fill="currentColor" />;
                            }

                            return (
                                <div
                                    key={p.id}
                                    onClick={() => {
                                        setShowParticipantsList(false);
                                        setViewingUserProfileInRoom({
                                            id: p.id,
                                            name: p.name,
                                            avatar: p.avatar,
                                            role: p.role
                                        });
                                    }}
                                    className="rounded-2xl p-2.5 flex items-center justify-between group transition-all cursor-pointer"
                                    style={{ background: V.sheetBg, border: `1px solid ${V.divider}` }}
                                >
                                    <div className="flex items-center flex-1 min-w-0">
                                        <div className="relative shrink-0">
                                            <div className={`p-[1.5px] rounded-squircle transition-all ${p.isSpeaking ? 'bg-gradient-to-tr from-emerald-400 to-blue-400' : 'bg-transparent'}`}>
                                                <img src={p.avatar} className="w-10 h-10 rounded-squircle object-cover bg-[#0a0a14] border border-white/[0.05]" />
                                            </div>
                                            {p.isSpeaking && (
                                                <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-[#10b981] rounded-full border-2 border-[#1a1a2e] animate-pulse"></div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0 ml-3.5">
                                            <div className="flex items-center space-x-1.5 mb-0.5">
                                                <span className="font-bold text-[14px] truncate tracking-tight" style={{ color: V.text }}>{p.id === 'me' ? '我' : p.name}</span>
                                                <div className={`flex items-center px-1.5 py-0.5 rounded-md text-[8px] font-black tracking-wider ${badgeColor}`}>
                                                    {icon}
                                                    {roleName}
                                                </div>
                                            </div>
                                            {/* 显示学位信息，取代英文 Stage Member */}
                                            <p className="text-[8px] font-black uppercase tracking-[0.12em]" style={{ color: V.accent }}>{p.degree || '校友'}</p>
                                        </div>
                                    </div>
                                    <div className="pl-2 pr-1">
                                        <ChevronRight size={16} className="transition-colors" style={{ color: V.subText }} />
                                    </div>
                                </div>
                            );
                        })}
                        {filtered.length === 0 && (
                            <div className="py-20 text-center flex flex-col items-center justify-center text-slate-700">
                                <Search size={36} className="mb-3 opacity-20" />
                                <p className="text-xs font-bold uppercase tracking-widest">未找到相关成员</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    const ThemeSwitcherModal = () => (
      <div className="absolute inset-0 z-[65] bg-black/80 backdrop-blur-sm flex items-end animate-fade-in">
         <div className="bg-slate-900 w-full rounded-t-3xl p-6 animate-slide-up border-t border-white/10">
            <div className="flex justify-between items-center mb-6">
                <h3 className="text-white font-bold flex items-center"><Palette className="mr-2" size={18}/> 切换房间主题</h3>
                <button onClick={() => setShowThemeSwitcher(false)} className="p-2 bg-white/10 rounded-full text-white"><X size={20}/></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
               {(Object.keys(THEME_CONFIGS) as RoomType[]).map((key) => {
                  const cfg = THEME_CONFIGS[key];
                  const isActive = currentType === key;
                  return (
                    <button
                      key={key}
                      onClick={() => handleSwitchTheme(key)}
                      className={`p-4 rounded-xl border flex flex-col items-center justify-center transition-all ${isActive ? 'bg-blue-600/20 border-blue-500' : 'bg-white/5 border-white/10 hover:bg-white/10'}`}
                    >
                       <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 ${isActive ? 'bg-blue-500 text-white' : 'bg-slate-800 text-slate-400'}`}>
                          <cfg.icon size={20} />
                       </div>
                       <span className={`text-sm font-bold ${isActive ? 'text-white' : 'text-slate-400'}`}>{cfg.label}</span>
                       <span className="text-[10px] text-slate-500 mt-1">{isActive ? '当前模式' : '点击切换'}</span>
                    </button>
                  );
               })}
            </div>
         </div>
      </div>
    );

    const PlaylistModal = () => (
      <div className="absolute inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end animate-fade-in" onClick={() => setShowPlaylist(false)}>
        <div className="bg-slate-900 w-full rounded-t-3xl p-6 animate-slide-up border-t border-white/10 max-h-[70vh] flex flex-col" onClick={e => e.stopPropagation()}>
          <div className="flex justify-between items-center mb-6 shrink-0">
            <h3 className="text-white font-bold flex items-center"><ListMusic className="mr-2" size={18}/> 推荐诗歌</h3>
            <button onClick={() => setShowPlaylist(false)} className="p-2 bg-white/10 rounded-full text-white"><X size={20}/></button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar">
            {/* 只是一份清单。没有播放按钮，因为点了也不会有声音。 */}
            {PRAISE_SONGS.map((song) => (
              <div key={song.id} className="flex items-center p-4 rounded-xl border bg-white/5 border-white/10">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center mr-4 shrink-0 bg-slate-800 text-slate-400">
                  <Music size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-sm font-bold truncate text-white">{song.title}</h4>
                  <p className="text-xs text-slate-400">{song.artist}</p>
                </div>
              </div>
            ))}
            <p className="text-[11px] text-slate-500 leading-relaxed pt-3 px-1">
              这里目前只是一份推荐清单。App 内播放需要先取得诗歌的版权授权，
              在那之前不提供播放功能，也不显示播放状态。
            </p>
          </div>
        </div>
      </div>
    );

    const InviteModal = () => (
      <div className="absolute inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end animate-fade-in" onClick={() => setShowInvite(false)}>
        <div className="bg-slate-900 w-full rounded-t-3xl p-6 animate-slide-up border-t border-white/10 max-h-[70vh] flex flex-col" onClick={e => e.stopPropagation()}>
          <div className="flex justify-between items-center mb-6 shrink-0">
            <h3 className="text-white font-bold flex items-center"><UserPlus2 className="mr-2" size={18}/> 邀请好友</h3>
            <button onClick={() => setShowInvite(false)} className="p-2 bg-white/10 rounded-full text-white"><X size={20}/></button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar">
            {contacts.map((contact) => (
              <div key={contact.id} className="flex items-center p-3 rounded-xl bg-white/5 border border-white/5">
                <img src={contact.avatar} className="w-10 h-10 rounded-squircle mr-3 object-cover border border-white/10" />
                <div className="flex-1">
                  <div className="text-sm font-bold text-white">{contact.name}</div>
                  <div className="text-[10px] text-slate-400 uppercase">{contact.role}</div>
                </div>
                <button
                  onClick={() => { showToast(`已发送邀请给 ${contact.name}`); }}
                  className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold shadow-sm"
                >
                  邀请
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );

    const BibleReaderModal = () => (
      <div className="absolute inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end animate-fade-in" onClick={() => setShowBibleSelector(false)}>
        <div className="bg-slate-900 w-full rounded-t-3xl p-6 animate-slide-up border-t border-white/10 max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
          <div className="flex justify-between items-center mb-6 shrink-0">
            <div className="flex items-center">
              {bibleSelectionStep === 'chapters' && (
                <button onClick={() => setBibleSelectionStep('books')} className="p-1 -ml-1 mr-2 text-slate-400 hover:text-white"><ChevronLeft size={24}/></button>
              )}
              <h3 className="text-white font-bold flex items-center">
                <BookOpen className="mr-2" size={18}/>
                {bibleSelectionStep === 'books' ? '选择经卷' : `选择章节: ${selectedBook?.name}`}
              </h3>
            </div>
            <button onClick={() => setShowBibleSelector(false)} className="p-2 bg-white/10 rounded-full text-white"><X size={20}/></button>
          </div>

          {bibleSelectionStep === 'books' ? (
            <>
              <div className="flex bg-white/5 p-1 rounded-xl mb-4 shrink-0">
                <button
                  onClick={() => setBibleTab('OT')}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${bibleTab === 'OT' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
                >
                  旧约
                </button>
                <button
                  onClick={() => setBibleTab('NT')}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${bibleTab === 'NT' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
                >
                  新约
                </button>
              </div>
              <div className="flex-1 overflow-y-auto grid grid-cols-3 gap-2 custom-scrollbar pr-1">
                {(bibleTab === 'OT' ? BIBLE_STRUCTURE.OT : BIBLE_STRUCTURE.NT).map((book) => (
                  <button
                    key={book.name}
                    onClick={() => { setSelectedBook(book); setBibleSelectionStep('chapters'); }}
                    className="p-3 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 transition text-center"
                  >
                    <span className="text-xs text-white font-medium">{book.name}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto grid grid-cols-5 gap-2 custom-scrollbar pr-1">
              {Array.from({ length: selectedBook?.chapters || 0 }).map((_, i) => (
                <button
                  key={i}
                  onClick={() => handleSelectScripture(selectedBook!.name, i + 1)}
                  className="aspect-square rounded-xl bg-white/5 border border-white/10 hover:bg-blue-600/50 hover:border-blue-500 transition flex items-center justify-center"
                >
                  <span className="text-sm text-white font-bold">{i + 1}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );

    const ShareRecordingModal = () => (
      <div className="absolute inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in" onClick={() => setShowShareRecordingModal(false)}>
        <div className="bg-white w-full max-sm rounded-3xl p-6 animate-scale-in relative shadow-2xl text-slate-900" onClick={e => e.stopPropagation()}>
          <button onClick={() => setShowShareRecordingModal(false)} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"><X size={20}/></button>
          <div className="flex flex-col items-center mb-6">
            <div className="w-16 h-16 bg-purple-100 text-purple-600 rounded-full flex items-center justify-center mb-4 border border-purple-50">
              <CheckCircle size={32} />
            </div>
            <h3 className="text-xl font-bold">{t('voiceRoom.recording.complete')}</h3>
            <p className="text-xs text-slate-500 mt-1">{t('voiceRoom.recording.savedToLibrary')}</p>
          </div>
          <div className="bg-slate-50 p-4 rounded-2xl mb-6 border border-slate-100">
             <div className="flex items-center mb-3">
                <div className="w-10 h-10 bg-white rounded-lg flex items-center justify-center mr-3 shadow-sm border border-slate-100 text-purple-600"><Mic2 size={20}/></div>
                <div>
                   <h4 className="font-bold text-sm">{t('voiceRoom.recording.defaultTitle')} - {new Date().toLocaleDateString()}</h4>
                   <p className="text-[10px] text-slate-400">
                     {lastRecording
                       ? `时长: ${formatDuration(lastRecording.durationMs)} | ${formatSize(lastRecording.sizeBytes)}`
                       : '时长: 00:00 | 0 KB'}
                   </p>
                </div>
             </div>
          </div>
          <div className="space-y-3">
            <button
              onClick={handleShareRecording}
              disabled={recordingUploadState === 'uploading' || !lastRecording}
              className="w-full py-3 bg-blue-900 text-white rounded-xl font-bold shadow-md hover:bg-blue-800 transition flex items-center justify-center disabled:opacity-60"
            >
              <Share2 size={18} className="mr-2"/>
              {recordingUploadState === 'uploading' ? t('voiceRoom.recording.uploading') : t('voiceRoom.recording.shareToCommunity')}
            </button>
            <button
              onClick={() => setShowShareRecordingModal(false)}
              className="w-full py-3 bg-slate-100 text-slate-600 rounded-xl font-bold text-sm hover:bg-slate-200 transition"
            >
              {t('voiceRoom.recording.saveOnly')}
            </button>
          </div>
        </div>
      </div>
    );

    // 舞台头像来自真实在线成员。不足十人时就是不足十人，不补占位。
    const leftParticipants = roster.slice(0, 5);
    const rightParticipants = roster.slice(5, 10);

    if (isRoomMinimized) {
        return createPortal(
            <div
                className={`fixed z-[9999] ${!pillPos ? 'animate-slide-up' : ''}`}
                style={{
                    left: pillPos ? pillPos.x : undefined,
                    top: pillPos ? pillPos.y : undefined,
                    bottom: pillPos ? undefined : '6rem',
                    right: pillPos ? undefined : '1rem',
                    touchAction: 'none'
                }}
                onPointerDown={handlePillPointersDown}
            >
                <div
                    className="bg-slate-900/90 backdrop-blur-md text-white rounded-full px-3 py-1.5 shadow-2xl flex items-center border border-white/10 cursor-move select-none"
                    onClick={() => {
                        if (!isDraggingPill.current) setIsRoomMinimized(false);
                    }}
                >
                    <div className="flex items-center space-x-1.5 mr-2 cursor-pointer">
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                        {React.createElement(THEME_CONFIGS[currentType].icon, { size: 12, className: 'shrink-0' })}
                        <span className="text-[10px] font-black tracking-tight max-w-[80px] truncate">{activeVoiceRoom.label}</span>
                    </div>
                    <div className="h-3 w-px bg-white/20 mx-1"></div>
                    <button
                        onClick={(e) => { e.stopPropagation(); toggleMic(); }}
                        className="p-1.5 hover:bg-white/10 rounded-full transition-colors"
                        onPointerDown={(e) => e.stopPropagation()}
                    >
                        {isMicOn ? <Mic size={14} /> : <MicOff size={14} className="text-slate-400"/>}
                    </button>
                    <div className="h-3 w-px bg-white/20 mx-1"></div>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            disconnectFromGemini();
                            // 最小化气泡上的挂断＝显式退出，同样要解除 membership
                            void presence.leave();
                            if (isHost) onEndRoom();
                            else setActiveVoiceRoom(null);
                        }}
                        className="p-1.5 bg-rose-500 rounded-full text-white hover:bg-rose-600 transition-colors shadow-sm ml-1"
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={isHost ? t('voiceRoom.pill.endRoom') : t('voiceRoom.pill.leaveRoom')}
                    >
                        <PhoneOff size={14} />
                    </button>
                </div>
            </div>,
            document.body
        );
    }

    // max-w-md mx-auto：与 App 其余全屏视图一致。此前缺这一条，桌面宽度下
    // 整个房间被拉成 1200px+，卡片横摊、比例全垮（设计稿是手机竖屏）。
    const containerClass = `fixed inset-0 z-[9999] max-w-md mx-auto ${bgGradient} animate-fade-in flex flex-col ${isPrayerRoom ? '' : 'text-white'} h-[100dvh]`;

    const overlayContent = (
      <div className={containerClass}>
        {showGuide && <RoomGuideModal />}
        {showPlaylist && <PlaylistModal />}
        {showThemeSwitcher && <ThemeSwitcherModal />}
        {showInvite && <InviteModal />}
        {showUserManageModal && <UserManageModal />}
        {showParticipantsList && <ParticipantsListModal />}
        {showBibleSelector && <BibleReaderModal />}
        {showShareRecordingModal && <ShareRecordingModal />}
        {showShareModal && (
            <ShareRoomModal
                onClose={() => setShowShareModal(false)}
                activeVoiceRoom={activeVoiceRoom}
                conversations={conversations}
                onConfirm={handleShareConfirm}
            />
        )}
        {showPasswordSettings && (
            <PasswordSettingsModal
                onClose={() => setShowPasswordSettings(false)}
                onSave={handleSavePassword}
                initialPassword={activeVoiceRoom.password}
            />
        )}

        {viewingUserProfileInRoom && (
            <UserProfileModal
                user={viewingUserProfileInRoom}
                onClose={() => setViewingUserProfileInRoom(null)}
                onChat={(id) => {
                    setViewingUserProfileInRoom(null);
                    onChat?.(id);
                }}
                onViewFeed={handleRoomViewFeed}
            />
        )}

        <GiftAnimationLayer activeEffects={activeGiftEffects} />

        {/* Top Room Header —— 祷告室由 PrayerRoomPanel 的 hero 接管（含最小化/设置），此处隐藏 */}
        {!isPrayerRoom && <>
        {/* pt-safe-top clears the status bar / Dynamic Island; the inner row
            holds the actual controls with extra breathing room below it so
            nothing crowds the island. */}
        <div className="relative pt-safe-top z-20 shrink-0">
        <div className="relative h-12 mt-2 flex justify-between items-center px-4">
          <button onClick={() => setIsRoomMinimized(true)} aria-label={t('voiceRoom.header.minimize')} className="p-2 -ml-2 rounded-full hover:bg-white/10 transition z-20">
            <Minimize2 size={20} className="text-white/80" />
          </button>

          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center pointer-events-none max-w-[55%]">
            <h2 className="font-bold text-xs tracking-wider text-white flex items-center justify-center truncate">
              {activeVoiceRoom.label}
              {activeVoiceRoom.password && <Lock size={10} className="ml-1 text-white/60 shrink-0" />}
            </h2>
          </div>

          <div className="flex items-center space-x-2 z-20">
            {/* Avatars Summary Component
                祷告室隐藏：新版式已有完整的「在线成员」卡（含真实 presence），
                两处同时显示会给出互相矛盾的人数。 */}
            {!isPrayerRoom && <button
                onClick={() => setShowParticipantsList(true)}
                className="flex items-center bg-black/20 backdrop-blur-md rounded-full pl-1 pr-3 py-1 border border-white/10 hover:bg-black/30 transition-all active:scale-95"
            >
                <div className="flex -space-x-2 mr-2">
                    {roster.slice(0, 3).map(p => (
                        <img key={p.id} src={p.avatar} className="w-6 h-6 rounded-full border border-white/20 object-cover" alt={p.name} />
                    ))}
                </div>
                <span className="text-[10px] font-black text-white">{presence.onlineCount}</span>
            </button>}

            <button onClick={() => setShowRoomInfo(true)} aria-label={t('voiceRoom.header.settings')} className="p-2 -mr-2 rounded-full hover:bg-white/10 transition">
               <MoreHorizontal size={20} className="text-white/80" />
            </button>
          </div>
        </div>
        </div>
        </>}

        <div className="flex-1 relative w-full overflow-hidden flex flex-col">
            {isPrayerRoom ? (
                /* 祷告室走独立的重新设计版式（P0–P2）；其余四种房间保持原样。
                   下方 isBibleRoom 分支里残留的 isPrayerRoom 三元判断已恒为 false，
                   属读经室专用路径，不再服务祷告室。 */
                <PrayerRoomPanel
                    roomId={activeVoiceRoom.id}
                    meId={me?.id ?? 'me'}
                    meName={me?.name ?? '我'}
                    meAvatar={me?.avatar ?? ''}
                    fontSize={fontSize}
                    showToast={showToast}
                    onViewParticipants={() => setShowParticipantsList(true)}
                    onViewProfile={handleUserClick}
                    onBack={() => setIsRoomMinimized(true)}
                    onOpenInfo={() => setShowRoomInfo(true)}
                />
            ) : isBibleRoom ? (
                <div className="flex-1 flex flex-col pt-0 overflow-y-auto scrollbar-hide px-4">
                    {/* Header Slogan Box */}
                    <div className="flex flex-col items-center mt-1 mb-2 px-8">
                        <div className="border border-dashed border-white/30 rounded-xl py-3 px-6 text-center w-full bg-white/5 backdrop-blur-sm shadow-inner">
                            <p className="text-sm font-medium text-white/90 text-shadow-sm leading-relaxed">
                                每日共读圣经，在话语中得着喂养。
                            </p>
                        </div>
                    </div>

                    {/* P1-1 真实在线成员。每一项都对应后端 room_presence 的一行记录。 */}
                    <div className="mb-3">
                        <RoomMembers presence={presence} meId={authUser?.id} />
                    </div>

                    {/* P1-2 共享阅读位置。房间进度与我自己的位置同时可见。 */}
                    <div className="mb-3">
                        <SharedReadingBar
                            reading={reading}
                            localBook={currentBibleChapter.book}
                            localChapter={currentBibleChapter.chapter}
                            localVerse={selectedVerse}
                            publishing={publishingReading}
                            onGoToRoom={() => {
                                const p = reading.position;
                                /* 房间发的是「约翰福音 3:16」，回去就得回到第 16 节，
                                   不是只回到第 3 章。 */
                                if (p) void handleSelectScripture(p.book, p.chapter, true, p.verse ?? null);
                            }}
                            onPublish={() => { void publishReading(); }}
                            autoShare={autoShare}
                            autoShareNote={autoShareNote}
                            onToggleAutoShare={toggleAutoShare}
                        />
                    </div>

                    <div className="flex flex-row items-stretch justify-between flex-1">
                        {/* Left Avatars */}
                        <div className="flex flex-col space-y-4 pt-1 w-16">
                            {leftParticipants.map(p => (
                                <div key={p.id} onClick={() => handleUserClick(p)} className="flex flex-col items-center relative cursor-pointer group">
                                    <div className={`relative w-12 h-12 p-[2px] rounded-squircle ${p.isSpeaking ? (isPrayerRoom ? 'bg-gradient-to-tr from-rose-400 to-purple-400' : 'bg-gradient-to-tr from-blue-400 to-emerald-400') : 'bg-white/10'}`}>
                                        <img src={p.avatar} className={`w-full h-full object-cover border-2 border-[#1a1a2e] rounded-squircle ${p.isMutedByHost ? 'grayscale opacity-50' : ''}`} />

                                        {/* Corner Badges */}
                                        {p.role === 'host' && (
                                            <div className="absolute -top-1 -right-1 bg-amber-500 rounded-full p-0.5 border border-[#1a1a2e] shadow-sm z-10">
                                                <Crown size={8} className="text-white" fill="currentColor" />
                                            </div>
                                        )}
                                        {p.role === 'admin' && (
                                            <div className="absolute -top-1 -right-1 bg-purple-500 rounded-full p-0.5 border border-[#1a1a2e] shadow-sm z-10">
                                                <Shield size={8} className="text-white" fill="currentColor" />
                                            </div>
                                        )}
                                        {p.isMutedByHost && (
                                            <div className="absolute -bottom-1 -right-1 bg-[#1a1a2e] rounded-full p-0.5 border border-white/20 z-10">
                                                <MicOff size={8} className="text-rose-500" />
                                            </div>
                                        )}
                                    </div>
                                    <span className="text-[9px] text-white/70 font-bold mt-1 text-shadow-sm truncate w-full text-center">{p.name}</span>
                                </div>
                            ))}
                        </div>

                        {/* Middle Content */}
                        <div className="flex-1 px-3 flex flex-col justify-start pt-1">
                             {/*
                               这里曾经是 `{isPrayerRoom ? <深色祷告墙> : <读经内容>}`。
                               但整段位于 isBibleRoom 分支内部，isPrayerRoom 恒为 false——
                               那面深色祷告墙从祷告室改版之后就再没被渲染过。
                               连同它的 prayerWallContent 状态与 localStorage 持久化一并删除。
                             */}
                                <div className="flex flex-col w-full h-full animate-fade-in-up">
                                    <div className="bg-[#12121e]/80 border border-white/10 rounded-2xl p-1 flex items-center justify-between shadow-2xl mb-2 backdrop-blur-md">
                                        <button
                                            onClick={() => setShowBibleSelector(true)}
                                            className="flex items-center space-x-1.5 bg-white/5 px-2.5 py-1 rounded-xl hover:bg-white/10 transition text-blue-200"
                                        >
                                            <span className="text-[11px] font-black">{currentBibleChapter.book} {currentBibleChapter.chapter}</span>
                                            <ChevronDown size={12} strokeWidth={3} />
                                        </button>

                                        <div className="flex items-center bg-black/30 rounded-xl px-2 py-0.5">
                                            <button onClick={() => setFontSize(Math.max(12, fontSize - 2))} className="p-1 hover:text-blue-300 transition-colors"><Minus size={12} /></button>
                                            <span className="text-[11px] font-bold text-slate-400 w-5 text-center">{fontSize}</span>
                                            <button onClick={() => setFontSize(Math.min(32, fontSize + 2))} className="p-1 hover:text-blue-300 transition-colors"><PlusIcon size={12} /></button>
                                        </div>

                                        <button className="p-1.5 text-slate-400 hover:text-blue-300 transition-colors">
                                            <Users size={16} />
                                        </button>
                                    </div>

                                    {/* 存不进去就说一句，别谎称保存成功；下一次存成了自己消失。
                                        只是一行小字，不弹窗、不挡阅读。 */}
                                    {readingSaveFailed && (
                                        <p role="status" className="text-[10px] text-amber-300/80 px-1 mb-1 leading-relaxed">
                                            阅读位置没能保存在这台设备上，下次进来可能回到开头。
                                        </p>
                                    )}

                                    <div className="flex-1 bg-[#1a1a2e]/60 border border-white/5 rounded-3xl p-5 shadow-2xl backdrop-blur-md overflow-y-auto scrollbar-hide max-h-[440px]">
                                        <div className="space-y-4">
                                            {isFetchingScripture ? (
                                                <div className="flex flex-col items-center justify-center py-10 text-blue-200/50">
                                                    <Loader2 size={28} className="animate-spin mb-2"/>
                                                    <span className="text-[10px] font-bold uppercase tracking-widest">正在获取经文...</span>
                                                </div>
                                            ) : currentBibleChapter.content.map((verse, idx) => {
                                                const num = Number(verse.match(/^\d+/)?.[0] ?? idx + 1);
                                                const picked = selectedVerse === num;
                                                return (
                                                  /* 整行可点：选中 = 记住我读到这一节（主持人还可以按这一节带读）。
                                                     用 button 而不是带 onClick 的 <p> —— 键盘与读屏要进得来。 */
                                                  <button
                                                    key={idx}
                                                    type="button"
                                                    ref={el => {
                                                      if (el) verseNodesRef.current.set(num, el);
                                                      else verseNodesRef.current.delete(num);
                                                    }}
                                                    onClick={() => selectVerse(num)}
                                                    aria-pressed={picked}
                                                    /* 不设 aria-label —— 那会把正文顶掉，读屏只念得到「第 N 节」。
                                                       节号用 aria-hidden 藏起来另行朗读，正文本身就是可访问名称。 */
                                                    className={`w-full text-left font-serif rounded-xl px-2 py-1 transition-colors ${picked ? 'bg-blue-500/15 text-white' : 'text-white/80 hover:bg-white/5'}`}
                                                    style={{ fontSize: `${fontSize}px`, lineHeight: '1.6' }}
                                                  >
                                                    <span aria-hidden="true" className="text-[0.7em] text-blue-400 align-top mr-1.5 font-sans font-black opacity-80">{num}</span>
                                                    <span className="sr-only">{`第 ${num} 节：`}</span>
                                                    {verse.replace(/^\d+\s?/, '')}
                                                  </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                        </div>

                        {/* Right Avatars */}
                        <div className="flex flex-col space-y-4 pt-1 w-16">
                            {rightParticipants.map(p => (
                                <div key={p.id} onClick={() => handleUserClick(p)} className="flex flex-col items-center relative cursor-pointer group">
                                    <div className="relative w-12 h-12 p-[2px] bg-white/10 rounded-squircle transition-transform group-hover:scale-105">
                                        <img src={p.avatar} className={`w-full h-full object-cover border-2 border-[#1a1a2e] rounded-squircle ${p.isMutedByHost ? 'grayscale opacity-50' : ''}`} />

                                        {/* Corner Badges */}
                                        {p.role === 'host' && (
                                            <div className="absolute -top-1 -right-1 bg-amber-500 rounded-full p-0.5 border border-[#1a1a2e] shadow-sm z-10">
                                                <Crown size={8} className="text-white" fill="currentColor" />
                                            </div>
                                        )}
                                        {p.role === 'admin' && (
                                            <div className="absolute -top-1 -right-1 bg-purple-500 rounded-full p-0.5 border border-[#1a1a2e] shadow-sm z-10">
                                                <Shield size={8} className="text-white" fill="currentColor" />
                                            </div>
                                        )}
                                        {p.isMutedByHost && (
                                            <div className="absolute -bottom-1 -right-1 bg-[#1a1a2e] rounded-full p-0.5 border border-white/20 z-10">
                                                <MicOff size={8} className="text-rose-500" />
                                            </div>
                                        )}
                                    </div>
                                    <span className="text-[9px] text-white/70 font-bold mt-1 text-shadow-sm truncate w-full text-center">{p.name}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="shrink-0 z-10 relative p-6 pb-2 max-h-[55vh] overflow-y-auto scrollbar-hide">
                    {/* P1-1 真实在线成员。每一项都对应后端 room_presence 的一行记录。 */}
                    <div className="mb-4">
                        <RoomMembers presence={presence} meId={authUser?.id} />
                    </div>

                    <div className="text-center mb-6 mt-2 relative">
                    {isEditingDesc ? (
                        <div className="bg-black/40 p-4 rounded-xl border border-white/20 animate-fade-in backdrop-blur-md">
                            <textarea
                                value={tempDesc}
                                onChange={(e) => setTempDesc(e.target.value)}
                                className="w-full bg-transparent text-white font-serif text-lg text-center border-b border-white/30 focus:border-white outline-none resize-none mb-3 placeholder-white/50"
                                rows={2}
                                maxLength={50}
                                autoFocus
                            />
                            <div className="flex justify-center space-x-3">
                                <button onClick={() => setIsEditingDesc(false)} className="px-3 py-1.5 text-xs text-white/80 hover:text-white">取消</button>
                                <button onClick={handleSaveDesc} className="px-4 py-1.5 bg-blue-600 hover:bg-blue-50 text-white text-xs font-bold rounded-lg shadow-md transition-all">保存</button>
                            </div>
                        </div>
                    ) : (
                        <div className={`relative group inline-block max-w-full ${isHost ? 'cursor-pointer' : ''}`} onClick={() => isHost && handleStartEditDesc()}>
                            <div className={`border-2 ${isHost ? 'border-dashed border-white/10 hover:border-white/30' : 'border-transparent'} rounded-xl p-2 transition-all`}>
                                <h1 className="text-lg font-serif font-bold text-white mb-1 text-shadow-lg opacity-90 leading-relaxed">{activeVoiceRoom.label}</h1>
                                <div className="flex justify-center mt-1 space-x-2">
                                    {activeVoiceRoom.password && <span className="bg-black/20 backdrop-blur-sm px-2 py-0.5 rounded text-[10px] text-white/80 border border-white/10 flex items-center"><Lock size={10} className="mr-1"/> 私密</span>}
                                </div>
                            </div>
                            {isHost && <div className="absolute -top-1 -right-1 bg-blue-600 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-sm scale-75"><Edit2 size={12} /></div>}
                        </div>
                    )}
                    </div>

                    <div className="mb-4 animate-fade-in">
                        <div className="grid grid-cols-3 gap-4 justify-items-center">
                            {roster.filter(p => p.role === 'host' || p.role === 'admin' || p.role === 'speaker').map(p => (
                            <div key={p.id} onClick={() => handleUserClick(p)} className="flex flex-col items-center group cursor-pointer relative w-20">
                                <div className="relative mb-2 w-16 h-16">
                                    {p.isSpeaking && (<><span className={`absolute inset-0 rounded-squircle border-[3px] ${isPrayerRoom ? 'border-rose-400/50' : (isPreachingRoom ? 'border-purple-400/50' : 'border-blue-400/50')} animate-ping`}></span><span className={`absolute -inset-2 rounded-squircle border ${isPrayerRoom ? 'border-rose-400/20' : (isPreachingRoom ? 'border-purple-400/20' : 'border-blue-400/20')} animate-pulse`}></span></>)}
                                    <div className={`w-full h-full p-[3px] transition-all relative overflow-hidden rounded-squircle ${p.isSpeaking ? (isPrayerRoom ? 'bg-gradient-to-tr from-rose-400 to-purple-400' : (isPreachingRoom ? 'bg-gradient-to-tr from-purple-400 to-indigo-400' : 'bg-gradient-to-tr from-blue-400 to-emerald-400')) : (p.role === 'host' ? 'bg-gradient-to-tr from-amber-300 via-amber-500 to-orange-600' : (p.role === 'admin' ? 'bg-gradient-to-tr from-purple-400 via-purple-500 to-indigo-600' : 'bg-white/10'))}`}>
                                        <img src={p.avatar} alt={p.name} className={`w-full h-full rounded-squircle object-cover border-2 border-slate-900 ${p.isMutedByHost ? 'grayscale opacity-50' : ''}`} />
                                    </div>

                                    {/* Corner Badges */}
                                    {p.role === 'host' && (
                                        <div className="absolute -top-1 -right-1 bg-amber-500 rounded-full p-1 border border-slate-900 shadow-sm z-10">
                                            <Crown size={8} className="text-white" fill="currentColor" />
                                        </div>
                                    )}
                                    {p.role === 'admin' && (
                                        <div className="absolute -top-1 -right-1 bg-purple-500 rounded-full p-1 border border-slate-900 shadow-sm z-10">
                                            <Shield size={8} className="text-white" fill="currentColor" />
                                        </div>
                                    )}

                                    {/*
                                      这里曾经给每个头像挂一个麦克风角标（说话 / 静音）。
                                      实时语音尚未接入，isSpeaking 恒为 false，它只能永远显示
                                      「静音」——一个恒定的、没有依据的状态标记。已移除。
                                    */}
                                </div>
                                <span className="text-xs font-bold text-white truncate w-full text-center text-shadow-sm">{p.name}</span>
                            </div>
                            ))}
                        </div>
                    </div>

                    {isPreachingRoom && (
                    <div className="mb-6 animate-fade-in flex flex-col gap-3">
                        {/* 讲道大纲面板抽成了独立组件：它只跟本机存储打交道，
                            不碰麦克风也不碰传输通道，所以能在组件级单独验证
                            （tests/components/VoiceRoom/sermonNotesPanel.test.tsx）。
                            抽的是同一段 JSX 与同一段逻辑，行为没有改动。 */}
                        <SermonNotesPanel
                            roomId={activeVoiceRoom.id}
                            isHost={isHost}
                            fontSize={fontSize}
                            onFontSizeChange={setFontSize}
                        />
                    </div>
                    )}

                    {/*
                      这里曾经是一条「正在播放」音乐条：跳动的均衡器动画、歌名、
                      可以按的暂停键。全都是假的——项目里没有任何音频播放代码
                      （搜不到 <audio>、new Audio()），PRAISE_SONGS 也只是三条
                      没有音频文件的元数据。用户看到「正在播放」，实际一片安静。

                      在拿到真实音频（以及相应的版权授权）之前，这里只提供一份
                      诚实的推荐诗歌清单，不显示任何播放状态。
                    */}
                    {isPraiseRoom && (
                    <div className="mx-2 mb-4 bg-white/10 backdrop-blur-md rounded-xl p-3 flex items-center border border-white/10 shadow-lg cursor-pointer hover:bg-white/15 transition" onClick={() => setShowPlaylist(true)}>
                        <div className="w-12 h-12 bg-white/10 rounded-lg flex items-center justify-center mr-3 shrink-0">
                            <ListMusic size={22} className="text-amber-200"/>
                        </div>
                        <div className="flex-1 min-w-0 mr-2">
                            <h3 className="text-sm font-bold text-white truncate">推荐诗歌</h3>
                            <p className="text-[10px] text-amber-200/80">共 {PRAISE_SONGS.length} 首 · 点击查看</p>
                        </div>
                        <ChevronRight size={18} className="text-white/40 shrink-0" />
                    </div>
                    )}

                    <div className="grid grid-cols-5 gap-y-4 gap-x-2 px-1">
                    {roster.filter(p => p.role === 'listener').map(p => (
                        <div key={p.id} className="flex flex-col items-center cursor-pointer" onClick={() => handleUserClick(p)}>
                            <div className="w-9 h-9 bg-white/5 p-[1px] mb-1 border border-white/5 relative rounded-squircle">
                                <img src={p.avatar} alt={p.name} className={`w-full h-full rounded-squircle object-cover transition-opacity ${p.isMutedByHost ? 'grayscale opacity-40' : 'opacity-80 hover:opacity-100'}`} />

                                {p.isMutedByHost && (
                                    <div className="absolute -bottom-1 -right-1 bg-slate-900/90 rounded-full p-0.5 border border-white/10 shadow-sm z-10">
                                        <MicOff size={8} className="text-rose-500/80" />
                                    </div>
                                )}
                                {p.role === 'host' && (
                                    <div className="absolute -top-1 -right-1 bg-amber-500/90 rounded-full p-0.5 border border-white/10 shadow-sm z-10">
                                        <Crown size={8} className="text-white" fill="currentColor" />
                                    </div>
                                )}
                                {p.role === 'admin' && (
                                    <div className="absolute -top-1 -right-1 bg-purple-500/90 rounded-full p-0.5 border border-white/10 shadow-sm z-10">
                                        <Shield size={8} className="text-white" fill="currentColor" />
                                    </div>
                                )}
                            </div>
                            <span className="text-[9px] text-slate-400 truncate w-full text-center">{p.name}</span>
                        </div>
                    ))}
                    </div>
                </div>
            )}

          <div className={`${isPrayerRoom ? 'h-0 shrink-0' : isBibleRoom ? 'h-32 shrink-0' : 'flex-1'} min-h-0 relative w-full flex flex-col z-20 transition-all`}>
             <div
                ref={chatContainerRef}
                className="flex-1 overflow-y-auto px-4 pb-1 scrollbar-hide max-w-[85%] mx-auto w-full"
                style={{ maskImage: 'linear-gradient(to bottom, transparent 0%, black 20%)' }}
             >
                <div className="space-y-1 flex flex-col justify-end min-h-full pb-1">
                    {roomChats.map(msg => {
                      const isMe = msg.user === '我';
                      if (msg.type === 'system') return (
                          <div key={msg.id} className="w-full flex justify-center my-0.5"><div className="bg-white/5 backdrop-blur-sm rounded-full px-2 py-0.5 text-[8px] text-white/50 border border-white/5">{msg.text}</div></div>
                      );
                      return (
                        <div key={msg.id} className={`flex w-full ${isMe ? 'justify-end' : 'justify-start'} animate-fade-in-up`}>
                           <div className={`flex max-w-[90%] gap-1 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                              <div className="shrink-0 flex flex-col justify-end"><div className="w-4 h-4 rounded-squircle overflow-hidden border border-white/5 shadow-sm bg-black/10"><img src={msg.userAvatar || initialAvatar(msg.user, msg.user)} alt={msg.user} className="w-full h-full object-cover opacity-80" /></div></div>
                              <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                                 {msg.type === 'gift' ? (
                                    <div className="rounded-lg py-0.5 px-1.5 bg-gradient-to-r from-amber-600/20 to-orange-600/20 backdrop-blur-sm border border-amber-500/10 shadow-sm flex items-center text-[13px] text-white">
                                       <span className="font-bold mr-1 text-amber-50/80">{msg.user}</span>
                                       <span className="font-bold text-amber-200/80">{msg.giftData?.name}</span>
                                       <span className="text-xs ml-0.5">{msg.giftData?.icon}</span>
                                    </div>
                                 ) : (
                                    <div className={`px-2 py-1 rounded-lg text-[13px] backdrop-blur-md shadow-sm border leading-snug whitespace-pre-wrap ${isMe ? 'bg-blue-600/20 border-blue-400/5 rounded-br-none text-white/80' : (msg.type === 'verse' ? 'bg-emerald-900/20 border-emerald-500/10 rounded-bl-none text-white/80' : (msg.type === 'hymn' ? 'bg-amber-900/20 border-emerald-500/10 rounded-bl-none text-white/80' : 'bg-white/5 border-white/5 rounded-bl-none text-white/70'))}`}>
                                       <span className="drop-shadow-sm">{msg.text}</span>
                                    </div>
                                 )}
                              </div>
                           </div>
                        </div>
                      );
                    })}
                </div>
             </div>
          </div>

        {!isPrayerRoom && <div className="bg-transparent border-none p-2 pb-[calc(env(safe-area-inset-bottom)+8px)] shrink-0 z-50 relative transition-all">
           {showMenu && (
             <div className="absolute bottom-full left-4 mb-2 w-48 bg-[#1a1a2e] backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl overflow-hidden animate-scale-in origin-bottom-left z-50">
                {isHost && (<button onClick={() => { setShowMenu(false); setShowThemeSwitcher(true); }} className="w-full text-left px-5 py-4 hover:bg-white/5 flex items-center text-sm text-blue-300 border-b border-white/5"><Palette size={18} className="mr-3"/> 切换主题</button>)}
                {/* 房间密码设置。PasswordSettingsModal 与 handleSavePassword 都是完整实现
                    （后端 scrypt 哈希 + timingSafeEqual 校验，README 里作为已完成能力列出），
                    但 showPasswordSettings 全仓没有任何一处被置为 true —— 弹窗挂在一个
                    永远为 false 的 state 上，房主根本打不开它。与「切换主题」同为房主操作，
                    放在同一个菜单里、同样只对房主显示。 */}
                {isHost && (<button onClick={() => { setShowMenu(false); setShowPasswordSettings(true); }} className="w-full text-left px-5 py-4 hover:bg-white/5 flex items-center text-sm text-amber-300 border-b border-white/5"><Lock size={18} className="mr-3"/> {activeVoiceRoom.password ? '修改房间密码' : '设置房间密码'}</button>)}
                {isOnStage && (<button onClick={handleLeaveStage} className="w-full text-left px-5 py-4 hover:bg-white/5 flex items-center text-sm text-rose-400"><LogOut size={18} className="mr-3"/> 下麦</button>)}
                <button onClick={() => setShowInvite(true)} className="w-full text-left px-5 py-4 hover:bg-white/5 flex items-center text-sm text-white"><UserPlus2 size={18} className="mr-3 text-blue-400"/> 邀请好友</button>
             </div>
           )}

           {showGiftPanel && (
             <div className="absolute bottom-full left-0 right-0 mb-0 bg-[#12121e] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl animate-slide-up z-50 p-6">
                <div className="flex justify-between items-center mb-6"><h3 className="text-white font-bold text-sm">送出祝福</h3><button onClick={() => setShowGiftPanel(false)} className="text-slate-400 hover:text-white"><ChevronDown size={24}/></button></div>
                <div className="grid grid-cols-5 gap-3">{GIFT_ITEMS.map(gift => (<button key={gift.id} onClick={() => handleSendGift(gift)} className="flex flex-col items-center p-2 rounded-2xl hover:bg-white/5 transition"><div className="text-3xl mb-2 transform hover:scale-110 transition">{gift.icon}</div><span className="text-[10px] text-white font-medium">{gift.name}</span></button>))}</div>
             </div>
           )}

           {showResponsePanel && (
             <div className="absolute bottom-full right-4 mb-4 bg-[#1a1a2e] backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl animate-scale-in z-[60] p-4 w-72 origin-bottom-right">
                <div className="flex justify-between items-center mb-4"><h3 className="text-xs font-bold text-white/90 flex items-center"><MessageCircle size={16} className="mr-2 text-purple-400"/> 快速回应</h3><button onClick={() => setShowResponsePanel(false)} className="text-slate-400 hover:text-white"><X size={18}/></button></div>
                <div className="grid grid-cols-2 gap-3">{(isPrayerRoom ? PRAYER_RESPONSES : QUICK_RESPONSES).map((item, idx) => (<button key={idx} onClick={() => handleQuickResponse(item)} className="flex items-center justify-start px-4 py-3 rounded-2xl bg-white/5 hover:bg-white/10 transition active:scale-95 border border-white/5 group"><span className="text-xl mr-3 group-hover:scale-110 transition-transform">{item.icon}</span><span className="text-[12px] font-bold text-white">{item.text}</span></button>))}</div>
             </div>
           )}

           <div className="flex items-center space-x-1.5 max-w-full px-1">
              <button onClick={() => setShowMenu(!showMenu)} className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-transform ${isPrayerRoom ? 'bg-[#F1F3F7] text-[#5A6472]' : 'bg-[#1a1a2e] text-white border border-white/10 hover:bg-[#252542]'}`}><Plus size={18} /></button>

              {isPrayerRoom ? <div className="flex-1" /> : <div className="flex-1 bg-[#1a1a2e]/80 backdrop-blur-md rounded-full px-2.5 h-9 flex items-center border border-white/10 focus-within:border-white/20 transition-all">
                <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendChat()}
                    placeholder="输入消息..."
                    className="bg-transparent border-none outline-none text-[12px] text-white placeholder-white/20 flex-1 min-w-0"
                />
                {chatInput.trim() && (
                    <button onClick={handleSendChat} className="ml-1 text-blue-400 animate-scale-in">
                        <Send size={14} />
                    </button>
                )}
              </div>}

              <div className="flex items-center space-x-1 shrink-0">
                {isOnStage ? (
                  <button onClick={toggleMic} aria-label={isMicOn ? t('voiceRoom.mic.turnOff') : t('voiceRoom.mic.turnOn')} aria-pressed={isMicOn} className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${isMicOn ? 'bg-[#3E6BC4] shadow-[0_0_15px_rgba(62,107,196,0.35)]' : (isPrayerRoom ? 'bg-[#F1F3F7] text-[#8A93A3]' : 'bg-[#1a1a2e] border border-white/10 text-slate-400')}`}>
                      {isMicOn ? <Mic size={16} className="text-white" /> : <MicOff size={16} />}
                  </button>
                ) : (
                  <button onClick={handleRaiseHand} aria-label={t('voiceRoom.mic.raiseHand')} className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 ${isPrayerRoom ? 'bg-[#F1F3F7] text-[#8A93A3]' : 'bg-[#1a1a2e] border border-white/10 text-slate-400'}`}>
                      <Hand size={16} />
                  </button>
                )}

                <button onClick={() => setShowGiftPanel(!showGiftPanel)} aria-label="送出礼物" className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-transform ${isPrayerRoom ? 'bg-[#FCF6EA] text-[#C99A45]' : 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-lg'}`}>
                  <Gift size={16} />
                </button>

                <button onClick={() => { if(isPreachingRoom || isPrayerRoom) { setShowResponsePanel(!showResponsePanel); } else { triggerReaction(); } }} aria-label={isPreachingRoom || isPrayerRoom ? '快速回应' : '送出爱心'} className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${isPrayerRoom ? (showResponsePanel ? 'bg-[#3E6BC4] text-white' : 'bg-[#E4ECFB] text-[#4A72C4]') : (isPreachingRoom ? (showResponsePanel ? 'bg-purple-600 text-white' : 'bg-[#1a1a2e] text-purple-400 border border-purple-50/20') : 'bg-[#1a1a2e] text-rose-500 border border-rose-500/20')}`}>
                    {isPreachingRoom || isPrayerRoom ? <MessageSquare size={16} /> : <Heart size={16} fill="currentColor"/>}
                </button>
              </div>
           </div>
        </div>}
        </div>

        {showRoomInfo && (
           <div className="absolute inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in" onClick={() => setShowRoomInfo(false)}>
              <div className="bg-white w-full max-sm rounded-2xl p-6 relative text-slate-900" onClick={e => e.stopPropagation()}>
                 <div className="flex items-center justify-center mb-4"><div className={`w-16 h-16 rounded-squircle flex items-center justify-center ${activeVoiceRoom.bg.replace('bg-','bg-opacity-20 ')} ${activeVoiceRoom.color}`}>{activeVoiceRoom.icon && <activeVoiceRoom.icon size={32} />}</div></div>
                 <h3 className="text-lg font-bold text-center mb-2">{activeVoiceRoom.label}</h3>
                 <div className="flex justify-center mb-4">
                    <span className="bg-slate-100 px-3 py-1 rounded-lg text-[10px] text-slate-500 border border-slate-200 uppercase tracking-widest font-bold">ID: {activeVoiceRoom.id.toUpperCase().slice(-4)}</span>
                 </div>
                 <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 mb-4"><div className="flex justify-between items-center mb-1"><h4 className="text-xs font-bold text-slate-500 uppercase">公告</h4>{isHost && (<button onClick={() => { setIsEditingAnnouncement(true); setAnnouncementDraft(activeVoiceRoom.announcement || ""); }} className="text-blue-600 text-[10px] font-bold hover:text-blue-800 transition-colors">编辑</button>)}</div>{isEditingAnnouncement && isHost ? (<div className="flex flex-col gap-2"><textarea value={announcementDraft} onChange={(e) => setAnnouncementDraft(e.target.value)} className="w-full h-24 bg-white border border-blue-200 rounded-lg p-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none" placeholder="输入公告内容..." /><div className="flex justify-end gap-2"><button onClick={() => setIsEditingAnnouncement(false)} className="text-xs text-slate-500 px-2 py-1">取消</button><button onClick={handleSaveAnnouncement} className="text-xs bg-blue-600 text-white px-3 py-1 rounded">保存</button></div></div>) : (<p className="text-sm text-slate-700 leading-relaxed min-h-[40px] whitespace-pre-wrap">{activeVoiceRoom.announcement || '暂无公告'}</p>)}</div>
                 <div className="space-y-2">
                    <button onClick={() => { setShowGuide(true); setShowRoomInfo(false); }} className="w-full py-3 bg-blue-50 text-blue-600 font-bold rounded-xl hover:bg-blue-100 text-sm flex items-center justify-center transition-all active:scale-[0.98]">
                        <HelpCircle size={16} className="mr-2"/> 房间指南
                    </button>
                    <button onClick={() => setShowShareModal(true)} className="w-full py-3 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 text-sm flex items-center justify-center transition-all active:scale-[0.98]"><Share2 size={16} className="mr-2"/> 分享房间</button>
                    {isHost ? (<button onClick={() => { disconnectFromGemini(); void presence.leave(); setShowRoomInfo(false); onEndRoom(); }} className="w-full py-3 bg-rose-500 text-white font-bold rounded-xl hover:bg-rose-600 shadow-md text-sm flex items-center justify-center mt-2 transition-all active:scale-[0.98]"><PhoneOff size={16} className="mr-2"/> 结束房间</button>) : (<button onClick={() => { disconnectFromGemini(); void presence.leave(); setActiveVoiceRoom(null); setShowRoomInfo(false);}} className="w-full py-3 bg-rose-50 text-rose-600 font-bold rounded-xl hover:bg-rose-100 text-sm flex items-center justify-center transition-all active:scale-[0.98]"><PhoneOff size={16} className="mr-2"/> 退出房间</button>)}
                 </div>
                 <button onClick={setShowRoomInfo.bind(null, false)} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"><X size={20} /></button>
              </div>
           </div>
        )}
      </div>
    );
    return createPortal(overlayContent, document.body);
};

export default React.memo(VoiceRoomOverlay);
