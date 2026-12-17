import { AppError, sanitizeSingleLine } from './validation.ts';

export function normalizeCep(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  return digits.length === 8 ? digits : null;
}

export function formatCep(digits: string): string {
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

interface ViaCepResponse {
  erro?: boolean | string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

/**
 * Converte um CEP em um texto de localização para a busca no Google Maps
 * (ex.: "perto de Rua X, Centro, Campinas - SP, CEP 13015-000").
 * Consulta o ViaCEP (gratuito, sem chave); só o CEP é enviado.
 * Se o ViaCEP estiver fora do ar, usa apenas o CEP como referência.
 */
export async function resolveCepLocation(cepDigits: string): Promise<{ cep: string; location: string }> {
  const cep = formatCep(cepDigits);
  const fallback = { cep, location: `perto de CEP ${cep}` };

  let data: ViaCepResponse;
  try {
    const res = await fetch(`https://viacep.com.br/ws/${cepDigits}/json/`, {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return fallback;
    data = (await res.json()) as ViaCepResponse;
  } catch {
    return fallback;
  }

  if (data.erro === true || data.erro === 'true') {
    throw new AppError(400, 'CEP não encontrado. Confira o número informado.', 'CEP_NOT_FOUND');
  }

  const street = sanitizeSingleLine(data.logradouro, 60);
  const district = sanitizeSingleLine(data.bairro, 40);
  const city = sanitizeSingleLine(data.localidade, 40);
  const uf = sanitizeSingleLine(data.uf, 2);
  const cityUf = [city, uf].filter(Boolean).join(' - ');

  const build = (parts: string[]) => `perto de ${parts.filter(Boolean).join(', ')}, CEP ${cep}`;
  let location = build([street, district, cityUf]);
  if (location.length > 120) location = build([district, cityUf]);
  if (!city && !district && !street) return fallback;

  return { cep, location: location.slice(0, 120) };
}
