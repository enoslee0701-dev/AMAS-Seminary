import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { apiFail, apiOk } from '../../../services/apiResult';

/** 管理员看收到的表单、处理祷告室举报。两个接口早就有，原来没有任何页面用。 */
const listSubmissions = vi.fn(); const fetchPrayerReports = vi.fn(); const setShareHidden = vi.fn();
vi.mock('../../../services/cooperationService', () => ({ listSubmissions: () => listSubmissions() }));
vi.mock('../../../services/prayerRoomService', () => ({
  fetchPrayerReports: (id: string) => fetchPrayerReports(id),
  setShareHidden: (...a: unknown[]) => setShareHidden(...a),
  REPORT_REASON_LABEL: { privacy: '涉及他人隐私', spam: '广告或刷屏' },
}));

import SubmissionsDialog from '../../../components/admin/SubmissionsDialog';
import PrayerReportsDialog from '../../../components/VoiceRoom/PrayerReportsDialog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;
const text = () => document.body.textContent ?? '';
const press = (t: string) => act(async () => {
  [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === t)!.click();
});
const show = (el: React.ReactElement) => act(async () => { root.render(el); });
beforeEach(() => {
  [listSubmissions, fetchPrayerReports, setShareHidden].forEach(f => f.mockReset());
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('收到的表单', () => {
  const rows = [
    { id: '1', name: '甲', email: 'a@example.invalid', organization: '入学申请', type: '入学申请', message: '电话：123', receivedAt: 1 },
    { id: '2', name: '乙', email: 'b@example.invalid', organization: '某教会', type: '课程资源', message: '想合作', receivedAt: 2 },
  ];
  it('按类型筛选', async () => {
    listSubmissions.mockResolvedValue(apiOk(rows));
    await show(<SubmissionsDialog onClose={() => {}} />);
    expect(text()).toContain('甲'); expect(text()).toContain('某教会');
    await press('入学申请');
    expect(text()).toContain('甲'); expect(text()).not.toContain('某教会');
    await press('开具证明');
    expect(text()).toContain('还没有收到开具证明');
  });
  it('没权限或连不上：说原因，不说「还没有收到」', async () => {
    listSubmissions.mockResolvedValue(apiFail('forbidden', 403));
    await show(<SubmissionsDialog onClose={() => {}} />);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('权限');
    expect(text()).not.toContain('还没有收到');
  });
});

describe('祷告室举报', () => {
  it('隐藏之后重新读取，并通知房间刷新', async () => {
    const report = { id: 'r', shareId: 's', reason: 'spam', createdAt: 1, hidden: false, excerpt: '一段内容' };
    fetchPrayerReports.mockResolvedValueOnce(apiOk({ reports: [report] })).mockResolvedValue(apiOk({ reports: [{ ...report, hidden: true }] }));
    setShareHidden.mockResolvedValue(apiOk({ ok: true, hidden: true }));
    const changed = vi.fn();
    await show(<PrayerReportsDialog roomId="prayer_room" onClose={() => {}} onChanged={changed} />);
    expect(text()).toContain('广告或刷屏');
    await press('隐藏');
    expect(setShareHidden).toHaveBeenCalledWith('prayer_room', 's', true, '广告或刷屏');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(text()).toContain('已隐藏');
  });
});
