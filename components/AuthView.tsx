import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { register as apiRegister, login as apiLogin, type PublicUser } from '../services/authService';
import { initialAvatar } from '../services/imageFallback';
import { features } from '../services/features';
import { legalTextReady } from '../content/legal';
import { recordSignupConsent } from '../services/signupConsent';
import LegalDialog, { type LegalTab } from './LegalDialog';

interface AuthViewProps {
  onLogin: (userData: any) => void;
}

type Mode = 'login' | 'register';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FIELD = 'w-full h-12 rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder:text-slate-500 outline-none focus:border-blue-900 focus:ring-2 focus:ring-blue-900/15';

/**
 * 登录 / 注册。
 *
 * 这一屏只做两件真的能做的事。学位由学院录取后给，不在注册时自选；
 * 教授账号由教务处开通，App 里没有申请通道，所以只说明、不放表单。
 */
const AuthView: React.FC<AuthViewProps> = ({ onLogin }) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [legal, setLegal] = useState<LegalTab | null>(null);

  const switchMode = (next: Mode) => { setMode(next); setAuthError(null); };

  const validate = (): string | null => {
    const e = email.trim();
    if (!e) return t('auth.validation.emailRequired');
    if (!EMAIL_RE.test(e)) return t('auth.validation.emailInvalid');
    if (!password) return t('auth.validation.passwordRequired');
    if (mode === 'register') {
      if (password.length < 8) return t('auth.validation.passwordTooShort');
      if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return t('auth.validation.passwordComplexity');
      const n = name.trim();
      if (n.length < 1) return t('auth.validation.nameRequired');
      if (n.length > 64) return t('auth.validation.nameTooLong');
      if (!agreed) return t(legalTextReady() ? 'auth.consent.requiredTerms' : 'auth.consent.requiredData');
    }
    return null;
  };

  /** 服务器给什么就用什么；没有学位就是没有，不替人补一个。 */
  const toAppUser = (user: PublicUser) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    ...(user.degree ? { degree: user.degree } : {}),
    avatar: user.avatar ?? initialAvatar(user.id, user.name),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const err = validate();
    if (err) { setAuthError(err); return; }

    setIsLoading(true);
    try {
      const user = mode === 'register'
        ? await apiRegister(email.trim(), password, name.trim())
        : await apiLogin(email.trim(), password);
      if (mode === 'register') recordSignupConsent(user.id);
      onLogin(toAppUser(user));
    } catch (e: any) {
      const status: number | undefined = e?.status;
      if (status === 409) setAuthError(t('auth.errors.emailExists'));
      else if (status === 401) setAuthError(t('auth.errors.invalidCredentials'));
      else if (status === 0) setAuthError(t('auth.errors.noConnection'));
      else setAuthError(e?.message ?? t('auth.errors.network'));
    } finally {
      setIsLoading(false);
    }
  };

  /** 只在开发模式出现。它不经过服务器，直接进管理界面。 */
  const enterAsAdmin = () => onLogin({
    name: '管理员',
    email: 'admin@dev.invalid',
    role: 'admin',
    avatar: initialAvatar('admin', '管理员'),
  });

  return (
    <main className="min-h-screen bg-slate-50 px-6 pt-safe-top pb-safe-area animate-fade-in">
      <div className="w-full max-w-sm mx-auto pt-[12vh] pb-10">
        <h1 className="text-2xl font-bold text-blue-900">{t('auth.title')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('auth.subtitle')}</p>

        <div role="tablist" className="mt-8 grid grid-cols-2 rounded-xl bg-slate-200/70 p-1">
          {(['login', 'register'] as const).map(m => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => switchMode(m)}
              className={`h-11 rounded-lg text-sm font-semibold ${mode === m ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600'}`}
            >
              {t(`auth.tabs.${m}`)}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block mb-1.5 text-sm font-medium text-slate-700">{t('auth.fields.name')}</label>
              <input
                id="auth-name"
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t('auth.fields.namePlaceholder')}
                autoComplete="name"
                className={FIELD}
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block mb-1.5 text-sm font-medium text-slate-700">{t('auth.fields.email')}</label>
            <input
              id="auth-email"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder={t('auth.fields.emailPlaceholder')}
              autoComplete={mode === 'login' ? 'username' : 'email'}
              className={FIELD}
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block mb-1.5 text-sm font-medium text-slate-700">{t('auth.fields.password')}</label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                aria-describedby={mode === 'register' ? 'auth-password-hint' : undefined}
                className={`${FIELD} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={t(showPassword ? 'auth.buttons.hidePassword' : 'auth.buttons.showPassword')}
                className="absolute right-0 top-0 w-12 h-12 flex items-center justify-center text-slate-500"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            <p id="auth-password-hint" className="mt-1.5 text-sm text-slate-600">
              {t(mode === 'register' ? 'auth.fields.passwordRule' : 'auth.forgotPassword')}
            </p>
          </div>

          {mode === 'register' && (
            <div>
              <label className="flex items-center gap-3 min-h-[44px] text-sm leading-relaxed text-slate-700">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={e => setAgreed(e.target.checked)}
                  className="w-5 h-5 shrink-0 accent-blue-900"
                />
                {t(legalTextReady() ? 'auth.consent.terms' : 'auth.consent.data')}
              </label>
              <div className="ml-8 flex flex-wrap gap-x-5">
                {(legalTextReady() ? (['terms', 'privacy'] as const) : (['data'] as const)).map(k => (
                  <button key={k} type="button" onClick={() => setLegal(k)} className="h-11 text-sm font-medium text-blue-900 underline underline-offset-4">
                    {t(`auth.consent.read.${k}`)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {authError && (
            <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800">{authError}</p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full h-12 rounded-xl bg-blue-900 text-white text-base font-semibold active:bg-blue-950 disabled:opacity-60"
          >
            {isLoading ? t('auth.buttons.working') : t(`auth.buttons.${mode}`)}
          </button>
        </form>

        {mode === 'register' && (
          <p className="mt-6 text-sm leading-relaxed text-slate-600">{t('auth.professorNote')}</p>
        )}

        {features.adminShortcut && (
          <button
            type="button"
            onClick={enterAsAdmin}
            className="mt-8 w-full h-11 rounded-xl border border-dashed border-slate-400 text-sm text-slate-600"
          >
            {t('auth.adminQuickEntry')}
          </button>
        )}
      </div>
      {legal && <LegalDialog initial={legal} onClose={() => setLegal(null)} />}
    </main>
  );
};

export default AuthView;
