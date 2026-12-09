import { RoomServiceClient, TrackSource, TrackType } from 'livekit-server-sdk';
import { config } from '../config.js';
import { toLiveKitRoomName } from '../realtime/liveKitRoomName.js';
import type { StageEffect } from './engine.js';
import type { EffectSink } from './store.js';

/**
 * 语音房 2.0 · 把 Stage 的副作用同步到 LiveKit（V-04）。设计文档 §7.4。
 *
 *   grantPublish  → updateParticipant(canPublish=true，只许麦克风)
 *   revokePublish → updateParticipant(canPublish=false)  —— LiveKit 会撤掉已发布的音轨
 *   muteTrack     → 找到此人的麦克风音轨 → mutePublishedTrack(muted=true)
 *   disconnect    → removeParticipant
 *
 * 原则：
 *   · 只用到 LiveKit 自带的 RoomService（自建服务器免费），不接任何付费服务；
 *   · 未配置 LiveKit → 什么也不做（语音入口本来就不显示）；
 *   · 对方没连着语音（LiveKit 回 not found）是正常情况，不报错；
 *   · 失败只记日志，不回滚台上状态：收紧权限的操作客户端也会自己停麦。
 *
 * ⚠️ 与真实 LiveKit 服务端的联调需要部署后在真机上验证（BLOCKED V-DEC2）。
 */

/** 只依赖这四个方法，测试里可以换成记录调用的替身。 */
export type LiveKitRoomApi = Pick<RoomServiceClient,
  'updateParticipant' | 'mutePublishedTrack' | 'removeParticipant' | 'getParticipant'>;

const SPEAKER = {
  canPublish: true, canSubscribe: true, canPublishData: false, canPublishSources: [TrackSource.MICROPHONE],
};
const LISTENER = {
  canPublish: false, canSubscribe: true, canPublishData: false, canPublishSources: [] as TrackSource[],
};

const notConnected = (e: unknown) => /not found|does not exist|not exist/i.test(e instanceof Error ? e.message : String(e));

export async function applyEffect(api: LiveKitRoomApi, roomId: string, e: StageEffect): Promise<'ok' | 'not_connected'> {
  const room = toLiveKitRoomName(roomId);
  try {
    switch (e.kind) {
      case 'grantPublish':
        await api.updateParticipant(room, e.userId, { permission: SPEAKER });
        return 'ok';
      case 'revokePublish':
        await api.updateParticipant(room, e.userId, { permission: LISTENER });
        return 'ok';
      case 'muteTrack': {
        const p = await api.getParticipant(room, e.userId);
        const mic = p.tracks.find(t => t.type === TrackType.AUDIO && !t.muted);
        if (mic) await api.mutePublishedTrack(room, e.userId, mic.sid, true);
        return 'ok';
      }
      case 'disconnect':
        await api.removeParticipant(room, e.userId);
        return 'ok';
    }
  } catch (err) {
    if (notConnected(err)) return 'not_connected';
    throw err;
  }
  return 'ok';
}

export function createLiveKitEffectSink(api: LiveKitRoomApi | null): EffectSink {
  return async (roomId, effects) => {
    if (!api) return;
    for (const e of effects) {
      try {
        await applyEffect(api, roomId, e);
      } catch (err) {
        console.warn(`[stage] livekit ${e.kind} failed room=${roomId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
}

/** 按环境配置建 RoomService 客户端；没配 LiveKit 返回 null。 */
export function liveKitRoomApiFromConfig(): LiveKitRoomApi | null {
  const { url, apiKey, apiSecret } = config.liveKit;
  if (!url || !apiKey || !apiSecret) return null;
  // RoomServiceClient 走 HTTP(S)，LIVEKIT_URL 通常是 wss://
  const httpUrl = url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
  return new RoomServiceClient(httpUrl, apiKey, apiSecret);
}
