import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { setScopedIdentity } from '../../services/scopedLocalStore';
import {
  saveCourseProgress, readCourseProgress, mergeProgress,
  applyProgressToCourses, progressFromCourses, resolveBootProgress,
  type ProgressMap,
} from '../../services/courseProgressStore';

/**
 * 启动合并遇上 React 的调度：**ref 够不够新**。
 *
 * App 的结构是
 *
 * ```
 * const ref = useRef(allCourses);
 * useEffect(() => { ref.current = allCourses; }, [allCourses]);   // 提交之后才跑
 * useEffect(() => { (async () => { const server = await 请求(); 用 ref.current 合并 })() }, []);
 * ```
 *
 * 监督问的是：`handleCourseProgress` 与远端响应落在**同一批**里时，响应那边读到的
 * ref 会不会还是旧的 —— 尤其本机落盘失败（本机停在旧值）时，新进度只剩屏幕这一份，
 * 一读到旧 ref 就被顶回去。
 *
 * 这里不测纯函数，**真的挂一个组件**，用受控的 promise 把时序卡在那一刻。
 * 不连后端、不碰真实数据。
 */

let host: HTMLDivElement;
let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

const CATALOG = [{ id: 'c1', title: '哥林多前书', progress: 0, completedLessons: 0 }];

