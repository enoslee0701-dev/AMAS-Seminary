/**
 * 入学申请 / 开具证明送到学院。
 *
 * 走已有的 `POST /api/cooperation`（公开可提交，只有管理员能看），用 `type` 区分是哪张表。
 * 不另建表、不另开接口；管理员在「我的 → 教务管理 → 收到的表单」里看。
 */
import { isBackendConfigured, submitCooperation } from './cooperationService';

export type SchoolFormKind = '入学申请' | '开具证明';

/** offline：没配服务器，根本没发；unknown：发了但没等到答复，可能已经收到。 */
export type FormDelivery = 'offline' | 'sent' | 'unknown' | 'rejected';

export const canSendToSchool = isBackendConfigured;

/** 服务端正文上限是 4000 字，超出会被截断，所以这里先按同样的上限截。 */
const MAX_MESSAGE = 4000;

export async function sendSchoolForm(
  kind: SchoolFormKind,
  who: { name: string; email: string },
  fields: readonly (readonly [label: string, value: string])[],
): Promise<FormDelivery> {
  const message = fields
    .filter(([, value]) => value.trim())
    .map(([label, value]) => `${label}：${value.trim()}`)
    .join('\n')
    .slice(0, MAX_MESSAGE);
  const r = await submitCooperation({ name: who.name.trim(), email: who.email.trim(), organization: kind, type: kind, message });
  if (r.ok === true) return 'sent';
  const { error } = r as { error: string };
  return error === 'offline' ? 'offline' : error === 'validation' ? 'rejected' : 'unknown';
}
