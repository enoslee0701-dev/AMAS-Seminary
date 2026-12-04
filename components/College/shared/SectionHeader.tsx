
import React from 'react';
import PageHeader from '../../ui/PageHeader';
import { SCHOOL } from '../../../content/school';
import {
  ChevronLeft, Stamp, MapPin,
  AlertCircle, CheckCircle
} from 'lucide-react';

interface SubViewProps {
  onBack: () => void;
}

// 16. 教授评价 & 成绩确认 (Restricted Access)
interface RestrictedAccessProps extends SubViewProps {
  selectedItem: string;
}

export const RestrictedAccessView = ({ onBack, selectedItem }: RestrictedAccessProps) => (
   <div className="min-h-screen bg-slate-50 pb-24">
      <PageHeader title={selectedItem} onBack={onBack} />
      <div className="px-5 pt-content-safe">
         <p className="mt-8 text-base text-slate-900 font-semibold">这里还没有接通</p>
         <p className="mt-2 text-[15px] leading-relaxed text-slate-700">
            {selectedItem === '教授评价' ? '目前不能在 App 里评教。' : '目前不能在 App 里查成绩。'}
            需要的话请写信给教务处：<a href={`mailto:${SCHOOL.email}`} className="font-semibold text-blue-900 underline underline-offset-2">{SCHOOL.email}</a>
         </p>
      </div>
   </div>
);
