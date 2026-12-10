import { useSyncExternalStore } from 'react';
import { readScoped, writeScoped, subscribeScopedIdentity } from './scopedLocalStore';

/**
 * 语音房 · 我屏蔽的人（第 2 期，Enos 2026-12-10：屏蔽只影响我自己，不建表）。
 *
 *   屏蔽之后，在我这台设备上：看不到他在公屏的发言和署名提问，听不到他的声音。
 *   只记在本机、按登录账号分开存（scopedLocalStore）；对方不会知道。
 *   跟「举报」「主持拉黑」是两回事：那两样会让主持看到 / 写进服务器。
 */

const KEY = 'amas_voice_blocked';
const MAX = 200;

export interface BlockedPerson { userId: string; name: string; at: number }

const listeners = new Set<() => void>();
const notify = () => { for (const fn of [...listeners]) fn(); };

function parse(raw: string | null): BlockedPerson[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is BlockedPerson =>
      Boolean(x) && typeof x.userId === 'string' && x.userId.length > 0 && x.userId.length <= 64
      && typeof x.name === 'string' && typeof x.at === 'number').slice(0, MAX);
  } catch {
    return [];
  }
}

export function listBlocked(): BlockedPerson[] {
  return parse(readScoped(KEY));
}

export function isBlocked(userId: string): boolean {
  return listBlocked().some(p => p.userId === userId);
}

/** 返回 false = 没登录（不知道记给谁）或本机存不下。 */
export function blockPerson(userId: string, name: string): boolean {
  const list = listBlocked().filter(p => p.userId !== userId);
  const ok = writeScoped(KEY, JSON.stringify([{ userId, name: name.slice(0, 40), at: Date.now() }, ...list].slice(0, MAX)));
  if (ok) notify();
  return ok;
}

export function unblockPerson(userId: string): void {
  const list = listBlocked();
  if (!list.some(p => p.userId === userId)) return;
  writeScoped(KEY, JSON.stringify(list.filter(p => p.userId !== userId)));
  notify();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const offIdentity = subscribeScopedIdentity(fn);
  return () => { listeners.delete(fn); offIdentity(); };
}

// useSyncExternalStore 要求同样的数据给同一个对象
let cacheRaw: string | null | undefined;
let cacheSet: ReadonlySet<string> = new Set();
function snapshot(): ReadonlySet<string> {
  const raw = readScoped(KEY);
  if (raw !== cacheRaw) {
    cacheRaw = raw;
    cacheSet = new Set(parse(raw).map(p => p.userId));
  }
  return cacheSet;
}

/** 我屏蔽的人（id 集合），本机任何地方改了都会刷新。 */
export function useBlocked(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
