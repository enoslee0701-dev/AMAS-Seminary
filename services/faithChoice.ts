// 信仰资料（九维测评、成长档案、服事记录与反思）存在哪里，由本人决定。
// 没问过（null）就当没同意：只留在这台设备。

import { readSlot, writeSlot } from './assessmentStorage';

export type FaithChoice = 'account' | 'device';

export function readFaithChoice(): FaithChoice | null {
  try {
    const c = (JSON.parse(readSlot('choice') ?? 'null') as { choice?: unknown } | null)?.choice;
    return c === 'account' || c === 'device' ? c : null;
  } catch { return null; }
}

/** 连同时间一起记下来。存不下返回 false，调用方要说出来。 */
export function writeFaithChoice(choice: FaithChoice, owner?: string | null): boolean {
  return writeSlot('choice', JSON.stringify({ choice, at: new Date().toISOString() }), owner);
}
