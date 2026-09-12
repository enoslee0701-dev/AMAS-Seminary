// courseMaterialStore.ts — 讲义在 App 里留一份，离线也读得到。
//
// ## 为什么要有这个
//
// `downloadCourseFile` 能确认的只有「字节取回来了，并**尝试**交给系统保存」
// （`a.click()` 不回执）。于是界面只敢写「已取回」—— 学员在没网的地方打开
// App，手上什么都没有。这个存储层要让「已离线保存」变成 App 自己能确认的事实：
//
//   写进去 → 读回来 → **逐字节比对** → 比对过了才算保存成功
//
// ## 存 ArrayBuffer，不存 Blob
//
// 结构化克隆并非所有运行时都完整保留 Blob（旧 WebKit 不能把 Blob 存进 IDB；
// 本仓测试环境 fake-indexeddb 里取回来的 Blob 是个空壳，`size` 是 undefined）。
// 字节存 ArrayBuffer 是到处都成立的那一种，读的时候再包回 Blob。
//
// ## 授权与身份
//
// **缓存不是绕过授权的后门。** 记录的键是 `owner::courseId::fileId`，
// 记录体里再存一份 owner，读的时候两边都要对得上 —— 换个账号登录，
// 既列不到、也读不出上一个人存的讲义。没有身份时**一个字节都不写**。
//
// 字节从哪来仍然是原来那条授权路径（`fetchAuthed` 的 GET），这一层只负责
// 把**已经被授权取回**的字节留在本机。
//
// ## 删除
//
// 只有用户显式删除这一条路。容量不够时**拒绝新文件**，绝不替用户腾地方 ——
// 已经存下的讲义是他自己攒的。

const DB_NAME = 'amas_course_materials';
const DB_VERSION = 1;
const STORE = 'materials';
/** 软上限：跟 imageStore 一样保守，超了就拒绝新文件，不动既有的。 */
export const SOFT_QUOTA_BYTES = 50 * 1024 * 1024;

export interface MaterialMeta {
  courseId: string;
  fileId: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  savedAt: number;
}

interface MaterialRecord extends MaterialMeta {
  key: string;
  owner: string;
  bytes: ArrayBuffer;
}

/**
 * 保存失败的原因。**每一种都说得出具体是什么**，不合并成一句「保存失败」。
 *
 * ```
 * no-identity     没有登录身份 —— 一个字节都没写
 * unavailable     这个运行时没有 IndexedDB（隐私模式 / 老 WebView）
 * quota           容量不够：新文件没存下，**既有文件原封不动**
 * verify-failed   写完读回来对不上 —— 不留没验过的字节
 * error           其它写入错误
 * ```
 */
export type SaveFailReason = 'no-identity' | 'unavailable' | 'quota' | 'verify-failed' | 'error';

export interface SaveResult {
  /** true 只在「事务完成 + 读回来逐字节对得上」之后才给。 */
  ok: boolean;
  reason?: SaveFailReason;
  sizeBytes?: number;
  /**
   * 这次失败**有没有动到已经存下的文件**。
   *
   * true  = 一份都没少（容量不够、没身份、IDB 不可用、事务中止都属于这一类：
   *         要么根本没写，要么事务整体回滚）
   * false = 有东西没保住（目前只有一种：写完读回来对不上，那份没验过的记录被删掉，
   *         同名的旧副本已经被它顶掉了）—— 这时候界面必须说清楚
   */
  keptExisting: boolean;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      console.warn('[courseMaterialStore] IndexedDB unavailable in this runtime.');
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      console.warn('[courseMaterialStore] open failed:', req.error);
      resolve(null);
    };
  });
  return dbPromise;
}

/** 测试用：换一个运行时（或清掉缓存的连接）之后重新开库。 */
export function __resetForTests(): void { dbPromise = null; }

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('tx aborted'));
    tx.onerror = () => reject(tx.error ?? new Error('tx errored'));
  });
}

