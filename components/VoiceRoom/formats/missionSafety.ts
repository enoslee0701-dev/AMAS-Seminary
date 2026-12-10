import type { RoomType } from '../types';

/**
 * 宣教分享房 · 安全模式（V-11b）。设计文档 §5.9。
 *
 * 只用已有的房间密码机制（服务器加盐哈希、进房时由服务器核对，见 backend/src/routes/rooms.ts），
 * 不改权限、不改认证，只是对这一种主题**收紧**：
 *   · 开房必须设 6 位数字密码（普通房间是 4 位、可不设）；
 *   · 密码必须先登记到服务器才开房 / 才切成宣教分享——登记不上就不开（宁可开不了，也不能变成没密码的房间）；
 *   · 不能取消密码；不能分享到校友圈；聊天里快捷开房不列这个主题（那条路没有密码这一步）；
 *   · 代祷墙提醒不要写真实地名、人名。
 * 「台上化名」（V-DEC5，2026-12-10 定）：显示名仍只由服务器给——化名存在服务器、由服务器拼上「（化名）」标记，
 * 只在房主声明了安全模式的房间收，主持看得到真实账号（backend/src/rooms/aliases.ts、MissionAlias.tsx）。
 *
 * 这些都只在 App 里起作用，挡不住有人用另一台设备录音——界面上必须如实说。
 */

export const SAFETY_PASSWORD_LENGTH = 6;

export function needsSafetyMode(type: RoomType | undefined | null): boolean {
  return type === 'mission';
}

export function validSafetyPassword(p: string | undefined | null): boolean {
  return typeof p === 'string' && new RegExp(`^\\d{${SAFETY_PASSWORD_LENGTH}}$`).test(p);
}

export const SAFETY_RULES: readonly string[] = [
  '进房要密码，由服务器核对。想请谁来，私下把房间和密码告诉对方。',
  '房间不能分享到校友圈，也不能取消密码。',
  '语音房没有录音功能，App 不会录下本房的声音。',
  '代祷事项、发言都不要说真实地名、人名、机构名，用「某地」「某弟兄」代替。',
];

export const SAFETY_LIMIT = '这些只在 App 里起作用，挡不住有人用另一台设备录音、拍屏或转述。开口之前请先想一想。';

type Register = (args: { roomId: string; password?: string }) => Promise<{ ok: true; hasPassword: boolean } | null>;

/**
 * 把安全模式房间的密码登记到服务器。只有服务器确认「已有密码」才算成功。
 * 返回 null = 成功；否则是给用户看的原因（房间不开 / 主题不切）。
 */
export async function registerSafetyRoom(
  roomId: string, password: string | undefined,
  deps: { backend: boolean; register: Register; what?: string },
): Promise<string | null> {
  const what = deps.what ?? '开宣教分享房';
  if (!validSafetyPassword(password)) return `要先设 ${SAFETY_PASSWORD_LENGTH} 位数字密码才能${what}。`;
  if (!deps.backend) return `要连上服务器才能${what}：密码必须存在服务器上核对。`;
  const r = await deps.register({ roomId, password });
  if (!r || !r.hasPassword) return `没能把密码登记到服务器，没有${what}。请稍后再试。`;
  return null;
}

export type SwitchGate = { kind: 'ok' } | { kind: 'need-password' } | { kind: 'blocked'; message: string };

/**
 * 主持切主题前的关卡。切成宣教分享：手上还没有 6 位密码 → 先让主持设（need-password）；
 * 有了就先登记到服务器，服务器确认才切。切成别的主题不拦。
 */
export async function safetySwitchGate(
  roomId: string, target: RoomType, current: RoomType, password: string | undefined,
  deps: { backend: boolean; register: Register },
): Promise<SwitchGate> {
  if (!needsSafetyMode(target) || target === current) return { kind: 'ok' };
  if (!validSafetyPassword(password)) return { kind: 'need-password' };
  const why = await registerSafetyRoom(roomId, password, { ...deps, what: '切成宣教分享' });
  return why ? { kind: 'blocked', message: why } : { kind: 'ok' };
}
