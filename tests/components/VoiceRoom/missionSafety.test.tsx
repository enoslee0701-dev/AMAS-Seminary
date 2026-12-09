import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 语音房 2.0 · 宣教分享房安全模式（V-11b）。设计文档 §5.9。
 *
 *   开房必须设 6 位数字密码；密码先登记到服务器、服务器确认「有密码」才开——登记不上就不开（不回落成本机密码）。
 *   切成宣教分享：没有 6 位密码先设；有了也要服务器确认才切。切成别的主题不拦。
 *   不能取消密码；不能分享到校友圈；聊天里快捷开房不列这个主题。
 *   代祷墙：默认匿名，始终提醒不写真实地名、人名。
 *   顶部说明：「挡不住另一台设备录音」始终显示。
 */

const svc = vi.hoisted(() => ({
  fetchPrayerRoom: vi.fn(async (..._a: unknown[]) => ({ serverTime: Date.now(), topics: [], shares: [], presence: [], isManager: false, isHost: false })),
  postPrayerShare: vi.fn(async (..._a: unknown[]) => ({ ok: true, data: { ok: true } })),
}));
vi.mock('../../../services/prayerRoomService', async () => {
  const actual = await vi.importActual<typeof import('../../../services/prayerRoomService')>('../../../services/prayerRoomService');
  return {
    ...actual,
    isPrayerBackendConfigured: () => true,
    fetchPrayerRoom: (...a: unknown[]) => svc.fetchPrayerRoom(...a),
    postPrayerShare: (...a: unknown[]) => svc.postPrayerShare(...a),
  };
});

import {
  SAFETY_LIMIT, needsSafetyMode, registerSafetyRoom, safetySwitchGate, validSafetyPassword,
} from '../../../components/VoiceRoom/formats/missionSafety';
import MissionSafetyBanner from '../../../components/VoiceRoom/formats/MissionSafetyBanner';
import { CreateRoomDialog } from '../../../components/community/CommunityDialogs';
import PasswordSettingsModal from '../../../components/VoiceRoom/modals/PasswordSettingsModal';
import RoomInfoModal from '../../../components/VoiceRoom/modals/RoomInfoModal';
import FellowshipShareWall from '../../../components/VoiceRoom/FellowshipShareWall';
import { creatableThemes, readyFormats } from '../../../components/VoiceRoom/themes/catalog';
import { THEME_CONFIGS } from '../../../components/VoiceRoom/constants';
import type { Room } from '../../../components/VoiceRoom/types';

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const render = async (el: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const text = () => document.body.textContent || '';
const btn = (label: string) => [...document.body.querySelectorAll('button')]
  .find(b => (b.textContent || '').trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => {
  if (!el) throw new Error(`找不到按钮；页面：${text()}`);
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
};
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
});

describe('规则', () => {
  it('只有宣教分享走安全模式', () => {
    expect(needsSafetyMode('mission')).toBe(true);
    for (const t of ['prayer', 'praise', 'bible', 'study', 'preaching', 'fellowship', 'devotion', 'classroom'] as const) {
      expect(needsSafetyMode(t), t).toBe(false);
    }
    expect(needsSafetyMode(undefined)).toBe(false);
  });

  it('密码必须正好 6 位数字', () => {
    expect(validSafetyPassword('123456')).toBe(true);
    for (const p of ['12345', '1234567', '1234', 'abcdef', '12345a', ' 123456', '', undefined, null]) {
      expect(validSafetyPassword(p as string), String(p)).toBe(false);
    }
  });
});

describe('★ 登记到服务器：登记不上就不开', () => {
  const ok = vi.fn(async () => ({ ok: true as const, hasPassword: true }));
  beforeEach(() => ok.mockClear());

  it('服务器确认有密码 → 成功，并把房间号和密码交给服务器', async () => {
    expect(await registerSafetyRoom('custom-1', '123456', { backend: true, register: ok })).toBeNull();
    expect(ok).toHaveBeenCalledWith({ roomId: 'custom-1', password: '123456' });
  });

  it('密码不对、没配服务器：不发请求，直接说原因', async () => {
    expect(await registerSafetyRoom('r', '1234', { backend: true, register: ok })).toContain('6 位数字密码');
    expect(await registerSafetyRoom('r', '123456', { backend: false, register: ok })).toContain('要连上服务器');
    expect(ok).not.toHaveBeenCalled();
  });

  it('服务器没回 / 回了但说没有密码：都算失败', async () => {
    expect(await registerSafetyRoom('r', '123456', { backend: true, register: async () => null })).toContain('没能把密码登记到服务器');
    expect(await registerSafetyRoom('r', '123456', { backend: true, register: async () => ({ ok: true as const, hasPassword: false }) }))
      .toContain('没能把密码登记到服务器');
  });
});

