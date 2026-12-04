import React, { useState, useEffect, useRef } from 'react';
import { press } from './ui/press';
import CourseProgressNotice from './CourseProgressNotice';
import { ChevronLeft, ChevronDown, ChevronUp, Video, Lock, CheckCircle, FileText, Download, Clock, Share2, MoreHorizontal, BookOpen, AlertCircle, Heart, Flag, Link as LinkIcon, X, Edit2, Save, Image as ImageIcon, Upload, RefreshCw } from 'lucide-react';
import { Course, TheologyCategory } from '../types';
import { loadCourseContent, isLessonReady, type CourseContent, type Lesson } from '../services/courseContent';
import { getCourseRecord } from '../services/lessonRecord';
import LessonPlayer from './course/LessonPlayer';
import { canEditCourses, canManageCourseFiles } from '../services/permissions';
import { features } from '../services/features';
import { courseLink } from '../services/courseLink';
import { fetchRoles } from '../services/supabaseAuth';
import { initialAvatar } from '../services/imageFallback';
import {
  listCourseFiles,
  uploadCourseFile,
  downloadCourseFile,
  fetchCourseFileBytes,
  isBackendConfigured as isCoursesBackendConfigured,
  type CourseFile,
} from '../services/coursesService';
import {
  saveMaterial, listMaterials, readMaterialBlob, deleteMaterial,
  type MaterialMeta,
} from '../services/courseMaterialStore';
import { readScoped, writeScoped, appendScopedItem, getScopedIdentity } from '../services/scopedLocalStore';
import { failed, failureMessage, isRetryable, type FailureReason } from '../services/apiResult';
import { copyText, COPY_FAILED_HINT } from '../services/clipboard';

// Helper to compress images
const compressImage = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 600;
        const MAX_HEIGHT = 600;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        // Compress to JPEG at 60% quality
        resolve(canvas.toDataURL('image/jpeg', 0.6)); 
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

interface CourseDetailViewProps {
  course: Course;
  onUpdateCourse: (course: Course) => void;
  onBack: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  /** Logged-in user's role; gates the course-editing UI. */
  userRole?: string;
  /** Persist per-user lesson progress (count + %) up to App + backend. */
  onProgressChange?: (courseId: string, progress: number, completedLessons: number) => void;
  /**
   * 当前登录身份。**离线讲义列表要跟着它重读**。
   *
   * 原来这里只读一次 `getScopedIdentity()`（挂载时）。真实 Chrome 里复现出来的
   * 缺陷（scripts/verify-offline-materials-browser.mjs 第 5 项）：会话恢复慢半拍时，
   * 组件已经挂好、身份还是 null，列表读到空之后**再也不会重读** ——
   * 本机明明存着讲义，界面上一份都不显示。
   */
  currentUserId?: string | null;
}

