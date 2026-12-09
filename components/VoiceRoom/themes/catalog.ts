import type { RoomType } from '../types';
import type { MicMode } from '../../../services/stageService';

/**
 * 语音房 2.0 · 主题与聚会形式目录（V-01）。设计文档 §4.4、§4.5、§5。
 *
 * 主题的名字 / 图标 / 配色只在 THEME_CONFIGS（constants.ts）一处定义；这里只补「聚会形式」：
 * 同一主题下的不同开法，决定麦位布局、上麦方式、每人发言时长。
 *
 * **只开放已接通的形式**（原则 P6 诚实）：`ready: false` 的形式要等对应的工具做完
 * （`pending` 写着在等哪一项），开房时不出现。一个主题一个能用的形式都没有，开房时整个主题都不出现。
 * 宣教分享房一律走「安全模式」（formats/missionSafety.ts：6 位密码先登记到服务器、不能分享到校友圈、不能取消密码）。
 * 关怀室（care）涉及一对一私密通话与未成年人保护，要等 Enos 定政策（§12 决定 4），不在目录里。
 */

export type SeatLayout = 'podium' | 'circle' | 'small' | 'worship';

/** §4.4 麦位布局：主持位之外的发言位数。 */
export const LAYOUT_SEATS: Record<SeatLayout, number> = { podium: 4, circle: 8, small: 4, worship: 4 };
export const LAYOUT_LABEL: Record<SeatLayout, string> = { podium: '讲台', circle: '圆桌', small: '小组', worship: '敬拜' };

export interface RoomFormat {
  /** 全局唯一，`<主题>.<形式>`。 */
  id: string;
  theme: RoomType;
  label: string;
  /** 一句话说清这一场怎么进行。 */
  desc: string;
  layout: SeatLayout;
  micMode: MicMode;
  /** 发言位数（不含主持位），1–8。 */
  seatCount: number;
  /** 排麦时每人发言秒数；null = 不计时。 */
  speakSeconds: number | null;
  ready: boolean;
  /** 还没接通时在等哪一项（给开发者看，不显示给用户）。 */
  pending?: string;
}

/** 开房、切换主题时的显示顺序（§4.5 总表顺序）。 */
export const THEME_ORDER: RoomType[] = [
  'prayer', 'praise', 'bible', 'study', 'preaching', 'fellowship', 'devotion', 'classroom', 'mission',
];

const f = (
  theme: RoomType, key: string, label: string, desc: string, layout: SeatLayout, micMode: MicMode,
  speakSeconds: number | null, ready: boolean, pending?: string,
): RoomFormat => ({
  id: `${theme}.${key}`, theme, label, desc, layout, micMode, seatCount: LAYOUT_SEATS[layout], speakSeconds, ready,
  ...(pending ? { pending } : {}),
});

export const ROOM_FORMATS: Record<RoomType, RoomFormat[]> = {
  prayer: [
    f('prayer', 'together', '同心祷告会', '按议程逐项祷告，主持请弟兄姊妹上麦', 'circle', 'request', null, true),
    f('prayer', 'relay', '接力祷告', '举手排队，轮到谁谁上麦，每人 3 分钟，到时自动请下一位', 'circle', 'queue', 180, true),
    f('prayer', 'silent', '安静祷告', '不开麦，全房一个共同计时，各自默祷，结束时一起说阿们', 'small', 'invite', null, true),
  ],
  praise: [
    f('praise', 'worship', '诗歌敬拜', '领唱带领，歌词按段同步到每个人的屏幕', 'worship', 'invite', null, true),
    f('praise', 'share', '点诗分享', '排麦上台，说一首诗歌和它对你的意义，可以清唱一段', 'worship', 'queue', 300, true),
  ],
  bible: [
    f('bible', 'together', '共读', '主持带读，跟随的人自动翻到同一处，一人朗读大家跟着看', 'circle', 'free', null, true),
    f('bible', 'rotation', '轮流读经', '经节按顺序分给台上的人，读到谁谁的经节高亮', 'circle', 'free', null, true),
    f('bible', 'memory', '背经接龙', '隐藏经文，台上的人按顺序背一节，主持确认后显示', 'circle', 'queue', null, true),
  ],
  study: [
    f('study', 'inductive', '归纳查经', '观察 → 解释 → 应用，每步一张问题卡，先安静读再分享', 'circle', 'request', null, true),
  ],
  preaching: [
    f('preaching', 'sermon', '讲道', '讲员上台，提纲同步高亮，最后文字提问与问答', 'podium', 'invite', null, true),
    f('preaching', 'lecture', '专题讲座', '讲员分享专题，听众文字提问、投「我也想问」', 'podium', 'invite', null, true),
    f('preaching', 'testimony', '见证会', '分享者排麦，每人 5 分钟，主持回应后请下一位', 'podium', 'queue', 300, true),
  ],
  fellowship: [
    f('fellowship', 'circle', '圆桌交通', '8 个麦位自由上下，像围坐聊天', 'circle', 'free', null, true),
    f('fellowship', 'icebreak', '破冰话题', '主持抽话题卡，台上轮流回答', 'circle', 'queue', 120, true),
    f('fellowship', 'thanks', '感恩分享', '在分享墙写下感恩，也可以举手上麦分享', 'circle', 'request', null, true),
  ],
  devotion: [
    f('devotion', 'morning', '晨更', '诗篇朗读 → 安静 → 感恩祷告 → 一起读主祷文', 'small', 'invite', null, true),
    f('devotion', 'lectio', '默想读经', '同一段经文读三遍，每遍后安静默想，再简短分享', 'small', 'invite', null, true),
    f('devotion', 'examen', '省察祷告', '感恩 → 求光照 → 回顾一天 → 认罪 → 展望', 'small', 'invite', null, true),
  ],
  classroom: [
    f('classroom', 'qa', '答疑时间', '学员文字提问，老师选题回答，可请提问人上麦追问', 'podium', 'request', null, true),
    f('classroom', 'reading', '读书会', '围绕一本书分享读后所得，举手上麦', 'circle', 'request', null, true),
  ],
  mission: [
    f('mission', 'field', '禾场分享', '宣教士分享近况，大家文字提问，一起为工场祷告', 'podium', 'invite', null, true),
    f('mission', 'intercede', '宣教代祷', '代祷事项上墙，台上接力为工场祷告', 'podium', 'queue', 180, true),
  ],
};

