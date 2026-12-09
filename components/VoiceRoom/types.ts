// --- VoiceRoom Types ---

/**
 * 房间主题。前 5 种是原有的；后 4 种是语音房 2.0 新增（设计文档 §4.5）。
 * 主题只存在前端（后端房间表没有主题列），所以加主题不改数据库。
 * 哪些主题此刻能开房，看 themes/catalog.ts 的 creatableThemes()。
 */
export type RoomType =
  | 'prayer' | 'praise' | 'bible' | 'preaching' | 'fellowship'
  | 'study' | 'devotion' | 'classroom' | 'mission';

export interface Room {
  id: string;
  type: RoomType;
  label: string;
  icon: any;
  color: string;
  bg: string;
  desc: string;
  action: 'voice' | 'filter';
  /**
   * 曾经用于房间卡片的「N 人在听」。该显示已移除——数值是写死的，
   * 与 room_presence 毫无关系。字段保留但**不要再用它渲染人数**：
   * 真实在线人数只能来自 presence。
   */
  participants?: number;
  isCustom?: boolean;
  hostId?: string;
  password?: string; // Room password
  /** 别人分享过来的房间设了密码（密码本身不跟着分享）。 */
  locked?: boolean;
  /** V-12 聚会形式（themes/catalog.ts 的 id，如 `prayer.relay`）。房主第一次进房时按它设台上。 */
  format?: string;
  /** V-12 房间公告（开房时填，可空）。 */
  notice?: string;
  /** V-12 房主选了在大厅「正在进行」显示。宣教分享永不显示。 */
  listed?: boolean;
  /** V-20 开房时在「高级设置」里改过的台上设置（没改就不带，按形式的默认）。房主第一次进房时用。 */
  stageConfig?: { micMode: 'free' | 'request' | 'queue' | 'invite'; seatCount: number; speakSeconds: number | null };
}

export interface BibleChapter {
  book: string;
  chapter: number;
  content: string[];
}
