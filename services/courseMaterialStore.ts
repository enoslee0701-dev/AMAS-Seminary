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
  /** 这一版是哪一次保存写的。暂存键上也带着它 —— 清理只认自己这一版。 */
  attemptId: string;
  /** 这次保存是什么时候**开始**的。用来判「后来的那一版不许被更早的盖回去」。 */
  startedAt: number;
  /** 暂存中：还没验过的字节。列表、读取、删除一律跳过它。 */
  pending?: boolean;
}

/** 暂存键的中缀：`<正式键>::pending::<attemptId>`。 */
const PENDING_MARK = '::pending::';
/** 崩溃 / 关页面留下的暂存版本，超过这个时间就可以顺手清掉（只清自己账号的）。 */
const PENDING_TTL_MS = 10 * 60 * 1000;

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
   * 提交协议改成「先暂存、验过再提交」之后，这一栏在所有失败路径上都是 true：
   * 新字节在验完之前根本进不了正式键，验不过就只删自己那一版暂存。
   * 留着这一栏是为了**让界面照实说**，也为了将来真出现「没保住」时有地方讲。
   */
  keptExisting: boolean;
  /**
   * 提交时发现**已经有一版更晚开始的保存**落在那里了（并发保存同一份）。
   * 这时不拿自己这一版盖回去 —— 文件确实在本机，只是那一版比我们新。
   */
  keptNewer?: boolean;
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

