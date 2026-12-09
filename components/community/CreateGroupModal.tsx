import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Contact } from './data';

/* 从 CommunityView.tsx 按页面拆出（U-06）。代码原样搬来，用到的状态由校友圈页传入。 */

/**
 * 发起群聊。
 *
 * 本轮走完整使用流程时修掉的四件事：
 *  1. 关闭键 20×20 且没有可访问名称 —— 读屏念到一个没名字的按钮
 *  2. Esc 关不掉 —— 只能点叉或点背景，键盘用户没有出路
 *  3. 打开后焦点不进弹窗 —— 键盘用户得从页面开头一路 Tab 过来
 *  4. 提交键 disabled 但**没有任何说明为什么** —— 用户只看到一个灰按钮，
 *     不知道是缺群名还是缺成员（实测「选择成员 (0)」那个计数不足以说明）
 */
const CreateGroupModal: React.FC<{onClose: () => void, onCreate: (name: string, members: string[]) => void, contacts: Contact[]}> = ({ onClose, onCreate, contacts }) => {
    const [groupName, setGroupName] = useState("");
    const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
    const nameRef = useRef<HTMLInputElement>(null);
    const toggleMember = (id: string) => { if (selectedMembers.includes(id)) { setSelectedMembers(selectedMembers.filter(m => m !== id)); } else { setSelectedMembers([...selectedMembers, id]); } };

    // Esc 关闭 + 打开后把焦点带进弹窗（群名输入框是第一件要做的事）。
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
        document.addEventListener('keydown', onKey);
        nameRef.current?.focus();
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    const missingName = !groupName.trim();
    const missingMembers = selectedMembers.length === 0;
    const blocked = missingName || missingMembers;
    /** 灰掉的按钮必须说清为什么。 */
    const reason = missingName && missingMembers ? '请填写群名称，并至少选择一位成员'
        : missingName ? '请填写群名称'
        : '请至少选择一位成员';

    return (<div className="absolute inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in" onClick={onClose} role="dialog" aria-modal="true" aria-label="发起群聊"><div className="bg-white w-full max-sm rounded-3xl p-6 animate-scale-in relative shadow-2xl flex flex-col max-h-[80vh]" onClick={e => e.stopPropagation()}><button onClick={onClose} aria-label="关闭" className="absolute top-4 right-4 text-slate-500 hover:text-slate-600 before:absolute before:-inset-3 before:content-['']"><X size={20}/></button><h3 className="text-lg font-bold text-slate-900 mb-6">发起群聊</h3><div className="mb-4"><label htmlFor="create-group-name" className="block text-xs font-bold text-slate-600 mb-2">群名称</label><input id="create-group-name" ref={nameRef} type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-sm text-slate-900 focus:ring-2 focus:ring-navy-900 outline-none" placeholder="例如：神学讨论组" /></div><div className="flex-1 overflow-y-auto mb-4 -mx-2 px-2 custom-scrollbar"><label className="block text-xs font-bold text-slate-600 mb-2">选择成员 ({selectedMembers.length})</label><div className="space-y-2">{contacts.map(contact => { const on = selectedMembers.includes(contact.id); return (<button type="button" key={contact.id} onClick={() => toggleMember(contact.id)} aria-pressed={on} className={`w-full text-left flex items-center p-3 rounded-xl border cursor-pointer transition-all ${on ? 'border-blue-500 bg-blue-50' : 'border-slate-100 hover:bg-slate-50'}`}><div className={`w-5 h-5 rounded-full border flex items-center justify-center mr-3 shrink-0 ${on ? 'bg-blue-600 border-blue-600' : 'bg-white border-slate-300'}`}>{on && <Check size={12} className="text-white" strokeWidth={3}/>}</div><img src={contact.avatar} alt="" className="w-10 h-10 rounded-squircle mr-3 object-cover" /><div><div className="text-sm font-bold text-slate-900">{contact.name}</div></div></button>); })}</div></div><p id="create-group-hint" className={`text-[12px] mb-2 leading-relaxed ${blocked ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>{blocked ? reason : `将创建「${groupName.trim()}」，成员 ${selectedMembers.length} 人`}</p><button onClick={(e) => { e.preventDefault(); if (blocked) return; onCreate(groupName, selectedMembers); }} disabled={blocked} aria-describedby="create-group-hint" className="w-full bg-navy-900 text-white py-3.5 rounded-xl font-bold shadow-lg hover:bg-navy-700 disabled:opacity-50 disabled:shadow-none transition-all">创建群组</button></div></div>);
};

export default CreateGroupModal;
