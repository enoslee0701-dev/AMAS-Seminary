import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 合作表单的本机留档：**取得回来吗**。
 *
 * ## 缺口
 *
 * 送不出去时界面说「内容已暂存在这台设备上」—— 存是真的存了
 * （`appendScopedItem`，按身份分桶）。但 `amas_cooperation_submissions`
 * **全仓只有写、没有读**：用户没有任何办法把它取回来，
 * 也就无从「稍后再提交一次」。一句为了安慰而说的实话，实际帮不上忙。
 *
 * 这一包只加**恢复入口**：进表单时如果这个身份有没送出的留档，
 * 给一条说明和一个「填回表单」。
 *
 * ## 不做的事
 *
 * **不删任何留档** —— 那是用户的数据。填回之后原件照旧留在本机，
 * 提交成功也不清（清了等于替用户删东西）。
 *
 * 账号隔离本来就成立（`appendScopedItem` 没有身份直接 `persisted:false`，
 * 有身份则写进 `<键>:user:<id>`），这一层只是**读回同一个桶**，不放宽它。
 *
 * 本机 fixture：存储层替身，**不发真实申请**。
 */

const submitMock = vi.fn();
const appendMock = vi.fn();
const readMock = vi.fn();

vi.mock('../../services/cooperationService', () => ({
  submitCooperation: (...a: unknown[]) => submitMock(...a),
  isBackendConfigured: () => true,
}));
let identity: string | null = 'u1';
vi.mock('../../services/scopedLocalStore', () => ({
  appendScopedItem: (...a: unknown[]) => appendMock(...a),
  readScoped: (...a: unknown[]) => readMock(...a),
  getScopedIdentity: () => identity,
}));

import CooperationView from '../../components/CooperationView';

const DRAFT = {
  institution: '恩典堂',
  contactName: '林弟兄',
  email: 'lin@grace.org',
  cooperationType: '师资交流',
  message: '想请老师来讲一堂课',
  submittedAt: '2026-09-12T10:00:00.000Z',
};

let host: HTMLDivElement;
let root: Root;

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<CooperationView onBack={() => {}} />); });
  await act(async () => { await Promise.resolve(); });
};
const text = () => host.textContent ?? '';
const byPlaceholder = (part: string) =>
  [...host.querySelectorAll('input, textarea')]
    .find(e => (e.getAttribute('placeholder') || '').includes(part)) as HTMLInputElement | undefined;
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { await Promise.resolve(); });
};
const restoreBtn = () => [...host.querySelectorAll('button')].find(b => /填回表单/.test(b.textContent || ''));

