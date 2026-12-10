import React, { useState } from 'react';
import Dialog from '../../ui/Dialog';
import { initialAvatar } from '../../../services/imageFallback';
import { MIC_MODE_HINT, MIC_MODE_LABEL, type MicMode } from '../../../services/stageService';
import type { RoomStage } from './useRoomStage';
import type { StagePerson } from './StageGrid';
import { runStage } from './stageActions';
import SafetyAdminDialog from '../safety/SafetyAdminDialog';
import ScheduleDialog from './ScheduleDialog';
import type { RoomType } from '../types';
import { matchFormat, readyFormats, stageConfigOf, SILENT_PRAYER_LABEL, LAYOUT_LABEL, MIC_MODE_CHOICES, SPEAK_CHOICES } from '../themes/catalog';

/**
 * 语音房 2.0 · 主持的「管理」面板（V-05）。设计文档 §6.4 权限矩阵里主持的那一列。
 *
 *   上麦方式 · 每人发言时长（排麦）· 举手的人（同意 / 不同意）· 已邀请（撤回）
 *   台下在线的人（邀请上麦）· 全员闭麦 · 下一位 · 共同计时 · 预约下一场 · 举报与黑名单（第 2 期）
 *
 * 主持只能**闭**别人的麦，这里没有「替别人开麦」的按钮（规则 3）。
 */

interface Props {
  stage: RoomStage;
  people: ReadonlyMap<string, StagePerson>;
  /** 在线名单（userId 顺序），用来列出台下的人。 */
  online: string[];
  showToast: (m: string) => void;
  onClose: () => void;
  dark?: boolean;
  /** 房间主题：列出这个主题能用的聚会形式（V-08）。 */
  theme?: RoomType;
}

const SILENT_MINUTES = [5, 10, 15];

const MODES = MIC_MODE_CHOICES;
const SPEAK = SPEAK_CHOICES;
const TIMERS: { label: string; sec: number }[] = [
  { label: '安静 1 分钟', sec: 60 }, { label: '安静 3 分钟', sec: 180 }, { label: '安静 5 分钟', sec: 300 }, { label: '安静 10 分钟', sec: 600 },
];

