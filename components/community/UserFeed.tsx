import React from 'react';
import { ChevronLeft } from 'lucide-react';

interface Props {
  user: { name: string; avatar: string; role: string };
  onBack: () => void;
  children?: React.ReactNode;
}

/** 某个人发过的动态。 */
const UserFeed: React.FC<Props> = ({ user, onBack, children }) => (
  <div className="fixed inset-0 z-[9000] max-w-md mx-auto bg-slate-50 flex flex-col animate-slide-in-right">
    <header className="pt-safe-top bg-white border-b border-slate-100">
      <div className="h-14 flex items-center px-2">
        <button type="button" onClick={onBack} aria-label="返回" className="w-11 h-11 flex items-center justify-center text-slate-800">
          <ChevronLeft size={24} aria-hidden="true" />
        </button>
        <img src={user.avatar} alt="" className="w-8 h-8 rounded-squircle object-cover bg-slate-100 ml-1" />
        <h2 className="ml-2.5 text-[16px] font-bold text-slate-900 truncate"><bdi dir="auto">{user.name}</bdi></h2>
      </div>
    </header>
    <div className="flex-1 overflow-y-auto px-4 pb-28">
      {React.Children.count(children) > 0 ? children : (
        <p className="py-16 text-center text-[16px] text-slate-600">还没有发过动态</p>
      )}
    </div>
  </div>
);

export default UserFeed;
