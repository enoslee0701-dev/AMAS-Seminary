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

describe('提交协议：验完才提交，失败只清自己那一版（监督 b7d 阻断项）', () => {
  /**
   * 监督静态复审指出的两条，属实：
   *
   * ```
   * 丢数据   上一版是「直接 put 正式键 → 再读回来验 → 验不过就 delete 正式键」，
   *          等于新字节先把旧副本顶掉，验不过再把它一起删掉
   * 并发     同一个键两次保存交错时，A 可能读到 B 刚写的字节来「验自己」，
   *          而 A 的清理还会把 B 已经写成功的记录删掉
   * ```
   *
   * 现在的协议：新字节先落在**自己这一版的暂存键**（`<正式键>::pending::<attemptId>`），
   * 验的也是自己那一版；验不过只删自己那一版，正式键一个字节没动。
   * 验过了才在**一个事务里**搬到正式键并删暂存；提交时发现有更晚发起的那一版
   * 已经落地，就不拿自己这一版盖回去。
   */

  /**
   * 让「写进去的字节」在存储层被悄悄改掉 —— 模拟落盘不可信，逼出校验失败。
   *
   * 按**文件名**认，不按内部字段认：这样同一条用例在新旧两版实现上都真的
   * 触发到校验失败那条路（第一版按 `pending` 认，旧实现根本没有这个字段，
   * 于是「修前红」红的是别的原因 —— 那种红不算复现）。
   */
  const corruptNamed = (filename: string) => {
    const realPut = IDBObjectStore.prototype.put;
    return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(
      function (this: IDBObjectStore, value: unknown, k?: IDBValidKey) {
        const v = value as { filename?: string; bytes?: ArrayBuffer };
        if (v && v.filename === filename && v.bytes) {
          return realPut.call(this, { ...v, bytes: new Uint8Array([0, 0, 0]).buffer }, k);
        }
        return realPut.call(this, value as never, k);
      });
  };

  it('★ 已有 A，同一个键再存 B 但校验失败：A 还在，且逐字节相等', async () => {
    expect((await saveMaterial('userA', meta(), FAKE_PDF)).ok).toBe(true);

    const spy = corruptNamed('替换版.pdf');
    const r = await saveMaterial('userA', meta('f1', '替换版.pdf'), OTHER_PDF);
    spy.mockRestore();

    expect(r.ok).toBe(false);
    expect(r.reason).toBe('verify-failed');

    /* 先验数据本身 —— 这才是阻断项：用户原来好好的那一份不能因为这次失败没了。 */
    const back = await readBack('userA');
    expect(back, '校验失败把用户原来那份弄没了').toBeTruthy();
    expect(Array.from(back!), '旧那份的字节被动过').toEqual(Array.from(FAKE_PDF));
    expect(r.keptExisting, '数据还在，回报却说没保住').toBe(true);
    /* 文件名也该还是旧那份的 —— 不是「半个新记录」。 */
    const list = await listMaterials('userA', 'c_sys_theo');
    expect(list[0].filename).toBe('讲义一.pdf');
  });

  it('★ 同键交错：A 校验失败的清理，不许删掉 B 已经写成功的那一版', async () => {
    const spy = corruptNamed('甲版.pdf');
    const a = saveMaterial('userA', meta('f1', '甲版.pdf'), FAKE_PDF);          // 注定验不过
    const b = saveMaterial('userA', meta('f1', '乙版.pdf'), OTHER_PDF);          // 正常写成功
    const [ra, rb] = await Promise.all([a, b]);
    spy.mockRestore();

    expect(ra.ok).toBe(false);
    expect(ra.reason).toBe('verify-failed');
    expect(rb.ok, '正常的那一次也被带崩了').toBe(true);

    const back = await readBack('userA');
    expect(back, 'A 的清理把 B 写成功的记录删了').toBeTruthy();
    expect(Array.from(back!), '留下的不是 B 那一版的字节').toEqual(Array.from(OTHER_PDF));
    expect((await listMaterials('userA', 'c_sys_theo'))[0].filename).toBe('乙版.pdf');
  });

  it('★ 同一毫秒：先发起、后提交的那一次，不许把后发起的更新盖回去', async () => {
    /*
     * 监督用固定 SHA 的隔离复现钉死的那条（event562-tie-probe.log /
     * event562-tie-bytes.log）：把 `Date.now` 固定住 —— 两次保存的时间戳完全相同，
     * 靠墙钟排序就打平，慢的旧请求于是「看起来不旧」，一提交把新文件盖掉。
     *
     * 所以这里**不再用 sleep 制造时间差**，反过来把时间冻住：顺序必须由库里现占的
     * 版本号决定，跟时钟一点关系都没有。
     */
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);

    /* A 先发起，但取字节卡住（大文件 / 慢解码）；B 后发起却先写完。 */
    let release: () => void = () => {};
    const gate = new Promise<void>(res => { release = res; });
    const slow = new Blob([FAKE_PDF], { type: 'application/pdf' });
    (slow as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer =
      () => gate.then(() => FAKE_PDF.buffer.slice(0) as ArrayBuffer);

    const a = saveMaterial('userA', meta('f1', '先发起的.pdf'), slow);
    const rb = await saveMaterial('userA', meta('f1', '后发起的.pdf'), OTHER_PDF);
    expect(rb.ok).toBe(true);

    release();
    const ra = await a;

    /* 先看数据本身 —— 这才是阻断项。 */
    const back = await readBack('userA');
    expect(Array.from(back!), '后发起、已经写成功的那一版被先发起的盖回去了')
      .toEqual(Array.from(OTHER_PDF));
    expect((await listMaterials('userA', 'c_sys_theo'))[0].filename).toBe('后发起的.pdf');

    expect(ra.ok, '这一次本身没出错，只是不该覆盖').toBe(true);
    expect(ra.keptNewer, '应当认出「已经有版本号更大的一版了」').toBe(true);
    /* 号是一进门就从库里占的：先发起的号更小。时间戳在这条用例里完全相同。 */
    expect(ra.seq!, '先发起的那次反而拿到了更大的号').toBeLessThan(rb.seq!);
  });

  it('★ 时钟被回拨：后保存的那一版照样写得进去，不会被当成「旧的」拒掉', async () => {
    /* 先在「现在」存一版。 */
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    expect((await saveMaterial('userA', meta('f1', '先存的.pdf'), FAKE_PDF)).ok).toBe(true);

    /* 系统时钟往回跳一小时（校时 / 用户改表 / 设备睡醒）。 */
    now.mockReturnValue(1_800_000_000_000 - 60 * 60 * 1000);
    const r = await saveMaterial('userA', meta('f1', '回拨后存的.pdf'), OTHER_PDF);

    expect(r.ok).toBe(true);
    expect(r.keptNewer, '时钟回拨把新保存误判成了旧的').toBeUndefined();
    expect(Array.from((await readBack('userA'))!), '回拨之后这次保存没落地')
      .toEqual(Array.from(OTHER_PDF));
    expect((await listMaterials('userA', 'c_sys_theo'))[0].filename).toBe('回拨后存的.pdf');
  });

  it('★ 同源另一个标签页在我校验期间写完了更新的一版：我不盖它', async () => {
    /*
     * 顺序判据必须是**全源共享**的，不能是某个组件实例自己数的计数器 ——
     * 同一个源的多个标签页共用同一个 IndexedDB。
     *
     * 这里用「另一条连接直接写库」模拟另一个标签页：在我这次保存的校验窗口里，
     * 它提交了一版号更大的记录。我提交时必须让路。
     */
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const OTHER_TAB = new TextEncoder().encode('%PDF-1.4\n另一个标签页存的\n%%EOF\n');

    const realGet = IDBObjectStore.prototype.get;
    let fired = false;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(
      function (this: IDBObjectStore, k: IDBValidKey | IDBKeyRange) {
        if (!fired && typeof k === 'string' && k.includes('::pending::')) {
          fired = true;                       // 只插一次：就在校验读的那一刻
          const db = this.transaction.db;     // 同一个库 = 同一个源
          const tx = db.transaction('materials', 'readwrite');
          tx.objectStore('materials').put({
            key: 'userA::c_sys_theo::f1', owner: 'userA',
            courseId: 'c_sys_theo', fileId: 'f1', filename: '另一个标签页.pdf',
            mime: 'application/pdf', sizeBytes: OTHER_TAB.byteLength,
            savedAt: 1_800_000_000_000, attemptId: 'other-tab', startedAt: 1_800_000_000_000,
            seq: 99, pending: false, bytes: OTHER_TAB.buffer.slice(0),
          });
        }
        return realGet.call(this, k);
      });

    const r = await saveMaterial('userA', meta('f1', '我这次.pdf'), FAKE_PDF);
    spy.mockRestore();

    const back = await readBack('userA');
    expect(Array.from(back!), '把另一个标签页更新的那一版盖回去了')
      .toEqual(Array.from(OTHER_TAB));
    expect(r.ok).toBe(true);
    expect(r.keptNewer, '没认出另一个标签页那一版更新').toBe(true);
  });

  it('☐ 没验过的字节谁都读不到、列表里也没有（护栏：新旧两版都成立）', async () => {
    const spy = corruptNamed('半路坏掉.pdf');
    const r = await saveMaterial('userA', meta('f7', '半路坏掉.pdf'), OTHER_PDF);
    spy.mockRestore();

    expect(r.ok).toBe(false);
    expect(await readMaterialBytes('userA', 'c_sys_theo', 'f7'), '没验过的字节被读出来了').toBeNull();
    expect(await listMaterials('userA', 'c_sys_theo'), '暂存版本混进了列表').toEqual([]);
  });

  it('☐ 正常保存之后不留暂存垃圾（护栏）', async () => {
    expect((await saveMaterial('userA', meta(), FAKE_PDF)).ok).toBe(true);
    const list = await listMaterials('userA');
    expect(list).toHaveLength(1);
    /* 直接看底层键：不该有 ::pending:: 残留。 */
    const keys = await new Promise<string[]>((resolve) => {
      const req = indexedDB.open('amas_course_materials');
      req.onsuccess = () => {
        const tx = req.result.transaction('materials', 'readonly');
        const all = tx.objectStore('materials').getAllKeys();
        all.onsuccess = () => resolve((all.result as IDBValidKey[]).map(String));
        all.onerror = () => resolve([]);
      };
      req.onerror = () => resolve([]);
    });
    expect(keys.filter(k => k.includes('::pending::')), '留下了暂存垃圾').toEqual([]);
  });
});
