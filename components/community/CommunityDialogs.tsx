import React, { useState } from 'react';
import { Check, Copy, Share2, X } from 'lucide-react';
import Dialog, { useDialogBehavior } from '../ui/Dialog';
import { press } from '../ui/press';
import { features } from '../../services/features';
import { initialAvatar } from '../../services/imageFallback';
import { THEME_CONFIGS, type RoomType } from '../VoiceRoom';
import {
  creatableThemes, defaultFormat, readyFormats, stageConfigOf, findFormat, validStageSetup,
  MIC_MODE_CHOICES, SEAT_CHOICES, SPEAK_CHOICES, type RoomFormat, type StageSetup,
} from '../VoiceRoom/themes/catalog';
import { MIC_MODE_LABEL } from '../../services/stageService';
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
/** 开房三步填好的东西（V-12，设计文档 §6.2）。 */
export interface RoomDraft {
  name: string;
  type: RoomType;
  /** 聚会形式 id（themes/catalog.ts）。 */
  format: string;
  notice?: string;
  /** 在大厅「正在进行」显示。宣教分享永远 false。 */
  listed: boolean;
  /** 只有宣教分享（安全模式）带，6 位数字。 */
  password?: string;
  /** V-20 高级设置改过才带：麦位数、上麦方式、每人时长（与形式默认不同）。 */
  stage?: StageSetup;
}

const NOTICE_MAX = 140;
const setupMeta = (c: StageSetup) =>
  `${c.seatCount} 个麦位 · ${MIC_MODE_LABEL[c.micMode]}${c.speakSeconds ? ` · 每人 ${Math.round(c.speakSeconds / 60)} 分钟` : ''}`;
const formatMeta = (f: RoomFormat) => setupMeta(stageConfigOf(f));
const sameSetup = (a: StageSetup, b: StageSetup) =>
  a.micMode === b.micMode && a.seatCount === b.seatCount && (a.speakSeconds ?? null) === (b.speakSeconds ?? null);
const CHIP = (on: boolean) => (on
  ? 'min-h-[44px] px-3 rounded-full border border-navy-900 bg-blue-50 text-sm font-bold text-navy-900'
  : 'min-h-[44px] px-3 rounded-full border border-slate-300 text-sm text-slate-800');

/**
 * 开房三步（V-12）：选主题 → 选聚会形式（带默认麦位、上麦方式、计时）→ 填名称、公告、是否在大厅显示。
 * 只列已接通的主题与形式。宣教分享第三步必须设 6 位密码（V-11b），且不在大厅显示。
 * 普通房间这里仍不提供密码（进房后在「房间密码」里设）：见 CommunityView.handleCreateRoom 上的说明。
 */
