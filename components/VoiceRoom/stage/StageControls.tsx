import React from 'react';
import { Hand, Headphones, Mic, MicOff, Settings2, ArrowDownToLine, Crown, Music2 } from 'lucide-react';
import type { RoomStage } from './useRoomStage';
import type { RoomVoice } from '../useRoomVoice';
import { leaveSeat, micOff, micOn, runStage } from './stageActions';
import SpeakerTimeNotice from './SpeakerTimeNotice';

/**
 * 语音房 2.0 · 底栏（V-05）。设计文档 §6.3：按钮随身份变化。
 *
 *   听众        举手 / 已举手（取消）；自由麦时提示「点空麦位上麦」；仅邀请时说明只能等邀请
 *   被邀请      上麦 / 婉拒
 *   台上        开麦 / 闭麦（语音可用时）· 下麦
 *   主持        另有「管理」；主持位空着时「上主持位」
 *   语音可用    「加入语音」只听 / 「退出语音」
 *
 * 不伪造任何提示：没有主持同意就不会出现「上麦」按钮。
 */

interface Props {
  stage: RoomStage;
  voice: RoomVoice;
  showToast: (m: string) => void;
  onOpenManage: () => void;
  dark?: boolean;
  /** V-09：敬拜室台上的人可以开「音乐模式」（领唱 / 伴奏）。 */
  allowMusicMode?: boolean;
}

const StageControls: React.FC<Props> = ({ stage, voice, showToast, onOpenManage, dark = true, allowMusicMode = false }) => {
  const v = stage.view;
  if (stage.status !== 'ready' || !v) return null;
  const { me, stage: s } = v;
  const busy = stage.busy || voice.state === 'connecting' || voice.state === 'requesting_permission';
  const pill = `h-12 rounded-full font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 px-4 ${
    dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const primary = 'h-12 rounded-full font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 px-4 bg-blue-600 text-white';
  const hint = `text-sm ${dark ? 'text-white/70' : 'text-slate-600'}`;

  if (me.removed) {
    return <p role="status" className={`${hint} text-center py-3`}>你已被主持移出本场聚会</p>;
  }

  const hostSeatEmpty = !s.seats[0]?.userId;
  const freeSeat = s.seats.some(x => x.index >= 1 && !x.userId && !x.locked);
  const micReallyOn = voice.state === 'connected' ? voice.micOn : !me.muted;

  let main: React.ReactNode;
  if (me.invite) {
    main = (
      <>
        <span className={`${hint} flex-1`}>
          主持邀请你上麦
          {/* §8 录音同意：上麦前再提示一次 */}
          {s.recording && s.recording.userId !== me.userId && (
            <span className="block text-xs">台上正在录音：讲员在录自己的讲道，你上麦说话可能被讲员那边的麦克风录进去。</span>
          )}
        </span>
        <button type="button" disabled={busy} className={primary}
          onClick={() => { void runStage(stage, { type: 'accept_invite' }, showToast); }}>上麦</button>
        <button type="button" disabled={busy} className={pill}
          onClick={() => { void runStage(stage, { type: 'decline_invite' }, showToast); }}>婉拒</button>
      </>
    );
  } else if (me.seat !== null) {
    main = (
      <>
        {voice.available ? (
          <button type="button" disabled={busy} aria-pressed={micReallyOn}
            className={`flex-1 ${micReallyOn ? primary : pill}`}
            onClick={() => { void (micReallyOn ? micOff(stage, voice, showToast) : micOn(stage, voice, showToast)); }}>
            {micReallyOn ? <Mic size={18} aria-hidden="true" /> : <MicOff size={18} aria-hidden="true" />}
            {micReallyOn ? '麦克风已打开' : '麦克风已关闭'}
          </button>
        ) : (
          <span className={`${hint} flex-1`}>你在台上 · 语音暂未开通</span>
        )}
        <button type="button" disabled={busy} className={pill}
          onClick={() => { void leaveSeat(stage, voice, showToast); }}>
          <ArrowDownToLine size={18} aria-hidden="true" />下麦
        </button>
      </>
    );
  } else if (me.queuePosition !== null) {
    main = (
      <button type="button" disabled={busy} className={`flex-1 ${pill}`}
        onClick={() => { void runStage(stage, { type: 'lower_hand' }, showToast); }}>
        <Hand size={18} aria-hidden="true" />已举手 · 第 {me.queuePosition} 位（点此取消）
      </button>
    );
  } else if (s.config.micMode === 'invite' && !me.isManager) {
    main = <span className={`${hint} flex-1`}>现在只有主持邀请才能上麦</span>;
  } else if (s.config.micMode === 'free' && freeSeat && !me.isManager) {
    main = <span className={`${hint} flex-1`}>点上方的空麦位就能上麦</span>;
  } else if (!me.isManager) {
    main = (
      <button type="button" disabled={busy} className={`flex-1 ${pill}`}
        onClick={() => { void runStage(stage, { type: 'raise_hand' }, showToast); }}>
        <Hand size={18} aria-hidden="true" />举手发言
      </button>
    );
  } else if (hostSeatEmpty) {
    main = (
      <button type="button" disabled={busy} className={`flex-1 ${pill}`}
        onClick={() => { void runStage(stage, { type: 'take_seat', seat: 0 }, showToast); }}>
        <Crown size={18} aria-hidden="true" />上主持位
      </button>
    );
  } else {
    main = <span className={`${hint} flex-1`}>点空麦位可以坐上去</span>;
  }

  return (
    <div className="flex flex-col gap-2">
      <SpeakerTimeNotice view={v} skewMs={stage.skewMs} dark={dark} />
      <div className="flex items-center gap-2">
        {main}
        {me.isManager && (
          <button type="button" className={pill} onClick={onOpenManage} aria-label="管理台上">
            <Settings2 size={18} aria-hidden="true" />管理
            {s.queue.length > 0 && <span className="ml-1 rounded-full bg-amber-500 text-white text-xs px-1.5">{s.queue.length}</span>}
          </button>
        )}
      </div>
      {/* V-09 音乐模式：只在敬拜室、台上、语音已连上、transport 支持时出现 */}
      {allowMusicMode && me.seat !== null && voice.setMusicMode && (
        <button type="button" aria-pressed={Boolean(voice.musicMode)} className={`${pill} ${voice.musicMode ? 'ring-2 ring-amber-400' : ''}`}
          onClick={() => {
            const next = !voice.musicMode;
            void voice.setMusicMode!(next);
            if (next) showToast('音乐模式已打开：请戴耳机，以免伴奏回到麦克风里');
          }}>
          <Music2 size={18} aria-hidden="true" />{voice.musicMode ? '音乐模式 · 开（请戴耳机）' : '音乐模式'}
        </button>
      )}
      {/* 只听：台下也能连语音收听。语音服务真的可用时才有这一条。 */}
      {voice.available && me.seat === null && (
        voice.state === 'connected' ? (
          <button type="button" className={pill} onClick={() => { void voice.leaveVoice(); }}>
            <Headphones size={18} aria-hidden="true" />正在收听 · 退出语音
          </button>
        ) : (
          <button type="button" disabled={busy} className={pill} onClick={() => { void voice.joinVoice(); }}>
            <Headphones size={18} aria-hidden="true" />
            {voice.state === 'connecting' || voice.state === 'requesting_permission' ? '连接中…' : '加入语音'}
          </button>
        )
      )}
    </div>
  );
};

export default StageControls;
