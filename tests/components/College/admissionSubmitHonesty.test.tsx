import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SCHOOL } from '../../../content/school';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import CollegeView from '../../../components/College/CollegeView';
/* 真的那一层（不是替身）：没有身份时它既不读也不写，留档会走「没能保存」那一路。
   这一组要看的是**存下了之后**那句话，所以先给一个测试身份。 */
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * 入学申请表 / 开具证明：**填完点提交，界面说成功，可什么都没送出去。**
 *
 * 查到的事实：
 *
 * ```
 * handleFormSubmit  → persistSubmission('amas_admission_submissions', …) → localStorage
 * handleCertSubmit  → persistSubmission('amas_cert_submissions', …)      → localStorage
 * ```
 *
 * 全仓没有任何入学 / 证明的服务：`services/` 下没有对应模块，后端
 * `backend/src/routes/` 二十余条路由里也没有 admission / certificate
 * （机构合作是有的 —— `/api/cooperation`，所以这不是「后端还没上线」，
 * 是这两张表**从来没接过**）。
 *
 * 而界面说的是：
 *
 * ```
 * 「申请提交成功」「教务处将于 3 个工作日内通过邮件 / 电话联系您。」
 * 「提交成功」「请留意您的邮箱或电话通知」
 * 「提交后，教务处将在 3 个工作日内审核。」
 * ```
 *
 * 一个报考的人填了姓名、生日、国籍、电话、微信、邮箱、住址，被告知三个工作日
 * 内会有人联系 —— 然后**没有任何人会收到这份申请**。他可能就这么等下去，
 * 错过报名。这是整轮里后果最重的一条。
 *
 * 处置：不说送出去了，照实说这一版没有接通提交通道、内容只在这台设备上，
 * 并给出真正能送达的办法（教务处邮箱 —— 与智能客服 FAQ 里给的是同一个）。
 * 表单、字段、校验都不动。
 *
 * **不发任何真实申请**：本测试只在 jsdom 里填写与提交，不连后端。
 */

let host: HTMLDivElement;
let root: Root;

const text = () => document.body.textContent ?? '';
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
const inputByPlaceholder = (part: string) =>
  [...document.querySelectorAll('input, textarea')]
    .find(e => (e.getAttribute('placeholder') || '').includes(part)) as HTMLInputElement | undefined;
const submitForm = async () => {
  const form = document.querySelector('form');
  await act(async () => { form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await settle();
};

beforeEach(() => { localStorage.clear(); setScopedIdentity('test-user'); });
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  localStorage.clear();
  setScopedIdentity(null);
});

describe('入学申请 · 没接通就别说提交成功', () => {
  /* 按产品实际的 placeholder 找框：姓名是「请输入姓名」，电话是「+86」，
     邮箱是「name@example.com」—— 不是我第一版猜的「电话」「邮箱」。 */
  const fillAdmission = () => {
    setInput(inputByPlaceholder('请输入姓名'), '测试用名');
    setInput(inputByPlaceholder('+86'), '1234567890');
    setInput(inputByPlaceholder('name@example.com'), 'someone@example.invalid');
  };

  it('★ 提交后不说「提交成功」，也不承诺三个工作日', async () => {
    await mount('入学申请表');
    fillAdmission();
    await submitForm();
    expect(text()).not.toContain('申请提交成功');
    expect(text()).not.toContain('3 个工作日内通过邮件');
  });

  it('★ 照实说没送到学院，并给出真的送达办法', async () => {
    await mount('入学申请表');
    fillAdmission();
    await submitForm();
    expect(text()).toContain('还没有送到学院');
    expect(text()).toContain(SCHOOL.email);
  });

  it('★ 申请须知里那句「3 个工作日内审核」也不能留', async () => {
    await mount('入学申请表');
    expect(text()).not.toContain('教务处将在 3 个工作日内审核');
  });
});

describe('开具证明 · 同一条', () => {
  it('★ 不说提交成功，也不叫人等通知', async () => {
    await mount('开具证明');
    setInput(inputByPlaceholder('请输入姓名'), '测试用名');
    setInput(inputByPlaceholder('联系电话'), '1234567890');
    /* 证明类型是必填的 <select> —— 不选它会卡在校验上，界面根本走不到结果那一屏。 */
    const typeSelect = document.querySelector('select') as HTMLSelectElement | null;
    if (!typeSelect) throw new Error('找不到证明类型');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(typeSelect, typeSelect.options[1].value);
      typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await submitForm();
    expect(text()).not.toContain('请留意您的邮箱或电话通知');
    expect(text()).toContain('还没有送到学院');
  });
});

describe('本机留档的说法要准确（监督指出）', () => {
  /* scopedLocalStore 做的是**按账号分桶**：键名带 userId，App 只读当前账号那一桶。
     它不是加密，也拦不住能打开这台设备 / 浏览器存储的人。
     所以不能说「只有这个账号看得到」—— 那是一句安全保证。 */
  it('★ 不声称账号级的安全隔离', async () => {
    await mount('入学申请表');
    setInput(inputByPlaceholder('请输入姓名'), '测试用名');
    setInput(inputByPlaceholder('+86'), '1234567890');
    setInput(inputByPlaceholder('name@example.com'), 'someone@example.invalid');
    await submitForm();
    expect(text()).not.toContain('只有这个账号看得到');
    expect(text()).toContain('按账号分开存放');
    expect(text()).toContain('不是加密');
  });
});

describe('本机留档要按身份分', () => {
  it('★ 源码走 scopedLocalStore，不再直接写全局键', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('components/College/CollegeView.tsx', 'utf8');
    expect(src).toContain('appendScopedItem');
    expect(src).not.toContain('localStorage.setItem(key');
  });
});
