import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import CollegeView from '../../../components/College/CollegeView';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * 入学申请 / 开具证明的**本机留档**：归谁、存不下时怎么说、填的东西会不会丢。
 *
 * 前提（a6b6e1a 已确立，这里不再重复）：这两张表**没有任何接收方** ——
 * 前端无服务、后端无路由，界面上说的是「还没有送到学院」。
 * 本用例也**绝不接真实收件 / 申请后台**：只碰本机那份草稿。
 *
 * 这一轮要钉的三件事：
 *
 * ```
 * 归属    留档只能进当时那个账号的桶；没有身份就一个字都不写
 * 说法    写不成就不能显示成「留在这台设备上」
 * 输入    写不成时，用户刚填的东西不能被「知道了」一键清空 ——
 *         那份内容是他唯一的底稿（他还要照着发邮件给教务处）
 * ```
 */

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const settle = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

const mount = async (item: string) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root.render(<CollegeView onBack={() => {}} initialItem={item} />); });
  await settle();
};
const setInput = (el: HTMLInputElement | HTMLTextAreaElement | null | undefined, v: string) => {
  if (!el) throw new Error('找不到输入框');
  const proto = el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  act(() => {
    setter?.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const byPlaceholder = (part: string) =>
  [...host.querySelectorAll('input, textarea')]
    .find(e => (e.getAttribute('placeholder') || '').includes(part)) as HTMLInputElement | undefined;
const submit = async () => {
  const form = host.querySelector('form');
  await act(async () => { form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await settle();
};
const btn = (re: RegExp) =>
  [...host.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('找不到要点的按钮');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};

const fillAdmission = () => {
  setInput(byPlaceholder('请输入姓名'), '测试用名');
  setInput(byPlaceholder('+86'), '1234567890');
  setInput(byPlaceholder('name@example.com'), 'someone@example.invalid');
};
const readBucket = (key: string, id: string) => {
  const raw = localStorage.getItem(`${key}:user:${id}`);
  return raw ? JSON.parse(raw) : null;
};

beforeEach(() => { localStorage.clear(); setScopedIdentity('userA'); });
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  document.body.innerHTML = '';
  localStorage.clear();
  setScopedIdentity(null);
});

describe('留档归谁', () => {
  it('★ 甲填的进甲的桶，乙的桶里一个字都没有', async () => {
    await mount('入学申请表');
    fillAdmission();
    await submit();

    const mine = readBucket('amas_admission_submissions', 'userA');
    expect(mine, '甲的桶里该有这一份').toHaveLength(1);
    expect(mine[0].name).toBe('测试用名');
    expect(readBucket('amas_admission_submissions', 'userB'), '乙的桶不该被碰').toBeNull();
  });

  it('★ 提交前已经登出：一个字都不写，也不说成已留档', async () => {
    setScopedIdentity(null);
    await mount('入学申请表');
    fillAdmission();
    await submit();

    expect(localStorage.getItem('amas_admission_submissions'), '不许落到不带账号的键上').toBeNull();
    expect(text()).toContain('没能把内容保存下来');
  });

  it('★ 填到一半换了账号：留档进的是**当下这个**账号的桶，不串到上一个', async () => {
    await mount('入学申请表');
    fillAdmission();
    setScopedIdentity('userB');           // 换人（App 换账号时走的就是这一步）
    await submit();

    expect(readBucket('amas_admission_submissions', 'userA'), '甲的桶不该被写').toBeNull();
    expect(readBucket('amas_admission_submissions', 'userB')).toHaveLength(1);
  });
});

describe('存不下的时候', () => {
  const withQuotaFailure = async (fn: () => Promise<void>) => {
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation((k: string) => {
      if (k.startsWith('amas_admission_submissions') || k.startsWith('amas_cert_submissions')) {
        throw new Error('quota');
      }
    });
    try { await fn(); } finally { spy.mockRestore(); }
  };

  it('★ 不显示成已留档', async () => {
    await mount('入学申请表');
    fillAdmission();
    await withQuotaFailure(async () => { await submit(); });
    expect(text()).toContain('没能把内容保存下来');
    expect(text()).not.toContain('内容留在这台设备上，按账号分开存放');
  });

  it('★ 点「知道了」之后，刚填的东西还在（那是他唯一的底稿）', async () => {
    await mount('入学申请表');
    fillAdmission();
    await withQuotaFailure(async () => { await submit(); });
    await click(btn(/^知道了$/));

    expect(byPlaceholder('请输入姓名')?.value, '存不下还把人家填的清空 = 白填一遍').toBe('测试用名');
    expect(byPlaceholder('+86')?.value).toBe('1234567890');
  });

  it('★ 存下了的那次，「知道了」照旧清空（下一个人重新填）', async () => {
    await mount('入学申请表');
    fillAdmission();
    await submit();
    await click(btn(/^知道了$/));
    expect(byPlaceholder('请输入姓名')?.value).toBe('');
  });

  it('★ 开具证明同理：存不下时不清空', async () => {
    await mount('开具证明');
    setInput(byPlaceholder('请输入姓名'), '测试用名');
    setInput(byPlaceholder('联系电话'), '1234567890');
    const sel = host.querySelector('select') as HTMLSelectElement | null;
    if (!sel) throw new Error('找不到证明类型');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(sel, sel.options[1].value);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await withQuotaFailure(async () => { await submit(); });
    await click(btn(/^知道了$/));
    expect(byPlaceholder('请输入姓名')?.value).toBe('测试用名');
  });
});
