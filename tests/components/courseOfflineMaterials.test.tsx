import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  listMaterials, deleteMaterial, readMaterialBytes, SOFT_QUOTA_BYTES,
} from '../../services/courseMaterialStore';

/**
 * 讲义在 App 里留存、离线也读得到 —— **走真实的存储层**。
 *
 * ## 复现的是什么
 *
 * 「已取回」只能说明「字节取下来了，并**尝试**交给系统保存」（`a.click()` 不回执）。
 * 学员在没网的地方打开 App，手上什么都没有：列表列不出来，文件也无从打开。
 *
 * 这一包加的是「离线保存到这台设备」：
 *
 * ```
 * 已离线保存   只在**写进 IndexedDB 的事务完成、并读回来逐字节比对通过**之后才显示
 * 离线重开     服务器列不出来时，已保存的那些仍然列得出、打得开，读的是当初那些字节
 * 容量不够     拒绝新文件，已经存下的一份不少，并说清是哪一种失败
 * 身份         存与读都按账号分桶，换个账号既列不到也读不出
 * 删除         只有「删除离线文件」这一颗按钮
 * ```
 *
 * `courseMaterialStore` 用**真实实现**（fake-indexeddb 提供 IDB），
 * 只把 `coursesService`（网络）与角色来源替掉。
 * 全部是几十字节的**合成假 PDF**，不下载任何真实版权讲义。
 * 真机上的配额 / 隐私模式行为仍然是 NOT_RUN。
 */

const listFilesMock = vi.fn();
const fetchBytesMock = vi.fn();
const rolesMock = vi.fn();

vi.mock('../../services/coursesService', () => ({
  listCourseFiles: (...a: unknown[]) => listFilesMock(...a),
  uploadCourseFile: vi.fn(),
  downloadCourseFile: vi.fn(),
  fetchCourseFileBytes: (...a: unknown[]) => fetchBytesMock(...a),
  isBackendConfigured: () => true,
}));
vi.mock('../../services/supabaseAuth', () => ({ fetchRoles: () => rolesMock() }));

import CourseDetailView from '../../components/CourseDetailView';

const COURSE_ID = 'c_sys_theo';
const course = {
  id: COURSE_ID, title: '系统神学', instructor: '陈老师', category: '系统神学',
  progress: 0, totalLessons: 3, completedLessons: 0, thumbnail: '',
} as never;

const FILE = { id: 'f1', courseId: COURSE_ID, filename: '第一讲.pdf', mime: 'application/pdf', sizeBytes: 32, uploadedAt: 1, url: '' };
const PDF_BYTES = new TextEncoder().encode('%PDF-1.4\n合成讲义·仅测试\n%%EOF\n');
const okBytes = () => ({ ok: true, data: { bytes: PDF_BYTES.buffer.slice(0) as ArrayBuffer, mime: 'application/pdf', sizeBytes: PDF_BYTES.byteLength } });

let host: HTMLDivElement;
let root: Root;
/** 「离线打开」时交给 createObjectURL 的那个 Blob —— 用来验字节。 */
let openedBlobs: Blob[] = [];

const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const text = () => host.textContent ?? '';
const btn = (re: RegExp) =>
  [...host.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim())) || null;
const click = async (el: Element | null) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
/* 「已离线保存」这四个字在说明文案里也出现（讲的是它什么时候才会出现），
   所以断言要打在**徽标**上，不能打在整屏文本上 —— 第一版就这么假红了一次。 */
const savedBadges = () => [...host.querySelectorAll('span')]
  .filter(el => (el.textContent || '').trim() === '已离线保存');

/**
 * 等到徽标数量变成期望值为止。
 *
 * IndexedDB 的回调不是「几个微任务」能等到的，固定次数的等待会抓空 ——
 * 本轮第一版就这么假红了一次（本机确实已经存下，界面还没重画）。
 * 按条件等，不按次数猜；等不到就把当下的数量返回，让断言照实报。
 */
const badgeCount = async (want: number, tries = 50): Promise<number> => {
  for (let i = 0; i < tries; i++) {
    if (savedBadges().length === want) return want;
    await act(async () => { await Promise.resolve(); });
  }
  return savedBadges().length;
};

