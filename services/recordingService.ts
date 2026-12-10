import { apiOk, apiFail, failureFromResponse, type ApiResult } from './apiResult';
// recordingService.ts — small helper around MediaRecorder + optional backend upload.

export interface CapturedRecording {
  blob: Blob;
  durationMs: number;
  sizeBytes: number;
  mimeType: string;
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/mpeg']) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export class SermonRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startTs = 0;
  private mimeType = '';
  /** 音源是别人给的（如语音房正在发布的麦克风音轨）：停止录音时不能把它关掉。 */
  private borrowed = false;

  isRecording(): boolean {
    return Boolean(this.mediaRecorder && this.mediaRecorder.state === 'recording');
  }

  /**
   * Begin capture. Throws if mic access is denied or MediaRecorder unsupported.
   * `source`：借用已有的音轨（不再开一次麦克风）；停止时不关它。
   */
  async start(source?: MediaStream): Promise<void> {
    if (this.isRecording()) return;
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('MediaRecorder API is not available in this WebView.');
    }
    this.mimeType = pickMimeType();
    this.borrowed = Boolean(source);
    this.stream = source ?? await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];
    this.startTs = performance.now();
    this.mediaRecorder = new MediaRecorder(this.stream, this.mimeType ? { mimeType: this.mimeType } : undefined);
    this.mediaRecorder.ondataavailable = ev => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };
    this.mediaRecorder.start(1000); // emit chunks each second so we recover from refresh
  }

  /** Stop capture and return the assembled recording. Releases the mic. */
  async stop(): Promise<CapturedRecording> {
    if (!this.mediaRecorder || this.mediaRecorder.state !== 'recording') {
      throw new Error('Recorder not running.');
    }
    const recorder = this.mediaRecorder;
    const stoppedAt = performance.now();
    await new Promise<void>(resolve => {
      const done = () => { recorder.removeEventListener('stop', done); resolve(); };
      recorder.addEventListener('stop', done);
      recorder.stop();
    });
    if (!this.borrowed) this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    const blob = new Blob(this.chunks, { type: this.mimeType || 'audio/webm' });
    const out: CapturedRecording = {
      blob,
      durationMs: Math.max(0, Math.round(stoppedAt - this.startTs)),
      sizeBytes: blob.size,
      mimeType: this.mimeType || 'audio/webm',
    };
    this.chunks = [];
    return out;
  }

  /** Discard the in-progress recording and release the mic. */
  cancel(): void {
    try { this.mediaRecorder?.stop(); } catch { /* ignore */ }
    if (!this.borrowed) this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
  }
}

function backendBase(): string {
  return ((((import.meta as any).env?.VITE_API_BASE_URL) ?? '') as string).replace(/\/$/, '');
}

/** Optional backend upload. Returns the recording id on success or null if no backend / failure. */
export async function uploadRecording(
  rec: CapturedRecording,
  roomId: string,
  userId: string,
): Promise<ApiResult<{ id: string; uploadedAt: number }>> {
  const base = backendBase();
  if (!base) return apiFail('not-configured');
  try {
    const res = await fetch(`${base}/api/recordings`, {
      method: 'POST',
      headers: {
        'Content-Type': rec.mimeType,
        'X-Room-Id': roomId,
        'X-User-Id': userId,
        'X-Duration-Ms': String(rec.durationMs),
      },
      body: rec.blob,
    });
    if (!res.ok) {
      console.warn('[recordingService.upload] backend rejected:', res.status);
      return failureFromResponse(res);
    }
    /*
     * 2xx **不等于**拿到了可用的答复。
     *
     * 服务端回 200 但 body 是 `null` / `{}` / 形状不对时，原来直接
     * `apiOk(body)` —— 于是 `{ ok: true, data: null }`，界面看 `!failed(r)`
     * 就宣布「录音已上传并分享至校友圈」。**这是我上一包引进的回归**：
     * 在那之前 null 是失败。（监督 e240 实测。）
     *
     * 确认到 id 才算成功；读不出来 / 形状不对一律算**结果不明** ——
     * 录音可能真的已经存下了，只是这次答复不成形，所以不能说成没传。
     */
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      return apiFail('server-error', res.status);
    }
    /* 形参已经叫 rec（那是本机录下来的东西），这里另起名字，别盖掉它 */
    const saved = body as { id?: unknown; uploadedAt?: unknown } | null;
    if (!saved || typeof saved !== 'object' || typeof saved.id !== 'string' || saved.id === '') {
      console.warn('[recordingService.upload] 200 但响应里没有可用的 id');
      return apiFail('server-error', res.status);
    }
    return apiOk({
      id: saved.id,
      uploadedAt: typeof saved.uploadedAt === 'number' ? saved.uploadedAt : Date.now(),
    });
  } catch (err) {
    console.warn('[recordingService.upload] network error:', err);
    return apiFail('network');
  }
}

export function formatDuration(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
