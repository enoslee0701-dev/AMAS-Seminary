// 改变「信仰资料存在哪里」时，资料本身怎么跟着动。

import { getAssessmentIdentity } from './assessmentStorage';
import { writeFaithChoice } from './faithChoice';
import { adoptServerGrowth, readGrowthDoc } from './growthDoc';
import { pushGrowthNow, readServerGrowth, scheduleGrowthPush } from './growthSyncService';

export type FaithSyncResult = 'done' | 'not-saved' | 'offline';

/** 存到账号：账号里已有更新的一份就取回来，否则把这台设备的传上去。 */
export async function keepInAccount(): Promise<FaithSyncResult> {
  const owner = getAssessmentIdentity();
  if (!writeFaithChoice('account')) return 'not-saved';
  const server = await readServerGrowth();
  if (getAssessmentIdentity() !== owner) return 'done';
  if (server.state) adoptServerGrowth(server.state, owner);
  else {
    const local = readGrowthDoc();
    if (local) scheduleGrowthPush(local);
  }
  return 'done';
}

/**
 * 只留在这台设备：先把账号里那份取回来，再从账号里拿掉。
 * 没能确认账号里有什么，就什么都不动 —— 不能为了「删掉」把唯一的一份弄丢。
 *
 * 放上去的空文档不带时间，所以别的设备不会把它当成「撤销」，它们那份都还在。
 */
export async function keepOnDevice(): Promise<FaithSyncResult> {
  const owner = getAssessmentIdentity();
  const server = await readServerGrowth();
  if (getAssessmentIdentity() !== owner) return 'done';
  if (!server.ok) return 'offline';
  if (server.state) {
    adoptServerGrowth(server.state, owner);
    if (!(await pushGrowthNow({ v: 2 }))) return 'offline';
  }
  return writeFaithChoice('device', owner) ? 'done' : 'not-saved';
}
