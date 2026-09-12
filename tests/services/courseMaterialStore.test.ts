import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  saveMaterial, readMaterialBytes, readMaterialBlob, listMaterials, deleteMaterial,
  SOFT_QUOTA_BYTES, __resetForTests,
} from '../../services/courseMaterialStore';

/**
 * 讲义留在 App 里、离线读得到 —— **字节层面**的验证。
 *
 * ## 复现的是什么
 *
 * `downloadCourseFile` 能确认的只有「取回来了、并尝试交给系统保存」，
 * `a.click()` 不回执。所以界面只敢写「已取回」，学员在没网的地方打开 App
 * 手上什么都没有。这一层要让「已离线保存」成为 App 自己能确认的事实。
 *
 * ## 这些用例盯着的四件事
 *
 * ```
 * 字节     读回来必须和存进去的**逐字节相同**（不是「长度一样」）
 * 隔离     换个账号既列不到也读不出；没有身份一个字节都不写
 * 容量     不够就拒绝新文件，**既有文件原封不动**，并如实回报
 * 删除     只有显式调用才删；不替用户腾地方
 * ```
 *
 * 全部是**合成的隔离数据**（几十字节的假 PDF），不下载任何真实版权讲义。
 * 真机上的配额/隐私模式行为仍然是 NOT_RUN。
 */

const bytesOf = (s: string) => new TextEncoder().encode(s);
/* 假 PDF：头几个字节就是 %PDF-，方便断言「读回来的确实是这一份」。 */
const FAKE_PDF = bytesOf('%PDF-1.4\n合成讲义·第一页\n%%EOF\n');
const OTHER_PDF = bytesOf('%PDF-1.4\n另一份合成讲义\n%%EOF\n');

const meta = (fileId = 'f1', filename = '讲义一.pdf') =>
  ({ courseId: 'c_sys_theo', fileId, filename, mime: 'application/pdf' });

const readBack = async (owner: string, fileId = 'f1') => {
  const ab = await readMaterialBytes(owner, 'c_sys_theo', fileId);
  return ab ? new Uint8Array(ab) : null;
};

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(async () => {
  vi.restoreAllMocks();
  /* 每条用例之间把这个账号的东西清干净，避免互相影响。 */
  for (const owner of ['userA', 'userB']) {
    for (const m of await listMaterials(owner)) await deleteMaterial(owner, m.courseId, m.fileId);
  }
});

describe('存进去的字节，读出来要一模一样', () => {
  it('★ 保存成功之后读回来是**逐字节相同**的那一份', async () => {
    const r = await saveMaterial('userA', meta(), FAKE_PDF);
    expect(r.ok, '保存该成功').toBe(true);
    expect(r.sizeBytes).toBe(FAKE_PDF.byteLength);

    const back = await readBack('userA');
    expect(back, '读不回来').toBeTruthy();
    expect(Array.from(back!), '读回来的字节和存进去的不一样').toEqual(Array.from(FAKE_PDF));
    expect(new TextDecoder().decode(back!).startsWith('%PDF-')).toBe(true);
  });

  it('★ 读成 Blob 也是同一份字节（离线打开走的是这条）', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);
    const blob = await readMaterialBlob('userA', 'c_sys_theo', 'f1');
    expect(blob).toBeTruthy();
    expect(blob!.size).toBe(FAKE_PDF.byteLength);
    expect(blob!.type).toBe('application/pdf');
    const ab = new Uint8Array(await blob!.arrayBuffer());
    expect(Array.from(ab)).toEqual(Array.from(FAKE_PDF));
  });

  it('★ 重存同一份：内容换了，读回来是新的那一份', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);
    const r = await saveMaterial('userA', meta(), OTHER_PDF);
    expect(r.ok).toBe(true);
    expect(Array.from((await readBack('userA'))!)).toEqual(Array.from(OTHER_PDF));
    expect((await listMaterials('userA', 'c_sys_theo')).length, '不该变成两份').toBe(1);
  });

  it('★ 列表只回元数据（不含字节），并且记下大小与文件名', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);
    const list = await listMaterials('userA', 'c_sys_theo');
    expect(list.length).toBe(1);
    expect(list[0]).toMatchObject({ fileId: 'f1', filename: '讲义一.pdf', sizeBytes: FAKE_PDF.byteLength });
    expect((list[0] as unknown as Record<string, unknown>).bytes, '元数据里不该夹带字节').toBeUndefined();
  });
});