/** 旧写法：合并时读 ref（ref 由 effect 更新）。 */
function BootWithRef({ server, onDone }: { server: Promise<ProgressMap>; onDone: (n: number) => void }) {
  const [courses, setCourses] = useState(() => applyProgressToCourses(CATALOG, readCourseProgress()));
  const ref = useRef(courses);
  useEffect(() => { ref.current = courses; }, [courses]);
  useEffect(() => {
    void server.then(s => {
      const p = resolveBootProgress({ onScreen: progressFromCourses(ref.current), local: readCourseProgress(), server: s });
      setCourses(applyProgressToCourses(CATALOG, p));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { onDone(courses[0].completedLessons); });
  return (
    <button
      onClick={() => {
        /* 模拟 handleCourseProgress：改 state；本机这次**写失败**（配额满 / 隐私模式）。 */
        setCourses(prev => prev.map(c => c.id === 'c1' ? { ...c, progress: 60, completedLessons: 3 } : c));
      }}
    >
      学一节
    </button>
  );
}

/** 新写法：合并放进 updater，拿 prev（提交序里最新的那份）。 */
function BootWithUpdater({ server, onDone }: { server: Promise<ProgressMap>; onDone: (n: number) => void }) {
  const [courses, setCourses] = useState(() => applyProgressToCourses(CATALOG, readCourseProgress()));
  useEffect(() => {
    void server.then(s => {
      const base = mergeProgress(readCourseProgress(), s);        // 副作用留在 updater 外面
      setCourses(prev => applyProgressToCourses(CATALOG, mergeProgress(progressFromCourses(prev), base)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { onDone(courses[0].completedLessons); });
  return (
    <button onClick={() => setCourses(prev => prev.map(c => c.id === 'c1' ? { ...c, progress: 60, completedLessons: 3 } : c))}>
      学一节
    </button>
  );
}

const mount = async (Comp: React.FC<{ server: Promise<ProgressMap>; onDone: (n: number) => void }>, server: Promise<ProgressMap>) => {
  const seen: number[] = [];
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<Comp server={server} onDone={n => seen.push(n)} />); });
  return seen;
};

/**
 * 不走 act 的挂载。
 *
 * act 会在每个 await 点把 passive effect 冲干净 —— 那正好**盖住**要验的那一刻：
 * 真实运行时里 useEffect 是被调度器排在宏任务上的，而 promise 的 .then 是微任务，
 * 排在它前面。所以这一组用真实时序：挂载 → 宏任务（让 effect 落地）→
 * 同步点击（离散事件，state 同步提交）→ 立刻 resolve 响应（微任务）。
 */
const mountRaw = async (
  Comp: React.FC<{ server: Promise<ProgressMap>; onDone: (n: number) => void }>,
  server: Promise<ProgressMap>,
) => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = false;
  const seen: number[] = [];
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<Comp server={server} onDone={n => seen.push(n)} />);
  /* 等到组件真的跑过一轮 effect（onDone 报过一次）——只等一个宏任务在机器忙的
     时候不一定够，boot 的 .then 还没挂上，后面的 release 就白放了。 */
  for (let i = 0; i < 50 && seen.length === 0; i += 1) await macrotask();
  return seen;
};
const macrotask = () => new Promise<void>(r => { setTimeout(r, 0); });
/* 同步点击：**不能** await —— 一 await，act 就会把 passive effect（更新 ref 的那个）
   先冲掉，那正好绕开了要验的那一刻。 */
const clickSync = () => {
  host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

beforeEach(() => {
  localStorage.clear();
  setScopedIdentity('userA');
  saveCourseProgress('c1', 20, 1);          // 发请求那会儿：本机 20% / 1 节
});
afterEach(() => {
  if (root) root.unmount();
  host?.remove();
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  setScopedIdentity(null);
});

describe('同一批里：点完「学一节」紧接着远端响应落地', () => {
  /**
   * 实测结论（先记下来，免得下次又猜）：**离散事件这条路上 ref 其实是新的**。
   * React 18 对点击这类离散更新会把 passive effect 同步冲掉，所以等到响应的
   * 微任务跑起来时，更新 ref 的那个 effect 已经执行过了。
   * 真正会咬人的是下面那一组（非离散更新）。
   */
  it('★ 离散点击：旧写法这条路上没有回退（如实记下，不是「修好了」）', async () => {
    let release: (v: ProgressMap) => void = () => {};
    const server = new Promise<ProgressMap>(res => { release = res; });
    const seen = await mount(BootWithRef, server);

    /* 关键时序：同一个 act 批次里先点按钮（state 变 3 节、本机写失败保持 1 节），
       紧接着让远端响应落地 —— 此时 ref 更新的那个 effect 还没跑过。 */
    /* 关键时序，全在一个同步块里：点击（离散事件，state 同步提交）→ 立刻让远端
       响应落地。响应的 .then 是微任务，会排在 passive effect（更新 ref 那个）之前。 */
    await act(async () => {
      clickSync();
      release({ c1: { progress: 20, completedLessons: 1 } });
    });
    await settle();

    expect(seen.at(-1), '离散路径上 ref 是新的').toBe(3);
  });

  it('★ 新写法（updater 里拿 prev）同样不回退', async () => {
    let release: (v: ProgressMap) => void = () => {};
    const server = new Promise<ProgressMap>(res => { release = res; });
    const seen = await mount(BootWithUpdater, server);

    await act(async () => {
      clickSync();
      release({ c1: { progress: 20, completedLessons: 1 } });
    });
    await settle();

    expect(seen.at(-1), 'updater 拿的是提交序里最新的那份').toBe(3);
  });

  it('★ 服务端确实更靠前时，新写法照样采纳服务端那份', async () => {
    let release: (v: ProgressMap) => void = () => {};
    const server = new Promise<ProgressMap>(res => { release = res; });
    const seen = await mountRaw(BootWithUpdater, server);
    release({ c1: { progress: 80, completedLessons: 4 } });
    for (let i = 0; i < 50 && seen.at(-1) !== 4; i += 1) await macrotask();
    expect(seen.at(-1)).toBe(4);
  });
});

describe('非离散更新（不是点击触发的那种）', () => {
  /**
   * 上面两条是**点击**触发的：离散事件下 React 会把 passive effect 同步冲掉，
   * ref 到微任务那会儿其实是新的 —— 所以旧写法在那条路径上没被证伪。
   * 但 `setState` 不总是从点击里来（定时器、异步回调、订阅推送都可能）。
   * 这一条把更新放在非离散上下文里，看 ref 会不会真的落后。
   */
  const ExposeUpdate: React.FC<{
    server: Promise<ProgressMap>;
    onDone: (n: number) => void;
    expose: (fn: () => void) => void;
    useUpdater: boolean;
  }> = ({ server, onDone, expose, useUpdater }) => {
    const [courses, setCourses] = useState(() => applyProgressToCourses(CATALOG, readCourseProgress()));
    const ref = useRef(courses);
    useEffect(() => { ref.current = courses; }, [courses]);
    useEffect(() => {
      expose(() => setCourses(prev => prev.map(c => (c.id === 'c1' ? { ...c, progress: 60, completedLessons: 3 } : c))));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
      void server.then(sv => {
        if (useUpdater) {
          const base = mergeProgress(readCourseProgress(), sv);
          setCourses(prev => applyProgressToCourses(CATALOG, mergeProgress(progressFromCourses(prev), base)));
        } else {
          const p = resolveBootProgress({ onScreen: progressFromCourses(ref.current), local: readCourseProgress(), server: sv });
          setCourses(applyProgressToCourses(CATALOG, p));
        }
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => { onDone(courses[0].completedLessons); });
    return null;
  };

  const run = async (useUpdater: boolean) => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = false;
    let release: (v: ProgressMap) => void = () => {};
    const server = new Promise<ProgressMap>(res => { release = res; });
    const seen: number[] = [];
    let trigger: () => void = () => {};
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    let exposed = false;
    root.render(<ExposeUpdate server={server} onDone={n => seen.push(n)} expose={fn => { trigger = fn; exposed = true; }} useUpdater={useUpdater} />);
    /* 等到组件真的把更新函数交出来为止 —— 只等一个宏任务在机器慢的时候不够，
       trigger 还是空操作，整条用例就失去意义（组合跑的时候被这一下咬过）。 */
    for (let i = 0; i < 50 && !exposed; i += 1) await macrotask();
    if (!exposed) throw new Error('组件没有把更新函数交出来');

    /* 非离散：直接调（不在任何 DOM 事件里），紧接着让响应落地。 */
    trigger();
    release({ c1: { progress: 20, completedLessons: 1 } });
    await macrotask();
    await macrotask();
    return seen;
  };

  it('★ 旧写法（读 ref）在非离散更新下会把新进度顶回去', async () => {
    expect((await run(false)).at(-1), 'ref 还停在 1 节').toBe(1);
  });

  it('★ 新写法（updater 拿 prev）不受影响', async () => {
    expect((await run(true)).at(-1)).toBe(3);
  });
});

describe('App 用的是哪一种', () => {
  it('★ 启动合并走 updater，不再依赖 ref', async () => {
    const fs = await import('node:fs');
    const app = fs.readFileSync('App.tsx', 'utf8');
    expect(app, '合并要在 updater 里拿 prev').toMatch(/setAllCourses\(prev =>[\s\S]{0,400}progressFromCourses\(prev\)/);
    expect(app, '不该再留那个会读旧值的 ref').not.toContain('allCoursesRef');
  });
});
