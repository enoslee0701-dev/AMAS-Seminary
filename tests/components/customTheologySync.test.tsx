import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 定制化神学 × 成长文档同步。
 *
 * 一份文档里住着两样东西：九维测评（scores）与信仰成长档案（christianProfile）。
 * 学员可以只做其中一样，所以「有文档」不等于「有九维测评」。
 *
 * ```
 * 修前   只做过成长档案的学员，服务器那份一拉回来 → 读 scores.bible → 整个 App 进异常页；
 *        做完档案再做九维测评 → 档案与证据被重建的文档丢掉；
 *        撤销评估只删本机 → 下次打开又从服务器同步回来；
 *        事奉申请没送到也记成「已申请」，失败一律说「当前离线」。
 * ```
 */

const server = vi.hoisted(() => ({ doc: null as unknown, pushed: [] as any[] }));
vi.mock('../../services/growthSyncService', () => ({
  isGrowthSyncAvailable: () => true,
  fetchServerGrowth: async () => server.doc,
  scheduleGrowthPush: (s: unknown) => { server.pushed.push(JSON.parse(JSON.stringify(s))); },
  getGrowthSyncStatus: () => ({ state: 'idle' }),
  subscribeGrowthSync: () => () => {},
  retryGrowthPush: async () => {},
}));
const coop = vi.hoisted(() => ({ result: { ok: true, id: 'x', receivedAt: 1 } as any }));
vi.mock('../../services/cooperationService', () => ({
  isBackendConfigured: () => true,
  submitCooperation: async () => coop.result,
}));

import CustomTheologyView from '../../components/CustomTheologyView';
import { setAssessmentIdentity, readSlot, writeSlot } from '../../services/assessmentStorage';
import { buildStages } from '../../services/christianProfile/items';
import { scoreAssessment } from '../../services/christianProfile/scoring';
import { writeFaithChoice } from '../../services/faithChoice';
import { adoptServerGrowth, commitGrowthDoc, readGrowthDoc } from '../../services/growthDoc';

const profile = (at: string) => scoreAssessment('quick', buildStages('quick').flatMap(s => s.items).map((it, i) => ({
  itemId: it.id, optionIndex: Math.min(i % 4, it.options.length - 1), responseTimeMs: 3000, answeredAt: at,
})), at);
const profileOnly = (at: string) => ({ v: 2, christianProfile: profile(at), profileHistory: [], legacy: false });
const DIMS = ['bible', 'hermeneutics', 'theology', 'gospel', 'life', 'church', 'ministry', 'apologetics', 'mission'];
const withScores = (at: string, extra: object = {}) => ({
  v: 2, tier: 1, years: 2, focus: null, scenario: null, levels: {}, completedAt: at,
  scores: Object.fromEntries(DIMS.map(d => [d, 60])), ...extra,
});

let host: HTMLDivElement; let root: Root;
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); }); };
const user = { id: 'u1', name: '学员甲', email: 'jia@example.test', role: 'student' } as any;
const mount = async () => {
  await act(async () => { root.render(<CustomTheologyView onBack={() => {}} courses={[]} onCourseClick={() => {}} user={user} />); });
  await settle();
};

beforeEach(() => {
  localStorage.clear(); server.doc = null; server.pushed = [];
  setAssessmentIdentity('u1');
  writeFaithChoice('account');   // 本文件测的是同步之后的取舍；「没同意就不上传」在 faithSyncConsent 里
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); setAssessmentIdentity(null); localStorage.clear(); vi.restoreAllMocks(); });

describe('只做过信仰成长档案的学员', () => {
  it('★ 服务器那份拉回来，页面照常显示，档案也跟着出现', async () => {
    server.doc = profileOnly('2026-12-01T00:00:00.000Z');
    await mount();
    expect(host.textContent).toContain('MINISTRY ORIENTATION');
    expect(readGrowthDoc()?.christianProfile).toBeTruthy();
  });
});

