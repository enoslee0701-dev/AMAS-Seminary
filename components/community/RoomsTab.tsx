import React, { useState } from 'react';
import { ChevronRight, Lock, Plus } from 'lucide-react';
import { THEME_CONFIGS } from '../VoiceRoom/constants';
import { THEME_ORDER } from '../VoiceRoom/themes/catalog';
import type { Room, RoomType } from '../VoiceRoom/types';

/**
 * 大厅（「房间」分页，设计文档 §6.1）。
 *
 *   [全部][祷告室][赞美室]…  按主题筛选：「正在进行」、我建的、公共房间一起筛
 *   ● 正在进行                服务器数据（LiveNowSection），按主题向服务器要
 *   ● 我建的                  本机记得的、我开的房间
 *   ● 公共房间（随时可进）      内置的几间
 *
 * 宣教分享不出现在筛选里：它从不列在「正在进行」，也没有公共房间（安全模式，§5.9）；
 * 自己开的宣教分享房在「全部」下的「我建的」里照常看得到。
 * 没有真实数据的东西（人数、排期、带领人）一律不写。
 */

/** 筛选条里的主题（§4.5 总表顺序，去掉宣教分享）。 */
export const LOBBY_THEMES: RoomType[] = THEME_ORDER.filter(t => t !== 'mission');

interface Props {
  rooms: Room[];
  onJoin: (room: Room) => void;
  onCreate: () => void;
  /** V-12 大厅「正在进行」（服务器数据），放在房间列表上面；按当前筛选的主题画。 */
  liveNow?: (theme: RoomType | null) => React.ReactNode;
}

const RoomList: React.FC<{ title: string; rooms: Room[]; onJoin: (room: Room) => void }> = ({ title, rooms, onJoin }) => (
  <section aria-label={title} className="mb-4">
    <h2 className="mb-2 px-1 text-[16px] font-bold text-slate-900">{title}</h2>
    <ul className="rounded-2xl bg-white border border-slate-100 overflow-hidden">
      {rooms.map(room => (
        /* 整行可点；里面是真的 button，键盘和读屏都进得来。 */
        <li key={room.id} className="border-b border-slate-100 last:border-0">
          <div className="cursor-pointer" role="presentation" onClick={() => onJoin(room)}>
            <button type="button" className="w-full flex items-center gap-4 px-4 py-4 text-left active:bg-slate-50">
              <room.icon size={24} className={`${room.color} shrink-0`} aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5 text-[16px] font-bold text-slate-900">
                  <span className="truncate">{room.label}</span>
                  {room.password && <Lock size={13} className="text-slate-500 shrink-0" aria-label="有密码" />}
                </span>
                <span className="block text-sm text-slate-600 mt-0.5">
                  {room.hostId === 'me' ? '你创建的房间' : room.desc}
                </span>
              </span>
              <ChevronRight size={18} className="text-slate-500 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </li>
      ))}
    </ul>
  </section>
);

const RoomsTab: React.FC<Props> = ({ rooms, onJoin, onCreate, liveNow }) => {
  const [theme, setTheme] = useState<RoomType | null>(null);
  const shown = theme ? rooms.filter(r => r.type === theme) : rooms;
  const mine = shown.filter(r => r.isCustom && r.hostId === 'me');
  const open = shown.filter(r => !(r.isCustom && r.hostId === 'me'));
  const chip = (on: boolean) => (on
    ? 'min-h-[44px] px-4 rounded-full text-sm font-bold shrink-0 bg-navy-900 text-white'
    : 'min-h-[44px] px-4 rounded-full text-sm font-bold shrink-0 bg-white border border-slate-200 text-slate-700');

  return (
    <div className="p-4 pb-28 animate-fade-in">
      <div role="group" aria-label="按主题筛选房间" className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-3">
        <button type="button" aria-pressed={theme === null} className={chip(theme === null)} onClick={() => setTheme(null)}>全部</button>
        {LOBBY_THEMES.map(t => (
          <button key={t} type="button" aria-pressed={theme === t} className={chip(theme === t)} onClick={() => setTheme(t)}>
            {THEME_CONFIGS[t].label}
          </button>
        ))}
      </div>
      {liveNow?.(theme)}
      {mine.length > 0 && <RoomList title="我建的" rooms={mine} onJoin={onJoin} />}
      {open.length > 0 && <RoomList title="公共房间（随时可进）" rooms={open} onJoin={onJoin} />}
      {theme && !mine.length && !open.length && (
        <p className="px-1 mb-4 text-sm text-slate-600">{THEME_CONFIGS[theme].label}还没有公共房间，可以自己开一间。</p>
      )}
      <button
        type="button"
        onClick={onCreate}
        className="w-full mt-4 h-12 rounded-full border border-navy-900 text-navy-900 font-bold flex items-center justify-center gap-2 active:bg-blue-50"
      >
        <Plus size={18} aria-hidden="true" /> 创建房间
      </button>
    </div>
  );
};

export default RoomsTab;
