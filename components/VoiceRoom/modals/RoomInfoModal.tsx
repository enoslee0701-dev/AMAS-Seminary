import React from 'react';
import { Bot, ChevronRight, HelpCircle, Lock, LogOut, Palette, Share2 } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import type { Room } from '../types';

interface Props {
  room: Room;
  isHost: boolean;
  onClose: () => void;
  onGuide: () => void;
  /** 不传 = 这间房不能分享到校友圈（宣教分享房安全模式）。 */
  onShare?: () => void;
  onTheme: () => void;
  onPassword: () => void;
  /** 只有开放了 AI 语音牧师才传。 */
  onPastor?: () => void;
  onExit: () => void;
}

const Row: React.FC<{ icon: React.ElementType; label: string; onClick: () => void }> = ({ icon: Icon, label, onClick }) => (
  <button type="button" onClick={onClick} className="w-full flex items-center gap-3 min-h-[52px] border-b border-slate-100 last:border-0 text-left text-[16px] text-slate-900">
    <Icon size={18} className="text-slate-500" aria-hidden="true" />
    <span className="flex-1">{label}</span>
    <ChevronRight size={16} className="text-slate-400" aria-hidden="true" />
  </button>
);

const RoomInfoModal: React.FC<Props> = ({
  room, isHost, onClose, onGuide, onShare, onTheme, onPassword, onPastor, onExit,
}) => (
    <Dialog
      title={room.label}
      onClose={onClose}
      placement="sheet"
      footer={(
        <button type="button" onClick={onExit} className="w-full h-12 rounded-xl bg-rose-50 text-rose-700 font-bold flex items-center justify-center gap-2">
          <LogOut size={18} aria-hidden="true" /> {isHost ? '结束房间' : '离开房间'}
        </button>
      )}
    >
      <div>
        <Row icon={HelpCircle} label="房间指南" onClick={onGuide} />
        {onShare && <Row icon={Share2} label="分享到校友圈" onClick={onShare} />}
        {isHost && <Row icon={Palette} label="切换主题" onClick={onTheme} />}
        {isHost && <Row icon={Lock} label="房间密码" onClick={onPassword} />}
        {onPastor && <Row icon={Bot} label="AI 语音陪伴" onClick={onPastor} />}
      </div>
    </Dialog>
);

export default RoomInfoModal;
