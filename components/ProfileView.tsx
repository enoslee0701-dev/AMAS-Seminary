
import React, { useState, useEffect, useRef } from 'react';
import { SCHOOL } from '../content/school';
import { readScoped, writeScoped, getScopedIdentity } from '../services/scopedLocalStore';
import { MOCK_USER, MOCK_COURSES } from '../constants';
import { ViewState } from '../types';
import type { Course } from '../types';
import {
  Settings, ChevronRight, Edit2, X, Save, Camera, LogOut,
  GraduationCap, BookMarked, Heart, Users, Sparkles, Megaphone,
  Building2, Handshake, BookOpen, Library as LibraryIcon,
} from 'lucide-react';
import { initialAvatar } from '../services/imageFallback';
import { features } from '../services/features';
import { MODAL_LAYER } from '../services/layers';
import PrivacyPanel from './PrivacyPanel';
import { readGrowthRole, archImg } from '../services/growthArchetypes';
import { listFavorites as libListFavorites } from '../services/libraryService';
import { useLibraryFavorites, seedFromServer as seedLibraryFavorites } from '../services/libraryFavorites';
import { listFriends } from '../services/friendsService';
import { listMyProgress, type ProgressEntry } from '../services/coursesService';
import { changePassword, getAccessToken, getCurrentUser, updateMe } from '../services/authService';
import {
  requestPermission as pushRequestPermission,
  registerWithBackend as pushRegisterWithBackend,
  unregister as pushUnregister,
  unregisterFailed as pushUnregisterFailed,
} from '../services/pushService';
import { failed, failureMessage, classifyFailure, apiFail } from '../services/apiResult';
import { didNotHappen } from '../services/writeOutcome';
import {
  uploadImage,
  isBackendConfigured as isImageBackendConfigured,
  readAsDataURI,
} from '../services/imageUploadService';

interface ProfileViewProps {
  favoriteCourseIds?: string[];
  onLogout?: () => void;
  user?: any;
  /** Full course list (mock + server) so favorites resolve to real titles/progress. */
  courses?: Course[];
  /** Navigate to another top-level view (wired to App's setCurrentView). */
  onNavigate?: (view: ViewState) => void;
  /** Open a specific course's detail page (wired to App's handleCourseClick). */
  onOpenCourse?: (courseId: string) => void;
}

/** Human label + theme for each account role. */
const ROLE_META: Record<string, { label: string; accent: string }> = {
  admin: { label: '管理员', accent: 'text-amber-200 bg-amber-500/20 border-amber-400/30' },
  dean: { label: '教务长', accent: 'text-amber-200 bg-amber-500/20 border-amber-400/30' },
  teacher: { label: '教授', accent: 'text-emerald-200 bg-emerald-500/20 border-emerald-400/30' },
  student: { label: '学生', accent: 'text-blue-200 bg-blue-600/30 border-blue-500/30' },
};

const AnimatedCounter = ({ end, duration = 1000 }: { end: number, duration?: number }) => {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let startTime: number | null = null;
    let animationFrame: number;
    const animate = (currentTime: number) => {
      if (!startTime) startTime = currentTime;
      const progress = Math.min((currentTime - startTime) / duration, 1);
      setCount(Math.floor(progress * end));
      if (progress < 1) {
        animationFrame = requestAnimationFrame(animate);
      } else {
         setCount(end);
      }
    };
    animationFrame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animationFrame);
  }, [end, duration]);
  return <>{count}</>;
};

/**
 * 关掉推送之后说什么。**只说已知的事实，分成两句。**
 *
 * 上一版每条文案都以「这台设备已停止接收」开头 —— 两处都站不住：
 *
 * ```
 * 监听可能压根没移除     removeAllListeners 会失败，上一版把异常吞了
 * 移除监听 ≠ 不再收到     系统要不要展示通知由设备的系统设置决定，App 说了不算
 * ```
 *
 * 所以现在：第一句讲**本机监听**这件已知的事，第二句讲**学院那边的注册记录**，
 * 末尾提一句系统设置在哪 —— 不对「这台设备还会不会收到通知」下任何结论。
 */
const PUSH_LOCAL_NOTE: Record<string, string> = {
  done: '本机的通知监听已经移除。',
  failed: '本机的通知监听没能移除（插件报错）。',
  skipped: '没有去移除本机监听。',
};

const PUSH_REVOKE_NOTE: Record<string, string> = {
  'no-token': '拿不到这台设备的推送令牌，学院那边的注册记录没有撤销。',
  'platform-unknown': '这台设备的运行环境没有探明，学院那边的注册记录撤没撤掉无从判断。',
  'identity-changed': '过程中账号发生了变化，这次撤销没有发出去。',
  'identity-changed-after-send': '过程中账号发生了变化：撤销请求已经发出去一次，学院那边收没收到、撤没撤掉不确定。',
  'not-configured': '没有配置学院服务器地址，学院那边的注册记录没有撤销。',
  unauthorized: '撤销请求被拒绝（登录状态可能已过期），学院那边的注册记录没有撤销。',
  network: '撤销请求没有回应，学院那边的注册记录撤没撤掉不确定。',
  'server-error': '服务端拒绝了这次撤销，学院那边的注册记录没有撤销。',
};

/** 系统级通知归系统管，这一句无论成败都要带上。 */
const PUSH_SYSTEM_HINT = '要彻底不再看到通知，请在设备的系统设置里关闭本应用的通知权限。';

export function composePushOffNote(
  local: { attempted: boolean; ok: boolean },
  revokeReason: string | null,
): string | null {
  const localNote = !local.attempted
    ? PUSH_LOCAL_NOTE.skipped
    : (local.ok ? PUSH_LOCAL_NOTE.done : PUSH_LOCAL_NOTE.failed);
  const revokeNote = revokeReason ? (PUSH_REVOKE_NOTE[revokeReason] ?? PUSH_REVOKE_NOTE['server-error']) : null;
  /* 全都顺利（监听移除成功 + 服务端确认撤销）就不用啰嗦，只留系统设置那一句。 */
  if (!revokeNote && local.attempted && local.ok) return null;
  return [localNote, revokeNote, PUSH_SYSTEM_HINT].filter(Boolean).join('');
}

