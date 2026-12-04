import React, { useEffect, useRef, useState } from 'react';
import { press } from './ui/press';
import GrowthSyncNotice from './GrowthSyncNotice';
import { getAssessmentIdentity } from '../services/assessmentStorage';
import { adoptServerGrowth, commitGrowthDoc, eraseGrowthDoc, readGrowthDoc } from '../services/growthDoc';
import {
  ChevronLeft, ChevronRight, Sparkles, Target, TrendingUp, ShieldCheck, RefreshCw, BookOpen, ArrowDown,
  AlertTriangle, Trash2, X,
} from 'lucide-react';
import { Course } from '../types';
import { STOCK_PHOTOS } from '../services/stockPhotos';
import { fetchServerGrowth, isGrowthSyncAvailable } from '../services/growthSyncService';
import { readFaithChoice } from '../services/faithChoice';
import FaithSyncSetting from './FaithSyncSetting';
import PageHeader from './ui/PageHeader';
import { submitCooperation } from '../services/cooperationService';
import { ARCH_GROUPS, ARCH_DISCLAIMER, archImg, type ArchKey } from '../services/growthArchetypes';
import ChristianProfileView, { ResultPage } from './ChristianProfileView';
import { readChristianProfile, clearChristianProfile } from '../services/christianProfile/store';
import type { ChristianProfile } from '../services/christianProfile/scoring';
import type { AssessmentLevel } from '../services/christianProfile/items';
import {
  readDiscoverHandoffState, claimDiscoverHandoff, dismissDiscoverHandoff, hasPendingDiscoverHandoff,
  weakestArea, AREA_LABEL, type DiscoverHandoff,
} from '../services/christianProfile/discoverHandoff';
import {
  type DimKey, DIMS, bandText, learningBoost, SCENARIOS, type Question, BG_QUESTIONS, LADDER,
  SINGLE_QUESTIONS, type GiftKey, GIFT_LABEL, type ServiceEntry,
} from './CustomTheology/model';
import {
  ARCHETYPES, archRowsFromProfile, ministryMatchesFromProfile, type CTState, loadCT, APPLY_FAILURE,
  stageOf, SectionEyebrow, ctCard, GAINS, RadarChart, SAMPLE_RADAR, navyBtn, goldBtn, FooterBrand,
  QuizShell, CORE_DIMS,
} from './CustomTheology/parts';

/**
 * 定制化神学 — 基督徒成长档案系统（完整版）。
 *
 * 闭环：ASSESS（Christian Profile 评估）→ PROFILE（成长画像/证据等级）
 * → RECOMMEND（装备路径/事奉匹配）→ LEARN（课程完成反哺画像分数）
 * → SERVE（服事记录填充证据层 + 事奉申请）→ REASSESS。
 *
 * 答题为“一页一题”卡片式，支持随时撤销上一题（历史快照栈）。
 * 档案以版本化 JSON 存 localStorage + 后端 /api/growth/state（较新者胜）。
 * 全部评分由本地结构化引擎完成，不使用 AI。
 */

interface Props {
  onBack: () => void;
  courses: Course[];
  onCourseClick: (id: string) => void;
  user?: { name?: string; email?: string } | null;
}

interface DiagSnapshot {
  st: string;
  current: Question;
  asked: number;
}