const keyOf = (owner: string, courseId: string, fileId: string) => `${owner}::${courseId}::${fileId}`;

function getRecord(db: IDBDatabase, key: string): Promise<MaterialRecord | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as MaterialRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch (err) {
      console.warn('[courseMaterialStore] get failed:', err);
      resolve(null);
    }
  });
}

function allRecords(db: IDBDatabase): Promise<MaterialRecord[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as MaterialRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch (err) {
      console.warn('[courseMaterialStore] getAll failed:', err);
      resolve([]);
    }
  });
}

/**
 * 先问一句「这份有多大」。
 *
 * 三种输入都自带长度，问它不用把字节复制一遍 —— 超上限时本来就要拒绝，
 * 为了拒绝先复制几十兆是白费力气（真机上更明显）。
 */
function declaredSize(input: ArrayBuffer | Uint8Array | Blob): number | null {
  if (input instanceof ArrayBuffer) return input.byteLength;
  if (typeof Uint8Array !== 'undefined' && input instanceof Uint8Array) return input.byteLength;
  if (typeof Blob !== 'undefined' && input instanceof Blob) return input.size;
  return null;
}

async function toArrayBuffer(input: ArrayBuffer | Uint8Array | Blob): Promise<ArrayBuffer | null> {
  if (input instanceof ArrayBuffer) return input;
  if (typeof Uint8Array !== 'undefined' && input instanceof Uint8Array) {
    return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  }
  if (typeof Blob !== 'undefined' && input instanceof Blob && typeof input.arrayBuffer === 'function') {
    try { return await input.arrayBuffer(); } catch { return null; }
  }
  return null;
}

/** 逐字节比对。「已离线保存」这句话就靠它撑着，所以不抽样、不只比长度。 */
function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/**
 * 把一份讲义存到本机。**用户显式点了才调用。**
 *
 * 顺序是刻意的：先算容量（不够就连写都不写，既有文件毫发无损）→ 单个事务写入
 * （事务中止 = 什么都没改）→ 读回来逐字节比对 → 过了才回 ok。
 */
export async function saveMaterial(
  owner: string | null,
  meta: { courseId: string; fileId: string; filename: string; mime: string },
  input: ArrayBuffer | Uint8Array | Blob,
): Promise<SaveResult> {
  /* 下面这三种都是「连写都没写」，已经存下的东西一份不少。 */
  if (!owner) return { ok: false, reason: 'no-identity', keptExisting: true };
  const db = await openDb();
  if (!db) return { ok: false, reason: 'unavailable', keptExisting: true };

  const key = keyOf(owner, meta.courseId, meta.fileId);
  const existing = await getRecord(db, key);

  /* 容量：把这一份要顶掉的旧副本先减掉再算，重存同一份不该被自己挡住。 */
  const all = await allRecords(db);
  const used = all.reduce((n, r) => n + (r.sizeBytes || 0), 0) - (existing?.sizeBytes ?? 0);
  const claimed = declaredSize(input);
  if (claimed !== null && used + claimed > SOFT_QUOTA_BYTES) {
    console.warn(`[courseMaterialStore] soft quota would be exceeded; refusing before copy. used=${used} add=${claimed}`);
    return { ok: false, reason: 'quota', keptExisting: true };
  }

  const bytes = await toArrayBuffer(input);
  if (!bytes) return { ok: false, reason: 'error', keptExisting: true };

  if (used + bytes.byteLength > SOFT_QUOTA_BYTES) {
    console.warn(`[courseMaterialStore] soft quota would be exceeded; refusing. used=${used} add=${bytes.byteLength}`);
    /* 拒绝的是**新文件**：一个字节都没写，已经存下的讲义一份不少。
       绝不替用户腾地方 —— 那是他自己攒的。 */
    return { ok: false, reason: 'quota', keptExisting: true };
  }

  const rec: MaterialRecord = {
    key,
    owner,
    courseId: meta.courseId,
    fileId: meta.fileId,
    filename: meta.filename,
    mime: meta.mime || 'application/octet-stream',
    sizeBytes: bytes.byteLength,
    savedAt: Date.now(),
    bytes,
  };

  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(rec);
    await txDone(tx);
  } catch (err) {
    /* 事务中止 = 一个字节都没落下，之前那份还在（下面读一次确认，不靠推断）。 */
    const still = await getRecord(db, key);
    const quotaish = String((err as Error)?.name || '').includes('Quota')
      || /quota/i.test(String((err as Error)?.message || ''));
    console.warn('[courseMaterialStore] save tx failed:', err);
    /* 事务中止 = 整体回滚。同名旧副本若本来就有，读一次确认它还在（不靠推断）；
       本来没有就无所谓「保住」，同样算一份没少。 */
    return { ok: false, reason: quotaish ? 'quota' : 'error', keptExisting: existing ? Boolean(still) : true };
  }

  /* 写完了不等于写对了：读回来逐字节比对，这才是「已离线保存」的凭据。 */
  const back = await getRecord(db, key);
  if (!back || back.owner !== owner || !back.bytes || !sameBytes(back.bytes, bytes)) {
    console.warn('[courseMaterialStore] read-back verification failed; dropping record.');
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      await txDone(tx);
    } catch { /* 删不掉也不再声称保存成功 */ }
    return { ok: false, reason: 'verify-failed', keptExisting: false };
  }
  return { ok: true, sizeBytes: bytes.byteLength, keptExisting: true };
}

