import React, { useEffect, useState } from 'react';
import {
  getGrowthSyncStatus, subscribeGrowthSync, retryGrowthPush,
  type GrowthSyncStatus,
} from '../services/growthSyncService';
import { failureMessage } from '../services/apiResult';
import { didNotHappen } from '../services/writeOutcome';

/**
 * 成长档案没能同步到账号时的一行说明 + 一个重试。
 *
 * ## 为什么需要它
 *
 * 上报是防抖的尽力而为，失败原来一个字都不说。用户做完评估，本机存下了，
 * 换台设备登录才发现档案不在那儿 —— 既不知道为什么，也不知道怎么补。
 * 产品文档把成长档案列为**跨设备**的真实链路，所以这一步失败必须看得见。
 *
 * ## 措辞上的两条硬规矩
 *
 * ```
 * 不许说「本机丢了」   本机那份一直都在（localStorage 是即时启动的真相源）——
 *                     没同步上去和本机丢失是两回事
 * 不许替服务端断言     连不上 / 5xx 的时候它可能已经收下了，
 *                     只能说「是否已同步还不确定」（判据见 services/writeOutcome.ts）
 * ```
 *
 * 成功与「还没同步过」都不显示任何东西 —— 没有可声张的。
 */
const GrowthSyncNotice: React.FC = () => {
  const [status, setStatus] = useState<GrowthSyncStatus>(() => getGrowthSyncStatus());
  const [retrying, setRetrying] = useState(false);

  useEffect(() => subscribeGrowthSync(setStatus), []);

  if (status.state !== 'failed' || !status.reason) return null;

  const head = didNotHappen(status.reason)
    ? `${failureMessage(status.reason, '同步成长档案')}这台设备上的记录还在，但换设备可能看不到。`
    : `${failureMessage(status.reason, '同步成长档案')}是否已同步还不确定；这台设备上的记录还在。`;

  return (
    <div
      data-testid="growth-sync-notice"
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
            try { await retryGrowthPush(); } finally { setRetrying(false); }
          }}
          className="mt-2 inline-flex items-center px-3.5 rounded-full bg-amber-600 text-white text-[11px] font-bold disabled:opacity-60"
          style={{ minHeight: 44, minWidth: 44, paddingTop: 12, paddingBottom: 12, marginBottom: -6 }}
        >
          {retrying ? '正在重试…' : '重试同步'}
        </button>
      )}
    </div>
  );
};

export default GrowthSyncNotice;
