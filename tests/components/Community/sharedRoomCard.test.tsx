import { describe, it, expect } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fromSharedRoom, toSharedRoom } from '../../../components/VoiceRoom/sharedRoom';
import { THEME_CONFIGS } from '../../../components/VoiceRoom/constants';
import SharedRoomCard from '../../../components/community/SharedRoomCard';
import type { Room } from '../../../components/VoiceRoom/types';

const room: Room = {
  id: 'custom-1', type: 'praise', label: '周五诗歌', desc: '', action: 'voice',
  icon: THEME_CONFIGS.praise.icon, color: '', bg: '', isCustom: true, hostId: 'me', password: '1234',
};

describe('随动态发出去的房间', () => {
  it('★ 不带密码，也不带房主身份', () => {
    const wire = JSON.stringify(toSharedRoom(room));
    expect(wire).not.toContain('1234');
    expect(fromSharedRoom(JSON.parse(wire))).toMatchObject({ id: 'custom-1', label: '周五诗歌', locked: true, hostId: 'other' });
  });

  it('★ 从服务器拿回来照样画得出图标（组件序列化之后就没法渲染了）', async () => {
    const back = fromSharedRoom(JSON.parse(JSON.stringify(toSharedRoom(room))))!;
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => { root.render(<SharedRoomCard room={back} onJoin={() => {}} />); });
    expect(host.querySelector('svg')).not.toBeNull();
    expect(host.textContent).toContain('周五诗歌');
    await act(async () => { root.unmount(); });
  });

  it('读不懂的数据不画卡片，也不崩', () => {
    for (const bad of [null, undefined, 1, 'x', {}, { id: 'a' }, { id: 'a', type: '不存在' }]) expect(fromSharedRoom(bad)).toBeNull();
  });
});
