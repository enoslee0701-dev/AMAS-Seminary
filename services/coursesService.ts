/**
 * coursesService — thin wrapper around the backend's `/api/courses`
 * surface.
 *
 * Reads of the catalog are public; writes/deletes require an admin user
 * JWT (or APP_SECRET service caller). Per-user progress endpoints require
 * any authenticated user. Methods degrade to `{}` / ApiResult failures when
 * the backend is not configured or the request fails, so callers can fall
 * back to the local cache flow without throwing —— `listCourses()` 带回失败
 * 原因（界面要据此说清现在看的是不是学院目录）。
 *
 * Shape mapping
 * -------------
 * The backend's `CourseRecord` carries shared catalog meta only:
 *     { id, title, instructor, category, level, thumbnail,
 *       thumbnailImageId?, totalLessons, createdAt, createdBy }
 * Per-user progress lives in a separate `ProgressRecord` map and is
 * fetched via `listMyProgress()`. The frontend `Course` type baked
 * `progress` and `completedLessons` into the course object, so this
 * service exposes those zeroed in `listCourses()` and the caller is
 * expected to merge progress in via `listMyProgress()`.
 */

import { fetchAuthed } from './authService';
import {
  apiOk, apiFail, failureFromResponse,
  type ApiResult,
} from './apiResult';
import type { Course, TheologyCategory, AcademicLevel } from '../types';

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export function isBackendConfigured(): boolean {
  return apiBase().length > 0;
}

/** Server wire shape — what /api/courses returns. */
export interface ServerCourse {
  id: string;
  title: string;
  instructor: string;
  category: string;
  level: string;
  thumbnail: string;
  thumbnailImageId?: string;
  totalLessons: number;
  createdAt: number;
  createdBy: string;
}

export interface ProgressEntry {
  progress: number;
  completedLessons: number;
  /**
   * 服务端记下**这次进度更新**的时刻（ISO）。老服务端不带这个字段。
   *
   * 表里一直有（`app_course_progress.updated_at`，putProgress 在写），
   * 只是读路径原来没带出来。客户端据此判断两台设备之间哪一次更晚
   * （「继续上次学习」按时间挑课，见 services/courseProgressStore.mergeProgress）。
   *
   * ⚠ 它不是泛指的「学习时间」：上报失败后隔很久重试成功的话，这里是重试的时刻。
   * 但它始终绑在一次真实的进度写入上 —— **不拿同步/启动那一刻冒充**。
   */
  updatedAt?: string;
}

/** Map server -> frontend Course. Progress/completedLessons default to 0. */
export function toCourse(c: ServerCourse): Course {
  return {
    id: c.id,
    title: c.title,
    instructor: c.instructor,
    // The backend stores category/level as opaque strings; the Course
    // type narrows these to enums. We cast — invalid values still render
    // safely (the UI treats unknowns as the default group).
    category: c.category as TheologyCategory,
    level: c.level as AcademicLevel,
    thumbnail: c.thumbnail ?? '',
    thumbnailImageId: c.thumbnailImageId,
    totalLessons: typeof c.totalLessons === 'number' ? c.totalLessons : 0,
    progress: 0,
    completedLessons: 0,
  };
}

export interface CreateCourseInput {
  title: string;
  instructor: string;
  category: string;
  level: string;
  thumbnail: string;
  thumbnailImageId?: string;
  totalLessons: number;
}

export interface UpdateCoursePatch {
  title?: string;
  instructor?: string;
  category?: string;
  level?: string;
  thumbnail?: string;
  thumbnailImageId?: string | null;
  totalLessons?: number;
}

/** GET /api/courses — public. Returns null on failure so callers can fall back to local cache. */
/**
 * 取学院课程目录。
 *
 * 原来失败一律返回 `null`：没配后端、503、连不上、形状不对，四件事在调用方
 * 眼里一模一样。于是界面只能要么不说，要么替服务端编一个理由 ——
 * 而课程列表在拿不到目录时**照样显示内置的示例课**（App 的 initialCoursesFromCache
 * 回落到 MOCK_COURSES），学员没有任何办法知道这不是学院的课。
 * 图书馆那边（listBooks）早就是带原因回去的，这里补齐。
 */