export const CreateRoomDialog: React.FC<{
  onClose: () => void;
  onCreate: (draft: RoomDraft) => void;
}> = ({ onClose, onCreate }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [type, setType] = useState<RoomType>('fellowship');
  const [formatId, setFormatId] = useState<string>(() => defaultFormat('fellowship')?.id ?? '');
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [listed, setListed] = useState(true);
  const [password, setPassword] = useState('');
  /** V-20 高级设置（可不改）：null = 按形式默认。换主题、换形式都回到默认。 */
  const [advanced, setAdvanced] = useState(false);
  const [custom, setCustom] = useState<StageSetup | null>(null);
  const safety = needsSafetyMode(type);
  const formats = readyFormats(type);
  const picked = findFormat(formatId);
  const base = picked ? stageConfigOf(picked) : null;
  const setup = custom ?? base;
  const tweak = (p: Partial<StageSetup>) => {
    if (!setup) return;
    setCustom(validStageSetup({ ...setup, ...p }) ?? setup);
  };
  const pickType = (t: RoomType) => { setType(t); setFormatId(defaultFormat(t)?.id ?? ''); setCustom(null); };
  const pickFormat = (id: string) => { setFormatId(id); setCustom(null); };
  const ok = Boolean(name.trim()) && Boolean(formatId) && (!safety || validSafetyPassword(password));
  const submit = () => {
    if (!ok) return;
    onCreate({
      name: name.trim(), type, format: formatId,
      ...(notice.trim() ? { notice: notice.trim() } : {}),
      listed: safety ? false : listed,
      ...(safety ? { password } : {}),
      ...(custom && base && !sameSetup(custom, base) ? { stage: custom } : {}),
    });
  };
  const footer = step === 1
    ? <button type="button" onClick={() => setStep(2)} className={PRIMARY}>下一步：选聚会形式</button>
    : (
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => setStep(step === 3 ? 2 : 1)} className={SECONDARY}>上一步</button>
        {step === 2
          ? <button type="button" disabled={!formatId} onClick={() => setStep(3)} className={PRIMARY}>下一步</button>
          : <button type="submit" form="create-room" disabled={!ok} className={PRIMARY}>开启</button>}
      </div>
    );
  return (
    <Dialog title={`开启新房间 · ${step}/3`} onClose={onClose} footer={footer}>
      {step === 1 && (
        <fieldset>
          <legend className="text-[14px] font-bold text-slate-700 mb-2">选主题</legend>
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
                  onClick={() => pickType(t)}
                  className={`min-h-[48px] px-3 rounded-xl border flex items-center gap-2 text-[16px] text-left ${on ? 'border-navy-900 bg-blue-50 font-bold text-navy-900' : 'border-slate-300 text-slate-800'}`}
                >
                  <cfg.icon size={18} aria-hidden="true" className="shrink-0" />{cfg.label}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[14px] text-slate-600 leading-relaxed">{THEME_CONFIGS[type].desc}</p>
        </fieldset>
      )}
      {step === 2 && (
        <fieldset>
          <legend className="text-[14px] font-bold text-slate-700 mb-2">{THEME_CONFIGS[type].label} · 选聚会形式</legend>
          <div className="flex flex-col gap-2">
            {formats.map(f => {
              const on = formatId === f.id;
              return (
                <button key={f.id} type="button" aria-pressed={on} onClick={() => pickFormat(f.id)}
                  className={`rounded-xl border px-4 py-3 text-left ${on ? 'border-navy-900 bg-blue-50' : 'border-slate-300'}`}>
                  <span className={`block text-[16px] ${on ? 'font-bold text-navy-900' : 'font-bold text-slate-900'}`}>{f.label}</span>
                  <span className="block text-[14px] text-slate-700 mt-0.5">{f.desc}</span>
                  <span className="block text-[12px] text-slate-600 mt-1">{formatMeta(f)}</span>
                </button>
              );
            })}
          </div>
          {/* V-20 §6.2 高级设置（可不改）：麦位数、上麦方式、每人发言时长。 */}
          <button type="button" aria-expanded={advanced} onClick={() => setAdvanced(a => !a)}
            className="mt-3 min-h-[44px] text-[14px] font-bold text-navy-900">
            {advanced ? '收起高级设置' : '高级设置（可不改）'}
          </button>
          {advanced && setup && (
            <div className="mt-1 rounded-xl border border-slate-200 p-3 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="create-room-seats" className="text-[14px] font-bold text-slate-700">发言麦位</label>
                <select id="create-room-seats" value={setup.seatCount} onChange={e => tweak({ seatCount: Number(e.target.value) })}
                  className="min-h-[44px] rounded-xl border border-slate-300 px-2 text-base text-slate-900">
                  {SEAT_CHOICES.map(n => <option key={n} value={n}>{n} 个</option>)}
                </select>
                <span className="text-[12px] text-slate-600">（不含主持位）</span>
              </div>
              <div role="group" aria-label="上麦方式" className="flex flex-wrap gap-2">
                {MIC_MODE_CHOICES.map(m => (
                  <button key={m} type="button" aria-pressed={setup.micMode === m} className={CHIP(setup.micMode === m)}
                    onClick={() => tweak({ micMode: m, speakSeconds: m === 'queue' ? setup.speakSeconds : null })}>{MIC_MODE_LABEL[m]}</button>
                ))}
              </div>
              {setup.micMode === 'queue' && (
                <div role="group" aria-label="每人发言时长" className="flex flex-wrap gap-2">
                  {SPEAK_CHOICES.map(o => (
                    <button key={o.label} type="button" aria-pressed={(setup.speakSeconds ?? null) === o.sec} className={CHIP((setup.speakSeconds ?? null) === o.sec)}
                      onClick={() => tweak({ speakSeconds: o.sec })}>{o.label}</button>
                  ))}
                </div>
              )}
              <p className="text-[12px] text-slate-600">
                现在：{setupMeta(setup)}
                {custom && base && !sameSetup(custom, base) && (
                  <button type="button" onClick={() => setCustom(null)} className="ml-2 min-h-[44px] font-bold text-navy-900">恢复这种形式的默认</button>
                )}
              </p>
            </div>
          )}
          <p className="mt-3 text-[12px] text-slate-600">进房后主持随时可以在「管理」里改麦位数、上麦方式和计时。</p>
        </fieldset>
      )}
      {step === 3 && (
        <form id="create-room" onSubmit={e => { e.preventDefault(); submit(); }}>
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
          <label htmlFor="create-room-notice" className="block text-[14px] font-bold text-slate-700 mt-4 mb-2">公告（可不填）</label>
          <textarea
            id="create-room-notice"
            value={notice}
            onChange={e => setNotice(e.target.value.slice(0, NOTICE_MAX))}
            rows={2}
            placeholder="例如：今晚为宣教士和病患祷告"
            className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 placeholder-slate-500 resize-none"
          />
          {!safety && (
            <label className="mt-4 flex items-start gap-3 min-h-[48px] cursor-pointer">
              <input type="checkbox" checked={listed} onChange={e => setListed(e.target.checked)} className="mt-1 w-5 h-5 shrink-0" />
              <span className="text-[14px] text-slate-700 leading-relaxed">
                在大厅「正在进行」显示：有人在线时，登录的弟兄姊妹能看到房间名、公告、主持名和人数，可以直接进来。
                之后设了房间密码就只给已进过房的人看。
              </span>
            </label>
          )}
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
                宣教分享房是安全模式：进房要密码，由服务器核对；不能分享到校友圈，也不在大厅显示，不能取消密码。{SAFETY_LIMIT}
              </p>
            </div>
          )}
        </form>
      )}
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
