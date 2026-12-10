// AMAS 祷告室 · 前端数据层
//
// 决策记录（docs/PRAYER_ROOM_REDESIGN.md）：
//  D1 轮询档：10 秒拉一次 GET /api/rooms/:id/prayer（单接口取回全部状态），
//     心跳 20 秒一次。祷告室不需要抢红包级实时，这一档足够且不用改服务器架构。
//  B  「代祷」不是点赞：intercede 返回的是「多少人正在为此祷告」。
//  E  祷告分享仅房内可见、支持匿名、发布者与房主可删。
//
// 后端未配置（VITE_API_BASE_URL 为空）时全部降级为本地空状态，
// UI 会显示「祷告室的多人功能需要连接服务器」，不伪装成已联通。

import { fetchAuthed } from './authService';
import { postJoin, type JoinReply } from './roomJoin';
import { apiOk, apiFail, failureFromResponse, type ApiResult } from './apiResult';

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}
export const isPrayerBackendConfigured = (): boolean => apiBase().length > 0;

export const POLL_MS = 10_000;
export const HEARTBEAT_MS = 20_000;

export interface PrayerTopic { id: string; seq: number; text: string }

export interface PrayerPresence {
  userId: string;
  name: string;
  avatar: string | null;
  role: 'host' | 'admin' | 'speaker' | 'listener';
}

export interface PrayerShare {
  id: string;
  /** 匿名分享时为 null——后端不会把发布者透给任何人 */
  userId: string | null;
  /** 服务端解析的作者显示名；匿名 / 已注销 / 解析不到时为 null。**不要**拿 userId 顶替。 */
  authorName?: string | null;
  /** 'active' | 'deleted_account'。作者已注销 ≠ 作者主动匿名，前端必须分开显示。 */
  authorState?: 'active' | 'deleted_account';
  isAnonymous: boolean;
  /** 我是不是发布者（决定能否删除；匿名时也成立） */
  isMine: boolean;
  text: string;
  createdAt: number;
  /** 正在为此代祷的人数。这不是点赞数。 */
  intercessions: number;
  didIntercede: boolean;
  /** 已被管理员隐藏。此时 text 已被服务端替换为提示语（作者与 manager 除外）。 */
  hidden?: boolean;
  hiddenReason?: string | null;
  /** 第 2 期：作者标「已蒙应允」的时间；null = 代祷中。 */
  answeredAt?: number | null;
  /** 作者附的一句感恩的话（被隐藏的代祷只给作者与 manager）。 */
  answerNote?: string | null;
  /** 已归档：墙上收起来，不删。 */
  archived?: boolean;
  /** 发出超过 90 天，自动收起（§8 到期归档）；不能「取消归档」。 */
  autoArchived?: boolean;
}

export interface PrayerRoomState {
  topics: PrayerTopic[];
  presence: PrayerPresence[];
  shares: PrayerShare[];
  isHost: boolean;
  /** RoomManager = 真人 host 或本房 moderator。决定是否显示治理操作。 */
  isManager?: boolean;
  isModerator?: boolean;
  /** 第 2 期：「已蒙应允 / 归档」能不能用（服务器的数据表建好了没有）。 */
  answersReady?: boolean;
  serverTime: number;
}

export const EMPTY_STATE: PrayerRoomState = {
  topics: [], presence: [], shares: [], isHost: false, serverTime: 0,
};

/**
 * 唯一的请求实现，**失败带原因回去**。
 *
 * 原来它是 `if (!res.ok) return null; catch { return null }` —— 401 / 403 /
 * 501 / 503 / 5xx / 请求根本没发出去，到界面上全都是 null，面板只能说一句
 * 「发布失败，请稍后再试」。而代祷墙是**真有后端**的（prayer 12 个端点）：
 * 说错了归因，用户要么白查网络，要么以为自己没权限；503 之下「稍后再试」
 * 还说得过去，403 / 501 之下再试一百次也一样。
 *
 * 分类与文案规矩沿用 services/apiResult.ts，不在这里另立一套。
 */
async function callResult<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  const base = apiBase();
  if (!base) return apiFail('not-configured');
  try {
    const res = await fetchAuthed(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    if (!res.ok) return failureFromResponse(res);
    /* 2xx 了才读 body。读不出来要跟「请求没送到」分开记：这时候服务端
       **很可能已经执行了**，归成 network 会让上层说出「没有送出」这种
       没有依据的话。归 server-error —— 上层把它算作「结果不明」。 */
    try {
      const body = await res.json();
      /* 200 但 body 是 null / 不是对象：这些端点全都返回对象，拿到别的
         说明答复不成形。不能当成功（上层会宣布「已发布」），也不能说成没做。 */
      if (!body || typeof body !== 'object') return apiFail('server-error', res.status);
      return apiOk(body as T);
    } catch {
      return apiFail('server-error', res.status);
    }
  } catch {
    return apiFail('network');
  }
}

