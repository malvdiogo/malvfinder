import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, UserRole } from '../src/types.ts';
import {
  getAuthSessionByTokenHash,
  insertSecurityAuditLog,
  purgeExpiredAuthSessions,
} from './db.ts';

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authTokenHash?: string;
}

const SESSION_TTL_HOURS = 12;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyEnvAdminPasscode(candidate: string): boolean {
  const configured = (process.env.ADMIN_PASSCODE || '').trim();
  if (!configured || !candidate) return false;
  const candidateDigest = crypto.createHash('sha256').update(candidate).digest();
  const configuredDigest = crypto.createHash('sha256').update(configured).digest();
  return crypto.timingSafeEqual(candidateDigest, configuredDigest);
}

export function generateSessionToken(): { rawToken: string; tokenHash: string; expiresAt: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
  return { rawToken, tokenHash, expiresAt };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

// O IP vem de req.ip: o Express só confia no X-Forwarded-For até o número de
// proxies definido em TRUST_PROXY_HOPS (ver server.ts). Ler o primeiro valor do
// cabeçalho diretamente permitiria forjar o IP e burlar o rate limit.
export function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

// ---------------------------------------------------------------------------
// Cookie de sessão (HttpOnly) — o token nunca fica acessível ao JavaScript.
// ---------------------------------------------------------------------------
export const SESSION_COOKIE = 'ml_session';
export const CSRF_HEADER_VALUE = 'mapaleads';

function isSecureDeployment(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function setSessionCookie(res: Response, rawToken: string): void {
  const parts = [
    `${SESSION_COOKIE}=${rawToken}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${SESSION_TTL_HOURS * 60 * 60}`,
  ];
  if (isSecureDeployment()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (isSecureDeployment()) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function readCookie(req: Request, name: string): string {
  const header = req.headers.cookie;
  if (!header) return '';
  for (const chunk of header.split(';')) {
    const idx = chunk.indexOf('=');
    if (idx === -1) continue;
    if (chunk.slice(0, idx).trim() === name) {
      return chunk.slice(idx + 1).trim();
    }
  }
  return '';
}

// Limite geral por IP (anti-abuso / força bruta em qualquer rota da API).
const apiHits = new Map<string, { count: number; resetAt: number }>();
const API_WINDOW_MS = 60 * 1000;
const API_MAX_REQUESTS = 600;

export function apiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = getClientIp(req);
  const entry = apiHits.get(key);
  if (!entry || entry.resetAt <= now) {
    apiHits.set(key, { count: 1, resetAt: now + API_WINDOW_MS });
  } else {
    entry.count += 1;
    if (entry.count > API_MAX_REQUESTS) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Muitas requisições. Aguarde um instante e tente novamente.' });
      return;
    }
  }
  if (apiHits.size > 5000) {
    for (const [k, v] of apiHits) if (v.resetAt <= now) apiHits.delete(k);
  }
  next();
}

// Sliding window login rate limit (10 attempts per 15 minutes per IP/email key)
const loginAttempts = new Map<string, number[]>();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

export function isLoginRateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  loginAttempts.set(key, recent);
  return recent.length >= MAX_ATTEMPTS;
}

export function recordFailedLoginAttempt(key: string): void {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  recent.push(now);
  loginAttempts.set(key, recent);
}

export function clearLoginAttempts(key: string): void {
  loginAttempts.delete(key);
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  purgeExpiredAuthSessions();

  const authHeader = req.headers.authorization;
  const bearer =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const cookieToken = bearer ? '' : readCookie(req, SESSION_COOKIE);
  const token = bearer || cookieToken;

  // Proteção CSRF: requisições que alteram dados e autenticam por cookie precisam
  // do cabeçalho customizado (navegadores não o enviam em requisições cross-site).
  const safeMethod = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  if (cookieToken && !safeMethod && req.headers['x-requested-with'] !== CSRF_HEADER_VALUE) {
    res.status(403).json({ error: 'Requisição bloqueada (verificação CSRF).', code: 'CSRF' });
    return;
  }

  if (!token || token.length < 32) {
    res.status(401).json({
      error: 'Autenticação necessária. Faça login para acessar este recurso.',
      code: 'UNAUTHORIZED',
    });
    return;
  }

  const tokenHash = hashSessionToken(token);
  const session = getAuthSessionByTokenHash(tokenHash);
  if (!session || session.user.active !== 1) {
    res.status(401).json({
      error: 'Sessão expirada ou inválida. Faça login novamente.',
      code: 'SESSION_INVALID',
    });
    return;
  }

  req.authUser = session.user;
  req.authTokenHash = tokenHash;
  next();
}

export function requireRole(role: UserRole) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autenticação necessária.', code: 'UNAUTHORIZED' });
      return;
    }
    if (req.authUser.role !== role) {
      insertSecurityAuditLog({
        actorUserId: req.authUser.id,
        actorEmail: req.authUser.email,
        action: 'access.denied',
        resource: `${req.method} ${req.path}`,
        status: 'denied',
        details: `Permissão insuficiente. Papel "${role}" requerido.`,
        ipAddress: getClientIp(req),
      });
      res.status(403).json({
        error: 'Acesso restrito a administradores.',
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}
