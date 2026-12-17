import { Database, History, LogOut, MapPin, Search, Shield } from 'lucide-react';
import type { AuthUser, StatsSummary } from '../types.ts';

export type ActiveTab = 'extract' | 'leads' | 'history' | 'security';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  stats: StatsSummary;
  isScraping: boolean;
  currentUser: AuthUser;
  onLogout: () => Promise<void>;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  stats,
  isScraping,
  currentUser,
  onLogout,
}: SidebarProps) {
  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Search; count?: number }> = [
    { id: 'extract', label: 'Nova Extração', icon: Search },
    { id: 'leads', label: 'Base de Leads', icon: Database, count: stats.totalLeads },
    { id: 'history', label: 'Histórico', icon: History, count: stats.totalSearches },
    { id: 'security', label: 'Segurança & LGPD', icon: Shield },
  ];

  return (
    <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white">
      <div className="flex h-16 items-center gap-2.5 px-6 border-b border-slate-200">
        <span className="grid place-items-center h-8 w-8 rounded-lg bg-teal-800 shrink-0">
          <MapPin className="h-4 w-4 text-lime-300" aria-hidden="true" />
        </span>
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          MapaLeads
        </span>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Navegação principal">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-100'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-teal-700' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isActive ? 'text-teal-700 font-semibold' : 'text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-5 border-t border-slate-200 space-y-3">
        {isScraping && (
          <p className="text-xs font-medium text-teal-700">
            Playwright em execução
          </p>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{currentUser.name}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {currentUser.role === 'admin' ? 'Administrador' : 'Operador'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onLogout()}
            title="Sair da sessão"
            className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-slate-50 hover:bg-red-50 border border-slate-200 rounded-md transition-colors shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
