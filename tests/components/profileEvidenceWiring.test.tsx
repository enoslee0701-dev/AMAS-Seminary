// @vitest-environment happy-dom
/**
 * 记下的服侍复盘与导师观察，要真的影响下一次评估的可信度（方案 三-3 · S0-10）。
 *
 * 改之前：界面写「写入画像」「计入这些倾向的证据可信度」，
 * 但评估完成时 `scoreAssessment(level, all)` 没有把证据传进去 —— 记多少都没有作用。
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../i18n';
import ChristianProfileView from '../../components/ChristianProfileView';
import { ASSESSMENT_VERSIONS, buildStages } from '../../services/christianProfile/items';
import { appendEvidence, readChristianProfile, saveSession } from '../../services/christianProfile/store';
import { setAssessmentIdentity } from '../../services/assessmentStorage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;

const items = buildStages('quick').flatMap(s => s.items);
const answersExceptLast = items.slice(0, -1).map((it, i) => ({
  itemId: it.id, optionIndex: i % it.options.length, responseTimeMs: 4000, answeredAt: '2026-12-01T00:00:00.000Z',
}));

const complete = async () => {
  saveSession({ level: 'quick', assessmentVersion: ASSESSMENT_VERSIONS.quick, startedAt: '', updatedAt: '', answers: answersExceptLast });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(<ChristianProfileView level="quick" courses={[]} onCourseClick={() => {}} onExit={() => {}} />); });
  const click = async (re: RegExp) => {
    const b = [...host.querySelectorAll('button')].find(x => re.test(x.textContent || ''));
    if (b) await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    return !!b;
  };
  if (!(await click(/继续上次/))) throw new Error('没有出现「继续上次」');
  await click(/^(开始|继续)/);   // 阶段引导页
  const last = items[items.length - 1];
  const label = last.options[0].text;
  const option = [...host.querySelectorAll('button')].find(x => (x.textContent || '').includes(label));
  if (!option) throw new Error(`最后一题没有出现：${host.textContent?.slice(0, 120)}`);
  await act(async () => { option.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  return readChristianProfile();
};

beforeEach(() => { localStorage.clear(); setAssessmentIdentity('u1'); });
afterEach(() => { act(() => root?.unmount()); host?.remove(); localStorage.clear(); setAssessmentIdentity(null); });

describe('评估完成时读取已有的依据', () => {
  it('★ 导师观察过的倾向，可信度提高，倾向指数不变', async () => {
    const before = await complete();
    const key = before!.topOrientations[0].key;
    const score = before!.ministryOrientation[key].normalizedScore;
    expect(before!.ministryOrientation[key].confidence).not.toBe('very_high');
    act(() => root.unmount()); host.remove();

    appendEvidence({
      id: 'e1', type: 'mentor_feedback', targetOrientations: [key], polarity: 'support', strength: 'strong',
      summary: '带领稳定', source: 'mentor', observedAt: '2026-12-02', createdAt: '2026-12-02',
    });
    const after = await complete();
    expect(after!.ministryOrientation[key].confidence).toBe('very_high');
    expect(after!.ministryOrientation[key].normalizedScore).toBe(score);
  });
});
