import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { StageSeat } from '../../../services/stageService';
import type { RoomVoice } from '../useRoomVoice';
import type { RoomStage } from './useRoomStage';
import StageGrid, { type StagePerson } from './StageGrid';
import SeatSheet from './SeatSheet';
import HostStageSheet from './HostStageSheet';
import { runStage } from './stageActions';
import { remainingSec } from './TimerBadge';
import type { RoomType } from '../types';

/**
 * 语音房 2.0 · 台上区域（麦位网格 + 点麦位的面板 + 主持管理面板）。V-05。
 * 祷告室（浅色）与其它主题房（深色）共用。底栏的 StageControls 由页面放在底部。
 *
 * 台上状态还没拿到（没配后端 / 加载失败）时什么也不画——不显示一排假麦位。
 */

interface Props {
  stage: RoomStage;
  voice: RoomVoice;
  /** 在线名单：userId → 名字 / 头像（显示名只从这里取）。 */
  people: ReadonlyMap<string, StagePerson>;
  online: string[];
  showToast: (m: string) => void;
  manageOpen: boolean;
  onCloseManage: () => void;
  dark?: boolean;
  /** 房间主题：主持面板据此列出聚会形式（V-08）。 */
  theme?: RoomType;
}

const StageSection: React.FC<Props> = ({ stage, voice, people, online, showToast, manageOpen, onCloseManage, dark = true, theme }) => {
  const [picked, setPicked] = useState<StageSeat | null>(null);
  const speaking = useMemo(
    () => new Set(voice.state === 'connected' ? voice.peers.filter(p => p.isSpeaking).map(p => p.userId) : []),
    [voice.state, voice.peers],
  );
  const v = stage.view;

  /* V-07 共同计时（安静祷告 / 读经安静 / 灵修步骤）到点：轻轻提示一次，不响铃。
     给某个人的发言计时不在这里提示——发言人自己有 SpeakerTimeNotice。 */
  const timer = v?.stage.timer ?? null;
  const skew = stage.skewMs;
  const announced = useRef<number | null>(null);
  useEffect(() => {
    if (!timer || timer.userId) return;
    const key = timer.startedAt;
    const left = remainingSec(timer, Date.now(), skew);
    if (left <= 0) { announced.current = key; return; }       // 进来时已经过点：不补提示
    const t = window.setTimeout(() => {
      if (announced.current === key) return;
      announced.current = key;
      showToast(`${timer.label}时间到了`);
    }, left * 1000);
    return () => window.clearTimeout(t);
  }, [timer, skew, showToast]);

  if (stage.status !== 'ready' || !v) {
    return stage.status === 'error'
      ? <p role="status" className={`text-xs ${dark ? 'text-white/70' : 'text-slate-600'}`}>台上状态暂时无法更新</p>
      : null;
  }

  const onSeat = (seat: StageSeat) => {
    const { me, stage: s } = v;
    if (me.removed) return;
    // 听众在自由麦下点空位：直接坐上去
    if (!seat.userId && !seat.locked && seat.index > 0 && !me.isManager) {
      if (s.config.micMode === 'free') { void runStage(stage, { type: 'take_seat', seat: seat.index }, showToast); return; }
      showToast(s.config.micMode === 'invite' ? '现在只有主持邀请才能上麦' : '请先举手，主持同意后就能上麦');
      return;
    }
    if (!seat.userId && !me.isManager) return;
    setPicked(seat);
  };

  // 打开面板期间台上变了：按最新状态显示那个位置
  const current = picked ? v.stage.seats.find(x => x.index === picked.index) ?? null : null;

  return (
    <>
      <StageGrid view={v} people={people} speaking={speaking} voiceAvailable={voice.available}
        skewMs={stage.skewMs} dark={dark} onSeat={onSeat} />
      {current && (
        <SeatSheet seat={current} stage={stage} voice={voice} people={people} showToast={showToast}
          onClose={() => setPicked(null)} dark={dark} />
      )}
      {manageOpen && v.me.isManager && (
        <HostStageSheet stage={stage} people={people} online={online} showToast={showToast}
          onClose={onCloseManage} dark={dark} theme={theme} />
      )}
    </>
  );
};

export default StageSection;