function newAttemptId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return (crypto as Crypto).randomUUID();
  return `a_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** 删掉指定的几个键。**调用方只传自己这一版的暂存键** —— 正式键永远不在这里出现。 */
async function deleteKeys(db: IDBDatabase, keys: string[]): Promise<void> {
  if (!keys.length) return;
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const k of keys) store.delete(k);
    await txDone(tx);
  } catch (err) {
    console.warn('[courseMaterialStore] cleanup failed:', err);
  }
}

/** 按键读一条**原样**的记录（包括暂存版本）。只有保存流程验自己那一版时用。 */
function getRaw(db: IDBDatabase, key: string): Promise<MaterialRecord | null> {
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

/** 正式记录。**暂存版本一律当没有** —— 没验过的字节不许被任何人读到。 */
async function getRecord(db: IDBDatabase, key: string): Promise<MaterialRecord | null> {
  const rec = await getRaw(db, key);
  return rec && !rec.pending ? rec : null;
}

/**
 * 全部记录。默认**跳过暂存版本**；算容量时才连暂存一起算（它们也占地方）。
 *
 * ⚠ 成本记明（监督 b7d 复审指出，非阻断）：`getAll()` 会把每条记录的
 * ArrayBuffer 一起拉进内存 —— 列目录其实只需要元数据。
 * 后续可以改成 `openCursor` 逐条取元数据、或把字节拆到另一个 store；
 * 本包不先扩范围。
 */
function allRecords(db: IDBDatabase, opts: { includePending?: boolean } = {}): Promise<MaterialRecord[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => {
        const rows = (req.result as MaterialRecord[]) ?? [];
        resolve(opts.includePending ? rows : rows.filter(r => !r.pending));
      };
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
  /*
   * 这次保存是**什么时候被发起的**（用户点下去的那一刻），在函数第一行就记下。
   *
   * 提交时拿它跟正式键上那一版比：比我们晚发起的那一版已经在了，就不盖回去。
   * 不能等到「取完字节、准备写」再记 —— 那样一次慢的保存（大文件、慢解码）
   * 反而会显得比后发起的那次还新，正好把别人的更新抹掉。
   */
  const startedAt = Date.now();
  /* 下面这几种都是「连写都没写」，已经存下的东西一份不少。 */
  if (!owner) return { ok: false, reason: 'no-identity', keptExisting: true };
  const db = await openDb();
  if (!db) return { ok: false, reason: 'unavailable', keptExisting: true };

  const key = keyOf(owner, meta.courseId, meta.fileId);
  const existing = await getRecord(db, key);

  /* 容量：把这一份要顶掉的旧副本先减掉再算，重存同一份不该被自己挡住。
     暂存版本也占地方，所以一起算进 used。 */
  const all = await allRecords(db, { includePending: true });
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

  /* 顺手清掉自己账号下过期的暂存版本（崩溃 / 关页面留下的）。
     只清**明显过期**的，免得把另一次正在进行的保存扫掉。 */
  const staleMine = all
    .filter(r => r.pending && r.owner === owner && Date.now() - (r.startedAt ?? 0) > PENDING_TTL_MS)
    .map(r => r.key);
  if (staleMine.length) await deleteKeys(db, staleMine);

  const attemptId = newAttemptId();
  const stagingKey = `${key}${PENDING_MARK}${attemptId}`;

  /*
   * ## 提交协议：先暂存 → 验过 → 再提交
   *
   * 上一版是「直接 put 正式键 → 再读回来验 → 验不过就 delete 正式键」。
   * 两个真问题（监督静态复审指出，属实）：
   *
   * ```
   * 丢数据   新字节先把旧副本顶掉了，验不过再删，等于把用户原本好好的那一份弄没
   * 并发     同一个键两次保存交错时，A 可能读到 B 刚写的字节去「验自己」，
   *          然后 A 的清理还会把 B 已经写成功的记录删掉
   * ```
   *
   * 现在：新字节先落在**自己这一版的暂存键**上（`<正式键>::pending::<attemptId>`），
   * 验的也是自己这一版；验不过只删自己这一版，正式键一个字节没动 ——
   * **旧版本全程可读**。验过了才在**一个事务里**把它搬到正式键并删掉暂存。
   */
  const stagingRec: MaterialRecord = {
    key: stagingKey,
    owner,
    courseId: meta.courseId,
    fileId: meta.fileId,
    filename: meta.filename,
    mime: meta.mime || 'application/octet-stream',
    sizeBytes: bytes.byteLength,
    savedAt: startedAt,
    attemptId,
    startedAt,
    pending: true,
    bytes,
  };

  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(stagingRec);
    await txDone(tx);
  } catch (err) {
    const quotaish = String((err as Error)?.name || '').includes('Quota')
      || /quota/i.test(String((err as Error)?.message || ''));
    console.warn('[courseMaterialStore] staging write failed:', err);
    await deleteKeys(db, [stagingKey]);           // 只清自己这一版
    /* 正式键从头到尾没碰过，旧副本原样还在。 */
    return { ok: false, reason: quotaish ? 'quota' : 'error', keptExisting: true };
  }

  /* 验的是**自己这一版**的暂存记录，不会读到别人刚写的字节。 */
  const staged = await getRaw(db, stagingKey);
  if (!staged || staged.owner !== owner || staged.attemptId !== attemptId
      || !staged.bytes || !sameBytes(staged.bytes, bytes)) {
    console.warn('[courseMaterialStore] read-back verification failed; dropping this attempt only.');
    await deleteKeys(db, [stagingKey]);
    /* 正式键没动：之前存的那一份照旧读得出来。 */
    return { ok: false, reason: 'verify-failed', keptExisting: true };
  }

  /*
   * 提交：读当前正式记录 → 决定要不要覆盖 → put/跳过 → 删自己这一版暂存，
   * **全在同一个事务里**。事务中止就是整体回滚，正式键仍是旧的那一版。
   *
   * 「更晚开始的那一版已经在了」就不盖回去 —— 并发保存同一份时，
   * 拿旧的盲目覆盖新的等于把别人的更新抹掉。
   */
  let committedSize = bytes.byteLength;
  const outcome = await new Promise<'written' | 'kept-newer' | 'failed'>((resolve) => {
    let result: 'written' | 'kept-newer' | null = null;
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const cur = store.get(key);
      cur.onsuccess = () => {
        const live = cur.result as MaterialRecord | undefined;
        if (live && !live.pending && (live.startedAt ?? 0) > startedAt) {
          result = 'kept-newer';
          committedSize = live.sizeBytes || committedSize;
        } else {
          store.put({ ...staged, key, pending: false });
          result = 'written';
        }
        store.delete(stagingKey);                 // 只删自己这一版
      };
      tx.oncomplete = () => resolve(result ?? 'failed');
      tx.onabort = () => resolve('failed');
      tx.onerror = () => resolve('failed');
    } catch (err) {
      console.warn('[courseMaterialStore] commit tx failed to start:', err);
      resolve('failed');
    }
  });

  if (outcome === 'failed') {
    console.warn('[courseMaterialStore] commit failed; existing copy untouched.');
    await deleteKeys(db, [stagingKey]);
    return { ok: false, reason: 'error', keptExisting: true };
  }
  return {
    ok: true,
    sizeBytes: committedSize,
    keptExisting: true,
    ...(outcome === 'kept-newer' ? { keptNewer: true } : {}),
  };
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

/**
 * 这个账号（可限定某门课）存了哪些讲义。**返回值只有元数据**，不把字节交出去。
 *
 * ⚠ 但读的时候是 `getAll()`：字节会被一起拉进内存再丢掉（见 `allRecords` 上的
 * 成本说明）。返回值干净，读取成本不干净 —— 两件事分开说，别拿前者盖住后者。
 */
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
