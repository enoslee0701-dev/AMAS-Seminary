import React, { useId } from 'react';
import Dialog from '../ui/Dialog';
import PageHeader from '../ui/PageHeader';
import { SCHOOL } from '../../content/school';
import { canSendToSchool, type FormDelivery } from '../../services/schoolForms';

/** 学院的两张表：入学申请、开具证明。状态与提交在 CollegeView。 */

export interface AdmissionFormData {
  name: string; englishName: string; gender: string; nationality: string; dob: string;
  status: string; time: string; major: string;
  phone: string; wechat: string; email: string; address: string; description: string;
}

export interface CertFormData { name: string; phone: string; email: string; address: string; type: string }

interface FormProps<T> {
  onBack: () => void;
  data: T;
  onChange: (data: T) => void;
  onSubmit: (e: React.FormEvent) => void;
  error: string | null;
  sending: boolean;
  /** 提交之后的结果；null 表示还没提交。 */
  delivery: FormDelivery | null;
  /** 本机那份留档写成了没有。没写成就不能说「留在这台设备上」。 */
  saved: boolean;
  onDone: () => void;
}

const INPUT = 'w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder-slate-500';
const PRIMARY = 'w-full min-h-[48px] rounded-xl bg-navy-900 text-white text-[16px] font-bold disabled:opacity-60';

const Field: React.FC<{ label: string; required?: boolean; children: (id: string) => React.ReactNode }> = ({ label, required, children }) => {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-[14px] font-bold text-slate-700 mb-1.5">
        {label}{required && <span className="text-rose-700"> *</span>}
      </label>
      {children(id)}
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
    <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
    {children}
  </section>
);

const Problem: React.FC<{ text: string | null }> = ({ text }) => (text
  ? <p role="alert" className="text-[16px] leading-relaxed text-rose-800">{text}</p>
  : null);

/** 提交之后说清楚：学院收到了没有，接下来做什么。 */
const Result: React.FC<{ what: string; delivery: FormDelivery; saved: boolean; onDone: () => void }> = ({ what, delivery, saved, onDone }) => {
  const mail = <a href={`mailto:${SCHOOL.email}`} className="font-bold text-navy-900 underline underline-offset-2">{SCHOOL.email}</a>;
  const copy = saved
    ? '内容留在这台设备上，按账号分开存放（不是加密，能打开这台设备的人仍可能看到）。'
    : '这台设备也没能把内容保存下来，请先别关掉这一页。';
  return (
    <Dialog
      title={delivery === 'sent' ? `学院收到了你的${what}` : delivery === 'unknown' ? '还不确定有没有送到' : '这份申请还没有送到学院'}
      onClose={onDone}
    >
      <div className="space-y-3 text-[16px] text-slate-700 leading-relaxed mb-5">
        {delivery === 'sent' && <p>教务处会用你留下的联系方式找你。有问题可以写信到 {mail}。</p>}
        {delivery === 'unknown' && (
          <>
            <p>内容已经发出去，但没有等到服务器的答复，学院可能已经收到。请先别重复提交，写信到 {mail} 确认。</p>
            <p>{copy}</p>
          </>
        )}
        {(delivery === 'offline' || delivery === 'rejected') && (
          <>
            <p>这一版 App 还没有接通提交通道，教务处收不到，也不会有人因此联系你。{copy}</p>
            <p>要真正申请，请把同样的内容发到教务处邮箱 {mail}。</p>
          </>
        )}
      </div>
      <button type="button" onClick={onDone} className={PRIMARY}>知道了</button>
    </Dialog>
  );
};

const STATUS = ['新生', '插班生', '网络'];
const MAJORS: [string, string][] = [
  ['AA', '平信徒指导者'], ['Dip', '牧会训练'], ['B.Th', '神学学士'], ['M.Div', '教牧学硕士'], ['D.Min', '教牧学博士'],
];

