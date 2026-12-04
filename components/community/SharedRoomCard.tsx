import React from 'react';
import { ChevronRight, Lock } from 'lucide-react';
import type { Room } from '../VoiceRoom/types';

/** 动态里附带的房间，点了就进房。房里有没有人、有没有声音，进去看到的才算数。 */
const SharedRoomCard: React.FC<{ room: Room; onJoin: (room: Room) => void }> = ({ room, onJoin }) => (
  <button
    type="button"
    onClick={() => onJoin(room)}
    className="w-full flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 mb-3 text-left active:bg-slate-100"
  >
    <room.icon size={22} className={`${room.color} shrink-0`} aria-hidden="true" />
    <span className="flex-1 min-w-0">
      <span className="block text-[15px] font-bold text-slate-900 truncate">
        {room.label}{room.locked && <Lock size={12} className="inline ml-1.5 text-slate-500" aria-label="有密码" />}
      </span>
      <span className="block text-xs text-slate-600 truncate mt-0.5">{room.desc}</span>
    </span>
    <span className="text-sm font-bold text-blue-900">进入</span>
    <ChevronRight size={16} className="text-slate-500" aria-hidden="true" />
  </button>
);

export default SharedRoomCard;
