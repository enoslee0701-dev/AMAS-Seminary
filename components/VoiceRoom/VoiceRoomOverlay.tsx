import React, { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown, ChevronRight, Headphones, ListMusic, Loader2, Lock, Mic, MicOff,
  Minimize2, Minus, MoreHorizontal, PhoneOff, Plus as PlusIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import PrayerRoomPanel from './PrayerRoomPanel';
import RoomMembers from './RoomMembers';
import SharedReadingBar from './SharedReadingBar';
import SermonNotesPanel from './SermonNotesPanel';
import FellowshipShareWall from './FellowshipShareWall';
import { useRoomPresence } from './useRoomPresence';
import { useRoomVoice, type RoomVoice } from './useRoomVoice';
import { usePrayerRoomRealtime } from './usePrayerRoomRealtime';
import { useRoomStage } from './stage/useRoomStage';
import { useRoomLive, type RoomLive } from './live/useRoomLive';
import ChatPanel from './live/ChatPanel';
import ReactionBar from './live/ReactionBar';
import QuestionsPanel from './live/QuestionsPanel';
import { runStage } from './stage/stageActions';
import { useRoomBoard, type RoomBoard } from './board/useRoomBoard';
import SlidesPanel, { notesToSectionsText, type SlidesPreset } from './board/SlidesPanel';
import { DEFAULT_SERMON_NOTES } from './SermonNotesPanel';
import { readScoped } from '../../services/scopedLocalStore';
import ReadingRotation, { currentSegment } from './board/ReadingRotation';
import MemoryRelay, { memoryVerseHidden } from './board/MemoryRelay';
import SetlistPanel from './board/SetlistPanel';
import ReadingPlanPanel from './board/ReadingPlanPanel';
import DevotionGuide from './formats/DevotionGuide';
import MissionSafetyBanner from './formats/MissionSafetyBanner';
import { SAFETY_PASSWORD_LENGTH, needsSafetyMode, registerSafetyRoom, safetySwitchGate } from './formats/missionSafety';
import { STUDY_TEMPLATE, TOPIC_CARDS } from './formats/templates';
import { loadSongs } from '../../services/songs';
import StageSection from './stage/StageSection';
import StageControls from './stage/StageControls';
import type { StagePerson } from './stage/StageGrid';
import { useSharedReading } from './useSharedReading';
import { INITIAL_BIBLE_DATA, ROOM_BACKGROUND, THEME_CONFIGS } from './constants';
import type { BibleChapter, Room, RoomType } from './types';
import BibleSelectorModal, { type BibleBook } from './modals/BibleSelectorModal';
import PasswordSettingsModal from './modals/PasswordSettingsModal';
import PlaylistModal from './modals/PlaylistModal';
import RoomGuideModal, { isGuideHidden } from './modals/RoomGuideModal';
import RoomInfoModal from './modals/RoomInfoModal';
import RoomMembersModal, { type RoomMember } from './modals/RoomMembersModal';
import ShareRoomModal from './modals/ShareRoomModal';
import ThemeSwitcherModal from './modals/ThemeSwitcherModal';
import UserProfileModal from './modals/UserProfileModal';
import { getCurrentUser } from '../../services/authService';
import { features } from '../../services/features';
import { initialAvatar } from '../../services/imageFallback';
import {
  readPersonalReadingPosition, writePersonalReadingPosition,
} from '../../services/personalReadingPosition';
import { registerRoom, isBackendConfigured } from '../../services/roomService';
import { publishRoomProfile } from '../../services/liveDirectoryService';
import { matchFormat, openingConfig } from './themes/catalog';
import { loadScripture } from '../../services/scriptureService';
import { getScopedIdentity } from '../../services/scopedLocalStore';

/* 默认不开放（services/features.ts）。单独成块：没打开就不下载语音组件。 */
const AiPastorSheet = React.lazy(() => import('./modals/AiPastorSheet'));

export interface VoiceRoomOverlayProps {
  activeVoiceRoom: Room;
  isRoomMinimized: boolean;
  setIsRoomMinimized: (v: boolean) => void;
  setActiveVoiceRoom: (v: Room | null) => void;
  showToast: (msg: string) => void;
  onUpdateRoom: (updatedRoom: Room) => void;
  /** 把房间发到校友圈。返回后才说成败。 */
  onShareToFeed: (room: Room, comment: string) => Promise<void> | void;
  onEndRoom: () => void;
  onChat?: (contactId: string) => void;
  currentUserId?: string | null;
}


/**
 * 房间。五种房间共用外壳，各自的内容在自己的组件里。
 *
 * **这里只放真的能用的东西。** 礼物、房间内文字聊天、禁言、踢人、设管理员、举手上麦
 * 都曾经在这一屏上，但只改自己屏幕上的显示，却报「成功」（方案 三-2，2026-12-04 移除）。
 * 服务器支持之后再加回来。
 */
export const VoiceRoomOverlay: React.FC<VoiceRoomOverlayProps> = ({
  activeVoiceRoom, isRoomMinimized, setIsRoomMinimized, setActiveVoiceRoom,
  showToast, onUpdateRoom, onShareToFeed, onEndRoom, onChat, currentUserId,
}) => {
    const { t } = useTranslation();
    const currentType = activeVoiceRoom.type;
    const isPrayerRoom = currentType === 'prayer';
    const isBibleRoom = currentType === 'bible';

    /** 一次只开一个弹窗。 */
    const [modal, setModal] = useState<
      null | 'guide' | 'info' | 'members' | 'theme' | 'share' | 'playlist' | 'bible' | 'pastor'
    >(null);
    const closeModal = () => setModal(null);
    /** 房间密码单独一个开关：只有房主能打开。 */
    const [showPasswordSettings, setShowPasswordSettings] = useState(false);
    /** V-11b：主持要把房间切成宣教分享，但还没有 6 位密码 —— 先设密码，登记到服务器后再切。 */
    const [safetySwitch, setSafetySwitch] = useState(false);
    /** 宣教分享房 = 安全模式（formats/missionSafety.ts）。 */
    const safety = needsSafetyMode(currentType);
    const [viewingMember, setViewingMember] = useState<RoomMember | null>(null);
    const [bibleStep, setBibleStep] = useState<'books' | 'chapters'>('books');
    const [bibleTab, setBibleTab] = useState<'OT' | 'NT'>('OT');
    const [selectedBook, setSelectedBook] = useState<BibleBook | null>(null);
    const [pillPos, setPillPos] = useState<{ x: number; y: number } | null>(null);
    const isDraggingPill = useRef(false);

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
    const [isFetchingScripture, setIsFetchingScripture] = useState(false);
    const [fontSize, setFontSize] = useState(16);

    const authUser = getCurrentUser();
    const meId = authUser?.id ?? 'me';
    const meName = authUser?.name || '我';
    const meAvatar = authUser?.avatar || initialAvatar(meId, meName);

    /**
     * 只有自己建的房间才是房主。内置房间在服务器上没有房主，
     * 原来「没写 hostId 就算房主」，于是人人都能「结束房间」。
     */
    const isHost = Boolean(activeVoiceRoom.isCustom) && activeVoiceRoom.hostId === 'me';

    /**
     * P1-1 真实在线成员，名单的唯一来源是服务器的 room_presence。
     * 祷告室走 PrayerRoomPanel 自己的一套 presence，这里必须关掉，
     * 否则同一个房间会有两条心跳链路。
     */
    const presence = useRoomPresence(activeVoiceRoom.id, authUser?.id, !isPrayerRoom, activeVoiceRoom.password);

    /**
     * 语音房 2.0（V-05）：台上（麦位 / 举手 / 邀请 / 计时）。服务器是唯一真相源。
     * 进房（成为成员）之后才启用；台上变化经房间事件流的 stage 通知到达，事件流不通时 5 秒轮询兜底。
     * 祷告室由面板自己接，这里关掉。
     */
    const stageOn = !isPrayerRoom && presence.meJoined;
    const stageRefresh = useRef<() => void>(() => {});
    const voiceRef = useRef<RoomVoice | null>(null);
    const liveRef = useRef<RoomLive | null>(null);
    const boardRef = useRef<RoomBoard | null>(null);
    const rt = usePrayerRoomRealtime(activeVoiceRoom.id, stageOn, {
      onStage: () => stageRefresh.current(),
      onLive: (e) => liveRef.current?.onLive(e),
      onBoard: () => { void boardRef.current?.refresh(); },
      onFullRefresh: () => { stageRefresh.current(); void liveRef.current?.refresh(); void boardRef.current?.refresh(); },
    });
    const stage = useRoomStage(activeVoiceRoom.id, stageOn, {
      realtimeHealthy: rt.healthy,
      onRemoved: () => {
        showToast('你已被主持移出本场聚会');
        void voiceRef.current?.leaveVoice();
        setActiveVoiceRoom(null);
      },
    });
    stageRefresh.current = () => { void stage.refresh(); };
    /** V-06 公屏 / 回应 / 提问：与台上同时启用；只在服务器内存里，本场结束就没了。 */
    const live = useRoomLive(activeVoiceRoom.id, stageOn, { meId, realtimeHealthy: rt.healthy });
    liveRef.current = live;
    /** 讲道、课堂答疑、宣教分享有提问区（§6.8）。 */
    const showQuestions = currentType === 'preaching' || currentType === 'classroom' || currentType === 'mission';
    const isStageManager = Boolean(stage.view?.me.isManager);
    /** V-09 房间看板：敬拜歌词、轮流读经（之后讲道提纲、话题卡也用它）。只在服务器内存里。 */
    const board = useRoomBoard(activeVoiceRoom.id, stageOn, { realtimeHealthy: rt.healthy });
    boardRef.current = board;

    /** V-12 房主开房后第一次进房：台上还是新的，就按开房时选的聚会形式设台上（每次进房只试一次）。 */
    const openedFor = useRef<string | null>(null);
    useEffect(() => {
      if (!isHost || !isStageManager || !stage.view || openedFor.current === activeVoiceRoom.id) return;
      openedFor.current = activeVoiceRoom.id;
      const cfg = openingConfig(currentType, activeVoiceRoom.format, stage.view.stage);
      if (cfg) void runStage(stage, { type: 'set_config', ...cfg }, showToast, { withRevision: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isHost, isStageManager, stage.view, activeVoiceRoom.id, activeVoiceRoom.format, currentType]);

    /** V-12 房主把本场资料报给大厅「正在进行」（只在服务器内存）。宣教分享服务器永不列出；房主没选显示的只给成员看。 */
    const profileWarned = useRef(false);
    useEffect(() => {
      if (!isHost || !isBackendConfigured()) return;
      const listed = !safety && activeVoiceRoom.listed === true;
      const format = activeVoiceRoom.format?.startsWith(`${currentType}.`) ? activeVoiceRoom.format : null;
      void publishRoomProfile(activeVoiceRoom.id, {
        theme: currentType, format, title: activeVoiceRoom.label.slice(0, 40),
        notice: activeVoiceRoom.notice ?? null, listed,
      }).then(r => {
        if (r.ok === false && listed && !profileWarned.current) {
          profileWarned.current = true;
          showToast(`没能登记到大厅「正在进行」：${r.message}。房间照常可用`);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isHost, safety, activeVoiceRoom.id, activeVoiceRoom.label, activeVoiceRoom.notice, activeVoiceRoom.listed, activeVoiceRoom.format, currentType]);
    /** 标题下显示此刻的聚会形式（按台上设置认出来；认不出就不显示）。 */
    const formatNow = stage.view ? matchFormat(currentType, stage.view.stage.config) : null;
    /** 讲道 / 宣教分享：主持可以把自己在本机写的讲道大纲直接放上去（按身份分桶的那一份）。 */
    const outlinePresets = React.useMemo<SlidesPreset[]>(() => {
      if (!isStageManager || (currentType !== 'preaching' && currentType !== 'mission')) return [];
      let notes: string | null = null;
      try { notes = readScoped(`amas_sermon_notes_${activeVoiceRoom.id}`); } catch { notes = null; }
      return notes && notes.trim() && notes !== DEFAULT_SERMON_NOTES
        ? [{ title: '我在本机写的大纲', text: notesToSectionsText(notes) }] : [];
    // 打开编辑框时才读；房间 / 身份变了重新读
    }, [isStageManager, currentType, activeVoiceRoom.id, board.state?.revision]);
    /** 团契话题卡：内置 30 张，每次打开房间洗一次牌。 */
    const topicPresets = React.useMemo<SlidesPreset[]>(() => {
      const deck = [...TOPIC_CARDS];
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j]!, deck[i]!]; }
      return [{ title: '破冰话题', text: deck.join('\n\n') }];
    }, []);
    /** 敬拜室：主持可以从「推荐诗歌」里挑现成歌词放上去（与诗歌列表里给大家看的是同一份）。 */
    const [songPresets, setSongPresets] = useState<SlidesPreset[]>([]);
    useEffect(() => {
      if (currentType !== 'praise' || !isStageManager) return;
      let gone = false;
      void loadSongs().then(list => {
        if (!gone) setSongPresets(list.filter(x => x.lyrics).map(x => ({ title: x.title, text: x.lyrics })));
      }).catch(() => {});
      return () => { gone = true; };
    }, [currentType, isStageManager]);
    const [manageOpen, setManageOpen] = useState(false);
    const people = React.useMemo(
      () => new Map<string, StagePerson>(presence.members.map(m => [m.userId, { name: m.name, avatar: m.avatar }])),
      [presence.members],
    );

    /* 语音与祷告室用同一个 hook：没配语音服务就完全不出现入口，
       点「加入语音」才申请麦克风，进来先静音。祷告室由面板自己管，这里关掉。
       V-05：不在麦位上就不许开麦（服务器也只给台上的人发布权限）。 */
    const voice = useRoomVoice(activeVoiceRoom.id, meId, meName, isPrayerRoom ? false : presence.voiceAvailable,
      stage.view?.me.canPublish);
    voiceRef.current = voice;
    useEffect(() => {
      if (!voice.error) return;
      showToast(voice.error);
      voice.clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [voice.error]);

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


    useEffect(() => {
      if (!isGuideHidden(currentType)) setModal('guide');
    }, [currentType]);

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

    const applyTheme = (newType: RoomType, room: Room) => {
      const config = THEME_CONFIGS[newType];
      /* 名字还是默认的就跟着主题换；自己起过名字的不动。 */
      const isDefaultLabel = Object.values(THEME_CONFIGS).some(c => c.label === room.label);
      onUpdateRoom({
        ...room,
        type: newType,
        icon: config.icon,
        color: config.color,
        bg: config.bg,
        desc: config.desc,
        label: isDefaultLabel ? config.label : room.label,
      });
      closeModal();
      showToast(`已切换为${config.label}`);
    };
    /** V-11b：切成宣教分享要过安全模式关卡（先有 6 位密码、服务器确认登记）。 */
    const handleSwitchTheme = async (newType: RoomType) => {
      const gate = await safetySwitchGate(activeVoiceRoom.id, newType, currentType, activeVoiceRoom.password,
        { backend: isBackendConfigured(), register: registerRoom });
      if (gate.kind === 'need-password') { closeModal(); setSafetySwitch(true); return; }
      if (gate.kind === 'blocked') { showToast(gate.message); return; }
      applyTheme(newType, activeVoiceRoom);
    };
    const handleSafetySwitchPassword = async (pw: string) => {
      const why = await registerSafetyRoom(activeVoiceRoom.id, pw,
        { backend: isBackendConfigured(), register: registerRoom, what: '切成宣教分享' });
      if (why) { showToast(why); return; }
      setSafetySwitch(false);
      applyTheme('mission', { ...activeVoiceRoom, password: pw });
    };

    /** 退出 = 解除成员关系；房主退出 = 结束房间。 */
    const exitRoom = () => {
      void voice.leaveVoice();
      void presence.leave();
      closeModal();
      if (isHost) onEndRoom();
      else setActiveVoiceRoom(null);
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

      setModal(m => (m === 'bible' ? null : m));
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
      showToast(`已切换至 ${book} 第${chapter}章`);
      return { applied: true, book, chapter };
    };

    // 让 useSharedReading 的 onFollow 能调到上面的加载函数
    useEffect(() => { applyScriptureRef.current = handleSelectScripture; });

    /* V-09 轮流读经：开始（或换章）时把我的屏幕带到那一章；当前一段的经节高亮。 */
    const rotation = board.state?.board?.kind === 'rotation' ? board.state.board : null;
    const rotationKey = rotation ? `${rotation.book}|${rotation.chapter}|${rotation.readers.join(',')}` : '';
    useEffect(() => {
      if (!rotation || !isBibleRoom) return;
      if (rotation.book !== currentBibleChapter.book || rotation.chapter !== currentBibleChapter.chapter) {
        void applyScriptureRef.current?.(rotation.book, rotation.chapter, true, null);
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rotationKey, isBibleRoom]);
    const rotSeg = rotation && rotation.book === currentBibleChapter.book && rotation.chapter === currentBibleChapter.chapter
      ? currentSegment(rotation) : null;

    /* V-14 背经接龙：开始时把我的屏幕带到那一章；整章经文里还没揭晓的节遮住。 */
    const memory = board.state?.board?.kind === 'memory' ? board.state.board : null;
    const memoryKey = memory ? `${memory.book}|${memory.chapter}|${memory.from}-${memory.to}` : '';
    useEffect(() => {
      if (!memory || !isBibleRoom) return;
      if (memory.book !== currentBibleChapter.book || memory.chapter !== currentBibleChapter.chapter) {
        void applyScriptureRef.current?.(memory.book, memory.chapter, true, null);
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [memoryKey, isBibleRoom]);
    const memoryHere = memory && memory.book === currentBibleChapter.book && memory.chapter === currentBibleChapter.chapter
      ? memory : null;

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
        /* V-11b 宣教分享房：不能取消密码；新密码先登记到服务器，服务器确认了本机才换
           （登记不上时服务器仍是旧密码，本机也保持旧密码，免得把错的密码告诉别人）。 */
        if (safety) {
            const why = await registerSafetyRoom(activeVoiceRoom.id, newPass,
                { backend: isBackendConfigured(), register: registerRoom, what: '换密码' });
            if (why) { showToast(why); return; }
            onUpdateRoom({ ...activeVoiceRoom, password: newPass });
            setShowPasswordSettings(false);
            showToast('房间密码已更换');
            return;
        }
        const next: Room = { ...activeVoiceRoom, password: newPass ? newPass : undefined };
        onUpdateRoom(next);
        setShowPasswordSettings(false);
        if (!isBackendConfigured()) {
            showToast(newPass ? "房间密码已设置（本机生效）" : "房间密码已取消（本机生效）");
            return;
        }
        const synced = await registerRoom({
            roomId: next.id,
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

    if (isRoomMinimized) {
        return createPortal(
            <div
                className={`fixed z-[9999] ${!pillPos ? 'animate-slide-up' : ''}`}
                style={{
                    left: pillPos ? pillPos.x : undefined,
                    top: pillPos ? pillPos.y : undefined,
                    bottom: pillPos ? undefined : '6rem',
                    right: pillPos ? undefined : '1rem',
                    touchAction: 'none',
                }}
                onPointerDown={handlePillPointersDown}
            >
                <div className="bg-slate-900 text-white rounded-full shadow-2xl flex items-center border border-white/10 cursor-move select-none">
                    <button
                        type="button"
                        onClick={() => { if (!isDraggingPill.current) setIsRoomMinimized(false); }}
                        aria-label={`回到${activeVoiceRoom.label}`}
                        className="flex items-center gap-2 pl-4 pr-2 min-h-[44px]"
                    >
                        {React.createElement(THEME_CONFIGS[currentType].icon, { size: 16, className: 'shrink-0' })}
                        <span className="text-xs font-bold max-w-[96px] truncate">{activeVoiceRoom.label}</span>
                    </button>
                    <button
                        type="button"
                        onClick={exitRoom}
                        onPointerDown={(e) => e.stopPropagation()}
                        aria-label={isHost ? t('voiceRoom.pill.endRoom') : t('voiceRoom.pill.leaveRoom')}
                        className="w-11 h-11 flex items-center justify-center rounded-full"
                    >
                        <span className="w-8 h-8 rounded-full bg-rose-600 flex items-center justify-center"><PhoneOff size={15} aria-hidden="true" /></span>
                    </button>
                </div>
            </div>,
            document.body,
        );
    }

    return createPortal(
      // max-w-md mx-auto：与 App 其余全屏视图一致，桌面宽度下不横铺。
      <div className={`fixed inset-0 z-[9999] max-w-md mx-auto ${ROOM_BACKGROUND[currentType]} animate-fade-in flex flex-col ${isPrayerRoom ? '' : 'text-white'} h-[100dvh]`}>
        {isPrayerRoom ? (
          <div className="flex-1 min-h-0 relative w-full overflow-hidden flex flex-col">
            <PrayerRoomPanel
              roomId={activeVoiceRoom.id}
              roomPassword={activeVoiceRoom.password}
              meId={meId}
              meName={meName}
              meAvatar={meAvatar}
              fontSize={fontSize}
              showToast={showToast}
              onViewProfile={(m: RoomMember) => setViewingMember({ ...m, role: m.role === 'host' ? '房主' : '' })}
              onBack={() => setIsRoomMinimized(true)}
              onOpenInfo={() => setModal('info')}
            />
          </div>
        ) : (
          <>
            <div className="pt-safe-top z-20 shrink-0">
              <div className="h-12 mt-1 flex items-center px-2">
                <button type="button" onClick={() => setIsRoomMinimized(true)} aria-label={t('voiceRoom.header.minimize')} className="w-11 h-11 flex items-center justify-center rounded-full active:bg-white/10">
                  <Minimize2 size={20} className="text-white/80" aria-hidden="true" />
                </button>
                <h2 className="flex-1 min-w-0 text-center text-base font-bold truncate">
                  {activeVoiceRoom.label}
                  {formatNow && <span className="font-normal text-white/70"> · {formatNow.label}</span>}
                  {(activeVoiceRoom.password || activeVoiceRoom.locked) && <Lock size={12} className="inline ml-1.5 text-white/60" aria-label="有密码" />}
                </h2>
                <button type="button" onClick={() => setModal('info')} aria-label={t('voiceRoom.header.settings')} className="w-11 h-11 flex items-center justify-center rounded-full active:bg-white/10">
                  <MoreHorizontal size={20} className="text-white/80" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+24px)] space-y-3">
              {/* V-12 开房时填的公告 */}
              {activeVoiceRoom.notice && (
                <p className="rounded-2xl bg-white/5 px-4 py-3 text-sm text-white/85">
                  <span className="font-bold">公告：</span><bdi dir="auto">{activeVoiceRoom.notice}</bdi>
                </p>
              )}
              {/* P1-1 真实在线成员。每一项都对应后端 room_presence 的一行记录。 */}
              <StageSection stage={stage} voice={voice} people={people} online={presence.members.map(m => m.userId)}
                showToast={showToast} manageOpen={manageOpen} onCloseManage={() => setManageOpen(false)} theme={currentType} />
              <RoomMembers presence={presence} meId={authUser?.id} onViewAll={() => setModal('members')} />
              {safety && <MissionSafetyBanner />}

              {isBibleRoom && (
                <>
                  {/* P1-2 共享阅读位置。房间进度与我自己的位置同时可见。 */}
                  <SharedReadingBar
                    reading={reading}
                    localBook={currentBibleChapter.book}
                    localChapter={currentBibleChapter.chapter}
                    localVerse={selectedVerse}
                    publishing={publishingReading}
                    onGoToRoom={() => {
                      const p = reading.position;
                      /* 房间发的是「约翰福音 3:16」，回去就得回到第 16 节，不是只回到第 3 章。 */
                      if (p) void handleSelectScripture(p.book, p.chapter, true, p.verse ?? null);
                    }}
                    onPublish={() => { void publishReading(); }}
                    autoShare={autoShare}
                    autoShareNote={autoShareNote}
                    onToggleAutoShare={toggleAutoShare}
                  />
                  <ReadingRotation board={board} stage={stage} people={people} meId={meId} showToast={showToast}
                    chapter={isFetchingScripture || !currentBibleChapter.content.length ? null
                      : { book: currentBibleChapter.book, chapter: currentBibleChapter.chapter, verseCount: currentBibleChapter.content.length }}
                    onGoTo={(book, ch) => { void handleSelectScripture(book, ch, true); }} />
                  <MemoryRelay board={board} stage={stage} people={people} meId={meId} showToast={showToast}
                    chapter={isFetchingScripture || !currentBibleChapter.content.length ? null
                      : { book: currentBibleChapter.book, chapter: currentBibleChapter.chapter, verseCount: currentBibleChapter.content.length }}
                    content={isFetchingScripture ? [] : currentBibleChapter.content}
                    onGoTo={(book, ch) => { void handleSelectScripture(book, ch, true); }} />
                  {/* V-17 读经计划：主持排今天读哪几章；各人自己点「去读」，不强制翻页。 */}
                  <ReadingPlanPanel board={board} isManager={isStageManager} showToast={showToast}
                    here={{ book: currentBibleChapter.book, chapter: currentBibleChapter.chapter }}
                    onGoTo={(book, ch) => { void handleSelectScripture(book, ch, true); }} />
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setModal('bible')}
                      className="flex items-center gap-1.5 px-4 h-11 rounded-full bg-white/10 text-[16px] font-bold"
                    >
                      <span>{currentBibleChapter.book} {currentBibleChapter.chapter}</span>
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                    <div className="flex items-center">
                      <button type="button" aria-label="缩小经文字号" onClick={() => setFontSize(Math.max(14, fontSize - 2))} className="w-11 h-11 flex items-center justify-center"><Minus size={16} aria-hidden="true" /></button>
                      <button type="button" aria-label="放大经文字号" onClick={() => setFontSize(Math.min(32, fontSize + 2))} className="w-11 h-11 flex items-center justify-center"><PlusIcon size={16} aria-hidden="true" /></button>
                    </div>
                  </div>
                  {/* 存不进去就说一句，别谎称保存成功；下一次存成了自己消失。 */}
                  {readingSaveFailed && (
                    <p role="status" className="text-xs text-amber-300 leading-relaxed">
                      阅读位置没能保存在这台设备上，下次进来可能回到开头。
                    </p>
                  )}
                  <div className="space-y-3">
                    {isFetchingScripture ? (
                        <div className="flex flex-col items-center justify-center py-10 text-blue-200/50">
                            <Loader2 size={28} className="animate-spin mb-2"/>
                            <span className="text-sm">正在获取经文…</span>
                        </div>
                    ) : currentBibleChapter.content.map((verse, idx) => {
                        const num = Number(verse.match(/^\d+/)?.[0] ?? idx + 1);
                        const picked = selectedVerse === num;
                        const reading = rotSeg !== null && num >= rotSeg.from && num <= rotSeg.to;
                        const masked = memoryVerseHidden(memoryHere, num);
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
                            className={`w-full min-h-[44px] text-left font-serif rounded-xl px-2 py-1.5 transition-colors ${picked ? 'bg-blue-500/15 text-white' : reading ? 'bg-amber-400/15 text-white ring-1 ring-amber-300/60' : 'text-white/80 hover:bg-white/5'}`}
                            style={{ fontSize: `${fontSize}px`, lineHeight: '1.6' }}
                          >
                            <span aria-hidden="true" className="text-[12px] text-blue-300 align-top mr-1.5 font-sans font-black opacity-80">{num}</span>
                            <span className="sr-only">{`第 ${num} 节${reading ? '（正在轮读）' : ''}${masked ? '（背经中，还没揭晓）' : ''}：`}</span>
                            {masked ? '……' : verse.replace(/^\d+\s?/, '')}
                          </button>
                        );
                    })}
                  </div>
                </>
              )}

              {/* V-10 讲道提纲同步：主持放上去，讲到哪一点全房高亮哪一点；可以直接用自己在本机写的大纲 */}
              {(currentType === 'preaching' || currentType === 'mission') && (
                <SlidesPanel board={board} variant="outline" isManager={isStageManager} showToast={showToast} presets={outlinePresets} />
              )}
              {/* 提纲只存在本机，谁都可以写，用不着是房主。 */}
              {currentType === 'preaching' && (
                <SermonNotesPanel roomId={activeVoiceRoom.id} isHost fontSize={fontSize} onFontSizeChange={setFontSize} />
              )}

              {/* V-16 本场歌单：唱到第几首全房同步；与歌词看板并存 */}
              {currentType === 'praise' && (
                <SetlistPanel board={board} isManager={isStageManager} showToast={showToast} presets={songPresets} />
              )}
              {currentType === 'praise' && (
                <SlidesPanel board={board} variant="lyrics" isManager={isStageManager} showToast={showToast} presets={songPresets} />
              )}
              {currentType === 'praise' && (
                <button type="button" onClick={() => setModal('playlist')} className="w-full flex items-center gap-3 rounded-2xl bg-white/10 p-4 text-left">
                  <ListMusic size={22} className="text-amber-200 shrink-0" aria-hidden="true" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[16px] font-bold">推荐诗歌</span>
                    <span className="block text-xs text-amber-200/80 mt-0.5">看歌词、播放录音</span>
                  </span>
                  <ChevronRight size={18} className="text-white/50 shrink-0" aria-hidden="true" />
                </button>
              )}

              {/* V-11 团契话题卡：主持抽一张，台上轮流回答 */}
              {currentType === 'fellowship' && (
                <SlidesPanel board={board} variant="topics" isManager={isStageManager} showToast={showToast} presets={topicPresets} />
              )}
              {/* V-11 查经问题卡：观察 → 解释 → 应用；每张卡开始时可以一起安静读 2 分钟 */}
              {currentType === 'study' && (
                <SlidesPanel board={board} variant="study" isManager={isStageManager} showToast={showToast}
                  presets={[{ title: '归纳查经', text: STUDY_TEMPLATE.join('\n\n') }]}
                  managerExtra={(
                    <button type="button" className="min-h-[44px] px-3 rounded-full text-sm font-bold bg-white/10 text-white"
                      onClick={() => { void runStage(stage, { type: 'start_timer', label: '安静读经', seconds: 120 }, showToast); }}>
                      安静读 2 分钟
                    </button>
                  )} />
              )}
              {/* V-15 应用墙：查经结束时每人写一句「我的应用」（沿用分享墙，可匿名） */}
              {currentType === 'study' && (
                <FellowshipShareWall roomId={activeVoiceRoom.id} ready={presence.status !== 'loading'} showToast={showToast} variant="study" />
              )}
              {/* V-11 灵修引导：晨更 / 默想读经 / 省察祷告 */}
              {currentType === 'devotion' && (
                <DevotionGuide board={board} stage={stage} showToast={showToast} />
              )}

              {/* P1-3 分享墙：复用祷告室的分享机制（按 room_id 分区）。
                  join 之前读分享一律 403，所以等 presence 不再是 loading。 */}
              {currentType === 'fellowship' && (
                <FellowshipShareWall roomId={activeVoiceRoom.id} ready={presence.status !== 'loading'} showToast={showToast} />
              )}
              {/* V-11b 宣教代祷墙：同一套分享墙（匿名、举报、隐藏、删除），默认匿名，提醒不写真实地名人名 */}
              {safety && (
                <FellowshipShareWall roomId={activeVoiceRoom.id} ready={presence.status !== 'loading'} showToast={showToast} variant="mission" />
              )}

              {/* V-06 提问（讲道 / 课堂 / 宣教）与公屏 */}
              {showQuestions && (
                <QuestionsPanel live={live} isManager={isStageManager} people={people} showToast={showToast}
                  onInvite={(userId) => { void runStage(stage, { type: 'invite', userId }, showToast); }}
                  onOpenHands={stage.view?.stage.config.micMode === 'invite'
                    ? () => { void runStage(stage, { type: 'set_config', micMode: 'request' }, showToast, { withRevision: true }); }
                    : undefined} />
              )}
              <ChatPanel live={live} meId={meId} isManager={isStageManager} people={people} showToast={showToast} />
            </div>

            {/* V-05：有台上状态时，底栏由台上身份决定（举手 / 上麦 / 开关麦 / 下麦 / 管理 / 加入语音）。
                拿不到台上状态（旧后端）时保留原来的语音条。语音服务真的可用时才有语音按钮。 */}
            {stage.status === 'ready' ? (
              <div className="shrink-0 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+12px)] space-y-2">
                <ReactionBar live={live} showToast={showToast} />
                <StageControls stage={stage} voice={voice} showToast={showToast} onOpenManage={() => setManageOpen(true)}
                  allowMusicMode={currentType === 'praise'} />
              </div>
            ) : voice.available && (
              <div className="shrink-0 flex gap-3 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+12px)]">
                {voice.state === 'connected' ? (
                  <>
                    <button type="button" aria-pressed={voice.micOn} onClick={() => { void voice.toggleMic(); }} className={`flex-1 h-12 rounded-full font-bold text-sm flex items-center justify-center gap-2 ${voice.micOn ? 'bg-blue-600' : 'bg-white/10'}`}>
                      {voice.micOn ? <Mic size={18} aria-hidden="true" /> : <MicOff size={18} aria-hidden="true" />}
                      {voice.micOn ? '麦克风已打开' : '麦克风已关闭'}
                    </button>
                    <button type="button" onClick={() => { void voice.leaveVoice(); }} className="h-12 px-5 rounded-full bg-white/10 text-sm font-bold">退出语音</button>
                  </>
                ) : (
                  <button type="button" disabled={voice.state === 'connecting' || voice.state === 'requesting_permission'} onClick={() => { void voice.joinVoice(); }} className="flex-1 h-12 rounded-full bg-white/10 font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60">
                    <Headphones size={18} aria-hidden="true" />
                    {voice.state === 'connecting' || voice.state === 'requesting_permission' ? '连接中…' : '加入语音'}
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {modal === 'guide' && <RoomGuideModal type={currentType} onClose={closeModal} />}
        {modal === 'playlist' && <PlaylistModal onClose={closeModal} />}
        {modal === 'theme' && <ThemeSwitcherModal current={currentType} onPick={(t) => { void handleSwitchTheme(t); }} onClose={closeModal} />}
        {modal === 'members' && (
          <RoomMembersModal
            members={presence.members}
            meId={authUser?.id}
            onClose={closeModal}
            onPick={(m) => { closeModal(); setViewingMember(m); }}
          />
        )}
        {modal === 'bible' && (
          <BibleSelectorModal
            step={bibleStep} onStep={setBibleStep}
            tab={bibleTab} onTab={setBibleTab}
            book={selectedBook} onBook={setSelectedBook}
            onSelect={(book, chapter) => { void handleSelectScripture(book, chapter); }}
            onClose={closeModal}
          />
        )}
        {modal === 'share' && !safety && (
          <ShareRoomModal
            room={activeVoiceRoom}
            onClose={closeModal}
            onShare={async (comment) => { await onShareToFeed(activeVoiceRoom, comment); closeModal(); }}
          />
        )}
        {showPasswordSettings && (
          <PasswordSettingsModal onClose={() => setShowPasswordSettings(false)} onSave={(p) => { void handleSavePassword(p); }}
            initialPassword={activeVoiceRoom.password}
            length={safety ? SAFETY_PASSWORD_LENGTH : undefined} required={safety} />
        )}
        {safetySwitch && (
          <PasswordSettingsModal onClose={() => setSafetySwitch(false)} onSave={(p) => { void handleSafetySwitchPassword(p); }}
            length={SAFETY_PASSWORD_LENGTH} required />
        )}
        {modal === 'info' && (
          <RoomInfoModal
            room={activeVoiceRoom}
            isHost={isHost}
            onClose={closeModal}
            onGuide={() => setModal('guide')}
            onShare={safety ? undefined : () => setModal('share')}
            onTheme={() => setModal('theme')}
            onPassword={() => { if (isHost) { closeModal(); setShowPasswordSettings(true); } }}
            onPastor={isPrayerRoom && features.aiPastor ? () => setModal('pastor') : undefined}
            onExit={exitRoom}
          />
        )}
        {modal === 'pastor' && (
          <Suspense fallback={null}><AiPastorSheet onClose={closeModal} /></Suspense>
        )}
        {viewingMember && (
          <UserProfileModal
            user={viewingMember}
            meId={authUser?.id}
            onClose={() => setViewingMember(null)}
            onChat={onChat}
          />
        )}
      </div>,
      document.body,
    );
};

export default React.memo(VoiceRoomOverlay);