export const AdmissionApplicationView: React.FC<FormProps<AdmissionFormData>> = ({
  onBack, data, onChange, onSubmit, error, sending, delivery, saved, onDone,
}) => {
  const set = (key: keyof AdmissionFormData) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({ ...data, [key]: e.target.value });
  const online = canSendToSchool();
  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <PageHeader title="入学申请表" onBack={onBack} />
      {delivery && <Result what="入学申请" delivery={delivery} saved={saved} onDone={onDone} />}

      <form onSubmit={onSubmit} className="p-4 pt-content-safe space-y-4">
        <Section title="基本信息">
          <Field label="中文姓名" required>{id => <input id={id} autoComplete="name" value={data.name} onChange={set('name')} placeholder="请输入姓名" className={INPUT} />}</Field>
          <Field label="英文姓名（拼音）">{id => <input id={id} value={data.englishName} onChange={set('englishName')} className={INPUT} />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="性别">{id => (
              <select id={id} value={data.gender} onChange={set('gender')} className={INPUT}>
                <option value="男">男</option>
                <option value="女">女</option>
              </select>
            )}</Field>
            <Field label="国籍">{id => <input id={id} value={data.nationality} onChange={set('nationality')} className={INPUT} />}</Field>
          </div>
          <Field label="出生日期">{id => <input id={id} type="date" value={data.dob} onChange={set('dob')} className={INPUT} />}</Field>
        </Section>

        <Section title="申请的课程">
          <fieldset>
            <legend className="text-[14px] font-bold text-slate-700 mb-1.5">申请状况</legend>
            <div className="grid grid-cols-3 gap-2">
              {STATUS.map(s => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={data.status === s}
                  onClick={() => onChange({ ...data, status: s })}
                  className={`min-h-[48px] rounded-xl border text-[16px] ${data.status === s ? 'border-navy-900 bg-blue-50 font-bold text-navy-900' : 'border-slate-300 text-slate-800'}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </fieldset>
          <Field label="想读的学科">{id => (
            <select id={id} value={data.major} onChange={set('major')} className={INPUT}>
              <option value="">请选择</option>
              {MAJORS.map(([value, label]) => <option key={value} value={value}>{label}（{value}）</option>)}
            </select>
          )}</Field>
          <Field label="希望入学的时间">{id => <input id={id} type="month" value={data.time} onChange={set('time')} className={INPUT} />}</Field>
        </Section>

        <Section title="联系方式">
          <Field label="手机号码" required>{id => <input id={id} type="tel" autoComplete="tel" value={data.phone} onChange={set('phone')} placeholder="+86" className={INPUT} />}</Field>
          <Field label="电子邮箱" required>{id => <input id={id} type="email" autoComplete="email" value={data.email} onChange={set('email')} placeholder="name@example.com" className={INPUT} />}</Field>
          <Field label="微信号">{id => <input id={id} value={data.wechat} onChange={set('wechat')} className={INPUT} />}</Field>
          <Field label="居住地址">{id => <input id={id} autoComplete="street-address" value={data.address} onChange={set('address')} className={INPUT} />}</Field>
          <Field label="自我介绍与信仰见证">{id => (
            <textarea id={id} rows={6} maxLength={3000} value={data.description} onChange={set('description')} className={`${INPUT} py-3 leading-relaxed resize-none`} />
          )}</Field>
        </Section>

        <label className="flex items-start gap-3 min-h-[44px] text-[16px] text-slate-800 leading-relaxed">
          <input type="checkbox" required className="mt-1 w-5 h-5 shrink-0 accent-navy-900" />
          以上内容属实。我同意学院用它处理这次申请。
        </label>
        <Problem text={error} />
        <button type="submit" disabled={sending} className={PRIMARY}>
          {sending ? '正在提交…' : online ? '提交申请' : '填好了，看怎么送到学院'}
        </button>
        <p className="text-[14px] text-slate-600 leading-relaxed">
          网上学习者可以用别名申请，正式学历课程必须填写真实身份。
          {!online && `这一版 App 还不能把申请送到学院：填好后请把内容发到教务处邮箱 ${SCHOOL.email}。`}
        </p>
      </form>
    </div>
  );
};

const CERTIFICATES = ['在职证明', '毕业证明', '学位证明', '成绩证明', '开除证明', '宣教士训练证明', '牧师证证明', '其他'];

export const IssueCertificateView: React.FC<FormProps<CertFormData>> = ({
  onBack, data, onChange, onSubmit, error, sending, delivery, saved, onDone,
}) => {
  const set = (key: keyof CertFormData) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...data, [key]: e.target.value });
  const online = canSendToSchool();
  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <PageHeader title="开具证明" onBack={onBack} />
      {delivery && <Result what="证明申请" delivery={delivery} saved={saved} onDone={onDone} />}

      <form onSubmit={onSubmit} className="p-4 pt-content-safe space-y-4">
        <p className="text-[16px] text-slate-700 leading-relaxed">证明由教务处审核后开具。需要寄送纸质件的，邮费由申请人自付。</p>
        <Section title="证明申请">
          <Field label="需要开具的证明" required>{id => (
            <select id={id} value={data.type} onChange={set('type')} className={INPUT}>
              <option value="">请选择</option>
              {CERTIFICATES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          )}</Field>
          <Field label="姓名" required>{id => <input id={id} autoComplete="name" value={data.name} onChange={set('name')} placeholder="请输入姓名" className={INPUT} />}</Field>
          <Field label="电话" required>{id => <input id={id} type="tel" autoComplete="tel" value={data.phone} onChange={set('phone')} placeholder="联系电话" className={INPUT} />}</Field>
          <Field label="邮箱" required={online}>{id => <input id={id} type="email" autoComplete="email" value={data.email} onChange={set('email')} className={INPUT} />}</Field>
          <Field label="邮寄地址（需要纸质件时填）">{id => <input id={id} autoComplete="street-address" value={data.address} onChange={set('address')} className={INPUT} />}</Field>
        </Section>
        <Problem text={error} />
        <button type="submit" disabled={sending} className={PRIMARY}>
          {sending ? '正在提交…' : online ? '提交申请' : '填好了，看怎么送到学院'}
        </button>
      </form>
    </div>
  );
};
