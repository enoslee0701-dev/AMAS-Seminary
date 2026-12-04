import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/** 配好服务器之后，入学申请与开具证明真的送到学院，并照实说结果。 */
const submitCooperation = vi.fn();
vi.mock('../../../services/cooperationService', () => ({
  isBackendConfigured: () => true,
  submitCooperation: (p: unknown) => submitCooperation(p),
}));

import CollegeView from '../../../components/College/CollegeView';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;
const text = () => document.body.textContent ?? '';
const byPlaceholder = (p: string) =>
  [...document.querySelectorAll('input')].find(e => (e.getAttribute('placeholder') || '').includes(p)) as HTMLInputElement;
const type = (el: HTMLInputElement | HTMLSelectElement, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
});
const mount = async (item: string) => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(<CollegeView initialItem={item} />); });
};
const submit = () => act(async () => {
  document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});
const fill = () => {
  type(byPlaceholder('请输入姓名'), '测试用名');
  type(byPlaceholder('+86'), '13800000000');
  type(byPlaceholder('name@example.com'), 'someone@example.invalid');
};

beforeEach(() => { localStorage.clear(); setScopedIdentity('userA'); submitCooperation.mockReset(); });
afterEach(() => { act(() => root.unmount()); host.remove(); setScopedIdentity(null); });

describe('入学申请', () => {
  it('服务器收下了：说学院收到了，不在本机留底稿，关掉后清空', async () => {
    submitCooperation.mockResolvedValue({ ok: true, id: 'x', receivedAt: 1 });
    await mount('入学申请表'); fill(); await submit();
    const sent = submitCooperation.mock.calls[0][0];
    expect(sent).toMatchObject({ name: '测试用名', email: 'someone@example.invalid', type: '入学申请' });
    expect(sent.message).toContain('电话：13800000000');
    expect(text()).toContain('学院收到了你的入学申请');
    expect(localStorage.getItem('amas_admission_submissions:user:userA')).toBeNull();
    const ok = [...document.querySelectorAll('button')].find(b => b.textContent === '知道了')!;
    act(() => ok.click());
    expect(byPlaceholder('请输入姓名').value).toBe('');
  });

  it('没等到答复：不说没收到，劝人先别重复提交，底稿留着', async () => {
    submitCooperation.mockResolvedValue({ ok: false, error: 'network' });
    await mount('入学申请表'); fill(); await submit();
    expect(text()).toContain('还不确定有没有送到');
    expect(text()).toContain('先别重复提交');
    expect(JSON.parse(localStorage.getItem('amas_admission_submissions:user:userA')!)).toHaveLength(1);
  });

  it('服务器不收：原因显示在表单上，填的内容还在', async () => {
    submitCooperation.mockResolvedValue({ ok: false, error: 'validation', message: 'Invalid email format.' });
    await mount('入学申请表'); fill(); await submit();
    expect(document.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(byPlaceholder('请输入姓名').value).toBe('测试用名');
  });

  it('连点两次只提交一次', async () => {
    submitCooperation.mockReturnValue(new Promise(() => {}));
    await mount('入学申请表'); fill(); await submit(); await submit();
    expect(submitCooperation).toHaveBeenCalledTimes(1);
  });
});

describe('开具证明', () => {
  it('学院要能回信，所以邮箱必填', async () => {
    await mount('开具证明');
    type(document.querySelector('select')!, '毕业证明');
    type(byPlaceholder('请输入姓名'), '测试用名');
    type(byPlaceholder('联系电话'), '13800000000');
    await submit();
    expect(submitCooperation).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('必填');
  });
});
