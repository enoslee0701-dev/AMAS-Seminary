// 成长文档（assessmentStorage 的 'doc' 格）唯一的读写入口。
//
// 一份文档里住着两样东西：九维测评（scores …）与信仰成长档案（christianProfile …）。
// 学员可以只做其中一样，所以**有文档不等于有九维测评**，读的一方要自己判断。
//
// 写入一律整份写（保留自己不认识的字段）、盖上 updatedAt、排队同步。
// 这些是关于信仰的资料，**本人选了「存到账号」才会离开这台设备**（services/faithSync.ts）。
// 撤销不是删掉本机那份，而是写一份只有 clearedAt 的空文档：它会覆盖服务器上的副本，
// 也让「没推成功、服务器还留着旧档案」的情况在下次打开时不会把旧档案带回来。

import { getAssessmentIdentity, readSlot, writeSlot } from './assessmentStorage';
import { readFaithChoice } from './faithChoice';
import { scheduleGrowthPush } from './growthSyncService';

export interface GrowthDocument {
  v: 2;
  updatedAt?: string;
  clearedAt?: string;
  completedAt?: string;
  scores?: Record<string, number>;
  christianProfile?: { completedAt?: string };
  gifts?: { completedAt?: string };
  [key: string]: unknown;
}

const isGrowthDoc = (d: unknown): d is GrowthDocument =>
  Boolean(d) && typeof d === 'object' && (d as GrowthDocument).v === 2;

export function readGrowthDoc(): GrowthDocument | null {
  try {
    const raw = readSlot('doc');
    const d: unknown = raw ? JSON.parse(raw) : null;
    return isGrowthDoc(d) ? d : null;
  } catch { return null; }
}

/** 这份文档最后一次变动的时间。updatedAt 之前存下的旧文档按各部分的完成时间算。 */
export function growthDocTime(d: GrowthDocument): number {
  const times = [d.updatedAt, d.clearedAt, d.completedAt, d.christianProfile?.completedAt, d.gifts?.completedAt]
    .map(t => (t ? Date.parse(t) : NaN)).filter(Number.isFinite);
  return times.length ? Math.max(...times) : 0;
}

/** 撤销之后留下的空文档。删除总要传到账号，不看有没有同意上传。 */
const isErased = (d: GrowthDocument): boolean =>
  Boolean(d.clearedAt) && Object.keys(d).every(k => k === 'v' || k === 'clearedAt' || k === 'updatedAt');

const syncIfAllowed = (doc: unknown): void => {
  if (readFaithChoice() === 'account') scheduleGrowthPush(doc);
};

/**
 * 写入并排队同步，返回写下的那份。
 * `touch: false` 用于由已有内容推导出来的字段：不算学员的改动，不该盖过别的设备上更新的文档。
 */
export function commitGrowthDoc<T extends object>(doc: T, opts: { touch?: boolean } = {}): T {
  const next = opts.touch === false ? doc : { ...doc, updatedAt: new Date().toISOString() };
  try { writeSlot('doc', JSON.stringify(next)); } catch { /* 存不下时内存里那份仍可用，同步照常 */ }
  syncIfAllowed(next);
  return next;
}

/** 撤销：清空本机，并用空文档覆盖服务器上的副本。删除不需要先同意上传。 */
export function eraseGrowthDoc(): void {
  const now = new Date().toISOString();
  const empty = { v: 2, clearedAt: now, updatedAt: now };
  try { writeSlot('doc', JSON.stringify(empty)); } catch { /* 下面照样清服务器那份 */ }
  scheduleGrowthPush(empty);
}

/**
 * 处理从服务器拉回来的文档。`owner` 是**发起请求那一刻**的身份：换了人就什么都不做。
 * 服务器较新 → 写进本机；本机较新（多半是上次没推成功）→ 保留本机并补推一次。
 */
export function adoptServerGrowth(server: unknown, owner: string | null): 'adopted' | 'kept' {
  if (!isGrowthDoc(server) || !owner || getAssessmentIdentity() !== owner) return 'kept';
  const local = readGrowthDoc();
  if (local) {
    const diff = growthDocTime(server) - growthDocTime(local);
    if (diff < 0) (isErased(local) ? scheduleGrowthPush : syncIfAllowed)(local);
    if (diff <= 0) return 'kept';
  }
  return writeSlot('doc', JSON.stringify(server), owner) ? 'adopted' : 'kept';
}
