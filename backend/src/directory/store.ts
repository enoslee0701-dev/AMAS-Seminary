import { contentTextFilter, defaultTextFilter } from '../live/store.js';

/**
 * 语音房 2.0 · 直播登记（大厅「正在进行」，V-12）。设计文档 §6.1、§7.5。
 *
 * 只在进程内存，不写数据库。房主 / 同工进房时上报本场资料（主题、形式、标题、公告、是否在大厅显示），
 * 大厅按需取「有人在线」的房间。全部人离开 10 分钟后注销。
 *
 * 谁能看到（listingVisible）：
 *   · 宣教分享（安全模式）一律不列，连成员也不列；
 *   · 没人在线不列（不写假数字）；
 *   · 自己是成员的房间列出（有密码也列——你本来就进得去）；
 *   · 不是成员：只列「没有密码、且房主选了在大厅显示」的房间。房主没选的不列——
 *     V-12 之前开的房没有这个选择，房主从没同意被公开列出。
 */

export const DIRECTORY_LIMITS = {
  titleMax: 40,
  noticeMax: 140,
  idleGcMs: 10 * 60_000,
  /** 内存里最多登记多少间（防滥用）。超出时拒绝新登记，已登记的照常更新。 */
  maxRooms: 500,
  /** 一次最多返回多少间。 */
  listMax: 50,
} as const;

export const DIRECTORY_THEMES = [
  'prayer', 'praise', 'bible', 'study', 'preaching', 'fellowship', 'devotion', 'classroom', 'mission',
] as const;
export type DirectoryTheme = typeof DIRECTORY_THEMES[number];
/** 安全模式主题：永不出现在大厅。 */
export const UNLISTED_THEMES: ReadonlySet<string> = new Set(['mission']);

export interface ProfileInput {
  theme: DirectoryTheme;
  format: string | null;
  title: string;
  notice: string | null;
  listed: boolean;
}

export interface LiveProfile extends ProfileInput {
  roomId: string;
  startedAt: number;
  updatedAt: number;
  lastOnline: number;
}

export type ParseResult = { ok: true; value: ProfileInput } | { ok: false; message: string };

function cleanText(v: unknown, max: number, field: string, required: boolean): { ok: true; value: string | null } | { ok: false; message: string } {
  if (v === undefined || v === null || v === '') {
    return required ? { ok: false, message: `${field}不能为空` } : { ok: true, value: null };
  }
  if (typeof v !== 'string') return { ok: false, message: `${field}不合法` };
  const t = v.trim();
  if (!t) return required ? { ok: false, message: `${field}不能为空` } : { ok: true, value: null };
  if ([...t].length > max) return { ok: false, message: `${field}最多 ${max} 个字` };
  if (!defaultTextFilter(t)) return { ok: false, message: `${field}里有不能显示的字符` };
  if (!contentTextFilter(t)) return { ok: false, message: `${field}里有不合适的词语，请修改` };
  return { ok: true, value: t };
}

export function parseProfile(body: unknown): ParseResult {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!DIRECTORY_THEMES.includes(b.theme as DirectoryTheme)) return { ok: false, message: '主题不合法' };
  const theme = b.theme as DirectoryTheme;
  let format: string | null = null;
  if (b.format !== undefined && b.format !== null) {
    if (typeof b.format !== 'string' || !/^[a-z]+\.[a-z]+$/.test(b.format) || !b.format.startsWith(`${theme}.`)) {
      return { ok: false, message: '聚会形式不合法' };
    }
    format = b.format;
  }
  const title = cleanText(b.title, DIRECTORY_LIMITS.titleMax, '标题', true);
  if (!title.ok) return title;
  const notice = cleanText(b.notice, DIRECTORY_LIMITS.noticeMax, '公告', false);
  if (!notice.ok) return notice;
  if (typeof b.listed !== 'boolean') return { ok: false, message: '请说明是否在大厅显示' };
  return { ok: true, value: { theme, format, title: title.value!, notice: notice.value, listed: b.listed } };
}

/** 这间房此刻能不能让这个人在大厅看到。 */
export function listingVisible(p: Pick<LiveProfile, 'theme' | 'listed'>, ctx: { online: number; hasPassword: boolean; isMember: boolean }): boolean {
  if (UNLISTED_THEMES.has(p.theme)) return false;
  if (ctx.online <= 0) return false;
  if (ctx.isMember) return true;
  return p.listed && !ctx.hasPassword;
}

export type OnlineCount = (roomId: string) => Promise<number | null>;

export class LiveDirectory {
  private readonly rooms = new Map<string, LiveProfile>();
  constructor(private readonly clock: () => number = Date.now) {}

  /** 登记 / 更新本场资料。满了且是新房间 → false。 */
  put(roomId: string, input: ProfileInput): LiveProfile | null {
    const now = this.clock();
    const prev = this.rooms.get(roomId);
    if (!prev && this.rooms.size >= DIRECTORY_LIMITS.maxRooms) return null;
    const next: LiveProfile = {
      ...input, roomId,
      startedAt: prev?.startedAt ?? now,
      updatedAt: now,
      lastOnline: now,
    };
    this.rooms.set(roomId, next);
    return next;
  }

  get(roomId: string): LiveProfile | undefined { return this.rooms.get(roomId); }
  remove(roomId: string): boolean { return this.rooms.delete(roomId); }
  /** 按开始时间从早到晚（大厅再按在线人数排）。 */
  all(): LiveProfile[] { return [...this.rooms.values()].sort((a, b) => a.startedAt - b.startedAt); }
  get size(): number { return this.rooms.size; }

  /** 有人在线就续期；全部人离开满 10 分钟注销。查不到在线人数（null）的这一轮不动。 */
  async sweepAll(onlineCount: OnlineCount): Promise<void> {
    for (const roomId of [...this.rooms.keys()]) {
      let n: number | null = null;
      try { n = await onlineCount(roomId); } catch { n = null; }
      const p = this.rooms.get(roomId);
      if (!p || n === null) continue;
      const now = this.clock();
      if (n > 0) p.lastOnline = now;
      else if (now - p.lastOnline >= DIRECTORY_LIMITS.idleGcMs) this.rooms.delete(roomId);
    }
  }

  reset(): void { this.rooms.clear(); }
}

export const liveDirectory = new LiveDirectory();