/** 读回字节。**owner 对不上就当没有** —— 换个账号不许读到别人的讲义。 */
export async function readMaterialBytes(
  owner: string | null, courseId: string, fileId: string,
): Promise<ArrayBuffer | null> {
  if (!owner) return null;
  const db = await openDb();
  if (!db) return null;
  const rec = await getRecord(db, keyOf(owner, courseId, fileId));
  if (!rec || rec.owner !== owner) return null;
  return rec.bytes ?? null;
}

/** 读回一个 Blob（用来交给 `URL.createObjectURL` 打开）。 */
export async function readMaterialBlob(
  owner: string | null, courseId: string, fileId: string,
): Promise<Blob | null> {
  const bytes = await readMaterialBytes(owner, courseId, fileId);
  if (!bytes) return null;
  const db = await openDb();
  const rec = db ? await getRecord(db, keyOf(owner!, courseId, fileId)) : null;
  try {
    return new Blob([bytes], { type: rec?.mime || 'application/octet-stream' });
  } catch {
    return null;
  }
}

/** 这个账号（可限定某门课）存了哪些讲义。只回元数据，不把字节拖出来。 */
export async function listMaterials(
  owner: string | null, courseId?: string,
): Promise<MaterialMeta[]> {
  if (!owner) return [];
  const db = await openDb();
  if (!db) return [];
  const all = await allRecords(db);
  return all
    .filter(r => r.owner === owner && (!courseId || r.courseId === courseId))
    .map(({ courseId: c, fileId, filename, mime, sizeBytes, savedAt }) =>
      ({ courseId: c, fileId, filename, mime, sizeBytes, savedAt }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * 删除一份。**只有用户显式点删除才会走到这里** ——
 * 容量不够时是拒绝新文件，不是替他清理旧文件。
 */
export async function deleteMaterial(
  owner: string | null, courseId: string, fileId: string,
): Promise<boolean> {
  if (!owner) return false;
  const db = await openDb();
  if (!db) return false;
  const key = keyOf(owner, courseId, fileId);
  const rec = await getRecord(db, key);
  if (!rec || rec.owner !== owner) return false;      // 不是你的，不给删
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    await txDone(tx);
    return true;
  } catch (err) {
    console.warn('[courseMaterialStore] delete failed:', err);
    return false;
  }
}
