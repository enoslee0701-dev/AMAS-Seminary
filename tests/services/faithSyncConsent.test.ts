import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * 信仰资料没有本人同意不离开设备。
 *
 * 修前：登录后做完测评，答案、成长档案、反思自动传到服务器，没有问过。
 */
const server = vi.hoisted(() => ({ ok: true, state: null as any, scheduled: [] as any[], now: [] as any[], pushOk: true }));
vi.mock('../../services/growthSyncService', () => ({
  isGrowthSyncAvailable: () => true,
  readServerGrowth: async () => ({ ok: server.ok, state: server.ok ? server.state : null }),
  fetchServerGrowth: async () => server.state,
  scheduleGrowthPush: (s: unknown) => { server.scheduled.push(JSON.parse(JSON.stringify(s))); },
  pushGrowthNow: async (s: unknown) => { if (server.pushOk) server.now.push(s); return server.pushOk; },
}));

import { setAssessmentIdentity } from '../../services/assessmentStorage';
import { adoptServerGrowth, commitGrowthDoc, eraseGrowthDoc, readGrowthDoc } from '../../services/growthDoc';

const load = async () => ({ ...(await import('../../services/faithChoice')), ...(await import('../../services/faithSync')) });

beforeEach(() => {
  localStorage.clear(); setAssessmentIdentity('u1');
  Object.assign(server, { ok: true, state: null, scheduled: [], now: [], pushOk: true });
});
afterEach(() => { setAssessmentIdentity(null); localStorage.clear(); });

describe('没有选择之前', () => {
  it('★ 写下测评结果，只留在本机，不上传', () => {
    commitGrowthDoc({ v: 2, scores: { bible: 60 } });
    expect(readGrowthDoc()?.scores).toEqual({ bible: 60 });
    expect(server.scheduled).toHaveLength(0);
  });
  it('★ 服务器上有旧的一份时也不补传本机的', () => {
    commitGrowthDoc({ v: 2, marker: 'local' });
    adoptServerGrowth({ v: 2, completedAt: '2020-01-01T00:00:00.000Z' }, 'u1');
    expect(server.scheduled).toHaveLength(0);
  });
  it('撤销评估照样会清掉服务器上的副本', () => {
    eraseGrowthDoc();
    expect(server.scheduled).toHaveLength(1);
    // 上次没清成功，下次打开再清一次
    adoptServerGrowth({ v: 2, scores: {}, completedAt: '2020-01-01T00:00:00.000Z' }, 'u1');
    expect(server.scheduled).toHaveLength(2);
  });
});

describe('选了「也存到我的账号」', () => {
  it('把本机这份传上去，以后的改动也会传', async () => {
    const m = await load();
    commitGrowthDoc({ v: 2, scores: { bible: 60 } });
    expect(await m.keepInAccount()).toBe('done');
    expect(server.scheduled.at(-1).scores).toEqual({ bible: 60 });
    commitGrowthDoc({ v: 2, scores: { bible: 70 } });
    expect(server.scheduled.at(-1).scores).toEqual({ bible: 70 });
  });
  it('账号里已有更新的一份：取回来，不拿旧的盖过去', async () => {
    const m = await load();
    commitGrowthDoc({ v: 2, scores: { bible: 60 } });
    server.state = { v: 2, scores: { bible: 90 }, updatedAt: '2099-01-01T00:00:00.000Z' };
    await m.keepInAccount();
    expect(readGrowthDoc()?.scores).toEqual({ bible: 90 });
    expect(server.scheduled).toHaveLength(0);
  });
});

describe('改成「只留在这台设备」', () => {
  it('★ 先取回账号里的，再从账号里拿掉；不带时间，别的设备不会当成撤销', async () => {
    const m = await load();
    await m.keepInAccount();
    server.state = { v: 2, scores: { bible: 90 }, updatedAt: '2099-01-01T00:00:00.000Z' };
    expect(await m.keepOnDevice()).toBe('done');
    expect(server.now).toEqual([{ v: 2 }]);
    expect(readGrowthDoc()?.scores).toEqual({ bible: 90 });
    expect(m.readFaithChoice()).toBe('device');
    server.scheduled = [];
    commitGrowthDoc({ v: 2, scores: { bible: 95 } });
    expect(server.scheduled).toHaveLength(0);
  });
  it('★ 读不到账号里的那份就不动它，选择也不改', async () => {
    const m = await load();
    await m.keepInAccount();
    server.ok = false;
    expect(await m.keepOnDevice()).toBe('offline');
    expect(server.now).toHaveLength(0);
    expect(m.readFaithChoice()).toBe('account');
  });
  it('没删成功就不说已经改了', async () => {
    const m = await load();
    await m.keepInAccount();
    server.state = { v: 2, scores: { bible: 90 } }; server.pushOk = false;
    expect(await m.keepOnDevice()).toBe('offline');
    expect(m.readFaithChoice()).toBe('account');
  });
  it('选择按账号分开：换个人登录要重新问', async () => {
    const m = await load();
    await m.keepInAccount();
    setAssessmentIdentity('u2');
    expect(m.readFaithChoice()).toBeNull();
  });
});