describe('切主题的关卡', () => {
  const reg = vi.fn(async () => ({ ok: true as const, hasPassword: true }));
  beforeEach(() => reg.mockClear());
  const deps = { backend: true, register: reg };

  it('切成别的主题、或本来就是宣教分享：不拦，也不发请求', async () => {
    expect(await safetySwitchGate('r', 'prayer', 'mission', undefined, deps)).toEqual({ kind: 'ok' });
    expect(await safetySwitchGate('r', 'mission', 'mission', undefined, deps)).toEqual({ kind: 'ok' });
    expect(reg).not.toHaveBeenCalled();
  });

  it('★ 切成宣教分享：没有 6 位密码（没有，或只是普通房间的 4 位）→ 先设密码', async () => {
    expect(await safetySwitchGate('r', 'mission', 'fellowship', undefined, deps)).toEqual({ kind: 'need-password' });
    expect(await safetySwitchGate('r', 'mission', 'fellowship', '1234', deps)).toEqual({ kind: 'need-password' });
    expect(reg).not.toHaveBeenCalled();
  });

  it('有 6 位密码：服务器确认才切；登记不上就不切', async () => {
    expect(await safetySwitchGate('r', 'mission', 'fellowship', '123456', deps)).toEqual({ kind: 'ok' });
    expect(reg).toHaveBeenCalledWith({ roomId: 'r', password: '123456' });
    const blocked = await safetySwitchGate('r', 'mission', 'fellowship', '123456', { backend: true, register: async () => null });
    expect(blocked.kind).toBe('blocked');
    expect((blocked as { message: string }).message).toContain('没有切成宣教分享');
  });
});

describe('开房弹窗', () => {
  // V-12 起开房改为三步（选主题 → 选聚会形式 → 填资料），onCreate 收一份 RoomDraft；密码栏在第三步。
  it('★ 选宣教分享：第三步出现 6 位密码（必填）与安全说明；不满 6 位不能开；只收数字；不在大厅显示', async () => {
    const onCreate = vi.fn();
    await render(<CreateRoomDialog onClose={() => {}} onCreate={onCreate} />);
    await click(btn(THEME_CONFIGS.mission.label));
    await click(btn('下一步：选聚会形式'));
    await click(btn('下一步'));
    await typeInto(document.getElementById('create-room-name') as HTMLInputElement, '某地禾场');
    const pw = document.getElementById('create-room-password') as HTMLInputElement;
    expect(pw).not.toBeNull();
    expect(text()).toContain(SAFETY_LIMIT);
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    await typeInto(pw, '12ab3');
    expect(pw.value).toBe('123');
    expect(btn('开启')!.disabled).toBe(true);
    await typeInto(pw, '1234567');
    expect(pw.value).toBe('123456');
    expect(btn('开启')!.disabled).toBe(false);
    await click(btn('开启'));
    expect(onCreate).toHaveBeenCalledWith({ name: '某地禾场', type: 'mission', format: 'mission.field', listed: false, password: '123456' });
  });

  it('其它主题：没有密码这一栏，也不带密码', async () => {
    const onCreate = vi.fn();
    await render(<CreateRoomDialog onClose={() => {}} onCreate={onCreate} />);
    await click(btn('下一步：选聚会形式'));
    await click(btn('下一步'));
    expect(document.getElementById('create-room-password')).toBeNull();
    await typeInto(document.getElementById('create-room-name') as HTMLInputElement, '周三团契');
    await click(btn('开启'));
    expect(onCreate.mock.calls[0]![0]).not.toHaveProperty('password');
    expect(onCreate.mock.calls[0]![0]).toMatchObject({ name: '周三团契', type: 'fellowship' });
  });
});