const CustomTheologyView: React.FC<Props> = ({ onBack, courses, onCourseClick, user }) => {
  const [ct, setCt] = useState<CTState | null>(() => loadCT());
  const [mode, setMode] = useState<'home' | 'quiz' | 'serve' | 'cp' | 'cpResult'>('home');
  const [cpLevel, setCpLevel] = useState<AssessmentLevel>('quick');
  const [cp, setCp] = useState<ChristianProfile | null>(() => readChristianProfile());
  const openCp = (level: AssessmentLevel) => { setCpLevel(level); setMode('cp'); };
  /* 网页版快速探索（10 题）带过来的 5 项初步状态。只展示，不参与下面任何评分。
     **还要记住它认领了没有**：那份结果是登录之前落盘的，那一刻不知道是谁做的
     （见 services/christianProfile/discoverHandoff.ts）。没认领就不能说「你做的」。 */
  const [discoverState, setDiscoverState] = useState<{ handoff: DiscoverHandoff; claimed: boolean } | null>(
    () => (hasPendingDiscoverHandoff() ? readDiscoverHandoffState() : null),
  );
  const discover = discoverState?.handoff ?? null;
  const discoverWeakest = discover ? weakestArea(discover.areas) : null;

  // ---- 九维评估状态 ----
  const [current, setCurrent] = useState<Question | null>(null);
  const [asked, setAsked] = useState(0);
  const history = useRef<DiagSnapshot[]>([]);

  const st = useRef({
    tier: 0, years: 1, focus: null as DimKey | null, scenario: null as string | null,
    scores: {} as Partial<Record<DimKey, { total: number; weight: number }>>,
    levels: {} as Partial<Record<DimKey, number>>,
    phase: 'bg' as 'bg' | 'ladder' | 'single',
    bgIdx: 0,
    coreIdx: 0,
    ladderStep: 0,
    ladderLevelIdx: 0,
    singleIdx: 0,
    coreOrder: [] as DimKey[],
  });

  const record = (dim: DimKey, score: number, weight = 1) => {
    const cur = st.current.scores[dim] ?? { total: 0, weight: 0 };
    st.current.scores[dim] = { total: cur.total + score * weight, weight: cur.weight + weight };
  };

  const estTotal = 6 + CORE_DIMS.length * 2 + SINGLE_QUESTIONS.length;

  const startQuiz = () => {
    st.current = {
      tier: 0, years: 1, focus: null, scenario: null,
      scores: {}, levels: {}, phase: 'bg', bgIdx: 0,
      coreIdx: 0, ladderStep: 0, ladderLevelIdx: 0, singleIdx: 0,
      coreOrder: [...CORE_DIMS],
    };
    history.current = [];
    setAsked(0);
    setCurrent(BG_QUESTIONS[0]);
    setMode('quiz');
  };

  const nextQuestion = (): Question | null => {
    const S = st.current;
    if (S.phase === 'bg') {
      while (S.bgIdx < BG_QUESTIONS.length) {
        const q = BG_QUESTIONS[S.bgIdx];
        if (q.id === 'bg_scenario2' && S.scenario && S.scenario !== 'none') { S.bgIdx++; continue; }
        return q;
      }
      if (S.focus && CORE_DIMS.includes(S.focus)) {
        S.coreOrder = [S.focus, ...CORE_DIMS.filter(d => d !== S.focus)];
      }
      S.phase = 'ladder';
      S.ladderLevelIdx = S.tier >= 2 ? 1 : 0;
      return LADDER[S.coreOrder[0]][S.ladderLevelIdx];
    }
    if (S.phase === 'ladder') {
      if (S.coreIdx < S.coreOrder.length) {
        return LADDER[S.coreOrder[S.coreIdx]][S.ladderLevelIdx];
      }
      S.phase = 'single';
      return SINGLE_QUESTIONS[0];
    }
    if (S.singleIdx < SINGLE_QUESTIONS.length) return SINGLE_QUESTIONS[S.singleIdx];
    return null;
  };

  const finish = () => {
    const S = st.current;
    const full = {} as Record<DimKey, number>;
    for (const d of DIMS) {
      const acc = S.scores[d.key];
      full[d.key] = acc ? Math.round(acc.total / acc.weight) : 50;
    }
    const sc = SCENARIOS.find(x => x.id === S.scenario);
    if (sc) full[sc.boost] = Math.max(20, full[sc.boost] - 5);
    /* 在原文档上改：成长档案、证据、实验与反思都住在同一份文档里，不能重建时丢掉。 */
    const state: CTState = {
      ...(readGrowthDoc() as Partial<CTState> | null),
      v: 2, tier: S.tier, years: S.years, focus: S.focus, scenario: S.scenario,
      scores: full, levels: S.levels, completedAt: new Date().toISOString(),
    };
    setCt(commitGrowthDoc(state));
    history.current = [];
    setCurrent(null);
    setMode('home');
  };

  const answer = (optIdx: number) => {
    if (!current) return;
    const opt = current.options[optIdx];
    history.current.push({ st: JSON.stringify(st.current), current, asked });

    const S = st.current;
    if (S.phase === 'bg') {
      if (opt.tier !== undefined) S.tier = Math.max(S.tier, opt.tier);
      if (opt.years !== undefined) S.years = opt.years;
      if (opt.focus) S.focus = opt.focus;
      if (opt.scenario) S.scenario = opt.scenario === 'none' ? (S.scenario ?? null) : opt.scenario;
      S.bgIdx++;
    } else if (S.phase === 'ladder') {
      const dim = S.coreOrder[S.coreIdx];
      const score = opt.score ?? 50;
      record(dim, score, S.ladderStep === 0 ? 1 : 1.4);
      S.levels[dim] = Math.max(S.levels[dim] ?? 0, (S.ladderLevelIdx + 1));
      S.ladderStep++;
      const ladder = LADDER[dim];
      if (S.ladderStep >= 2) {
        S.coreIdx++; S.ladderStep = 0;
        S.ladderLevelIdx = S.tier >= 2 ? 1 : 0;
      } else if (score >= 70 && S.ladderLevelIdx < ladder.length - 1) {
        S.ladderLevelIdx++;
      } else if (score < 50 && S.ladderLevelIdx > 0) {
        S.ladderLevelIdx--;
      } else if (score >= 70) {
        record(dim, Math.min(100, score + 4), 0.6);
        S.coreIdx++; S.ladderStep = 0;
        S.ladderLevelIdx = S.tier >= 2 ? 1 : 0;
      } else {
        S.ladderLevelIdx = Math.min(S.ladderLevelIdx + 1, ladder.length - 1);
      }
    } else {
      if (current.dim && opt.score !== undefined) record(current.dim, opt.score, 1);
      S.singleIdx++;
    }

    setAsked(a => a + 1);
    const nq = nextQuestion();
    if (nq) setCurrent(nq); else finish();
  };

  const undo = () => {
    const snap = history.current.pop();
    if (!snap) return;
    st.current = JSON.parse(snap.st);
    setCurrent(snap.current);
    setAsked(snap.asked);
  };

  // ---- 服事记录（Phase 6 证据层） ----
  const [serveGift, setServeGift] = useState<string>('servant');
  const [serveRole, setServeRole] = useState('');
  const [serveNote, setServeNote] = useState('');

  const openServe = () => {
    setServeGift(cp ? cp.topOrientations[0].key : 'servant');
    setServeRole(''); setServeNote('');
    setMode('serve');
  };

  const saveServe = () => {
    if (!ct || !serveRole.trim()) return;
    const entry: ServiceEntry = { gift: serveGift, role: serveRole.trim().slice(0, 40), note: serveNote.trim().slice(0, 200), at: new Date().toISOString() };
    const next: CTState = { ...ct, service: [...(ct.service ?? []), entry] };
    setCt(commitGrowthDoc(next));
    setMode('home');
  };

  // ---- 事奉申请（Phase 7） ----
  const [applyBusy, setApplyBusy] = useState<string | null>(null);
  const applyMinistry = async (roleName: string, pct: number) => {
    if (!ct) return;
    if (ct.applications?.some(a => a.role === roleName)) return;
    if (!user?.name || !user.email) { window.alert('请先登录，再提交事奉申请。'); return; }
    if (!window.confirm(`向教务提交「${roleName}」的事奉申请意向吗？同工会与你联系确认。`)) return;
    setApplyBusy(roleName);
    try {
      const r = await submitCooperation({
        name: user.name,
        email: user.email,
        organization: 'AMAS App · 定制化神学',
        type: '事奉申请',
        message: `【成长档案·事奉申请】角色：${roleName}（匹配度 ${pct}%）。来自信仰成长档案的事奉倾向匹配。`,
      });
      /* 送到了才记「已申请」。没送到还记上，学员会一直等一个不会来的联系。 */
      if (r.ok === false) { window.alert(`申请没有提交成功：${APPLY_FAILURE[r.error]}`); return; }
      const next: CTState = { ...ct, applications: [...(ct.applications ?? []), { role: roleName, at: new Date().toISOString() }] };
      setCt(commitGrowthDoc(next));
      window.alert('申请已提交，教务同工会与你联系。');
    } finally {
      setApplyBusy(null);
    }
  };

  // ---- 撤销评估 / 时间 ----
  const clearDiagnosis = () => {
    if (!window.confirm('确定撤销评估吗？九维测评、信仰成长档案、服事记录与反思会从这台设备和你的账号里一起清除，不能恢复。')) return;
    eraseGrowthDoc();
    setCt(null); setCp(null);
  };
  const fmtTime = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };

  // ---- 跨设备同步 ----
  useEffect(() => {
    if (readFaithChoice() === 'device') return;
    let cancelled = false;
    /* 发起那一刻把身份记下来。请求在途期间可能换了人（登出再登录不一定
       会让这个视图卸载），那时这份档案属于**发起时的那个身份**，
       不能写进现在登录的这一位。带着 owner 走，身份变了就自动放弃。 */
    const owner = getAssessmentIdentity();
    void fetchServerGrowth<unknown>().then(server => {
      if (cancelled || adoptServerGrowth(server, owner) !== 'adopted') return;
      setCt(loadCT()); setCp(readChristianProfile());
    });
    return () => { cancelled = true; };
  }, []);

  const askWhere = Boolean(ct || cp) && isGrowthSyncAvailable() && readFaithChoice() === null;

  // ---- 倾向组合演变历史：Christian Profile 的 Top 组合变化时追加一条 ----
  const [roleDetail, setRoleDetail] = useState<ArchKey | null>(null);
  const swipeX = useRef(0);
  const swipeY = useRef(0);
  useEffect(() => {
    if (!cp || !ct) return;
    const combined = cp.multiBlend ? '多元事奉组合' : cp.combinedLabel;
    const hist = ct.roleHistory ?? [];
    if (hist.length && hist[hist.length - 1].combined === combined) return;
    const next: CTState = { ...ct, roleHistory: [...hist, { combined, at: cp.completedAt }] };
    setCt(commitGrowthDoc(next, { touch: false }));
  }, [cp, ct]);

  // ---- 画像派生（含学习反哺） ----
  const derive = (s: CTState) => {
    const { boost, count: learnedCount } = learningBoost(courses);
    const entries = DIMS.map(d => ({
      meta: d,
      base: s.scores[d.key],
      boost: boost[d.key],
      score: Math.min(100, s.scores[d.key] + boost[d.key]),
    }));
    const sortedAsc = [...entries].sort((a, b) => a.score - b.score);
    const weak = sortedAsc.slice(0, 3);
    const strong = [...entries].sort((a, b) => b.score - a.score).filter(e => e.score >= 72).slice(0, 3);
    const avg = Math.round(entries.reduce((t, e) => t + e.score, 0) / entries.length);
    const stage = stageOf(avg, s.tier, s.years);

    const risks: string[] = [];
    const sc = (k: DimKey) => entries.find(e => e.meta.key === k)!.score;
    if (s.tier >= 2 && sc('gospel') < 62) risks.push('你已在带领/教导岗位，但福音根基维度偏低——恩典与行为关系的偏差会直接进入你的教导，建议优先补强救恩论。');
    if (s.tier >= 2 && sc('hermeneutics') < 58) risks.push('你有教导责任，但解经流程尚不稳固，信息容易偏离经文原意，建议尽快完成释经基础训练。');
    if (s.scenario === 'cult' && sc('apologetics') < 60) risks.push('你正面对异端处境，而护教分辨能力还不足以应对，请优先完成处境任务，必要时寻求教牧同工支持。');
    if (s.tier <= 1 && sc('ministry') >= 80) risks.push('你的服事负担超前于目前的装备阶段，建议先夯实根基再扩大服事范围，避免服事透支。');

    const pathDims: typeof weak = [];
    if (s.focus) pathDims.push(entries.find(e => e.meta.key === s.focus)!);
    for (const w of weak) if (!pathDims.some(p => p.meta.key === w.meta.key)) pathDims.push(w);
    const scenario = SCENARIOS.find(x => x.id === s.scenario) ?? null;
    return { entries, strong, weak, avg, stage, risks, scenario, learnedCount, path: pathDims.slice(0, 3) };
  };

  const courseById = (id: string) => courses.find(c => c.id === id);

  const Bar: React.FC<{ label: string; score: number; highlight?: boolean; boosted?: boolean }> = ({ label, score, highlight, boosted }) => (
    <div className="flex items-center" style={{ gap: 10 }}>
      <span className="shrink-0" style={{ width: 58, fontSize: 12, fontWeight: 600, color: highlight ? '#9A1239' : '#475467' }}>{label}</span>
      <div className="flex-1 rounded-full overflow-hidden" style={{ height: 8, backgroundColor: '#EEF1F5' }}>
        <div
          className="h-full rounded-full"
          style={{
            width: `${score}%`,
            background: highlight
              ? 'linear-gradient(90deg,#C2410C,#F59E0B)'
              : score >= 70
                ? 'linear-gradient(90deg,#04285F,#2563EB)'
                : 'linear-gradient(90deg,#C99A45,#E8C98C)',
            transition: 'width 0.6s ease',
          }}
        />
      </div>
      <span className="shrink-0 text-right flex items-center justify-end" style={{ width: 34, fontSize: 12, fontWeight: 800, color: '#1F2A37', gap: 2 }}>
        {score}{boosted && <TrendingUp size={9} color="#137A4F" />}
      </span>
    </div>
  );

  // ================= 答题模式（一页一题 + 撤销） =================

  if (mode === 'quiz' && current) {
    return (
      <QuizShell
        title="信仰基础与装备画像"
        cur={asked}
        total={estTotal}
        question={current.text}
        options={current.options}
        onPick={answer}
        onUndo={undo}
        canUndo={history.current.length > 0}
        onExit={() => setMode('home')}
        hint={asked === 0 ? '按真实情况选择即可 · 答得好会自动追问更深的问题' : undefined}
        notice={
          <div
            className="flex items-start"
            style={{
              gap: 12, padding: '13px 14px',
              background: 'linear-gradient(180deg, #FFFDF8 0%, #FBF5E9 100%)',
              border: '1px solid rgba(201,154,69,0.28)', borderRadius: 16,
              boxShadow: '0 1px 2px rgba(16,24,40,.04)',
            }}
          >
            <div
              className="shrink-0 flex items-center justify-center"
              style={{ width: 34, height: 34, borderRadius: 11, background: 'linear-gradient(160deg, #0F2E6B, #071F4E)', color: '#E8C98C', boxShadow: '0 6px 14px rgba(7,31,78,.22)' }}
            >
              <ShieldCheck size={16} strokeWidth={1.9} />
            </div>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.8, color: '#7A6A45', fontWeight: 500 }}>
              本评估依据 <b style={{ color: '#5C4A1E' }}>AMAS 神学与门训框架</b>设计，帮助你认识当前的信仰基础、成长状态与装备需要。结果用于成长与装备参考，不作为个人价值、属灵程度或教会任职资格的判断。
            </p>
          </div>
        }
      />
    );
  }

  if (mode === 'cp') {
    return (
      <ChristianProfileView
        level={cpLevel}
        courses={courses}
        onCourseClick={onCourseClick}
        onExit={() => { setCp(readChristianProfile()); setCt(loadCT()); setMode('home'); }}
        onCompleted={p => { setCp(p); setCt(loadCT()); }}
      />
    );
  }
  if (mode === 'cpResult' && cp) {
    return (
      <ResultPage
        p={cp}
        courses={courses}
        onCourseClick={onCourseClick}
        onExit={() => setMode('home')}
        onRestart={() => openCp(cp.level)}
      />
    );
  }
  // ================= 服事记录 =================

  if (mode === 'serve') {
    return (
      <div className="fixed inset-0 z-[120] max-w-md mx-auto flex flex-col bg-slate-50 animate-fade-in">
        <div className="flex items-center px-4 bg-white border-b border-slate-200" style={{ paddingTop: 'calc(var(--safe-top) + 8px)', paddingBottom: 10 }}>
          <button onClick={() => setMode('home')} aria-label="返回" className="tap p-2.5 -ml-3 rounded-full hover:bg-slate-100 transition">
            <ChevronLeft size={24} className="text-slate-900" />
          </button>
          <p className="ml-2" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#1F2A37' }}>记录一次实际服事</p>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-5">
          <div style={{ ...ctCard, padding: '18px 16px' }}>
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, color: '#22345E' }}>这次服事主要属于哪一项事奉倾向？</p>
            <div className="flex flex-wrap" style={{ gap: 7, marginBottom: 16 }}>
              {ARCHETYPES.map(g => (
                <button
                  key={g.key}
                  onClick={() => setServeGift(g.key)}
                  className="active:scale-95 transition"
                  style={{
                    fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '6px 12px',
                    border: serveGift === g.key ? '1.5px solid #04285F' : '1px solid #E2E5EB',
                    background: serveGift === g.key ? '#04285F' : '#FFFFFF',
                    color: serveGift === g.key ? '#E8C98C' : '#475467',
                  }}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, color: '#22345E' }}>服事内容 *</p>
            <input aria-label="服事内容"
              value={serveRole}
              onChange={e => setServeRole(e.target.value)}
              placeholder="例如：带领周三小组查经"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-900"
              style={{ fontSize: 13.5, padding: '10px 12px', marginBottom: 14 }}
            />
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, color: '#22345E' }}>简单反思（可选）</p>
            <textarea aria-label="简单反思（可选）"
              value={serveNote}
              onChange={e => setServeNote(e.target.value)}
              placeholder="进行得如何？哪里顺利、哪里吃力？"
              rows={3}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-900"
              style={{ fontSize: 13.5, padding: '10px 12px', resize: 'none' }}
            />
            <button
              onClick={saveServe}
              disabled={!serveRole.trim()}
              className="w-full active:scale-[0.98] transition disabled:opacity-40"
              style={{ ...goldBtn, justifyContent: 'center', marginTop: 16 }}
            >
              保存服事记录
            </button>
            <p style={{ margin: '10px 0 0', fontSize: 12, color: '#667085', lineHeight: '16px' }}>
              服事记录会成为信仰成长档案的实践证据（Evidence），并解锁档案的服事验证模块。导师/同工的正式反馈功能将在教会后台开通后加入。
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ================= 角色详情页 =================

  if (roleDetail) {
    const a = ARCHETYPES.find(x => x.key === roleDetail)!;
    const grp = ARCH_GROUPS.find(x => x.key === a.group)!;
    // 相邻倾向：可用按钮或左右滑动直接切换，不必返回列表
    const curIdx = ARCHETYPES.indexOf(a);
    const stepRole = (d: number) => setRoleDetail(ARCHETYPES[(curIdx + d + ARCHETYPES.length) % ARCHETYPES.length].key);
    const prevA = ARCHETYPES[(curIdx - 1 + ARCHETYPES.length) % ARCHETYPES.length];
    const nextA = ARCHETYPES[(curIdx + 1) % ARCHETYPES.length];
    let myScore: number | null = null;
    let myRank = 0;
    const detailPrelim = !!cp && cp.level === 'quick';
    if (cp) {
      const rows = archRowsFromProfile(cp, ct?.service ?? []);
      myRank = rows.findIndex(r => r.a.key === a.key) + 1;
      myScore = rows[myRank - 1].score;
    }
    const num = String(ARCHETYPES.indexOf(a) + 1).padStart(2, '0');
    return (
      <div className="fixed inset-0 z-[120] max-w-md mx-auto flex flex-col bg-slate-50 animate-fade-in">
        <div className="flex items-center px-4 bg-white border-b border-slate-200" style={{ paddingTop: 'calc(var(--safe-top) + 8px)', paddingBottom: 10 }}>
          <button onClick={() => setRoleDetail(null)} aria-label="返回" className="tap p-2.5 -ml-3 rounded-full hover:bg-slate-100 transition">
            <ChevronLeft size={24} className="text-slate-900" />
          </button>
          <p className="ml-2 flex-1 min-w-0 truncate" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#1F2A37' }}>{num} {a.label}</p>
          <span className="shrink-0" style={{ fontSize: 12, fontWeight: 800, letterSpacing: '1px', color: '#8A6519', background: '#FBF6EA', border: '1px solid rgba(201,154,69,.28)', borderRadius: 999, padding: '3px 9px', marginRight: 6 }}>
            {grp.cn}
          </span>
        </div>
        <div
          key={a.key}
          className="flex-1 overflow-y-auto px-4 py-4 animate-fade-in"
          style={{ paddingBottom: 30 }}
          onTouchStart={e => { swipeX.current = e.touches[0].clientX; swipeY.current = e.touches[0].clientY; }}
          onTouchEnd={e => {
            const dx = e.changedTouches[0].clientX - swipeX.current;
            const dy = e.changedTouches[0].clientY - swipeY.current;
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) stepRole(dx < 0 ? 1 : -1);
          }}
        >
          <div className="relative">
            <img
              src={archImg(a.key)}
              alt={a.label}
              style={{ width: '100%', borderRadius: 18, border: '1px solid rgba(20,40,90,0.10)', boxShadow: '0 8px 20px rgba(16,24,40,.10)', display: 'block' }}
            />
            {([[-1, prevA, 'left'], [1, nextA, 'right']] as const).map(([dir, target, side]) => (
              <button
                key={side}
                onClick={() => stepRole(dir)}
                aria-label={`${dir < 0 ? '上一个' : '下一个'}倾向：${target.label}`}
                title={target.label}
                className="tap absolute flex items-center justify-center active:scale-90 transition"
                style={{
                  [side]: 10, top: '50%', transform: 'translateY(-50%)',
                  width: 38, height: 38, borderRadius: '50%',
                  background: 'rgba(255,255,255,0.94)',
                  border: '1px solid rgba(20,40,90,0.12)',
                  boxShadow: '0 3px 12px rgba(16,24,40,.22)',
                  backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)',
                }}
              >
                {dir < 0 ? <ChevronLeft size={21} color="#04285F" /> : <ChevronRight size={21} color="#04285F" />}
              </button>
            ))}
            <span
              className="absolute"
              style={{
                left: '50%', bottom: 12, transform: 'translateX(-50%)',
                fontSize: 12, fontWeight: 800, color: '#33456F',
                background: 'rgba(255,255,255,0.9)', border: '1px solid rgba(20,40,90,0.1)',
                borderRadius: 999, padding: '3px 11px',
              }}
            >
              {curIdx + 1} / {ARCHETYPES.length}
            </span>
          </div>

          {myScore !== null && (
            <div className="flex items-center" style={{ gap: 10, marginTop: 12, padding: '11px 14px', background: 'linear-gradient(160deg, #0B2450 0%, #071A3C 100%)', borderRadius: 14, border: '1px solid rgba(232,201,140,.22)' }}>
              <Sparkles size={15} color="#F2D493" className="shrink-0" />
              <p style={{ margin: 0, fontSize: 12, color: 'rgba(233,238,248,.92)', lineHeight: 1.7 }}>
                你在这一维度的当前<b style={{ color: '#F2D493' }}>倾向指数 {myScore}</b>，
                在你 12 项倾向中排第 <b style={{ color: '#F2D493' }}>{myRank}</b> 位
                {myRank === 1 ? '——这是你目前最明显的倾向。' : myRank === 2 ? '——这是你的次要倾向。' : '。'}
                {detailPrelim && '（精简版画像，完成完整版信仰成长档案后更新）'}
              </p>
            </div>
          )}

          <div style={{ ...ctCard, padding: '15px 16px', marginTop: 12 }}>
            <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 800, letterSpacing: '1.5px', color: '#C1A76A' }}>CORE MOTIVATION · 核心动机</p>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: '#14295A', lineHeight: 1.7 }}>“{a.core}。”</p>
            <p style={{ margin: '6px 0 0', fontSize: 12, color: '#667085', lineHeight: 1.7 }}>{grp.q}</p>
          </div>

          <div style={{ ...ctCard, padding: '15px 16px', marginTop: 10 }}>
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, color: '#137A4F' }}>✦ 常见优势</p>
            <div className="flex flex-wrap" style={{ gap: 6, marginBottom: 13 }}>
              {a.strengths.map(s => (
                <span key={s} style={{ fontSize: 12, fontWeight: 700, color: '#0F5138', background: '#EDFAF3', border: '1px solid #C7EDDA', borderRadius: 999, padding: '4px 11px' }}>{s}</span>
              ))}
            </div>
            <p style={{ margin: '0 0 5px', fontSize: 12, fontWeight: 800, color: '#B42318' }}>✦ 潜在盲点</p>
            {a.risks.map(r => (
              <p key={r} style={{ margin: '0 0 3px', fontSize: 12.5, color: '#475467', lineHeight: '19px' }}>· {r}</p>
            ))}
          </div>

          <div style={{ ...ctCard, padding: '15px 16px', marginTop: 10 }}>
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, color: '#22345E' }}>✦ 适合探索的侍奉</p>
            <div className="flex flex-wrap" style={{ gap: 6, marginBottom: 13 }}>
              {a.ministries.map(m => (
                <span key={m} style={{ fontSize: 12, fontWeight: 700, color: '#04285F', background: '#F8FAFF', border: '1px solid rgba(4,40,95,.22)', borderRadius: 999, padding: '4px 11px' }}>{m}</span>
              ))}
            </div>
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, color: '#8A6519' }}>✦ 推荐装备方向</p>
            <div className="flex flex-wrap" style={{ gap: 6 }}>
              {a.equip.map(e => (
                <span key={e} style={{ fontSize: 12, fontWeight: 700, color: '#7A5A16', background: '#FBF6EA', border: '1px solid rgba(201,154,69,.3)', borderRadius: 999, padding: '4px 11px' }}>{e}</span>
              ))}
            </div>
          </div>

          {!cp && (
            <button
              onClick={() => { setRoleDetail(null); openCp('quick'); }}
              className="w-full active:scale-[0.98] transition"
              style={{ ...goldBtn, justifyContent: 'center', marginTop: 14, fontSize: 12.5, whiteSpace: 'nowrap' }}
            >
              完成精简版画像，看这一维度在你身上的表现
              <ChevronRight size={15} strokeWidth={2.6} />
            </button>
          )}

          <div style={{ ...ctCard, padding: '12px 12px 10px', marginTop: 12 }}>
            <p style={{ margin: '0 0 8px', fontSize: 12, fontWeight: 800, color: '#667085' }}>切换查看其他倾向</p>
            <div className="grid grid-cols-4" style={{ gap: 7 }}>
              {ARCHETYPES.map(x => (
                <button
                  key={x.key}
                  onClick={() => setRoleDetail(x.key)}
                  className="active:scale-95 transition"
                  style={{ padding: 0, border: x.key === a.key ? '1.5px solid rgba(201,154,69,.7)' : '1px solid #ECEEF2', borderRadius: 10, overflow: 'hidden', background: x.key === a.key ? '#FBF6EA' : '#FFF' }}
                >
                  <img src={archImg(x.key)} alt={x.label} loading="lazy" style={{ width: '100%', display: 'block' }} />
                  <span style={{ display: 'block', fontSize: 12, fontWeight: 800, color: x.key === a.key ? '#8A6519' : '#475467', padding: '3px 0' }}>{x.label}</span>
                </button>
              ))}
            </div>
          </div>

          <p style={{ margin: '14px 2px 0', fontSize: 12, color: '#667085', lineHeight: '16px' }}>
            {ARCH_DISCLAIMER}
          </p>
        </div>
      </div>
    );
  }

  // ================= 主页 =================

  const portrait = ct ? derive(ct) : null;

  // 12 项事奉倾向画廊：嵌在 Christian Profile 卡内（同一板块，不分割）
  const orientationGallery = (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed #EEEAE0' }}>
      <div className="flex items-baseline" style={{ gap: 8, marginBottom: 4 }}>
        <span style={{ fontSize: 12.5, fontWeight: 900, color: '#172A57' }}>探索 12 项事奉倾向</span>
        <span style={{ marginLeft: 'auto', fontFamily: '"Cormorant Garamond", Georgia, serif', fontSize: 12, fontWeight: 700, letterSpacing: '2px', color: '#667085', textTransform: 'uppercase' }}>Ministry Orientation</span>
      </div>
      <p style={{ margin: '0 0 8px', fontSize: 12, color: '#667085', lineHeight: 1.65 }}>每个人都有全部 12 项倾向，只是强弱组合不同。指数表示这个方向当前有多明显，指数低不代表不适合。点击卡片了解每一项。</p>
      <div
        className="flex overflow-x-auto"
        style={{ gap: 8, margin: '0 -16px', padding: '2px 16px 6px', scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch' }}
      >
        {ARCHETYPES.map(a => (
          <button
            key={a.key}
            onClick={() => setRoleDetail(a.key)}
            className="tap shrink-0 active:scale-[0.98] transition-transform"
            style={{ padding: 0, border: 'none', background: 'none', scrollSnapAlign: 'start', cursor: 'pointer' }}
            aria-label={`查看${a.label}说明`}
          >
            <img src={archImg(a.key)} alt={`${a.label} ${a.en}`} loading="lazy" style={{ width: 132, borderRadius: 12, display: 'block', border: '1px solid rgba(20,40,90,0.10)', boxShadow: '0 3px 10px rgba(16,24,40,.08)' }} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap" style={{ gap: 5, marginTop: 6 }}>
        {ARCH_GROUPS.map(g => (
          <span key={g.key} style={{ fontSize: 12, fontWeight: 800, color: '#8A6519', background: '#FBF6EA', border: '1px solid rgba(201,154,69,.28)', borderRadius: 999, padding: '2px 8px' }}>
            {g.cn} · {ARCHETYPES.filter(a => a.group === g.key).map(a => a.label).join(' / ')}
          </span>
        ))}
      </div>
    </div>
  );
  const radarVals = portrait ? [
    portrait.entries.find(e => e.meta.key === 'bible')!.score,
    Math.round((portrait.entries.find(e => e.meta.key === 'theology')!.score + portrait.entries.find(e => e.meta.key === 'gospel')!.score) / 2),
    portrait.entries.find(e => e.meta.key === 'hermeneutics')!.score,
    Math.round((portrait.entries.find(e => e.meta.key === 'life')!.score + portrait.entries.find(e => e.meta.key === 'church')!.score) / 2),
    Math.round((portrait.entries.find(e => e.meta.key === 'ministry')!.score + portrait.entries.find(e => e.meta.key === 'apologetics')!.score + portrait.entries.find(e => e.meta.key === 'mission')!.score) / 3),
  ] : SAMPLE_RADAR;

  return (
    <div className="min-h-screen bg-slate-50 pb-24 animate-fade-in relative">
      <PageHeader title="定制化神学" onBack={onBack} />

      <div className="p-4 pt-content-safe">
        {/* ===== 英雄区：写实照片 + 深蓝压边 ===== */}
        <section
          className="relative overflow-hidden"
          style={{
            borderRadius: 18, minHeight: 148,
            border: '1px solid rgba(232,201,140,.22)',
            boxShadow: '0 10px 24px rgba(4,28,74,.22), 0 2px 6px rgba(4,28,74,.10)',
          }}
        >
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `url(${STOCK_PHOTOS.prayingBible})`,
              backgroundSize: 'cover', backgroundPosition: 'center right',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background: 'linear-gradient(90deg, #071A3C 0%, rgba(7,26,60,0.94) 36%, rgba(7,26,60,0.55) 66%, rgba(7,26,60,0.18) 100%)',
            }}
          />
          <div className="relative z-10" style={{ padding: '18px 16px 16px' }}>
            <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, letterSpacing: '2.2px', color: 'rgba(232,201,140,.9)' }}>
              PERSONALIZED THEOLOGY
            </p>
            <h1
              style={{
                margin: '0 0 7px', fontSize: 21, lineHeight: 1.3, fontWeight: 900, letterSpacing: '0.8px',
                background: 'linear-gradient(180deg, #F7E3B4 10%, #E4BC6E 90%)',
                WebkitBackgroundClip: 'text', backgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}
            >
              认识你，才能装备你
            </h1>
            <p style={{ margin: '0 0 14px', maxWidth: 232, fontSize: 12, lineHeight: 1.75, color: 'rgba(233,238,248,.9)', fontWeight: 500 }}>
              认识你的信仰基础、成长状态、事奉倾向与下一步装备方向。
            </p>
            <button
              onClick={() => (cp ? setMode('cpResult') : openCp('quick'))}
              className="active:scale-95 transition-transform"
              /* 实测 38 高。这是整页最主要的行动点。 */
              style={{ ...goldBtn, minHeight: 44, fontSize: 12.5 }}
            >
              {cp ? '查看我的成长档案' : '测出我的事奉定位（30 题）'}
              <ChevronRight size={14} strokeWidth={2.6} />
            </button>
          </div>
        </section>

        {/* 档案没能同步到账号时的一行说明与重试。成功 / 从没同步过都不显示。
            措辞硬规矩见 components/GrowthSyncNotice.tsx：不许说「本机丢了」。 */}
        <GrowthSyncNotice />

        {/* 有了资料、还没问过存在哪里，才问一次。之后在「设置 → 隐私设置」里改。 */}
        {askWhere && (
          <div className="mx-4 mt-4 rounded-2xl border border-slate-200 bg-white p-4">
            <FaithSyncSetting onChanged={() => { setCt(loadCT()); setCp(readChristianProfile()); }} />
          </div>
        )}

        {/* ===== Christian Profile：12 项事奉倾向（由确定性评分引擎驱动） ===== */}
        <section style={{ marginTop: 22 }}>
          <SectionEyebrow title="我的信仰成长档案" en="Christian Profile" />
          {!cp && discover && (
            <div style={{ ...ctCard, padding: '14px 14px 12px', marginBottom: 10, background: '#FBF6EA', border: '1px solid rgba(201,154,69,.3)' }}>
              <div className="flex items-start" style={{ gap: 8 }}>
                <div className="flex-1 min-w-0">
                  <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: '1.5px', color: '#8A6116' }}>FROM WEB · 快速探索</p>
                  {/* 认领之前不说「你做的」—— 这份结果是登录前带进来的，
                      同一台设备上可能是别人做的。 */}
                  <p style={{ margin: '3px 0 0', fontSize: 13, fontWeight: 900, color: '#5C4A1E' }}>
                    {discoverState?.claimed
                      ? '你在网页上做的 10 题，结果带过来了'
                      : '这台设备上做过一份网页 10 题，结果带过来了'}
                  </p>
                  {!discoverState?.claimed && (
                    <p style={{ margin: '3px 0 0', fontSize: 12, lineHeight: 1.6, color: '#7A6A45' }}>
                      是在登录之前做的，App 不知道是不是你 —— 认领之后才会收进你的档案。
                    </p>
                  )}
                </div>
                <button
                  onClick={() => { dismissDiscoverHandoff(); setDiscoverState(null); }}
                  aria-label="关闭" title="关闭"
                  className="tap p-1 rounded-full active:scale-90 transition shrink-0"
                  style={{ color: '#8A6116' }}
                >
                  <X size={14} />
                </button>
              </div>
              <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
                {discover.areas.map((a) => (
                  <div key={a.key} className="flex items-center" style={{ gap: 8 }}>
                    <span style={{ flex: '0 0 72px', fontSize: 12, fontWeight: 700, color: '#5C4A1E' }}>{AREA_LABEL[a.key]}</span>
                    <div style={{ flex: 1, height: 5, borderRadius: 999, background: 'rgba(201,154,69,.18)', overflow: 'hidden' }}>
                      <span style={{ display: 'block', width: `${a.value}%`, height: '100%', borderRadius: 999, background: 'linear-gradient(90deg,#E1B75F,#C99A45)' }} />
                    </div>
                    <span style={{ flex: '0 0 48px', textAlign: 'right', fontSize: 12, fontWeight: 800, color: '#8A6116' }}>{a.level}</span>
                  </div>
                ))}
              </div>
              {discoverWeakest && (
                <p style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.7, color: '#7A6A45' }}>
                  当时最值得先投入的是「{AREA_LABEL[discoverWeakest.key]}」。网页那 10 题只是起点，<b>不参与</b>下面的评分；12 项事奉倾向由 30 / 84 题独立测量。
                </p>
              )}
              {!discoverState?.claimed && (
                <button
                  type="button"
                  onClick={() => {
                    /* 认领成功才改说法；写不进去（比如没登录）就照旧，不假装收下了。 */
                    if (claimDiscoverHandoff()) setDiscoverState(readDiscoverHandoffState());
                  }}
                  style={{
                    marginTop: 10, minHeight: 44, padding: '0 16px', borderRadius: 999,
                    background: '#C99A45', color: '#fff', fontSize: 12, fontWeight: 800,
                  }}
                >
                  这是我做的，收进我的档案
                </button>
              )}
            </div>
          )}
          {cp ? (() => {
            const rows = archRowsFromProfile(cp, ct?.service ?? []);
            const pri = rows[0];
            return (
              <div style={{ ...ctCard, overflow: 'hidden' }}>
                <div style={{ padding: '16px 16px 14px', color: '#FFF', background: 'radial-gradient(90% 120% at 12% 0%, rgba(240,205,135,.16) 0%, rgba(240,205,135,0) 42%), linear-gradient(160deg, #0B2450 0%, #071A3C 100%)' }}>
                  <div className="flex items-center" style={{ gap: 8, marginBottom: 6 }}>
                    <p style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: '2px', color: 'rgba(232,201,140,.9)' }}>MINISTRY ORIENTATION</p>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#F2D493', border: '1px solid rgba(242,212,147,.5)', borderRadius: 999, padding: '2px 8px' }}>{cp.level === 'quick' ? '精简版' : '完整版'}</span>
                    <div className="flex items-center" style={{ marginLeft: 'auto' }}>
                      <button onClick={() => openCp(cp.level)} aria-label="重新评估" title="重新评估" className="tap p-1.5 rounded-full active:scale-90 transition" style={{ color: 'rgba(242,212,147,.8)' }}>
                        <RefreshCw size={14} />
                      </button>
                      <button
                        onClick={() => {
                          if (!window.confirm('确定删除本次信仰成长档案结果吗？12 项事奉倾向与建议将被清除，之后可以随时重新评估。')) return;
                          clearChristianProfile(); setCp(null); setCt(loadCT());
                        }}
                        aria-label="删除结果" title="删除结果" className="tap p-1.5 rounded-full active:scale-90 transition" style={{ color: 'rgba(242,212,147,.8)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <h3 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 900, letterSpacing: '1px', background: 'linear-gradient(180deg, #F7E3B4 10%, #E4BC6E 90%)', WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                    {cp.multiBlend ? '多元事奉组合' : cp.topTie ? `${rows[0].a.label} × ${rows[1].a.label}` : cp.combinedLabel}
                  </h3>
                  <p style={{ margin: 0, fontSize: 12, lineHeight: 1.8, color: 'rgba(233,238,248,.9)' }}>
                    {cp.multiBlend
                      ? '你的前三项倾向非常接近，目前呈现多元化的事奉组合。'
                      : cp.topTie
                        ? `「${rows[0].a.label}」与「${rows[1].a.label}」在你身上并列最高，两者都是你自然的事奉方式。`
                        : `你目前呈现较明显的「${pri.a.label}」倾向：${pri.a.core}。`}
                  </p>
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: 'rgba(233,238,248,.55)' }}>评估于 {fmtTime(cp.completedAt)} · 右上角可随时重新评估或删除结果</p>
                </div>
                <div style={{ padding: '12px 16px 14px' }}>
                  <div className="grid grid-cols-3" style={{ gap: 8 }}>
                    {rows.slice(0, 3).map((r, i) => (
                      <div key={r.a.key} {...press(() => setRoleDetail(r.a.key))} style={{ cursor: 'pointer', textAlign: 'center', borderRadius: 13, padding: 6, background: (cp.topTie ? i < 2 : i === 0) ? '#FBF6EA' : '#F8FAFC', border: (cp.topTie ? i < 2 : i === 0) ? '1.2px solid rgba(201,154,69,.45)' : '1px solid #EDF0F4' }}>
                        <img src={archImg(r.a.key)} alt={r.a.label} loading="lazy" style={{ width: '100%', borderRadius: 9, display: 'block' }} />
                        <p style={{ margin: '5px 0 0', fontSize: 12, fontWeight: 800, letterSpacing: '1px', color: (cp.topTie ? i < 2 : i === 0) ? '#8A6116' : '#667085' }}>
                          {cp.topTie && i < 2 ? '并列最高' : ['PRIMARY', 'SECONDARY', 'SUPPORTING'][i]}
                        </p>
                        <p style={{ margin: 0, fontSize: 12.5, fontWeight: 900, color: '#1F2A37' }}>{r.a.label}</p>
                        <p style={{ margin: '2px 0 0', fontSize: 12, color: '#667085', fontWeight: 700 }}>倾向指数</p>
                        <p style={{ margin: 0, fontSize: 15, fontWeight: 900, color: i === 0 ? '#8A6116' : '#04285F', lineHeight: 1.1 }}>{r.score}</p>
                      </div>
                    ))}
                  </div>
                  <p style={{ margin: '8px 0 0', fontSize: 12, color: '#667085', lineHeight: 1.7 }}>
                    倾向指数表示这个方向当前有多明显；系统凭什么这样判断，请在完整结果中查看「判断依据」。
                  </p>
                  {cp.orientationReadiness && (
                    <p style={{ margin: '10px 0 0', fontSize: 12, color: '#14295A', lineHeight: 1.7, padding: '9px 11px', background: '#F6F8FD', border: '1px solid #E2E8F4', borderRadius: 11 }}>
                      {cp.orientationReadiness.text}
                    </p>
                  )}
                  <div className="flex" style={{ gap: 8, marginTop: 12 }}>
                    <button onClick={() => setMode('cpResult')} className="flex-1 active:scale-[0.98] transition" style={{ ...goldBtn, height: 40, fontSize: 12.5, justifyContent: 'center' }}>查看完整结果</button>
                    <button
                      onClick={() => openCp('standard')}
                      className="flex-1 active:scale-[0.98] transition"
                      style={cp.level === 'quick'
                        ? { ...navyBtn, height: 40, fontSize: 12.5 }
                        : { height: 40, borderRadius: 999, border: '1px solid rgba(4,40,95,.3)', background: '#F8FAFF', color: '#04285F', fontSize: 12.5, fontWeight: 800 }}
                    >
                      {cp.level === 'quick' ? '完成完整版（84 题）' : '重新评估'}
                    </button>
                  </div>
                  <div className="flex items-center" style={{ gap: 10, marginTop: 12, padding: '10px 12px', background: '#FBF6EA', border: '1px solid rgba(201,154,69,.25)', borderRadius: 12 }}>
                    <BookOpen size={15} color="#8A6116" className="shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p style={{ margin: 0, fontSize: 12, fontWeight: 800, color: '#5C4A1E' }}>第二步 · 信仰基础与装备画像</p>
                      <p style={{ margin: '1px 0 0', fontSize: 12, color: '#7A6A45' }}>评估圣经与教义根基，生成你的专属装备路径</p>
                    </div>
                    <button onClick={startQuiz} className="shrink-0 active:scale-95 transition flex items-center justify-center" style={{ /* 实测 48×29，长到 44 */ fontSize: 12, fontWeight: 800, color: '#04285F', border: '1px solid rgba(4,40,95,.3)', borderRadius: 999, padding: '5px 12px', minWidth: 44, minHeight: 44, background: '#FFF' }}>
                      {ct ? '重新评估' : '开始'}
                    </button>
                  </div>
                  <p style={{ margin: '10px 0 0', fontSize: 12, color: '#667085', lineHeight: '16px' }}>{ARCH_DISCLAIMER}</p>
                  {orientationGallery}
                </div>
              </div>
            );
          })() : (
            <div style={{ ...ctCard, padding: '16px 16px 14px' }}>
              <div className="flex items-center" style={{ gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: '1.5px', color: '#8A6116' }}>DEVELOPMENT EDITION</span>
              </div>
              <p style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 900, color: '#14295A' }}>发现你的 12 项事奉倾向</p>
              <p style={{ margin: '0 0 12px', fontSize: 12, lineHeight: 1.7, color: '#667085' }}>
                四层分开测量：信仰基础 · 门徒生命 · 事奉倾向 · 事奉准备度。结果是发展性参考，不是身份标签。
              </p>
              <button onClick={() => openCp('quick')} className="w-full active:scale-[0.98] transition" style={{ ...goldBtn, width: '100%', justifyContent: 'center', minHeight: 44 }}>
                事奉倾向画像 · 精简版 · 30 题 <ChevronRight size={14} strokeWidth={2.6} />
              </button>
              <button onClick={() => openCp('standard')} className="w-full active:scale-[0.98] transition" style={{ ...navyBtn, width: '100%', marginTop: 8, height: 44 }}>
                <span style={{ fontSize: 12, fontWeight: 900, letterSpacing: '1px', color: '#123061', background: 'linear-gradient(180deg,#F4D796,#E1B75F)', borderRadius: 999, padding: '2px 7px' }}>四层完整</span>
                信仰成长档案 · 完整版 · 84 题
              </button>
              <div className="flex items-center" style={{ gap: 10, marginTop: 12, padding: '10px 12px', background: '#FBF6EA', border: '1px solid rgba(201,154,69,.25)', borderRadius: 12 }}>
                <BookOpen size={15} color="#8A6116" className="shrink-0" />
                <div className="flex-1 min-w-0">
                  <p style={{ margin: 0, fontSize: 12, fontWeight: 800, color: '#5C4A1E' }}>第二步 · 信仰基础与装备画像</p>
                  <p style={{ margin: '1px 0 0', fontSize: 12, color: '#7A6A45' }}>评估圣经与教义根基，生成你的专属装备路径</p>
                </div>
                <button onClick={startQuiz} className="shrink-0 active:scale-95 transition flex items-center justify-center" style={{ /* 实测 48×29，长到 44 */ fontSize: 12, fontWeight: 800, color: '#04285F', border: '1px solid rgba(4,40,95,.3)', borderRadius: 999, padding: '5px 12px', minWidth: 44, minHeight: 44, background: '#FFF' }}>
                  {ct ? '重新评估' : '开始'}
                </button>
              </div>
              <p style={{ margin: '10px 0 0', fontSize: 12, color: '#667085', textAlign: 'center' }}>每题自动保存 · 可随时退出继续 · 不显示题号压力，按 6 个阶段进行</p>
              {orientationGallery}
            </div>
          )}
        </section>

        {ct && portrait && (
          <>
            {/* ===== 成长档案完成度 ===== */}
            <section style={{ marginTop: 26 }}>
              <SectionEyebrow title="我的成长档案" en="Christian Profile" />
              <div style={{ ...ctCard, padding: '15px 16px 13px' }}>
                {(() => {
                  const hasLearn = portrait.learnedCount > 0;
                  const hasServe = (ct.service?.length ?? 0) > 0;
                  const pct = 15 + 35 + (cp ? 20 : 0) + (hasLearn ? 15 : 0) + (hasServe ? 15 : 0);
                  const rows: { t: string; done?: boolean; sub?: string; action?: () => void; actionText?: string }[] = [
                    { t: '背景与处境', done: true },
                    { t: '信仰基础与装备画像（九维）', done: true },
                    cp
                      ? { t: '信仰成长档案（事奉倾向）', done: true, sub: cp.level === 'quick' ? '精简版 · 可升级为完整版' : '完整版' }
                      : { t: '信仰成长档案（事奉倾向）', action: () => openCp('quick'), actionText: '开始' },
                    hasLearn
                      ? { t: '学习佐证', done: true, sub: `已计入 ${portrait.learnedCount} 门完成课程` }
                      : { t: '学习佐证', sub: '完成任一门装备路径课程后自动计入' },
                    hasServe
                      ? { t: '服事验证', done: true, sub: `${ct.service!.length} 条服事记录` }
                      : { t: '服事验证', action: cp ? openServe : undefined, actionText: '记录服事', sub: cp ? undefined : '先完成信仰成长档案' },
                  ];
                  return (
                    <>
                      <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 800, color: '#22345E' }}>档案完成度</span>
                        <span style={{ fontSize: 13, fontWeight: 900, color: '#04285F' }}>{pct}%</span>
                      </div>
                      <div className="rounded-full overflow-hidden" style={{ height: 6, backgroundColor: '#EEF1F5', marginBottom: 12 }}>
                        <div style={{ height: '100%', width: `${pct}%`, background: 'linear-gradient(90deg,#04285F,#C99A45)', borderRadius: 99, transition: 'width .5s ease' }} />
                      </div>
                      {rows.map(r => (
                        <div key={r.t} className="flex items-center justify-between" style={{ padding: '7px 0', borderTop: '1px solid #F3F1EA' }}>
                          <div>
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}>{r.t}</span>
                            {r.sub && <p style={{ margin: 0, fontSize: 12, color: '#667085' }}>{r.sub}</p>}
                          </div>
                          {r.done && <span style={{ fontSize: 12, fontWeight: 800, color: '#137A4F' }}>✓ 已完成</span>}
                          {!r.done && r.action && (
                            <button onClick={r.action} className="active:scale-95 transition" style={{ fontSize: 12, fontWeight: 800, color: '#04285F', border: '1px solid rgba(4,40,95,0.3)', borderRadius: 999, padding: '3px 10px', background: '#F8FAFF' }}>
                              {r.actionText}
                            </button>
                          )}
                          {!r.done && !r.action && <span style={{ fontSize: 12, fontWeight: 700, color: '#B6BDC9' }}>待完成</span>}
                        </div>
                      ))}
                      <p style={{ margin: '8px 0 0', fontSize: 12, color: '#667085', lineHeight: '15px' }}>
                        档案会随学习与服事逐步完善，无需一次完成所有评估。
                      </p>
                    </>
                  );
                })()}
              </div>
            </section>

            {/* ===== 成长画像 ===== */}
            <section style={{ marginTop: 26 }}>
              <SectionEyebrow title="我的神学成长画像" en="Growth Portrait" />
              <div style={{ ...ctCard, padding: '18px 16px 14px' }}>
                <div className="flex items-center justify-between">
                  <span
                    className="inline-flex items-center"
                    style={{
                      gap: 5, fontSize: 12, fontWeight: 800, letterSpacing: '1px', color: '#8A6116',
                      background: '#FBF6EA', border: '1px solid rgba(201,154,69,0.28)', borderRadius: 999, padding: '3px 9px',
                    }}
                  >
                    <Sparkles size={9} /> {portrait.stage.name} · LEVEL {portrait.stage.level} · 综合 {portrait.avg}
                  </span>
                  <div className="flex items-center">
                    <button onClick={startQuiz} aria-label="重新评估" title="重新评估" className="tap p-2 rounded-full text-slate-300 hover:text-slate-500 transition">
                      <RefreshCw size={14} />
                    </button>
                    <button onClick={clearDiagnosis} aria-label="撤销评估" title="撤销评估" className="tap p-2 rounded-full text-slate-300 hover:text-rose-700 transition">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <p style={{ margin: '8px 0 2px', fontSize: 12, color: '#667085' }}>{portrait.stage.desc}</p>
                <p style={{ margin: '0 0 4px', fontSize: 12, color: '#B6BDC9' }}>
                  评估于 {fmtTime(ct.completedAt)} · 可随时重新评估或撤销
                  {portrait.learnedCount > 0 && ` · 已计入 ${portrait.learnedCount} 门完成课程的学习佐证（分数右侧 ↑）`}
                </p>
                <div className="flex justify-center" style={{ margin: '2px 0 6px' }}>
                  <RadarChart values={radarVals} />
                </div>
                <div className="space-y-2.5">
                  {portrait.entries.map(e => (
                    <Bar key={e.meta.key} label={e.meta.label} score={e.score} highlight={portrait.path[0]?.meta.key === e.meta.key} boosted={e.boost > 0} />
                  ))}
                </div>
                {portrait.strong.length > 0 && (
                  <div style={{ marginTop: 14 }}>
                    <p style={{ margin: '0 0 5px', fontSize: 12, fontWeight: 800, color: '#137A4F' }}>✦ 优势</p>
                    {portrait.strong.map(x => (
                      <p key={x.meta.key} style={{ margin: '0 0 3px', fontSize: 12, color: '#475467' }}>
                        · <b>{x.meta.label}</b>：{bandText(x.meta, x.score)}
                      </p>
                    ))}
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <p style={{ margin: '0 0 5px', fontSize: 12, fontWeight: 800, color: '#B42318' }}>✦ 需要加强</p>
                  {portrait.weak.map(w => (
                    <p key={w.meta.key} style={{ margin: '0 0 3px', fontSize: 12, color: '#475467' }}>
                      · <b>{w.meta.label}</b>：{bandText(w.meta, w.score)}
                    </p>
                  ))}
                </div>
              </div>
            </section>

            {/* ===== 风险提示 ===== */}
            {portrait.risks.length > 0 && (
              <div className="rounded-2xl p-4 border" style={{ marginTop: 14, backgroundColor: '#FFFBEB', borderColor: '#FCD34D' }}>
                <div className="flex items-center mb-2">
                  <AlertTriangle size={15} className="text-amber-700 mr-2" />
                  <p style={{ margin: 0, fontSize: 12.5, fontWeight: 800, color: '#92400E' }}>装备顾问提醒</p>
                </div>
                {portrait.risks.map((r, i) => (
                  <p key={i} style={{ margin: '0 0 4px', fontSize: 12, lineHeight: '18px', color: '#78350F' }}>· {r}</p>
                ))}
              </div>
            )}

            {/* ===== 当前处境任务 ===== */}
            {portrait.scenario && (
              <section style={{ marginTop: 26 }}>
                <SectionEyebrow title="当前装备任务" en="Current Task" />
                <div style={{ ...ctCard, padding: '16px 16px 14px' }}>
                  <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#667085' }}>基于你正在面对的处境</p>
                  <p style={{ margin: '4px 0 8px', fontSize: 16, fontWeight: 900, color: '#1F2A37' }}>{portrait.scenario.theme}</p>
                  <div style={{ marginBottom: 10 }}>
                    {portrait.scenario.learn.map((l, i) => (
                      <p key={i} style={{ margin: '0 0 3px', fontSize: 12, color: '#475467' }}>{i + 1}. {l}</p>
                    ))}
                  </div>
                  <div className="flex flex-wrap" style={{ gap: 6 }}>
                    {portrait.scenario.courseIds.map(id => courseById(id)).filter(Boolean).map(c => (
                      <button
                        key={c!.id}
                        onClick={() => onCourseClick(c!.id)}
                        className="inline-flex items-center active:scale-95 transition"
                        style={{
                          fontSize: 12, fontWeight: 700, color: '#04285F',
                          border: '1px solid rgba(4,40,95,0.25)', borderRadius: 999,
                          padding: '5px 10px', background: '#F8FAFF', gap: 3,
                        }}
                      >
                        <BookOpen size={11} /> {c!.title}
                      </button>
                    ))}
                  </div>
                  <p style={{ margin: '10px 0 0', fontSize: 12, color: '#667085', lineHeight: '16px' }}>
                    完成学习后，可与导师或同工进行一次模拟对话来检验。
                  </p>
                </div>
              </section>
            )}

            {/* ===== 事奉方向匹配 + 申请 ===== */}
            {cp && (() => {
              const matches = ministryMatchesFromProfile(cp);
              const applied = (name: string) => ct.applications?.some(a => a.role === name);
              return (
                <section style={{ marginTop: 26 }}>
                  <SectionEyebrow title="建议尝试的侍奉" en="Ministries To Try" />
                  <div style={{ ...ctCard, padding: '14px 16px 12px' }}>
                    {matches.map((r, i) => (
                      <div key={r.name} className="flex items-center" style={{ gap: 10, padding: '10px 0', borderTop: i > 0 ? '1px solid #F3F1EA' : 'none' }}>
                        <div className="flex-1 min-w-0">
                          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: '#1F2A37' }}>{r.name}</p>
                          <p style={{ margin: '1px 0 0', fontSize: 12, color: '#667085' }}>{r.desc}</p>
                        </div>
                        <div className="shrink-0 text-right" style={{ width: 62 }}>
                          <span style={{ fontSize: 13, fontWeight: 900, color: i === 0 ? '#8A6116' : '#04285F' }}>{r.pct}%</span>
                          <div className="rounded-full overflow-hidden" style={{ height: 4, backgroundColor: '#EEF1F5', marginTop: 4 }}>
                            <div style={{ height: '100%', width: `${r.pct}%`, background: i === 0 ? 'linear-gradient(90deg,#C99A45,#E3C078)' : 'linear-gradient(90deg,#16397E,#2C55A6)' }} />
                          </div>
                        </div>
                        <button
                          onClick={() => applyMinistry(r.name, r.pct)}
                          disabled={applied(r.name) || applyBusy === r.name}
                          className="shrink-0 active:scale-95 transition disabled:opacity-60"
                          style={{
                            fontSize: 12, fontWeight: 800, borderRadius: 999, padding: '5px 11px',
                            border: applied(r.name) ? '1px solid #D7DBE2' : '1px solid rgba(4,40,95,0.3)',
                            background: applied(r.name) ? '#F4F5F8' : '#F8FAFF',
                            color: applied(r.name) ? '#667085' : '#04285F',
                          }}
                        >
                          {applied(r.name) ? '已申请' : applyBusy === r.name ? '提交中…' : '申请'}
                        </button>
                      </div>
                    ))}
                    <p style={{ margin: '10px 0 0', fontSize: 12, color: '#667085', lineHeight: '15px' }}>
                      “建议尝试”而非“你应该做”——百分数为对应倾向的指数；申请提交后由教务与教会同工确认安排。
                    </p>
                  </div>
                </section>
              );
            })()}

            {/* ===== 服事记录 ===== */}
            {(ct.service?.length ?? 0) > 0 && (
              <section style={{ marginTop: 26 }}>
                <SectionEyebrow title="服事记录" en="Ministry Log" />
                <div style={{ ...ctCard, padding: '6px 16px' }}>
                  {ct.service!.slice().reverse().slice(0, 5).map((e, i) => (
                    <div key={i} className="flex items-center" style={{ gap: 10, padding: '10px 0', borderTop: i > 0 ? '1px solid #F3F1EA' : 'none' }}>
                      <span
                        className="shrink-0"
                        style={{ fontSize: 12, fontWeight: 800, color: '#8A6116', background: '#FBF6EA', border: '1px solid rgba(201,154,69,0.28)', borderRadius: 999, padding: '2px 8px' }}
                      >
                        {ARCHETYPES.find(x => x.key === e.gift)?.label ?? GIFT_LABEL[e.gift as GiftKey] ?? e.gift}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="truncate" style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: '#1F2A37' }}>{e.role}</p>
                        {e.note && <p className="truncate" style={{ margin: 0, fontSize: 12, color: '#667085' }}>{e.note}</p>}
                      </div>
                      <span className="shrink-0" style={{ fontSize: 12, color: '#B6BDC9' }}>{fmtTime(e.at).slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ===== 当前重点 ===== */}
            <section style={{ marginTop: 26 }}>
              <SectionEyebrow title="当前重点" en="Focus Now" />
              <div style={{ ...ctCard, padding: '16px 16px 15px' }}>
                <div className="flex items-center" style={{ gap: 10 }}>
                  <div className="shrink-0 flex items-center justify-center" style={{ width: 40, height: 40, borderRadius: 12, background: '#FDF0F1', color: '#B42318' }}>
                    <Target size={19} />
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: 17, fontWeight: 900, color: '#1F2A37' }}>{portrait.path[0].meta.label}</p>
                    <p style={{ margin: 0, fontSize: 12, color: '#667085', fontWeight: 700 }}>你现在最值得优先强化的能力</p>
                  </div>
                </div>
                <p style={{ margin: '10px 0 12px', fontSize: 12, color: '#667085', lineHeight: '19px' }}>
                  {bandText(portrait.path[0].meta, portrait.path[0].score)}。
                </p>
                {portrait.path[0].meta.courseIds.map(id => courseById(id)).filter(Boolean).slice(0, 1).map(c => (
                  <button
                    key={c!.id}
                    onClick={() => onCourseClick(c!.id)}
                    className="inline-flex items-center active:scale-95 transition"
                    style={{
                      background: '#04285F', color: '#E8C98C', borderRadius: 999,
                      fontWeight: 800, fontSize: 12.5, height: 34, paddingLeft: 14, paddingRight: 10, gap: 4, border: 'none',
                    }}
                  >
                    继续训练：{c!.title}
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            </section>

            {/* ===== 装备路径 ===== */}
            <section style={{ marginTop: 26 }}>
              <SectionEyebrow title="我的装备路径" en="Equipping Path" />
              <div style={{ ...ctCard, padding: '16px 14px 13px' }}>
                {portrait.path.map((p, i) => (
                  <React.Fragment key={p.meta.key}>
                    {i > 0 && (
                      <div className="flex justify-center" style={{ padding: '3px 0' }}>
                        <ArrowDown size={14} color="#C9C2B5" />
                      </div>
                    )}
                    <div style={{ border: '1px solid #EEEAE0', borderRadius: 14, padding: '12px 13px' }}>
                      <div className="flex items-center justify-between">
                        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: '#1F2A37' }}>
                          第{['一', '二', '三'][i]}阶段 · {p.meta.label}
                        </p>
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#8A6116' }}>约 {p.meta.weeks} 周</span>
                      </div>
                      <p style={{ margin: '6px 0 0', fontSize: 12, color: '#667085', lineHeight: '18px' }}>
                        训练：{p.meta.training.join(' · ')}
                      </p>
                      <div className="flex flex-wrap" style={{ gap: 6, marginTop: 8 }}>
                        {p.meta.courseIds.map(id => courseById(id)).filter(Boolean).map(c => (
                          <button
                            key={c!.id}
                            onClick={() => onCourseClick(c!.id)}
                            className="inline-flex items-center active:scale-95 transition"
                            style={{
                              fontSize: 12, fontWeight: 700, color: '#04285F',
                              border: '1px solid rgba(4,40,95,0.25)', borderRadius: 999,
                              padding: '5px 10px', background: '#F8FAFF', gap: 3,
                            }}
                          >
                            <BookOpen size={11} /> {c!.title}
                          </button>
                        ))}
                      </div>
                      <div style={{ marginTop: 9, paddingTop: 9, borderTop: '1px dashed #EEEAE0' }}>
                        <p style={{ margin: 0, fontSize: 12, color: '#475467', lineHeight: '17px' }}>
                          <b style={{ color: '#7C3AED' }}>实践任务：</b>{p.meta.practice}
                        </p>
                        <p style={{ margin: '4px 0 0', fontSize: 12, color: '#475467', lineHeight: '17px' }}>
                          <b style={{ color: '#137A4F' }}>检验标准：</b>{p.meta.check}
                        </p>
                      </div>
                    </div>
                  </React.Fragment>
                ))}
                <p style={{ margin: '12px 0 0', fontSize: 12, color: '#667085', lineHeight: '16px' }}>
                  完成课程后画像分数会自动计入学习佐证（↑）；完成一个阶段的实践任务后，建议重新评估以更新画像。
                </p>
              </div>
            </section>
          </>
        )}

        {!ct && (
          <>
            {/* ===== 你将获得 ===== */}
            <section style={{ marginTop: 26 }}>
              <SectionEyebrow title="你将获得" en="You Will Get" />
              <div className="grid grid-cols-3" style={{ gap: 10 }}>
                {GAINS.map(g => (
                  <div key={g.t} style={{ ...ctCard, padding: '14px 11px 13px' }}>
                    <div
                      className="flex items-center justify-center"
                      style={{
                        width: 38, height: 38, borderRadius: 12, marginBottom: 10,
                        background: 'linear-gradient(180deg, #FFF8EA 0%, #F4E8CF 100%)',
                        border: '1px solid #EBD8AE', color: '#8A6116',
                      }}
                    >
                      {g.icon}
                    </div>
                    <p style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 900, color: '#14295A', lineHeight: 1.3 }}>{g.t}</p>
                    <p style={{ margin: 0, fontSize: 12, lineHeight: 1.65, color: '#6B7488', fontWeight: 500 }}>{g.d}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* ===== 底部 CTA ===== */}
            <section
              className="relative overflow-hidden"
              style={{
                marginTop: 24, padding: '20px 18px', borderRadius: 24, color: '#FFF',
                background:
                  'radial-gradient(90% 120% at 12% 0%, rgba(240,205,135,.16) 0%, rgba(240,205,135,0) 42%), linear-gradient(160deg, #0B2450 0%, #071A3C 100%)',
                border: '1px solid rgba(232,201,140,.22)',
                boxShadow: '0 14px 30px rgba(4,28,74,.28)',
              }}
            >
              <div className="flex items-center" style={{ gap: 13 }}>
                <div
                  className="shrink-0 flex items-center justify-center"
                  style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(255,255,255,.06)', border: '1px solid rgba(232,201,140,.45)', color: '#EFCB86' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="10.4" y="3" width="3.2" height="18" rx="1.6" /><rect x="4.5" y="8" width="15" height="3.2" rx="1.6" /></svg>
                </div>
                <div>
                  <p style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 900, color: '#F2D493', letterSpacing: '0.3px' }}>准备开始你的专属装备旅程？</p>
                  <p style={{ margin: 0, fontSize: 12, color: 'rgba(233,238,248,.82)', lineHeight: 1.6, fontWeight: 500 }}>开启更有方向的成长与事奉。</p>
                </div>
              </div>
              <button onClick={() => openCp('quick')} className="active:scale-[0.98] transition-transform" style={{ ...goldBtn, marginTop: 15, width: '100%', justifyContent: 'center' }}>
                测出我的事奉定位（30 题）
                <ChevronRight size={15} strokeWidth={2.6} />
              </button>
            </section>
          </>
        )}

        <FooterBrand />
      </div>
    </div>
  );
};

export default CustomTheologyView;
