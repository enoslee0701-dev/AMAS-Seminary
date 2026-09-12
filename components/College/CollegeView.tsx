
import React, { useEffect, useRef, useState } from 'react';
import { appendScopedItem, getScopedIdentity } from '../../services/scopedLocalStore';

import { HeroSection } from './HeroSection';
import QuestionAnswerView from './QuestionAnswerView';
import {
  DeanMessageView,
  PurposeVisionView,
  StatementOfFaithView,
  EducationDirectionView,
  OrganizationView,
  FacultyView,
  SupportSchoolView,
  AccreditationView,
} from './HistorySection';
import {
  AcademicProgramsView,
  StudyPlanView,
} from './SubjectsSection';
import {
  AdmissionGuideView,
  AdmissionRequirementsView,
  GraduationRequirementsView,
  AdmissionApplicationView,
  type AdmissionFormData,
} from './AdmissionsSection';
import {
  IssueCertificateView,
  RestrictedAccessView,
  type CertFormData,
} from './shared/SectionHeader';

interface CollegeViewProps {
  onBack?: () => void;
  initialItem?: string | null;
}

const CollegeView: React.FC<CollegeViewProps> = ({ onBack, initialItem }) => {
  const [selectedItem, setSelectedItem] = useState<string | null>(initialItem ?? null);

  // Reset scroll position whenever the subview switches (incl. deep-link mount).
  // Subviews live in this same component, so the previous scroll offset would persist.
  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    document.querySelectorAll('main').forEach((el) => { el.scrollTop = 0; });
  }, [selectedItem]);

  // Form State for Admission
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [formData, setFormData] = useState<AdmissionFormData>({
    name: '',
    englishName: '',
    gender: '男',
    nationality: '中国',
    dob: '',
    status: '新生',
    time: '',
    major: '',
    phone: '',
    wechat: '',
    email: '',
    address: '',
    description: ''
  });

  // Form State for Certificate Issuance
  const [certFormSubmitted, setCertFormSubmitted] = useState(false);
  /** 本机那份留档写成了没有 —— 没写成就不能说「留在这台设备上」。 */
  const [certSaved, setCertSaved] = useState(false);
  const [certFormData, setCertFormData] = useState<CertFormData>({
     name: '',
     phone: '',
     email: '',
     address: '',
     type: ''
  });

  /**
   * 这份表单是**谁开始填的**。
   *
   * 归属在开始编辑的那一刻就定下来，不看提交那一刻是谁登录着。原来只在写盘时按
   * 「当前身份」分桶 —— 甲填到一半换成乙再提交，甲的姓名、电话就被转存到乙名下
   * （监督在 c8442dc 上纠正）。发现身份变了之后：
   *
   * ```
   * 不写甲   他已经不在这台设备的当前会话里
   * 不写乙   这根本不是他填的
   * 清屏     把上一个人填的从这一屏拿掉
   * 不谎称   一个字都不说成「已经留档」
   * ```
   *
   * ⚠ **触发时机说准**：身份变化本身没有事件可听（scopedLocalStore 不是响应式的），
   * 所以这里是在**下一次编辑或下一次提交**时才发现并清屏 —— **不是**「身份一变就
   * 立刻清屏」。中间那段时间内容还留在屏幕上；能保证的是：在那期间不会写进任何桶，
   * 也不会被说成已保存。
   *
   * ⚠ **前提怎么验的也说准**：「退出登录会整屏换成 AuthView、CollegeView 随之卸载」
   * 目前是**源码层面的静态断言**（用例里核 App.tsx 里那道 `if (!isLoggedIn)`），
   * 不是把 App 真挂起来、真点退出之后观察卸载。要那么验得另写挂载用例。
   * 所以这一层仍按防御性对待。
   */
  const formOwnerRef = useRef<string | null>(null);
  const certOwnerRef = useRef<string | null>(null);
  const [ownerChangedNote, setOwnerChangedNote] = useState<string | null>(null);

  const claimOwner = (ref: React.MutableRefObject<string | null>) => {
    if (ref.current === null) ref.current = getScopedIdentity();
  };
  const ownerStillSame = (ref: React.MutableRefObject<string | null>) =>
    ref.current === null || ref.current === getScopedIdentity();

  const EMPTY_ADMISSION = {
    name: '', englishName: '', gender: '男', nationality: '中国',
    dob: '', status: '新生', time: '', major: '',
    phone: '', wechat: '', email: '', address: '', description: '',
  };
  const EMPTY_CERT = { name: '', phone: '', email: '', address: '', type: '' };

  /** 身份变了：把上一个人填的内容从这一屏拿掉，什么都不写，也不说成已保存。 */
  const dropStaleAdmission = () => {
    formOwnerRef.current = null;
    setFormData(EMPTY_ADMISSION);
    setFormSubmitted(false);
    setFormSaved(false);
    setFormError(null);
    setOwnerChangedNote('账号已经变了：刚才那份内容属于上一个登录的人，没有保存到任何账号，也已从这一屏移除。');
  };
  const dropStaleCert = () => {
    certOwnerRef.current = null;
    setCertFormData(EMPTY_CERT);
    setCertFormSubmitted(false);
    setCertSaved(false);
    setCertFormError(null);
    setOwnerChangedNote('账号已经变了：刚才那份内容属于上一个登录的人，没有保存到任何账号，也已从这一屏移除。');
  };

  const [formError, setFormError] = useState<string | null>(null);
  /** 同上，入学申请那份。 */
  const [formSaved, setFormSaved] = useState(false);
  const [certFormError, setCertFormError] = useState<string | null>(null);

  /**
   * 本机留档。**这不是提交** —— 见下面两个 handler 上的说明。
   *
   * 原来直接写不带身份的全局键，同一台设备换个人填表，姓名、生日、电话、
   * 微信、邮箱、住址就堆在同一份数组里（聊天、成长档案、事工合作都已经改过
   * 这一类）。现在按身份分桶，写没写成如实回报 —— 界面据此不乱说「已保存」。
   */
  const persistSubmission = (key: string, data: any): boolean =>
    appendScopedItem(key, { ...data, submittedAt: new Date().toISOString() }).persisted;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if(!formData.name || !formData.phone || !formData.email) {
       setFormError('请填写带 * 的必填项');
       return;
    }
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if(!emailRe.test(formData.email)) { setFormError('邮箱格式不正确'); return; }
    if(!/^\d{7,}$/.test(formData.phone.replace(/\D/g, ''))) { setFormError('电话号码格式不正确'); return; }
    /* ⚠ 这一步**没有把申请发给任何人**：全仓没有入学申请的服务，后端
       backend/src/routes/ 里也没有对应路由（机构合作有 /api/cooperation，
       所以这不是「后端还没上线」，是这张表从来没接过）。
       只往本机留一份，界面上照实说，并给出真的送达办法。 */
    if (!ownerStillSame(formOwnerRef)) { dropStaleAdmission(); return; }
    setFormSaved(persistSubmission('amas_admission_submissions', formData));
    setFormSubmitted(true);
  };

  /**
   * 关掉那一屏。
   *
   * **只有真的存下来了才清空表单。** 存不下的时候（配额满 / 隐私模式）那份内容
   * 就是用户唯一的底稿 —— 他还要照着它发邮件给教务处；一键清掉等于让他白填一遍。
   * 原来无论存没存下都清，实测见
   * tests/components/College/admissionDraftIdentity.test.tsx。
   */
  const resetAdmissionForm = () => {
    setFormSubmitted(false);
    setFormError(null);
    if (!formSaved) return;
    formOwnerRef.current = null;
    setFormData(EMPTY_ADMISSION);
  };

  const handleCertSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      setCertFormError(null);
      if(!certFormData.name || !certFormData.phone || !certFormData.type) {
         setCertFormError('请填写带 * 的必填项');
         return;
      }
      if(!/^\d{7,}$/.test(certFormData.phone.replace(/\D/g, ''))) { setCertFormError('电话号码格式不正确'); return; }
      /* 同上：证明申请也没有任何接收方。 */
      if (!ownerStillSame(certOwnerRef)) { dropStaleCert(); return; }
      setCertSaved(persistSubmission('amas_cert_submissions', certFormData));
      setCertFormSubmitted(true);
  };

  /** 同上：存不下就把填好的内容留着。 */
  const resetCertForm = () => {
    setCertFormSubmitted(false);
    setCertFormError(null);
    if (!certSaved) return;
    certOwnerRef.current = null;
    setCertFormData(EMPTY_CERT);
  };

  const handleItemClick = (itemName: string) => {
    setSelectedItem(itemName);
  };

  const backToMenu = () => setSelectedItem(null);

  // --- Detailed Views ---

  // 0b. 国际认证 (ATA accreditation)
  if (selectedItem === '国际认证') {
    return <AccreditationView onBack={backToMenu} />;
  }

  // 1. 院长致辞 (Dean's Message)
  if (selectedItem === '院长致辞') {
    return <DeanMessageView onBack={backToMenu} />;
  }

  // 2. 异象事工 (Vision & Ministries)
  if (selectedItem === '异象事工') {
    return <PurposeVisionView onBack={backToMenu} />;
  }

  // 3. 信仰告白 (Statement of Faith)
  if (selectedItem === '信仰告白') {
     return <StatementOfFaithView onBack={backToMenu} />;
  }

  // 4. 教育方向 (Educational Direction)
  if (selectedItem === '教育方向') {
     return <EducationDirectionView onBack={backToMenu} />;
  }

  // 5. 学校组织 (Organization Chart)
  if (selectedItem === '学校组织') {
     return <OrganizationView onBack={backToMenu} />;
  }

  // 6. 师资团队 (Faculty)
  if (selectedItem === '师资团队') {
     return <FacultyView onBack={backToMenu} />;
  }

  // 7. 支持学校 (Support School)
  if (selectedItem === '支持学校') {
     return <SupportSchoolView onBack={backToMenu} />;
  }

  // 8. 学科介绍 (Academic Programs)
  if (selectedItem === '学科介绍') {
     return <AcademicProgramsView onBack={backToMenu} />;
  }

  // 9. 学习计划 (Study Plan)
  if (selectedItem === '学习计划') {
     return <StudyPlanView onBack={backToMenu} />;
  }

  // 10. 入学指南 (Admission Guide)
  if (selectedItem === '入学指南') {
     return <AdmissionGuideView onBack={backToMenu} />;
  }

  // 11. 入学条件 (Admission Requirements)
  if (selectedItem === '入学条件') {
    return <AdmissionRequirementsView onBack={backToMenu} />;
  }

  // 12. 毕业条件 (Graduation Requirements)
  if (selectedItem === '毕业条件' || selectedItem === '毕业') {
    return <GraduationRequirementsView onBack={backToMenu} />;
  }

  // 13. 入学申请表 (Admission Application Form)
  if (selectedItem === '入学申请表') {
     return (
       <AdmissionApplicationView
         onBack={backToMenu}
         formSubmitted={formSubmitted}
         formSaved={formSaved}
         formData={formData}
         /* 账号变了那条也走同一块提示区（它就是这张表单当前的状态）。 */
         formError={ownerChangedNote ?? formError}
         setFormData={(d) => {
           /* 每次编辑都先认一次主：第一次编辑固定归属；身份变了就把上一个人的
              内容拿掉，而不是接着往下填。 */
           claimOwner(formOwnerRef);
           if (!ownerStillSame(formOwnerRef)) { dropStaleAdmission(); return; }
           setOwnerChangedNote(null);
           setFormData(d);
         }}
         handleFormSubmit={handleFormSubmit}
         resetAdmissionForm={resetAdmissionForm}
       />
     );
  }

  // 14. 提问解答 (Q&A) - Use Extracted Component
  if (selectedItem === '提问解答') {
    return <QuestionAnswerView onBack={backToMenu} />;
  }

  // 15. 开具证明 (Issue Certificates)
  if (selectedItem === '开具证明') {
     return (
       <IssueCertificateView
         onBack={backToMenu}
         certFormSubmitted={certFormSubmitted}
         certSaved={certSaved}
         certFormData={certFormData}
         certFormError={ownerChangedNote ?? certFormError}
         setCertFormData={(d) => {
           claimOwner(certOwnerRef);
           if (!ownerStillSame(certOwnerRef)) { dropStaleCert(); return; }
           setOwnerChangedNote(null);
           setCertFormData(d);
         }}
         handleCertSubmit={handleCertSubmit}
         resetCertForm={resetCertForm}
       />
     );
  }

  // 16. 教授评价 & 成绩确认 (Restricted Access)
  if (selectedItem === '教授评价' || selectedItem === '成绩确认') {
     return <RestrictedAccessView onBack={backToMenu} selectedItem={selectedItem} />;
  }

  // --- Main Menu View ---
  return <HeroSection onBack={onBack} onItemClick={handleItemClick} />;
};

export default CollegeView;
