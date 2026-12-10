import { contentTextFilter } from '../live/store.js';

/**
 * 宣教分享房「台上化名」（V-DEC5，Enos 2026-12-10 按建议定：放开，但有三条护栏）。设计文档 §5.9。
 *
 *   1. 化名一律带「化名」标记：标记由服务器拼进显示名（「小李（化名）」），客户端去不掉；
 *   2. 只在本房、只在安全模式的房间：房主进宣教分享房时向服务器声明安全模式；没声明的房间不收化名；
 *   3. 主持看得到真实账号：主持拿到的显示名是「小李（化名 · 王某）」。
 *
 * 另外：化名不能带职分称呼（牧师、传道……），避免冒充；过滤词照样过。
 * 全部只在内存：本场有效，服务器重启或房主关掉安全模式就没了。不写数据库。
 */

export const ALIAS_MAX = 12;
const TITLES = ['牧师', '传道', '长老', '执事', '主教', '神父', '修女', '院长', '校长', '教授', '老师', '同工', '主持', '房主', '管理员', '官方'];

export type AliasError = 'NOT_SAFETY' | 'BAD_ALIAS' | 'TITLE' | 'BLOCKED_TEXT';
export const ALIAS_ERROR_TEXT: Record<AliasError, string> = {
  NOT_SAFETY: '只有宣教分享房（安全模式）可以用化名',
  BAD_ALIAS: `化名要 1–${ALIAS_MAX} 个字`,
  TITLE: '化名不能带职分称呼（如牧师、传道、长老）',
  BLOCKED_TEXT: '化名里有不合适的词语，请换一个',
};

export function checkAlias(raw: unknown): { ok: true; alias: string } | { ok: false; code: AliasError } {
  if (typeof raw !== 'string') return { ok: false, code: 'BAD_ALIAS' };
  const alias = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const n = [...alias].length;
  if (n < 1 || n > ALIAS_MAX || /[（）()]/.test(alias)) return { ok: false, code: 'BAD_ALIAS' };
  if (!contentTextFilter(alias)) return { ok: false, code: 'BLOCKED_TEXT' };
  if (TITLES.some(t => alias.includes(t))) return { ok: false, code: 'TITLE' };
  return { ok: true, alias };
}

export interface NamedEntry { userId: string; name: string }

export class AliasStore {
  private readonly safety = new Set<string>();
  private readonly aliases = new Map<string, Map<string, string>>();

  setSafety(roomId: string, on: boolean): void {
    if (on) this.safety.add(roomId);
    else { this.safety.delete(roomId); this.aliases.delete(roomId); }
  }

  isSafety(roomId: string): boolean { return this.safety.has(roomId); }

  setAlias(roomId: string, userId: string, raw: unknown): { ok: true; alias: string | null } | { ok: false; code: AliasError } {
    if (!this.safety.has(roomId)) return { ok: false, code: 'NOT_SAFETY' };
    if (raw === null) {
      this.aliases.get(roomId)?.delete(userId);
      return { ok: true, alias: null };
    }
    const c = checkAlias(raw);
    if (!c.ok) return c;
    let m = this.aliases.get(roomId);
    if (!m) { m = new Map(); this.aliases.set(roomId, m); }
    m.set(userId, c.alias);
    return { ok: true, alias: c.alias };
  }

  aliasOf(roomId: string, userId: string): string | null {
    if (!this.safety.has(roomId)) return null;
    return this.aliases.get(roomId)?.get(userId) ?? null;
  }

  /** 别人看到的名字：有化名就是「化名（化名）」，否则原名。 */
  publicName(roomId: string, userId: string, realName: string): string {
    const a = this.aliasOf(roomId, userId);
    return a ? `${a}（化名）` : realName;
  }

  /** 在线名单按看的人换名字：主持多看到真实账号；别人看不到真头像（头像也认得出人）。 */
  decorate<T extends NamedEntry & { avatar?: string | null }>(roomId: string, entries: T[], viewerIsManager: boolean): (T & { alias?: true })[] {
    return entries.map(e => {
      const a = this.aliasOf(roomId, e.userId);
      if (!a) return e;
      return viewerIsManager
        ? { ...e, alias: true as const, name: `${a}（化名 · ${e.name || '弟兄姊妹'}）` }
        : { ...e, alias: true as const, name: `${a}（化名）`, ...('avatar' in e ? { avatar: null } : {}) };
    });
  }

  /** 测试用 */
  reset(): void { this.safety.clear(); this.aliases.clear(); }
}

export const aliasStore = new AliasStore();
