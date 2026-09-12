import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 机构合作表单：说清「学院到底收没收到」。
 *
 * ## 缺口
 *
 * 失败时不管哪一种，界面都写：
 *
 * ```
 * 标题  「申请还没送出」
 * 正文  「内容只暂存在这台设备上，学院那边还没有收到。请稍后在网络正常时再提交一次。」
 * ```
 *
 * 但 `network` 意味着**请求可能已经送达并处理，只是响应丢了**；
 * `server`（5xx）也可能发生在处理之后。这两种下断言「还没收到」没有依据，
 * 而且「再提交一次」会让人**重复申请**。
 *
 * 只有两种说得死：`offline`（没配后端，请求从未发出）与
 * `validation`（服务端明确拒绝，这条本来就不落本机）。
 *
 * ## 另一条
 *
 * 「内容已暂存在这台设备上」也要有凭据 —— 看 `appendScopedItem` 的返回值，
 * 写不成就不能这么说。
 *
 * 本机 fixture：服务层与存储层替身，**不发真实申请**、不碰支付与真实数据。
 */

const submitMock = vi.fn();
const appendMock = vi.fn();

vi.mock('../../services/cooperationService', () => ({
  submitCooperation: (...a: unknown[]) => submitMock(...a),
  isBackendConfigured: () => true,
}));
vi.mock('../../services/scopedLocalStore', () => ({
  appendScopedItem: (...a: unknown[]) => appendMock(...a),
  /* 组件还会读回上一份留档（恢复入口）。这一组用例只看提交结果，
     所以读的那边给空：没有留档，横幅不出现，不干扰下面的断言。 */
  readScoped: () => null,
  getScopedIdentity: () => 'u1',
}));

import CooperationView from '../../components/CooperationView';

let host: HTMLDivElement;
let root: Root;

const mount = async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<CooperationView onBack={() => {}} />); });
  await settle();
};
const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};
const text = () => host.textContent ?? '';

const fill = async () => {
  const setVal = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const byPlaceholder = (part: string) =>
    [...host.querySelectorAll('input, textarea')]
      .find(e => (e.getAttribute('placeholder') || '').includes(part)) as HTMLInputElement | HTMLTextAreaElement | undefined;
  await act(async () => {
    setVal(byPlaceholder('机构')!, '恩典堂');
    setVal(byPlaceholder('您的姓名')!, '林弟兄');
    setVal(byPlaceholder('example@')!, 'a@b.org');
  });
};
const submit = async () => {
  const form = host.querySelector('form')!;
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await settle();
};

beforeEach(() => {
  vi.clearAllMocks();
  appendMock.mockReturnValue({ persisted: true });
  submitMock.mockResolvedValue({ ok: true, id: 'req-1', receivedAt: Date.now() });
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('提交成功', () => {
  it('★ 服务端确认收到才说已提交', async () => {
    await mount(); await fill(); await submit();
    expect(text()).toContain('申请已提交');
  });
});

describe('结果不明（network / 5xx）：不许断言学院没收到', () => {
  for (const kind of ['network', 'server'] as const) {
    it(`★ ${kind}：说不确定，且不叫人再提交一次`, async () => {
      submitMock.mockResolvedValue({ ok: false, error: kind });
      await mount(); await fill(); await submit();

      expect(text()).toContain('还不确定');
      expect(text()).not.toContain('学院那边还没有收到');
      expect(text()).not.toContain('再提交一次');
      expect(text()).not.toContain('申请还没送出');
    });
  }

  it('★ 结果不明且本机留档成功：可以说暂存了', async () => {
    submitMock.mockResolvedValue({ ok: false, error: 'network' });
    await mount(); await fill(); await submit();
    expect(text()).toContain('暂存');
  });

  it('★ 结果不明且本机也没存下：不许说已暂存', async () => {
    submitMock.mockResolvedValue({ ok: false, error: 'network' });
    appendMock.mockReturnValue({ persisted: false });
    await mount(); await fill(); await submit();
    expect(text()).toContain('还不确定');
    expect(text()).not.toContain('已暂存在这台设备上');
  });
});

describe('确定没送出（没配后端）', () => {
  it('★ 才说得上「还没送出」，也才该叫人再提交一次', async () => {
    submitMock.mockResolvedValue({ ok: false, error: 'offline' });
    await mount(); await fill(); await submit();
    expect(text()).toContain('还没送出');
    expect(text()).toContain('再提交一次');
    expect(text()).not.toContain('还不确定');
  });
});

describe('服务端明确拒绝（校验不过）', () => {
  it('★ 回到表单说明原因，不进成功页、也不落本机', async () => {
    submitMock.mockResolvedValue({ ok: false, error: 'validation', message: '邮箱域名不受支持' });
    await mount(); await fill(); await submit();
    expect(text()).toContain('邮箱域名不受支持');
    expect(text()).not.toContain('申请已提交');
    expect(appendMock).not.toHaveBeenCalled();
  });
});
