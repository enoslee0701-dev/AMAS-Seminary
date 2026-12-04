// 把一个人在 App 里的资料整理成一个文件，交给他自己。
//
// 取两处：这台设备上属于他的（键名里有他的账号 id），和账号里由他自己写入的两份状态。
// 登录凭证不在其中。动态、代祷这些在页面上本来就看得到，这里不重复拉取。

import { getAccessToken } from './authService';
import { readServerGrowth } from './growthSyncService';
import { fetchServerPtState, isPtSyncAvailable } from './ptSyncService';

export interface MyDataFile {
  说明: string;
  导出时间: string;
  账号: Record<string, unknown>;
  这台设备上: Record<string, unknown>;
  学院服务器上: Record<string, unknown>;
}

const NAMES: Record<string, string> = {
  amas_ct_state_v2: '信仰测评与成长档案',
  amas_cp_session_v1: '未做完的测评',
  amas_faith_sync_v1: '信仰资料的保存选择',
  amas_pt_state: '口袋神学（含反思）',
  amas_course_progress: '课程进度',
  amas_course_favorites: '课程收藏',
  amas_lesson_record: '课节记录',
  amas_custom_groups: '自建群组',
  amas_chat_messages: '聊天记录',
  amas_cooperation_submissions: '事工合作表单留底',
};

const parse = (raw: string): unknown => { try { return JSON.parse(raw); } catch { return raw; } };

/** 这台设备上属于这个账号的条目。别人的、归属不明的、登录凭证都不取。 */
export function localRecordsOf(userId: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) ?? '';
    const [base, ...owner] = key.split(':');
    if (!base.startsWith('amas_') || !owner.includes(userId) || /token/i.test(base)) continue;
    const raw = localStorage.getItem(key);
    if (raw !== null) out[NAMES[base] && !(NAMES[base] in out) ? NAMES[base] : key] = parse(raw);
  }
  return out;
}

export async function collectMyData(user: { id: string; name?: string; email?: string; role?: string; degree?: string; bio?: string }): Promise<MyDataFile> {
  const server: Record<string, unknown> = {};
  if (getAccessToken()) {
    const growth = await readServerGrowth();
    server['信仰测评与成长档案'] = growth.ok ? growth.state ?? '没有保存' : '这次没有读到，请联网后重新导出';
    if (isPtSyncAvailable()) server['口袋神学进度'] = (await fetchServerPtState()) ?? '没有保存，或这次没有读到';
  }
  return {
    说明: '这是你在亚洲宣教神学院 App 里的资料。你发表的动态、评论和代祷，可以在 App 里查看和删除。',
    导出时间: new Date().toISOString(),
    账号: { 姓名: user.name, 邮箱: user.email, 学位: user.degree, 简介: user.bio },
    这台设备上: localRecordsOf(user.id),
    学院服务器上: server,
  };
}

export type SaveOutcome = 'shared' | 'downloaded' | 'copied' | 'cancelled' | 'failed';

/** 手机上用系统分享面板，浏览器里直接下载；App 里不能分享文件时改为复制。 */
export async function saveMyData(data: MyDataFile): Promise<SaveOutcome> {
  const text = JSON.stringify(data, null, 2);
  const file = new File([text], `AMAS-我的资料-${data.导出时间.slice(0, 10)}.json`, { type: 'application/json' });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  const native = Boolean((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  if (native) {   // App 内的网页视图不支持下载，点了也不会有文件
    try { await navigator.clipboard.writeText(text); return 'copied'; } catch { return 'failed'; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