/** 某主题此刻能开的形式（只含已接通的）。 */
export function readyFormats(theme: RoomType): RoomFormat[] {
  return (ROOM_FORMATS[theme] ?? []).filter(x => x.ready);
}

/** 开房 / 切换主题时能选的主题：至少有一种已接通的形式。 */
export function creatableThemes(): RoomType[] {
  return THEME_ORDER.filter(t => readyFormats(t).length > 0);
}

export function isCreatableTheme(theme: RoomType): boolean {
  return readyFormats(theme).length > 0;
}

/** 主题的默认形式：第一种已接通的；一个都没有时 null。 */
export function defaultFormat(theme: RoomType): RoomFormat | null {
  return readyFormats(theme)[0] ?? null;
}

export function findFormat(id: string | null | undefined): RoomFormat | null {
  if (!id) return null;
  const theme = id.split('.')[0] as RoomType;
  return ROOM_FORMATS[theme]?.find(x => x.id === id) ?? null;
}

/** 此刻的台上设置对应本主题的哪一种已接通形式；对不上（主持自己调过）为 null。 */
export function matchFormat(theme: RoomType, cfg: { micMode: MicMode; seatCount: number; speakSeconds: number | null }): RoomFormat | null {
  return readyFormats(theme).find(f => f.micMode === cfg.micMode && f.seatCount === cfg.seatCount
    && (f.speakSeconds ?? null) === (cfg.speakSeconds ?? null)) ?? null;
}

/** 安静祷告的共同计时名称（SilentPrayer 按它认出「这是安静祷告」）。 */
export const SILENT_PRAYER_LABEL = '安静祷告';

/** 台上设置：上麦方式、发言麦位数、排麦时每人时长。 */
export interface StageSetup { micMode: MicMode; seatCount: number; speakSeconds: number | null }

/** 主持能选的上麦方式（管理面板、开房高级设置同一份）。 */
export const MIC_MODE_CHOICES: MicMode[] = ['request', 'free', 'queue', 'invite'];
/** 排麦时每人发言时长的选项。 */
export const SPEAK_CHOICES: { label: string; sec: number | null }[] = [
  { label: '不计时', sec: null }, { label: '1 分钟', sec: 60 }, { label: '3 分钟', sec: 180 }, { label: '5 分钟', sec: 300 },
];
/** 发言麦位数的选项（与 backend/src/stage/engine.ts 的 STAGE_LIMITS.minSeats..maxSeats 一致）。 */
export const SEAT_CHOICES: number[] = [1, 2, 3, 4, 5, 6, 7, 8];

/** 开房高级设置存在本机的房间里，进房时才用：读回来要再核一遍，不合法当没设。不排麦时不带时长。 */
export function validStageSetup(x: unknown): StageSetup | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const micMode = o.micMode as MicMode;
  if (!MIC_MODE_CHOICES.includes(micMode)) return null;
  if (typeof o.seatCount !== 'number' || !SEAT_CHOICES.includes(o.seatCount)) return null;
  const sec = o.speakSeconds ?? null;
  if (!SPEAK_CHOICES.some(c => c.sec === sec)) return null;
  return { micMode, seatCount: o.seatCount, speakSeconds: micMode === 'queue' ? (sec as number | null) : null };
}

/** 形式 → 台上设置（主持开场时发 set_config）。 */
export function stageConfigOf(format: RoomFormat): { micMode: MicMode; seatCount: number; speakSeconds: number | null } {
  return { micMode: format.micMode, seatCount: format.seatCount, speakSeconds: format.speakSeconds };
}

/**
 * 房主开房后第一次进房（V-12）：台上还是新的（revision 1，没人动过），就按开房时选的形式设台上。
 * 返回要发的 set_config；不需要（没选形式、形式不属于当前主题 / 没接通、台上已经动过、已经是这个设置）→ null。
 * 只认新台上，是为了不覆盖主持进房后自己改过的设置。
 */
export function openingConfig(
  theme: RoomType, formatId: string | undefined | null,
  stage: { revision: number; config: { micMode: MicMode; seatCount: number; speakSeconds: number | null } },
  /** V-20 开房时在「高级设置」里改过的台上设置；合法才用，否则按形式的默认。 */
  override?: unknown,
): { micMode: MicMode; seatCount: number; speakSeconds: number | null } | null {
  if (!formatId || stage.revision !== 1) return null;
  const f = findFormat(formatId);
  if (!f || f.theme !== theme || !f.ready) return null;
  const want = validStageSetup(override) ?? stageConfigOf(f);
  const c = stage.config;
  if (c.micMode === want.micMode && c.seatCount === want.seatCount && (c.speakSeconds ?? null) === (want.speakSeconds ?? null)) return null;
  return want;
}
