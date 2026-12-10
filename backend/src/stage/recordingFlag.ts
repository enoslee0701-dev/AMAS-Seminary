/**
 * 讲员自录默认关闭：2026-12-10 决定记录（docs/csc/decisions-2026-12-10-voice.md）是「讲员自录保持现状、不用做」，
 * 代码已写好但要 Enos 决定开通后，在服务器环境里设 VOICE_SELF_RECORDING=on 才生效。
 */
export function selfRecordingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.VOICE_SELF_RECORDING ?? '').trim().toLowerCase() === 'on';
}