/**
 * 读路径用的薄适配：拿不到就 null，保留上一次的界面状态。
 *
 * 只有**一份**实现（callResult），这里不重复判断逻辑 —— 两份迟早漂移
 * （ARCHITECTURE_RULES §10）。读路径暂时不需要区分原因：轮询失败时
 * 界面本来就该保留上一次的状态，不该每一轮都弹一句话。
 */
async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  const r = await callResult<T>(path, init);
  return r.ok ? r.data : null;
}

/**
 * 加入房间：建立成员关系（SEC-2）。进入祷告室时必须先调它，否则后续接口 403。
 * 幂等，重复调用只刷新 updated_at。
 */
export const joinRoom = async (roomId: string, password?: string): Promise<JoinReply | null> => {
  const base = apiBase();
  return base ? postJoin(base, roomId, password) : null;
};

/**
 * **显式**离开房间：解除成员关系并清除在线状态。
 * 只在用户主动退出时调用——断网、切后台、心跳超时都不能走这里，
 * 那些情况只应让 presence 自然超时，membership 必须保留。
 */
export const leaveRoom = (roomId: string) =>
  call<{ ok: boolean; roomId: string }>(
    `/api/rooms/${encodeURIComponent(roomId)}/leave`, { method: 'POST' },
  );

/** 一次取回整个祷告室状态。轮询就调这一个。 */
export const fetchPrayerRoom = (roomId: string) =>
  call<PrayerRoomState>(`/api/rooms/${encodeURIComponent(roomId)}/prayer`);

/** 房主整体替换本次祷告主题。 */
export const savePrayerTopics = (roomId: string, topics: string[]) =>
  callResult<{ ok: boolean; topics: PrayerTopic[] }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/topics`,
    { method: 'PUT', body: JSON.stringify({ topics }) },
  );

/**
 * 发布代祷。`clientRequestId` 提供幂等：网络卡顿时重复点击不会产生两条。
 * 唯一键是 (room_id, user_id, client_request_id)，user_id 由服务端从 JWT 取。
 */
export const postPrayerShare = (roomId: string, text: string, isAnonymous = false, clientRequestId?: string) =>
  callResult<{ ok: boolean; id: string; idempotentReplay?: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/shares`,
    { method: 'POST', body: JSON.stringify({ text, isAnonymous, clientRequestId }) },
  );

/** 举报不当内容。同一人对同一条重复举报不会产生新记录。 */
export type ReportReason = 'privacy' | 'harassment' | 'spam' | 'unsafe' | 'other';
export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  privacy: '涉及他人隐私', harassment: '骚扰或攻击', spam: '广告或刷屏',
  unsafe: '可能有安全风险', other: '其他',
};
export const reportShare = (roomId: string, shareId: string, reason: ReportReason) =>
  callResult<{ ok: boolean; created: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/shares/${encodeURIComponent(shareId)}/report`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  );

export interface PrayerReport {
  id: string; shareId: string; reason: ReportReason; createdAt: number; hidden: boolean; excerpt: string;
}

/** 本房收到的举报（仅 manager）。不含举报人，也不含匿名作者。 */
export const fetchPrayerReports = (roomId: string) =>
  callResult<{ reports: PrayerReport[] }>(`/api/rooms/${encodeURIComponent(roomId)}/prayer/reports`);

/** 隐藏 / 取消隐藏（仅 manager）。与「删除」区分：删除是作者的权利，隐藏是治理手段。 */
export const setShareHidden = (roomId: string, shareId: string, hidden: boolean, reason?: string) =>
  callResult<{ ok: boolean; hidden: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/shares/${encodeURIComponent(shareId)}/${hidden ? 'hide' : 'unhide'}`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  );

export const deletePrayerShare = (roomId: string, shareId: string) =>
  callResult<{ ok: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/shares/${encodeURIComponent(shareId)}`,
    { method: 'DELETE' },
  );

/** 登记 / 取消「我为你祷告」。 */
export const setIntercession = (roomId: string, shareId: string, on: boolean) =>
  callResult<{ ok: boolean; intercessions: number; didIntercede: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/shares/${encodeURIComponent(shareId)}/intercede`,
    { method: on ? 'POST' : 'DELETE' },
  );

/**
 * 在线心跳。**不再传 name / avatar / role**——SEC-2 起服务端只从 users 表
 * 读取权威显示名，客户端传了也会被忽略（防止把自己显示成「王牧师」）。
 */
export const sendHeartbeat = (roomId: string) =>
  call<{ ok: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/heartbeat`, { method: 'POST' },
  );

/** 只清在线。keepalive：页面正在关掉时请求也能发出去（#9）。 */
export const leavePresence = (roomId: string, opts?: { keepalive?: boolean }) =>
  call<{ ok: boolean }>(
    `/api/rooms/${encodeURIComponent(roomId)}/prayer/presence`,
    { method: 'DELETE', ...(opts?.keepalive ? { keepalive: true } : {}) },
  );

/** 「5 分钟前」。服务器时间为基准，避免客户端时钟偏差导致「-3 分钟前」。 */
export function relativeTime(at: number, nowMs: number): string {
  const s = Math.max(0, Math.floor((nowMs - at) / 1000));
  if (s < 60) return '刚刚';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}
