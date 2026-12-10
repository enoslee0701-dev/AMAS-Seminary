import React, { useEffect, useRef, useState } from 'react';
import { Circle } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import type { RoomStage } from './useRoomStage';
import type { StagePerson } from './StageGrid';
import type { RoomType } from '../types';
import { runStage } from './stageActions';
import { SermonRecorder, type CapturedRecording } from '../../../services/recordingService';
import { saveFile, type SaveOutcome } from '../../../services/saveFile';

/**
 * 讲员自录（语音房第 2 期，设计文档 §5.5 P1；Enos 决定 3：讲员自录本期做，全体录音不做）。
 *
 *   默认关闭：12-10 决定记录是「讲员自录保持现状、不用做」；服务器设了 VOICE_SELF_RECORDING=on（recordingEnabled）才出现
 *   谁能录：讲道室里坐在麦位上的人，且主持打开了「允许讲员自录」（主持自己不用开）；宣教分享（安全模式）不许录（服务器也拒绝）
 *   录什么：只录自己的麦克风（语音已连上时就用正在发布的那条音轨，不另开麦克风）；录音只存在自己的设备上，不上传
 *   全房可见：录音期间所有人都看到「某某正在录制自己的讲道」；主持可以请停
 *   自动结束：讲员下麦、被请下、主持结束 → 本机停止录音，录到的部分照样交给讲员保存
 *   这台设备存不了文件（App 里不能分享也不能下载）→ 不提供录音，免得录了存不下来
 */

interface RecorderLike {
  start(source?: MediaStream): Promise<void>;
  stop(): Promise<CapturedRecording>;
  cancel(): void;
}

interface Props {
  stage: RoomStage;
  /** 语音已连上时给出正在发布的麦克风音轨。 */
  getMicTrack?: () => MediaStreamTrack | null;
  people: ReadonlyMap<string, StagePerson>;
  theme: RoomType;
  /** 安全模式（宣教分享）：不提供录音。 */
  safety: boolean;
  showToast: (m: string) => void;
  dark?: boolean;
  /** 测试注入。 */
  makeRecorder?: () => RecorderLike;
  save?: (file: File) => Promise<SaveOutcome>;
  canSave?: () => boolean;
}