describe('缓存不是绕过授权的后门', () => {
  it('★ 换个账号：既列不到，也读不出上一个人存的讲义', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);

    expect(await listMaterials('userB', 'c_sys_theo'), '乙列到了甲的讲义').toEqual([]);
    expect(await readMaterialBytes('userB', 'c_sys_theo', 'f1'), '乙读到了甲的字节').toBeNull();
    expect(await readMaterialBlob('userB', 'c_sys_theo', 'f1')).toBeNull();
  });

  it('★ 没有身份：一个字节都不写，也不谎称保存成功', async () => {
    const r = await saveMaterial(null, meta(), FAKE_PDF);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-identity');
    expect(await readMaterialBytes(null, 'c_sys_theo', 'f1')).toBeNull();
    /* 也没有偷偷写进某个公共桶里。 */
    expect(await listMaterials('userA', 'c_sys_theo')).toEqual([]);
  });

  it('★ 不是你的，删不掉（删除也按身份走）', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);
    expect(await deleteMaterial('userB', 'c_sys_theo', 'f1'), '乙删掉了甲的东西').toBe(false);
    expect(await readBack('userA'), '甲的那份被乙删了').toBeTruthy();
  });
});

describe('容量不够：拒绝新的，不动旧的', () => {
  it('★ 超过软上限：新文件没存下，既有文件原封不动，并如实回报 quota', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);              // 先存好一份
    const huge = new Uint8Array(SOFT_QUOTA_BYTES + 1);          // 一口气超上限

    const r = await saveMaterial('userA', meta('f2', '大讲义.pdf'), huge);

    expect(r.ok).toBe(false);
    expect(r.reason).toBe('quota');
    expect(r.keptExisting, '容量失败必须保住既有文件').toBe(true);
    expect(await readMaterialBytes('userA', 'c_sys_theo', 'f2'), '拒绝了却还是存下了').toBeNull();
    expect(Array.from((await readBack('userA'))!), '旧的那份被动过').toEqual(Array.from(FAKE_PDF));
  });

  it('★ 重存同一份不会被自己的旧副本挤爆（算容量时先把它减掉）', async () => {
    const half = new Uint8Array(Math.floor(SOFT_QUOTA_BYTES * 0.6));
    expect((await saveMaterial('userA', meta('big', '大.pdf'), half)).ok).toBe(true);
    /* 再存一次同样大小的同一份：总量没变，不该被判成超限。 */
    const r = await saveMaterial('userA', meta('big', '大.pdf'), half);
    expect(r.ok, '重存同一份被自己挡住了').toBe(true);
  });
});

describe('写入失败不许说成功', () => {
  it('★ 事务中止：回报失败，且既有文件还在', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);

    /* 让这一次 put 直接抛（模拟配额/存储层拒绝）。真实浏览器里是 QuotaExceededError
       让事务 abort —— 两种都要求「既有文件还在、不谎称成功」。 */
    const realOpen = indexedDB.open.bind(indexedDB);
    const spy = vi.spyOn(indexedDB, 'open').mockImplementation((...args: unknown[]) => {
      const req = realOpen(...(args as [string, number]));
      const origAddEventListener = req.addEventListener;
      Object.defineProperty(req, 'onsuccess', {
        configurable: true,
        set(fn: () => void) {
          origAddEventListener.call(req, 'success', () => {
            const db = req.result;
            const realTx = db.transaction.bind(db);
            db.transaction = ((store: string, mode: string) => {
              const tx = realTx(store as never, mode as never);
              if (mode === 'readwrite') {
                const realStore = tx.objectStore.bind(tx);
                tx.objectStore = ((n: string) => {
                  const s = realStore(n);
                  s.put = (() => { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); }) as never;
                  return s;
                }) as never;
              }
              return tx;
            }) as never;
            fn();
          });
        },
      });
      return req;
    });
    __resetForTests();

    const r = await saveMaterial('userA', meta('f3', '第三份.pdf'), OTHER_PDF);
    expect(r.ok).toBe(false);
    expect(r.reason, '配额型失败要分得出来').toBe('quota');

    spy.mockRestore();
    __resetForTests();
    expect(Array.from((await readBack('userA'))!), '写失败把旧的弄没了').toEqual(Array.from(FAKE_PDF));
    expect(await readMaterialBytes('userA', 'c_sys_theo', 'f3'), '失败的那份不该留下').toBeNull();
  });

  it('★ IndexedDB 不可用（隐私模式 / 老 WebView）：回 unavailable，不崩也不谎称', async () => {
    const real = (globalThis as Record<string, unknown>).indexedDB;
    delete (globalThis as Record<string, unknown>).indexedDB;
    __resetForTests();

    const r = await saveMaterial('userA', meta('f9'), FAKE_PDF);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('unavailable');
    expect(await listMaterials('userA')).toEqual([]);

    (globalThis as Record<string, unknown>).indexedDB = real;
    __resetForTests();
  });
});

describe('删除只走显式入口', () => {
  it('★ 点了删除才删，删完就读不到了', async () => {
    await saveMaterial('userA', meta(), FAKE_PDF);
    expect(await readBack('userA')).toBeTruthy();

    expect(await deleteMaterial('userA', 'c_sys_theo', 'f1')).toBe(true);

    expect(await readBack('userA')).toBeNull();
    expect(await listMaterials('userA', 'c_sys_theo')).toEqual([]);
  });

  it('☐ 删不存在的那一份：回 false，不报错（护栏）', async () => {
    expect(await deleteMaterial('userA', 'c_sys_theo', 'never')).toBe(false);
  });
});
