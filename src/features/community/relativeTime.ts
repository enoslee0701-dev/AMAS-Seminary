// Relative-time formatter for the 校友动态 feed.
//
// The /posts endpoint returns ISO timestamps; the cards want short, friendly
// strings ("刚刚 / 12 分钟前 / 2 小时前 / 3 天前 / YYYY-MM-DD"). Keeping the
// formatter out of the network layer means we can render the right relative
// label even after the page has been open for a while — every render
// recomputes the diff against `now`.
//
// Buckets:
//   - <1 min     -> "刚刚"
//   - <60 min    -> "N 分钟前"
//   - <24 hr     -> "N 小时前"
//   - <30 days   -> "N 天前"
//   - otherwise  -> "YYYY-MM-DD" (the absolute date, in UTC since the
//                   wire format is ISO; we format from Date which uses
//                   the local TZ to keep parity with what users see in
//                   the rest of the app)
//
// `now` is injectable for deterministic tests.

const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 60 * ONE_MINUTE_MS;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;
const THIRTY_DAYS_MS = 30 * ONE_DAY_MS;

function pad2(value: number) {
  return value < 10 ? `0${value}` : String(value);
}

export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) {
    // Fall through to the original string — better to show *something*
    // than to render an empty timestamp on the card.
    return iso || '';
  }
  const diff = now.getTime() - ts;

  if (diff < ONE_MINUTE_MS) {
    return '刚刚';
  }
  if (diff < ONE_HOUR_MS) {
    const minutes = Math.floor(diff / ONE_MINUTE_MS);
    return `${minutes} 分钟前`;
  }
  if (diff < ONE_DAY_MS) {
    const hours = Math.floor(diff / ONE_HOUR_MS);
    return `${hours} 小时前`;
  }
  if (diff < THIRTY_DAYS_MS) {
    const days = Math.floor(diff / ONE_DAY_MS);
    return `${days} 天前`;
  }
  const date = new Date(ts);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
