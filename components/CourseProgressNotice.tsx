import React, { useEffect, useState } from 'react';
import {
  getCourseProgressStatus, subscribeCourseProgress, retryCourseProgress,
  type CourseProgressStatus,
} from '../services/courseProgressSync';
import { failureMessage } from '../services/apiResult';
import { didNotHappen } from '../services/writeOutcome';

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

  const head = didNotHappen(status.reason)
    ? `${failureMessage(status.reason, '保存学习进度')}这次的进度没有存到你的账号，重开 App 后会回到上次保存的位置。`
    : `${failureMessage(status.reason, '保存学习进度')}是否已记上还不确定；重开 App 后以账号里那份为准。`;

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
