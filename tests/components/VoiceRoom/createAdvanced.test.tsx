import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 开房高级设置（V-20）。设计文档 §6.2：「高级设置（可不改）：麦位数、上麦方式、每人发言时长」。
 *
 *   不打开 / 不改：草稿里不带，进房按形式的默认设台上（与 V-12 一样）。
 *   改了：草稿带上 stage；房主第一次进房、台上还是新的时按它设台上。
 *   换主题、换形式回到默认；可以一键恢复默认；不排麦时没有「每人时长」。
 *   存在本机的设置进房时再核一遍，不合法当没设。
 */

import { CreateRoomDialog } from '../../../components/community/CommunityDialogs';
import { openingConfig, validStageSetup } from '../../../components/VoiceRoom/themes/catalog';
import { THEME_CONFIGS } from '../../../components/VoiceRoom/constants';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  await settle();
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const inGroup = (group: string, label: string) => [...document.querySelectorAll(`[aria-label="${group}"] button`)]
  .find(b => b.textContent === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const choose = async (id: string, value: string) => {
  const el = document.getElementById(id) as HTMLSelectElement;
  await act(async () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); });
};
const typeInto = async (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
const toStep2 = async (theme = THEME_CONFIGS.prayer.label) => {
  await click(btn(theme));
  await click(btn('下一步：选聚会形式'));
};
const finish = async () => {
  await click(btn('下一步'));
  await typeInto(document.getElementById('create-room-name') as HTMLInputElement, '周三晚祷告会');
  await click(btn('开启'));
};
const formatBtn = (label: string) => [...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent!.includes(label));
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
});

describe('台上设置的核对', () => {
  it('合法才收；不排麦时不带时长；乱的当没设', () => {
    expect(validStageSetup({ micMode: 'queue', seatCount: 6, speakSeconds: 300 })).toEqual({ micMode: 'queue', seatCount: 6, speakSeconds: 300 });
    expect(validStageSetup({ micMode: 'free', seatCount: 4, speakSeconds: 180 })).toEqual({ micMode: 'free', seatCount: 4, speakSeconds: null });
    for (const bad of [null, 'x', { micMode: 'loud', seatCount: 4, speakSeconds: null }, { micMode: 'free', seatCount: 9, speakSeconds: null },
      { micMode: 'free', seatCount: 0, speakSeconds: null }, { micMode: 'queue', seatCount: 4, speakSeconds: 7 }, { micMode: 'free', seatCount: '4' }]) {
      expect(validStageSetup(bad)).toBeNull();
    }
  });

  it('★ 房主第一次进房：有合法的高级设置就按它，否则按形式默认；换过主题、台上动过 → 不动', () => {
    const fresh = { revision: 1, config: { micMode: 'request' as const, seatCount: 8, speakSeconds: null } };
    const mine = { micMode: 'queue' as const, seatCount: 6, speakSeconds: 300 };
    expect(openingConfig('prayer', 'prayer.relay', fresh, mine)).toEqual(mine);
    expect(openingConfig('prayer', 'prayer.relay', fresh, { micMode: 'queue', seatCount: 99 })).toEqual({ micMode: 'queue', seatCount: 8, speakSeconds: 180 });
    expect(openingConfig('fellowship', 'prayer.relay', fresh, mine)).toBeNull();
    expect(openingConfig('prayer', 'prayer.relay', { ...fresh, revision: 2 }, mine)).toBeNull();
    expect(openingConfig('prayer', 'prayer.relay', { revision: 1, config: mine }, mine)).toBeNull();
  });
});

describe('开房第二步 · 高级设置', () => {
  it('★ 改麦位数、上麦方式、每人时长 → 草稿带上 stage', async () => {
    const onCreate = vi.fn();
    await render(<CreateRoomDialog onClose={() => {}} onCreate={onCreate} />);
    await toStep2();
    expect(document.getElementById('create-room-seats')).toBeNull();
    await click(btn('高级设置（可不改）'));
    expect(text()).toContain('现在：8 个麦位 · 申请麦');
    await choose('create-room-seats', '6');
    await click(inGroup('上麦方式', '排麦'));
    await click(inGroup('每人发言时长', '5 分钟'));
    expect(text()).toContain('现在：6 个麦位 · 排麦 · 每人 5 分钟');
    await finish();
    expect(onCreate.mock.calls[0]![0]).toMatchObject({ type: 'prayer', format: 'prayer.together', stage: { micMode: 'queue', seatCount: 6, speakSeconds: 300 } });
  });

  it('打开了但没改 / 改了又恢复默认 → 不带 stage', async () => {
    const onCreate = vi.fn();
    await render(<CreateRoomDialog onClose={() => {}} onCreate={onCreate} />);
    await toStep2();
    await click(btn('高级设置（可不改）'));
    await choose('create-room-seats', '3');
    await click(btn('恢复这种形式的默认'));
    expect(btn('恢复这种形式的默认')).toBeFalsy();
    await finish();
    expect(onCreate.mock.calls[0]![0]).not.toHaveProperty('stage');
  });

  it('改到不排麦：没有「每人时长」，时长不带；换形式回到那种形式的默认', async () => {
    const onCreate = vi.fn();
    await render(<CreateRoomDialog onClose={() => {}} onCreate={onCreate} />);
    await toStep2();
    await click(formatBtn('接力祷告'));
    await click(btn('高级设置（可不改）'));
    expect(inGroup('每人发言时长', '3 分钟')!.getAttribute('aria-pressed')).toBe('true');
    await click(inGroup('上麦方式', '自由麦'));
    expect(document.querySelector('[aria-label="每人发言时长"]')).toBeNull();
    expect(text()).toContain('现在：8 个麦位 · 自由麦');
    await click(formatBtn('安静祷告'));
    expect(text()).toContain('现在：4 个麦位 · 仅邀请');
    await click(inGroup('上麦方式', '自由麦'));
    await finish();
    expect(onCreate.mock.calls[0]![0].stage).toEqual({ micMode: 'free', seatCount: 4, speakSeconds: null });
  });
});
