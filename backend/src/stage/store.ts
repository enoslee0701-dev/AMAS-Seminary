/**
 * 语音房 2.0 · Stage 的进程内存储（V-03）。
 *
 * ## 为什么在内存里
 * 设计文档 §7.2：台上状态只对「这一场」有意义；本期不改数据库；后端目前本来就只能单实例运行
 * （身份数据仍在本机 SQLite，见 realtimeDeploymentNote）。后端重启 = 本场台上清空，
 * 客户端看到的是「台上没人了」，不会出现错误的权限——语音令牌也以这里为准，重启后没人能发布。
 * 将来多实例时换成 Redis / Postgres 实现，`StageStore` 的接口不变。
 *
 * ## 职责
 *   · 每个房间一份 StageState，第一次访问时按默认配置创建；
 *   · 执行命令 → 保存 → 通知订阅者（SSE 的 `stage` 事件）→ 把副作用交给 EffectSink（LiveKit 同步，V-04）；
 *   · 周期 sweep：过期邀请、离线下麦、排麦自动换人；长时间空闲的房间从内存回收。
 */
import {
  applyCommand, createStage, isIdle, sweep,
  type Actor, type StageCommand, type StageEffect, type StageResult, type StageState,
} from './engine.js';

export type EffectSink = (roomId: string, effects: StageEffect[]) => void | Promise<void>;
export type StageListener = (s: StageState) => void;
/** 返回 null 表示「这次查不到在线名单」——此时不做离线下麦，宁可晚一点也不误踢。 */
export type OnlineLookup = (roomId: string) => Promise<ReadonlySet<string> | null>;

/** 空闲多久回收（无人在麦上、无人排队、无计时）。 */
export const STAGE_IDLE_GC_MS = 10 * 60_000;

export class StageStore {
  private readonly rooms = new Map<string, StageState>();
  private readonly listeners = new Map<string, Set<StageListener>>();
  private effectSink: EffectSink = () => {};

  constructor(private readonly clock: () => number = Date.now) {}

  setEffectSink(sink: EffectSink): void { this.effectSink = sink; }

  get(roomId: string): StageState {
    let s = this.rooms.get(roomId);
    if (!s) {
      s = createStage(roomId, this.clock());
      this.rooms.set(roomId, s);
    }
    return s;
  }

  /** 只读窥视：不存在就返回 undefined，不创建。 */
  peek(roomId: string): StageState | undefined { return this.rooms.get(roomId); }

  /** 现在内存里有台上状态的房间（LiveKit 回调按房间名反查用）。 */
  roomIds(): string[] { return [...this.rooms.keys()]; }

  apply(roomId: string, actor: Actor, cmd: StageCommand, opts: { expectedRevision?: number } = {}): StageResult {
    const r = applyCommand(this.get(roomId), actor, cmd, this.clock(), opts);
    if (r.ok && r.changed) this.commit(roomId, r.state, r.effects);
    return r;
  }

  subscribe(roomId: string, fn: StageListener): () => void {
    let set = this.listeners.get(roomId);
    if (!set) { set = new Set(); this.listeners.set(roomId, set); }
    set.add(fn);
    const mine = set;
    return () => {
      mine.delete(fn);
      if (mine.size === 0 && this.listeners.get(roomId) === mine) this.listeners.delete(roomId);
    };
  }

  /** 对内存里的每个房间做一次 sweep。只对「台上有人 / 有人排队 / 有邀请」的房间查在线名单。 */
  async sweepAll(online: OnlineLookup): Promise<void> {
    const now = this.clock();
    for (const [roomId, s] of [...this.rooms]) {
      const needsOnline = !isIdle(s) && (s.seats.some(x => x.userId) || s.queue.length > 0 || s.invites.length > 0);
      let set: ReadonlySet<string> | null = null;
      if (needsOnline) {
        try { set = await online(roomId); } catch { set = null; }
      }
      // await 期间别的请求可能改过这个房间：在最新状态上 sweep
      const latest = this.rooms.get(roomId);
      if (!latest) continue;
      const r = sweep(latest, this.clock(), set);
      if (r.ok && r.changed) this.commit(roomId, r.state, r.effects);
      const after = this.rooms.get(roomId)!;
      if (isIdle(after) && now - after.updatedAt > STAGE_IDLE_GC_MS && !this.listeners.has(roomId)) {
        this.rooms.delete(roomId);
      }
    }
  }

  /** 测试用：清空所有房间。 */
  reset(): void { this.rooms.clear(); }

  private commit(roomId: string, state: StageState, effects: StageEffect[]): void {
    this.rooms.set(roomId, state);
    for (const fn of [...(this.listeners.get(roomId) ?? [])]) {
      try { fn(state); } catch (e) { console.error('[stage] listener failed:', (e as Error).message); }
    }
    if (effects.length) {
      // 副作用失败不能让命令失败：状态已经生效，收紧权限的操作客户端也会自己停麦（设计文档 §7.4 第 6 条）
      Promise.resolve()
        .then(() => this.effectSink(roomId, effects))
        .catch(e => console.error('[stage] effect sink failed:', (e as Error).message));
    }
  }
}

/** 进程内唯一实例。 */
export const stageStore = new StageStore();
