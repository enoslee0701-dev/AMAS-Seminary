import { readScoped, writeScoped, getScopedIdentity } from '../scopedLocalStore';

// AMAS · 网页版「信仰成长快速探索」(discover.html) → App 的交接
//
// discover.html（官网一份、App public/ 一份，官网是 SOURCE OF TRUTH）做完 10 题后
// 跳回 App，URL 上带着：
//   /?source=app-discover&assessment=quick-faith-v1&src=unlock&areas=bible:72,doctrine:55,…
// 本模块只做三件事：解析、校验、存下来，供成长档案入口显示「你从网页带过来的起点」。
//
// 规范要点（AMAS Christian Profile Assessment System v1.0）：
// Level 0 的 5 项初步状态**不参与** Christian Profile 评分，也不推导任何事奉倾向。
// 它是一条来源记录 / 对话起点，不是证据，因此刻意不写进 amas_ct_state_v2 的证据日志。

/**
 * 未认领的那一份：**登录之前**就落盘的原始交接结果（index.tsx 里 render 前解析
 * URL），那一刻不知道是谁做的，所以既不能判给后来登录的人，也不能丢 ——
 * 做题的人多半就是接着登录的那个人，这条转化路径是产品要的。
 */
const STORE_KEY = 'amas_discover_handoff_v1';
/** 某个账号认领之后，这份结果搬进他自己的桶（scopedLocalStore 按账号分键）。 */
const CLAIMED_KEY = 'amas_discover_handoff_claimed_v1';
/** 「我把这张未认领的卡关掉了」—— 只记在当前账号名下，别替别人关。 */
const UNCLAIMED_DISMISS_KEY = 'amas_discover_handoff_unclaimed_dismissed_v1';
/** discover.html 在同源 localStorage 留下的入口面包屑（点了哪个按钮） */
const SRC_BREADCRUMB_KEY = 'amas_discover_src';
/** 只接受这一个版本；discover.html 改题库/计分时会同时改版本号，旧参数直接丢弃 */
export const SUPPORTED_ASSESSMENT = 'quick-faith-v1';

const getRaw = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};

export const AREA_KEYS = ['bible', 'doctrine', 'devotion', 'service', 'disciple'] as const;
export type DiscoverAreaKey = (typeof AREA_KEYS)[number];

/** 与 discover.html 的 AREAS 保持一致 */
export const AREA_LABEL: Record<DiscoverAreaKey, string> = {
  bible: '圣经熟悉度',
  doctrine: '基础教义',
  devotion: '灵修实践',
  service: '事奉参与',
  disciple: '门训意识',
};

export type DiscoverLevel = '稳定' | '较稳定' | '发展中' | '需要建立';

/** 与 discover.html 的 LEVEL() 同阈值——两边显示同一个词，用户才不会觉得对不上 */
export function discoverLevel(value: number): DiscoverLevel {
  if (value >= 80) return '稳定';
  if (value >= 60) return '较稳定';
  if (value >= 40) return '发展中';
  return '需要建立';
}

export interface DiscoverArea {
  key: DiscoverAreaKey;
  /** 0–100，来自 10 道题的领域均值 */
  value: number;
  level: DiscoverLevel;
}

export interface DiscoverHandoff {
  /** website-discover（官网那份）/ app-discover（App 内那份） */
  source: string;
  assessment: string;
  /** 用户点的是哪个按钮：strip / unlock / bottom / detail / … */
  entry: string;
  areas: DiscoverArea[];
  capturedAt: string;
  /** 用户已经看过并关掉了横幅（针对**这一份**，不影响以后带回来的新结果） */
  dismissedAt?: string;
  /** 被某个账号认领的时间。未认领的那份没有这个字段。 */
  claimedAt?: string;
}

/** 解析 "bible:72,doctrine:55" —— 未知 key、超范围、重复项一律丢弃 */
export function parseAreas(raw: string): DiscoverArea[] {
  const seen = new Set<string>();
  const out: DiscoverArea[] = [];
  for (const part of raw.split(',')) {
    const [k, v] = part.split(':');
    const key = (k || '').trim() as DiscoverAreaKey;
    if (!AREA_KEYS.includes(key) || seen.has(key)) continue;
    const value = Number((v || '').trim());
    if (!Number.isFinite(value) || value < 0 || value > 100) continue;
    seen.add(key);
    out.push({ key, value: Math.round(value), level: discoverLevel(value) });
  }
  return out;
}

/** 5 项里最弱的一项——discover.html 的「下一步建议」就是照这个给的 */
export function weakestArea(areas: DiscoverArea[]): DiscoverArea | null {
  return areas.reduce<DiscoverArea | null>((min, a) => (!min || a.value < min.value ? a : min), null);
}