/** 这台设备能不能把录音文件交给用户（浏览器能下载；App 里要能分享文件）。 */
export function deviceCanSaveRecording(): boolean {
  if (typeof MediaRecorder === 'undefined') return false;
  const native = Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  if (!native) return true;
  try {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'x.webm', { type: 'audio/webm' })] });
  } catch {
    return false;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');
export function recordingFileName(rec: { mimeType: string }, at = new Date()): string {
  const ext = rec.mimeType.includes('mp4') ? 'm4a' : rec.mimeType.includes('mpeg') ? 'mp3' : 'webm';
  return `讲道录音-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.${ext}`;
}
const hm = (ms: number) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

const SelfRecording: React.FC<Props> = ({
  stage, getMicTrack, people, theme, safety, showToast, dark = true,
  makeRecorder = () => new SermonRecorder(), save = saveFile, canSave = deviceCanSaveRecording,
}) => {
  const recorder = useRef<RecorderLike | null>(null);
  /** 本机开始录以后，服务器的台上状态里已经出现过「我在录」。没出现过之前不因为「不是我在录」就停（台上状态可能还没刷新）。 */
  const confirmed = useRef(false);
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 录好了但还没存下来（取消了分享 / 存失败）：留着让人再存一次。 */
  const [pending, setPending] = useState<File | null>(null);

  const v = stage.view;
  const rec = v?.stage.recording ?? null;
  const me = v?.me.userId ?? '';
  const mine = Boolean(rec && rec.userId === me);

  const keep = async (file: File): Promise<void> => {
    const r = await save(file);
    if (r === 'shared') { setPending(null); showToast('录音已交给系统保存'); return; }
    if (r === 'downloaded') { setPending(null); showToast('录音已下载到这台设备'); return; }
    setPending(file);
    showToast(r === 'cancelled' ? '录音还没保存，可以再点「保存录音」' : '这台设备没能保存录音文件');
  };

  /** 停掉本机录音并交给讲员保存。服务器那边的「正在录」由调用方处理。 */
  const finish = async (why?: string): Promise<void> => {
    const r = recorder.current;
    if (!r) return;
    recorder.current = null;
    confirmed.current = false;
    setRunning(false);
    let out: CapturedRecording;
    try { out = await r.stop(); } catch { showToast('录音没能保存下来'); return; }
    if (why) showToast(why);
    await keep(new File([out.blob], recordingFileName(out), { type: out.mimeType }));
  };

  // 服务器说我已经不在录了（下麦、被请下、主持结束）→ 本机也停
  useEffect(() => {
    if (running && mine) confirmed.current = true;
    if (running && !mine && confirmed.current) void finish('录音已停止：你已下麦，或主持结束了录音。录到的部分请保存');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, mine]);

  // 离开房间：停掉录音、尽量存下来，并告诉服务器
  useEffect(() => () => {
    const r = recorder.current;
    if (!r) return;
    recorder.current = null;
    void r.stop().then(out => save(new File([out.blob], recordingFileName(out), { type: out.mimeType }))).catch(() => {});
    void stage.send({ type: 'stop_recording' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!v) return null;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setConfirm(false);
    if (!(await runStage(stage, { type: 'start_recording' }, showToast))) { setBusy(false); return; }
    const r = makeRecorder();
    const track = getMicTrack?.() ?? null;
    try {
      await r.start(track ? new MediaStream([track]) : undefined);
    } catch {
      r.cancel();
      await runStage(stage, { type: 'stop_recording' }, () => {});
      setBusy(false);
      showToast('没能打开麦克风录音，这次没有开始录');
      return;
    }
    recorder.current = r;
    setRunning(true);
    setBusy(false);
    showToast('开始录音。全房都看得到「正在录制」');
  };

  const stopMine = async () => {
    if (busy) return;
    setBusy(true);
    await finish();
    await runStage(stage, { type: 'stop_recording' }, showToast);
    setBusy(false);
  };

  const sub = dark ? 'text-white/70' : 'text-slate-600';
  const small = `min-h-[44px] px-3 rounded-full text-sm font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;
  const canOffer = v.stage.recordingEnabled === true && theme === 'preaching' && !safety && v.me.seat !== null && !rec && canSave()
    && (v.me.isManager || v.stage.recordingAllowed === true);
  const who = rec ? (rec.userId === me ? '你' : people.get(rec.userId)?.name ?? '讲员') : '';

  return (
    <>
      {rec && (
        <div role="status" className={`rounded-2xl px-4 py-3 flex items-center gap-3 ${dark ? 'bg-rose-500/15' : 'bg-rose-50'}`}>
          <Circle size={12} className="text-rose-500 fill-current shrink-0" aria-hidden="true" />
          <p className="flex-1 min-w-0 text-sm">
            <span className="font-bold"><bdi dir="auto">{who}</bdi>正在录制自己的讲道</span>
            <span className={`block text-xs ${sub}`}>只录讲员本人的麦克风 · {hm(rec.since)} 开始</span>
          </p>
          {mine && running && <button type="button" disabled={busy} className={small} onClick={() => { void stopMine(); }}>停止并保存</button>}
          {mine && !running && (
            /* 服务器记着我在录，但这台设备上没有在录（如页面重新打开过）：如实说，并让我结束 */
            <button type="button" disabled={busy} className={small}
              onClick={() => { void runStage(stage, { type: 'stop_recording' }, showToast); }}>录音已中断，结束</button>
          )}
          {!mine && v.me.isManager && (
            <button type="button" className={small} onClick={() => { void runStage(stage, { type: 'stop_recording' }, showToast); }}>请停止录音</button>
          )}
        </div>
      )}

      {pending && (
        <div className={`rounded-2xl px-4 py-3 flex items-center gap-2 ${dark ? 'bg-white/5' : 'bg-slate-50'}`}>
          <p className="flex-1 text-sm">有一段讲道录音还没保存。</p>
          <button type="button" className={small} onClick={() => { void keep(pending); }}>保存录音</button>
          <button type="button" className={small} onClick={() => setPending(null)}>不要了</button>
        </div>
      )}

      {canOffer && (
        <button type="button" disabled={busy} className={`${small} self-start`} onClick={() => setConfirm(true)}>
          录我自己的讲道
        </button>
      )}

      {confirm && (
        <Dialog title="录自己的讲道" onClose={() => setConfirm(false)} placement="sheet" tone={dark ? 'dark' : 'light'}>
          <ul className={`text-sm list-disc pl-5 space-y-2 ${dark ? 'text-white/85' : 'text-slate-700'}`}>
            <li>只录你自己的麦克风；录音只存在你这台设备上，不上传。</li>
            <li>录音期间，全房都会看到「你正在录制自己的讲道」；主持可以请你停止。</li>
            <li>不录听众和问答：问答前请先停止录音；请戴耳机，免得外放把别人的声音录进来。</li>
            <li>下麦时录音自动停止，录到的部分会交给你保存。</li>
          </ul>
          <button type="button" disabled={busy}
            className="mt-4 w-full min-h-[48px] rounded-2xl text-base font-bold bg-rose-600 text-white disabled:opacity-50"
            onClick={() => { void start(); }}>开始录音</button>
        </Dialog>
      )}
    </>
  );
};

export default SelfRecording;
