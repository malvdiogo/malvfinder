import {
  Ban,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  FileSpreadsheet,
  MapPin,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { linkKind, socialNetwork, whatsappUrl } from '../utils/links.ts';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useState } from 'react';
import type { Lead } from '../types.ts';

export type WebsiteFilter = 'all' | 'with' | 'social' | 'without';

interface ActionOutcome {
  ok: boolean;
  error?: string;
  message?: string;
}

interface LeadsTableProps {
  leads: Lead[];
  total: number;
  loading: boolean;
  error: string | null;
  searchFilter: string;
  onSearchFilterChange: (value: string) => void;
  onlyWithPhone: boolean;
  onOnlyWithPhoneChange: (value: boolean) => void;
  websiteFilter: WebsiteFilter;
  onWebsiteFilterChange: (value: WebsiteFilter) => void;
  activeSearchTitle?: string | null;
  onClearActiveSearchFilter?: () => void;
  onDeleteLead: (id: number) => Promise<void>;
  onBulkDelete: (ids: number[]) => Promise<void>;
  onToggleAuthorization: (id: number, authorized: boolean) => Promise<ActionOutcome>;
  onBulkAuthorize: (ids: number[], authorized: boolean) => Promise<ActionOutcome>;
  onToggleOptOut: (id: number, optedOut: boolean) => Promise<void>;
  onBulkOptOut: (ids: number[], optedOut: boolean) => Promise<void>;
  onExport: (format: 'csv' | 'xlsx') => void;
  onRetry: () => void;
  onEmptyAction?: () => void;
  emptyActionLabel?: string;
}

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return url.startsWith('https://') || url.startsWith('http://');
}

