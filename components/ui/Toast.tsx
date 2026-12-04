import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * 全 App 唯一的轻提示。
 *
 * 不带图标：原来每条前面都有一个绿色对勾，连「发布失败」也打勾。
 * 停留时间按字数算，长一点的说明来得及读完。读屏会念出来。
 */
export const toastDuration = (text: string): number => Math.min(9000, Math.max(3000, 1500 + text.length * 110));

export const Toast: React.FC<{ message: string | null; testId?: string }> = ({ message, testId }) => {
  const [mounted, setMounted] = useState(false);       // 服务端渲染时没有 body 可挂
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div role="status" aria-live="polite" className="fixed inset-x-0 top-0 z-[10100] max-w-md mx-auto px-6 pt-[calc(env(safe-area-inset-top)+64px)] flex justify-center pointer-events-none">
      {message && (
        <div data-testid={testId} className="max-w-full rounded-2xl bg-slate-900 text-white text-sm leading-relaxed px-4 py-2.5 shadow-lg animate-fade-in">
          {message}
        </div>
      )}
    </div>,
    document.body,
  );
};

export function useToast(): { message: string | null; showToast: (text: string) => void } {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef(0);
  const showToast = useCallback((text: string) => {
    window.clearTimeout(timer.current);      // 后一条不被前一条的计时器提前收走
    setMessage(text);
    timer.current = window.setTimeout(() => setMessage(null), toastDuration(text));
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { message, showToast };
}
