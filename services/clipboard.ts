/**
 * 复制到剪贴板 —— **成了才说成了**。
 *
 * ## 为什么要有这一层
 *
 * 全仓原来有六处各写各的，其中五处会**说谎**：
 *
 * ```
 * navigator.clipboard.writeText(v); alert('已复制')
 *   writeText 返回的是 Promise，不等结果就报成功。写入被拒时
 *   （没有权限 / 非安全上下文 / WebView 不给）那句「已复制」照样弹 ——
 *   用户以为内容已经在剪贴板里，粘出来的却是上一次复制的东西。
 *
 * navigator.clipboard.writeText(v)      ← 没有 optional chaining
 *   某些 WebView 里 navigator.clipboard 是 undefined，这一行当场抛错：
 *   按钮点了毫无反应，连提示都没有。
 *
 * await navigator.clipboard?.writeText(v); setToast('已复制')
 *   optional chaining 不崩了，但 `await undefined` 照样落进成功分支 ——
 *   还是在没复制的情况下说「已复制」。
 * ```
 *
 * 唯一写对的是校友圈那处（try/catch + 「复制失败，请长按帖子文字手动复制」），
 * 这一层就是把那个写法收成一份，别人不必再抄第七遍。
 *
 * ## 这一层只管一件事
 *
 * 真去写，然后**如实回报成败**。怎么措辞、失败之后给什么出路，由调用方决定
 * （页面上那些内容本来就是 `select-all`，失败时让人长按手动选中是真的可行）。
 */

/** 写入剪贴板。成功 true，没有这个能力或被拒 false —— 不抛。 */
export async function copyText(value: string): Promise<boolean> {
  try {
    const api = (navigator as { clipboard?: { writeText?: (v: string) => Promise<void> } }).clipboard;
    if (typeof api?.writeText !== 'function') return false;
    await api.writeText(value);
    return true;
  } catch {
    return false;
  }
}

/** 失败时的通用说法。调用方可以自己写更贴切的，但不要说成已复制。 */
export const COPY_FAILED_HINT = '没能复制到剪贴板（这台设备不让 App 访问剪贴板），可以长按上面的文字手动选中复制。';
