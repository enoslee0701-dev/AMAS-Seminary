import React from 'react';
import { readGrowthDoc } from '../../services/growthDoc';
import {
  BookOpen, Undo2, X, Search, Users, Lightbulb, Heart, Flame, Megaphone, Globe, Flag, Hammer, Wrench,
  Handshake,
} from 'lucide-react';
import { ARCHETYPES_BASE, archetypeByKey, type ArchKey, type ArchetypeBase } from '../../services/growthArchetypes';
import type { ChristianProfile } from '../../services/christianProfile/scoring';
import { type DimKey, type GiftsResult, type ServiceEntry, type Application } from './model';

/** 定制化神学的档案状态与共用小组件。 */

// ============================================================
// 十二大成长角色 — 数据与算法来自共享引擎 services/growthArchetypes.ts
// （App 各页面呈现同一套角色）。此处仅补充 UI 图标并映射引擎结果。
// ============================================================

export type ArchMeta = ArchetypeBase & { icon: React.ReactNode };

export const ARCH_ICONS: Record<ArchKey, React.ReactNode> = {
  teacher: <BookOpen size={15} />, explorer: <Search size={15} />, equipper: <Wrench size={15} />,
  shepherd: <Users size={15} />, encourager: <Lightbulb size={15} />, mercy: <Heart size={15} />,
  intercessor: <Flame size={15} />, evangelist: <Megaphone size={15} />, missionary: <Globe size={15} />,
  leader: <Flag size={15} />, builder: <Hammer size={15} />, servant: <Handshake size={15} />,
};

export const ARCHETYPES: ArchMeta[] = ARCHETYPES_BASE.map(a => ({ ...a, icon: ARCH_ICONS[a.key] }));

export interface ArchRow { a: ArchMeta; score: number; svc: number }

/** 12 项倾向排序：只来自 Christian Profile 的确定性评分；服事记录仅作证据计数。 */
export function archRowsFromProfile(cp: ChristianProfile, service: ServiceEntry[]): ArchRow[] {
  return ARCHETYPES
    .map(a => ({ a, score: cp.ministryOrientation[a.key].normalizedScore, svc: service.filter(e => e.gift === a.key).length }))
    .sort((x, y) => y.score - x.score);
}

/** “建议尝试的侍奉”：来自 Top 3 倾向的常见侍奉。 */
export function ministryMatchesFromProfile(cp: ChristianProfile): { name: string; desc: string; pct: number }[] {
  const out: { name: string; desc: string; pct: number }[] = [];
  for (const t of cp.topOrientations) {
    const a = archetypeByKey(t.key);
    for (const m of a.ministries.slice(0, 2)) if (!out.some(o => o.name === m)) out.push({ name: m, desc: `来自「${a.label}」倾向`, pct: t.score });
  }
  return out.slice(0, 4);
}

export const combinedRoleName = (rows: ArchRow[]) => rows[1].a.mod + rows[0].a.label;

export const Dots: React.FC<{ level: number; total?: number }> = ({ level, total = 5 }) => (
  <span style={{ letterSpacing: 2, fontSize: 12, color: 'rgb(var(--fg-gold-700))' }}>
    {'●'.repeat(Math.max(0, Math.min(total, level)))}
    <span style={{ color: 'rgb(var(--fg-stone-300))' }}>{'●'.repeat(Math.max(0, total - Math.min(total, level)))}</span>
  </span>
);

// ============================================================
// 档案状态
// ============================================================

export interface CTState {
  v: 2;
  tier: number;
  years: number;
  focus: DimKey | null;
  scenario: string | null;
  scores: Record<DimKey, number>;
  levels: Partial<Record<DimKey, number>>;
  completedAt: string;
  gifts?: GiftsResult;
  service?: ServiceEntry[];
  applications?: Application[];
  /** 倾向组合演变历史，组合变化时追加。 */
  roleHistory?: { combined: string; at: string }[];
  /** 新版 Christian Profile（由 services/christianProfile 写入，此处仅透传保存） */
  christianProfile?: ChristianProfile;
  profileHistory?: unknown[];
  legacy?: boolean;
}

