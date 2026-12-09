import { fetchAuthed } from './authService';

/**
 * 语音房 2.0 · 房间看板（V-09）。后端 backend/src/board/store.ts，只在内存。
 *   slides    歌词 / 讲道提纲 / 话题卡 / 查经问题卡 / 灵修步骤：按顺序翻，全房看同一项
 *   rotation  轮流读经：经节按顺序分给读的人，读到谁谁的经节高亮
 *   memory    背经接龙（V-14）：一段经文先隐藏，台上按顺序每人背一节，主持点「对」才显示。看板不存经文
 */

function apiBase(): string {
  const v = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL ?? '').toString();
  return v.replace(/\/+$/, '');
}

export type SlideVariant = 'lyrics' | 'outline' | 'topics' | 'study' | 'steps';

export interface SlidesBoard { kind: 'slides'; variant: SlideVariant; title: string; items: string[]; seconds: number[]; current: number }
export interface RotationBoard {
  kind: 'rotation'; book: string; chapter: number; verseCount: number; perPerson: number; readers: string[]; current: number;
}
export interface MemoryBoard {
  kind: 'memory'; book: string; chapter: number; from: number; to: number; readers: string[];
  /** 正在背第几节（0 起，相对 from）；= 节数 表示背完了。 */
  current: number;
}
export type Board = SlidesBoard | RotationBoard | MemoryBoard;
/** 本场歌单（V-16，与看板并存）。current = -1 表示还没开始唱。 */
export interface Setlist { songs: string[]; current: number }
/** 读经计划（V-17，与看板并存）。current = -1 表示还没开始。 */
export interface ReadingPlan { items: { book: string; chapter: number }[]; current: number }
export interface BoardState { roomId: string; revision: number; board: Board | null; setlist?: Setlist | null; plan?: ReadingPlan | null }

export type SlidesInput = Omit<SlidesBoard, 'current' | 'seconds'> & { seconds?: number[] };
export type RotationInput = Omit<RotationBoard, 'current'>;
export type MemoryInput = Omit<MemoryBoard, 'current'>;

export type BoardCommand =
  | { type: 'set'; board: SlidesInput | RotationInput | MemoryInput }
  | { type: 'goto'; index: number }
  | { type: 'next' } | { type: 'prev' } | { type: 'done' } | { type: 'clear' }
  | { type: 'setlist_set'; songs: string[] } | { type: 'setlist_goto'; index: number } | { type: 'setlist_clear' }
  | { type: 'plan_set'; items: { book: string; chapter: number }[] } | { type: 'plan_goto'; index: number } | { type: 'plan_clear' };

export type BoardErrorCode = 'FORBIDDEN' | 'BAD_REQUEST' | 'NOT_FOUND' | 'CONFLICT' | 'NETWORK' | 'NOT_CONFIGURED' | 'SERVER';
export const BOARD_ERROR_TEXT: Record<BoardErrorCode, string> = {
  FORBIDDEN: '这一步需要主持来操作',
  BAD_REQUEST: '内容不合法',
  NOT_FOUND: '现在没有在用的看板',
  CONFLICT: '看板刚有变化，已为你刷新，请再试一次',
  NETWORK: '网络不太好，这一步没有送到',
  NOT_CONFIGURED: '需要连接服务器才能同步',
  SERVER: '服务器暂时出了问题，请稍后再试',
};
export type BoardResult = { ok: true; state: BoardState } | { ok: false; code: BoardErrorCode; message: string };

export const BOARD_LIMITS = { titleMax: 40, itemsMax: 60, itemMax: 600, totalMax: 12_000, memoryMax: 30, setlistMax: 30, songTitleMax: 40, planMax: 20 } as const;

const KNOWN = new Set(Object.keys(BOARD_ERROR_TEXT));
const enc = encodeURIComponent;

async function call(path: string, init?: RequestInit): Promise<BoardResult> {
  const base = apiBase();
  if (!base) return { ok: false, code: 'NOT_CONFIGURED', message: BOARD_ERROR_TEXT.NOT_CONFIGURED };
  let res: Response;
  try {
    res = await fetchAuthed(`${base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    return { ok: false, code: 'NETWORK', message: BOARD_ERROR_TEXT.NETWORK };
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* 非 JSON */ }
  if (res.ok && body && typeof body === 'object' && 'revision' in body) return { ok: true, state: body as BoardState };
  const b = (body ?? {}) as { error?: string; message?: string };
  const code: BoardErrorCode = b.error && KNOWN.has(b.error) ? b.error as BoardErrorCode
    : res.status === 403 ? 'FORBIDDEN' : res.status >= 500 ? 'SERVER' : 'BAD_REQUEST';
  return { ok: false, code, message: b.message || BOARD_ERROR_TEXT[code] };
}

export const fetchBoard = (roomId: string) => call(`/api/rooms/${enc(roomId)}/board`);
export const sendBoardCommand = (roomId: string, cmd: BoardCommand, expectedRevision?: number) =>
  call(`/api/rooms/${enc(roomId)}/board/commands`, {
    method: 'POST', body: JSON.stringify(expectedRevision === undefined ? cmd : { ...cmd, expectedRevision }),
  });

/** 与后端 rotationSegments 一致：每人 perPerson 节，按读的人顺序轮转，直到本章读完。 */
export interface Segment { index: number; userId: string; from: number; to: number }
export function rotationSegments(b: Pick<RotationBoard, 'verseCount' | 'perPerson' | 'readers'>): Segment[] {
  const out: Segment[] = [];
  if (!b.readers.length || b.perPerson < 1) return out;
  for (let from = 1, k = 0; from <= b.verseCount; from += b.perPerson, k++) {
    out.push({ index: k, userId: b.readers[k % b.readers.length]!, from, to: Math.min(from + b.perPerson - 1, b.verseCount) });
  }
  return out;
}

/** 把一整首歌词按空行分成段（每段可多行）。 */
export function splitSections(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
}

/** 与后端 memoryReciter 一致：第 i 节（0 起）由谁背——每人一节，按顺序轮转。 */
export function memoryReciter(b: Pick<MemoryBoard, 'readers'>, i: number): string | null {
  return b.readers.length ? b.readers[i % b.readers.length]! : null;
}
