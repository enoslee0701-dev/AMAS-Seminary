import React, { useEffect, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { useGeminiLive } from '../useGeminiLive';

/**
 * AI 语音陪伴。默认不开放（services/features.ts · aiPastor）。
 *
 * 先说明、再由用户自己点「开始」，这时才申请麦克风。
 * 连接只在这张面板打开期间存在：关掉面板就断开、麦克风灯就熄。
 */
const AiPastorSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [notice, setNotice] = useState<string | null>(null);
  const { connectToGemini, disconnectFromGemini, isAiConnected, isAiLoading, isAiSpeaking, isMicOnRef } =
    useGeminiLive({ showToast: setNotice });
  const [micOn, setMicOn] = useState(true);
  useEffect(() => { isMicOnRef.current = isAiConnected && micOn; }, [isAiConnected, micOn, isMicOnRef]);

  return (
    <Dialog
      title="AI 语音陪伴"
      onClose={onClose}
      placement="sheet"
      footer={isAiConnected ? (
        <div className="flex gap-3">
          <button type="button" aria-pressed={micOn} onClick={() => setMicOn(v => !v)} className="flex-1 h-12 rounded-xl bg-slate-100 text-slate-900 font-bold flex items-center justify-center gap-2">
            {micOn ? <Mic size={18} aria-hidden="true" /> : <MicOff size={18} aria-hidden="true" />}
            {micOn ? '关闭麦克风' : '打开麦克风'}
          </button>
          <button type="button" onClick={disconnectFromGemini} className="flex-1 h-12 rounded-xl bg-rose-50 text-rose-700 font-bold">结束</button>
        </div>
      ) : (
        <button type="button" disabled={isAiLoading} onClick={() => { setNotice(null); void connectToGemini(); }} className="w-full h-12 rounded-xl bg-blue-900 text-white font-bold disabled:opacity-60">
          {isAiLoading ? '连接中…' : '同意并开始'}
        </button>
      )}
    >
      {isAiConnected ? (
        <p role="status" className="py-6 text-center text-slate-700">{isAiSpeaking ? '正在说话…' : '正在听，请说'}</p>
      ) : (
        <ul className="space-y-2.5 text-[15px] leading-relaxed text-slate-700 list-disc pl-5">
          <li>和你说话的是人工智能，不是真的牧师，说的话也不代表学院的教导。</li>
          <li>开始之后会使用麦克风，你说的话会传给 AI 服务商处理。</li>
          <li>遇到危机或需要辅导，请联系你的牧者或当地的紧急电话。</li>
        </ul>
      )}
      {notice && <p role="status" className="mt-4 text-sm text-slate-600">{notice}</p>}
    </Dialog>
  );
};

export default AiPastorSheet;
