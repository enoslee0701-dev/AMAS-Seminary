import { describe, it, expect, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import RoomGuideModal from '../../../components/VoiceRoom/modals/RoomGuideModal';
import { THEME_CONFIGS, SAFETY_GUIDE } from '../../../components/VoiceRoom/constants';
import type { RoomType } from '../../../components/VoiceRoom/types';

/**
 * 房间说明里要告诉人：遇到让自己不舒服的人，怎么屏蔽、怎么举报（App Store 1.2：用户得找得到这些功能）。
 * 每个主题都一样，写在说明末尾，不混进各主题自己的玩法里。
 */

let host: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove(); root = null; host = null; document.body.innerHTML = '';
  localStorage.clear();
});

const render = async (type: RoomType) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<RoomGuideModal type={type} onClose={() => {}} />); });
};

describe('房间说明 · 屏蔽与举报', () => {
  it('说明写清入口：点公屏发言或麦位 → 屏蔽此人 / 举报', () => {
    const all = SAFETY_GUIDE.join('');
    expect(all).toContain('屏蔽此人');
    expect(all).toContain('举报');
    expect(all).toContain('公屏');
    expect(all).toContain('麦位');
    expect(all).toContain('只影响你自己');
  });

  it('★ 每个主题的说明里都有这一段', async () => {
    for (const type of Object.keys(THEME_CONFIGS) as RoomType[]) {
      await render(type);
      const t = document.body.textContent || '';
      for (const line of SAFETY_GUIDE) expect(t, type).toContain(line);
      act(() => root!.unmount()); root = null;
      host?.remove(); host = null;
    }
  });
});
