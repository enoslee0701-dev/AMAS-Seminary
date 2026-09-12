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

  /* 同步失败之后，这台设备上到底还留没留着这门课的进度 —— 看本机那份
     （services/courseProgressStore，按账号分桶）。留着就别说「会回到上次保存的
     位置」，那句话在有本机留存之后是假的；没留着才是原来那句。 */
  const localEntry = readCourseProgress()[courseId];
  const keptHere = !!localEntry;

  const tail = didNotHappen(status.reason)
    ? (keptHere
      ? '这次的进度没有同步到你的账号：这台设备上已经记下了，重开 App 还在；但换一台设备登录看不到。'
      : '这次的进度没有存到你的账号，这台设备上也没能记下，重开 App 后会回到上次保存的位置。')
    : (keptHere
      ? '账号那边是否已记上还不确定；这台设备上已经记下了，换一台设备登录可能看不到。'
      : '账号那边是否已记上还不确定，这台设备上也没能记下。');
  const head = `${failureMessage(status.reason, '保存学习进度')}${tail}`;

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
