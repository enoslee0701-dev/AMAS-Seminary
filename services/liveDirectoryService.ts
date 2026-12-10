import { fetchAuthed } from './authService';
import type { RoomType } from '../components/VoiceRoom/types';

/**
 * 语音房 2.0 · 大厅「正在进行」（V-12）。后端 backend/src/routes/directory.ts，只在内存。
 *
 *   fetchLiveRooms        此刻有人在线、且我能看到的房间（宣教分享永不列；有密码的只给成员；房主没选显示的只给成员）
 *   publishRoomProfile    主持上报本场资料：主题 / 形式 / 标题 / 公告 / 是否在大厅显示
 *   unpublishRoomProfile  主持从大厅撤下
 *
 * 人数都是服务器算的真数；拿不到就是拿不到，界面如实说，不补假数字。
 */

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export interface LiveRoom {
  roomId: string;
  theme: RoomType;
  format: string | null;
  title: string;
  notice: string | null;
  /** 主持此刻在线时才有（服务器给的名字）。 */
  hostName: string | null;
  online: number;
  onStage: number;
  locked: boolean;
  isMember: boolean;
  startedAt: number;
}

export interface RoomProfile {
  theme: RoomType;
  format: string | null;
  title: string;
  notice: string | null;
  listed: boolean;
}

export const DIRECTORY_LIMITS = { titleMax: 40, noticeMax: 140 } as const;

export type DirectoryErrorCode = 'NOT_CONFIGURED' | 'NETWORK' | 'FORBIDDEN' | 'BAD_REQUEST' | 'DIRECTORY_FULL' | 'RATE_LIMITED' | 'SERVER';
export const DIRECTORY_ERROR_TEXT: Record<DirectoryErrorCode, string> = {
  NOT_CONFIGURED: '没有连接服务器，看不到正在进行的房间',
  NETWORK: '连不上服务器，稍后再试',
  FORBIDDEN: '这一步需要主持来操作',
  BAD_REQUEST: '内容不合法',
  DIRECTORY_FULL: '大厅暂时登记不下更多房间，房间照常可用',
  RATE_LIMITED: '改得太频繁了，歇一下再试',
  SERVER: '服务器出了点问题，稍后再试',
};

export type DirectoryResult<T> = { ok: true; value: T } | { ok: false; code: DirectoryErrorCode; message: string };

const enc = encodeURIComponent;

async function call<T>(path: string, pick: (body: unknown) => T | null, init?: RequestInit): Promise<DirectoryResult<T>> {
  const base = apiBase();
  if (!base) return { ok: false, code: 'NOT_CONFIGURED', message: DIRECTORY_ERROR_TEXT.NOT_CONFIGURED };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    return { ok: false, code: 'NETWORK', message: DIRECTORY_ERROR_TEXT.NETWORK };
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* 非 JSON */ }
  if (res.ok) {
    const v = pick(body);
    if (v !== null) return { ok: true, value: v };
    return { ok: false, code: 'SERVER', message: DIRECTORY_ERROR_TEXT.SERVER };
  }
  const b = (body ?? {}) as { error?: string; code?: string; message?: string };
  const code: DirectoryErrorCode = b.error === 'DIRECTORY_FULL' ? 'DIRECTORY_FULL'
    : res.status === 429 || b.code === 'RATE_LIMITED' ? 'RATE_LIMITED'
      : res.status === 403 ? 'FORBIDDEN' : res.status >= 500 ? 'SERVER' : 'BAD_REQUEST';
  return { ok: false, code, message: (code === 'BAD_REQUEST' && b.message) || DIRECTORY_ERROR_TEXT[code] };
}

export const fetchLiveRooms = (theme?: RoomType) =>
  call<LiveRoom[]>(`/api/rooms/live${theme ? `?theme=${enc(theme)}` : ''}`,
    b => (b && typeof b === 'object' && Array.isArray((b as { rooms?: unknown }).rooms) ? (b as { rooms: LiveRoom[] }).rooms : null));

export const publishRoomProfile = (roomId: string, profile: RoomProfile) =>
  call<true>(`/api/rooms/${enc(roomId)}/live/profile`, () => true, { method: 'PUT', body: JSON.stringify(profile) });

export const unpublishRoomProfile = (roomId: string) =>
  call<true>(`/api/rooms/${enc(roomId)}/live/profile`, () => true, { method: 'DELETE' });

/** 第 2 期：主持现在的资料（本场登记的优先，没有就用服务器存下来的）。没有 → profile: null。只有成员能读。 */
export interface HostRoomProfile extends RoomProfile {
  updatedAt: number;
  source: 'live' | 'saved';
}

export const fetchRoomProfile = (roomId: string) =>
  call<{ profile: HostRoomProfile | null }>(`/api/rooms/${enc(roomId)}/profile`, b => {
    if (!b || typeof b !== 'object' || !('profile' in b)) return null;
    const x = b as { profile: unknown; source?: unknown };
    if (x.profile === null) return { profile: null };
    const p = x.profile as Partial<RoomProfile> & { updatedAt?: unknown };
    if (!p || typeof p.title !== 'string' || typeof p.theme !== 'string') return null;
    return {
      profile: {
        theme: p.theme, format: typeof p.format === 'string' ? p.format : null, title: p.title,
        notice: typeof p.notice === 'string' ? p.notice : null, listed: p.listed === true,
        updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : 0,
        source: x.source === 'live' ? 'live' : 'saved',
      },
    };
  });
