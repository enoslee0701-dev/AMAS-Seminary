import React, { useEffect, useRef, useState } from 'react';
import { X, EyeOff, Send } from 'lucide-react';
import { PT, MODAL_WIDTH } from './prayerTheme';

/**
 * 写代祷的 Bottom Sheet。
 *
 * 取代原先常驻页面的大输入框——输入区不应长期占据版面。
 * 底部内边距吃满 safe-area，键盘弹出时不被遮挡。
 */

interface Props {
  open: boolean;
  onClose: () => void;
  /** 返回 true 表示发布成功，Sheet 自行关闭并清空 */
  onSubmit: (text: string, anonymous: boolean) => Promise<boolean>;
  disabled?: boolean;
  disabledHint?: string;
}

const MAX = 500;

const PrayerBottomSheet: React.FC<Props> = ({ open, onClose, onSubmit, disabled, disabledHint }) => {
  const [text, setText] = useState('');
  const [anon, setAnon] = useState(false);
  const [sending, setSending] = useState(false);
  /* 同步的 in-flight 标记（T-030）：只靠 `sending` state，连点两次落在同一次重渲染之前时
     会提交两次。它也不随关闭 Sheet 重置 —— 请求还在路上时重新打开，照样不许再提交一次。 */
  const sendingRef = useRef(false);

  useEffect(() => { if (!open) { setText(''); setAnon(false); setSending(false); } }, [open]);

  if (!open) return null;

  const submit = async () => {
    const t = text.trim();
    if (!t || sending || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    let ok = false;
    try {
      ok = await onSubmit(t, anon);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-[140] flex flex-col justify-end animate-fade-in">
      {/* 遮罩 */}
      <button aria-label="关闭" onClick={onClose}
        className="absolute inset-0" style={{ background: 'rgb(var(--bg-navy-950) / .28)' }} />

      <div className={`relative ${MODAL_WIDTH} w-full animate-slide-up`}
        style={{
          background: PT.card,
          borderTopLeftRadius: 22, borderTopRightRadius: 22,
          boxShadow: '0 -8px 32px rgb(var(--c-navy-900) / .16)',
          paddingBottom: 'calc(env(safe-area-inset-bottom) + 14px)',
        }}>
        <div className="flex items-center px-5 pt-4 pb-3">
          <h3 className="font-bold text-[16px]" style={{ color: PT.navy }}>写下代祷</h3>
          <button onClick={onClose} aria-label="取消" className="tap ml-auto p-1 active:scale-90" style={{ color: PT.muted }}>
            <X size={18} />
          </button>
        </div>
        <div style={{ height: 1, background: PT.dividerFill }} />

        <div className="px-5 pt-4">
          <textarea
            aria-label="需要代祷的事"
            value={text}
            onChange={e => setText(e.target.value.slice(0, MAX))}
            rows={4}
            autoFocus
            disabled={disabled}
            placeholder={disabled ? (disabledHint ?? '暂时无法发布') : '写下需要代祷的事…'}
            className="w-full rounded-2xl px-4 py-3 text-[13.5px] outline-none resize-none disabled:opacity-50"
            style={{ background: PT.neutralWash, color: PT.navy, lineHeight: 1.8 }}
          />
          <div className="flex items-center mt-3">
            <button
              onClick={() => setAnon(v => !v)}
              disabled={disabled}
              className="inline-flex items-center gap-1.5 text-[12px] rounded-full px-3 py-1.5 transition active:scale-95"
              style={anon
                ? { color: PT.gold, background: PT.goldWash }
                : { color: PT.muted, background: PT.neutralWash }}
            >
              <EyeOff size={12} /> 匿名分享{anon ? '（已开启）' : ''}
            </button>
            <span className="ml-auto text-[12px]" style={{ color: PT.faint }}>{text.length}/{MAX}</span>
          </div>

          <p className="text-[12px] leading-relaxed mt-3" style={{ color: PT.faint }}>
            仅本房间成员可见。涉及他人的内容请先征得对方同意，请勿填写他人的病历、住址等敏感信息。
          </p>
          {anon && (
            <p className="text-[12px] leading-relaxed mt-2 rounded-xl px-3 py-2"
               style={{ color: PT.body, background: PT.goldWash }}>
              匿名后，房内其他成员及房主不会看到你的身份；系统仍会保留账号关联，用于内容管理与安全保护。
            </p>
          )}

          <div className="flex items-center gap-2.5 mt-4">
            <button onClick={onClose}
              className="flex-1 h-11 rounded-full text-[13px] font-medium active:scale-[.98] transition"
              style={{ color: PT.body, background: PT.neutralWash }}>
              取消
            </button>
            <button onClick={submit} disabled={disabled || !text.trim() || sending}
              className="flex-1 h-11 rounded-full text-[13px] font-bold text-white inline-flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[.98] transition"
              style={{ background: PT.navyFill, boxShadow: '0 5px 14px rgb(var(--c-navy-900) / .26)' }}>
              <Send size={15} strokeWidth={2.2} /> {sending ? '发布中…' : '发布'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PrayerBottomSheet;
