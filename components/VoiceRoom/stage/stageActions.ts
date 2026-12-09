import type { RoomStage } from './useRoomStage';
import type { RoomVoice } from '../useRoomVoice';
import type { StageCommand } from '../../../services/stageService';

/**
 * 台上操作与语音的衔接（V-05）。
 *
 * 顺序有讲究：
 *   · 开麦：先让服务器同意（set_muted=false），再打开本机麦克风；没连语音就先连上（此时令牌已带发布权限）。
 *   · 闭麦 / 下麦：**先关本机麦克风**，再告诉服务器——隐私优先，宁可服务器晚一步知道，也不能多出一秒声音。
 */

export async function runStage(stage: RoomStage, cmd: StageCommand, toast: (m: string) => void, opts?: { withRevision?: boolean }) {
  const r = await stage.send(cmd, opts);
  if (r.ok === false) toast(r.message);
  return r.ok;
}

export async function micOn(stage: RoomStage, voice: RoomVoice, toast: (m: string) => void): Promise<void> {
  if (!(await runStage(stage, { type: 'set_muted', muted: false }, toast))) return;
  if (!voice.available) return;
  if (voice.state !== 'connected') await voice.joinVoice();
  await voice.setMic(true);
}

export async function micOff(stage: RoomStage, voice: RoomVoice, toast: (m: string) => void): Promise<void> {
  await voice.setMic(false);
  await runStage(stage, { type: 'set_muted', muted: true }, toast);
}

export async function leaveSeat(stage: RoomStage, voice: RoomVoice, toast: (m: string) => void): Promise<void> {
  await voice.setMic(false);
  await runStage(stage, { type: 'leave_seat' }, toast);
}