/**
 * 从本机字节里读回来的一份交接，逐项校验 `areas`。
 *
 * 只看「是不是非空数组」不够：里面混进一个 `null`，`discoverHandoffId` 做
 * `a.key` 就抛 —— 而 App.tsx 在初始 state 里就调 `hasPendingDiscoverHandoff()`，
 * 结果是冷启动白屏，且每次都白。坏的那一项当作没有，一项不剩就整份当作没有。
 * 只在内存里过滤，**不改写、不删除**原字节。
 */
function sanitizeHandoff(v: unknown): DiscoverHandoff | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const h = v as DiscoverHandoff;
  if (!Array.isArray(h.areas)) return null;
  const areas = (h.areas as unknown[]).flatMap((a): DiscoverArea[] => {
    if (!a || typeof a !== 'object') return [];
    const { key, value, level } = a as Partial<DiscoverArea>;
    if (!AREA_KEYS.includes(key as DiscoverAreaKey)) return [];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) return [];
    return [{ key: key as DiscoverAreaKey, value, level: typeof level === 'string' ? level : discoverLevel(value) }];
  });
  return areas.length ? { ...h, areas } : null;
}

function parseHandoff(raw: string | null): DiscoverHandoff | null {
  if (!raw) return null;
  try {
    return sanitizeHandoff(JSON.parse(raw));
  } catch {
    return null;
  }
}

function parseList(raw: string | null): DiscoverHandoff[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.flatMap(h => sanitizeHandoff(h) ?? []);
    /* 上一版把「已认领」存成单个对象。读到旧形状就当成只有一条，不丢。 */
    const one = sanitizeHandoff(v);
    return one ? [one] : [];
  } catch {
    return [];
  }
}

/**
 * 一份交接的身份。
 *
 * 上一版没有这个东西，于是「关掉」只能记成一个账号级的时间戳、「已认领」也
 * 只有一份 —— 结果是：认领并关掉之后，**后来再从网页带回来的新结果永远显示
 * 不出来**（监督 event4cda 的反例）。现在按内容推导一个稳定 id：
 * 题库版本 + 采集时间 + 五项分数。同一份重复读到还是同一个 id，
 * 换一次测评就是另一个 id。
 */
export function discoverHandoffId(h: DiscoverHandoff): string {
  const areas = (h.areas || []).map(a => `${a.key}:${a.value}`).join(',');
  return `${h.assessment || SUPPORTED_ASSESSMENT}|${h.capturedAt || ''}|${areas}`;
}

/** 这个账号认领过的那些，按认领先后排。**只增不改**，旧的不被新的覆盖。 */
export function readClaimedDiscoverHandoffs(): DiscoverHandoff[] {
  return parseList(readScoped(CLAIMED_KEY));
}

function writeClaimed(list: DiscoverHandoff[]): boolean {
  return writeScoped(CLAIMED_KEY, JSON.stringify(list));
}