describe('成长文档的取舍', () => {
  it('服务器较新就采用；本机较新就保留并补推一次', () => {
    commitGrowthDoc({ v: 2, marker: 'local' } as any);
    server.pushed = [];
    expect(adoptServerGrowth({ v: 2, marker: 'old', completedAt: '2020-01-01T00:00:00.000Z' } as any, 'u1')).toBe('kept');
    expect(server.pushed).toHaveLength(1);
    expect(adoptServerGrowth({ v: 2, marker: 'new', updatedAt: '2099-01-01T00:00:00.000Z' } as any, 'u1')).toBe('adopted');
    expect((readGrowthDoc() as any).marker).toBe('new');
  });
  it('换了人就不写', () => {
    expect(adoptServerGrowth(profileOnly('2026-12-01T00:00:00.000Z') as any, 'someone-else')).toBe('kept');
    expect(readSlot('doc')).toBeNull();
  });
});

describe('撤销评估', () => {
  it('★ 服务器上的副本一并清空，再次打开不会回来', async () => {
    writeSlot('doc', JSON.stringify(withScores('2026-11-01T00:00:00.000Z', { reflections: [{ id: 'r1', whatHappened: '私人反思' }] })));
    window.confirm = () => true;   // happy-dom 没有原生弹窗
    await mount();
    const revoke = host.querySelector<HTMLButtonElement>('[aria-label="撤销评估"]');
    expect(revoke).not.toBeNull();
    await act(async () => { revoke!.click(); }); await settle();

    const last = server.pushed.at(-1);
    expect(last.scores).toBeUndefined();
    expect(JSON.stringify(last)).not.toContain('私人反思');

    /* 服务器还留着旧的那份（上一次没推成功）：重新打开不许把它带回来。 */
    server.doc = JSON.parse(JSON.stringify(withScores('2026-11-01T00:00:00.000Z')));
    act(() => root.unmount()); root = createRoot(host);
    await mount();
    expect(readGrowthDoc()?.scores).toBeUndefined();
    expect(server.pushed.at(-1).scores).toBeUndefined();
  });
});

describe('事奉申请', () => {
  const apply = async () => {
    writeSlot('doc', JSON.stringify(withScores('2026-11-01T00:00:00.000Z', profileOnly('2026-11-01T00:00:00.000Z'))));
    window.confirm = () => true;   // happy-dom 没有原生弹窗
    const alert = vi.fn(); window.alert = alert;
    await mount();
    const b = [...host.querySelectorAll('button')].find(x => x.textContent?.trim() === '申请');
    expect(b).toBeTruthy();
    await act(async () => { b!.click(); }); await settle();
    return String(alert.mock.calls[0]?.[0]);
  };
  it('★ 没送到就不记「已申请」，并说出真实原因', async () => {
    coop.result = { ok: false, error: 'server' };
    expect(await apply()).toContain('没有提交成功');
    expect((readGrowthDoc() as any).applications ?? []).toHaveLength(0);
  });
  it('送到了才记', async () => {
    coop.result = { ok: true, id: 'x', receivedAt: 1 };
    expect(await apply()).toContain('已提交');
    expect((readGrowthDoc() as any).applications).toHaveLength(1);
  });
});

describe('先做成长档案，再做九维测评', () => {
  it('★ 做完九维测评，档案与反思都还在同一份文档里', async () => {
    writeSlot('doc', JSON.stringify({ ...profileOnly('2026-11-01T00:00:00.000Z'), reflections: [{ id: 'r1', whatHappened: '服事的反思' }] }));
    await mount();
    const step2 = [...host.querySelectorAll('p')].find(p => p.textContent?.includes('信仰基础与装备画像'))!.closest('div')!.parentElement!;
    await act(async () => { [...step2.querySelectorAll('button')].at(-1)!.click(); }); await settle();

    /* 每题选第一项，直到离开答题页。 */
    for (let i = 0; i < 60 && host.querySelector('[aria-label="退出"]'); i++) {
      const option = [...host.querySelectorAll('button')].find(b => b.getAttribute('aria-label') !== '退出' && !b.disabled);
      await act(async () => { option!.click(); }); await settle();
    }
    const doc = readGrowthDoc() as any;
    expect(Object.keys(doc.scores)).toHaveLength(9);
    expect(doc.christianProfile).toBeTruthy();
    expect(doc.reflections).toHaveLength(1);
  });
});
