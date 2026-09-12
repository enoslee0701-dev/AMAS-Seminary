import React, { useEffect, useState } from 'react';
import {
  getCourseProgressStatus, subscribeCourseProgress, retryCourseProgress,
  type CourseProgressStatus,
} from '../services/courseProgressSync';
import { failureMessage } from '../services/apiResult';
import { didNotHappen } from '../services/writeOutcome';
import { readCourseProgress } from '../services/courseProgressStore';

/**
 * 学习进度没能存到账号时的一行说明 + 重试。
 *
 * ## 措辞和成长档案那条**不一样**，别照搬
 *
 * 进度**没有本机持久化**：只在 React state 里，启动时从 `listMyProgress()`
 * 重灌。所以同步失败之后重开 App 进度就没了 —— 不能说「这台设备上的记录还在」，
 * 那句话在这里是假的。
 *
 * 仍然不替服务端断言：连不上 / 5xx 的时候它可能已经收下了，
 * 只能说「是否已记上还不确定」（判据见 services/writeOutcome.ts）。
 *
 * 每门课一个桶，只订阅这门课自己的状态 —— 别的课的失败不该挂在这一页。
 */
const CourseProgressNotice: React.FC<{ courseId: string }> = ({ courseId }) => {
  const [status, setStatus] = useState<CourseProgressStatus>(() => getCourseProgressStatus(courseId));
  const [retrying, setRetrying] = useState(false);

  /* 每门课一个桶（见 services/courseProgressSync.ts）——
     订阅这门课自己的那一个，别的课失败跟这一页无关。 */
  useEffect(() => {
    setStatus(getCourseProgressStatus(courseId));
    return subscribeCourseProgress(courseId, setStatus);
  }, [courseId]);

  if (status.state !== 'failed' || !status.reason) return null;

  /**
   * 这台设备上，**这一次**的进度到底存下了没有。
   *
   * 上一版只看「本机有没有这门课的记录」（`!!localEntry`）—— 那只能说明有过记录，
   * 不能说明是这一次的。反例（监督在 5cf84d9 上指出）：旧的 20% 早已落盘，
   * 这次的 40% 本机写失败、云同步也失败，记录还在 20%，界面却说「这次已经记下了，
   * 重开还在」。所以判据用**这次写入的真实结果**（`meta.localSaved`，由 App 把
   * `saveCourseProgress()` 的返回值带进来），并在失败时把设备上**实际留着的那份**
   * 报出来。
   */
  const attempted = status.meta;
  const savedThisTime = attempted?.localSaved;          // true / false / undefined(不确定)
  const kept = readCourseProgress()[courseId];
  const keptText = kept
    ? `设备上还是上一次那份（已完成 ${kept.completedLessons} 节 · ${kept.progress}%），重开 App 后回到那一份`
    : '设备上也没有这门课的进度，重开 App 后这次的进度就没了';

  /* 账号那边是「确定没记上」还是「不确定」，两句都要跟着它走：
     确定没记上 → 换台设备就是看不到；
     不确定（network / 5xx，云端可能已经收下） → 换台设备**能不能**看到也就不确定，
     不能一口咬定看不到（监督在 9abea50 上指出的那处矛盾）。
     另：这是普通 <p>，写 `**没能**` 会把星号原样显示出来 —— 不用 markdown 强调。 */
  const accountKnownMissed = didNotHappen(status.reason);
  const otherDeviceTail = accountKnownMissed
    ? '换一台设备登录看不到。'
    : '换一台设备登录能不能看到，要等这次同步的结果确认。';

  const deviceTail =
    savedThisTime === true
      ? `这次的进度已经记在这台设备上，重开 App 还在；${otherDeviceTail}`
      : savedThisTime === false
        ? `这次的进度没能记到这台设备上：${keptText}。${otherDeviceTail}`
        : `这次是否记到这台设备上不确定：${keptText}。${otherDeviceTail}`;

  const accountTail = accountKnownMissed
    ? '这次的进度没有同步到你的账号。'
    : '账号那边是否已记上还不确定。';
  const head = `${failureMessage(status.reason, '保存学习进度')}${accountTail}${deviceTail}`;

  return (
    <div
      data-testid="course-progress-notice"
      role="status"
      className="mx-4 mb-3 p-3 rounded-2xl bg-amber-50 border border-amber-100 text-[11px] text-amber-800 leading-relaxed"
    >
      <p>{head}</p>
      {status.retryable && (
        <button
          type="button"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            try { await retryCourseProgress(courseId); } finally { setRetrying(false); }
          }}
          className="mt-2 inline-flex items-center px-3.5 rounded-full bg-amber-600 text-white text-[11px] font-bold disabled:opacity-60"
          style={{ minHeight: 44, minWidth: 44, paddingTop: 12, paddingBottom: 12, marginBottom: -6 }}
        >
          {retrying ? '正在重试…' : '重试保存进度'}
        </button>
      )}
    </div>
  );
};

export default CourseProgressNotice;