// Per-user lesson progress: the user marks lessons complete; we recompute the
// completed-count + percentage and push them to onProgressChange, which App
// persists via setCourseProgress (per-user endpoint) and merges back on boot
// (App.tsx > listMyProgress). Per-lesson completion is reconstructed from the
// persisted count (sequential), since the backend stores a count, not per-id.
const CourseDetailView: React.FC<CourseDetailViewProps> = ({ course, onUpdateCourse, onBack, isFavorite, onToggleFavorite, userRole, onProgressChange, currentUserId }) => {
  const [activeTab, setActiveTab] = useState<'intro' | 'syllabus' | 'materials'>('syllabus');
  /* isPlaying / isPaused / showControls 三个 state 原来撑着一个什么都不播的
     播放器（spinner、停在 1/3 的进度条、写死的 04:20）。视频没接进来之前
     不演这一出，这三个也就没有对应的实体了。 */
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  
  // UI States for Header Actions
  const [showMenu, setShowMenu] = useState(false);
  /** 复制/分享之后那条提示。**内容按真实结果来**，不是一个恒定的「已复制」。 */
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [showDownloadToast, setShowDownloadToast] = useState(false);
  const [downloadFileName, setDownloadFileName] = useState("");
  /* 「我取回过哪些课件」是**私人记录**（透露学习轨迹），不是设备状态。
     原来存在全局键上，换个人登录就看见上一个人下过什么。按身份分桶。

     ⚠ 措辞：这个标记只能说明「App 把文件取回来了，并**尝试**交给系统保存」。
     `a.click()` 只是发起，不回执 —— 系统接没接手、有没有写到磁盘都不知道；
     原生外壳里 `<a download>` 还可能被直接忽略。所以界面上写「已取回」，
     不写「已下载」「已离线缓存」（那是两句没有凭据的话）。 */
  const [downloaded, setDownloaded] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(readScoped('amas_downloaded_files') || '[]')); }
    catch { return new Set(); }
  });
  const [reportModal, setReportModal] = useState(false);
  const [reportReason, setReportReason] = useState<string>('');
  const [reportSubmitted, setReportSubmitted] = useState(false);
  /** 这条举报有没有在本机记下来（它本来就送不出去，见 submitReport）。 */
  const [reportSaved, setReportSaved] = useState(false);
  
  // Edit State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState({
      title: course.title,
      instructor: course.instructor,
      thumbnail: course.thumbnail,
      category: course.category,
      thumbnailPreview: '' 
  });
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Scroll to top on mount
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [course.id]);

  // Sync edit form when course changes (e.g. from external updates)
  useEffect(() => {
    setEditForm({
      title: course.title,
      instructor: course.instructor,
      thumbnail: course.thumbnail,
      category: course.category,
      thumbnailPreview: '' 
    });
  }, [course]);

  const isAdmin = features.courseEditing && canEditCourses(userRole);
  // Material upload: professors (teacher) can contribute, students cannot.
  /* 课件的上传与删除走 `POST / DELETE /api/courses/:id/files`，两条都挂
     **requireAdmin**（见 backend/src/server.ts）。原来用的 `canUploadCourses`
     放行 teacher 与 dean —— 老师看得见上传入口，传上去吃 403。
     现在按服务端那份角色列表判（fetchRoles 走同一个 my_roles RPC）。

     **这只决定要不要显示入口，不是授权。** 服务端每次现查角色。 */
  const [serverRoles, setServerRoles] = useState<string[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchRoles().then(r => { if (!cancelled) setServerRoles(r); });
    return () => { cancelled = true; };
  }, []);
  const canUpload = canManageCourseFiles(serverRoles);

  /* 这门课自己的内容（content/courses/<课程编号>.md）。没有就是没有，不拿别的课顶替。
     content: undefined = 还在读；null = 这门课还没有内容文件。 */
  const [content, setContent] = useState<CourseContent | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    setContent(undefined);
    void loadCourseContent(course.id).then(
      c => { if (!cancelled) setContent(c); },
      () => { if (!cancelled) setContent(null); },
    );
    return () => { cancelled = true; };
  }, [course.id]);
  const lessons: Lesson[] = content?.lessons ?? [];

  /* 学完几节：账号里存的是一个数字，课节按顺序解锁，所以「学完」就是前 N 节。 */
  const [done, setDone] = useState(course.completedLessons || 0);
  useEffect(() => { setDone(course.completedLessons || 0); }, [course.id, course.completedLessons]);
  const totalLessons = lessons.length || course.totalLessons || 0;
  const completedCount = Math.min(done, lessons.length);
  const progressPct = totalLessons ? Math.round((completedCount / totalLessons) * 100) : 0;
  const statusOf = (lesson: Lesson) =>
    lesson.no <= completedCount ? 'completed' : lesson.no === completedCount + 1 ? 'in-progress' : 'locked';

  const setCompleted = (count: number) => {
    setDone(count);
    onProgressChange?.(course.id, totalLessons ? Math.round((count / totalLessons) * 100) : 0, count);
  };

  const toggleComplete = (lesson: Lesson, e: React.MouseEvent) => {
    e.stopPropagation(); // 不要顺带打开这一节
    setCompleted(statusOf(lesson) === 'completed' ? lesson.no - 1 : lesson.no);
  };

  const [openLesson, setOpenLesson] = useState<number | null>(null);
  const playing = openLesson === null ? undefined : lessons[openLesson - 1];
  /** 「继续学习」去的那一节：上次学到的优先，其次是第一节还没学完的。 */
  const resumeLesson = (() => {
    const last = getCourseRecord(course.id).lastLesson;
    const open = lessons.filter(l => isLessonReady(l) && statusOf(l) !== 'locked');
    return open.find(l => l.no === last && statusOf(l) !== 'completed')
      ?? open.find(l => statusOf(l) !== 'completed') ?? open[0];
  })();

  const flashToast = (text: string) => { setShareToast(text); setTimeout(() => setShareToast(null), 2500); };
  const handleLessonClick = (lesson: Lesson) => {
    if (statusOf(lesson) === 'locked') flashToast('学完上一节，这一节就会打开');
    else if (isLessonReady(lesson)) setOpenLesson(lesson.no);
    else flashToast('这一节还在筹备中');
  };

  // --- Real course materials (backend files) ------------------------------
  const [serverFiles, setServerFiles] = useState<CourseFile[]>([]);
  const [filesBusy, setFilesBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /**
   * 清单到底是「问到了、确实没有」，还是「根本没问到」。
   *
   * 原来 `listCourseFiles` 失败一律回 `[]`，这一页于是说
   * 「该课程暂无可下载资料」—— 没配后端、503、连不上、形状不对全被说成
   * 「这门课没有资料」。那是一句我们没有依据的断言。
   */
  const [filesState, setFilesState] = useState<{ kind: 'loading' | 'ok' } | { kind: 'failed'; reason: FailureReason }>({ kind: 'loading' });

  const refreshFiles = React.useCallback(async () => {
    setFilesState({ kind: 'loading' });
    const res = await listCourseFiles(course.id);
    if (failed(res)) {
      /* 拿不到就照实说，并且**不清掉**已经列出来的那份（离线保存的那一块
         另有自己的来源，见下面「离线可读」那一段）。 */
      setFilesState({ kind: 'failed', reason: res.reason });
      setServerFiles([]);
      return;
    }
    setServerFiles(res.data);
    setFilesState({ kind: 'ok' });
  }, [course.id]);

  useEffect(() => { refreshFiles(); }, [refreshFiles]);

  /**
   * 上传失败的现场：留着**刚才那个文件**与失败原因。
   *
   * 原来失败是一句 `alert('上传失败，请稍后重试。')` —— 三个毛病：
   *
   * ```
   * 原因说不清   503（数据面没配）跟 403（没权限）跟连不上，全是同一句话
   * 白劝人重试   403 / 501 重试多少次都一样
   * 文件丢了     picker 在发请求前就被清空了，重试得从头再选一遍文件
   * ```
   *
   * 现在把 File 对象留在手上（它就在内存里，重试直接重发同一份，
   * 不用再选一次），并且只在**重试有意义**的原因下给重试按钮。
   */
  const [uploadError, setUploadError] = useState<{ msg: string; file: File | null } | null>(null);

  const doUpload = async (file: File) => {
    setFilesBusy(true);
    try {
      const res = await uploadCourseFile(course.id, file);
      if (!failed(res)) {
        setUploadError(null);
        await refreshFiles();
        setDownloadFileName(`${file.name} 已上传`);
        setShowDownloadToast(true);
        setTimeout(() => setShowDownloadToast(false), 2500);
        return;
      }
      /* 照实说是哪一种失败。文件没有上传，本地也没有留副本 ——
         不能让人以为「已经传上去了，只是没显示」。 */
      setUploadError({
        msg: `${failureMessage(res.reason, '上传')}文件没有上传。`,
        file: isRetryable(res.reason) ? file : null,
      });
    } finally {
      setFilesBusy(false);
    }
  };

  const handlePickUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    setUploadError(null);
    await doUpload(file);
  };

  /**
   * 下载失败的现场：跟上传那边同一套。
   *
   * 原来是 `alert('下载失败，请稍后重试。')` —— 503 与 403 与连不上全是这一句，
   * 而 403 / 501 重试多少次都一样。另外**失败绝不能记「已下载」**：
   * 那个标记是给人看「我拿到过这份资料」的。
   */
  const [downloadError, setDownloadError] = useState<{ msg: string; file: CourseFile | null } | null>(null);

  const doDownload = async (f: CourseFile) => {
    setFilesBusy(true);
    try {
      const res = await downloadCourseFile(course.id, f.id, f.filename);
      if (!failed(res)) {
        setDownloadError(null);
        const next = new Set(downloaded); next.add(f.filename);
        setDownloaded(next);
        writeScoped('amas_downloaded_files', JSON.stringify(Array.from(next)));
        return;
      }
      setDownloadError({
        msg: `${failureMessage(res.reason, `下载 ${f.filename}`)}文件没有下载下来。`,
        file: isRetryable(res.reason) ? f : null,
      });
    } finally {
      setFilesBusy(false);
    }
  };

  const handleRealDownload = async (f: CourseFile) => {
    setDownloadError(null);
    await doDownload(f);
  };

  /* ── 讲义留在 App 里、离线也读得到 ─────────────────────────────────────
   *
   * 「已取回」说得再准，也只是「尝试交给系统保存」。这一段做的是另一件事：
   * 把字节写进本机（IndexedDB），**写完读回来逐字节比对**，比对过了才敢说
   * 「已离线保存」。没网的时候这份还在，打开读的就是当初那些字节。
   *
   * 授权一点没放宽：字节仍然来自 auth-gated 的 GET；存与读都按身份分桶，
   * 换个账号既列不到也读不出（services/courseMaterialStore.ts）。
   * 删除只有下面那颗按钮这一条路 —— 容量不够是拒绝新文件，不替用户清旧的。
   */
  const [offlineSaved, setOfflineSaved] = useState<MaterialMeta[]>([]);
  /** 正在保存哪一份（按 fileId）。 */
  const [offlineBusy, setOfflineBusy] = useState<string | null>(null);
  /** 每次点保存领一个号：只有最新那一次有权把「保存中…」收掉。 */
  const busySeqRef = useRef(0);
  /** 这一份的结果说明：成功不说话，失败才说，且说得出具体是哪一种。 */
  const [offlineNote, setOfflineNote] = useState<{ fileId: string; msg: string } | null>(null);

  /**
   * 这个实例还活着吗；现在这块屏幕是谁、哪门课。
   *
   * 下面几条链都要 `await`（取字节、读库）。回来的时候可能已经换了人、换了课、
   * 或者这块屏幕根本不在了 —— 那份结果就与现在这块屏幕无关：
   * **不写进别人的桶，也不画到别人的屏幕上。**
   */
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);
  const courseIdRef = useRef(course.id);
  useEffect(() => { courseIdRef.current = course.id; }, [course.id]);

  /* 依赖里带上 currentUserId：身份晚到（会话恢复）或换人之后要重读一次，
     否则界面停在「读到空的那一刻」，本机存着的讲义一份都不显示。
     真正读的仍然是 `getScopedIdentity()` —— 分桶的那一层只认它。 */
  const refreshOffline = React.useCallback(async () => {
    const owner = getScopedIdentity();
    const courseId = course.id;
    const list = await listMaterials(owner, courseId);
    /* 晚回来的那一份列表不许改写现在这块屏幕：甲的清单画到乙眼前，
       跟把甲的文件给乙看是一回事。 */
    if (!aliveRef.current) return;
    if (getScopedIdentity() !== owner) return;
    if (courseIdRef.current !== courseId) return;
    setOfflineSaved(list);
  }, [course.id, currentUserId]);

  useEffect(() => { void refreshOffline(); }, [refreshOffline]);

  const savedMeta = (fileId: string) => offlineSaved.find(m => m.fileId === fileId) || null;

  /** 保存失败时说什么。每一种都指名道姓，不并成一句「保存失败」。 */
  const offlineFailMsg = (reason: string, keptExisting: boolean): string => {
    if (reason === 'no-identity') return '还没有登录，没法把讲义存进这个账号里。文件没有保存。';
    if (reason === 'unavailable') return '这台设备的浏览器不让 App 存文件（隐私模式或系统太旧）。文件没有保存。';
    if (reason === 'quota') return '本机存放讲义的空间满了，这一份没有保存；已经存下的讲义一份没少，可以先删掉用不上的再试。';
    if (reason === 'verify-failed') {
      /* 提交协议是「先暂存、验过再提交」：没验过的字节进不了正式那一份，
         所以这条路上原来存的那一份一定还在（keptExisting 恒为 true）。
         留着这个分支是为了万一以后真出现「没保住」，话也说得出口。 */
      return keptExisting
        ? '存进去之后读回来对不上，这一份没有保存；原来存的那一份还在，可以继续用。'
        : '存进去之后读回来对不上，这一份没有保存，原来存的同名文件也已经不在了，请重新保存一次。';
    }
    return '写入本机时出错，这一份没有保存。';
  };

  /**
   * 用户显式点「离线保存」。成功 = 事务完成且读回来逐字节对得上。
   *
   * **身份与课程在点下去那一刻就定死。** 取字节要等网络，这段时间足够换一个人
   * 登录、或者干脆退出；原来是 await 回来之后才 `getScopedIdentity()`，
   * 于是甲点的下载、字节可能写进乙的桶里（监督指出，属实）。
   *
   * 回来之后但凡对不上（换人 / 换课 / 这块屏幕已经卸载），这一次整个作废：
   * 不写任何桶 —— 连甲自己的桶也不写。甲已经离开这台设备的这个会话了，
   * 背着他往本机塞文件，跟把文件给乙看一样没有道理。
   */
  const handleSaveOffline = async (f: CourseFile) => {
    const owner = getScopedIdentity();
    const courseId = course.id;
    /* 「正在保存哪一份」也得认这一次是谁：先点的那份回来之后，不能把**后**点
       那份的「保存中…」抹掉 —— 界面看着像可以点，其实正在下载，再点一次就是
       第二趟下载（监督记的静态观察，本包实测复现，见
       tests/components/courseOfflineMaterials.test.tsx）。 */
    const attempt = ++busySeqRef.current;
    setOfflineBusy(f.id);
    setOfflineNote(null);
    /** 这次点击的上下文还算数吗。 */
    const stillMine = () => aliveRef.current
      && getScopedIdentity() === owner && courseIdRef.current === courseId;
    try {
      const got = await fetchCourseFileBytes(courseId, f.id);
      if (!stillMine()) return;                 // 换人 / 换课 / 已卸载：一个字节都不写
      if (failed(got)) {
        /* 连字节都没取到：跟原来的下载失败同一套措辞，不谈保存。 */
        setOfflineNote({ fileId: f.id, msg: `${failureMessage(got.reason, `取回 ${f.filename}`)}文件没有保存。` });
        return;
      }
      const r = await saveMaterial(
        owner,                                   // 点下去那一刻的身份，不是回来之后再问一次
        { courseId, fileId: f.id, filename: f.filename, mime: got.data.mime || f.mime },
        got.data.bytes,
      );
      if (!stillMine()) return;                 // 落盘期间换了人：不画到新身份的屏幕上
      if (!r.ok) {
        setOfflineNote({ fileId: f.id, msg: offlineFailMsg(r.reason ?? 'error', r.keptExisting) });
        await refreshOffline();
        return;
      }
      await refreshOffline();
    } finally {
      /* 只有仍然是**最新那一次**才收「保存中…」。 */
      if (aliveRef.current && busySeqRef.current === attempt) setOfflineBusy(null);
    }
  };

  /** 离线打开：读回本机那份字节。读不出来就直说，不假装打开了。 */
  const handleOpenOffline = async (m: MaterialMeta) => {
    const owner = getScopedIdentity();
    const blob = await readMaterialBlob(owner, m.courseId, m.fileId);
    /* 读也要等一下库；回来时若已经换人 / 卸载，这份内容不许再出现在屏幕上。 */
    if (!aliveRef.current || getScopedIdentity() !== owner) return;
    if (!blob) {
      setOfflineNote({ fileId: m.fileId, msg: '这份离线讲义读不出来了，可以重新保存一次。' });
      return;
    }
    try {
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank');
      if (!win) {
        setOfflineNote({ fileId: m.fileId, msg: '文件在这台设备上，但系统没有把它打开（可能被拦了）。' });
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setOfflineNote({ fileId: m.fileId, msg: '文件在这台设备上，但这个环境打不开它。' });
    }
  };

  /** 删除本机这一份。**只有用户点这颗按钮才会发生。** */
  const handleDeleteOffline = async (m: MaterialMeta) => {
    const owner = getScopedIdentity();
    const okDel = await deleteMaterial(owner, m.courseId, m.fileId);
    if (!aliveRef.current || getScopedIdentity() !== owner) return;
    if (!okDel) setOfflineNote({ fileId: m.fileId, msg: '没能删掉这份离线讲义。' });
    await refreshOffline();
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  };

  // --- Feature: Share Functionality ---
  const handleShare = async () => {
    const url = courseLink(course.id);
    const shareData = {
      title: course.title,
      text: `我在亚洲宣教神学院 App 学《${course.title}》，推荐给你。`,
      ...(url ? { url } : {}),
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch (err) {
        console.debug('Share canceled', err);
      }
    } else {
      /* 系统分享没有，就退回复制 —— 但要等结果再说话
         （原来不等：写入被拒时照样弹「链接已复制」）。 */
      const ok = await copyText([shareData.text, url].filter(Boolean).join(' '));
      setShareToast(!ok ? COPY_FAILED_HINT : url ? '链接已复制' : '已复制');
      setTimeout(() => setShareToast(null), ok ? 2000 : 4000);
    }
    setShowMenu(false);
  };

  // --- Feature: More Menu Actions ---
  const toggleFavorite = () => {
    onToggleFavorite?.();
    setShowMenu(false);
  };

  const handleReport = () => {
    setShowMenu(false);
    setReportReason('');
    setReportSubmitted(false);
    setReportModal(true);
  };

  /**
   * 提交举报。
   *
   * **这条举报送不到任何人手里。** 查过了：`backend/src/routes` 里只有
   * 房间范围的代祷分享举报（/api/rooms/:roomId/prayer/shares/:shareId/report），
   * **没有课程举报的通道**；这里写的 `amas_course_reports` 全仓只有写、
   * 没有读，教务处那边收不到任何东西。
   *
   * 所以措辞必须改：原来写的是「已收到您的反馈 …… 我们将在 1–3 个工作日内
   * 核实并回复结果」。在一条安全相关的路径上这么说尤其不该 ——
   * 举报有害内容的人会以为已经在处理了。
   *
   * 记录本身仍按身份留在本机（是**这个人**举报过什么，属于私人记录）。
   */
  const submitReport = () => {
    if (!reportReason) return;
    const ok = appendScopedItem('amas_course_reports', {
      courseId: course.id, courseTitle: course.title,
      reason: reportReason, submittedAt: new Date().toISOString(),
    }).persisted;
    setReportSaved(ok);
    setReportSubmitted(true);
  };

  const handleCopyLink = async () => {
    const url = courseLink(course.id);
    if (!url) return;
    const ok = await copyText(url);
    setShareToast(ok ? '链接已复制' : COPY_FAILED_HINT);
    setTimeout(() => setShareToast(null), ok ? 2000 : 4000);
    setShowMenu(false);
  };

  // --- Edit Logic ---
  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files[0]) {
          const file = e.target.files[0];
          try {
            const compressed = await compressImage(file);
            setEditForm({ ...editForm, thumbnailPreview: compressed });
          } catch (err) {
            console.error("Compression failed", err);
            // Fallback
            const reader = new FileReader();
            reader.onloadend = () => {
                setEditForm({ ...editForm, thumbnailPreview: reader.result as string });
            };
            reader.readAsDataURL(file);
          }
      }
  };

  const handleSaveEdit = () => {
      onUpdateCourse({
          ...course,
          title: editForm.title,
          instructor: editForm.instructor,
          category: editForm.category,
          thumbnail: editForm.thumbnailPreview || editForm.thumbnail
      });
      setShowEditModal(false);
  };

  const isDean = course.instructor.includes('Dr. Kim Joy') || course.instructor.includes('HR. KIM');

  return (
    <div className="min-h-screen bg-slate-50 pb-24 animate-fade-in relative">
      {/* PDF Preview Overlay */}

      {/* Edit Modal (Admin Only) */}
      {showEditModal && isAdmin && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl relative animate-scale-in">
                <button aria-label="关闭" onClick={() => setShowEditModal(false)} className="tap absolute top-4 right-4 text-slate-500 hover:text-slate-600"><X size={20}/></button>
                <h3 className="text-xl font-bold text-slate-900 mb-6 flex items-center">
                    <Edit2 size={20} className="mr-2 text-blue-600"/> 编辑课程信息
                </h3>
                <div className="space-y-4">
                    <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5">课程名称</label>
                        <input aria-label="课程名称" 
                            type="text" 
                            value={editForm.title}
                            onChange={(e) => setEditForm({...editForm, title: e.target.value})}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-900"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5">讲师姓名</label>
                        <input aria-label="讲师姓名" 
                            type="text" 
                            value={editForm.instructor}
                            onChange={(e) => setEditForm({...editForm, instructor: e.target.value})}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-900"
                        />
                    </div>
                    
                    <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5">所属分类</label>
                        <select aria-label="所属分类" 
                            value={editForm.category}
                            onChange={(e) => setEditForm({...editForm, category: e.target.value as TheologyCategory})}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-900 appearance-none"
                        >
                            {Object.values(TheologyCategory).map(cat => (
                                <option key={cat} value={cat}>{cat}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-600 mb-1.5">课程封面</label>
                        <div 
                            {...press(() => imageInputRef.current?.click())}
                            className="w-full h-32 bg-slate-50 border-2 border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center text-slate-500 hover:border-blue-400 hover:text-blue-700 hover:bg-blue-50 transition-all cursor-pointer overflow-hidden relative group"
                        >
                            {editForm.thumbnailPreview || editForm.thumbnail ? (
                                <>
                                    <img src={editForm.thumbnailPreview || editForm.thumbnail} alt="Preview" className="w-full h-full object-cover" />
                                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                        <div className="bg-white/20 backdrop-blur p-2 rounded-full text-white">
                                            <RefreshCw size={20} />
                                        </div>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <ImageIcon size={24} className="mb-2"/>
                                    <span className="text-[12px]">点击更换图片</span>
                                </>
                            )}
                        </div>
                        <input type="file" accept="image/*" ref={imageInputRef} className="hidden" onChange={handleImageChange} />
                    </div>
                    <button 
                        onClick={handleSaveEdit}
                        className="w-full bg-blue-900 text-white font-bold py-3.5 rounded-xl shadow-lg mt-2 active:scale-95 transition-transform flex items-center justify-center"
                    >
                        <Save size={18} className="mr-2" />
                        保存修改
                    </button>
                </div>
            </div>
        </div>
      )}

      {/* 1. Sticky Header */}
      <div className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-100 px-4 pt-safe-top pb-3 flex items-center justify-between shadow-sm">
         <div className="flex items-center">
            {/* 顶栏三个图标键原本都没有可访问名称，读屏念到的是三个「按钮」；
                尺寸也都不足（40 / 36 / 36）。这一排贴着屏幕上边缘，伪元素向上
                扩会扩到视口外、真手指够不着，所以这里加内边距做真尺寸。 */}
            <button
               onClick={onBack}
               aria-label="返回"
               className="tap p-3 -ml-3 rounded-full hover:bg-slate-100 text-slate-600 transition"
            >
               <ChevronLeft size={24} />
            </button>
            <h1 className="ml-1 font-bold text-slate-900 text-base truncate max-w-[200px]">{course.title}</h1>
         </div>
         <div className="flex items-center space-x-1 relative">
            <button 
               onClick={handleShare}
               aria-label="分享课程"
               className="tap p-3 rounded-full hover:bg-slate-100 text-slate-600 active:bg-slate-200 transition"
            >
               <Share2 size={20} />
            </button>
            <button 
               onClick={() => setShowMenu(!showMenu)}
               aria-label="更多操作"
               aria-expanded={showMenu}
               className={`tap p-3 -mr-1 rounded-full transition ${showMenu ? 'bg-blue-50 text-blue-600' : 'hover:bg-slate-100 text-slate-600'}`}
            >
               <MoreHorizontal size={20} />
            </button>

            {/* --- Dropdown Menu --- */}
            {showMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)}></div>
                <div className="absolute top-full right-0 mt-2 w-48 bg-white rounded-xl shadow-2xl border border-slate-100 py-1 z-50 animate-in fade-in zoom-in-95 duration-200 origin-top-right">
                   
                   {/* Admin Only Edit Option */}
                   {isAdmin && (
                       <button 
                         onClick={() => { setShowEditModal(true); setShowMenu(false); }}
                         className="flex items-center w-full px-4 py-3 text-sm font-bold text-blue-700 hover:bg-blue-50 transition active:bg-blue-100"
                       >
                          <Edit2 size={16} className="mr-3 text-blue-700" />
                          编辑课程
                       </button>
                   )}
                   {isAdmin && <div className="my-1 border-t border-slate-100"></div>}

                   <button 
                     onClick={toggleFavorite}
                     className="flex items-center w-full px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 transition active:bg-slate-100"
                   >
                      <Heart size={16} className={`mr-3 ${isFavorite ? 'fill-rose-500 text-rose-700' : 'text-slate-500'}`} />
                      {isFavorite ? '取消收藏' : '收藏课程'}
                   </button>
                   {courseLink(course.id) && (
                   <button 
                     onClick={handleCopyLink}
                     className="flex items-center w-full px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 transition active:bg-slate-100"
                   >
                      <LinkIcon size={16} className="mr-3 text-slate-500" />
                      复制链接
                   </button>
                   )}
                   <div className="my-1 border-t border-slate-100"></div>
                   <button 
                     onClick={handleReport}
                     className="flex items-center w-full px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 transition active:bg-slate-100"
                   >
                      <Flag size={16} className="mr-3 text-slate-500" />
                      报告问题
                   </button>
                </div>
              </>
            )}
         </div>
      </div>

      {/* Toast Notification for Copy Link —— 文案按真实结果 */}
      {shareToast && (
        <div
          data-testid="share-toast"
          role="status"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 bg-slate-800/90 text-white px-4 py-2 rounded-2xl text-xs font-bold shadow-lg z-50 animate-fade-in backdrop-blur-sm flex items-center max-w-[88%]"
        >
           {shareToast === '链接已复制' && <CheckCircle size={14} className="mr-2 text-emerald-400 shrink-0"/>}
           <span className="leading-relaxed">{shareToast}</span>
        </div>
      )}

      {/* Toast Notification for Download */}
      {showDownloadToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 bg-blue-900/90 text-white px-4 py-2.5 rounded-xl text-xs font-bold shadow-lg z-[70] animate-fade-in backdrop-blur-sm flex items-center w-64">
           <div className="mr-3 relative">
              <CheckCircle size={18} className="text-emerald-300" />
           </div>
           <div className="flex-1">
              <p className="truncate mb-0.5">{downloadFileName}</p>
              <p className="text-[12px] opacity-70">已加入离线缓存</p>
           </div>
        </div>
      )}

      {/* Report Modal */}
      {reportModal && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 animate-fade-in max-w-md mx-auto" onClick={() => setReportModal(false)}>
          <div className="bg-white w-full rounded-3xl p-6 shadow-2xl animate-scale-in" onClick={(e) => e.stopPropagation()}>
            {!reportSubmitted ? (
              <>
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-base font-bold text-slate-900">举报该课程</h3>
                  <button aria-label="关闭" onClick={() => setReportModal(false)} className="tap p-1 text-slate-500"><X size={18} /></button>
                </div>
                <p className="text-[12px] text-slate-500 mb-4">请选择举报原因。**这个版本还没有接通受理通道**，选择只会记在本机，教务处不会收到。</p>
                <div className="space-y-2 mb-4">
                  {['内容不准确或错误', '不当或冒犯性内容', '版权或盗用问题', '视频/资料无法打开', '其他问题'].map(r => (
                    <button
                      key={r}
                      onClick={() => setReportReason(r)}
                      className="w-full text-left px-4 py-3 rounded-xl border text-sm font-semibold transition"
                      style={{
                        background: reportReason === r ? '#04285F' : '#FFFFFF',
                        color: reportReason === r ? '#FFFFFF' : '#1F2937',
                        borderColor: reportReason === r ? '#04285F' : '#E5E7EB',
                      }}
                    >{r}</button>
                  ))}
                </div>
                <div className="flex" style={{ gap: 8 }}>
                  <button onClick={() => setReportModal(false)} className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold text-sm">取消</button>
                  <button onClick={submitReport} disabled={!reportReason} className="flex-1 py-3 bg-rose-600 text-white rounded-xl font-bold text-sm disabled:opacity-50">提交举报</button>
                </div>
              </>
            ) : (
              <div className="text-center py-4">
                <div className="w-14 h-14 bg-emerald-50 text-emerald-700 rounded-full flex items-center justify-center mx-auto mb-3"><CheckCircle size={28} /></div>
                {/* 原来写的是「已收到您的反馈 …… 1–3 个工作日内核实并回复结果」。
                    本应用**没有课程举报的通道**（后端只有房间内代祷分享的举报），
                    这条记录只落在本机、没有任何人会看到。安全相关的路径上尤其
                    不能这么说 —— 举报有害内容的人会以为已经在处理了。 */}
                <h3 className="text-base font-bold text-slate-900 mb-1">举报还没有送出</h3>
                <p className="text-[12px] text-slate-500 mb-2">
                  这个版本还没有接通课程举报的受理通道，你选的原因{reportSaved ? '只记在了这台设备上' : '没能记下来'}，
                  教务处**不会**收到。
                </p>
                <p className="text-[12px] text-slate-500 mb-5">
                  如果是需要尽快处理的内容，请直接联系教务处，不要等这里。
                </p>
                <button onClick={() => setReportModal(false)} className="w-full bg-blue-900 text-white py-3 rounded-xl text-sm font-bold">关闭</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. 封面：有课可学就直接开始，没有就照实说。 */}
      <div className="w-full aspect-video bg-slate-900 relative overflow-hidden shadow-lg">
         <img src={course.thumbnail} alt="" className="w-full h-full object-cover opacity-40" />
         <div className="absolute inset-0 flex flex-col items-center justify-center text-white p-5 text-center">
            {resumeLesson ? (
               <>
                  <button
                     onClick={() => setOpenLesson(resumeLesson.no)}
                     className="min-h-[48px] px-6 rounded-full bg-white text-blue-900 text-base font-bold shadow-lg active:scale-95 transition"
                  >
                     {completedCount > 0 || getCourseRecord(course.id).lastLesson ? '继续学习' : '开始学习'}
                  </button>
                  <p className="text-sm mt-3 drop-shadow-md">第 {resumeLesson.no} 节 · {resumeLesson.title}</p>
               </>
            ) : content !== undefined && (
               <>
                  <Video size={28} className="opacity-70 mb-3" />
                  <p className="text-sm font-bold drop-shadow-md">这门课还没有可以播放的内容</p>
                  <p className="text-xs leading-relaxed opacity-90 mt-1.5 max-w-[18rem]">
                     学院放上课文、音频或视频之后，就能在这里学习。已有的讲义在下面的「学习资料」里。
                  </p>
               </>
            )}
         </div>

         {/* 自己学完的进度。 */}
         {progressPct > 0 && (
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
               <div className="h-full bg-blue-500" style={{ width: `${progressPct}%` }}></div>
            </div>
         )}
      </div>

      {/* 3. Course Meta Info */}
      <div className="bg-white p-5 mb-2 border-b border-slate-100">
         <div className="mb-3">
            {/* Updated Title Layout: Title then Badge */}
            <div className="flex items-center flex-wrap gap-2">
               <h2 className="text-xl font-bold text-slate-900 leading-tight">{course.title}</h2>
               <span className="text-[12px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 whitespace-nowrap align-middle">{course.category}</span>
            </div>
         </div>
         
         <div className="flex items-center justify-between mb-2">
            <h3 className="font-bold text-slate-900 text-sm">课程简介</h3>
         </div>
         <div className="mb-4">
             <p className={`text-sm text-slate-600 leading-relaxed transition-all duration-300 ${isDescExpanded ? '' : 'line-clamp-3'}`}>
                {content ? content.intro : content === null ? '这门课的简介还在准备中。' : ''}
             </p>
             {content && content.intro.length > 60 && (
                 <button 
                    onClick={() => setIsDescExpanded(!isDescExpanded)}
                    aria-expanded={isDescExpanded}
                    /* 12px 纯文字，实测 64×16。padding 撑到 44 再用等量负 margin
                       还原布局；上下吃的都是简介段落的行间空白，没有可点元素。 */
                    className="mt-1 text-xs font-bold text-blue-600 flex items-center hover:text-blue-700 active:scale-95 transition-transform min-h-[44px] -my-3.5 py-3.5"
                 >
                    {isDescExpanded ? '收起' : '展开全文'}
                    {isDescExpanded ? <ChevronUp size={12} className="ml-1"/> : <ChevronDown size={12} className="ml-1"/>}
                 </button>
             )}
         </div>
         
         <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100">
            <div className="flex items-center space-x-3">
               <img src={initialAvatar(`instructor-${course.instructor}`, course.instructor)} className="w-9 h-9 rounded-full border-2 border-white shadow-sm" alt="Instructor"/>
               <div>
                  <p className="text-xs font-bold text-slate-900">{course.instructor}</p>
                  <p className="text-[12px] text-slate-500">{isDean ? 'AMAS 院长' : 'AMAS 特约讲师'}</p>
               </div>
            </div>
            <div className="text-right pl-4 border-l border-slate-200">
               <p className="text-[12px] text-slate-500">学习进度</p>
               <p className="text-sm font-bold text-blue-600">{completedCount}/{totalLessons} 课时</p>
            </div>
         </div>
      </div>

      {/* 进度没能存到账号时的一行说明与重试。成功 / 从没失败过都不显示。
          措辞见 components/CourseProgressNotice.tsx：这里**没有**本机持久化，
          所以不能说「本机记录还在」。 */}
      <CourseProgressNotice courseId={course.id} />

      {/* 4. Tabs Navigation */}
      <div className="sticky top-[60px] z-30 bg-white border-b border-slate-200 shadow-sm flex text-sm font-bold text-slate-500">
         <button 
           onClick={() => setActiveTab('syllabus')}
           className={`flex-1 py-3 relative transition-colors ${activeTab === 'syllabus' ? 'text-blue-900' : 'hover:text-slate-800'}`}
         >
           课程目录
           {activeTab === 'syllabus' && <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-blue-900 rounded-full"></div>}
         </button>
         <button 
           onClick={() => setActiveTab('intro')}
           className={`flex-1 py-3 relative transition-colors ${activeTab === 'intro' ? 'text-blue-900' : 'hover:text-slate-800'}`}
         >
           详情介绍
           {activeTab === 'intro' && <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-blue-900 rounded-full"></div>}
         </button>
         <button 
           onClick={() => setActiveTab('materials')}
           className={`flex-1 py-3 relative transition-colors ${activeTab === 'materials' ? 'text-blue-900' : 'hover:text-slate-800'}`}
         >
           学习资料
           {activeTab === 'materials' && <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-blue-900 rounded-full"></div>}
         </button>
      </div>

      {/* 5. Tab Content */}
      <div className="p-4 min-h-[300px]">
         
         {/* --- Syllabus Tab --- */}
         {activeTab === 'syllabus' && (
            <div className="space-y-3 animate-fade-in">
               <div className="flex justify-between items-center mb-2 px-1">
                  <span className="text-xs font-bold text-slate-500">{lessons.length ? `共 ${lessons.length} 节课程` : '课程目录'}</span>
                  {lessons.length > 0 && <span className="text-xs text-slate-500 font-semibold">已完成 {completedCount} / {lessons.length}</span>}
               </div>
               {content === null && (
                  <p className="text-sm text-slate-600 leading-relaxed bg-white rounded-xl border border-slate-200 p-4">
                     这门课的目录还在准备中。已有的讲义在「学习资料」里。
                  </p>
               )}
               {lessons.map((lesson, idx) => {
                  const status = statusOf(lesson);
                  const isActive = status === 'in-progress';
                  const isDone = status === 'completed';
                  return (
                    <div
                      key={lesson.no}
                      {...press(() => handleLessonClick(lesson))}
                      className={`flex items-center p-3.5 rounded-xl border transition-all cursor-pointer ${
                         isActive
                           ? 'bg-blue-50/80 border-blue-400 ring-1 ring-blue-400/20 shadow-md'
                           : status === 'locked'
                             ? 'bg-slate-50 border-slate-100 opacity-70 hover:opacity-100'
                             : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-sm'
                      }`}
                    >
                       <div className="mr-3 shrink-0 relative">
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-bold border shadow-sm transition-colors ${
                             isActive
                               ? 'bg-blue-600 text-white border-blue-600'
                               : isDone
                                 ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                 : 'bg-white text-slate-500 border-slate-200'
                          }`}>
                             {isDone ? <CheckCircle size={12} /> : idx + 1}
                          </div>
                          {/* Connector Line */}
                          {idx !== lessons.length - 1 && (
                             <div className="absolute top-7 left-1/2 -translate-x-1/2 w-px h-6 bg-slate-100 -z-10"></div>
                          )}
                       </div>

                       <div className="flex-1">
                          <h3 className={`text-sm font-bold mb-1 leading-tight ${isActive ? 'text-blue-900' : (status === 'locked' ? 'text-slate-500' : 'text-slate-800')}`}>
                             {lesson.title}
                          </h3>
                          <div className="flex items-center space-x-3 text-[12px]">
                             {lesson.minutes && (
                                <span className={`flex items-center ${isActive ? 'text-blue-700' : 'text-slate-500'}`}>
                                  <Clock size={10} className="mr-1"/> {lesson.minutes} 分钟
                                </span>
                             )}
                             {!isLessonReady(lesson) && <span className="text-slate-500">筹备中</span>}
                             {lesson.quiz.length > 0 && <span className="text-slate-500">有测验</span>}
                          </div>
                       </div>

                       {/* Completion toggle — tap to mark done / undone (not for locked). */}
                       {status === 'locked' ? (
                          <div className="ml-3 shrink-0"><Lock size={16} className="text-slate-300" /></div>
                       ) : (
                          <button
                            onClick={(e) => toggleComplete(lesson, e)}
                            /* 进度按顺序记，只有最后学完的那一节能撤回。 */
                            disabled={isDone && lesson.no !== completedCount}
                            aria-label={isDone ? '标记为未完成' : '标记为已完成'}
                            /* 28×28 → 热区 46×46。左边与课时标题有 ml-3（12px）间隔，
                               扩 9px 碰不到；上下落在课时行自己的内边距里。 */
                            className={`relative ml-3 shrink-0 w-7 h-7 rounded-full flex items-center justify-center border transition-all active:scale-90 before:absolute before:-inset-[9px] before:content-[''] ${
                               isDone
                                 ? 'bg-emerald-700 text-white border-emerald-500 shadow-sm'
                                 : 'bg-white text-slate-300 border-slate-200 hover:border-emerald-400 hover:text-emerald-700'
                            }`}
                          >
                             <CheckCircle size={16} />
                          </button>
                       )}
                    </div>
                  );
               })}
            </div>
         )}

         {/* --- Introduction Tab --- */}
         {activeTab === 'intro' && (
            !content ? (
               <p className="text-sm text-slate-600 leading-relaxed bg-white rounded-xl border border-slate-200 p-4">
                  {content === null ? '这门课的详细介绍还在准备中。' : '正在读取…'}
               </p>
            ) : (
            <div className="space-y-4 animate-fade-in">
               <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
                  <h3 className="font-bold text-slate-900 text-sm mb-3 flex items-center">
                     <CheckCircle size={16} className="mr-2 text-emerald-700"/>
                     课程目标
                  </h3>
                  <ul className="space-y-3">
                     {content.objectives.map((obj, i) => (
                        <li key={i} className="flex items-start text-sm text-slate-600">
                           <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-2 mr-2.5 shrink-0"></div>
                           <span className="leading-6">{obj}</span>
                        </li>
                     ))}
                  </ul>
               </div>

               <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
                  <h3 className="font-bold text-slate-900 text-sm mb-3">适用人群</h3>
                  <div className="flex items-start text-sm text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-100">
                      <BookOpen size={16} className="text-blue-700 mr-2 shrink-0 mt-0.5" />
                      <span className="leading-6">{content.audience}</span>
                  </div>
               </div>
            </div>
            )
         )}

         {/* --- Materials Tab --- */}
         {activeTab === 'materials' && (
            <div className="space-y-3 animate-fade-in">
               {/* Hidden picker for admin uploads */}
               <input ref={fileInputRef} type="file" className="hidden" onChange={handlePickUpload} />

               {/* 下载失败同样留在页面上。 */}
               {downloadError && (
                  <div
                     role="alert"
                     className="p-3 rounded-xl bg-red-50 border border-red-100 text-xs text-red-700 leading-relaxed"
                  >
                     <p>{downloadError.msg}</p>
                     {downloadError.file && (
                        <button
                           type="button"
                           onClick={() => { const f = downloadError.file; if (f) void doDownload(f); }}
                           disabled={filesBusy}
                           className="mt-2 px-3 py-1.5 rounded-full bg-red-600 text-white text-xs font-bold disabled:opacity-50"
                        >
                           {filesBusy ? '重试中…' : '重试下载'}
                        </button>
                     )}
                  </div>
               )}

               {/* 上传失败就把原因留在页面上 —— 不用一个一闪而过的 toast，
                   也不用 alert（点掉就没了，还没法重试）。 */}
               {uploadError && (
                  <div
                     role="alert"
                     className="p-3 rounded-xl bg-red-50 border border-red-100 text-xs text-red-700 leading-relaxed"
                  >
                     <p>{uploadError.msg}</p>
                     {uploadError.file && (
                        <button
                           type="button"
                           onClick={() => { const f = uploadError.file; if (f) void doUpload(f); }}
                           disabled={filesBusy}
                           className="mt-2 px-3 py-1.5 rounded-full bg-red-600 text-white text-xs font-bold disabled:opacity-50"
                        >
                           {filesBusy ? '重试中…' : `重试上传 ${uploadError.file.name}`}
                        </button>
                     )}
                  </div>
               )}

               {/* Upload control — admins/deans/professors only, never students */}
               {canUpload && (
                  <button
                     onClick={() => fileInputRef.current?.click()}
                     disabled={filesBusy || !isCoursesBackendConfigured()}
                     className="w-full flex items-center justify-center p-3 mb-1 rounded-xl border-2 border-dashed border-blue-200 text-blue-700 bg-blue-50/50 hover:bg-blue-50 transition disabled:opacity-50 active:scale-[0.99]"
                  >
                     <Upload size={16} className="mr-2" />
                     <span className="text-sm font-bold">{filesBusy ? '处理中…' : '上传课程资料'}</span>
                  </button>
               )}

               {/*
                  离线那一份：**列不到服务器时也要在**。
                  没网时 listCourseFiles 回空数组，上面那张表就空了 ——
                  而讲义其实躺在这台设备上。这里只列「服务器列表里没有的」那些，
                  联网时不会重复显示。
               */}
               {offlineSaved.filter(m => !serverFiles.some(f => f.id === m.fileId)).length > 0 && (
                  <div className="mb-2">
                     <p className="text-[12px] font-black text-slate-500 mb-1.5">已离线保存在这台设备上</p>
                     {offlineSaved.filter(m => !serverFiles.some(f => f.id === m.fileId)).map(m => (
                        <div key={m.fileId} className="flex items-center p-3 bg-white rounded-xl border border-emerald-100 shadow-sm mb-1.5">
                           <div className="w-9 h-9 bg-emerald-50 rounded-lg flex items-center justify-center text-emerald-700 shrink-0 mr-3">
                              <FileText size={18} />
                           </div>
                           <div className="flex-1 min-w-0">
                              <div className="flex items-center" style={{ gap: 6 }}>
                                 <h4 className="text-sm font-bold text-slate-800 truncate">{m.filename}</h4>
                                 <span className="text-[12px] font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-full whitespace-nowrap">已离线保存</span>
                              </div>
                              <p className="text-[12px] text-slate-500 mt-0.5">{formatSize(m.sizeBytes)} • {m.mime}</p>
                              <div className="flex items-center mt-1.5" style={{ gap: 8 }}>
                                 <button onClick={() => handleOpenOffline(m)} className="text-[12px] font-bold text-emerald-700 underline underline-offset-2">离线打开</button>
                                 <button onClick={() => handleDeleteOffline(m)} className="text-[12px] font-bold text-slate-500 hover:text-rose-700">删除离线文件</button>
                              </div>
                              {offlineNote?.fileId === m.fileId && (
                                 <p role="status" className="text-[12px] text-amber-700 mt-1 leading-relaxed">{offlineNote.msg}</p>
                              )}
                           </div>
                        </div>
                     ))}
                  </div>
               )}

               {serverFiles.length > 0 ? (
                  <>
                     <div className="bg-blue-50 p-3 rounded-lg flex items-start mb-1 border border-blue-100">
                        <AlertCircle size={16} className="text-blue-600 shrink-0 mt-0.5 mr-2" />
                        <p className="text-xs text-blue-800 leading-relaxed">
                           点击右侧按钮取回课程资料。「已取回」表示 App 已经把文件取下来，并<b>尝试</b>交给系统保存；
                           系统接没接手、能不能在这台设备上找到它，App 收不到回执，无法确认。
                           想在没网的时候也能看，用「离线保存到这台设备」——
                           那一份存在 App 自己这里，<b>写完会读回来逐字节核对</b>，核对过了才显示「已离线保存」。
                        </p>
                     </div>
                     {serverFiles.map((f) => {
                        const isDownloaded = downloaded.has(f.filename);
                        const saved = savedMeta(f.id);
                        return (
                           <div key={f.id} className="flex items-center p-4 bg-white rounded-xl border border-slate-200 shadow-sm hover:border-blue-300 hover:shadow-md transition-all group">
                              <div className="w-10 h-10 bg-rose-50 rounded-lg flex items-center justify-center text-rose-700 shrink-0 mr-3">
                                 <FileText size={20} />
                              </div>
                              <div className="flex-1 min-w-0">
                                 <div className="flex items-center" style={{ gap: 6 }}>
                                    <h4 className="text-sm font-bold text-slate-800 truncate">{f.filename}</h4>
                                    {isDownloaded && <span className="text-[12px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full uppercase tracking-wider whitespace-nowrap">已取回</span>}
                                    {/* 「已离线保存」只在字节写进本机并读回来比对通过之后才出现 */}
                                    {saved && <span className="text-[12px] font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-full whitespace-nowrap">已离线保存</span>}
                                 </div>
                                 <p className="text-[12px] text-slate-500 mt-0.5">{formatSize(f.sizeBytes)} • {f.mime}</p>
                                 {/* 离线留存：成功不吹，失败才说，且说得出是哪一种失败 */}
                                 <div className="flex items-center flex-wrap mt-1.5" style={{ gap: 8 }}>
                                    {saved ? (
                                       <>
                                          <button
                                             onClick={() => handleOpenOffline(saved)}
                                             className="text-[12px] font-bold text-emerald-700 underline underline-offset-2"
                                          >
                                             离线打开
                                          </button>
                                          <button
                                             onClick={() => handleDeleteOffline(saved)}
                                             className="text-[12px] font-bold text-slate-500 hover:text-rose-700"
                                          >
                                             删除离线文件
                                          </button>
                                       </>
                                    ) : (
                                       <button
                                          onClick={() => handleSaveOffline(f)}
                                          disabled={offlineBusy === f.id}
                                          className="text-[12px] font-bold text-blue-700 underline underline-offset-2 disabled:opacity-50"
                                       >
                                          {offlineBusy === f.id ? '保存中…' : '离线保存到这台设备'}
                                       </button>
                                    )}
                                 </div>
                                 {offlineNote?.fileId === f.id && (
                                    <p role="status" className="text-[12px] text-amber-700 mt-1 leading-relaxed">{offlineNote.msg}</p>
                                 )}
                              </div>
                              <button
                                 onClick={() => handleRealDownload(f)}
                                 disabled={filesBusy}
                                 aria-label={`下载 ${f.filename}`}
                                 className="tap p-2 bg-slate-50 text-slate-500 rounded-full hover:bg-blue-100 hover:text-blue-600 transition disabled:opacity-50"
                              >
                                 <Download size={18} />
                              </button>
                           </div>
                        );
                     })}
                  </>
               ) : (
                  <>
                     {/* 「问到了、确实没有」和「根本没问到」要分开说 ——
                         后者原来也被说成「该课程暂无可下载资料」。 */}
                     <div
                        data-testid="course-files-status"
                        role="status"
                        className="bg-slate-50 p-3 rounded-lg flex items-start mb-1 border border-slate-100"
                     >
                        <AlertCircle size={16} className="text-slate-500 shrink-0 mt-0.5 mr-2" />
                        <p className="text-xs text-slate-500 leading-relaxed">
                           {filesState.kind === 'loading'
                              ? '正在获取这门课的学习资料…'
                              : filesState.kind === 'failed'
                                ? `${failureMessage(filesState.reason, '加载学习资料')}现在看不到这门课有没有资料。`
                                : isAdmin
                                  ? '该课程暂无可下载资料，点击上方按钮上传。'
                                  : '该课程暂无可下载资料。'}
                        </p>
                     </div>
                     {filesState.kind === 'failed' && isRetryable(filesState.reason) && (
                        <button
                           type="button"
                           onClick={() => { void refreshFiles(); }}
                           className="mb-2 px-3 py-1.5 rounded-full bg-slate-700 text-white text-[12px] font-bold"
                        >
                           重试加载学习资料
                        </button>
                     )}
                  </>
               )}
            </div>
         )}

      </div>

      {/* 6. Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 p-4 pb-safe-area shadow-[0_-4px_10px_rgba(0,0,0,0.03)] z-50 flex items-center space-x-4">
         <div className="flex-1">
            <p className="text-[12px] text-slate-500 mb-1 flex justify-between">
               <span>当前进度</span>
               <span className="font-bold text-slate-700">{progressPct}%</span>
            </p>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
               <div className="h-full bg-gradient-to-r from-blue-400 to-blue-600 rounded-full" style={{width: `${progressPct}%`}}></div>
            </div>
         </div>
         {resumeLesson ? (
            <button
               onClick={() => setOpenLesson(resumeLesson.no)}
               className="bg-blue-900 text-white px-6 py-3 rounded-xl font-bold text-sm shadow-lg shadow-blue-900/20 hover:bg-blue-800 transition active:scale-95 flex items-center"
            >
               <BookOpen size={18} className="mr-2" />
               去上课
            </button>
         ) : (
            <button
               onClick={() => setActiveTab('materials')}
               className="bg-blue-900 text-white px-6 py-3 rounded-xl font-bold text-sm shadow-lg shadow-blue-900/20 hover:bg-blue-800 transition active:scale-95 flex items-center"
            >
               <FileText size={18} className="mr-2" />
               看学习资料
            </button>
         )}
      </div>

      {playing && (
         <LessonPlayer
            key={playing.no}
            courseId={course.id}
            courseTitle={course.title}
            lesson={playing}
            isDone={statusOf(playing) === 'completed'}
            hasNext={Boolean(lessons[playing.no] && isLessonReady(lessons[playing.no]))}
            onComplete={() => setCompleted(playing.no)}
            onNext={() => setOpenLesson(playing.no + 1)}
            onClose={() => setOpenLesson(null)}
         />
      )}
    </div>
  );
};

export default CourseDetailView;
