/**
 * 一次写操作失败之后，**能不能断言服务端没做**。
 *
 * ## 为什么需要它
 *
 * 界面很容易顺口说出后果：「这条内容没有改动」「这次举报没有送出」
 * 「只留在这台设备上，别人看不到」。这些话在**服务端明确拒绝**时是对的，
 * 在下面这些情况下却是没有依据的断言：
 *
 * ```
 * network        请求可能已经送到并执行了，只是响应没回来
 * 5xx            服务端出错，可能已经写了一半，也可能全写完了
 * 响应读不出来    状态码是 2xx，body 解析失败 —— 那多半是**做成了**
 * ```
 *
 * 说错的代价不对称：把「可能已经发出去」说成「没有发出去」，用户会再发一遍；
 * 把「可能已删除」说成「没有改动」，用户会以为内容还在。
 *
 * ## 判据
 *
 * 只有两类敢断言没做：请求根本没发出去（没配后端地址），
 * 或者服务端明确拒绝了（401 / 403 / 501 / 408 / 429 / 其它 4xx）。其余一律算**结果不明**，
 * 界面该说「是否生效还不确定」并给一条核查的路（刷新 / 再看一眼）。
 *
 * 单独成文件而不是塞进 apiResult：那一层只负责「服务端说了什么」，
 * 这一层是「据此能不能断言后果」，两件事分开；也避免改动 apiResult
 * 影响到所有在用它的服务。
 */

import type { FailureReason } from './apiResult';

/** 这几种才敢说「服务端没做」。 */
const DEFINITELY_NOT_DONE: readonly FailureReason[] = [
  'not-configured',   // 请求压根没发出去
  'unauthorized',     // 401 —— 服务端拒了
  'forbidden',        // 403
  'not-supported',    // 501
  'rejected',         // 其它 4xx
  'rate-limited',     // 429 —— 限流挡在处理之前
  'timeout',          // 408 —— 服务端没收完请求
] as const;

/** 服务端确定没做这件事吗。false = 结果不明，不许替它断言。 */
export function didNotHappen(reason: FailureReason): boolean {
  return DEFINITELY_NOT_DONE.includes(reason);
}