function formatDatePtBr(isoString: string): string {
  const normalized = isoString.includes('T') ? isoString : isoString.replace(' ', 'T') + 'Z';
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function LeadsTable({
  leads,
  total,
  loading,
  error,
  searchFilter,
  onSearchFilterChange,
  onlyWithPhone,
  onOnlyWithPhoneChange,
  websiteFilter,
  onWebsiteFilterChange,
  activeSearchTitle,
  onClearActiveSearchFilter,
  onDeleteLead,
  onBulkDelete,
  onToggleAuthorization,
  onBulkAuthorize,
  onToggleOptOut,
  onBulkOptOut,
  onExport,
  onRetry,
  onEmptyAction,
  emptyActionLabel,
}: LeadsTableProps) {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [tableNotice, setTableNotice] = useState<{ type: 'error' | 'info'; text: string } | null>(
    null
  );

  const visibleIds = leads.map((l) => l.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  };

  const toggleRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopyPhone = async (leadId: number, phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedId(leadId);
      setTimeout(() => {
        setCopiedId((current) => (current === leadId ? null : current));
      }, 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleBulkDeleteClick = async () => {
    if (selectedIds.length === 0 || deletingBulk) return;
    setDeletingBulk(true);
    try {
      await onBulkDelete(selectedIds);
      setSelectedIds([]);
    } finally {
      setDeletingBulk(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="p-4 sm:px-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchFilter}
              onChange={(e) => onSearchFilterChange(e.target.value)}
              placeholder="Filtrar por nome, telefone ou endereço..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => onOnlyWithPhoneChange(false)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                !onlyWithPhone
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => onOnlyWithPhoneChange(true)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                onlyWithPhone
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Com telefone
            </button>
          </div>

          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0"
            role="group"
            aria-label="Filtrar por site"
          >
            {(
              [
                { value: 'all', label: 'Qualquer site' },
                { value: 'with', label: 'Com site' },
                { value: 'social', label: 'Sociais' },
                { value: 'without', label: 'Sem site' },
              ] as Array<{ value: WebsiteFilter; label: string }>
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => onWebsiteFilterChange(option.value)}
                aria-pressed={websiteFilter === option.value}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  websiteFilter === option.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {activeSearchTitle && onClearActiveSearchFilter && (
            <button
              type="button"
              onClick={onClearActiveSearchFilter}
              className="text-xs text-teal-800 hover:text-teal-950 underline decoration-teal-300 underline-offset-4 whitespace-nowrap"
            >
              Busca: {activeSearchTitle} (limpar)
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {total} {total === 1 ? 'registro' : 'registros'}
          </span>

          <AnimatePresence initial={false}>
            {selectedIds.length > 0 && (
              <motion.div
                key="bulk-actions"
                initial={{ opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="inline-flex flex-wrap items-center gap-2 shrink-0"
              >
              <button
                type="button"
                disabled={deletingBulk}
                onClick={async () => {
                  setTableNotice(null);
                  const selectedLeadsList = leads.filter((l) => selectedIds.includes(l.id));
                  const eligibleCount = selectedLeadsList.filter((l) => l.opted_out !== 1).length;
                  if (eligibleCount === 0) {
                    setTableNotice({
                      type: 'error',
                      text: 'Todos os leads selecionados estão em opt-out e não podem ser autorizados.',
                    });
                    return;
                  }
                  const res = await onBulkAuthorize(selectedIds, true);
                  if (!res.ok) {
                    setTableNotice({
                      type: 'error',
                      text: res.error || 'Não foi possível autorizar os leads selecionados.',
                    });
                    return;
                  }
                  if (res.message) {
                    setTableNotice({ type: 'info', text: res.message });
                  }
                  setSelectedIds([]);
                }}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Autorizar ({selectedIds.length})</span>
              </button>
              <button
                type="button"
                disabled={deletingBulk}
                onClick={async () => {
                  await onBulkOptOut(selectedIds, true);
                  setSelectedIds([]);
                }}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Opt-out ({selectedIds.length})</span>
              </button>
              <button
                type="button"
                disabled={deletingBulk}
                onClick={() => void handleBulkDeleteClick()}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Excluir ({selectedIds.length})</span>
              </button>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="inline-flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onExport('csv')}
              disabled={total === 0}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => onExport('xlsx')}
              disabled={total === 0}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Excel (.xlsx)</span>
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {tableNotice && (
          <motion.div
            key="table-notice"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className={`overflow-hidden border-b text-xs ${
              tableNotice.type === 'error'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span>{tableNotice.text}</span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setTableNotice(null)}
                  className="text-slate-500 hover:text-slate-800"
                >
                  Fechar
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {error ? (
        <div className="p-8 text-center space-y-3">
          <p className="text-sm text-red-700">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
          >
            Tentar novamente
          </button>
        </div>
      ) : loading ? (
        <div className="divide-y divide-slate-100">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="px-6 py-3.5 flex items-center gap-4 animate-pulse">
              <div className="h-4 w-4 bg-slate-100 rounded" />
              <div className="h-4 w-56 bg-slate-100 rounded" />
              <div className="h-4 w-36 bg-slate-100 rounded" />
              <div className="h-4 flex-1 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : leads.length === 0 ? (
        <motion.div
          key="leads-empty"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="px-6 py-14 text-center space-y-3"
        >
          <div className="mx-auto h-10 w-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500">
            <MapPin className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-slate-900">
              Nenhum lead encontrado
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {searchFilter || onlyWithPhone || websiteFilter !== 'all' || activeSearchTitle
                ? 'Nenhum estabelecimento corresponde aos filtros atuais no banco SQLite.'
                : 'Inicie uma busca acima para extrair nome, número de telefone e endereço do Google Maps.'}
            </p>
          </div>
          {onEmptyAction && emptyActionLabel && (
            <button
              type="button"
              onClick={onEmptyAction}
              className="mt-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap"
            >
              {emptyActionLabel}
            </button>
          )}
        </motion.div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 pl-6 pr-2 w-10">
                  <input
                    type="checkbox"
                    aria-label="Selecionar todos os leads visíveis"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                </th>
                <th className="py-2.5 px-3">Estabelecimento</th>
                <th className="py-2.5 px-3">Telefone</th>
                <th className="py-2.5 px-3">Endereço</th>
                <th className="py-2.5 px-3">Site</th>
                <th className="py-2.5 px-3">Redes sociais</th>
                <th className="py-2.5 px-3">Autorização</th>
                <th className="py-2.5 px-3">Busca / Coleta</th>
                <th className="py-2.5 pl-3 pr-6 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              <AnimatePresence initial={false}>
                {leads.map((lead, index) => {
                  const isSelected = selectedIds.includes(lead.id);
                  return (
                    <motion.tr
                      key={lead.id}
                      layout="position"
                      initial={{ opacity: 0, y: -10 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        transition: {
                          duration: 0.22,
                          delay: Math.min(index * 0.015, 0.15),
                          ease: [0.22, 1, 0.36, 1],
                        },
                      }}
                      exit={{
                        opacity: 0,
                        x: 16,
                        transition: { duration: 0.16, ease: 'easeIn' },
                      }}
                      transition={{
                        layout: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
                      }}
                      className={`transition-colors ${
                        isSelected ? 'bg-teal-50/40' : 'hover:bg-slate-50/80'
                      }`}
                    >
                    <td className="py-3 pl-6 pr-2 align-top">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${lead.name}`}
                        checked={isSelected}
                        onChange={() => toggleRow(lead.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                    </td>

                    <td className="py-3 px-3 align-top min-w-[220px]">
                      <div className="font-medium text-slate-900 leading-snug">
                        {lead.name}
                      </div>
                      {(lead.category || lead.rating !== null) && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          {lead.category && <span>{lead.category}</span>}
                          {lead.category && lead.rating !== null && (
                            <span aria-hidden="true">·</span>
                          )}
                          {lead.rating !== null && (
                            <span className="font-mono tabular-nums">
                              {lead.rating.toFixed(1)}
                              {lead.reviews_count ? ` (${lead.reviews_count})` : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      {lead.phone ? (
                        <div className="space-y-1">
                          <div className="inline-flex items-center gap-2">
                            <span className="font-mono text-xs sm:text-sm text-slate-900 tabular-nums">
                              {lead.phone}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyPhone(lead.id, lead.phone!)}
                              title="Copiar telefone"
                              aria-label={`Copiar telefone ${lead.phone}`}
                              className="p-1 text-slate-400 hover:text-teal-700 rounded transition-colors"
                            >
                              {copiedId === lead.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                          {lead.opted_out !== 1 && whatsappUrl(lead.phone) && (
                            <a
                              href={whatsappUrl(lead.phone)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block text-xs font-medium text-emerald-700 hover:underline"
                            >
                              Abrir WhatsApp
                            </a>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Não informado</span>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top min-w-[260px] max-w-md">
                      {lead.address ? (
                        <span className="text-slate-700 leading-snug block">
                          {lead.address}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">Endereço indisponível</span>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      {linkKind(lead.website) === 'site' ? (
                        isSafeHttpUrl(lead.website) ? (
                          <a
                            href={lead.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={lead.website}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100 transition-colors"
                          >
                            <Globe className="h-3 w-3" aria-hidden="true" />
                            Tem site
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border text-emerald-800 bg-emerald-50 border-emerald-200">
                            <Globe className="h-3 w-3" aria-hidden="true" />
                            Tem site
                          </span>
                        )
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-md border text-amber-800 bg-amber-50 border-amber-200">
                          Sem site
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      {socialNetwork(lead.website) ? (
                        <a
                          href={isSafeHttpUrl(lead.website!) ? lead.website! : undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={lead.website!}
                          className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-md border text-violet-800 bg-violet-50 border-violet-200 hover:bg-violet-100 transition-colors"
                        >
                          {socialNetwork(lead.website)}
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {lead.opted_out === 1 ? (
                          <button
                            type="button"
                            onClick={() => void onToggleOptOut(lead.id, false)}
                            title={lead.opt_out_reason || 'Contato bloqueado por opt-out. Clique para desbloquear.'}
                            className="px-2.5 py-1 text-xs font-medium rounded-md border text-red-700 bg-red-50 border-red-200 hover:bg-red-100 transition-colors whitespace-nowrap"
                          >
                            Bloqueado (Opt-out)
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                setTableNotice(null);
                                const nextAuthorized = lead.authorized !== 1;
                                const res = await onToggleAuthorization(lead.id, nextAuthorized);
                                if (!res.ok && res.error) {
                                  setTableNotice({ type: 'error', text: res.error });
                                }
                              }}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                                lead.authorized === 1
                                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                                  : 'text-teal-800 bg-teal-50 border-teal-200 hover:bg-teal-100'
                              }`}
                            >
                              {lead.authorized === 1 ? 'Autorizado' : 'Autorizar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onToggleOptOut(lead.id, true)}
                              title="Marcar opt-out (não deseja receber mensagens)"
                              aria-label={`Bloquear ${lead.name} (opt-out)`}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <div className="text-xs text-slate-700 max-w-[180px] truncate" title={lead.search_query}>
                        {lead.search_query}
                      </div>
                      <div className="text-xs font-mono text-slate-400 tabular-nums mt-0.5">
                        {formatDatePtBr(lead.created_at)}
                      </div>
                    </td>

                    <td className="py-3 pl-3 pr-6 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        {isSafeHttpUrl(lead.maps_url) && (
                          <a
                            href={lead.maps_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir no Google Maps"
                            aria-label={`Abrir ${lead.name} no Google Maps`}
                            className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md hover:bg-slate-100 transition-colors"
                          >
                            <ExternalLink className="h-4 w-4" aria-hidden="true" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteLead(lead.id)}
                          title="Excluir lead"
                          aria-label={`Excluir ${lead.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      )}
      </section>
    </MotionConfig>
  );
}
