import React, { useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { initialAvatar } from '../../../services/imageFallback';
import type { RoomPresenceEntry } from '../../../services/roomPresenceService';

export interface RoomMember { id: string; name: string; avatar: string; role: string }

interface Props {
  members: RoomPresenceEntry[];
  meId?: string;
  onClose: () => void;
  onPick: (member: RoomMember) => void;
}

/** 房间成员。每一行都对应服务器 room_presence 的一条真实记录。 */
const RoomMembersModal: React.FC<Props> = ({ members, meId, onClose, onPick }) => {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = members.filter(m => !needle || m.name.toLowerCase().includes(needle));

  return (
    <Dialog title="房间成员" onClose={onClose} placement="sheet">
      {members.length > 8 && (
        <label className="flex items-center gap-2 h-11 px-3.5 mb-3 rounded-xl bg-slate-100 text-slate-500">
          <Search size={16} aria-hidden="true" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="按姓名查找"
            aria-label="按姓名查找成员"
            className="flex-1 min-w-0 bg-transparent outline-none text-sm text-slate-900"
          />
        </label>
      )}
      <ul>
        {shown.map(m => {
          const avatar = m.avatar || initialAvatar(m.userId, m.name);
          return (
            <li key={m.userId} className="border-b border-slate-100 last:border-0">
              <button
                type="button"
                onClick={() => onPick({ id: m.userId, name: m.name, avatar, role: m.role === 'host' ? '房主' : '' })}
                className="w-full flex items-center gap-3 py-2.5 min-h-[56px] text-left"
              >
                <img src={avatar} alt="" className="w-10 h-10 rounded-squircle object-cover bg-slate-100" />
                <span className="flex-1 min-w-0 truncate text-[16px] font-medium text-slate-900">
                  <bdi dir="auto">{m.name}</bdi>{m.userId === meId ? '（我）' : ''}
                </span>
                {m.role === 'host' && <span className="text-xs text-amber-700">房主</span>}
                <ChevronRight size={16} className="text-slate-400" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && (
        <p className="py-10 text-center text-sm text-slate-500">
          {members.length ? '没有找到这个姓名' : '暂时没有成员信息'}
        </p>
      )}
    </Dialog>
  );
};

export default RoomMembersModal;
