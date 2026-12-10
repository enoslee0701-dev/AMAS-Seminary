import React, { useEffect, useState } from 'react';
import Dialog from '../../ui/Dialog';
import { ALIAS_MAX, fetchMyAlias, setMyAlias } from '../../../services/roomAliasService';

/**
 * 宣教分享房 · 我的化名（V-DEC5，Enos 2026-12-10 按建议定）。设计文档 §5.9。
 *
 *   化名只在这个房间有效；别人看到「化名（化名）」，没有头像；主持仍看得到真实账号——这三句如实写在设置框里。
 *   不能带职分称呼（服务器会拒绝，并说原因）。
 *   房主还没声明安全模式（刚进房的一小会儿）时，服务器说不行就照实说，可以稍后再试。
 */

interface Props {
  roomId: string;
  showToast: (m: string) => void;
  /** 改完让在线名单马上刷新，台上和成员列表的名字跟着变。 */
  onChanged: () => void;
}

const MissionAlias: React.FC<Props> = ({ roomId, showToast, onChanged }) => {
  const [alias, setAlias] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchMyAlias(roomId).then(r => { if (alive && r.ok) setAlias(r.value.alias); });
    return () => { alive = false; };
  }, [roomId]);

  const save = async (next: string | null) => {
    if (busy) return;
    setBusy(true);
    const r = await setMyAlias(roomId, next);
    setBusy(false);
    if (r.ok === false) { showToast(r.message); return; }
    setAlias(r.value);
    setOpen(false);
    showToast(r.value ? `本房里大家会看到「${r.value}（化名）」` : '已不用化名');
    onChanged();
  };

  const len = [...draft.trim()].length;
  const small = 'min-h-[44px] px-3 rounded-full text-sm font-bold bg-white/10 text-white';

  return (
    <section aria-label="我的化名" className="rounded-2xl p-4 bg-white/5 flex items-center gap-3">
      <p className="flex-1 min-w-0 text-sm">
        {alias ? <>本房里我叫「<bdi dir="auto">{alias}</bdi>」（化名）</> : '在本房可以用化名发言'}
      </p>
      <button type="button" className={small} onClick={() => { setDraft(alias ?? ''); setOpen(true); }}>
        {alias ? '改化名' : '用化名'}
      </button>
      {open && (
        <Dialog title="本房化名" onClose={() => setOpen(false)} placement="sheet" tone="dark">
          <div className="flex flex-col gap-3">
            <label htmlFor="mission-alias" className="text-sm font-bold">化名（{ALIAS_MAX} 个字以内）</label>
            <input id="mission-alias" value={draft} onChange={e => setDraft(e.target.value)} maxLength={ALIAS_MAX + 4} autoComplete="off"
              className="h-11 rounded-full px-4 text-base bg-white/10 text-white placeholder-white/50" placeholder="例如：小李" />
            <ul className="text-sm text-white/80 list-disc pl-5 space-y-1">
              <li>只在这个房间有效，不会带到别的房间；只存在服务器内存里，服务器重启或房主关掉安全模式后要重新设。</li>
              <li>大家看到的是「化名（化名）」，看不到你的头像。</li>
              <li>主持仍看得到你的真实账号。</li>
              <li>不能带职分称呼（如牧师、传道、长老）。</li>
            </ul>
            <button type="button" disabled={busy || len === 0 || len > ALIAS_MAX}
              className="w-full min-h-[48px] rounded-2xl text-base font-bold bg-blue-600 text-white disabled:opacity-50"
              onClick={() => save(draft.trim())}>保存化名</button>
            {alias && (
              <button type="button" disabled={busy} className="w-full min-h-[48px] rounded-2xl text-base font-bold bg-white/10 text-white"
                onClick={() => save(null)}>不用化名</button>
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
};

export default MissionAlias;
