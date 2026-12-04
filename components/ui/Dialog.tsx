import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { pushBackHandler } from '../../services/navigation/backButton';

/**
 * 全 App 唯一的弹窗外壳。
 *
 * 各页原来各写各的弹窗：有的没有对话框语义，有的按 Esc 关不掉，有的打开之后
 * 焦点还留在背后那一页。这里把那几件事一次做完，页面只管内容。
 *
 *   语义      role=dialog + aria-modal + 标题
 *   键盘      Esc 或安卓返回键关闭；Tab 不跑到背后去
 *   焦点      打开时移进来，关闭时还给原来的按钮
 *   背景滚动  打开期间锁住
 *   关闭键    44×44，读屏念「关闭」
 */

const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** 正在打开的弹窗，后开的在上面。Esc / Tab 只归最上面那个管。 */
const stack: symbol[] = [];

export function useDialogBehavior(onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const me = Symbol('dialog');
    stack.push(me);
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const releaseBack = pushBackHandler(() => { closeRef.current(); return true; });

    return () => {
      releaseBack();
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(me), 1);
      document.body.style.overflow = overflow;
      if (opener && document.contains(opener)) opener.focus?.({ preventScroll: true });
    };
  }, []);

  return panelRef;
}

export interface DialogProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** center：居中卡片；sheet：从底部升起；full：占满整屏。 */
  placement?: 'center' | 'sheet' | 'full';
  /** 深色房间里用 dark。 */
  tone?: 'light' | 'dark';
  /** 标题左边的返回键等。 */
  leading?: React.ReactNode;
  /** 固定在底部、不随内容滚动的操作区。 */
  footer?: React.ReactNode;
  /** 点遮罩不关闭（正在填写、怕误触时用）。 */
  keepOpenOnBackdrop?: boolean;
}

const Dialog: React.FC<DialogProps> = ({
  title, onClose, children, placement = 'center', tone = 'light', leading, footer, keepOpenOnBackdrop,
}) => {
  const titleId = useId();
  const panelRef = useDialogBehavior(onClose);
  const dark = tone === 'dark';

  const frame = placement === 'center'
    ? 'items-center justify-center p-5'
    : placement === 'sheet' ? 'items-end' : 'items-stretch';
  const panel = placement === 'center'
    ? 'rounded-3xl max-h-[85dvh]'
    : placement === 'sheet' ? 'rounded-t-3xl max-h-[85dvh]' : 'h-full';

  return createPortal(
    <div
      className={`fixed inset-0 z-[10050] max-w-md mx-auto flex bg-black/60 animate-fade-in ${frame}`}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !keepOpenOnBackdrop) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`w-full flex flex-col outline-none shadow-2xl ${panel} ${placement === 'center' ? 'animate-scale-in' : 'animate-slide-up'} ${
          dark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}`}
      >
        <div className={`flex items-center gap-1 pl-5 pr-2 pt-2 shrink-0 ${placement === 'full' ? 'pt-safe-top' : ''}`}>
          {leading}
          <h3 id={titleId} className="flex-1 min-w-0 text-lg font-bold py-2 truncate">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className={`w-11 h-11 shrink-0 flex items-center justify-center rounded-full ${
              dark ? 'text-slate-300 active:bg-white/10' : 'text-slate-500 active:bg-slate-100'}`}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className={`flex-1 min-h-0 overflow-y-auto px-5 pt-1 ${footer ? 'pb-3' : 'pb-[calc(env(safe-area-inset-bottom)+20px)]'}`}>
          {children}
        </div>
        {footer && (
          <div className="shrink-0 px-5 pt-2 pb-[calc(env(safe-area-inset-bottom)+16px)]">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default Dialog;
