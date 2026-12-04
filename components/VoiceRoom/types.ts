// --- VoiceRoom Types ---

export type RoomType = 'prayer' | 'praise' | 'bible' | 'preaching' | 'fellowship';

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
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  duration: string;
}

export interface BibleChapter {
  book: string;
  chapter: number;
  content: string[];
}
