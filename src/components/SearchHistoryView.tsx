import { CheckCircle2, Eye, Loader2, RotateCcw, Trash2, XCircle } from 'lucide-react';
import type { SearchJob, SearchStatus } from '../types.ts';

interface SearchHistoryViewProps {
  searches: SearchJob[];
  loading: boolean;
  onViewSearchLeads: (search: SearchJob) => void;
  onRerunSearch: (search: SearchJob) => Promise<void>;
  onDeleteSearch: (id: number) => Promise<void>;
  isScraping: boolean;
}

function formatDateTime(isoString: string): string {
  const normalized = isoString.includes('T') ? isoString : isoString.replace(' ', 'T') + 'Z';
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function renderStatus(status: SearchStatus) {
  switch (status) {
    case 'running':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>Em andamento</span>
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Concluída</span>
        </span>
      );
    case 'cancelled':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Interrompida</span>
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Falhou</span>
        </span>
      );
  }
}

export function SearchHistoryView({
  searches,
  loading,
  onViewSearchLeads,
  onRerunSearch,
  onDeleteSearch,
  isScraping,
}: SearchHistoryViewProps) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Histórico de extrações (SQLite)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Consulte buscas anteriores, filtre os leads de uma execução específica ou repita a coleta.
          </p>
        </div>
        <span className="font-mono text-xs text-slate-500 tabular-nums">
          {searches.length} {searches.length === 1 ? 'execução' : 'execuções'}
        </span>
      </div>

      {loading ? (
        <div className="divide-y divide-slate-100">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="px-6 py-4 flex items-center gap-4 animate-pulse">
              <div className="h-4 w-48 bg-slate-100 rounded" />
              <div className="h-4 w-28 bg-slate-100 rounded" />
              <div className="h-4 flex-1 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : searches.length === 0 ? (
        <div className="px-6 py-14 text-center text-sm text-slate-500">
          Nenhuma busca executada até o momento.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 pl-6 pr-3">Termo e região</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Coletados</th>
                <th className="py-2.5 px-3">Data</th>
                <th className="py-2.5 pl-3 pr-6 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {searches.map((search) => (
                <tr key={search.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3.5 pl-6 pr-3">
                    <div className="font-medium text-slate-900">
                      {search.query}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {search.location || 'Sem região especificada'}
                      {search.error_message ? ` · ${search.error_message}` : ''}
                    </div>
                  </td>

                  <td className="py-3.5 px-3 whitespace-nowrap">
                    {renderStatus(search.status)}
                  </td>

                  <td className="py-3.5 px-3 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                    {search.total_found} / {search.max_results}
                  </td>

                  <td className="py-3.5 px-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDateTime(search.created_at)}
                  </td>

                  <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => onViewSearchLeads(search)}
                        className="px-2.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ver leads</span>
                      </button>
                      <button
                        type="button"
                        disabled={isScraping}
                        onClick={() => void onRerunSearch(search)}
                        className="px-2.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Repetir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteSearch(search.id)}
                        title="Excluir busca e seus leads"
                        aria-label={`Excluir busca ${search.query}`}
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