/** 等到提示（role=status）出现并匹配。同样按条件等 —— 保存这条链有多次 IDB 往返。 */
const waitForNote = async (re: RegExp, tries = 80): Promise<string> => {
  for (let i = 0; i < tries; i++) {
    const txt = [...host.querySelectorAll('[role="status"]')].map(n => n.textContent || '').join('|');
    if (re.test(txt)) return txt;
    await act(async () => { await Promise.resolve(); });
  }
  return [...host.querySelectorAll('[role="status"]')].map(n => n.textContent || '').join('|');
};

/** 等到某颗按钮出现（同上：等条件，不等次数）。 */
const waitForBtn = async (re: RegExp, tries = 50) => {
  for (let i = 0; i < tries; i++) {
    const b = btn(re);
    if (b) return b;
    await act(async () => { await Promise.resolve(); });
  }
  return btn(re);
};

const openMaterials = async () => {
  const tab = [...host.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '学习资料');
  if (!tab) throw new Error('找不到「学习资料」页签');
  await click(tab);
};

/** **不卸载**地换身份：同一个组件实例收到新的 currentUserId（分桶那层也跟着换）。 */
const rerenderAs = async (userId: string | null) => {
  setScopedIdentity(userId);
  await act(async () => {
    root.render(
      <CourseDetailView course={course} onUpdateCourse={() => {}} onBack={() => {}}
        userRole="student" currentUserId={userId ?? undefined} />,
    );
  });
  await settle();
};

/** 同步渲染一次（不等微任务）——用来在异步读回来之前插进去换人。 */
const renderSyncAs = (userId: string | null) => {
  setScopedIdentity(userId);
  act(() => {
    root.render(
      <CourseDetailView course={course} onUpdateCourse={() => {}} onBack={() => {}}
        userRole="student" currentUserId={userId ?? undefined} />,
    );
  });
};

const mount = async (userId: string | null) => {
  setScopedIdentity(userId);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <CourseDetailView course={course} onUpdateCourse={() => {}} onBack={() => {}}
        userRole="student" currentUserId={userId ?? undefined} />,
    );
  });
  await settle();
  await openMaterials();
};
const unmount = async () => { await act(async () => { root.unmount(); }); host.remove(); };

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  listFilesMock.mockReset(); fetchBytesMock.mockReset(); rolesMock.mockReset();
  rolesMock.mockResolvedValue([]);
  listFilesMock.mockResolvedValue({ ok: true, data: [FILE] });
  fetchBytesMock.mockImplementation(async () => okBytes());
  openedBlobs = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b: Blob) => { openedBlobs.push(b); return 'blob:fake'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(window, 'open').mockImplementation(() => ({}) as Window);
});
afterEach(async () => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  for (const owner of ['userA', 'userB']) {
    for (const m of await listMaterials(owner)) await deleteMaterial(owner, m.courseId, m.fileId);
  }
  setScopedIdentity(null);
});

