/**
 * 「加到日历」：生成一个 .ics 日历文件（RFC 5545），交给系统日历，由用户自己的日历来提醒。
 *
 * 不新增推送依赖：预约提醒不靠服务器推送（那要再建订阅表），设计文档 §9。
 *   · 时间一律写 UTC（…Z），各家日历按用户自己的时区显示
 *   · 提前 10 分钟提醒（VALARM）
 *   · 文字转义 \ ; , 换行；每行超过 75 字节按规范折行（中文一字 3 字节，按字节算，不切断一个字）
 */

export interface IcsEvent {
  uid: string;
  title: string;
  start: number;
  durationMin?: number;
  description?: string;
  /** 提前几分钟提醒；0 = 不加提醒。 */
  alarmMin?: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function icsTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

export function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

const utf8Len = (s: string) => new TextEncoder().encode(s).length;

/** 按 75 字节折行；续行以一个空格开头（空格也算进续行的 75 字节）。 */
export function icsFold(line: string): string {
  if (utf8Len(line) <= 75) return line;
  const parts: string[] = [];
  let cur = '';
  let limit = 75;
  for (const ch of line) {
    if (utf8Len(cur + ch) > limit) {
      parts.push(cur);
      cur = '';
      limit = 74;
    }
    cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.join('\r\n ');
}

export function buildIcs(e: IcsEvent, now = Date.now()): string {
  const end = e.start + (e.durationMin ?? 60) * 60_000;
  const alarm = e.alarmMin ?? 10;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AMAS//Voice Room//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${icsEscape(e.uid)}`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(e.start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${icsEscape(e.title)}`,
    ...(e.description ? [`DESCRIPTION:${icsEscape(e.description)}`] : []),
    ...(alarm > 0 ? [
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(e.title)}`,
      `TRIGGER:-PT${alarm}M`,
      'END:VALARM',
    ] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

export type IcsOutcome = 'shared' | 'downloaded' | 'cancelled' | 'unsupported';

/**
 * 手机上用系统分享面板（可以选「日历」打开）；浏览器里直接下载 .ics；
 * App 里既不能分享文件、也不能下载时，如实回 unsupported，由界面告诉用户记下时间。
 */
export async function saveIcs(fileName: string, text: string): Promise<IcsOutcome> {
  const file = new File([text], fileName, { type: 'text/calendar' });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (err) { if ((err as Error).name === 'AbortError') return 'cancelled'; }
  }
  const native = Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  if (native) return 'unsupported';   // App 内的网页视图不支持下载
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