/** 九维测评。文档里可能只有信仰成长档案，那时没有 scores，这里返回 null。 */
export const loadCT = (): CTState | null => {
  const d = readGrowthDoc();
  return d?.scores ? (d as unknown as CTState) : null;
};

export const APPLY_FAILURE: Record<'offline' | 'network' | 'validation' | 'server', string> = {
  offline: '这个版本没有连接学院的服务器，请直接联系教务。',
  network: '网络不通，请稍后再试。',
  validation: '姓名或邮箱不符合要求，请到「我的」里检查资料。',
  server: '学院的服务器暂时出错，请稍后再试。',
};

export const stageOf = (avg: number, tier: number, years: number): { name: string; level: number; desc: string } => {
  if (avg >= 78 && tier >= 2) return { name: '成熟装备者', level: 4, desc: '根基与经验兼备，接下来重在深化专项与培育他人。' };
  if (avg >= 63) return { name: '成长型服事者', level: 3, desc: '已进入带领与教导阶段，装备重点是把经验系统化。' };
  if (avg >= 47 || years >= 3) return { name: '稳定成长者', level: 2, desc: '信仰生活稳定，是建立系统根基的最佳时期。' };
  return { name: '初信扎根者', level: 1, desc: '从福音确据与读经生活开始，一步步扎根。' };
};

// ============================================================
// 视觉组件
// ============================================================

export const SectionEyebrow: React.FC<{ title: string; en: string }> = ({ title, en }) => (
  <div className="flex items-center" style={{ gap: 8, marginBottom: 12 }}>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="rgb(var(--fg-gold-500))" className="shrink-0">
      <path d="M12 1l2.4 7.2L22 10l-7.6 1.8L12 19l-2.4-7.2L2 10l7.6-1.8z" />
    </svg>
    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900, color: 'rgb(var(--fg-navy-900))', letterSpacing: '0.3px' }}>{title}</h3>
    <span
      style={{
        marginLeft: 'auto',
        fontFamily: '"Cormorant Garamond", Georgia, serif',
        fontSize: 12, fontWeight: 700, letterSpacing: '2px',
        color: 'rgb(var(--fg-slate-600))', textTransform: 'uppercase',
      }}
    >
      {en}
    </span>
  </div>
);

export const ctCard: React.CSSProperties = {
  background: 'rgb(var(--bg-white))',
  border: '1px solid rgb(var(--bd-navy-900) / .08)',
  borderRadius: 18,
  boxShadow: '0 1px 2px rgb(var(--c-slate-900) / .04), 0 2px 8px rgb(var(--c-slate-900) / .04)',
};

export interface Level4 { num: string; t: string; en: string; d: string; icon: React.ReactNode }
export const LEVELS4: Level4[] = [
  {
    num: 'Ⅰ', t: '知道', en: 'KNOW', d: '你掌握了多少关键真理与圣经知识',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 4.5C4.5 3 8 3 12 5.5c4-2.5 7.5-2.5 10-1V18c-2.5-1.5-6-1.5-10 1-4-2.5-7.5-2.5-10-1z" /><path d="M12 5.5V19" /></svg>,
  },
  {
    num: 'Ⅱ', t: '理解', en: 'UNDERSTAND', d: '你是否真正明白其含义与神学脉络',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18h6M10 21h4" /><path d="M12 3a6.5 6.5 0 0 0-4 11.6c.8.7 1.3 1.5 1.5 2.4h5a4.6 4.6 0 0 1 1.5-2.4A6.5 6.5 0 0 0 12 3z" /></svg>,
  },
  {
    num: 'Ⅲ', t: '应用', en: 'APPLY', d: '你能否将真理活出在现实生活与处境中',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21V10" /><path d="M12 10c0-4-2.5-6.5-7-7 0 4.5 2.5 7 7 7z" /><path d="M12 13c0-3.2 2-5.2 5.6-5.6 0 3.6-2 5.6-5.6 5.6z" /></svg>,
  },
  {
    num: 'Ⅳ', t: '教导', en: 'TEACH', d: '你是否能以合宜方式解释并帮助他人成长',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.2" /><path d="M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><path d="M15.5 4.5h5M15.5 8h5M17.5 11.5h3" /></svg>,
  },
];

