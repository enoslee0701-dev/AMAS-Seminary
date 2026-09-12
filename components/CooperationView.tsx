import React, { useState } from 'react';
import { ChevronLeft, Building2, Handshake, BookOpen, Users, ArrowRight, MessageSquare, ShieldCheck, Globe, Send, CheckCircle } from 'lucide-react';
import { submitCooperation, isBackendConfigured } from '../services/cooperationService';
import { appendScopedItem, readScoped, getScopedIdentity } from '../services/scopedLocalStore';

interface CooperationViewProps {
  onBack: () => void;
}

const CooperationView: React.FC<CooperationViewProps> = ({ onBack }) => {
  const [formData, setFormData] = useState({
    institution: '',
    contactName: '',
    email: '',
    cooperationType: '课程资源',
    message: ''
  });
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  /** 这次提交实际走到了哪一步。措辞按它分，不一律说「已提交」。 */
  const [outcome, setOutcome] = useState<'server' | 'local' | 'none'>('none');
  /**
   * 学院到底收没收到 —— **这一条不许猜**。
   *
   * ```
   * no        确定没送出：没配后端地址，请求压根没发出去
   * unknown   结果不明：网络断了 / 5xx —— 请求**可能已经送达并处理**，只是响应丢了
   * ```
   *
   * 上一版两种都写成「学院那边还没有收到……请稍后再提交一次」。前半句在 unknown
   * 之下是没有依据的断言；后半句更糟：会让人**重复申请**。
   */
  const [sent, setSent] = useState<'no' | 'unknown'>('no');
  /**
   * 上一次没送出、留在这台设备上的那份内容。
   *
   * ## 为什么要有它
   *
   * 送不出去时界面会说「内容已暂存在这台设备上」—— 存是真的存了
   * （`appendScopedItem`，按身份分桶）。可 `amas_cooperation_submissions`
   * **全仓只有写、没有读**：用户没有任何办法把它取回来，
   * 也就无从「稍后再提交一次」。那句安慰话实际帮不上忙。
   *
   * 这里只做**读回来**：给一条说明和一个「填回表单」。
   * **不删任何留档** —— 那是用户的数据；填回之后原件照旧留着，
   * 提交成功也不清（清了等于替用户删东西）。
   *
   * 隔离仍由 scopedLocalStore 那一层负责：没有身份读不到，
   * 有身份也只读得到自己那个桶。这里不放宽它。
   */
  /* 读留档跟着当前身份走。今天这个视图在会话结束时会被整屏替换掉
     （App 里 `if (!isLoggedIn) return <AuthView/>`，实测确认过），
     所以「组件还挂着就换了账号」这条路径**目前走不到**；
     这里把身份放进依赖是防御性的，免得以后改了外层渲染就悄悄漏出去。 */
  const scopedIdentity = getScopedIdentity();
  const lastDraft = React.useMemo<Record<string, string> | null>(() => {
    try {
      const raw = readScoped('amas_cooperation_submissions');
      if (!raw) return null;
      const list = JSON.parse(raw);
      if (!Array.isArray(list) || list.length === 0) return null;
      const last = list[list.length - 1];      // 最近那一条
      return last && typeof last === 'object' ? last as Record<string, string> : null;
    } catch {
      return null;                              // 存坏了就当没有，不崩在这一屏
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedIdentity]);
  const [draftRestored, setDraftRestored] = useState(false);

  /* 本机留档。原来直接写全局键 `amas_cooperation_submissions`，不看是谁 ——
     同一台设备上换个人填表，机构名、联系人、邮箱、电话就堆在同一份数组里。
     （这份数据**全仓只有写、没有读**，界面上不回显；所以问题在存储层，
     不是「乙在界面上看见了甲的邮箱」。）现在经 services/scopedLocalStore.ts
     按身份分桶，写失败如实返回。 */
  /**
   * 本机留档。**连同「这次到底送没送出」一起记下来**。
   *
   * 上一版只存了表单内容，于是重开之后恢复横幅只能一律说「上次没送出……
   * 再提交一次」—— 把刚做好的防重复承诺在这个入口上弄丢了：如果上次其实是
   * 网络断了（可能已经送达），这句催促正好制造重复申请。（监督 event72dc。）
   *
   * 旧记录没有这个字段 —— **没有证据就按「不确定」处理**，不替它编一个结论。
   */
  const persistLocal = (sentState: 'no' | 'unknown'): boolean =>
    appendScopedItem('amas_cooperation_submissions', {
      ...formData,
      sent: sentState,
      submittedAt: new Date().toISOString(),
    }).persisted;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formData.institution.trim() || !formData.contactName.trim() || !formData.email.trim()) {
      setFormError('请填写必填项');
      return;
    }
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(formData.email)) { setFormError('邮箱格式不正确'); return; }
    setSubmitting(true);
    setSent('no');        // 每次提交重新判定，别沿用上一次的结论
    /* setState 是异步的，而下面落盘就要用这次的结论 —— 用局部变量带着走。 */
    let sentAtThisPoint: 'no' | 'unknown' = 'no';

    // Prefer the backend when configured. On any error (network / server /
    // unconfigured) we fall back to the existing localStorage flow so the
    // user still sees the success state — matches prior behavior.
    if (isBackendConfigured()) {
      const result = await submitCooperation({
        name: formData.contactName,
        email: formData.email,
        organization: formData.institution,
        message: formData.message,
        type: formData.cooperationType,
      });
      if (result.ok === true) {
        setOutcome('server');
        setIsSubmitted(true);
        setSubmitting(false);
        return;
      }
      // result.ok === false here — safe to read .error/.message.
      const errKind = (result as { error?: string }).error;
      const errMsg = (result as { message?: string }).message;
      if (errKind === 'validation') {
        // Mirror server validation error to the user; do NOT persist locally.
        setFormError(errMsg || '提交失败，请检查表单');
        setSubmitting(false);
        return;
      }
      /* 落到下面的本机留档。**这里要分清「确定没送出」和「结果不明」**：
         offline 是请求压根没发（服务端地址为空）；
         network / server 则可能已经送达并处理了，只是响应没回来 ——
         那种情况下不许说「学院还没收到」，更不该叫人再提交一次。 */
      if (errKind === 'network' || errKind === 'server') {
        sentAtThisPoint = 'unknown';
        setSent('unknown');
      }
    }

    /* 走到这里有两种：**确定没送出**（没配后端，请求压根没发），
       或**结果不明**（网络 / 5xx —— 可能已经送达并处理了）。
       `sent` 已经在上面记好，措辞按它分，见下面的成功页。

       「内容已暂存在这台设备上」这句也要有凭据：看 persistLocal() 的返回值，
       写不成就不能这么说。 */
    setOutcome(persistLocal(sentAtThisPoint) ? 'local' : 'none');
    setIsSubmitted(true);
    setSubmitting(false);
  };

  if (isSubmitted) {
    return (
      <div className="flex-1 bg-white flex flex-col pt-safe-top animate-fade-in h-screen overflow-hidden">
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          {/* 措辞按**实际走到哪一步**分。原来三种情形都显示「申请已提交 ……
              2 个工作日内邮件联系」—— 后端没配或请求失败时那是不实的：
              没有任何东西被送出去，也不会有人收到。 */}
          <div
            className={`w-20 h-20 rounded-full flex items-center justify-center mb-6 border shadow-sm ${
              outcome === 'server'
                ? 'bg-emerald-50 text-emerald-500 border-emerald-100 animate-bounce-subtle'
                : 'bg-amber-50 text-amber-500 border-amber-100'
            }`}
          >
            <CheckCircle size={40} />
          </div>
          <h2 className="text-2xl font-black text-slate-900 mb-3 tracking-tight">
            {outcome === 'server'
              ? '申请已提交'
              : sent === 'unknown' ? '这次是否送到还不确定' : '申请还没送出'}
          </h2>
          <p className="text-slate-500 text-sm leading-relaxed mb-4 max-w-xs">
            {outcome === 'server'
              ? '感谢您对 AMAS 的关注！我们的机构合作专员将在 2 个工作日内通过邮件与您取得联系。'
              : sent === 'unknown'
                /* 结果不明：不说「学院没收到」，也不叫人再提交一次 —— 那会造成重复申请 */
                ? (outcome === 'local'
                    ? '请求已经发出去，但没收到服务器的答复，学院是否已经收到还不确定。内容已暂存在这台设备上。先别急着重复提交，可以直接邮件联系学院确认。'
                    : '请求已经发出去，但没收到服务器的答复，学院是否已经收到还不确定；而且内容也没能存到本机（可能是浏览器存储已满或处于隐私模式）。先别急着重复提交，可以直接邮件联系学院确认，必要时请自行保留您填写的内容。')
                /* 确定没送出（没配服务器地址）：这时才说得上「还没收到」，也才该叫人再提交一次 */
                : (outcome === 'local'
                    ? '这个版本没有配置服务器地址，申请没有发出去，学院那边还没有收到。内容已暂存在这台设备上，请稍后在网络正常时再提交一次。'
                    : '这个版本没有配置服务器地址，申请没有发出去；而且连暂存到本机也失败了（可能是浏览器存储已满或处于隐私模式）。内容没有保留，请稍后重新填写提交。')}
          </p>
          {outcome !== 'server' && (
            <p className="text-[11px] text-slate-400 leading-relaxed mb-6 max-w-xs">
              急需联系可直接发邮件到学院公开的合作邮箱，不必等这个表单。
            </p>
          )}
          <div className="mb-6" />
          <button 
            onClick={onBack}
            className="w-full max-w-xs py-4 bg-blue-900 text-white rounded-2xl font-bold shadow-xl shadow-blue-900/20 active:scale-95 transition-all"
          >
            返回首页
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-slate-50 flex flex-col pt-safe-top h-screen overflow-hidden animate-fade-in">
      {/* Header */}
      <div className="bg-white border-b border-slate-100 px-4 py-3 flex items-center shrink-0">
        <button onClick={onBack} className="p-1 -ml-1 rounded-full hover:bg-slate-100 text-slate-800 transition">
          <ChevronLeft size={24} />
        </button>
        <h2 className="ml-2 font-bold text-lg text-slate-900">机构合作</h2>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-hide pb-24">
        {/* Hero Section */}
        <div className="bg-gradient-to-br from-blue-900 to-blue-800 p-8 text-white relative overflow-hidden">
          <div className="absolute top-0 right-0 opacity-10 -mr-10 -mt-10"><Building2 size={200} /></div>
          <div className="relative z-10">
            <div className="bg-white/10 backdrop-blur-md px-3 py-1 rounded-full inline-flex items-center border border-white/20 mb-4">
              <Handshake size={14} className="mr-2 text-blue-200" />
              <span className="text-[10px] font-black uppercase tracking-widest text-blue-100">Institutional Cooperation</span>
            </div>
            <h1 className="text-2xl font-black mb-3 tracking-tight">携手 AMAS<br/>共享数字化宣教未来</h1>
            <p className="text-xs text-blue-100 leading-relaxed opacity-90 max-w-[240px]">
              连接亚洲宣教神学院，通过领先的教育技术与丰富的神学资源，为您的机构注入新动力。
            </p>
          </div>
        </div>

        {/* Benefits Grid */}
        <div className="p-5">
          <h3 className="text-sm font-black text-slate-900 mb-4 uppercase tracking-widest flex items-center">
            <div className="w-1.5 h-4 bg-blue-600 mr-2 rounded-full"></div>
            合作权益
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {[
              { icon: BookOpen, title: '课程订阅', desc: '全库神学课程授权', color: 'bg-indigo-50 text-indigo-600' },
              { icon: Users, title: '人才培养', desc: '宣教同工定向委培', color: 'bg-emerald-50 text-emerald-600' },
              { icon: Globe, title: '平台共享', desc: '社区与互动系统白标', color: 'bg-blue-50 text-blue-600' },
              { icon: ShieldCheck, title: '学术认证', desc: '学分互认与学位对接', color: 'bg-rose-50 text-rose-600' },
            ].map((item, idx) => (
              <div key={idx} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col items-start transition-transform hover:translate-y-[-2px]">
                <div className={`w-10 h-10 ${item.color} rounded-xl flex items-center justify-center mb-3`}>
                  <item.icon size={20} />
                </div>
                <h4 className="text-xs font-bold text-slate-800 mb-1">{item.title}</h4>
                <p className="text-[9px] text-slate-400 font-medium leading-tight">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Application Form */}
        <div className="p-5 pt-0">
          <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 relative overflow-hidden">
            <h3 className="text-base font-black text-slate-900 mb-6 flex items-center">
               <MessageSquare size={20} className="mr-2 text-blue-600" />
               合作意向申请
            </h3>
            
            {lastDraft && !draftRestored && (
              <div
                data-testid="coop-draft-recovery"
                role="status"
                className="mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-100 text-[11px] text-amber-800 leading-relaxed"
              >
                <p>
                  {lastDraft.sent === 'no'
                    ? '上次那份没有送出去'
                    : '上次那份是否送到学院还不确定'}
                  {typeof lastDraft.submittedAt === 'string' && lastDraft.submittedAt
                    ? `（${String(lastDraft.submittedAt).slice(0, 10)}）` : ''}
                  {/* 原来这里写「只有这个账号看得到」—— 那是一句安全保证。
                      scopedLocalStore 只是按账号分桶存放（键名带账号 id），
                      不加密，也拦不住能打开这台设备的人。说到分开存放为止。 */}
                  ，内容留在这台设备上，按账号分开存放（不是加密，能打开这台设备的人仍可能看到）。
                  {lastDraft.sent === 'no'
                    ? '可以填回表单再提交一次。'
                    /* 结果不明（含旧记录：没有证据就按不确定算）——
                       不催重复提交，先建议确认 */
                    : '可以填回表单，但先别急着直接重发；建议先邮件问学院有没有收到。'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFormData(prev => ({
                      institution: typeof lastDraft.institution === 'string' ? lastDraft.institution : prev.institution,
                      contactName: typeof lastDraft.contactName === 'string' ? lastDraft.contactName : prev.contactName,
                      email: typeof lastDraft.email === 'string' ? lastDraft.email : prev.email,
                      cooperationType: typeof lastDraft.cooperationType === 'string' ? lastDraft.cooperationType : prev.cooperationType,
                      message: typeof lastDraft.message === 'string' ? lastDraft.message : prev.message,
                    }));
                    setDraftRestored(true);     // 只提示一次；原件不动
                  }}
                  className="mt-2 inline-flex items-center px-3.5 rounded-full bg-amber-600 text-white text-[11px] font-bold"
                  style={{ minHeight: 44, minWidth: 44, paddingTop: 12, paddingBottom: 12, marginBottom: -6 }}
                >
                  填回表单
                </button>
              </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">机构名称</label>
                <input 
                  type="text" 
                  required
                  value={formData.institution}
                  onChange={e => setFormData({...formData, institution: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 text-sm font-medium focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 outline-none transition-all"
                  placeholder="请输入您的机构/堂会全称"
                />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">联系人</label>
                  <input 
                    type="text" 
                    required
                    value={formData.contactName}
                    onChange={e => setFormData({...formData, contactName: e.target.value})}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 text-sm font-medium focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 outline-none transition-all"
                    placeholder="您的姓名"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">合作类型</label>
                  <select 
                    value={formData.cooperationType}
                    onChange={e => setFormData({...formData, cooperationType: e.target.value})}
                    className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 text-sm font-medium focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 outline-none transition-all appearance-none"
                  >
                    <option>课程资源</option>
                    <option>人才委培</option>
                    <option>平台系统</option>
                    <option>赞助支持</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">工作邮箱</label>
                <input 
                  type="email" 
                  required
                  value={formData.email}
                  onChange={e => setFormData({...formData, email: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 text-sm font-medium focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 outline-none transition-all"
                  placeholder="example@org.com"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 ml-1">合作详情 (选填)</label>
                <textarea 
                  value={formData.message}
                  onChange={e => setFormData({...formData, message: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 text-sm font-medium min-h-[100px] resize-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 outline-none transition-all"
                  placeholder="简述您的合作需求或想法..."
                />
              </div>

              {formError && (
                <div className="bg-rose-50 border border-rose-100 rounded-xl px-4 py-2.5 flex items-center text-rose-700 text-xs font-bold animate-fade-in">
                  <span className="mr-2">⚠</span>{formError}
                </div>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-4 bg-blue-900 text-white rounded-2xl font-bold shadow-lg shadow-blue-900/10 flex items-center justify-center group active:scale-95 transition-all disabled:opacity-60"
              >
                {submitting ? '提交中...' : <>提交申请 <Send size={18} className="ml-2 group-hover:translate-x-1 transition-transform" /></>}
              </button>
            </form>
          </div>
        </div>

        {/* Success Partners Area */}
        <div className="p-5 pt-0">
          <div className="bg-slate-100/50 rounded-2xl p-4 border border-slate-200/50">
             <div className="flex items-center space-x-1 mb-3">
                {[1,2,3,4].map(i => <div key={i} className="w-1.5 h-1.5 rounded-full bg-blue-300"></div>)}
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Existing Partners</span>
             </div>
             <div className="flex flex-wrap gap-4 items-center opacity-40 grayscale group-hover:grayscale-0 transition-all">
                <span className="text-xs font-black tracking-tighter">MISSION ASIA</span>
                <span className="text-xs font-black tracking-tighter">GOSPEL TECH</span>
                <span className="text-xs font-black tracking-tighter">ASI_THEOLOGY</span>
                <span className="text-xs font-black tracking-tighter">CROSS_LIGHT</span>
             </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CooperationView;
