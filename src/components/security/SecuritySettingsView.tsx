import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AuthUser, SecurityOverviewResponse, UserRole } from '../../types.ts';
import { apiFetch, downloadAuthenticatedFile } from '../../utils/api.ts';

interface SecuritySettingsViewProps {
  currentUser: AuthUser;
  onRefreshStats: () => Promise<void>;
  onRefreshLeads: () => Promise<void>;
}

function formatDateTimePtBr(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const normalized = isoString.includes('T') ? isoString : isoString.replace(' ', 'T') + 'Z';
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function SecuritySettingsView({
  currentUser,
  onRefreshStats,
  onRefreshLeads,
}: SecuritySettingsViewProps) {
  const [overview, setOverview] = useState<SecurityOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create user form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>('operador');
  const [creatingUser, setCreatingUser] = useState(false);
  const [userFeedback, setUserFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // LGPD purge
  const [retentionDays, setRetentionDays] = useState(90);
  const [purging, setPurging] = useState(false);
  const [purgeResult, setPurgeResult] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const isAdmin = currentUser.role === 'admin';

  const fetchOverview = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch('/api/security/overview');
      const data = (await res.json()) as SecurityOverviewResponse & { error?: string };
      if (!res.ok) {
        setLoadError(data.error || 'Não foi possível carregar o painel de segurança.');
        return;
      }
      setOverview(data);
    } catch {
      setLoadError('Erro de comunicação ao consultar configurações de segurança.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setUserFeedback(null);

    if (newName.trim().length < 2) {
      setUserFeedback({ type: 'error', text: 'Informe o nome completo (mínimo 2 caracteres).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      setUserFeedback({ type: 'error', text: 'E-mail inválido.' });
      return;
    }
    if (newPassword.length < 8 || !/[a-zA-Z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setUserFeedback({
        type: 'error',
        text: 'A senha precisa ter no mínimo 8 caracteres com letras e números.',
      });
      return;
    }

    setCreatingUser(true);
    try {
      const res = await apiFetch('/api/auth/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          email: newEmail.trim(),
          password: newPassword,
          role: newRole,
        }),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        setUserFeedback({ type: 'error', text: data.error || 'Falha ao cadastrar usuário.' });
        return;
      }
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('operador');
      setUserFeedback({ type: 'ok', text: `Usuário "${data.user.name}" criado com sucesso.` });
      await fetchOverview();
    } catch {
      setUserFeedback({ type: 'error', text: 'Erro de comunicação ao cadastrar usuário.' });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleUserActive = async (user: AuthUser) => {
    setUserFeedback(null);
    try {
      const res = await apiFetch(`/api/auth/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: user.active !== 1 }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setUserFeedback({ type: 'error', text: data.error || 'Não foi possível alterar o status.' });
        return;
      }
      await fetchOverview();
    } catch {
      setUserFeedback({ type: 'error', text: 'Erro ao atualizar usuário.' });
    }
  };

  const handlePurgeStale = async () => {
    setPurging(true);
    setPurgeResult(null);
    try {
      const res = await apiFetch('/api/lgpd/purge-stale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: retentionDays }),
      });
      const data = (await res.json()) as { deletedCount?: number; error?: string };
      if (!res.ok) {
        setPurgeResult(data.error || 'Falha ao executar limpeza LGPD.');
        return;
      }
      setPurgeResult(
        `${data.deletedCount ?? 0} lead(s) antigo(s) ou bloqueado(s) removido(s) definitivamente do SQLite.`
      );
      await fetchOverview();
      await onRefreshLeads();
      await onRefreshStats();
    } catch {
      setPurgeResult('Erro de comunicação ao executar limpeza LGPD.');
    } finally {
      setPurging(false);
    }
  };

  const handleDownloadProjectZip = async () => {
    setDownloadingZip(true);
    setLoadError(null);
    try {
      await downloadAuthenticatedFile('/api/security/export-zip', 'mapaleads-projeto.zip');
      await fetchOverview();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Erro ao gerar arquivo ZIP do projeto.');
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top session & RBAC summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Segurança, Controle de Acesso e LGPD
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            Sessão ativa como <span className="font-semibold text-slate-900">{currentUser.name}</span>{' '}
            (<span className="font-mono">{currentUser.email}</span>) · Perfil:{' '}
            <span className="font-semibold text-teal-800">
              {currentUser.role === 'admin' ? 'Administrador' : 'Operador'}
            </span>
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleDownloadProjectZip()}
              disabled={downloadingZip}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{downloadingZip ? 'Gerando ZIP...' : 'Baixar Projeto (.zip)'}</span>
            </button>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              disabled={loading}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Atualizar auditoria</span>
            </button>
          </div>
        )}
      </section>

      {!isAdmin ? (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-start gap-3">
            <Lock className="h-5 w-5 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
              <p className="text-sm font-semibold text-slate-900">
                Acesso de Operador — Configurações sensíveis protegidas
              </p>
              <p>
                Sua conta possui permissão para realizar buscas e gerenciar a base de leads. A gestão
                de usuários, retenção LGPD e logs completos de auditoria é restrita a administradores.
              </p>
            </div>
          </div>
        </section>
      ) : loadError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl"
        >
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      ) : loading && !overview ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      ) : overview ? (
        <>
          {/* Env Protection */}
          <div className="grid grid-cols-1 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Isolamento de Credenciais e Variáveis de Ambiente
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chaves e tokens são lidos exclusivamente no servidor e jamais enviados ao frontend.
                </p>
              </div>

              <dl className="divide-y divide-slate-100 text-xs">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="font-mono text-slate-700">ADMIN_PASSCODE</dt>
                  <dd className="font-medium text-slate-700">
                    {overview.environment.hasEnvAdminPasscode
                      ? 'Ativo via variável de ambiente'
                      : 'Autenticação via SQLite'}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-slate-700">Consultas SQLite & Sanitização</dt>
                  <dd className="font-medium text-emerald-700">
                    Prepared statements + validação ativa
                  </dd>
                </div>
              </dl>
            </section>

          </div>

          {/* LGPD + User Management */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LGPD Panel */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Conformidade LGPD e Minimização de Dados
                </h3>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">{overview.lgpd.purpose}</p>

              <dl className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <dt className="text-[11px] text-slate-500">Leads na base</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                    {overview.lgpd.totalLeads}
                  </dd>
                </div>
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                  <dt className="text-[11px] text-emerald-800">Autorizados</dt>
                  <dd className="font-mono font-semibold text-emerald-900 tabular-nums mt-0.5">
                    {overview.lgpd.authorizedLeads}
                  </dd>
                </div>
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg">
                  <dt className="text-[11px] text-red-800">Opt-out</dt>
                  <dd className="font-mono font-semibold text-red-900 tabular-nums mt-0.5">
                    {overview.lgpd.optedOutLeads}
                  </dd>
                </div>
              </dl>

              <div className="pt-3 border-t border-slate-100 space-y-3">
                <p className="text-xs font-medium text-slate-800">
                  Política de retenção e descarte definitivo
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Prazo de retenção de leads"
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(Number(e.target.value))}
                    className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
                  >
                    <option value={30}>Mais de 30 dias (ou opt-out)</option>
                    <option value={60}>Mais de 60 dias (ou opt-out)</option>
                    <option value={90}>Mais de 90 dias (ou opt-out)</option>
                    <option value={180}>Mais de 180 dias (ou opt-out)</option>
                  </select>
                  <button
                    type="button"
                    disabled={purging}
                    onClick={() => void handlePurgeStale()}
                    className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{purging ? 'Limpando...' : 'Expurgar dados vencidos'}</span>
                  </button>
                </div>
                {purgeResult && (
                  <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    {purgeResult}
                  </p>
                )}
              </div>
            </section>

            {/* User & RBAC Panel */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Contas de Acesso e Perfis (RBAC)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Cadastre operadores ou administradores sem expor permissões administrativas.
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleCreateUser(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-3">
                  <label htmlFor="new-user-name" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Nome
                  </label>
                  <input
                    id="new-user-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Nome"
                    className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="new-user-email" className="block text-[11px] font-medium text-slate-700 mb-1">
                    E-mail
                  </label>
                  <input
                    id="new-user-email"
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="operador@empresa.com"
                    className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="new-user-pass" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Senha inicial
                  </label>
                  <div className="relative">
                    <input
                      id="new-user-pass"
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min. 8 (letras+nº)"
                      className="w-full h-9 pl-2.5 pr-8 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label={showNewPassword ? 'Ocultar senha' : 'Visualizar senha'}
                      aria-pressed={showNewPassword}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded transition-colors"
                    >
                      {showNewPassword ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="new-user-role" className="block text-[11px] font-medium text-slate-700 mb-1">
                    Perfil
                  </label>
                  <select
                    id="new-user-role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="w-full h-9 px-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="operador">Operador</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div className="sm:col-span-12 flex items-center justify-between gap-3">
                  <div className="flex-1">
                    {userFeedback && (
                      <span
                        className={`text-xs inline-flex items-center gap-1.5 ${
                          userFeedback.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {userFeedback.type === 'ok' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>{userFeedback.text}</span>
                      </span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={creatingUser}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{creatingUser ? 'Criando...' : 'Adicionar usuário'}</span>
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                      <th className="py-2 px-3">Usuário</th>
                      <th className="py-2 px-3">Perfil</th>
                      <th className="py-2 px-3">Último acesso</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.users.map((u) => {
                      const isSelf = u.id === currentUser.id;
                      return (
                        <tr key={u.id}>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">{u.name}</div>
                            <div className="font-mono text-slate-500">{u.email}</div>
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-700">
                            {u.role === 'admin' ? 'Administrador' : 'Operador'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                            {formatDateTimePtBr(u.last_login_at)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-medium ${
                                u.active === 1
                                  ? 'text-emerald-700'
                                  : u.last_login_at
                                    ? 'text-slate-400'
                                    : 'text-amber-600'
                              }`}
                            >
                              {u.active === 1 ? 'Ativo' : u.last_login_at ? 'Desativado' : 'Pendente'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => void handleToggleUserActive(u)}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline disabled:opacity-40 disabled:no-underline"
                            >
                              {isSelf ? 'Sessão atual' : u.active === 1 ? 'Desativar' : u.last_login_at ? 'Reativar' : 'Aprovar acesso'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Audit Logs */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Log de Auditoria e Execuções ({overview.auditLogs.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Registro recente de autenticações, alterações administrativas, bloqueios e descarte LGPD.
              </p>
            </div>

            {overview.auditLogs.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 text-center">
                Nenhum evento de auditoria registrado ainda.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                      <th className="py-2.5 pl-6 pr-3">Data / Hora</th>
                      <th className="py-2.5 px-3">Usuário</th>
                      <th className="py-2.5 px-3">Ação</th>
                      <th className="py-2.5 px-3">Recurso</th>
                      <th className="py-2.5 px-3">Resultado</th>
                      <th className="py-2.5 pl-3 pr-6">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pl-6 pr-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDateTimePtBr(log.created_at)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800 whitespace-nowrap">
                          {log.actor_email || 'sistema'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {log.resource}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              log.status === 'success'
                                ? 'text-emerald-700'
                                : log.status === 'denied'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {log.status === 'success'
                              ? 'Permitido'
                              : log.status === 'denied'
                                ? 'Negado'
                                : 'Erro'}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 pr-6 text-slate-600 min-w-[220px]">
                          {log.details || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