describe('用户显式保存：落盘成功才敢说「已离线保存」', () => {
  it('★ 点了「离线保存到这台设备」，本机真的多出这份字节', async () => {
    await mount('userA');
    expect(savedBadges().length, '还没保存就挂上了「已离线保存」徽标').toBe(0);

    await click(btn(/离线保存到这台设备/));

    expect(await badgeCount(1), '保存成功却没有徽标').toBe(1);
    const stored = await readMaterialBytes('userA', COURSE_ID, 'f1');
    expect(stored, '界面说保存了，本机却什么都没有').toBeTruthy();
    expect(Array.from(new Uint8Array(stored!)), '存下来的不是这份文件的字节')
      .toEqual(Array.from(PDF_BYTES));
    await unmount();
  });

  it('★ 取不到字节（没权限 / 断网）：不显示「已离线保存」，明说没有保存', async () => {
    fetchBytesMock.mockResolvedValue({ ok: false, reason: 'forbidden', status: 403 });
    await mount('userA');

    await click(btn(/离线保存到这台设备/));

    expect(await waitForNote(/文件没有保存/)).toMatch(/文件没有保存/);
    expect(savedBadges().length, '取不到字节却挂上了徽标').toBe(0);
    expect(await listMaterials('userA', COURSE_ID), '失败了却留下了东西').toEqual([]);
    await unmount();
  });

  it('★ 本机空间不够：不显示「已离线保存」，如实说，且已存的一份不少', async () => {
    /* 先正常存下一份（这一份就是「既有文件」）。 */
    await mount('userA');
    await click(btn(/离线保存到这台设备/));
    expect(await badgeCount(1)).toBe(1);
    await unmount();

    /* 再来一份超过软上限的：必须被拒，且不许动前面那份。 */
    const big = { id: 'f2', courseId: COURSE_ID, filename: '大讲义.pdf', mime: 'application/pdf', sizeBytes: 1, uploadedAt: 1, url: '' };
    listFilesMock.mockResolvedValue({ ok: true, data: [FILE, big] });
    fetchBytesMock.mockImplementation(async (_c: string, fileId: string) => (fileId === 'f2'
      ? { ok: true, data: { bytes: new ArrayBuffer(SOFT_QUOTA_BYTES + 1), mime: 'application/pdf', sizeBytes: SOFT_QUOTA_BYTES + 1 } }
      : okBytes()));
    await mount('userA');

    await click(await waitForBtn(/离线保存到这台设备/));   // 只有 f2 那一行有这颗按钮（f1 已保存）

    expect(await waitForNote(/空间满了/), '没有如实说空间不够').toMatch(/空间满了/);
    expect(savedBadges().length, '容量失败却多挂了一个徽标（只该有 f1 那一个）').toBe(1);
    const list = await listMaterials('userA', COURSE_ID);
    expect(list.map(m => m.fileId), '已经存下的那份被动了').toEqual(['f1']);
    expect(Array.from(new Uint8Array((await readMaterialBytes('userA', COURSE_ID, 'f1'))!)))
      .toEqual(Array.from(PDF_BYTES));
    await unmount();
  });
});

describe('断网重开：列得出、打得开、读到的是原字节', () => {
  it('★ 服务器列不出来时，已离线保存的讲义仍然在，打开读到的是当初那些字节', async () => {
    await mount('userA');
    await click(btn(/离线保存到这台设备/));
    expect(await badgeCount(1)).toBe(1);
    await unmount();

    /* 断网重开：listCourseFiles 现在会**如实回失败**（原来它对所有失败都回空数组，
       夹具也就只能拿空数组冒充断网 —— 那既不真，也掩盖了界面把「没问到」说成
       「这门课没有资料」的问题）。取字节也一律失败。 */
    listFilesMock.mockResolvedValue({ ok: false, reason: 'network' });
    fetchBytesMock.mockResolvedValue({ ok: false, reason: 'network' });
    await mount('userA');

    await badgeCount(1);                       // 等界面把本机那份读出来
    expect(text(), '断网之后这份讲义从界面上消失了').toContain('第一讲.pdf');
    expect(text()).toContain('已离线保存在这台设备上');

    await click(await waitForBtn(/离线打开/));

    expect(openedBlobs.length, '没有真的去读本机那份文件').toBe(1);
    const bytes = new Uint8Array(await openedBlobs[0].arrayBuffer());
    expect(Array.from(bytes), '打开的不是当初存下的那些字节').toEqual(Array.from(PDF_BYTES));
    expect(openedBlobs[0].type).toBe('application/pdf');
    await unmount();
  });
});

describe('缓存不绕过授权：换个账号看不到也打不开', () => {
  it('★ 甲存的讲义，乙登录后既列不到也打不开', async () => {
    await mount('userA');
    await click(btn(/离线保存到这台设备/));
    expect(await badgeCount(1)).toBe(1);
    await unmount();

    listFilesMock.mockResolvedValue({ ok: false, reason: 'network' });   // 乙这边也断网
    await mount('userB');
    await badgeCount(1);                          // 给它足够的机会去读（读得出来才算漏）

    expect(text(), '乙看到了甲存的讲义').not.toContain('第一讲.pdf');
    expect(btn(/离线打开/), '乙那边竟然有打开入口').toBeNull();
    expect(await readMaterialBytes('userB', COURSE_ID, 'f1')).toBeNull();
    await unmount();
  });
});

