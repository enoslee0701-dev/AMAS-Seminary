import React, { useState } from 'react';
import { copyText, COPY_FAILED_HINT } from '../../../services/clipboard';
import { Heart, Sparkles, X, Check } from 'lucide-react';
import { usePT } from '../ptContext';
import Header from './Header';

const JournalView: React.FC = () => {
  const { state, setState, setRoute } = usePT();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** 复制之后那句话 —— **按真实结果**，不是恒定的「已复制」。 */
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const handleDelete = (entryId: string) => {
    setState(s => ({ ...s, journal: s.journal.filter(e => e.id !== entryId) }));
    setConfirmDelete(null);
  };

  const handleExport = () => {
    const txt = state.journal.map(e =>
      `【${e.lessonTitle}】 ${e.context}\n问题：${e.prompt}\n我的反思：${e.text}\n时间：${new Date(e.savedAt).toLocaleString('zh-CN')}\n`
    ).join('\n----------\n\n');
    const header = `我的灵修日志 · 共 ${state.journal.length} 条\n导出时间：${new Date().toLocaleString('zh-CN')}\n\n==========\n\n`;
    /* 不等结果就报成功 —— 改成按真实结果说话。 */
    void copyText(header + txt).then(ok => {
      setCopyToast(ok ? '日志已复制到剪贴板' : COPY_FAILED_HINT);
      setTimeout(() => setCopyToast(null), ok ? 2000 : 4000);
    });
  };

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    const isYesterday = d.toDateString() === yesterday.toDateString();
    if (sameDay) return `今天 ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    if (isYesterday) return '昨天';
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  };

  return (
    <>
      <Header title="我的灵修日志" subtitle="My Reflections" onBackLocal={() => setRoute({ name: 'home' })} />
      <div className="px-4 py-4">
        {state.journal.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-500">
            <Heart size={32} className="opacity-40 mb-3" />
            <p className="text-xs font-bold">还没有记录的反思</p>
            <p className="text-[12px] mt-1 text-center max-w-[240px] leading-relaxed">在课程的「想一想」步骤填写后，会自动保存到这里——成为你的属灵成长档案。</p>
            <button onClick={() => setRoute({ name: 'home' })} className="mt-5 px-5 min-h-[44px] bg-[#04285F] text-white rounded-full text-sm font-bold">开始第一关</button>
          </div>
        ) : (
          <>
            <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm mb-4 flex items-center justify-between">
              <div>
                <p className="text-[16px] font-black text-slate-900">{state.journal.length} 条反思</p>
                <p className="text-[12px] text-slate-500 mt-0.5">只保存在这台设备上，不会上传</p>
              </div>
              <button onClick={handleExport} className="bg-slate-100 text-slate-700 rounded-full px-3.5 py-2 text-[12px] font-bold flex items-center active:scale-95"><Sparkles size={12} className="mr-1" />导出</button>
            </div>

            <div className="space-y-3">
              {state.journal.map(e => (
                <div key={e.id} className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm relative">
                  <div className="flex items-start justify-between mb-2" style={{ gap: 8 }}>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-extrabold text-slate-900 leading-tight">{e.lessonTitle}</p>
                      <div className="flex items-center mt-1" style={{ gap: 6 }}>
                        <span className="text-[12px] font-black bg-[#F8F4EB] text-[#7A4A0F] px-1.5 py-0.5 rounded-full uppercase tracking-wider">{e.context}</span>
                        <span className="text-[12px] text-slate-500">{formatDate(e.savedAt)}</span>
                      </div>
                    </div>
                    <button aria-label="删除" onClick={() => setConfirmDelete(e.id)} className="tap p-1.5 text-slate-300 hover:text-rose-700 transition rounded-full"><X size={14} /></button>
                  </div>
                  <p className="text-[12px] text-slate-500 italic leading-relaxed mb-2 border-l-2 border-slate-200 pl-2.5">{e.prompt}</p>
                  <p className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-wrap">{e.text}</p>
                </div>
              ))}
            </div>
          </>
        )}

        {confirmDelete && (
          <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in" onClick={() => setConfirmDelete(null)}>
            <div className="bg-white w-full max-w-xs rounded-3xl p-6 shadow-2xl text-center" onClick={(e) => e.stopPropagation()}>
              <div className="w-14 h-14 bg-rose-50 text-rose-700 rounded-full flex items-center justify-center mx-auto mb-3"><X size={28} /></div>
              <p className="text-[14px] font-bold text-slate-900 mb-1">删除这条反思？</p>
              <p className="text-[12px] text-slate-500 mb-5">删除后无法恢复。</p>
              <div className="flex" style={{ gap: 8 }}>
                <button onClick={() => setConfirmDelete(null)} className="flex-1 py-2.5 bg-slate-100 text-slate-600 rounded-xl font-bold text-sm">取消</button>
                <button onClick={() => handleDelete(confirmDelete)} className="flex-1 py-2.5 bg-rose-600 text-white rounded-xl font-bold text-sm">删除</button>
              </div>
            </div>
          </div>
        )}

        {copyToast && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 bg-slate-800 text-white px-4 py-2 rounded-full text-xs font-bold shadow-lg z-[100] animate-fade-in flex items-center">
            <Check size={14} className="mr-2 text-emerald-400 shrink-0" />
            <span className="leading-relaxed">{copyToast}</span>
          </div>
        )}
      </div>
    </>
  );
};

export default JournalView;