export async function listCourses(): Promise<ApiResult<Course[]>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetch(`${base}/api/courses`);
    if (!res.ok) return await failureFromResponse(res);
    const raw = (await res.json()) as ServerCourse[];
    if (!Array.isArray(raw)) return apiFail('server-error');   // 2xx 但形状不对
    return apiOk(raw.map(toCourse));
  } catch {
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/**
 * POST /api/courses — admin only。
 *
 * 这个部署里目录写入是**故意停用**的：实测带 service token 也回
 * 501 CATALOG_MUTATION_UNSUPPORTED（在 requireAdmin 之后、数据层之前）。
 * 501 与 503（数据面没配）与 403（没权限）是三件不同的事，
 * 所以失败要带原因回去，别让界面替服务端编理由。
 */
export async function createCourse(input: CreateCourseInput): Promise<ApiResult<Course>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      console.warn('[coursesService.createCourse] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    const raw = (await res.json()) as ServerCourse;
    return apiOk(toCourse(raw));
  } catch (err) {
    console.warn('[coursesService.createCourse] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** PATCH /api/courses/:id — admin only（同样是停用的 501，见 createCourse）。 */
export async function updateCourse(
  id: string,
  patch: UpdateCoursePatch,
): Promise<ApiResult<Course>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      console.warn('[coursesService.updateCourse] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    const raw = (await res.json()) as ServerCourse;
    return apiOk(toCourse(raw));
  } catch (err) {
    console.warn('[coursesService.updateCourse] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/** DELETE /api/courses/:id — admin only. */
export async function deleteCourse(id: string): Promise<ApiResult<true>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      console.warn('[coursesService.deleteCourse] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    return apiOk(true as const);
  } catch (err) {
    console.warn('[coursesService.deleteCourse] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/**
 * POST /api/courses/:id/progress — authed user.
 *
 * 失败带原因回去。原来一律 `return null`，而调用方写的是
 * `apiSetCourseProgress(...).catch(...)` —— 这个函数**从来不抛**，
 * 那个 catch 一次都没执行过，于是进度没存上去是完全无声的。
 *
 * ⚠ 这里没有本机持久化：进度只在 React state 里，启动时从
 * `listMyProgress()` 重灌。所以失败之后重开 App 进度就没了 ——
 * 措辞上不能照搬成长档案那句「本机记录还在」。
 */
export async function setCourseProgress(
  id: string,
  progress: number,
  completedLessons: number,
): Promise<ApiResult<ProgressEntry>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/${encodeURIComponent(id)}/progress`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ progress, completedLessons }),
    });
    if (!res.ok) {
      console.warn('[coursesService.setCourseProgress] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    /* 2xx 也要确认答复可用 —— 200 + null 被当成功那条教训见 e240。 */
    try {
      const body = (await res.json()) as ProgressEntry | null;
      if (!body || typeof body !== 'object') return apiFail('server-error', res.status);
      return apiOk(body);
    } catch {
      return apiFail('server-error', res.status);
    }
  } catch (err) {
    console.warn('[coursesService.setCourseProgress] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/**
 * GET /api/courses/progress — authed user. Returns the calling user's
 * progress for every course they've worked on, keyed by course id.
 *
 * **带原因回去**（C-018）：原来失败一律返回 `{}`，调用方只能把本机那份贴上屏幕，
 * 而界面一个字都不说 —— 在别的设备上学的那几节不会出现，看起来像「学院没有记录」。
 */
export async function listMyProgress(): Promise<ApiResult<Record<string, ProgressEntry>>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/progress`);
    if (!res.ok) {
      console.warn('[coursesService.listMyProgress] backend rejected:', res.status);
      return await failureFromResponse(res);
    }
    const raw = (await res.json()) as Record<string, ProgressEntry>;
    if (!raw || typeof raw !== 'object') return apiFail('server-error', res.status);
    return apiOk(raw);
  } catch (err) {
    console.warn('[coursesService.listMyProgress] failed:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

// --- Course materials (downloadable files) ---------------------------------

export interface CourseFile {
  id: string;
  courseId: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  uploadedAt: number;
  url: string;
}

/** GET /api/courses/:id/files — authed. [] when no backend / on failure. */
/**
 * 这门课的学习资料清单。
 *
 * 原来失败一律返回 `[]`：没配后端、503、连不上、形状不对，全都变成「空清单」。
 * 界面据此说的是**「该课程暂无可下载资料」** —— 那是一句断言，而我们其实
 * 根本没问到。同 listCourses 那处一样，失败要带原因回去。
 */
export async function listCourseFiles(courseId: string): Promise<ApiResult<CourseFile[]>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/${encodeURIComponent(courseId)}/files`);
    if (!res.ok) return await failureFromResponse(res);
    const raw = await res.json();
    if (!Array.isArray(raw)) return apiFail('server-error');      // 2xx 但形状不对
    return apiOk(raw as CourseFile[]);
  } catch {
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/**
 * POST /api/courses/:id/files — 管理员上传真实文件。
 * 失败带原因：503（数据面没配）跟 403（没权限）不是一回事，
 * 而原来两种都只弹一句「上传失败，请稍后重试」。
 */
export async function uploadCourseFile(
  courseId: string,
  file: File,
): Promise<ApiResult<CourseFile>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/${encodeURIComponent(courseId)}/files`, {
      method: 'POST',
      headers: {
        'content-type': file.type || 'application/octet-stream',
        'x-filename': encodeURIComponent(file.name),
      },
      body: file,
    });
    if (!res.ok) {
      console.warn('[coursesService.uploadCourseFile] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    return apiOk((await res.json()) as CourseFile);
  } catch (err) {
    console.warn('[coursesService.uploadCourseFile] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

/**
 * Download a course file. The GET is auth-gated, so we fetch the blob with the
 * access token and trigger a browser save (a plain <a href> can't send auth).
 * Returns false if there's no backend or the request fails.
 */
/**
 * 一次下载**到底做到了哪一步**。
 *
 * 这个函数能确认的只有：文件的字节从学院那边取回来了，并且**尝试**交给浏览器 /
 * WebView 去保存（`a.click()` 触发了一次）。
 *
 * ```
 * a.click() 只是发起          它不回执，系统接没接手、有没有写到磁盘都不知道
 * downloadAttrSupported=true  只说明这个环境的 <a> 有 download 这个属性，
 *                             **不等于**系统会照做，更不等于已经落盘
 * downloadAttrSupported=false 也不能反过来断言「一定没存下」—— 同样是不确定
 * ```
 *
 * 所以结果里只回报「已尝试交出去」这一步，措辞到此为止。
 */
export interface CourseFileHandoff {
  /** 字节已取回，并**已尝试**交给系统保存（`a.click()` 触发过）。 */
  handedOff: true;
  /**
   * 这个环境的 `<a>` 有没有 `download` 属性。
   * true 不代表系统会照做、更不代表已落盘；false 也不代表一定没存下 ——
   * 两个方向都只是线索，不是结论。
   */
  downloadAttrSupported: boolean;
}

/**
 * 取回一份课程资料的**字节**，交给调用方自己处置（本机留存走这一条）。
 *
 * 和 `downloadCourseFile` 的区别只在最后一步：那个把字节交给系统去保存
 * （`a.click()`，不回执）；这个把字节原样返回，由 `courseMaterialStore`
 * 写进 IndexedDB 并**读回来逐字节比对**，所以「已离线保存」才说得出口。
 *
 * **授权一点没放宽**：同一个 auth-gated GET、同一个 `fetchAuthed`。
 * 没权限就是 403，一个字节也拿不到，更谈不上留存。
 */
export async function fetchCourseFileBytes(
  courseId: string,
  fileId: string,
): Promise<ApiResult<{ bytes: ArrayBuffer; mime: string; sizeBytes: number }>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/${encodeURIComponent(courseId)}/files/${encodeURIComponent(fileId)}`);
    if (!res.ok) {
      console.warn('[coursesService.fetchCourseFileBytes] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    const bytes = await res.arrayBuffer();
    const mime = res.headers?.get?.('content-type') || 'application/octet-stream';
    return apiOk({ bytes, mime, sizeBytes: bytes.byteLength });
  } catch (err) {
    console.warn('[coursesService.fetchCourseFileBytes] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}

export async function downloadCourseFile(
  courseId: string,
  fileId: string,
  filename: string,
): Promise<ApiResult<CourseFileHandoff>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  let res: Response | undefined;
  try {
    res = await fetchAuthed(`${base}/api/courses/${encodeURIComponent(courseId)}/files/${encodeURIComponent(fileId)}`);
    if (!res.ok) {
      console.warn('[coursesService.downloadCourseFile] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    /* 这个环境认不认 download 属性 —— 认得出来的事实就只有这一条。 */
    const downloadAttrSupported = 'download' in a;
    a.href = url;
    a.download = filename || 'file';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    /* 到此为止：字节取回来了，也**尝试**交给系统了（click 触发过）。
       没有任何回执说明系统接手了、更没有说明文件落在了这台设备上 ——
       所以这里不叫「下载成功」，只叫「已尝试交出去」。 */
    return apiOk({ handedOff: true as const, downloadAttrSupported });
  } catch (err) {
    console.warn('[coursesService.downloadCourseFile] network error:', err);
    /* 拿到响应之后才出错（body 读不出 / 形状不对）是 server-error，不是「连不上」（C-010） */
    return res ? apiFail('server-error', res.status) : apiFail('network');
  }
}
