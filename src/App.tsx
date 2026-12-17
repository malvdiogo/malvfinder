import { FileSpreadsheet, LogOut, MapPin } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoginView } from './components/auth/LoginView.tsx';
import { Landing } from './components/landing/Landing.tsx';
import { LeadsTable, type WebsiteFilter } from './components/LeadsTable.tsx';
import { ScrapeForm } from './components/ScrapeForm.tsx';
import { SearchHistoryView } from './components/SearchHistoryView.tsx';
import { SecuritySettingsView } from './components/security/SecuritySettingsView.tsx';
import { Sidebar, type ActiveTab } from './components/Sidebar.tsx';
import type {
  AuthStatusResponse,
  AuthUser,
  Lead,
  ScrapeProgressEvent,
  SearchJob,
  StatsSummary,
} from './types.ts';
import {
  apiFetch,
  downloadAuthenticatedFile,
  setAuthToken,
  setUnauthorizedHandler,
  streamSse,
  type SseSubscription,
} from './utils/api.ts';

const EMPTY_STATS: StatsSummary = {
  totalLeads: 0,
  leadsWithPhone: 0,
  leadsWithAddress: 0,
  leadsWithWebsite: 0,
  leadsWithSocial: 0,
  authorizedLeads: 0,
  optedOutLeads: 0,
  totalSearches: 0,
  runningSearches: 0,
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showLogin, setShowLogin] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.location.hash === '#entrar' || window.location.hash === '#cadastro')
  );

  useEffect(() => {
    const onHash = () =>
      setShowLogin(window.location.hash === '#entrar' || window.location.hash === '#cadastro');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const [activeTab, setActiveTab] = useState<ActiveTab>('extract');
  const [stats, setStats] = useState<StatsSummary>(EMPTY_STATS);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [totalLeadsCount, setTotalLeadsCount] = useState(0);
  const [leadsLoading, setLeadsLoading] = useState(true);
  const [leadsError, setLeadsError] = useState<string | null>(null);

  const [searches, setSearches] = useState<SearchJob[]>([]);
  const [searchesLoading, setSearchesLoading] = useState(true);

  const [searchFilter, setSearchFilter] = useState('');
  const [onlyWithPhone, setOnlyWithPhone] = useState(false);
  const [websiteFilter, setWebsiteFilter] = useState<WebsiteFilter>('all');
  const [selectedSearchFilter, setSelectedSearchFilter] = useState<SearchJob | null>(null);

  const [activeScrapeId, setActiveScrapeId] = useState<number | null>(null);
  const [progress, setProgress] = useState<ScrapeProgressEvent | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const eventSourceRef = useRef<SseSubscription | null>(null);
  const hasLoadedLeadsRef = useRef(false);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as AuthStatusResponse;
        setAuthStatus(data);
      } else {
        setAuthStatus({ needsSetup: false, hasEnvAdminPasscode: false });
      }
    } catch {
      setAuthStatus({ needsSetup: false, hasEnvAdminPasscode: false });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
      setAuthToken(null);
      setAuthUser(null);
      setActiveScrapeId(null);
      hasLoadedLeadsRef.current = false;
      setLeads([]);
      setSearches([]);
      setStats(EMPTY_STATS);
      setProgress(null);
      setSelectedSearchFilter(null);
      setSearchFilter('');
      void fetchAuthStatus();
    });
    // Restaura a sessão a partir do cookie HttpOnly (recarregar a página não desloga).
    void (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'mapaleads' },
        });
        if (res.ok) {
          const data = (await res.json()) as { user?: AuthUser };
          if (data.user) setAuthUser(data.user);
        }
      } catch {
        // Sem sessão ativa: segue para a landing/login
      }
      await fetchAuthStatus();
    })();

    return () => {
      setUnauthorizedHandler(null);
    };
  }, [fetchAuthStatus]);

  const fetchStats = useCallback(async () => {
    if (!authUser) return;
    try {
      const res = await apiFetch('/api/stats');
      if (!res.ok) return;
      const data = (await res.json()) as StatsSummary;
      setStats(data);
    } catch {
      // Ignore transient network errors
    }
  }, [authUser]);

  const fetchSearches = useCallback(async () => {
    if (!authUser) return;
    setSearchesLoading(true);
    try {
      const res = await apiFetch('/api/searches');
      if (!res.ok) throw new Error('Falha ao carregar histórico.');
      const data = (await res.json()) as { searches: SearchJob[] };
      setSearches(data.searches);
    } catch {
      // Ignore
    } finally {
      setSearchesLoading(false);
    }
  }, [authUser]);

  const fetchLeads = useCallback(async () => {
    if (!authUser) return;
    if (!hasLoadedLeadsRef.current) {
      setLeadsLoading(true);
    }
    setLeadsError(null);
    try {
      const params = new URLSearchParams();
      if (searchFilter.trim()) params.set('search', searchFilter.trim());
      if (onlyWithPhone) params.set('hasPhone', 'true');
      if (websiteFilter !== 'all') params.set('website', websiteFilter);
      if (selectedSearchFilter) params.set('searchId', String(selectedSearchFilter.id));

      const res = await apiFetch(`/api/leads?${params.toString()}`);
      if (!res.ok) throw new Error('Não foi possível consultar a base de leads no SQLite.');
      const data = (await res.json()) as { leads: Lead[]; total: number };
      hasLoadedLeadsRef.current = true;
      setLeads(data.leads);
      setTotalLeadsCount(data.total);
    } catch (err) {
      setLeadsError(err instanceof Error ? err.message : 'Erro ao carregar leads.');
    } finally {
      setLeadsLoading(false);
    }
  }, [authUser, searchFilter, onlyWithPhone, websiteFilter, selectedSearchFilter]);

  useEffect(() => {
    if (!authUser) return;
    void fetchStats();
    void fetchSearches();
  }, [authUser, fetchStats, fetchSearches]);

  useEffect(() => {
    if (!authUser) return;
    const timer = setTimeout(() => {
      void fetchLeads();
    }, 150);
    return () => clearTimeout(timer);
  }, [authUser, fetchLeads]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const handleLogout = async () => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network error on logout
    }
    hasLoadedLeadsRef.current = false;
    setAuthToken(null);
    setAuthUser(null);
    setLeads([]);
    setSearches([]);
    setStats(EMPTY_STATS);
    setActiveScrapeId(null);
    setProgress(null);
    setSelectedSearchFilter(null);
    setSearchFilter('');
    setFormError(null);
    setActiveTab('extract');
    await fetchAuthStatus();
  };

  const connectStream = useCallback(
    (searchId: number) => {
      eventSourceRef.current?.close();
      const sub = streamSse(
        `/api/scrape/${searchId}/stream`,
        (rawData) => {
          try {
            const event = JSON.parse(rawData) as ScrapeProgressEvent;
            setProgress(event);

            if (event.type === 'lead' && event.lead) {
              setLeads((prev) => {
                const exists = prev.some((item) => item.id === event.lead!.id);
                if (!exists) {
                  setTotalLeadsCount((count) => count + 1);
                }
                const filtered = prev.filter((item) => item.id !== event.lead!.id);
                return [event.lead!, ...filtered];
              });
              void fetchStats();
            }

            if (
              event.type === 'completed' ||
              event.type === 'failed' ||
              event.type === 'cancelled'
            ) {
              setActiveScrapeId(null);
              sub.close();
              eventSourceRef.current = null;
              void fetchStats();
              void fetchSearches();
              void fetchLeads();
            }
          } catch {
            // Ignore malformed SSE payload
          }
        },
        () => {
          sub.close();
          eventSourceRef.current = null;
          setActiveScrapeId(null);
          void fetchStats();
          void fetchSearches();
          void fetchLeads();
        }
      );
      eventSourceRef.current = sub;
    },
    [fetchLeads, fetchSearches, fetchStats]
  );

  const handleStartScrape = async (
    query: string,
    location: string,
    maxResults: number,
    cep?: string
  ) => {
    setFormError(null);
    setProgress(null);

    try {
      const res = await apiFetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, location, maxResults, ...(cep ? { cep } : {}) }),
      });

      const data = (await res.json()) as { search?: SearchJob; error?: string };
      if (!res.ok || !data.search) {
        setFormError(data.error || 'Não foi possível iniciar a extração.');
        return;
      }

      setActiveScrapeId(data.search.id);
      setSelectedSearchFilter(data.search);
      setActiveTab('extract');
      void fetchSearches();
      void fetchStats();
      connectStream(data.search.id);
    } catch {
      setFormError('Erro de comunicação com o servidor ao iniciar o Playwright.');
    }
  };

  const handleCancelScrape = async () => {
    if (!activeScrapeId) return;
    await apiFetch(`/api/scrape/${activeScrapeId}/cancel`, { method: 'POST' });
  };

  const handleDeleteLead = async (id: number) => {
    const res = await apiFetch(`/api/leads/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setLeads((prev) => prev.filter((item) => item.id !== id));
      setTotalLeadsCount((prev) => Math.max(0, prev - 1));
      void fetchStats();
    }
  };

  const handleBulkDelete = async (ids: number[]) => {
    const res = await apiFetch('/api/leads', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (res.ok) {
      setLeads((prev) => prev.filter((item) => !ids.includes(item.id)));
      setTotalLeadsCount((prev) => Math.max(0, prev - ids.length));
      void fetchLeads();
      void fetchStats();
    }
  };

  const handleDeleteSearch = async (id: number) => {
    const res = await apiFetch(`/api/searches/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (selectedSearchFilter?.id === id) {
        setSelectedSearchFilter(null);
      }
      if (activeScrapeId === id) {
        setActiveScrapeId(null);
      }
      void fetchSearches();
      void fetchLeads();
      void fetchStats();
    }
  };

  const handleToggleAuthorization = async (
    id: number,
    authorized: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await apiFetch(`/api/leads/${id}/authorization`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorized }),
    });
    const data = (await res.json()) as { lead?: Lead; error?: string };
    if (!res.ok || !data.lead) {
      return {
        ok: false,
        error: data.error || 'Não foi possível atualizar a autorização deste lead.',
      };
    }
    setLeads((prev) => prev.map((item) => (item.id === id ? data.lead! : item)));
    void fetchStats();
    return { ok: true };
  };

  const handleBulkAuthorize = async (
    ids: number[],
    authorized: boolean
  ): Promise<{ ok: boolean; error?: string; message?: string }> => {
    const res = await apiFetch('/api/leads/authorize-bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, authorized }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string; message?: string };
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || 'Não foi possível autorizar os leads selecionados.',
      };
    }
    void fetchLeads();
    void fetchStats();
    return { ok: true, message: data.message };
  };

  const handleToggleOptOut = async (id: number, optedOut: boolean, reason?: string) => {
    const res = await apiFetch(`/api/leads/${id}/opt-out`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        optedOut,
        reason: optedOut ? reason || 'Opt-out registrado manualmente.' : null,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { lead: Lead };
      setLeads((prev) => prev.map((item) => (item.id === id ? data.lead : item)));
      void fetchStats();
    }
  };

  const handleBulkOptOut = async (ids: number[], optedOut: boolean) => {
    const res = await apiFetch('/api/leads/opt-out-bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids,
        optedOut,
        reason: optedOut ? 'Opt-out em lote registrado na base de leads.' : null,
      }),
    });
    if (res.ok) {
      void fetchLeads();
      void fetchStats();
    }
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    const params = new URLSearchParams();
    params.set('format', format);
    if (searchFilter.trim()) params.set('search', searchFilter.trim());
    if (onlyWithPhone) params.set('hasPhone', 'true');
    if (websiteFilter !== 'all') params.set('website', websiteFilter);
    if (selectedSearchFilter) params.set('searchId', String(selectedSearchFilter.id));
    try {
      await downloadAuthenticatedFile(
        `/api/leads/export?${params.toString()}`,
        `mapaleads.${format}`
      );
    } catch (err) {
      setLeadsError(err instanceof Error ? err.message : 'Erro ao exportar arquivo.');
    }
  };

  if (authLoading || !authStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Verificando sessão...
      </div>
    );
  }

  if (!authUser && !showLogin) {
    return (
      <Landing
        onEnter={() => {
          window.location.hash = 'entrar';
        }}
        onRegister={() => {
          window.location.hash = 'cadastro';
        }}
      />
    );
  }

  if (!authUser) {
    return (
      <LoginView
        authStatus={authStatus}
        onAuthenticated={(user) => {
          window.history.replaceState(null, '', window.location.pathname);
          setAuthUser(user);
        }}
        initialView={window.location.hash === '#cadastro' ? 'register' : 'login'}
        onBack={() => {
          window.location.hash = '';
        }}
        onRefreshStatus={fetchAuthStatus}
      />
    );
  }

  const pageTitle =
    activeTab === 'extract'
      ? 'Extração no Google Maps'
      : activeTab === 'leads'
        ? 'Base de Leads (SQLite)'
        : activeTab === 'security'
          ? 'Segurança, Acesso e LGPD'
          : 'Histórico de Buscas';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        stats={stats}
        isScraping={activeScrapeId !== null}
        currentUser={authUser}
        onLogout={handleLogout}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden flex items-center gap-2 shrink-0">
              <MapPin className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span className="font-display font-bold text-slate-900">MapaLeads</span>
              <span className="text-slate-300" aria-hidden="true">/</span>
            </div>
            <h1 className="font-display text-base sm:text-lg font-semibold text-slate-900 truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {stats.totalLeads} leads · {stats.leadsWithPhone} telefones ·{' '}
              {stats.leadsWithSocial} com redes sociais ·{' '}
              {stats.totalLeads - stats.leadsWithWebsite} sem site
            </span>
            <button
              type="button"
              onClick={() => void handleExport('xlsx')}
              disabled={stats.totalLeads === 0}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Exportar Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sair"
              className="lg:hidden h-9 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        {/* Mobile navigation tabs */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('extract')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === 'extract'
                ? 'bg-teal-50 text-teal-900'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Nova Extração
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('leads')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === 'leads'
                ? 'bg-teal-50 text-teal-900'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Base de Leads ({stats.totalLeads})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === 'history'
                ? 'bg-teal-50 text-teal-900'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Histórico ({stats.totalSearches})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('security')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === 'security'
                ? 'bg-teal-50 text-teal-900'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Segurança & LGPD
          </button>
        </div>

        <main className="flex-1 p-4 sm:p-8 w-full mx-auto space-y-6 max-w-[1240px]">
          {activeTab === 'extract' && (
            <>
              <ScrapeForm
                isScraping={activeScrapeId !== null}
                progress={progress}
                onStartScrape={handleStartScrape}
                onCancelScrape={handleCancelScrape}
                formError={formError}
              />

              <LeadsTable
                leads={leads}
                total={totalLeadsCount}
                loading={leadsLoading}
                error={leadsError}
                searchFilter={searchFilter}
                onSearchFilterChange={setSearchFilter}
                onlyWithPhone={onlyWithPhone}
                onOnlyWithPhoneChange={setOnlyWithPhone}
                websiteFilter={websiteFilter}
                onWebsiteFilterChange={setWebsiteFilter}
                activeSearchTitle={selectedSearchFilter?.query || null}
                onClearActiveSearchFilter={() => setSelectedSearchFilter(null)}
                onDeleteLead={handleDeleteLead}
                onBulkDelete={handleBulkDelete}
                onToggleAuthorization={handleToggleAuthorization}
                onBulkAuthorize={handleBulkAuthorize}
                onToggleOptOut={handleToggleOptOut}
                onBulkOptOut={handleBulkOptOut}
                onExport={(format) => void handleExport(format)}
                onRetry={() => void fetchLeads()}
              />
            </>
          )}

          {activeTab === 'leads' && (
            <LeadsTable
              leads={leads}
              total={totalLeadsCount}
              loading={leadsLoading}
              error={leadsError}
              searchFilter={searchFilter}
              onSearchFilterChange={setSearchFilter}
              onlyWithPhone={onlyWithPhone}
              onOnlyWithPhoneChange={setOnlyWithPhone}
                websiteFilter={websiteFilter}
                onWebsiteFilterChange={setWebsiteFilter}
              activeSearchTitle={selectedSearchFilter?.query || null}
              onClearActiveSearchFilter={() => setSelectedSearchFilter(null)}
              onDeleteLead={handleDeleteLead}
              onBulkDelete={handleBulkDelete}
              onToggleAuthorization={handleToggleAuthorization}
              onBulkAuthorize={handleBulkAuthorize}
              onToggleOptOut={handleToggleOptOut}
              onBulkOptOut={handleBulkOptOut}
              onExport={(format) => void handleExport(format)}
              onRetry={() => void fetchLeads()}
              onEmptyAction={() => setActiveTab('extract')}
              emptyActionLabel="Ir para Nova Extração"
            />
          )}

          {activeTab === 'history' && (
            <SearchHistoryView
              searches={searches}
              loading={searchesLoading}
              isScraping={activeScrapeId !== null}
              onViewSearchLeads={(search) => {
                setSelectedSearchFilter(search);
                setActiveTab('leads');
              }}
              onRerunSearch={async (search) => {
                await handleStartScrape(
                  search.query,
                  search.location || '',
                  search.max_results
                );
              }}
              onDeleteSearch={handleDeleteSearch}
            />
          )}

          {activeTab === 'security' && (
            <SecuritySettingsView
              currentUser={authUser}
              onRefreshStats={fetchStats}
              onRefreshLeads={fetchLeads}
            />
          )}
        </main>
      </div>
    </div>
  );
}
