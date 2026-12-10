/**
 * 把一个文件交给用户：手机上走系统分享面板（可以存到「文件」、日历、发给自己）；浏览器里直接下载；
 * App 内的网页视图既不能分享文件、也不能下载时，如实回 unsupported，由界面告诉用户怎么办。
 * 「加到日历」（.ics）与「讲员自录」（录音文件）共用。
 */

export type SaveOutcome = 'shared' | 'downloaded' | 'cancelled' | 'unsupported';

export async function saveFile(file: File): Promise<SaveOutcome> {
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (err) { if ((err as Error).name === 'AbortError') return 'cancelled'; }
  }
  const native = Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  if (native) return 'unsupported';   // App 内的网页视图不支持下载
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}
