import { describe, it, expect, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../../i18n';
import { setScopedIdentity } from '../../../services/scopedLocalStore';

/**
 * OPEN_ISSUES #5：读经 / 赞美 / 讲道 / 交通四间房，同一份 presence 画了两遍 ——
 * 顶栏药丸（≤3 头像 + 在线数）与下方「N 人在线」成员卡。
 *
 * 照祷告室先例收成一处：留成员卡，去掉顶栏药丸。
 * 药丸原本也是打开「房间成员」名单的唯一入口，所以入口必须先挪到成员卡上，
 * 否则这四间房就再也打不开名单了。
 */

vi.mock('../../../services/scriptureService', () => ({ loadScripture: async () => ['假经文'] }));
vi.mock('../../../services/geminiService', () => ({ generateTheologicalResponse: () => Promise.resolve('') }));
vi.mock('../../../services/roomService', () => ({
  registerRoom: () => Promise.resolve({ ok: false }),
  isBackendConfigured: () => false,
}));
vi.mock('../../../services/roomPresenceService', () => ({
  isRoomBackendConfigured: () => false,
  joinRoom: () => Promise.resolve({ ok: false }),
  leaveRoom: () => Promise.resolve({ ok: false }),
  fetchPresence: () => Promise.resolve({ ok: false }),
  sendHeartbeat: () => Promise.resolve({ ok: false }),
  clearPresence: () => {},
  HEARTBEAT_MS: 1_000_000,
  PRESENCE_POLL_MS: 1_000_000,
}));
vi.mock('../../../services/roomReadingService', () => ({
  isReadingBackendConfigured: () => false,
  fetchReadingPosition: async () => ({ ok: false, code: 'NETWORK' }),
  publishReadingPosition: async () => ({ ok: false, code: 'NETWORK' }),
  formatLocation: () => '',
  READING_POLL_MS: 1_000_000,
}));

import { VoiceRoomOverlay } from '../../../components/VoiceRoom/VoiceRoomOverlay';

let host: HTMLDivElement | null = null;
let root: Root | null = null;

const settle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
};

const mount = async (type: string) => {
  setScopedIdentity('u-1');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <VoiceRoomOverlay
        activeVoiceRoom={{ id: `${type}_room`, type, label: '房间', name: '房间', hostId: 'system', members: 0 } as never}
        isRoomMinimized={false}
        setIsRoomMinimized={() => {}}
        setActiveVoiceRoom={() => {}}
        isMicOn={false}
        setIsMicOn={() => {}}
        showToast={() => {}}
        contacts={[]}
        conversations={[]}
        initialChats={[]}
        onUpdateRoom={() => {}}
        onShareToFeed={() => {}}
        onEndRoom={() => {}}
        currentUserId="u-1"
      />,
    );
  });
  await settle();
};

afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null; host = null;
});

const listOpen = () => [...document.querySelectorAll('h3')].some(h => h.textContent === '房间成员');
const viewAll = () => [...document.querySelectorAll('button[aria-label="查看全部房间成员"]')];

describe.each(['bible', 'praise', 'preaching', 'fellowship'])('%s 房：成员只显示一处', (type) => {
  it('顶栏不再有成员药丸', async () => {
    await mount(type);
    const header = document.querySelector('.pt-safe-top');
    expect(header).not.toBeNull();
    // 药丸的特征：顶栏里一个点开名单的按钮（含头像 / 在线数）。现在顶栏只剩最小化与设置。
    const headerButtons = [...header!.querySelectorAll('button')].map(b => b.getAttribute('aria-label'));
    expect(headerButtons.every(l => l !== null)).toBe(true);
    expect(headerButtons).toHaveLength(2);
  });

  it('成员卡上有唯一的「查看全部」入口，点开就是房间成员名单', async () => {
    await mount(type);
    expect(viewAll()).toHaveLength(1);
    expect(listOpen()).toBe(false);
    await act(async () => { viewAll()[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await settle();
    expect(listOpen()).toBe(true);
  });
});

describe('P1-3 分享墙只在交通室', () => {
  it.each(['bible', 'praise', 'preaching', 'fellowship'])('%s 房', async (type) => {
    await mount(type);
    const walls = document.querySelectorAll('section[aria-label="分享墙"]');
    expect(walls.length).toBe(type === 'fellowship' ? 1 : 0);
  });

  it('交通室指南不再说「还没有专属功能」', async () => {
    await mount('fellowship');
    expect(document.body.textContent).not.toContain('还没有专属功能');
  });
});

describe('#41 讲道室指南不承诺没有入口的录音', () => {
  it('界面上没有录音入口时，指南里不提录音', async () => {
    await mount('preaching');
    const recordEntry = [...document.querySelectorAll('button')]
      .some(b => /录音/.test(`${b.textContent ?? ''}${b.getAttribute('aria-label') ?? ''}`));
    expect(recordEntry).toBe(false);
    expect(document.body.textContent).not.toContain('录音');
  });
});