const HostStageSheet: React.FC<Props> = ({ stage, people, online, showToast, onClose, dark = true, theme }) => {
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const v = stage.view;
  if (!v) return null;
  if (safetyOpen) {
    return <SafetyAdminDialog roomId={v.stage.roomId} people={people} showToast={showToast} onClose={() => setSafetyOpen(false)} dark={dark} />;
  }
  if (scheduleOpen && theme) {
    return <ScheduleDialog roomId={v.stage.roomId} theme={theme} showToast={showToast} onClose={() => setScheduleOpen(false)} dark={dark} />;
  }
  const s = v.stage;
  const seated = new Set(s.seats.map(x => x.userId).filter(Boolean) as string[]);
  const invited = new Set(s.invites.map(i => i.userId));
  const queued = new Set(s.queue);
  const audience = online.filter(id => id !== v.me.userId && !seated.has(id) && !invited.has(id) && !queued.has(id));
  const name = (id: string) => people.get(id)?.name ?? '弟兄姊妹';
  const formats = theme ? readyFormats(theme) : [];
  const current = theme ? matchFormat(theme, s.config) : null;
  const silentOn = Boolean(s.timer && !s.timer.userId && s.timer.label === SILENT_PRAYER_LABEL);
  const run = (cmd: Parameters<typeof runStage>[1], withRevision = false) =>
    void runStage(stage, cmd, showToast, { withRevision });

  const chip = (on: boolean) => `min-h-[44px] px-3 rounded-full text-sm font-bold border ${
    on ? 'bg-blue-600 border-blue-600 text-white' : dark ? 'border-white/20 text-white' : 'border-slate-300 text-slate-900'}`;
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const sub = `text-xs font-bold mt-5 mb-2 ${dark ? 'text-white/70' : 'text-slate-600'}`;

  const Row: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => (
    <li className="flex items-center gap-3 py-2">
      <img src={people.get(id)?.avatar || initialAvatar(id, name(id))} alt="" className="w-9 h-9 rounded-full object-cover" />
      <span className="flex-1 min-w-0 truncate text-sm"><bdi dir="auto">{name(id)}</bdi></span>
      {children}
    </li>
  );

  return (
    <Dialog title="管理台上" onClose={onClose} placement="sheet" tone={dark ? 'dark' : 'light'}>
      <div>
        {formats.length > 0 && (
          <>
            <p className={sub}>聚会形式</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="聚会形式">
              {formats.map(f => (
                <button key={f.id} type="button" aria-pressed={current?.id === f.id} className={chip(current?.id === f.id)}
                  onClick={() => run({ type: 'set_config', ...stageConfigOf(f) }, true)}>{f.label}</button>
              ))}
            </div>
            <p className={`text-xs mt-2 ${dark ? 'text-white/70' : 'text-slate-600'}`}>
              {current ? `${current.desc}（${LAYOUT_LABEL[current.layout]} · ${current.seatCount} 个发言位）` : '切换后按这种形式调整麦位数、上麦方式与每人时长；麦位变少时多出来的人会下麦。'}
            </p>
          </>
        )}

        {theme === 'prayer' && (
          <>
            <p className={sub}>安静祷告</p>
            {silentOn ? (
              <button type="button" className={small} onClick={() => run({ type: 'stop_timer' })}>结束安静祷告</button>
            ) : (
              <div className="flex flex-wrap gap-2">
                {SILENT_MINUTES.map(m => (
                  <button key={m} type="button" className={small} onClick={async () => {
                    // 先全员闭麦，再开全房共同计时；到点只提示，不替人开麦
                    const r = await runStage(stage, { type: 'mute_all' }, showToast);
                    if (r) await runStage(stage, { type: 'start_timer', label: SILENT_PRAYER_LABEL, seconds: m * 60 }, showToast);
                  }}>开始 {m} 分钟</button>
                ))}
              </div>
            )}
            <p className={`text-xs mt-2 ${dark ? 'text-white/70' : 'text-slate-600'}`}>开始时全员闭麦，全房一起倒数；结束后大家一起说「阿们」。</p>
          </>
        )}

        <p className={sub}>上麦方式</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="上麦方式">
          {MODES.map(m => (
            <button key={m} type="button" aria-pressed={s.config.micMode === m} className={chip(s.config.micMode === m)}
              onClick={() => run({ type: 'set_config', micMode: m }, true)}>{MIC_MODE_LABEL[m]}</button>
          ))}
        </div>
        <p className={`text-xs mt-2 ${dark ? 'text-white/70' : 'text-slate-600'}`}>{MIC_MODE_HINT[s.config.micMode]}</p>

        {s.config.micMode === 'queue' && (
          <>
            <p className={sub}>每人发言时长</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="每人发言时长">
              {SPEAK.map(o => (
                <button key={o.label} type="button" aria-pressed={s.config.speakSeconds === o.sec} className={chip(s.config.speakSeconds === o.sec)}
                  onClick={() => run({ type: 'set_config', speakSeconds: o.sec })}>{o.label}</button>
              ))}
            </div>
          </>
        )}

        <p className={sub}>举手（{s.queue.length}）</p>
        {s.queue.length === 0 ? <p className="text-sm opacity-70">现在没有人举手。</p> : (
          <ul>
            {s.queue.map((id, i) => (
              <Row key={id} id={id}>
                <span className="text-xs opacity-70">第 {i + 1} 位</span>
                <button type="button" className={small} onClick={() => run({ type: 'approve', userId: id })}>同意</button>
                <button type="button" className={small} onClick={() => run({ type: 'deny', userId: id })}>不同意</button>
              </Row>
            ))}
          </ul>
        )}

        {s.invites.length > 0 && (
          <>
            <p className={sub}>已邀请，等对方接受</p>
            <ul>
              {s.invites.map(i => (
                <Row key={i.userId} id={i.userId}>
                  <button type="button" className={small} onClick={() => run({ type: 'cancel_invite', userId: i.userId })}>撤回</button>
                </Row>
              ))}
            </ul>
          </>
        )}

        <p className={sub}>台下在线（{audience.length}）</p>
        {audience.length === 0 ? <p className="text-sm opacity-70">台下暂时没有别人。</p> : (
          <ul>
            {audience.map(id => (
              <Row key={id} id={id}>
                <button type="button" className={small} onClick={() => run({ type: 'invite', userId: id })}>邀请上麦</button>
              </Row>
            ))}
          </ul>
        )}

        <p className={sub}>全场</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={small} onClick={() => run({ type: 'mute_all' })}>全员闭麦</button>
          {(s.config.micMode === 'queue' || s.queue.length > 0) && (
            <button type="button" className={small} onClick={() => run({ type: 'next_speaker' }, true)}>请下一位</button>
          )}
        </div>

        <p className={sub}>共同计时</p>
        <div className="flex flex-wrap gap-2">
          {TIMERS.map(t => (
            <button key={t.sec} type="button" className={small}
              onClick={() => run({ type: 'start_timer', label: t.label.replace(/ .*$/, ''), seconds: t.sec })}>{t.label}</button>
          ))}
          {s.timer && <button type="button" className={small} onClick={() => run({ type: 'stop_timer' })}>停止计时</button>}
        </div>

        {theme === 'preaching' && s.recordingEnabled === true && (
          <>
            <p className={sub}>录音</p>
            <button type="button" aria-pressed={s.recordingAllowed === true} className={chip(s.recordingAllowed === true)}
              onClick={() => run({ type: 'allow_recording', on: s.recordingAllowed !== true })}>允许讲员录自己的讲道</button>
            <p className={`text-xs mt-2 ${dark ? 'text-white/70' : 'text-slate-600'}`}>
              打开后，台上的人可以录自己的讲道（只录本人的麦克风、只存在自己的设备上），全房都会看到「正在录制」。关掉时正在录的会停止。
            </p>
          </>
        )}

        {theme && (
          <>
            <p className={sub}>预约</p>
            <button type="button" className={small} onClick={() => setScheduleOpen(true)}>预约下一场</button>
          </>
        )}

        <p className={sub}>秩序</p>
        <button type="button" className={small} onClick={() => setSafetyOpen(true)}>举报与黑名单</button>
      </div>
    </Dialog>
  );
};

export default HostStageSheet;