describe('删除只有显式入口', () => {
  it('★ 点了「删除离线文件」才删；删完本机就没有了', async () => {
    await mount('userA');
    await click(btn(/离线保存到这台设备/));
    expect(await badgeCount(1)).toBe(1);
    expect(await listMaterials('userA', COURSE_ID)).toHaveLength(1);

    await click(await waitForBtn(/删除离线文件/));

    expect(await badgeCount(0), '点了删除，徽标还在').toBe(0);
    expect(await readMaterialBytes('userA', COURSE_ID, 'f1'), '点了删除却还在').toBeNull();
    await unmount();
  });

  it('☐ 只是进出页面不会删任何东西（护栏）', async () => {
    await mount('userA');
    await click(btn(/离线保存到这台设备/));
    await unmount();
    await mount('userA');
    await unmount();

    expect(await listMaterials('userA', COURSE_ID), '什么都没点，文件却少了').toHaveLength(1);
  });
});

describe('取字节要等网络：这期间换了人，结果不许落到新身份头上（监督 eventb10）', () => {
  /**
   * 监督指出的边界，属实：`handleSaveOffline` 原来在 `await fetchCourseFileBytes`
   * **回来之后**才 `getScopedIdentity()`。甲点下载、字节还在路上时切成乙，
   * 那份字节就按「现在是谁」写 —— 写进了乙的桶。
   *
   * 现在身份与课程在**点下去那一刻**就定死；回来之后但凡对不上（换人 / 换课 /
   * 屏幕已卸载），这一次整个作废：**不写任何桶**，连甲自己的也不写 ——
   * 甲已经离开这台设备的这个会话了。
   */

  /**
   * 等到某个桶里真的出现字节；等不到就返回 null。
   *
   * 落盘那条链有好几次 IDB 往返，`settle()` 那三个微任务远远不够 ——
   * 第一版就是这么假绿的：修前修后都「没写进去」，其实只是还没写完。
   * 按条件等，不按次数猜。
   */
  const waitForBytes = async (owner: string, tries = 200): Promise<ArrayBuffer | null> => {
    for (let i = 0; i < tries; i++) {
      const b = await readMaterialBytes(owner, COURSE_ID, 'f1');
      if (b) return b;
      await act(async () => { await Promise.resolve(); });
    }
    return null;
  };

  /** 把取字节挂起，由用例决定什么时候回来。 */
  const deferredBytes = () => {
    let release: (v: unknown) => void = () => {};
    fetchBytesMock.mockImplementation(() => new Promise(res => { release = res; }));
    return { release: (v: unknown) => release(v) };
  };

  it('★ 甲点保存、字节还在路上时切成乙：乙的桶里没有，甲的桶里也没有', async () => {
    const gate = deferredBytes();
    await mount('userA');
    await click(btn(/离线保存到这台设备/));          // 甲点下去，卡在取字节

    await rerenderAs('userB');                       // 换成乙（不卸载）

    await act(async () => { gate.release(okBytes()); });
    await settle();

    expect(await waitForBytes('userB'), '甲取回的字节写进了乙的桶').toBeNull();
    expect(await readMaterialBytes('userA', COURSE_ID, 'f1'), '人都换了还往甲的桶里写').toBeNull();
    expect(savedBadges().length, '乙的屏幕上冒出了「已离线保存」').toBe(0);
  });

  it('☐ 取字节期间退出登录（身份变 null）：同样一个字节都不写（修前也绿 —— 那时靠 saveMaterial(null) 兜住）', async () => {
    const gate = deferredBytes();
    await mount('userA');
    await click(btn(/离线保存到这台设备/));

    await rerenderAs(null);                          // 退出登录

    await act(async () => { gate.release(okBytes()); });
    await settle();

    expect(await waitForBytes('userA'), '退出登录之后还把字节写了进去').toBeNull();
    expect(savedBadges().length).toBe(0);
  });

  it('☐ 甲的离线清单晚回来：不许画到乙的屏幕上（护栏；这个夹具里甲的清单总会被乙自己的刷新盖掉，守卫是为读得更慢的真实环境留的）', async () => {
    /* 先让甲真的存下一份。 */
    await mount('userA');
    await click(btn(/离线保存到这台设备/));
    expect(await badgeCount(1)).toBe(1);
    await unmount();

    /* 重新挂载成甲（清单开始读），在它回来之前换成乙。 */
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    renderSyncAs('userA');
    await rerenderAs('userB');
    await settle();
    await openMaterials();

    expect(savedBadges().length, '甲的清单落到了乙眼前').toBe(0);
    await unmount();
  });

  it('☐ 对照：正常路径（中途没换人）照样保存得了', async () => {
    const gate = deferredBytes();
    await mount('userA');
    await click(btn(/离线保存到这台设备/));

    await act(async () => { gate.release(okBytes()); });
    await settle();

    expect(await badgeCount(1), '守卫写成了永不保存').toBe(1);
    const stored = await readMaterialBytes('userA', COURSE_ID, 'f1');
    expect(Array.from(new Uint8Array(stored!))).toEqual(Array.from(PDF_BYTES));
    await unmount();
  });
});

