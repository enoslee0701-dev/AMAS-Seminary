import React, { useState } from 'react';
import { Check, Copy, Share2, X } from 'lucide-react';
import Dialog, { useDialogBehavior } from '../ui/Dialog';
import { press } from '../ui/press';
import { features } from '../../services/features';
import { initialAvatar } from '../../services/imageFallback';
import { THEME_CONFIGS, type RoomType } from '../VoiceRoom';
import { creatableThemes } from '../VoiceRoom/themes/catalog';
import { SAFETY_LIMIT, SAFETY_PASSWORD_LENGTH, needsSafetyMode, validSafetyPassword } from '../VoiceRoom/formats/missionSafety';
import type { CommunityPost, Conversation, Liker } from './data';

/** 校友圈里的小弹窗。外壳统一用 components/ui/Dialog。 */

const PRIMARY = 'w-full min-h-[48px] rounded-xl bg-navy-900 text-white font-bold text-[16px] disabled:bg-slate-200 disabled:text-slate-600';
const SECONDARY = 'w-full min-h-[48px] rounded-xl bg-slate-100 text-slate-800 font-bold text-[16px]';

export const SharePostDialog: React.FC<{
  post: CommunityPost;
  onClose: () => void;
  conversations: Conversation[];
  onShare: (target: 'copy' | 'chat', selectedIds?: string[]) => void;
}> = ({ post, onClose, conversations, onShare }) => {
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (id: string) => setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const systemShare = () => {
    if (!navigator.share) { onShare('copy'); return; }
    navigator.share({
      title: `AMAS 校友圈 - ${post.userName}的动态`,
      text: `${post.userName}：${post.content}`,
    }).catch(() => {});                    // 用户自己取消分享，不算出错
  };

  return (
    <Dialog title="分享给..." placement="sheet" onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        {/* 单条帖子没有自己的网址，所以是「复制内容」，不是「复制链接」。 */}
        <button type="button" onClick={() => onShare('copy')} className={`${SECONDARY} flex items-center justify-center gap-2`}>
          <Copy size={18} aria-hidden="true" />复制内容
        </button>
        <button type="button" onClick={systemShare} className={`${SECONDARY} flex items-center justify-center gap-2`}>
          <Share2 size={18} aria-hidden="true" />系统分享
        </button>
      </div>

      {features.chat && (
        <div className="mt-5">
          <h4 className="text-[14px] font-bold text-slate-700 mb-2">放进我的会话</h4>
          <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-2xl">
            {conversations.map(conv => {
              const on = selected.includes(conv.id);
              return (
                <div
                  key={conv.id}
                  {...press(() => toggle(conv.id))}
                  aria-pressed={on}
                  className={`flex items-center gap-3 min-h-[52px] px-3 cursor-pointer border-b border-slate-100 last:border-0 ${on ? 'bg-blue-50' : ''}`}
                >
                  <span className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${on ? 'bg-navy-900 border-navy-900' : 'border-slate-400'}`}>
                    {on && <Check size={12} className="text-white" strokeWidth={3} aria-hidden="true" />}
                  </span>
                  <img src={conv.userAvatar} alt="" className="w-9 h-9 rounded-squircle object-cover" />
                  <span className="text-[16px] text-slate-900">{conv.userName}</span>
                </div>
              );
            })}
          </div>
          {/* 会话没有传输层：只是往本机的会话记录里放一条，所以不叫「发送」。 */}
          <button
            type="button"
            onClick={() => onShare('chat', selected)}
            disabled={selected.length === 0}
            aria-describedby="share-chat-scope"
            className={`${PRIMARY} mt-4`}
          >
            放入会话{selected.length > 0 ? ` (${selected.length})` : ''}
          </button>
          <p id="share-chat-scope" className="text-[14px] text-slate-600 leading-relaxed mt-2">
            只会保存在这台设备的会话记录里，不会发送给对方。
          </p>
        </div>
      )}
    </Dialog>
  );
};

export const LikersDialog: React.FC<{ likers: Liker[]; onClose: () => void }> = ({ likers, onClose }) => (
  <Dialog title={`点赞 ${likers.length}`} onClose={onClose}>
    {likers.length === 0
      ? <p className="py-6 text-center text-[16px] text-slate-600">还没有人点赞。</p>
      : (
        <ul className="divide-y divide-slate-100">
          {likers.map(u => (
            <li key={u.id} className="flex items-center gap-3 py-3">
              <img src={u.avatar || initialAvatar(u.id, u.name)} alt="" className="w-10 h-10 rounded-squircle object-cover" />
              <span className="text-[16px] text-slate-900">{u.name}</span>
            </li>
          ))}
        </ul>
      )}
  </Dialog>
);

/** 看大图。点任意处、Esc 或返回键关闭。 */
export const ImageViewer: React.FC<{ src: string; onClose: () => void }> = ({ src, onClose }) => {
  const ref = useDialogBehavior(onClose);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="查看图片" tabIndex={-1} onClick={onClose} className="fixed inset-0 z-[10050] bg-black flex items-center justify-center p-2 outline-none animate-fade-in">
      <button type="button" aria-label="关闭" onClick={onClose} className="absolute right-3 w-11 h-11 rounded-full bg-black/60 text-white flex items-center justify-center" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
        <X size={22} aria-hidden="true" />
      </button>
      <img src={src} alt="动态里的图片" className="max-w-full max-h-full object-contain" />
    </div>
  );
};

/* 没有「私密房间」开关：进房校验在断网时会回落到本机比对，
   不能对外宣称私密。房主建好房后可以在房间设置里设密码。 */
export const CreateRoomDialog: React.FC<{
  onClose: () => void;
  /** 宣教分享（安全模式）一定带 6 位数字密码；其它主题不带。 */
  onCreate: (name: string, type: RoomType, password?: string) => void;
}> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [type, setType] = useState<RoomType>('fellowship');
  const [password, setPassword] = useState('');
  const safety = needsSafetyMode(type);
  const ok = Boolean(name.trim()) && (!safety || validSafetyPassword(password));
  return (
    <Dialog
      title="开启新房间"
      onClose={onClose}
      footer={<button type="submit" form="create-room" disabled={!ok} className={PRIMARY}>开启</button>}
    >
      <form id="create-room" onSubmit={e => { e.preventDefault(); if (ok) onCreate(name.trim(), type, safety ? password : undefined); }}>
        <label htmlFor="create-room-name" className="block text-[14px] font-bold text-slate-700 mb-2">房间名称</label>
        <input
          id="create-room-name"
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={40}
          autoFocus
          placeholder="例如：周三晚祷"
          className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 text-base text-slate-900 placeholder-slate-500"
        />
        <fieldset className="mt-5">
          <legend className="text-[14px] font-bold text-slate-700 mb-2">房间主题</legend>
          <div className="grid grid-cols-2 gap-2">
            {/* 只列此刻能开的主题（至少一种聚会形式已接通，themes/catalog.ts）。 */}
            {creatableThemes().map(t => {
              const cfg = THEME_CONFIGS[t];
              const on = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setType(t)}
                  className={`min-h-[48px] px-3 rounded-xl border flex items-center gap-2 text-[16px] text-left ${on ? 'border-navy-900 bg-blue-50 font-bold text-navy-900' : 'border-slate-300 text-slate-800'}`}
                >
                  <cfg.icon size={18} aria-hidden="true" className="shrink-0" />{cfg.label}
                </button>
              );
            })}
          </div>
        </fieldset>
        {/* V-11b 宣教分享 = 安全模式：必须设密码；密码先登记到服务器才开房（CommunityView.handleCreateRoom）。 */}
        {safety && (
          <div className="mt-5 rounded-xl bg-cyan-50 border border-cyan-200 p-4">
            <label htmlFor="create-room-password" className="block text-[14px] font-bold text-slate-700 mb-2">
              房间密码（{SAFETY_PASSWORD_LENGTH} 位数字，必填）
            </label>
            <input
              id="create-room-password"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={password}
              onChange={e => setPassword(e.target.value.replace(/[^0-9]/g, '').slice(0, SAFETY_PASSWORD_LENGTH))}
              maxLength={SAFETY_PASSWORD_LENGTH}
              aria-describedby="create-room-safety"
              className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 tracking-widest"
            />
            <p id="create-room-safety" className="mt-2 text-[14px] text-slate-700 leading-relaxed">
              宣教分享房是安全模式：进房要密码，由服务器核对；不能分享到校友圈，也不能取消密码。{SAFETY_LIMIT}
            </p>
          </div>
        )}
      </form>
    </Dialog>
  );
};

/* 加入官方群组不会发出任何请求，只在本机记一笔。 */
export const JoinGroupDialog: React.FC<{ groupName: string; onClose: () => void; onConfirm: () => void }> = ({ groupName, onClose, onConfirm }) => (
  <Dialog title={`加入「${groupName}」`} onClose={onClose}>
    <p className="text-[16px] text-slate-700 leading-relaxed mb-5">
      这一步只是在这台设备上做个记号，方便你自己找到它。不会有人收到加入请求，群里也不会知道。
    </p>
    <div className="grid grid-cols-2 gap-3">
      <button type="button" onClick={onClose} className={SECONDARY}>取消</button>
      <button type="button" onClick={onConfirm} className={PRIMARY}>加入</button>
    </div>
  </Dialog>
);

export const RoomPasswordDialog: React.FC<{
  roomName: string;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}> = ({ roomName, value, error, onChange, onClose, onConfirm }) => (
  <Dialog title="输入房间密码" onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); onConfirm(); }}>
      <label htmlFor="room-password" className="block text-[16px] text-slate-700 mb-3">「{roomName}」需要密码才能进入。</label>
      <input
        id="room-password"
        type="password"
        autoComplete="off"
        autoFocus
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? 'room-password-error' : undefined}
        className={`w-full min-h-[48px] rounded-xl border px-4 text-base text-slate-900 ${error ? 'border-rose-700' : 'border-slate-300'}`}
      />
      {error && <p id="room-password-error" role="alert" className="mt-2 text-[14px] text-rose-800">{error}</p>}
      <div className="grid grid-cols-2 gap-3 mt-5">
        <button type="button" onClick={onClose} className={SECONDARY}>取消</button>
        <button type="submit" className={PRIMARY}>进入</button>
      </div>
    </form>
  </Dialog>
);