/** 这个账号在未认领状态下关掉过哪些（按 id 记，不是一个时间戳）。 */
function dismissedUnclaimedIds(): string[] {
  try {
    const v = JSON.parse(readScoped(UNCLAIMED_DISMISS_KEY) || '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export interface DiscoverHandoffState {
  handoff: DiscoverHandoff;
  /**
   * 这个账号认领过没有。
   *
   * `false` 意味着**不知道是谁做的** —— 界面上只能说「这台设备上做的」，
   * 不能说「你做的」。
   */
  claimed: boolean;
  /** 这一份已经被关掉了（界面不再打扰，但记录还在）。 */
  dismissed: boolean;
}

/**
 * 现在该显示哪一份。
 *
 * ```
 * 新带进来的（未认领、这个账号没关掉、也还没认领过）   优先 —— 它是最新的结果
 * 否则：自己认领过、还没关掉的最新一份
 * 都没有：把最近的一份原样返回并标 dismissed（兼容「关掉之后记录还在」的读法）
 * ```
 */
export function readDiscoverHandoffState(): DiscoverHandoffState | null {
  const incoming = parseHandoff(getRaw(STORE_KEY));
  const claimedList = readClaimedDiscoverHandoffs();
  const incomingId = incoming ? discoverHandoffId(incoming) : '';
  const alreadyClaimed = !!incoming && claimedList.some(c => discoverHandoffId(c) === incomingId);
  const incomingDismissed = !!incoming && (
    dismissedUnclaimedIds().includes(incomingId)
    /* 没登录时没有账号可分，沿用记在这份记录自己身上的老做法 */
    || (!getScopedIdentity() && !!incoming.dismissedAt)
  );

  if (incoming && !alreadyClaimed && !incomingDismissed) {
    return { handoff: incoming, claimed: false, dismissed: false };
  }

  const liveClaimed = [...claimedList].reverse().find(c => !c.dismissedAt);
  if (liveClaimed) return { handoff: liveClaimed, claimed: true, dismissed: false };

  if (incoming) return { handoff: incoming, claimed: alreadyClaimed, dismissed: true };
  const lastClaimed = claimedList[claimedList.length - 1];
  if (lastClaimed) return { handoff: lastClaimed, claimed: true, dismissed: true };
  return null;
}

/** 兼容旧调用点：只要内容，不问归属，也不管关没关掉。 */
export function readDiscoverHandoff(): DiscoverHandoff | null {
  return readDiscoverHandoffState()?.handoff ?? null;
}

/**
 * 「这是我做的」。把那份未认领的**追加**进当前账号的清单 —— 旧的已认领内容
 * 一条不动（上一版是整份覆盖）。先写成功再删源；写不成（没登录 / 写不进去）
 * 就什么都不动，返回 false。
 */
export function claimDiscoverHandoff(): boolean {
  const incoming = parseHandoff(getRaw(STORE_KEY));
  if (!incoming) return false;
  const id = discoverHandoffId(incoming);
  const list = readClaimedDiscoverHandoffs();
  if (!list.some(c => discoverHandoffId(c) === id)) {
    list.push({ ...incoming, claimedAt: new Date().toISOString() } as DiscoverHandoff);
  }
  if (!writeClaimed(list)) return false;
  try { localStorage.removeItem(STORE_KEY); } catch { /* 删不掉也不影响：认领过的那份优先 */ }
  return true;
}

/** 有交接记录、且**这个账号**还没把它关掉 */
export function hasPendingDiscoverHandoff(): boolean {
  const st = readDiscoverHandoffState();
  return !!st && !st.dismissed;
}

/**
 * 关掉当前这一份。**只关这一份** —— 以后再带回来的新结果照样会显示
 * （上一版未认领那一路记的是一个账号级时间戳，把后面所有交接都挡住了）。
 */
export function dismissDiscoverHandoff(): void {
  const st = readDiscoverHandoffState();
  if (!st || st.dismissed) return;
  const id = discoverHandoffId(st.handoff);

  if (st.claimed) {
    const list = readClaimedDiscoverHandoffs().map(c => (
      discoverHandoffId(c) === id ? { ...c, dismissedAt: new Date().toISOString() } : c
    ));
    writeClaimed(list);
    return;
  }

  if (getScopedIdentity()) {
    const ids = dismissedUnclaimedIds();
    if (!ids.includes(id)) ids.push(id);
    writeScoped(UNCLAIMED_DISMISS_KEY, JSON.stringify(ids));
    return;
  }

  /* 没登录：那时本来就没有账号可分，记在这份记录自己身上（原行为）。 */
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...st.handoff, dismissedAt: new Date().toISOString() }));
  } catch {}
}

export function clearDiscoverHandoff(): void {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {}
}

/**
 * 冷启动时读一次 URL 参数并落盘，然后把这几个参数从地址栏抹掉
 * （否则用户刷新一次就会把同一份结果重新"带回来"一遍）。
 * 在 index.tsx 里 render 之前调用；无参数或参数不合法时返回 null 且不动已有记录。
 */
export function captureDiscoverHandoff(): DiscoverHandoff | null {
  if (typeof window === 'undefined') return null;

  let breadcrumb = '';
  try {
    breadcrumb = localStorage.getItem(SRC_BREADCRUMB_KEY) || '';
    if (breadcrumb) localStorage.removeItem(SRC_BREADCRUMB_KEY);
  } catch {}

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    return null;
  }
  const assessment = params.get('assessment') || '';
  const areasRaw = params.get('areas') || '';
  if (assessment !== SUPPORTED_ASSESSMENT || !areasRaw) return null;

  const areas = parseAreas(areasRaw);
  const source = params.get('source') || 'discover';
  const entry = params.get('src') || breadcrumb;

  // 参数已消费，从地址栏移除（含 profile —— 目前恒为空，占位给以后用）
  try {
    ['source', 'assessment', 'areas', 'src', 'profile'].forEach((k) => params.delete(k));
    const qs = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
  } catch {}

  if (!areas.length) return null;

  const handoff: DiscoverHandoff = {
    source,
    assessment,
    entry,
    areas,
    capturedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(handoff));
  } catch {}
  return handoff;
}
