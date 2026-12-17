export class AppError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, message: string, code = 'BAD_REQUEST') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function sanitizeSingleLine(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeMultiline(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function isValidEmail(email: string): boolean {
  if (email.length < 5 || email.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8 || password.length > 128) {
    return 'A senha deve ter entre 8 e 128 caracteres.';
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return 'A senha deve conter pelo menos uma letra e um número.';
  }
  return null;
}

export function validateScrapePayload(body: Record<string, unknown> | undefined): {
  query: string;
  location: string | null;
  maxResults: number;
  cep: string | null;
} {
  const query = sanitizeSingleLine(body?.query, 140);
  const location = sanitizeSingleLine(body?.location, 120);
  const rawMaxResults = Number(body?.maxResults ?? 20);

  if (query.length < 2) {
    throw new AppError(400, 'Informe um termo de busca entre 2 e 140 caracteres.', 'INVALID_QUERY');
  }

  const maxResults = Number.isFinite(rawMaxResults)
    ? Math.min(Math.max(Math.round(rawMaxResults), 1), 60)
    : 20;

  let cep: string | null = null;
  const rawCep = typeof body?.cep === 'string' ? body.cep.trim() : '';
  if (rawCep) {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8) {
      throw new AppError(400, 'CEP inválido. Informe 8 dígitos (ex.: 13015-000).', 'INVALID_CEP');
    }
    cep = digits;
  }

  return {
    query,
    location: location || null,
    maxResults,
    cep,
  };
}
