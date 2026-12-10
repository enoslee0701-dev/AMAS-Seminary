import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { LIVE_LIMITS, type ChatMessage } from '../../../services/liveService';
import type { RoomLive } from './useRoomLive';
import type { StagePerson } from '../stage/StageGrid';
import PersonSafetyActions from '../safety/PersonSafetyActions';
import { useBlocked } from '../../../services/blockList';

/**
 * 语音房 2.0 · 公屏文字（V-06）。设计文档 §6.6。
 *
 *   ≤ 200 字；每人 3 秒 1 条（服务器限）；只在服务器内存里，本场结束就没了——界面上如实写出来。
 *   点一条：自己的可以删；主持可以删任何一条、对发的人本场禁言 / 解除禁言（房主 / 同工不能被禁言，服务器会拒绝）。
 *   名字：发送时服务器从在线名单取的；没有就从在线名单找；都没有写「弟兄姊妹」。
 *   第 2 期：别人的发言也能点开——举报、屏蔽（任何人），拉黑（主持）。我屏蔽的人的发言不显示，只写隐藏了几条。
 */

interface Props {
  /** 举报 / 拉黑要用；没有时只能屏蔽。 */
  roomId?: string;
  live: RoomLive;
  meId: string;
  isManager: boolean;
  people: ReadonlyMap<string, StagePerson>;
  showToast: (m: string) => void;
  dark?: boolean;
}

const ChatPanel: React.FC<Props> = ({ roomId, live, meId, isManager, people, showToast, dark = true }) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [picked, setPicked] = useState<ChatMessage | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const blocked = useBlocked();

  // 新消息到达：滚到底
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [live.chat.length]);

  if (live.status !== 'ready') {
    return live.status === 'error'
      ? <p role="status" className={`text-xs ${dark ? 'text-white/70' : 'text-slate-600'}`}>公屏暂时连不上</p>
      : null;
  }

  const nameOf = (m: ChatMessage) => (m.userId === meId ? '我' : m.name || people.get(m.userId)?.name || '弟兄姊妹');
  const len = [...text].length;
  const over = len > LIVE_LIMITS.chatMaxChars;
  const box = dark ? 'bg-white/5' : 'bg-white border border-slate-200';
  const sub = dark ? 'text-white/70' : 'text-slate-600';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || over || sending) return;
    setSending(true);
    const r = await live.sendChat(text);
    setSending(false);
    if (r.ok === false) showToast(r.message);
    else setText('');
  };

  const shown = live.chat.filter(m => m.userId === meId || !blocked.has(m.userId));
  const hiddenCount = live.chat.length - shown.length;
  const pickedBanned = picked ? live.bannedList.includes(picked.userId) : false;
  const pickedMine = picked?.userId === meId;
  const sheetBtn = `w-full min-h-[48px] rounded-2xl text-base font-bold ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-900'}`;

  return (
    <section aria-label="公屏" className={`rounded-2xl p-3 ${box}`}>
      <div className="flex items-baseline justify-between mb-2">
        <h3 className="text-sm font-bold">公屏</h3>
        <span className={`text-xs ${sub}`}>只保留本场最近 100 条，不存档</span>
      </div>
      {shown.length === 0 ? (
        <p className={`text-sm ${sub} py-2`}>还没有人说话。</p>
      ) : (
        <ol ref={listRef} className="max-h-64 overflow-y-auto space-y-1.5" aria-live="polite">
          {shown.map(m => {
            const body = (
              <>
                <span className={`font-bold mr-1.5 ${dark ? 'text-blue-200' : 'text-blue-700'}`}><bdi dir="auto">{nameOf(m)}</bdi></span>
                <bdi dir="auto" className="break-words">{m.text}</bdi>
              </>
            );
            return (
              <li key={m.id} className="text-sm leading-relaxed">
                <button type="button" className="w-full text-left rounded-lg px-1 -mx-1 active:bg-white/10"
                  aria-label={`${nameOf(m)}：${m.text}（点开操作）`} onClick={() => setPicked(m)}>
                  {body}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {hiddenCount > 0 && (
        <p className={`text-xs mt-1 ${sub}`}>已隐藏 {hiddenCount} 条你屏蔽的人的发言</p>
      )}

      {live.banned ? (
        <p role="status" className={`text-sm mt-3 ${sub}`}>你在本场已被主持禁言，可以继续听。</p>
      ) : (
        <form onSubmit={submit} className="flex items-center gap-2 mt-3">
          <label htmlFor="live-chat-input" className="sr-only">说点什么</label>
          <input id="live-chat-input" value={text} onChange={e => setText(e.target.value)} placeholder="说点什么…"
            maxLength={LIVE_LIMITS.chatMaxChars + 20} autoComplete="off" enterKeyHint="send"
            className={`flex-1 min-w-0 h-11 rounded-full px-4 text-base ${dark ? 'bg-white/10 text-white placeholder-white/50' : 'bg-slate-100 text-slate-900 placeholder-slate-500'}`} />
          <button type="submit" disabled={!text.trim() || over || sending} aria-label="发送"
            className="w-11 h-11 shrink-0 rounded-full bg-blue-600 text-white flex items-center justify-center disabled:opacity-50">
            <Send size={18} aria-hidden="true" />
          </button>
        </form>
      )}
      {len > LIVE_LIMITS.chatMaxChars - 20 && (
        <p className={`text-xs mt-1 ${over ? 'text-rose-400' : sub}`}>{len} / {LIVE_LIMITS.chatMaxChars}</p>
      )}

      {picked && (
        <Dialog title={`${nameOf(picked)}的发言`} onClose={() => setPicked(null)} placement="sheet" tone={dark ? 'dark' : 'light'}>
          <div className="flex flex-col gap-3">
            <p className="text-sm opacity-80 break-words"><bdi dir="auto">{picked.text}</bdi></p>
            {(pickedMine || isManager) && (
              <button type="button" className={sheetBtn} onClick={async () => {
                const r = await live.deleteChat(picked.id);
                if (r.ok === false) showToast(r.message);
                setPicked(null);
              }}>删除这条</button>
            )}
            {isManager && !pickedMine && (
              <button type="button" className={sheetBtn} onClick={async () => {
                const r = await live.setBan(picked.userId, !pickedBanned);
                showToast(r.ok === false ? r.message : pickedBanned ? '已解除禁言' : '已禁言，本场内不能再发文字和回应');
                setPicked(null);
              }}>{pickedBanned ? '解除禁言' : '本场禁言'}</button>
            )}
            {!pickedMine && (
              <PersonSafetyActions roomId={roomId} person={{ userId: picked.userId, name: nameOf(picked) }} kind="chat"
                isManager={isManager} showToast={showToast} onDone={() => setPicked(null)} dark={dark} />
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
};

export default ChatPanel;
