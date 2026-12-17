import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MapPin,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { AuthStatusResponse, AuthUser } from '../../types.ts';
import { apiFetch } from '../../utils/api.ts';

interface LoginViewProps {
  authStatus: AuthStatusResponse;
  onAuthenticated: (user: AuthUser) => void;
  onRefreshStatus: () => Promise<void>;
  onBack?: () => void;
  initialView?: 'login' | 'register';
}

const inputClass =
  'w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-teal-600/15 focus:border-teal-700 transition-shadow';

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-700 mb-1.5">
        {label}
      </label>
      {children}
    </div>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  minLength,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoComplete: string;
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        required
        minLength={minLength}
        maxLength={128}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${inputClass} pr-11`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Ocultar' : 'Visualizar'}
        aria-pressed={visible}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-md transition-colors"
      >
        {visible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

function passwordScore(pw: string): { score: number; label: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  return { score, label: ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte'][score] };
}

export function LoginView({
  authStatus,
  onAuthenticated,
  onRefreshStatus,
  onBack,
  initialView = 'login',
}: LoginViewProps) {
  const [loginMode, setLoginMode] = useState<'credentials' | 'passcode'>('credentials');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'login' | 'register'>(initialView);

  const isSetup = authStatus.needsSetup;
  const canRegister = !isSetup && authStatus.registrationOpen !== false;
  const isRegister = canRegister && view === 'register';
  const strength = passwordScore(password);

  const submit = async (url: string, payload: Record<string, unknown>, fallbackError: string) => {
    setSubmitting(true);
    try {
      const res = await apiFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error || fallbackError);
        if (isSetup) await onRefreshStatus();
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setPasscode('');
      setSetupKey('');
      onAuthenticated(data.user);
    } catch {
      setError('Erro de comunicação com o servidor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Informe um nome válido (mínimo 2 caracteres).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Informe um e-mail válido.');
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      return setError('A senha deve ter no mínimo 8 caracteres, incluindo letras e números.');
    }
    if (password !== confirmPassword) return setError('A confirmação de senha não confere.');
    await submit(
      '/api/auth/setup',
      { name: name.trim(), email: email.trim(), password, setupKey: setupKey.trim() },
      'Não foi possível criar a conta de administrador.'
    );
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Informe um nome válido (mínimo 2 caracteres).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Informe um e-mail válido.');
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      return setError('A senha deve ter no mínimo 8 caracteres, incluindo letras e números.');
    }
    if (password !== confirmPassword) return setError('A confirmação de senha não confere.');
    await submit(
      '/api/auth/register',
      { name: name.trim(), email: email.trim(), password },
      'Não foi possível criar sua conta.'
    );
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (loginMode === 'passcode') {
      if (!passcode.trim()) return setError('Informe a chave administrativa.');
      await submit('/api/auth/login', { mode: 'passcode', passcode: passcode.trim() }, 'Falha ao autenticar.');
    } else {
      if (!email.trim() || !password) return setError('Informe seu e-mail e senha.');
      await submit('/api/auth/login', { email: email.trim(), password }, 'Falha ao autenticar.');
    }
  };

  const errorBox = error && (
    <div
      role="alert"
      className="flex items-start gap-2 p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl"
    >
      <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{error}</span>
    </div>
  );

  const submitClass =
    'w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-teal-700 rounded-xl hover:bg-teal-800 active:scale-[.99] disabled:opacity-50 transition shadow-lg shadow-teal-900/15';

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.05fr_1fr] bg-slate-50 text-slate-900">
      {/* Painel de marca */}
      <aside className="auth-brand hidden lg:flex flex-col justify-between p-12 text-white relative overflow-hidden">
        <div className="relative z-10 flex items-center gap-2.5">
          <span className="grid place-items-center h-9 w-9 rounded-xl bg-white/10 ring-1 ring-white/20">
            <MapPin className="h-5 w-5 text-lime-300" aria-hidden="true" />
          </span>
          <span className="font-display text-xl font-bold tracking-tight">MapaLeads</span>
        </div>

        <div className="relative z-10 max-w-md">
          <h2 className="font-display text-4xl font-bold leading-[1.1] tracking-tight">
            Cada ponto no mapa é um{' '}
            <span className="text-lime-300">cliente em potencial.</span>
          </h2>
          <p className="mt-5 text-teal-50/70 leading-relaxed">
            Extraia, organize e exporte leads do Google Maps com controle de acesso, auditoria e
            conformidade com a LGPD.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-teal-50/80">
            {[
              'Sessão em cookie HttpOnly, fora do alcance do JavaScript',
              'Senhas com scrypt e salt individual',
              'Log de auditoria de cada acesso e exportação',
            ].map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-lime-300 shrink-0" aria-hidden="true" />
                {t}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-teal-50/50">
          © {new Date().getFullYear()} MapaLeads · Uso restrito à prospecção B2B legítima
        </p>
      </aside>

      {/* Formulário */}
      <main className="flex flex-col justify-center items-center px-5 py-10">
        <div className="w-full max-w-md space-y-6">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Voltar ao site
            </button>
          )}

          <div className="lg:hidden flex items-center gap-2.5">
            <MapPin className="h-6 w-6 text-teal-700" aria-hidden="true" />
            <span className="font-display text-2xl font-bold tracking-tight">MapaLeads</span>
          </div>

          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-xl shadow-slate-900/5">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-teal-700">
                {isSetup ? (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                )}
                <span className="text-[11px] font-semibold uppercase tracking-widest">
                  {isSetup ? 'Primeiro acesso' : isRegister ? 'Novo acesso' : 'Área restrita'}
                </span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight">
                {isSetup ? 'Criar administrador' : isRegister ? 'Criar conta' : 'Entrar na plataforma'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {isSetup
                  ? 'Cadastre a conta principal para proteger o painel e a base de leads.'
                  : isRegister
                    ? 'Preencha os dados e acesse a plataforma na hora.'
                    : 'Use suas credenciais para gerenciar extrações e leads.'}
              </p>
            </div>

            {canRegister && (
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl text-xs">
                {(
                  [
                    ['login', 'Entrar'],
                    ['register', 'Criar conta'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setView(v);
                      setError(null);
                    }}
                    className={`py-2 font-medium rounded-lg transition-colors ${
                      view === v ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {!isSetup && !isRegister && authStatus.hasEnvAdminPasscode && (
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl text-xs">
                {(
                  [
                    ['credentials', 'E-mail e senha'],
                    ['passcode', 'Chave de administrador'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setLoginMode(mode);
                      setError(null);
                    }}
                    className={`py-2 font-medium rounded-lg transition-colors ${
                      loginMode === mode
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {isRegister ? (
                <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-4">
                  <Field id="reg-name" label="Nome completo">
                    <input
                      id="reg-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex.: Ana Silva"
                      className={inputClass}
                    />
                  </Field>
                  <Field id="reg-email" label="E-mail">
                    <input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@empresa.com.br"
                      className={inputClass}
                    />
                  </Field>
                  <Field id="reg-password" label="Senha">
                    <PasswordInput
                      id="reg-password"
                      value={password}
                      onChange={setPassword}
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Mínimo 8 caracteres, letras e números"
                    />
                  </Field>
                  <Field id="reg-confirm" label="Confirmar senha">
                    <PasswordInput
                      id="reg-confirm"
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Repita a senha"
                    />
                  </Field>
                  {errorBox}
                  <button type="submit" disabled={submitting} className={submitClass}>
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    {submitting ? 'Enviando...' : 'Solicitar acesso'}
                  </button>
                </form>
            ) : isSetup ? (
              <form onSubmit={(e) => void handleSetupSubmit(e)} className="space-y-4">
                {authStatus.needsSetupKey && (
                  <Field id="setup-key" label="Chave de configuração (SETUP_KEY)">
                    <input
                      id="setup-key"
                      type="password"
                      required
                      autoComplete="off"
                      value={setupKey}
                      onChange={(e) => setSetupKey(e.target.value)}
                      placeholder="Definida nas variáveis do servidor"
                      className={inputClass}
                    />
                  </Field>
                )}
                <Field id="setup-name" label="Nome completo">
                  <input
                    id="setup-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex.: Ana Silva"
                    className={inputClass}
                  />
                </Field>
                <Field id="setup-email" label="E-mail">
                  <input
                    id="setup-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@suaempresa.com.br"
                    className={inputClass}
                  />
                </Field>
                <Field id="setup-password" label="Senha">
                  <PasswordInput
                    id="setup-password"
                    value={password}
                    onChange={setPassword}
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Mínimo 8 caracteres, letras e números"
                  />
                  {password && (
                    <div className="mt-2 flex items-center gap-2" aria-live="polite">
                      <div className="flex gap-1 flex-1">
                        {[1, 2, 3, 4].map((i) => (
                          <span
                            key={i}
                            className={`h-1 flex-1 rounded-full transition-colors ${
                              strength.score >= i
                                ? strength.score <= 1
                                  ? 'bg-red-500'
                                  : strength.score === 2
                                    ? 'bg-amber-500'
                                    : 'bg-teal-600'
                                : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] text-slate-500 w-20 text-right">{strength.label}</span>
                    </div>
                  )}
                </Field>
                <Field id="setup-confirm" label="Confirmar senha">
                  <PasswordInput
                    id="setup-confirm"
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Repita a senha"
                  />
                </Field>
                {errorBox}
                <button type="submit" disabled={submitting} className={submitClass}>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  {submitting ? 'Criando...' : 'Criar conta e entrar'}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
                {loginMode === 'credentials' ? (
                  <>
                    <Field id="login-email" label="E-mail">
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="usuario@empresa.com.br"
                        className={inputClass}
                      />
                    </Field>
                    <Field id="login-password" label="Senha">
                      <PasswordInput
                        id="login-password"
                        value={password}
                        onChange={setPassword}
                        autoComplete="current-password"
                        placeholder="••••••••"
                      />
                    </Field>
                  </>
                ) : (
                  <Field id="login-passcode" label="Chave de administrador">
                    <div className="relative">
                      <KeyRound
                        className="h-4 w-4 text-slate-400 absolute left-3.5 top-3.5"
                        aria-hidden="true"
                      />
                      <input
                        id="login-passcode"
                        type="password"
                        required
                        autoComplete="off"
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        placeholder="Chave definida no servidor"
                        className={`${inputClass} pl-10`}
                      />
                    </div>
                  </Field>
                )}
                {errorBox}
                <button type="submit" disabled={submitting} className={submitClass}>
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  {submitting ? 'Autenticando...' : 'Entrar no painel'}
                </button>
              </form>
            )}
          </section>

          <p className="text-center text-xs text-slate-500 leading-relaxed px-2">
            Sessões protegidas por cookie HttpOnly, expiram em 12 horas e ficam registradas no log de
            auditoria.
          </p>
        </div>
      </main>
    </div>
  );
}