describe('两份同时在保存：旧的那次回来不许把新的「保存中」抹掉（监督静态观察）', () => {
  /**
   * 监督记的非阻断观察：`handleSaveOffline` 的 `finally` 只看 `aliveRef`
   * 就 `setOfflineBusy(null)`。两份讲义先后点保存时，先回来的那一次会把
   * **后一次**的「保存中…」清掉 —— 界面看着像「可以点」，其实正在下载，
   * 用户再点一次就是第二趟下载。
   *
   * 本包实际碰到了（下面这条修前红），所以按监督的要求附针对性证据一起修。
   */
  const BIG = { id: 'f2', courseId: COURSE_ID, filename: '第二讲.pdf', mime: 'application/pdf', sizeBytes: 32, uploadedAt: 1, url: '' };
  /** 每个 fileId 各自挂起，由用例逐个放行。 */
  const gates: Record<string, (v: unknown) => void> = {};
  const gateBytes = () => {
    fetchBytesMock.mockImplementation((_c: string, fileId: string) =>
      new Promise(res => { gates[fileId] = res; }));
  };
  /** 某一行的保存按钮现在写着什么。 */
  const saveBtnTexts = () => [...host.querySelectorAll('button')]
    .map(b => (b.textContent || '').trim())
    .filter(t => t === '保存中…' || t === '离线保存到这台设备');

  it('★ 先点的那份回来之后，后点的那份仍然显示「保存中…」', async () => {
    listFilesMock.mockResolvedValue({ ok: true, data: [FILE, BIG] });
    gateBytes();
    await mount('userA');

    /* 先点第一份，再点第二份 —— 两份都还挂在网络上。 */
    await click(btn(/离线保存到这台设备/));
    await click(btn(/离线保存到这台设备/));
    expect(saveBtnTexts().filter(t => t === '保存中…').length, '第二份没进入保存中').toBe(1);

    /* 第一份先回来（它已经不是当前那一次了）。等它**真的落完盘**——
       落盘有多次 IDB 往返，只等三个微任务会在 finally 之前就断言，那是假绿。 */
    await act(async () => { gates['f1'](okBytes()); });
    await badgeCount(1);
    await settle(); await settle();

    expect(saveBtnTexts().filter(t => t === '保存中…').length,
      '先回来的那次把后一次的「保存中…」抹掉了，界面看着像没在保存').toBe(1);
    await unmount();
  });

  it('☐ 对照：自己这一次回来之后，「保存中…」该收就收', async () => {
    listFilesMock.mockResolvedValue({ ok: true, data: [FILE] });
    gateBytes();
    await mount('userA');
    await click(btn(/离线保存到这台设备/));
    expect(saveBtnTexts().filter(t => t === '保存中…').length).toBe(1);

    await act(async () => { gates['f1'](okBytes()); });
    await badgeCount(1);

    expect(saveBtnTexts().filter(t => t === '保存中…').length, '保存完了还一直显示保存中').toBe(0);
    await unmount();
  });
});