export const GAINS = [
  {
    t: '成长画像', d: '多维度评估你的当前装备水平与优势短板',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="11" r="2.2" /><path d="M5.8 17c.5-1.9 1.7-2.9 3.2-2.9s2.7 1 3.2 2.9" /><path d="M14.5 9.5H18M14.5 13H18" /></svg>,
  },
  {
    t: '专属装备路径', d: '依你的需要，生成个性化课程与成长建议',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="19" r="2.4" /><circle cx="18" cy="5" r="2.4" /><path d="M8.4 19H15a4 4 0 0 0 0-8H9a4 4 0 0 1 0-8h6.6" /></svg>,
  },
  {
    t: '训练与专业建议', d: '获得导师推荐、实践操练与延伸学习方向',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-8 8H4l2.2-2.6A8 8 0 1 1 21 12z" /><path d="M8.5 10.5h7M8.5 14h4.5" /></svg>,
  },
];

export const FLOW_STEPS = [
  {
    n: 1, t: '背景了解', d: '建立基本信息与事奉脉络',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.6" /><path d="M5 20c.8-3.8 3.4-5.8 7-5.8s6.2 2 7 5.8" /></svg>,
  },
  {
    n: 2, t: '核心筛查', d: '评估四大层面基础掌握度',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M9 3.5V6h6V3.5" /><path d="M9 11h6M9 15h4" /></svg>,
  },
  {
    n: 3, t: '情境判断', d: '透过情境题检视应用能力',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 15a6 6 0 1 1 4 1.7L8 18z" /><path d="M17.5 14.5a5 5 0 0 1-1.6 6.1L19.5 22l-3.7-1.2" /></svg>,
  },
  {
    n: 4, t: '生成路径', d: '按作答生成你的装备路径', gold: true,
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.6" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></svg>,
  },
];

export const RADAR_AXES = ['圣经', '神学', '解经', '生命', '事奉'];
export const RADAR_LABEL_POS: [number, number][] = [[0, -95], [97, -24], [60, 88], [-60, 88], [-97, -24]];

export function radarXY(idx: number, value: number, rMax = 85): [number, number] {
  const a = ((-90 + idx * 72) * Math.PI) / 180;
  const r = (value / 100) * rMax;
  return [Math.cos(a) * r, Math.sin(a) * r];
}
export function radarRing(frac: number): string {
  return RADAR_AXES.map((_, i) => radarXY(i, frac * 100).map(n => n.toFixed(1)).join(',')).join(' ');
}

export const RadarChart: React.FC<{ values: number[] }> = ({ values }) => {
  const pts = values.map((v, i) => radarXY(i, v));
  const dataPts = pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  return (
    <svg width="176" height="176" viewBox="0 0 220 220" role="img" aria-label="成长画像雷达图">
      <defs>
        <linearGradient id="ctRadarFill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgb(var(--fg-navy-500))" stopOpacity=".62" />
          <stop offset="100%" stopColor="rgb(var(--fg-navy-900))" stopOpacity=".7" />
        </linearGradient>
        <radialGradient id="ctRadarGlow" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="rgb(var(--fg-gold-200))" stopOpacity=".22" />
          <stop offset="100%" stopColor="rgb(var(--fg-gold-200))" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform="translate(110,112)">
        <circle r="92" fill="url(#ctRadarGlow)" />
        <polygon points={radarRing(1)} fill="rgb(var(--fg-gold-50))" stroke="rgb(var(--fg-orange-200))" strokeWidth="1.6" />
        <polygon points={radarRing(0.75)} fill="rgb(var(--fg-white))" stroke="rgb(var(--fg-orange-200))" strokeWidth="1.2" />
        <polygon points={radarRing(0.5)} fill="rgb(var(--fg-gold-50))" stroke="rgb(var(--fg-gold-100))" strokeWidth="1" />
        <polygon points={radarRing(0.25)} fill="rgb(var(--fg-white))" stroke="rgb(var(--fg-gold-100))" strokeWidth="1" />
        <g stroke="rgb(var(--fg-stone-300))" strokeWidth="1">
          {RADAR_AXES.map((_, i) => {
            const [x, y] = radarXY(i, 100);
            return <line key={i} x1="0" y1="0" x2={x.toFixed(1)} y2={y.toFixed(1)} />;
          })}
        </g>
        <polygon points={dataPts} fill="url(#ctRadarFill)" stroke="rgb(var(--fg-navy-500))" strokeWidth="2.2" strokeLinejoin="round" />
        <g fill="rgb(var(--fg-white))" stroke="rgb(var(--fg-navy-500))" strokeWidth="2">
          {pts.map((p, i) => <circle key={i} cx={p[0].toFixed(1)} cy={p[1].toFixed(1)} r="3.4" />)}
        </g>
        {RADAR_AXES.map((label, i) => (
          <g key={label}>
            <text x={RADAR_LABEL_POS[i][0]} y={RADAR_LABEL_POS[i][1]} textAnchor="middle" style={{ fontSize: 12, fill: 'rgb(var(--fg-sky-900))', fontWeight: 800 }}>{label}</text>
            <text x={RADAR_LABEL_POS[i][0]} y={RADAR_LABEL_POS[i][1] + 12} textAnchor="middle" style={{ fontSize: 12, fill: 'rgb(var(--fg-gold-600))', fontWeight: 800 }}>{values[i]}</text>
          </g>
        ))}
      </g>
    </svg>
  );
};

