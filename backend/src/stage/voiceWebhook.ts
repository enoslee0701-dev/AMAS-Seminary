import { toLiveKitRoomName } from '../realtime/liveKitRoomName.js';
import type { StageStore } from './store.js';

/**
 * LiveKit 回调（第 2 期，设计文档 §7.4、§9「LiveKit 部署与 webhook：有人掉线即时下麦」）。
 *
 * 只处理一件事：某人的语音连接彻底断了（participant_left / participant_connection_aborted），
 * 而他正坐在麦位上 → 立即替他下麦（等同本人点「下麦」，计时一并清掉）。
 * 原来要等在线心跳超时（约 30 秒）才下麦，这期间麦位被一个已经没声音的人占着。
 *
 * 别的事件一律不动。房间名按 toLiveKitRoomName 反查内存里的台上状态；查不到（没人上过台）就不用管。
 * 签名校验在路由层（routes/voiceWebhook.ts），这里只认已经验过的事件。
 */

export interface VoiceWebhookEvent {
  event: string;
  room?: { name?: string } | null;
  participant?: { identity?: string } | null;
}

export type VoiceWebhookOutcome = 'left_seat' | 'not_seated' | 'unknown_room' | 'ignored';

const GONE = new Set(['participant_left', 'participant_connection_aborted']);

export function applyVoiceWebhook(store: StageStore, e: VoiceWebhookEvent): VoiceWebhookOutcome {
  if (!GONE.has(e.event)) return 'ignored';
  const name = e.room?.name;
  const who = e.participant?.identity;
  if (!name || !who) return 'ignored';
  const roomId = store.roomIds().find(id => toLiveKitRoomName(id) === name);
  if (!roomId) return 'unknown_room';
  const seated = store.peek(roomId)?.seats.some(s => s.userId === who);
  if (!seated) return 'not_seated';
  const r = store.apply(roomId, { userId: who, isManager: false }, { type: 'leave_seat' });
  return r.ok && r.changed ? 'left_seat' : 'not_seated';
}