const ProfileView: React.FC<ProfileViewProps> = ({ favoriteCourseIds = [], onLogout, user: initialUser, courses, onNavigate, onOpenCourse }) => {
  const go = (view: ViewState) => onNavigate?.(view);
  const [growthRole] = useState(() => readGrowthRole());
  // Open a specific course if the host wired it up; otherwise fall back to the
  // Courses tab so the row is never a dead end.
  const openCourse = (id: string) => (onOpenCourse ? onOpenCourse(id) : go(ViewState.COURSES));
  // Current UI language — read once from localStorage so the toggle state is
  // sticky across re-renders. Switching the language reloads the page so
  // every previously-rendered component (which captured t(...) at mount)
  // picks up the new strings without us needing live-refresh plumbing.
  const [currentLang, setCurrentLang] = useState<'zh-CN' | 'en'>(() => {
    try {
      const stored = localStorage.getItem('amas_lang');
      if (stored === 'zh-CN' || stored === 'en') return stored;
    } catch {}
    try {
      return typeof navigator !== 'undefined' && navigator.language.startsWith('zh') ? 'zh-CN' : 'en';
    } catch {
      return 'zh-CN';
    }
  });
  const handleLanguageChange = (lang: 'zh-CN' | 'en') => {
    if (lang === currentLang) return;
    try { localStorage.setItem('amas_lang', lang); } catch {}
    setCurrentLang(lang);
    try { window.location.reload(); } catch {}
  };
  /**
   * 推送开关。**按账号存**（跟隐私开关同一条理由，这一处原来漏了）。
   *
   * 注册本身就是按人做的：`registerWithBackend()` 走 fetchAuthed，设备令牌绑在
   * 当时登录的那个账号上。开关状态却存在不带账号的 `amas_push_enabled` 上 ——
   * 于是同一台设备甲开了推送、乙登录时开关显示「已开」，而乙的账号从没注册过，
   * 界面等于替乙保证「会收到通知」；甲关掉，乙那边也跟着显示已关。
   *
   * 旧的全局值归属不明：scopedLocalStore 会把原字节挪进隔离位留底、不判给任何人，
   * 界面回到「未开启」—— 保守一点，不替谁声称会收到通知，想要再打开一次即可
   * （打开本来就会重新注册，令牌轮换时也需要）。
   */
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    try { return readScoped('amas_push_enabled') === '1'; }
    catch { return false; }
  });
  const [pushBusy, setPushBusy] = useState(false);
  const [pushToast, setPushToast] = useState<string | null>(null);
  // Toast auto-dismiss so we don't leave the message stuck on screen.
  useEffect(() => {
    if (!pushToast) return;
    const t = setTimeout(() => setPushToast(null), 2500);
    return () => clearTimeout(t);
  }, [pushToast]);
  /** 开关没能存到本机时说一句 —— 设了却没存上，用户还以为记住了。 */
  const [pushSaveFailed, setPushSaveFailed] = useState(false);
  /** 关掉推送时，服务端那份注册**没撤销成**的原因（null = 没有这回事）。 */
  const [pushRevokeNote, setPushRevokeNote] = useState<string | null>(null);

  /**
   * 开 / 关推送。
   *
   * 中间要等两个 await（系统权限、后端注册），这期间账号可能已经换了。
   * 沿用仓里既有的做法：**发起时把身份记下来**，回调里带着它写
   * （`writeScoped(..., owner)` 身份变了就放弃这次写入），并且身份变了就
   * 不再改这一屏的状态 —— 否则等于把 A 的结果记到 B 头上。
   */
  const handleTogglePush = async (next: boolean) => {
    if (pushBusy) return;
    const owner = getScopedIdentity();          // 这次操作属于谁（本机存储那一侧）
    /* 登录态那一侧的身份要单独记：推送注册 / 撤销走 fetchAuthed，绑的是它。
       两者平时一致，但**必须在等系统权限之前就记下来** —— 那个弹窗是最长的一段
       等待，用户完全可能在那时切账号。记下来再传给 service 层，那一层才拦得住。 */
    const authOwner = getCurrentUser()?.id ?? null;
    const stillMine = () => getScopedIdentity() === owner;
    setPushSaveFailed(false);
    setPushRevokeNote(null);

    if (next) {
      setPushBusy(true);
      try {
        const perm = await pushRequestPermission();
        if (!stillMine()) return;               // 等待期间换了人：这次结果不算数
        if (perm === 'denied') {
          setPushToast('权限被拒绝，请到系统设置中开启');
          return; // stays off
        }
        const ok = await pushRegisterWithBackend(authOwner);
        if (!stillMine()) return;
        if (!ok) {
          setPushToast('注册推送失败');
          return; // stays off
        }
        setPushEnabled(true);
        let saved = false;
        try { saved = writeScoped('amas_push_enabled', '1', owner); } catch { saved = false; }
        /* 注册是真成了 —— 没存下的只是「开关记住没有」，措辞要分清这两件事。 */
        setPushSaveFailed(!saved);
        if (saved) setPushToast('已启用推送通知');
      } finally {
        if (stillMine()) setPushBusy(false);
      }
    } else {
      setPushBusy(true);
      try {
        const res = await pushUnregister(authOwner);
        if (!stillMine()) return;
        setPushEnabled(false);
        let saved = false;
        try { saved = writeScoped('amas_push_enabled', '0', owner); } catch { saved = false; }
        setPushSaveFailed(!saved);
        /* 本机监听清理与服务端撤销是两件事，各说各的；不声称这台设备已停止接收。 */
        setPushRevokeNote(composePushOffNote(res.local, pushUnregisterFailed(res) ? res.reason : null));
      } finally {
        if (stillMine()) setPushBusy(false);
      }
    }
  };
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState<'menu' | 'password' | 'privacy' | 'about'>('menu');
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaved, setPwSaved] = useState(false);
  /* 隐私开关是**私人设置**，不是设备偏好：换个人登录不该继承上一个人的
     隐私选择（那可能把他本想关掉的东西默认打开）。按身份分桶。 */
  const [privacy, setPrivacy] = useState(() => {
    try { return JSON.parse(readScoped('amas_privacy') || '{}'); }
    catch { return {}; }
  });
  /** 设置没存下来要让人知道 —— 以为关了其实没关是最坏的情形。 */
  const [privacySaveFailed, setPrivacySaveFailed] = useState(false);
  /* 这个提示必须渲染出来 —— 设了却没存上、用户还以为关掉了，
     是这一类设置最坏的失败方式。渲染点见下面的隐私区块。 */
  const togglePrivacy = (key: string) => {
    const next = { ...privacy, [key]: !privacy[key] };
    setPrivacy(next);
    let ok = false;
    try { ok = writeScoped('amas_privacy', JSON.stringify(next)); } catch { ok = false; }
    setPrivacySaveFailed(!ok);
  };
  const [pwBusy, setPwBusy] = useState(false);
  const handleChangePassword = async () => {
    setPwError(null); setPwSaved(false);
    if (!pwForm.current || !pwForm.next || !pwForm.confirm) { setPwError('请填写完整'); return; }
    if (pwForm.next.length < 8) { setPwError('新密码至少 8 位'); return; }
    if (pwForm.next !== pwForm.confirm) { setPwError('两次新密码不一致'); return; }
    /*
     * 没有登录态时**什么都做不了**，所以不能报成功。
     *
     * 原来这一支是 `setPwSaved(true)` + 清空表单，注释说是「local-only
     * （legacy mock-user path）」—— 可全仓**没有任何本机密码存储**：
     * `changePassword` 是唯一改密码的路径，而它需要登录态。也就是说那一步
     * 既不校验当前密码、也不改任何地方，纯空转之后显示「密码已更新」。
     * 连「本地生效」都不成立。
     *
     * 措辞只说已知的：没有可用的登录状态、请求没发出去。不替它断定是
     * 「没配后端」还是「登录过期」—— 这里分不出来。表单也不清空：
     * 那是用户刚填的，清掉等于让他重填一遍。
     */
    if (!getAccessToken()) {
      setPwError('修改密码没有完成：当前没有可用的登录状态，请求没有发出去，请重新登录后再试。');
      return;
    }
    setPwBusy(true);
    try {
      const ok = await changePassword(pwForm.current, pwForm.next);
      if (ok) {
        setPwSaved(true);
        setPwForm({ current: '', next: '', confirm: '' });
      } else {
        setPwError('当前密码不正确');
      }
    } catch (err: any) {
      setPwError(err?.message ?? '修改失败，请稍后重试');
    } finally {
      setPwBusy(false);
    }
  };
  const closeSettings = () => { setIsSettingsOpen(false); setSettingsPanel('menu'); setPwError(null); setPwSaved(false); };
  const [user, setUser] = useState(initialUser || MOCK_USER);

  const [editForm, setEditForm] = useState({
    name: user.name,
    degree: user.degree || '',
    bio: user.bio || '',
    avatar: user.avatar || initialAvatar(user.id || 'me', user.name),
  });
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  /**
   * 头像这一格是**单槽**的，而选图之后要等网络。两件事因此会打架：
   *
   * ```
   * 选了图 → 上传还挂着 → 用户点「关闭」离开 → 上传这才回来
   *        → 结果照样写进表单，再打开时看到一张自己已经放弃的图
   * 连着选两张 → 先发的那张回来晚 → 盖掉后选的那张
   * ```
   *
   * 每次选图领一个号，写回之前核一次：号还是最新的、弹窗还开着、身份没变。
   * （界面上那颗按钮在上传期间是 disabled 的，所以第二种路径用户目前点不出来 ——
   *  但按钮的 disabled 是界面约定，不该成为数据正确性的唯一依靠。）
   */
  const avatarPickRef = useRef(0);
  /** 编辑弹窗开着没有。关掉之后迟到的结果一律不许再写。 */
  const editOpenRef = useRef(false);
  /**
   * 头像没能传上去时的一句说明。
   *
   * 原来失败就直接 fall through 到 data URI，**一个字都不说** —— 用户看到头像
   * 换好了，以为存住了；实际上那只是一段本机 data URI，换台设备就没有。
   * 而且「没传上去」这句话只有在服务端明确拒绝时才说得出口（见 writeOutcome）。
   */
  const [avatarNote, setAvatarNote] = useState<string | null>(null);

  /**
   * Handle a user-picked avatar file:
   * 1. Try the backend upload (preferred — survives device switch).
   * 2. On failure / no backend, fall back to a base64 data URI so the
   *    legacy flow keeps working offline.
   * The chosen URL is stashed in `editForm.avatar`; `handleSaveProfile`
   * commits it to local state + localStorage when the user taps "保存".
   */
  /** 表单按当前 user 归位。打开与取消都用它。 */
  const resetEditForm = () => {
    setEditForm({
      name: user.name,
      degree: user.degree || '',
      bio: user.bio || '',
      avatar: user.avatar || initialAvatar(user.id || 'me', user.name),
    });
    setAvatarNote(null);
  };

  /**
   * 关掉编辑资料。
   *
   * 原来只是 `setIsEditOpen(false)`，表单一个字不动 —— 于是「关闭」并不等于
   * 取消：没保存的改动（包括刚换的头像）还留在那儿，下次打开又是它。
   * 现在关掉就还原，并且把还挂着的那次选图作废。
   */
  const closeEdit = () => {
    avatarPickRef.current += 1;     // 让还在路上的那次结果失效
    editOpenRef.current = false;
    setAvatarBusy(false);
    resetEditForm();
    setIsEditOpen(false);
  };

  useEffect(() => { editOpenRef.current = isEditOpen; }, [isEditOpen]);

  const handleAvatarPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset so the same file can be re-picked after cancel.
    if (e.target) e.target.value = '';
    if (!file) return;
    const pickId = ++avatarPickRef.current;
    /** 这次选图的结果还算不算数：没有更新的选择、弹窗还开着。 */
    const stillCurrent = () => avatarPickRef.current === pickId && editOpenRef.current;
    setAvatarNote(null);
    setAvatarBusy(true);
    try {
      if (isImageBackendConfigured()) {
        const uploaded = await uploadImage(file, 'avatar');
        if (!stillCurrent()) return;          // 用户已经离开或又选了别的
        if (!failed(uploaded)) {
          setAvatarNote(null);
          setEditForm(prev => ({ ...prev, avatar: uploaded.data.url }));
          return;
        }
        setAvatarNote(didNotHappen(uploaded.reason)
          ? `${failureMessage(uploaded.reason, '上传头像')}这张头像只在这台设备上，换台设备就看不到了。`
          : `${failureMessage(uploaded.reason, '上传头像')}是否已经传上去还不确定；先按本机这张显示，保存后再看一眼。`);
        // 无论哪种，都留下本机这张，不把用户选的图丢掉
      }
      const dataUri = await readAsDataURI(file);
      if (!stillCurrent()) return;            // 读图也是异步的，同样要核一次
      if (dataUri) setEditForm(prev => ({ ...prev, avatar: dataUri }));
    } finally {
      /* 只有还算数的那一次才收掉转圈；旧的那次收了会把新的转圈也关掉 */
      if (avatarPickRef.current === pickId) setAvatarBusy(false);
    }
  };

  const handleSaveProfile = () => {
    // 1) Optimistically reflect the change in the UI and close the modal —
    //    the avatar upload already succeeded, so the user-perceived "save"
    //    should not block on the metadata sync.
    const nextUser = { ...user, ...editForm };
    setUser(nextUser);
    try {
      const raw = localStorage.getItem('amas_current_user');
      const stored = raw ? JSON.parse(raw) : {};
      localStorage.setItem('amas_current_user', JSON.stringify({ ...stored, ...nextUser }));
    } catch { /* localStorage full / unavailable — ignore */ }
    setIsEditOpen(false);

    // 2) Persist to the server so the change survives a reload AND a device
    //    switch (the local + IDB cache alone wouldn't follow the user to a
    //    new device). Skip when there's no access token — that's the legacy
    //    mock-user path used by the screenshot/demo flow, which never had a
    //    server-side account to PATCH.
    if (!getAccessToken()) return;
    /* 这次保存算在谁头上。下面要等网络，回来时可能已经换了账号 ——
       那时这句提示会弹给**新账号**的人看，而他什么都没保存过。 */
    const owner = getCurrentUser()?.id ?? null;
    updateMe({
      name: editForm.name,
      degree: editForm.degree,
      bio: editForm.bio,
      avatar: editForm.avatar,
    }).catch((err: unknown) => {
      if ((getCurrentUser()?.id ?? null) !== owner) return;   // 换人了，别打扰他
      /* 本机状态保留用户的意图（头像文件本身已经传上去了），不因为一次
         元数据 PATCH 失败就把看得见的改动退回去。
         但**话不能说死**：原来一律「保存失败，仅本地生效」——
         「仅本地生效」是对服务端的断言，而网络断了 / 5xx 的时候
         它可能已经存下了（判据见 services/writeOutcome.ts）。 */
      const status = (err as { status?: unknown })?.status;
      const reason = classifyFailure(typeof status === 'number' ? status : undefined);
      setPushToast(didNotHappen(reason)
        ? `${failureMessage(reason, '保存资料')}改动只在这台设备上生效了。`
        : `${failureMessage(reason, '保存资料')}是否已经保存到服务器还不确定；本机先按你改的显示。`);
    });
  };

  // --- Real account data ---------------------------------------------------
  // Library favorites, friend count and per-course progress come from the
  // backend. In the local/demo path (no access token) we skip the calls and
  // fall back to what we already have client-side (favoriteCourseIds is real).
  /* 「收藏图书」原本只认后端：没有 access token 时下面那个 effect 直接
     return，于是本地模式下这个数永远是 0 —— 用户刚在图书馆收藏了几本，
     回到这里还是 0，两个页面各查各的本来也对不上。
     改为读图书馆那份共享 store；后端有数据时由它灌进去，服务端说了算。 */
  const libraryFavorites = useLibraryFavorites();
  const libFavCount = libraryFavorites.size;
  /**
   * 好友数：**问到了才有数**。
   *
   * 原来是 `useState(0)` + `listFriends().catch(() => [])` —— 没配后端 / 没登录时
   * 那个 effect 直接 return，请求失败时 catch 回空数组，两种情况下卡片都显示
   * 一个笃定的「0」。可我们根本没问到。
   * （`listFriends` 现在带原因回来，服务层不再拿空清单冒充「没有好友」。）
   */
  const [friendCount, setFriendCount] = useState<number | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, ProgressEntry>>({});
  const [statsLoading, setStatsLoading] = useState(() => !!getAccessToken());
  useEffect(() => {
    if (!getAccessToken()) return;
    let cancelled = false;
    (async () => {
      /* 发起时记下是谁：这一趟回来时可能已经换了人。 */
      const owner = getScopedIdentity();
      const [favs, friends, prog] = await Promise.all([
        libListFavorites().catch(() => [] as string[]),
        listFriends().catch(() => apiFail('network')),
        listMyProgress().catch(() => apiFail('network')),
      ]);
      if (cancelled) return;
      seedLibraryFavorites(favs, owner);   // 空数组不覆盖本地已有的
      /* 问到了才写数；没问到就留 null，卡片显示「—」而不是 0。 */
      setFriendCount(failed(friends) ? null : friends.data.length);
      /* 没问到就当作空：卡片上的统计按「问到了才写数」的老规矩走（C-018） */
      setProgressMap(failed(prog) ? {} : prog.data);
      setStatsLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  // Resolve the user's favorited courses to real titles + live progress.
  const courseList = courses && courses.length ? courses : MOCK_COURSES;
  const favCourses = courseList
    .filter((c) => favoriteCourseIds.includes(c.id))
    .map((c) => ({ ...c, progress: progressMap[c.id]?.progress ?? c.progress ?? 0 }));
  // Real learning summary across favorited courses.
  const inProgressCount = favCourses.filter((c) => c.progress > 0 && c.progress < 100).length;
  const completedCount = favCourses.filter((c) => c.progress >= 100).length;

  const roleKey = (user?.role as string) || 'student';
  const role = ROLE_META[roleKey] || ROLE_META.student;
  const isAdmin = roleKey === 'admin' || roleKey === 'dean';
  const avatarSrc = user?.avatar || initialAvatar(user?.id || 'me', user?.name || 'AMAS');

  // Stat cards: each is real and tappable, jumping to the relevant tab.
  const stats = [
    { icon: BookMarked, tint: 'emerald', value: favoriteCourseIds.length, label: '收藏课程', to: ViewState.COURSES },
    { icon: Heart, tint: 'rose', value: libFavCount, label: '收藏图书', to: ViewState.LIBRARY },
    /* 没问到就是 null —— 下面渲染成「—」，不写一个假的 0。 */
    { icon: Users, tint: 'blue', value: friendCount, label: '我的好友', to: ViewState.COMMUNITY },
  ] as const;
  const tintMap: Record<string, string> = {
    emerald: 'bg-emerald-50 text-emerald-700',
    rose: 'bg-rose-50 text-rose-700',
    blue: 'bg-blue-50 text-blue-700',
  };

  // Quick links to real feature views (everyone).
  const quickLinks = [
    { icon: Sparkles, label: '口袋神学', desc: '每天几分钟的神学微课', to: ViewState.POCKET_THEOLOGY, tint: 'text-violet-600 bg-violet-50' },
    { icon: Megaphone, label: '校园公告', desc: '最新通知与活动', to: ViewState.ALL_ANNOUNCEMENTS, tint: 'text-amber-700 bg-amber-50' },
    { icon: Building2, label: '学院介绍', desc: '关于 AMAS 与院系', to: ViewState.COLLEGE_OVERVIEW, tint: 'text-sky-700 bg-sky-50' },
    { icon: Handshake, label: '招生合作', desc: '教会与机构合作', to: ViewState.COOPERATION, tint: 'text-teal-700 bg-teal-50' },
  ];

  // Admin/dean-only management entries (reuse the real views, which expose
  // their management UI when the signed-in user is an admin).
  const adminLinks = [
    ...(features.courseEditing
      ? [{ icon: GraduationCap, label: '课程管理', desc: '新增 / 编辑课程与章节', to: ViewState.COURSES, tint: 'text-indigo-600 bg-indigo-50' }]
      : []),
    { icon: LibraryIcon, label: '图书管理', desc: '维护图书馆藏书', to: ViewState.LIBRARY, tint: 'text-cyan-600 bg-cyan-50' },
    { icon: Megaphone, label: '公告管理', desc: '发布与管理校园公告', to: ViewState.ALL_ANNOUNCEMENTS, tint: 'text-amber-700 bg-amber-50' },
  ];

  // NOTE: these modals are plain JSX values (not `() => (...)` components).
  // Rendering a locally-defined component via <Modal/> remounts it on every
  // keystroke (new function identity each render), which drops input focus.
  // As JSX values they reconcile in place, so typing keeps focus.
  const editProfileModal = (
    <div className={`fixed inset-0 ${MODAL_LAYER} bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in`}>
      <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl relative animate-scale-in">
         <div className="flex justify-between items-center mb-6">
           <h3 className="text-lg font-bold text-slate-900">编辑资料</h3>
           {/* 34×34 图标键：`before:` 透明伪元素把热区补到 46×46，视觉与布局都不变。
               原本还没有可访问名称 —— 读屏念到的是一个没名字的按钮。 */}
           <button
             onClick={closeEdit}
             aria-label="关闭"
             className="relative p-2 bg-slate-50 rounded-full text-slate-500 before:absolute before:-inset-[6px] before:content-['']"
           ><X size={18}/></button>
         </div>
         {/* Avatar picker: a circular preview with a camera icon overlay.
             Tapping anywhere on the circle opens the system file picker.
             Hidden <input> is kept inside the modal so refs resolve while
             the modal is mounted. */}
         <div className="flex justify-center mb-5">
           <button
             type="button"
             onClick={() => avatarInputRef.current?.click()}
             className="relative w-20 h-20 rounded-full overflow-hidden bg-slate-100 active:scale-95 transition-transform"
             disabled={avatarBusy}
             aria-label="更换头像"
           >
             <img src={editForm.avatar} className="w-full h-full object-cover" alt="avatar preview" />
             <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-100">
               <Camera size={20} className="text-white drop-shadow-md" />
             </div>
             {avatarBusy && (
               <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white text-[12px] font-bold">
                 上传中…
               </div>
             )}
           </button>
           <input
             ref={avatarInputRef}
             type="file"
             accept="image/*"
             className="hidden"
             onChange={handleAvatarPick}
           />
           {avatarNote && (
             <p role="status" className="mt-2 text-[12px] text-amber-700 leading-relaxed text-center px-2">
               {avatarNote}
             </p>
           )}
         </div>
         <div className="space-y-4">
            <div>
               {/* 三个字段本来就有可见 label，只是没关联 —— 读屏念到的是无名输入框。
                   用 htmlFor/id 关联比补 aria-label 好：可见文字就是它真正的名字。
                   py-2.5 量出来 42 高，补到 py-3（46）。 */}
               <label htmlFor="profile-edit-name" className="block text-xs font-bold text-slate-600 mb-1">姓名/ID</label>
               <input
                 id="profile-edit-name"
                 type="text"
                 value={editForm.name}
                 onChange={(e) => setEditForm({...editForm, name: e.target.value})}
                 className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm focus:ring-2 focus:ring-blue-900 outline-none"
               />
            </div>
            <div>
               <label htmlFor="profile-edit-degree" className="block text-xs font-bold text-slate-600 mb-1">学位</label>
               <input
                 id="profile-edit-degree"
                 type="text"
                 value={editForm.degree}
                 onChange={(e) => setEditForm({...editForm, degree: e.target.value})}
                 className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm focus:ring-2 focus:ring-blue-900 outline-none"
               />
            </div>
            <div>
               <label htmlFor="profile-edit-bio" className="block text-xs font-bold text-slate-600 mb-1">个人简介</label>
               <textarea
                 id="profile-edit-bio"
                 value={editForm.bio}
                 onChange={(e) => setEditForm({...editForm, bio: e.target.value})}
                 rows={3}
                 maxLength={120}
                 placeholder="一句话介绍自己，例如人生经文或服事方向"
                 className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-blue-900 outline-none resize-none"
               />
               <p className="text-[12px] text-slate-500 mt-1 text-right">{editForm.bio.length}/120</p>
            </div>
         </div>
         <button
           onClick={handleSaveProfile}
           disabled={avatarBusy}
           className="w-full bg-blue-900 text-white font-bold py-3 rounded-xl shadow-md mt-6 flex items-center justify-center disabled:opacity-60"
         >
           <Save size={18} className="mr-2" /> 保存
         </button>
      </div>
    </div>
  );

  const settingsModal = (
    <div className={`fixed inset-0 ${MODAL_LAYER} bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in`}>
      <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl relative animate-scale-in max-h-[85vh] overflow-y-auto">
         <div className="flex justify-between items-center mb-6">
           <div className="flex items-center">
             {settingsPanel !== 'menu' && (
               /* 28×28 且没有名称。向左扩 9px 落在弹窗自己的 p-6 内边距里。 */
               <button
                 onClick={() => setSettingsPanel('menu')}
                 aria-label="返回"
                 className="relative mr-2 p-1.5 rounded-full text-slate-600 hover:bg-slate-100 before:absolute before:-inset-[9px] before:content-['']"
               >
                 <ChevronRight size={16} className="rotate-180" />
               </button>
             )}
             <h3 className="text-lg font-bold text-slate-900">
               {settingsPanel === 'menu' ? '设置' : settingsPanel === 'password' ? '修改密码' : settingsPanel === 'privacy' ? '隐私设置' : '关于 AMAS'}
             </h3>
           </div>
           {/* 34×34 且没有可访问名称，与编辑资料弹窗那个是同一处毛病。 */}
           <button
             onClick={closeSettings}
             aria-label="关闭"
             className="relative p-2 bg-slate-50 rounded-full text-slate-500 before:absolute before:-inset-[6px] before:content-['']"
           ><X size={18}/></button>
         </div>

         {settingsPanel === 'menu' && (
           <div className="space-y-2">
              {/* Language switcher — persists to localStorage and reloads so the
                  new translations take effect across every component that
                  pulled t(...) on first render. */}
              <div className="w-full px-4 py-3 rounded-xl border border-slate-100 flex items-center justify-between">
                <span className="text-sm font-medium">语言 / Language</span>
                <div className="flex bg-slate-100 p-0.5 rounded-lg text-[12px] font-bold">
                  <button
                    onClick={() => handleLanguageChange('zh-CN')}
                    className={`px-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors ${currentLang === 'zh-CN' ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600'}`}
                  >中文</button>
                  <button
                    onClick={() => handleLanguageChange('en')}
                    className={`px-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors ${currentLang === 'en' ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600'}`}
                  >English</button>
                </div>
              </div>
              {/* Push notifications opt-in. On native (iOS/Android) toggling
                  on prompts for OS permission and posts the device token to
                  /api/push/register. On web it's a graceful no-op — the
                  permission probe returns 'unknown' and the register call
                  falls through without throwing. */}
              <div className="w-full px-4 py-3 rounded-xl border border-slate-100 flex items-center justify-between">
                <div className="flex-1 mr-3">
                  <p className="text-sm font-medium">推送通知</p>
                  <p className="text-[12px] text-slate-500 mt-0.5">课程更新、公告与好友消息提醒</p>
                </div>
                <button
                  onClick={() => handleTogglePush(!pushEnabled)}
                  disabled={pushBusy}
                  /* 开关视觉就该是 40×24 这么小，画大反而不像开关；
                     用伪元素把热区扩到 60×44，左右上下都落在这一行自己的内边距里。 */
                  className="relative w-10 h-6 rounded-full transition-colors disabled:opacity-60 before:absolute before:-inset-[10px] before:content-['']"
                  style={{ background: pushEnabled ? '#04285F' : '#E5E7EB' }}
                  aria-pressed={pushEnabled}
                  aria-label="推送通知"
                >
                  <span className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all" style={{ left: pushEnabled ? '18px' : '2px' }} />
                </button>
              </div>
              {/* 两件不一样的事，分开说：
                  ① 开关这个选择没能存到本机（注册本身是成了的）
                  ② 关掉之后，学院那边的注册记录撤没撤掉 */}
              {pushSaveFailed && (
                <p role="status" className="px-1 text-[12px] font-semibold text-rose-700 leading-relaxed">
                  这个开关没能存到这台设备上（浏览器存储可能已满或处于隐私模式），重开 App 会回到上一次保存的状态。
                </p>
              )}
              {pushRevokeNote && (
                <p role="status" className="px-1 text-[12px] font-semibold text-amber-700 leading-relaxed">
                  {pushRevokeNote}
                </p>
              )}
              {features.passwordChange ? (
                <button onClick={() => setSettingsPanel('password')} className="w-full text-left px-4 py-3 rounded-xl hover:bg-slate-50 text-sm font-medium border border-slate-100 transition-colors flex items-center justify-between">
                  <span>修改密码</span><ChevronRight size={14} className="text-slate-300" />
                </button>
              ) : (
                <p className="px-4 py-3 rounded-xl border border-slate-100 text-sm text-slate-600">要修改密码，请联系教务处。App 里暂时不能自己改。</p>
              )}
              <button onClick={() => setSettingsPanel('privacy')} className="w-full text-left px-4 py-3 rounded-xl hover:bg-slate-50 text-sm font-medium border border-slate-100 transition-colors flex items-center justify-between">
                <span>隐私设置</span><ChevronRight size={14} className="text-slate-300" />
              </button>
              <button onClick={() => setSettingsPanel('about')} className="w-full text-left px-4 py-3 rounded-xl hover:bg-slate-50 text-sm font-medium border border-slate-100 transition-colors flex items-center justify-between">
                <span>关于 AMAS</span><ChevronRight size={14} className="text-slate-300" />
              </button>
              <button onClick={onLogout} className="w-full text-left px-4 py-3 rounded-xl hover:bg-rose-50 text-sm font-medium border border-rose-100 text-rose-700 transition-colors mt-4">退出登录</button>
           </div>
         )}

         {settingsPanel === 'password' && (
           <div className="space-y-3">
             {/* 三个框原本只有 placeholder —— 一开始输入就消失，读屏用户此后
                 分不清自己在填哪一个（而且这是改密码，填错框后果不小）。
                 补 aria-label；py-2.5 量出来 42 高，补到 py-3（46）。 */}
             <input type="password" value={pwForm.current} onChange={(e) => setPwForm({...pwForm, current: e.target.value})} aria-label="当前密码" placeholder="当前密码" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-900" />
             <input type="password" value={pwForm.next} onChange={(e) => setPwForm({...pwForm, next: e.target.value})} aria-label="新密码（至少 8 位）" placeholder="新密码（至少 8 位）" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-900" />
             <input type="password" value={pwForm.confirm} onChange={(e) => setPwForm({...pwForm, confirm: e.target.value})} aria-label="确认新密码" placeholder="确认新密码" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-900" />
             {pwError && <p className="text-xs text-rose-700 font-semibold">{pwError}</p>}
             {pwSaved && <p className="text-xs text-emerald-700 font-semibold">密码已更新</p>}
             <button onClick={handleChangePassword} disabled={pwBusy} className="w-full bg-blue-900 text-white font-bold py-3 rounded-xl mt-2 disabled:opacity-60">{pwBusy ? '保存中…' : '保存'}</button>
           </div>
         )}

         {settingsPanel === 'privacy' && (
           <div className="space-y-2">
             <PrivacyPanel user={user} />
             {features.privacyToggles && (<>
             {[
               { key: 'showProfile', label: '公开我的资料', desc: '其他校友可查看你的姓名、学位与简介' },
               { key: 'showProgress', label: '公开学习进度', desc: '我的进度在校友圈可见' },
               { key: 'allowDM', label: '允许私信', desc: '陌生校友可以直接发消息' },
               { key: 'showOnline', label: '显示在线状态', desc: '其他人可看到你是否在线' },
             ].map(opt => (
               <div key={opt.key} className="flex items-center justify-between px-4 py-3 rounded-xl border border-slate-100">
                 <div className="flex-1 mr-3">
                   <p className="text-sm font-semibold text-slate-800">{opt.label}</p>
                   <p className="text-[12px] text-slate-500 mt-0.5">{opt.desc}</p>
                 </div>
                 <button aria-label={opt.label} onClick={() => togglePrivacy(opt.key)} className="tap relative w-10 h-6 rounded-full transition-colors" style={{ background: privacy[opt.key] ? '#04285F' : '#E5E7EB' }}>
                   <span className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all" style={{ left: privacy[opt.key] ? '18px' : '2px' }} />
                 </button>
               </div>
             ))}
             {/* 设了却没存上、用户还以为关掉了，是这一类设置最坏的失败方式。 */}
             {privacySaveFailed && (
               <p role="status" className="mt-3 text-[12px] font-semibold text-rose-700 leading-relaxed px-1">
                 这项设置没能保存到这台设备（浏览器存储可能已满或处于隐私模式），下次打开会回到原来的状态。
               </p>
             )}
             {/* 这几个开关只影响这台设备上的界面，本版还没有服务端的隐私策略。 */}
             <p className="mt-3 text-[12px] text-slate-500 leading-relaxed px-1">
               这些选项保存在本机，按登录身份分开存放；本版尚未接通服务端的隐私策略。
             </p>
             </>)}
           </div>
         )}

         {settingsPanel === 'about' && (
           <div className="space-y-3 text-sm text-slate-700">
             <div className="flex items-center mb-2">
               <div className="w-12 h-12 rounded-2xl bg-[#04285F] flex items-center justify-center text-[#E8C98C] font-serif font-bold text-xl mr-3">A</div>
               <div>
                 <p className="font-bold text-slate-900">{SCHOOL.name}</p>
                 <p className="text-xs text-slate-600">{SCHOOL.nameEn}</p>
               </div>
             </div>
             <p className="text-[12px] leading-relaxed">装备亚洲教会的下一代宣教士与牧者，提供圣经神学、宣教学、实践神学等全面课程。</p>
             <div className="border-t border-slate-100 pt-3 space-y-1.5 text-[12px]">
               <div className="flex justify-between"><span className="text-slate-500">版本</span><span className="font-semibold">1.0.0 Beta</span></div>
               <div className="flex justify-between"><span className="text-slate-500">联系邮箱</span><span className="font-semibold">{SCHOOL.email}</span></div>
               {SCHOOL.website && <div className="flex justify-between"><span className="text-slate-500">官方网站</span><span className="font-semibold">{SCHOOL.website}</span></div>}
             </div>
           </div>
         )}
      </div>
    </div>
  );

  return (
    <div className="pb-24 min-h-screen bg-[#F7F9FC]">
      {isEditOpen && editProfileModal}
      {isSettingsOpen && settingsModal}
      {/* Push toggle toast — top-center, auto-dismissed by the effect above.
          Lives outside the modal so it's still visible if the user has the
          settings sheet open when the toggle resolves. */}
      {pushToast && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[60] bg-slate-900 text-white text-xs font-semibold px-4 py-2 rounded-full shadow-lg animate-fade-in">
          {pushToast}
        </div>
      )}

      {/* Header — role-aware identity */}
      <div className="relative bg-[#0F172A] rounded-b-[2rem] overflow-hidden" style={{ paddingTop: 'var(--safe-top)', paddingBottom: 48 }}>
        <div className="absolute inset-0 bg-gradient-to-b from-blue-900/40 to-transparent"></div>

        <button
          onClick={() => setIsSettingsOpen(true)}
          className="absolute right-6 p-2 text-white/70 hover:text-white transition-colors z-10 before:absolute before:-inset-1 before:content-['']"
          style={{ top: 'calc(var(--safe-top) + 4px)' }}
          aria-label="设置"
        >
          <Settings size={22} />
        </button>

        <div className="relative px-6 pt-12 flex items-center space-x-4">
          <div className="relative">
            <div className="w-20 h-20 rounded-full border-[3px] border-white/20 flex items-center justify-center p-1 bg-[#1E293B]">
              <img src={avatarSrc} className="w-full h-full rounded-full object-cover" alt="avatar" />
            </div>
            {/* 28×28 的头像角标。伪元素的 inset 是按 padding box 量的，
                border-2 那 4px 不算在内，所以要 11px 才够 24+22=46（9px 只到 42）。 */}
            <button
              onClick={() => { resetEditForm(); setIsEditOpen(true); }}
              className="absolute bottom-0 right-0 bg-blue-600 text-white p-1.5 rounded-full border-2 border-[#0F172A] shadow-md hover:bg-blue-500 transition-transform active:scale-90 before:absolute before:-inset-[11px] before:content-['']"
              aria-label="编辑资料"
            >
              <Edit2 size={12} />
            </button>
          </div>
          <div className="text-white min-w-0">
            <h2 className="text-2xl font-bold tracking-tight truncate">{user.name}</h2>
            <div className="mt-1.5 flex items-center flex-wrap gap-1.5">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[12px] font-bold ${role.accent}`}>{role.label}</span>
              {user.degree && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[12px] font-bold text-white/80">{user.degree}</span>
              )}
            </div>
            {user.studentId && <p className="text-[12px] text-white/50 mt-1.5">学号 {user.studentId}</p>}
          </div>
        </div>
        {user.bio && (
          <p className="relative px-6 mt-3 text-[12px] leading-relaxed text-white/70 line-clamp-2">{user.bio}</p>
        )}
      </div>

      {/* Real, tappable stats */}
      <div className="px-6 -mt-10 relative z-10">
        <div className="grid grid-cols-3 gap-3">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.label}
                onClick={() => go(s.to)}
                aria-label={s.value === null
                  ? `${s.label}：这次没能问到服务器，点开去看`
                  : `${s.label} ${s.value}`}
                className="bg-white p-4 rounded-2xl shadow-[0_4px_20px_rgba(0,0,0,0.05)] border border-slate-100 flex flex-col items-center active:scale-95 transition-transform"
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${tintMap[s.tint]}`}>
                  <Icon size={16} />
                </div>
                {statsLoading ? (
                  <span className="my-1 h-4 w-6 rounded bg-slate-100 animate-pulse" />
                ) : s.value === null ? (
                  /* 没问到就写「—」。原来这里会显示一个笃定的 0 ——
                     没配后端 / 请求失败时那是一句我们没有依据的断言。 */
                  <span
                    className="text-lg font-black text-slate-300"
                    title={`${s.label}：这次没能问到服务器`}
                  >—</span>
                ) : (
                  <span className="text-lg font-black text-slate-800"><AnimatedCounter end={s.value} /></span>
                )}
                <span className="text-[12px] text-slate-500 font-bold mt-0.5">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Growth archetype — synced with 定制化神学 profile (shared engine) */}
      <div className="px-6 mt-6">
        <div className="bg-white p-5 rounded-[2rem] shadow-[0_4px_20px_rgba(0,0,0,0.05)] border border-slate-100">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center space-x-2">
              <div className="w-1 h-4 bg-blue-900 rounded-full"></div>
              <h3 className="font-bold text-slate-800 text-sm">我的事奉倾向</h3>
            </div>
            {/* 11px 纯文字入口实测只有 56×17。padding 撑到 44+，再用等量负 margin
                把布局高度还原 —— 视觉一模一样，热区变成 56×45。
                向上吃的是卡片自己的 p-5 内边距，向下只吃 8px（这一行 mb-3 有 12px），
                所以扩出来的热区碰不到下面任何一个可点元素。 */}
            <button onClick={() => go(ViewState.CUSTOM_THEOLOGY)} className="min-h-[44px] -mt-5 pt-5 -mb-2 pb-2 text-[12px] font-bold text-blue-900 flex items-center active:opacity-60">
              {growthRole ? '查看档案' : '开始评估'}<ChevronRight size={12} />
            </button>
          </div>
          {growthRole ? (
            <button onClick={() => go(ViewState.CUSTOM_THEOLOGY)} className="w-full min-h-[44px] text-left flex items-center gap-3 active:opacity-70 transition-opacity">
              <img
                src={archImg(growthRole.primary.key)}
                alt={growthRole.primary.label}
                className="w-16 rounded-xl border border-slate-100 shrink-0"
                loading="lazy"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-base font-black text-slate-800">{growthRole.combined}</span>
                  <span
                    className="text-[12px] font-bold px-1.5 py-0.5 rounded-full"
                    style={{
                      color: growthRole.prelim ? '#B45309' : '#8A6519',
                      background: growthRole.prelim ? '#FFFBEB' : '#FBF6EA',
                      border: `1px solid ${growthRole.prelim ? '#FCD34D' : 'rgba(201,154,69,.4)'}`,
                    }}
                  >
                    {growthRole.prelim ? '精简版' : '完整版'}
                  </span>
                </div>
                <p className="text-[12px] text-slate-500 mt-0.5 leading-relaxed">{growthRole.primary.core}</p>
                <p className="text-[12px] text-slate-500 mt-1">
                  主要倾向 {growthRole.primary.label} {growthRole.primaryScore} · 次要 {growthRole.secondary.label}
                  {growthRole.prelim && ' · 完成完整版后更新'}
                </p>
              </div>
            </button>
          ) : (
            <button onClick={() => go(ViewState.CUSTOM_THEOLOGY)} className="w-full min-h-[44px] text-left flex items-center gap-3 active:opacity-70">
              <div className="w-10 h-10 rounded-xl bg-blue-900 text-amber-200 flex items-center justify-center shrink-0"><Sparkles size={18} /></div>
              <p className="text-[12px] text-slate-500 leading-relaxed">完成事奉倾向画像（精简版 · 30 题），看看你在 12 项事奉倾向中的组合。</p>
            </button>
          )}
        </div>
      </div>

      {/* My learning — real progress on favorited courses */}
      <div className="px-6 mt-6">
        <div className="bg-white p-5 rounded-[2rem] shadow-[0_4px_20px_rgba(0,0,0,0.05)] border border-slate-100">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center space-x-2">
              <div className="w-1 h-4 bg-blue-900 rounded-full"></div>
              <h3 className="font-bold text-slate-800 text-sm">我的学习</h3>
            </div>
            {/* 同上。这一行 mb-1 只有 4px，向下扩出来的 8px 落在下面那行统计文字上，
                那是纯文本、不可点，因此仍然不会抢走任何控件的热区。 */}
            <button onClick={() => go(ViewState.COURSES)} className="min-h-[44px] -mt-5 pt-5 -mb-2 pb-2 text-[12px] font-bold text-blue-900 flex items-center active:opacity-60">
              全部课程<ChevronRight size={12} />
            </button>
          </div>
          {favCourses.length > 0 && (
            <p className="text-[12px] text-slate-500 font-medium mb-4">
              收藏 {favCourses.length} 门 · 进行中 {inProgressCount} · 已完成 {completedCount}
            </p>
          )}
          {favCourses.length > 0 ? (
            <div className="space-y-4">
              {favCourses.slice(0, 4).map((c) => (
                <button key={c.id} onClick={() => openCourse(c.id)} className="w-full text-left block active:opacity-70 transition-opacity">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-semibold text-slate-700 truncate pr-2">{c.title}</span>
                    <span className="text-[12px] font-bold text-slate-500 shrink-0">{Math.round(c.progress)}%</span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-blue-700 to-blue-900 rounded-full transition-all duration-700"
                      style={{ width: `${Math.min(100, Math.max(0, c.progress))}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-6 flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-50 flex items-center justify-center mb-3">
                <BookMarked size={22} className="text-slate-300" />
              </div>
              <p className="text-sm font-semibold text-slate-500">还没有收藏课程</p>
              <p className="text-[12px] text-slate-500 mt-1 mb-4">在课程页收藏后，学习进度会显示在这里</p>
              <button onClick={() => go(ViewState.COURSES)} className="px-5 min-h-[44px] bg-blue-900 text-white text-sm font-bold rounded-xl active:scale-95 transition-transform">
                去逛课程
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Admin / dean management entries */}
      {isAdmin && (
        <div className="px-6 mt-6">
          <div className="flex items-center space-x-2 px-1 mb-3">
            <div className="w-1 h-4 bg-amber-500 rounded-full"></div>
            <h3 className="font-bold text-slate-800 text-sm">教务管理</h3>
          </div>
          <div className="space-y-2.5">
            {adminLinks.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  onClick={() => go(item.to)}
                  className="w-full bg-white p-4 rounded-2xl border border-slate-100 shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex items-center justify-between hover:bg-slate-50 active:scale-[0.99] transition-all"
                >
                  <div className="flex items-center space-x-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${item.tint}`}><Icon size={18} /></div>
                    <div className="text-left">
                      <p className="text-sm font-bold text-slate-700">{item.label}</p>
                      <p className="text-[12px] text-slate-500 mt-0.5">{item.desc}</p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-300" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick links to real feature views */}
      <div className="px-6 mt-6">
        <div className="flex items-center space-x-2 px-1 mb-3">
          <div className="w-1 h-4 bg-blue-900 rounded-full"></div>
          <h3 className="font-bold text-slate-800 text-sm">快捷入口</h3>
        </div>
        <div className="space-y-2.5">
          {quickLinks.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                onClick={() => go(item.to)}
                className="w-full bg-white p-4 rounded-2xl border border-slate-100 shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex items-center justify-between hover:bg-slate-50 active:scale-[0.99] transition-all"
              >
                <div className="flex items-center space-x-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${item.tint}`}><Icon size={18} /></div>
                  <div className="text-left">
                    <p className="text-sm font-bold text-slate-700">{item.label}</p>
                    <p className="text-[12px] text-slate-500 mt-0.5">{item.desc}</p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-slate-300" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-6 mt-8">
        <button
          onClick={onLogout}
          className="w-full bg-rose-50 text-rose-700 py-4 rounded-2xl font-bold text-sm border border-rose-100 hover:bg-rose-100 transition-colors active:scale-[0.98] flex items-center justify-center space-x-2"
        >
          <LogOut size={18} />
          <span>退出神学院平台</span>
        </button>
      </div>
    </div>
  );
};

export default ProfileView;
