import React, { useEffect, useState } from 'react';
import {
  getCourseProgressStatus, subscribeCourseProgress, retryCourseProgress,
  type CourseProgressStatus,
} from '../services/courseProgressSync';
import { failureMessage } from '../services/apiResult';
import { didNotHappen } from '../services/writeOutcome';
import { readCourseProgress } from '../services/courseProgressStore';
import {
  getLocalSaveState, subscribeLocalSave, retryLocalSave, getPendingLocalSave,
  type LocalSaveState,
} from '../services/courseProgressLocalSave';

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
  /**
   * 本机那一条的状态（services/courseProgressLocalSave）。
   *
   * 它和云端那条是两件事：**没配后端 / 没登录时云端那条根本不跑**，
   * 状态停在 idle —— 本机写失败原来就这么无声无息地过去了。
   */
  const [localState, setLocalState] = useState<LocalSaveState>(() => getLocalSaveState(courseId));
  /** 补写的结果：刚刚点过重试并且成功时给一句，说的是**这一次**。 */
  const [localJustSaved, setLocalJustSaved] = useState(false);

  useEffect(() => {
    setLocalState(getLocalSaveState(courseId));
    setLocalJustSaved(false);
    return subscribeLocalSave(courseId, setLocalState);
  }, [courseId]);

  /* 每门课一个桶（见 services/courseProgressSync.ts）——
     订阅这门课自己的那一个，别的课失败跟这一页无关。 */
  useEffect(() => {
    setStatus(getCourseProgressStatus(courseId));
    return subscribeCourseProgress(courseId, setStatus);
  }, [courseId]);

  /*
   * 只有云端失败才显示是不够的：本机写失败、而云端**根本没跑**（没配后端 / 没登录）
   * 时，用户什么都看不到，学完的进度重开就回到上一次那份。
   * 所以本机失败自己也要能把这一行叫出来，并带一个真的补得回来的按钮。
   */
  const localFailed = localState === 'failed';
  const cloudFailed = status.state === 'failed' && Boolean(status.reason);
  /* `localJustSaved` 也要留着一行：用户刚**显式**点了补写，
     成功之后整块悄悄消失，他无从知道到底成没成。 */
  if (!cloudFailed && !localFailed && !localJustSaved) return null;

  if (!cloudFailed) {
    const kept = readCourseProgress()[courseId];
    const keptText = kept
      ? `设备上还是上一次那份（已完成 ${kept.completedLessons} 节 · ${kept.progress}%），重开 App 后回到那一份`
      : '设备上也没有这门课的进度，重开 App 后这次的进度就没了';
    return (
      <div
        data-testid="course-progress-notice"
        role="status"
        className="mx-4 mb-3 p-3 rounded-2xl bg-amber-50 border border-amber-100 text-[11px] text-amber-800 leading-relaxed"
      >
        {/* 只说这台设备这一件事：云端那条没跑，就不替它说任何话。 */}
        <p>{localJustSaved
          ? '这次的进度已经记在这台设备上了。'
          : `这次的进度没能记到这台设备上（可能是存储空间满了或浏览器不让存）：${keptText}。`}</p>
        {!localJustSaved && Boolean(getPendingLocalSave(courseId)) && (
          <button
            type="button"
            onClick={() => { setLocalJustSaved(retryLocalSave(courseId)); }}
            className="mt-2 inline-flex items-center px-3.5 rounded-full bg-amber-600 text-white text-[11px] font-bold"
            style={{ minHeight: 44, minWidth: 44, paddingTop: 12, paddingBottom: 12, marginBottom: -6 }}
          >
            再试一次保存到这台设备
          </button>
        )}
      </div>
    );
  }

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
      {/* 本机那份也补得回来时，给一条**只管这台设备**的路：
          原来「重试保存进度」只重推服务端，本机那份腾出空间之后也补不回来。 */}
      {localFailed && !localJustSaved && Boolean(getPendingLocalSave(courseId)) && (
        <button
          type="button"
          onClick={() => { setLocalJustSaved(retryLocalSave(courseId)); }}
          className="mt-2 mr-2 inline-flex items-center px-3.5 rounded-full bg-white border border-amber-300 text-amber-800 text-[11px] font-bold"
          style={{ minHeight: 44, minWidth: 44, paddingTop: 12, paddingBottom: 12, marginBottom: -6 }}
        >
          再试一次保存到这台设备
        </button>
      )}
      {localJustSaved && <p className="mt-1">这次的进度已经记在这台设备上了。</p>}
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
