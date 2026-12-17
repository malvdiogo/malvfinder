import {
  AlertCircle,
  CheckCircle2,
  LocateFixed,
  Loader2,
  Search,
  Square,
  XCircle,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ScrapeProgressEvent } from '../types.ts';

interface ScrapeFormProps {
  isScraping: boolean;
  progress: ScrapeProgressEvent | null;
  onStartScrape: (
    query: string,
    location: string,
    maxResults: number,
    cep?: string
  ) => Promise<void>;
  onCancelScrape: () => Promise<void>;
  formError: string | null;
}

const PRESET_QUERIES = [
  { label: 'Clínicas odontológicas · São Paulo', query: 'Clínica odontológica', location: 'São Paulo, SP' },
  { label: 'Restaurantes · Curitiba', query: 'Restaurante', location: 'Curitiba, PR' },
  { label: 'Oficinas mecânicas · Belo Horizonte', query: 'Oficina mecânica', location: 'Belo Horizonte, MG' },
];

function formatCepInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

export function ScrapeForm({
  isScraping,
  progress,
  onStartScrape,
  onCancelScrape,
  formError,
}: ScrapeFormProps) {
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [maxResults, setMaxResults] = useState(15);
  const [nearMe, setNearMe] = useState(false);
  const [cep, setCep] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleanedQuery = query.trim();
    const cleanedLocation = location.trim();

    if (cleanedQuery.length < 2 || cleanedQuery.length > 140) {
      setLocalError('Informe um segmento ou palavra-chave entre 2 e 140 caracteres.');
      return;
    }
    if (cleanedLocation.length > 120) {
      setLocalError('A cidade ou região deve ter no máximo 120 caracteres.');
      return;
    }
    const cepDigits = cep.replace(/\D/g, '');
    if (nearMe && cepDigits.length !== 8) {
      setLocalError('Informe um CEP com 8 dígitos (ex.: 13015-000) ou desative "Perto de mim".');
      return;
    }
    if (maxResults < 1 || maxResults > 60) {
      setLocalError('O limite de leads deve estar entre 1 e 60.');
      return;
    }
    if (isScraping || submitting) return;

    setSubmitting(true);
    try {
      await onStartScrape(
        cleanedQuery,
        nearMe ? '' : cleanedLocation,
        maxResults,
        nearMe ? cepDigits : undefined
      );
    } finally {
      setSubmitting(false);
    }
  };

  const progressPercent =
    progress && progress.total && progress.total > 0
      ? Math.min(100, Math.round(((progress.current ?? 0) / progress.total) * 100))
      : 0;

  const activeError = localError || formError;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Buscar estabelecimentos no Google Maps
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Coleta apenas dados comerciais públicos essenciais (nome, telefone e endereço) para
            prospecção B2B legítima em conformidade com a LGPD.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-5">
          <label htmlFor="scrape-query" className="block text-xs font-medium text-slate-700 mb-1.5">
            Segmento ou palavra-chave
          </label>
          <input
            id="scrape-query"
            type="text"
            required
            minLength={2}
            maxLength={140}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (localError) setLocalError(null);
            }}
            disabled={isScraping}
            placeholder="Ex: Clínica odontológica, Padaria, Imobiliária"
            className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700 disabled:bg-slate-50 disabled:text-slate-500"
          />
        </div>

        <div className="md:col-span-3">
          <label htmlFor="scrape-location" className="block text-xs font-medium text-slate-700 mb-1.5">
            Cidade ou região
          </label>
          <input
            id="scrape-location"
            type="text"
            maxLength={120}
            value={location}
            onChange={(e) => {
              setLocation(e.target.value);
              if (localError) setLocalError(null);
            }}
            disabled={isScraping || nearMe}
            placeholder={nearMe ? 'Usando o CEP informado' : 'Ex: Campinas, SP'}
            className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700 disabled:bg-slate-50 disabled:text-slate-500"
          />
        </div>

        <div className="md:col-span-2">
          <label htmlFor="scrape-limit" className="block text-xs font-medium text-slate-700 mb-1.5">
            Limite de leads
          </label>
          <select
            id="scrape-limit"
            value={maxResults}
            onChange={(e) => setMaxResults(Number(e.target.value))}
            disabled={isScraping}
            className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700 disabled:bg-slate-50"
          >
            <option value={10}>10 leads</option>
            <option value={15}>15 leads</option>
            <option value={25}>25 leads</option>
            <option value={40}>40 leads</option>
            <option value={60}>60 leads</option>
          </select>
        </div>

        <div className="md:col-span-2 flex">
          {isScraping ? (
            <button
              type="button"
              onClick={() => void onCancelScrape()}
              className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Parar</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={submitting || query.trim().length < 2}
              className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Iniciando...' : 'Buscar'}</span>
            </button>
          )}
        </div>

        <div className="md:col-span-12 flex flex-col sm:flex-row sm:items-center gap-x-5 gap-y-3 pt-1">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={nearMe}
              disabled={isScraping}
              onChange={(e) => {
                setNearMe(e.target.checked);
                if (localError) setLocalError(null);
              }}
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <LocateFixed className="h-4 w-4 text-slate-400" aria-hidden="true" />
            <span>Empresas perto de mim</span>
            <span className="text-xs text-slate-400">(opcional)</span>
          </label>

          {nearMe && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <label htmlFor="scrape-cep" className="text-xs font-medium text-slate-700">
                CEP
              </label>
              <input
                id="scrape-cep"
                type="text"
                inputMode="numeric"
                autoComplete="postal-code"
                value={cep}
                onChange={(e) => {
                  setCep(formatCepInput(e.target.value));
                  if (localError) setLocalError(null);
                }}
                disabled={isScraping}
                placeholder="00000-000"
                maxLength={9}
                className="w-36 h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700 disabled:bg-slate-50 disabled:text-slate-500"
              />
              <span className="text-xs text-slate-500">
                A busca usa o endereço deste CEP como ponto de referência (substitui a cidade/região).
              </span>
            </div>
          )}
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
        <span>Sugestões rápidas:</span>
        {PRESET_QUERIES.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={isScraping}
            onClick={() => {
              setQuery(preset.query);
              setLocation(preset.location);
              setLocalError(null);
            }}
            className="text-slate-600 hover:text-teal-700 underline decoration-slate-300 underline-offset-4 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {activeError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg"
        >
          <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{activeError}</span>
        </div>
      )}

      {progress && (
        <div className="pt-4 border-t border-slate-100 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 text-slate-800 font-medium">
              {progress.type === 'completed' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
              ) : progress.type === 'failed' || progress.type === 'cancelled' ? (
                <XCircle className="h-4 w-4 text-red-600 shrink-0" aria-hidden="true" />
              ) : (
                <Loader2 className="h-4 w-4 text-teal-700 animate-spin shrink-0" aria-hidden="true" />
              )}
              <span>{progress.message || 'Processando extração...'}</span>
            </div>

            {typeof progress.total === 'number' && progress.total > 0 && (
              <span className="font-mono text-xs text-slate-600 tabular-nums">
                {progress.current ?? 0} / {progress.total} ({progressPercent}%)
              </span>
            )}
          </div>

          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                progress.type === 'failed'
                  ? 'bg-red-500'
                  : progress.type === 'cancelled'
                    ? 'bg-amber-500'
                    : progress.type === 'completed'
                      ? 'bg-emerald-600'
                      : 'bg-teal-700'
              }`}
              style={{
                width: `${
                  progress.type === 'completed'
                    ? 100
                    : progressPercent > 0
                      ? progressPercent
                      : isScraping
                        ? 12
                        : 0
                }%`,
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