export const SAMPLE_RADAR = [85, 72, 68, 80, 75];

/** 完整版（84 题）按钮：深蓝底 + 金字，品牌中代表「完整 / 正式」的一档，视觉重量高于金色入口。 */
export const navyBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  border: '1px solid rgb(var(--bd-gold-300) / .45)', borderRadius: 999,
  background: 'radial-gradient(90% 140% at 12% 0%, rgb(var(--bg-gold-300) / .18) 0%, rgb(var(--bg-gold-300) / 0) 46%), linear-gradient(160deg, rgb(var(--bg-navy-950)) 0%, rgb(var(--bg-navy-950)) 100%)',
  color: 'rgb(var(--fg-gold-200))', fontSize: 13, fontWeight: 800, letterSpacing: '0.3px',
  boxShadow: '0 8px 20px rgb(var(--c-navy-950) / .3), inset 0 1px 0 rgb(var(--c-white) / .1)',
  cursor: 'pointer',
};

export const goldBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 8,
  padding: '0 20px', height: 44, border: 'none', borderRadius: 999,
  background: 'linear-gradient(180deg, rgb(var(--bg-gold-200)) 0%, rgb(var(--bg-gold-400)) 100%)',
  color: 'rgb(var(--fg-navy-800))', fontSize: 13.5, fontWeight: 800, letterSpacing: '0.4px',
  boxShadow: '0 8px 18px rgb(var(--c-gold-600) / .28), inset 0 1px 0 rgb(var(--c-white) / .55)',
  cursor: 'pointer',
};

export const FooterBrand: React.FC = () => (
  <div className="flex flex-col items-center" style={{ gap: 5, marginTop: 22, color: 'rgb(var(--fg-slate-600))' }}>
    <div className="flex items-center" style={{ gap: 8 }}>
      <span style={{ width: 34, height: 1, background: 'rgb(var(--bg-slate-200))' }} />
      <span style={{ fontFamily: '"Cormorant Garamond", Georgia, serif', fontSize: 12, fontWeight: 700, letterSpacing: '3px', color: 'rgb(var(--fg-slate-600))' }}>AMAS</span>
      <span style={{ width: 34, height: 1, background: 'rgb(var(--bg-slate-200))' }} />
    </div>
    <span style={{ fontSize: 12, letterSpacing: '2px', fontWeight: 600 }}>ASIAN MISSIONARY ASSOCIATION SEMINARY</span>
  </div>
);

// ============================================================
// 一页一题答题壳（支持撤销上一题）
// ============================================================