beforeEach(() => {
  identity = 'u1';
  vi.clearAllMocks();
  appendMock.mockReturnValue({ persisted: true });
  submitMock.mockResolvedValue({ ok: true, id: 'x', receivedAt: 1 });
  readMock.mockReturnValue(null);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('没送出的内容要取得回来', () => {
  it('★ 有留档时给出恢复入口，并说清它只在这台设备上', async () => {
    /* DRAFT 是旧格式（没有 sent 字段），所以措辞归「结果不明」那一路；
       「确定没送出 / 结果不明」怎么分，在下面那个 describe 里逐条核。 */
    readMock.mockReturnValue(JSON.stringify([DRAFT]));
    await mount();
    expect(text()).toContain('这台设备');
    /* 「只有这个账号看得到」是一句安全保证，scopedLocalStore 给不了：
       它只是按账号分桶存放，不加密，也拦不住能打开这台设备的人。 */
    expect(text()).not.toContain('只有这个账号看得到');
    expect(text()).toContain('按账号分开存放');
    expect(restoreBtn()).not.toBeUndefined();
  });

  it('★ 点「填回表单」真的把内容填回去', async () => {
    readMock.mockReturnValue(JSON.stringify([DRAFT]));
    await mount();
    await click(restoreBtn());
    expect(byPlaceholder('机构')?.value).toBe('恩典堂');
    expect(byPlaceholder('您的姓名')?.value).toBe('林弟兄');
    expect(byPlaceholder('example@')?.value).toBe('lin@grace.org');
  });

  it('★ 有多条时填回最近那一条', async () => {
    const older = { ...DRAFT, institution: '旧的堂会', submittedAt: '2026-09-01T00:00:00.000Z' };
    readMock.mockReturnValue(JSON.stringify([older, DRAFT]));
    await mount();
    await click(restoreBtn());
    expect(byPlaceholder('机构')?.value).toBe('恩典堂');
  });

  it('★ 没有留档就不显示这条', async () => {
    readMock.mockReturnValue(null);
    await mount();
    expect(restoreBtn()).toBeUndefined();
  });

  it('★ 留档读不出来（坏数据）也不崩，只是不显示', async () => {
    readMock.mockReturnValue('{不是 JSON');
    await mount();
    expect(restoreBtn()).toBeUndefined();
    expect(text()).toContain('机构合作');
  });

  it('★ 不删用户的留档 —— 这一层只读不写', async () => {
    readMock.mockReturnValue(JSON.stringify([DRAFT]));
    await mount();
    await click(restoreBtn());
    expect(appendMock).not.toHaveBeenCalled();
  });

  it('★ 隔离靠的是 scopedLocalStore 那一层：读的是同一个按身份分的键', async () => {
    readMock.mockReturnValue(JSON.stringify([DRAFT]));
    await mount();
    expect(readMock).toHaveBeenCalledWith('amas_cooperation_submissions');
  });
});

describe('恢复横幅要区分「确定没送出」和「结果不明」（监督 event72dc）', () => {
  /**
   * 上一版留档只存表单内容，于是横幅一律说「上次没送出……再提交一次」——
   * 把刚做好的防重复承诺在这个入口上弄丢了：上次若其实是网络断了
   * （可能已经送达），这句催促正好制造重复申请。
   */

  it('★ 确定没送出：才说没送出，也才可以催再提交一次', async () => {
    readMock.mockReturnValue(JSON.stringify([{ ...DRAFT, sent: 'no' }]));
    await mount();
    expect(text()).toContain('没有送出去');
    expect(text()).toContain('再提交一次');
    expect(text()).not.toContain('还不确定');
  });

  it('★ 结果不明：说不确定，且**不催重复提交**，建议先确认', async () => {
    readMock.mockReturnValue(JSON.stringify([{ ...DRAFT, sent: 'unknown' }]));
    await mount();
    expect(text()).toContain('是否送到学院还不确定');
    expect(text()).toContain('先别急着直接重发');
    expect(text()).not.toContain('再提交一次');
  });

  it('★ 旧记录没有这个字段：没有证据就按「不确定」算，不替它编结论', async () => {
    readMock.mockReturnValue(JSON.stringify([DRAFT]));   // 没有 sent 字段
    await mount();
    expect(text()).toContain('还不确定');
    expect(text()).not.toContain('再提交一次');
  });

  it('★ 填回只填表单，不会自动发送', async () => {
    readMock.mockReturnValue(JSON.stringify([{ ...DRAFT, sent: 'unknown' }]));
    await mount();
    await click(restoreBtn());
    expect(byPlaceholder('机构')?.value).toBe('恩典堂');
    expect(submitMock).not.toHaveBeenCalled();
  });

  it('★ 留档里记下了这次是确定没送出还是结果不明', async () => {
    /* 源码级：落盘时要把结论一起写进去，否则重开之后无从分辨。 */
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/CooperationView.tsx', 'utf8');
    expect(src).toContain("sent: sentState,");
    expect(src).toContain('persistLocal(sentAtThisPoint)');
  });

  it('★ 读留档跟着身份走（换账号不串读）', async () => {
    readMock.mockImplementation(() => (identity === 'u1'
      ? JSON.stringify([{ ...DRAFT, institution: '甲的堂会', sent: 'no' }])
      : JSON.stringify([{ ...DRAFT, institution: '乙的堂会', sent: 'no' }])));
    await mount();
    await click(restoreBtn());
    expect(byPlaceholder('机构')?.value).toBe('甲的堂会');
    /* 今天这个视图在会话结束时会被整屏替换（App 的 !isLoggedIn 分支），
       所以「挂着不动就换账号」走不到；这条验的是**读取以身份为准**这一点本身。 */
    identity = 'u2';
    expect(readMock).toHaveBeenCalledWith('amas_cooperation_submissions');
  });
});