describe('房间密码：宣教分享房不能取消', () => {
  const input = () => document.querySelector('input') as HTMLInputElement;
  const save = () => btn('保存设置')!;

  it('★ 留空不能存；不满 6 位不能存；6 位才能存', async () => {
    const onSave = vi.fn();
    await render(<PasswordSettingsModal onClose={() => {}} onSave={onSave} initialPassword="123456" length={6} required />);
    expect(text()).toContain('不能取消');
    await typeInto(input(), '');
    expect(save().disabled).toBe(true);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    await typeInto(input(), '1234');
    expect(save().disabled).toBe(true);
    await typeInto(input(), '654321');
    await click(save());
    expect(onSave).toHaveBeenCalledWith('654321');
  });

  it('普通房间不变：4 位，留空 = 取消密码', async () => {
    const onSave = vi.fn();
    await render(<PasswordSettingsModal onClose={() => {}} onSave={onSave} initialPassword="1234" />);
    await typeInto(input(), '');
    expect(text()).toContain('留空并保存 = 取消密码');
    await click(save());
    expect(onSave).toHaveBeenCalledWith('');
  });
});

describe('不能分享到校友圈', () => {
  const room = { id: 'r', type: 'mission', label: '禾场分享' } as Room;
  it('房间菜单：不传分享 = 没有「分享到校友圈」', async () => {
    const noop = () => {};
    await render(<RoomInfoModal room={room} isHost onClose={noop} onGuide={noop} onTheme={noop} onPassword={noop} onExit={noop} />);
    expect(btn('分享到校友圈')).toBeFalsy();
    act(() => root!.unmount()); root = null;
    await render(<RoomInfoModal room={room} isHost onClose={noop} onGuide={noop} onShare={noop} onTheme={noop} onPassword={noop} onExit={noop} />);
    expect(btn('分享到校友圈')).toBeTruthy();
  });
});

describe('代祷墙', () => {
  it('★ 标题是代祷墙；始终提醒不写真实地名人名；默认匿名，发完仍是匿名', async () => {
    svc.postPrayerShare.mockClear();
    await render(<FellowshipShareWall roomId="m" ready showToast={() => {}} variant="mission" />);
    expect(document.querySelector('section')!.getAttribute('aria-label')).toBe('代祷墙');
    expect(text()).toContain('不要写真实地名、人名');
    const ta = document.querySelector('textarea')!;
    expect(ta.getAttribute('aria-describedby')).toBe('mission-wall-warning');
    const anon = btn('匿名发布')!;
    expect(anon.getAttribute('aria-pressed')).toBe('true');
    await typeInto(ta, '为某地的同工代祷');
    await click(btn('发布'));
    expect(svc.postPrayerShare.mock.calls[0]!.slice(0, 3)).toEqual(['m', '为某地的同工代祷', true]);
    expect(btn('匿名发布')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('团契分享墙不变：叫分享墙，默认不匿名，没有地名提醒', async () => {
    await render(<FellowshipShareWall roomId="f" ready showToast={() => {}} />);
    expect(document.querySelector('section')!.getAttribute('aria-label')).toBe('分享墙');
    expect(btn('匿名发布')!.getAttribute('aria-pressed')).toBe('false');
    expect(text()).not.toContain('不要写真实地名');
  });
});

describe('顶部安全说明', () => {
  it('★「挡不住另一台设备录音」始终显示；做了哪些事可以展开看', async () => {
    await render(<MissionSafetyBanner />);
    expect(text()).toContain('挡不住有人用另一台设备录音');
    expect(document.getElementById('mission-safety-rules')).toBeNull();
    await click(btn('本房做了什么'));
    expect(btn('收起')!.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelectorAll('#mission-safety-rules li').length).toBe(4);
    expect(text()).toContain('不能分享到校友圈');
  });
});

describe('目录', () => {
  it('宣教分享两种形式已接通，可以开房', () => {
    expect(readyFormats('mission').map(f => f.label)).toEqual(['禾场分享', '宣教代祷']);
    expect(creatableThemes()).toContain('mission');
  });
});
