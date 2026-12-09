import React from 'react';
import Dialog from '../../ui/Dialog';
import { THEME_CONFIGS } from '../constants';
import type { RoomType } from '../types';
import { creatableThemes } from '../themes/catalog';

const ThemeSwitcherModal: React.FC<{
  current: RoomType; onPick: (type: RoomType) => void; onClose: () => void;
}> = ({ current, onPick, onClose }) => (
  <Dialog title="切换房间主题" onClose={onClose} placement="sheet">
    <div className="grid grid-cols-2 gap-3">
      {/* 只能切到此刻能开的主题；当前主题总在列表里。 */}
      {[...new Set<RoomType>([...creatableThemes(), current])].map(type => {
        const config = THEME_CONFIGS[type];
        const active = type === current;
        return (
          <button
            key={type}
            type="button"
            aria-pressed={active}
            onClick={() => onPick(type)}
            className={`flex items-center gap-3 p-3.5 rounded-2xl border text-left ${active ? 'border-blue-700 bg-blue-50' : 'border-slate-200'}`}
          >
            <config.icon size={20} className={config.color} aria-hidden="true" />
            <span className="text-sm font-bold text-slate-900">{config.label}</span>
          </button>
        );
      })}
    </div>
  </Dialog>
);

export default ThemeSwitcherModal;
