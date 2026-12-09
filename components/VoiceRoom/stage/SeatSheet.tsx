import React, { useState } from 'react';
import Dialog from '../../ui/Dialog';
import type { StageSeat } from '../../../services/stageService';
import type { RoomStage } from './useRoomStage';
import type { RoomVoice } from '../useRoomVoice';
import type { StagePerson } from './StageGrid';
import { leaveSeat, runStage } from './stageActions';

/**
 * 点某个麦位后的操作（V-05）。
 *   主持 + 别人的麦位：闭麦（只能闭不能开）· 请下麦 · 移出本场（二次确认）
 *   主持 + 空麦位：坐到这里 · 锁住 / 解锁
 *   自己的麦位：下麦
 * 听众点空位（自由麦）直接上麦，不弹这个面板——见 StageSection。
 */

interface Props {
  seat: StageSeat;
  stage: RoomStage;
  voice: RoomVoice;
  people: ReadonlyMap<string, StagePerson>;
  showToast: (m: string) => void;
  onClose: () => void;
  dark?: boolean;
}

const SeatSheet: React.FC<Props> = ({ seat, stage, voice, people, showToast, onClose, dark = true }) => {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const me = stage.view?.me;
  if (!me) return null;
  const mine = seat.userId === me.userId;
  const who = seat.userId ? (mine ? '我' : people.get(seat.userId)?.name ?? '弟兄姊妹') : null;
  const title = seat.index === 0 ? '主持位' : `${seat.index} 号麦`;
  const btn = `w-full min-h-[48px] rounded-2xl text-base font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const danger = 'w-full min-h-[48px] rounded-2xl text-base font-bold bg-rose-600 text-white';
  const act = async (fn: () => Promise<unknown>) => { await fn(); onClose(); };

  return (
    <Dialog title={who ? `${title} · ${who}` : title} onClose={onClose} placement="sheet" tone={dark ? 'dark' : 'light'}>
      <div className="flex flex-col gap-3">
        {mine && (
          <button type="button" className={btn} onClick={() => act(() => leaveSeat(stage, voice, showToast))}>下麦</button>
        )}
        {!mine && seat.userId && me.isManager && (
          <>
            {!seat.muted && (
              <button type="button" className={btn}
                onClick={() => act(() => runStage(stage, { type: 'set_muted', userId: seat.userId!, muted: true }, showToast))}>
                闭麦
              </button>
            )}
            <button type="button" className={btn}
              onClick={() => act(() => runStage(stage, { type: 'remove_from_stage', userId: seat.userId! }, showToast))}>
              请下麦
            </button>
            {!confirmRemove ? (
              <button type="button" className={btn} onClick={() => setConfirmRemove(true)}>移出本场聚会…</button>
            ) : (
              <>
                <p className="text-sm opacity-80">移出后，{who}本场不能再进入这个房间，语音会断开。确定吗？</p>
                <button type="button" className={danger}
                  onClick={() => act(() => runStage(stage, { type: 'remove_from_room', userId: seat.userId! }, showToast))}>
                  确定移出
                </button>
              </>
            )}
            <p className="text-xs opacity-70">主持可以闭别人的麦，但不能替别人开麦。</p>
          </>
        )}
        {!seat.userId && me.isManager && (
          <>
            {!seat.locked && (
              <button type="button" className={btn}
                onClick={() => act(() => runStage(stage, { type: 'take_seat', seat: seat.index }, showToast))}>
                坐到这里
              </button>
            )}
            {seat.index > 0 && (
              <button type="button" className={btn}
                onClick={() => act(() => runStage(stage, { type: seat.locked ? 'unlock_seat' : 'lock_seat', seat: seat.index }, showToast))}>
                {seat.locked ? '解锁这个麦位' : '锁住这个麦位'}
              </button>
            )}
          </>
        )}
        {!mine && !me.isManager && seat.userId && (
          <p className="text-sm opacity-80">{who}正在台上。</p>
        )}
      </div>
    </Dialog>
  );
};

export default SeatSheet;
