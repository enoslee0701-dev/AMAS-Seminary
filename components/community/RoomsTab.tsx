import React from 'react';
import { ChevronRight, Lock, Plus } from 'lucide-react';
import type { Room } from '../VoiceRoom/types';

interface Props {
  rooms: Room[];
  onJoin: (room: Room) => void;
  onCreate: () => void;
  /** V-12 大厅「正在进行」（服务器数据），放在房间列表上面。 */
  liveNow?: React.ReactNode;
}

/** 房间列表。没有真实数据的东西（人数、排期、带领人）一律不写。 */
const RoomsTab: React.FC<Props> = ({ rooms, onJoin, onCreate, liveNow }) => (
  <div className="p-4 pb-28 animate-fade-in">
    {liveNow}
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
    <button
      type="button"
      onClick={onCreate}
      className="w-full mt-4 h-12 rounded-full border border-navy-900 text-navy-900 font-bold flex items-center justify-center gap-2 active:bg-blue-50"
    >
      <Plus size={18} aria-hidden="true" /> 创建房间
    </button>
  </div>
);

export default RoomsTab;
