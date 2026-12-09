import React, { useEffect, useRef, useState } from 'react';
import { scrollBehavior } from '../services/motion';
import { createPortal } from 'react-dom';
import { Headset, Send, X } from 'lucide-react';
import { getSupportReply, QUICK_QUESTIONS } from '../services/aiSupportService';

interface Msg {
  id: string;
  role: 'user' | 'model';
  text: string;
  /** 这条是智能模式掉下来之后、由内置 FAQ 顶上的 —— 要跟用户说一声。 */
  degraded?: boolean;
  ai?: boolean;
}

const WELCOME =
  '你好。报名入学、学位课程、上课方式、开证明，都可以在这里问。也可以直接点下面的常见问题。';

/**
 * AMAS 智能客服 — 全屏聊天覆盖层。
 * 学院开通了 AI 就由 AI 依据 content/supportFaq.ts 回答，否则给现成答复。
 */
const AIServiceChat: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [messages, setMessages] = useState<Msg[]>([
    { id: 'w', role: 'model', text: WELCOME },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  /* 同步的 in-flight 标记。`busy` 是 state，要等重渲染后闭包才读得到；两次激活落在
     同一次重渲染之前时，第二次读到的仍是 false，同一个问题会发两次请求（T-030）。 */
  const inFlight = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: scrollBehavior() });
  }, [messages, busy]);

  const ask = async (raw: string) => {
    const q = raw.trim();
    if (!q || busy || inFlight.current) return;
    inFlight.current = true;
    setInput('');
    const userMsg: Msg = { id: `u-${Date.now()}`, role: 'user', text: q };
    setMessages(prev => [...prev, userMsg]);
    setBusy(true);
    try {
      const history = messages
        .filter(m => m.id !== 'w')
        .map(m => ({ role: m.role, text: m.text }));
      const reply = await getSupportReply(q, history);
      /* 答复到底是不是模型给的，要分得清。 */
      setMessages(prev => [...prev, {
        id: `m-${Date.now()}`, role: 'model', text: reply.text, degraded: reply.degraded, ai: reply.source === 'ai',
      }]);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const showQuick = messages.length <= 2;

  // Portal to <body>: escapes any ancestor stacking context so the overlay
  // (and its input bar) reliably covers the bottom tab bar.
  return createPortal(
    <div className="fixed inset-0 z-[120] max-w-md mx-auto flex flex-col bg-slate-50 animate-fade-in">
      {/* Header */}
      <div
        className="flex items-center px-4"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)',
          paddingBottom: 12,
          background: 'linear-gradient(160deg, rgb(var(--bg-navy-700)) 0%, rgb(var(--bg-navy-900)) 70%)',
          borderBottom: '1px solid rgb(var(--bd-gold-300) / .3)',
        }}
      >
        <div
          className="flex items-center justify-center shrink-0"
          style={{
            width: 38, height: 38, borderRadius: '50%',
            background: 'rgba(255,255,255,0.08)',
            border: '1.5px solid rgb(var(--bd-gold-300) / .55)',
          }}
        >
          <Headset size={19} color="rgb(var(--fg-gold-300))" strokeWidth={2} />
        </div>
        <div className="flex-1 min-w-0" style={{ marginLeft: 10 }}>
          <p className="text-white font-bold" style={{ fontSize: 15, margin: 0, lineHeight: '20px' }}>AMAS 智能客服</p>
          <p style={{ fontSize: 12, margin: 0, color: 'rgb(var(--fg-gold-300) / .9)', lineHeight: '14px' }}>
            招生与学务咨询
          </p>
        </div>
        <button onClick={onClose} aria-label="关闭客服" className="tap p-2 -mr-1 rounded-full text-white/70 hover:text-white hover:bg-white/10 transition">
          <X size={20} />
        </button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.map(m => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className="max-w-[85%] whitespace-pre-wrap"
              style={{
                padding: '10px 13px',
                borderRadius: m.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                fontSize: 13.5, lineHeight: '21px',
                ...(m.role === 'user'
                  ? { background: 'rgb(var(--bg-navy-900))', color: 'rgb(var(--fg-white))' }
                  : { background: 'rgb(var(--bg-white))', color: 'rgb(var(--fg-slate-800))', border: '1px solid rgb(var(--bd-stone-200))', boxShadow: '0 1px 3px rgb(var(--c-slate-900) / .05)' }),
              }}
            >
              {m.text}
              {m.ai && (
                <p style={{ marginTop: 8, fontSize: 12, lineHeight: '17px', color: 'rgb(var(--fg-slate-600))' }}>由 AI 生成，重要的事请向教务处核实。</p>
              )}
              {m.degraded && (
                <p style={{ marginTop: 8, fontSize: 12, lineHeight: '16px', color: 'rgb(var(--fg-gold-700))' }}>
                  智能客服这会儿连不上，上面这条是常见问题里的现成答复 —— 不是针对你这句话生成的。
                  需要准确答复请联系教务处邮箱。
                </p>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div
              className="flex items-center"
              style={{
                gap: 5, padding: '12px 14px', borderRadius: '16px 16px 16px 4px',
                background: 'rgb(var(--bg-white))', border: '1px solid rgb(var(--bd-stone-200))',
              }}
            >
              {[0, 1, 2].map(i => (
                <span
                  key={i}
                  className="animate-bounce"
                  style={{
                    width: 6, height: 6, borderRadius: '50%', backgroundColor: 'rgb(var(--bg-gold-500))',
                    animationDelay: `${i * 0.15}s`,
                  }}
                />
              ))}
            </div>
          </div>
        )}
        {showQuick && !busy && (
          <div className="flex flex-wrap" style={{ gap: 8, paddingTop: 4 }}>
            {QUICK_QUESTIONS.map(q => (
              <button
                key={q}
                onClick={() => ask(q)}
                style={{
                  fontSize: 12, fontWeight: 600, color: 'rgb(var(--fg-navy-900))',
                  border: '1px solid rgb(var(--bd-navy-900) / .25)', borderRadius: 999,
                  padding: '7px 12px', minHeight: 44, background: 'rgb(var(--bg-white))',
                }}
                className="active:scale-95 transition-transform"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <div
        className="flex items-center px-3"
        style={{
          paddingTop: 10,
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)',
          backgroundColor: 'rgb(var(--bg-white))',
          borderTop: '1px solid rgb(var(--bd-stone-200))',
          gap: 8,
        }}
      >
        <input aria-label="请输入您的问题"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && ask(input)}
          placeholder="请输入您的问题…"
          className="flex-1 bg-slate-100 rounded-full outline-none focus:ring-2 focus:ring-navy-900"
          style={{ fontSize: 16, padding: '10px 16px', minHeight: 44, border: 'none' }}
        />
        <button
          onClick={() => ask(input)}
          disabled={!input.trim() || busy}
          aria-label="发送"
          className="tap flex items-center justify-center shrink-0 active:scale-90 transition-transform disabled:opacity-40"
          style={{ width: 42, height: 42, borderRadius: '50%', background: 'rgb(var(--bg-navy-900))' }}
        >
          <Send size={17} color="rgb(var(--fg-gold-300))" />
        </button>
      </div>
    </div>,
    document.body,
  );
};

export default AIServiceChat;