export const QuizShell: React.FC<{
  title: string;
  cur: number;
  total: number;
  question: string;
  options: { text: string }[];
  onPick: (idx: number) => void;
  onUndo: () => void;
  canUndo: boolean;
  onExit: () => void;
  hint?: string;
  notice?: React.ReactNode;
}> = ({ title, cur, total, question, options, onPick, onUndo, canUndo, onExit, hint, notice }) => (
  <div className="fixed inset-0 z-[120] max-w-md mx-auto flex flex-col bg-slate-50 animate-fade-in">
    <div className="flex items-center px-4 bg-white border-b border-slate-200" style={{ paddingTop: 'calc(var(--safe-top) + 8px)', paddingBottom: 10 }}>
      <button onClick={onExit} aria-label="退出" className="tap p-1 -ml-2 rounded-full hover:bg-slate-100 transition">
        <X size={22} className="text-slate-500" />
      </button>
      <div className="flex-1 ml-2">
        <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'rgb(var(--fg-slate-800))' }}>{title}</p>
        <div className="rounded-full overflow-hidden" style={{ height: 4, backgroundColor: 'rgb(var(--bg-slate-100))', marginTop: 5 }}>
          <div style={{ height: '100%', width: `${Math.min(96, (cur / total) * 100)}%`, background: 'linear-gradient(90deg,rgb(var(--bg-navy-900)),rgb(var(--bg-gold-500)))', transition: 'width 0.3s ease' }} />
        </div>
      </div>
      <span className="ml-3 shrink-0" style={{ fontSize: 12, fontWeight: 700, color: 'rgb(var(--fg-slate-600))' }}>{cur + 1}/{total}</span>
    </div>

    <div className="flex-1 overflow-y-auto flex flex-col justify-center px-5" style={{ paddingBottom: 20, paddingTop: 12 }}>
      {notice && <div style={{ marginBottom: 14 }}>{notice}</div>}
      {hint && (
        <p style={{ margin: '0 0 14px', fontSize: 12, lineHeight: '18px', color: 'rgb(var(--fg-slate-600))', textAlign: 'center' }}>{hint}</p>
      )}
      <div style={{ ...ctCard, padding: '20px 18px' }}>
        <span
          style={{
            display: 'inline-block', fontSize: 12, fontWeight: 800, letterSpacing: '1px',
            color: 'rgb(var(--fg-gold-700))', background: 'rgb(var(--bg-gold-50))', border: '1px solid rgb(var(--bd-gold-500) / .28)',
            borderRadius: 999, padding: '2px 9px', marginBottom: 10,
          }}
        >
          第 {cur + 1} 题
        </span>
        <p style={{ margin: '0 0 16px', fontSize: 15.5, lineHeight: '25px', color: 'rgb(var(--fg-slate-800))', fontWeight: 700 }}>{question}</p>
        <div className="flex flex-col" style={{ gap: 9 }}>
          {options.map((o, i) => (
            <button
              key={i}
              onClick={() => onPick(i)}
              className="text-left active:scale-[0.99] transition-transform"
              style={{
                fontSize: 13.5, lineHeight: '20px', color: 'rgb(var(--fg-navy-900))', fontWeight: 600,
                border: '1.5px solid rgb(var(--bd-navy-900) / .22)', borderRadius: 13,
                padding: '12px 13px', background: 'rgb(var(--bg-slate-50))',
              }}
            >
              {o.text}
            </button>
          ))}
        </div>
      </div>
      <div className="flex justify-center" style={{ marginTop: 14 }}>
        <button
          onClick={onUndo}
          disabled={!canUndo}
          className="inline-flex items-center active:scale-95 transition disabled:opacity-35"
          style={{
            gap: 6, fontSize: 12.5, fontWeight: 700, color: 'rgb(var(--fg-slate-600))',
            border: '1px solid rgb(var(--bd-slate-200))', borderRadius: 999, padding: '8px 16px', background: 'rgb(var(--bg-white))',
          }}
        >
          <Undo2 size={14} /> 上一题
        </button>
      </div>
    </div>
  </div>
);

// ============================================================
// 组件
// ============================================================

export const CORE_DIMS: DimKey[] = ['bible', 'hermeneutics', 'theology', 'gospel', 'ministry'];
