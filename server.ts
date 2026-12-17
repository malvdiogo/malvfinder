import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import type { ScrapeProgressEvent, UserRole } from './src/types.ts';
import {
  apiRateLimiter,
  clearLoginAttempts,
  clearSessionCookie,
  generateSessionToken,
  setSessionCookie,
  getClientIp,
  hashPassword,
  isLoginRateLimited,
  recordFailedLoginAttempt,
  requireAuth,
  requireRole,
  verifyEnvAdminPasscode,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { linkKind } from './src/utils/links.ts';
import { buildProjectSourceZip } from './server/zipExport.ts';
import {
  bulkUpdateLeadAuthorization,
  bulkUpdateLeadOptOut,
  clearAllLeads,
  countAdminUsers,
  createAuthSession,
  createSearch,
  createUser,
  deleteAuthSessionByTokenHash,
  deleteLead,
  deleteLeadsBulk,
  deleteSearch,
  getFirstActiveAdmin,
  getLeadById,
  getLeadsByIds,
  getStats,
  getUserById,
  getUserSearch,
  ownedLeadIds,
  propagateOptOut,
  getUserWithPasswordByEmail,
  hasRunningIdenticalSearch,
  insertSecurityAuditLog,
  listLeadCategories,
  listLeads,
  listSearches,
  listSecurityAuditLogs,
  listUsers,
  purgeStaleOrOptedOutLeads,
  updateLeadAuthorization,
  updateLeadOptOut,
  updateUserAccount,
  updateUserLastLogin,
} from './server/db.ts';
import { cancelScrapeJob, countRunningJobs, getActiveJob, startScrapeJob } from './server/scraper.ts';
import { resolveCepLocation } from './server/cep.ts';
import {
  AppError,
  isValidEmail,
  sanitizeSingleLine,
  validatePasswordStrength,
  validateScrapePayload,
} from './server/validation.ts';
const app = express();
// Todas as rotas abaixo de requireAuth têm usuário autenticado.
const uid = (req: Request): number => (req as AuthenticatedRequest).authUser!.id;
const PORT = Number(process.env.PORT) || 3000;
app.disable('x-powered-by');
// Número de proxies confiáveis à frente do app (Vercel -> host do backend = 2).
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));
app.use(express.json({ limit: '256kb' }));
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
      ].join('; ')
    );
  }
  next();
});
app.use('/api', apiRateLimiter);

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

function registrationOpen(): boolean {
  return (process.env.ALLOW_REGISTRATION || 'true').trim().toLowerCase() !== 'false';
}

// Cadastro público: cria um OPERADOR ativo, já com sessão iniciada.
app.post('/api/auth/register', (req: Request, res: Response) => {
  if (!registrationOpen() || countAdminUsers() === 0) {
    res.status(403).json({ error: 'O cadastro de novas contas está fechado.' });
    return;
  }
  const ip = getClientIp(req);
  const rateKey = `register:${ip}`;
  if (isLoginRateLimited(rateKey)) {
    res.status(429).json({ error: 'Muitas solicitações de cadastro. Tente novamente mais tarde.' });
    return;
  }
  recordFailedLoginAttempt(rateKey); // conta toda tentativa: 10 cadastros / 15 min por IP

  const name = sanitizeSingleLine(req.body?.name, 80);
  const email = sanitizeSingleLine(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (name.length < 2) {
    res.status(400).json({ error: 'Informe um nome com pelo menos 2 caracteres.' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Informe um e-mail válido.' });
    return;
  }
  const pwErr = validatePasswordStrength(password);
  if (pwErr) {
    res.status(400).json({ error: pwErr });
    return;
  }

  if (getUserWithPasswordByEmail(email)) {
    res.status(409).json({ error: 'Este e-mail já tem cadastro. Use a aba Entrar.' });
    return;
  }
  const created = createUser({ name, email, passwordHash: hashPassword(password), role: 'operador' });
  updateUserLastLogin(created.id);
  const session = generateSessionToken();
  createAuthSession(created.id, session.tokenHash, session.expiresAt);
  insertSecurityAuditLog({
    actorUserId: created.id,
    actorEmail: created.email,
    action: 'user.register',
    resource: `user:${created.id}`,
    status: 'success',
    details: 'Cadastro realizado com acesso imediato.',
    ipAddress: ip,
  });
  setSessionCookie(res, session.rawToken);
  res.status(201).json({ user: getUserById(created.id) });
});

app.get('/api/auth/status', (_req: Request, res: Response) => {
  const adminCount = countAdminUsers();
  const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
  res.json({
    needsSetup: adminCount === 0,
    hasEnvAdminPasscode,
    needsSetupKey: Boolean((process.env.SETUP_KEY || '').trim()),
    registrationOpen: registrationOpen(),
  });
});

app.post('/api/auth/setup', (req: Request, res: Response) => {
  if (countAdminUsers() > 0) {
    res.status(403).json({
      error: 'O administrador inicial já foi configurado. Utilize o login padrão.',
      code: 'SETUP_ALREADY_COMPLETED',
    });
    return;
  }

  // Em produção o cadastro do primeiro admin exige a SETUP_KEY: sem isso, o
  // primeiro visitante da URL pública viraria administrador.
  const setupKey = (process.env.SETUP_KEY || '').trim();
  if (!setupKey && process.env.NODE_ENV === 'production') {
    res.status(403).json({
      error: 'Defina a variável SETUP_KEY no servidor para criar o administrador inicial.',
      code: 'SETUP_KEY_REQUIRED',
    });
    return;
  }
  if (setupKey) {
    const provided = typeof req.body?.setupKey === 'string' ? req.body.setupKey : '';
    const a = crypto.createHash('sha256').update(provided).digest();
    const b = crypto.createHash('sha256').update(setupKey).digest();
    const rateKey = `setup:${getClientIp(req)}`;
    if (isLoginRateLimited(rateKey)) {
      res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
      return;
    }
    if (!crypto.timingSafeEqual(a, b)) {
      recordFailedLoginAttempt(rateKey);
      insertSecurityAuditLog({
        action: 'auth.setup',
        resource: 'users',
        status: 'denied',
        details: 'Chave de configuração inicial inválida.',
        ipAddress: getClientIp(req),
      });
      res.status(401).json({ error: 'Chave de configuração inválida.' });
      return;
    }
  }

  const name = sanitizeSingleLine(req.body?.name, 80);
  const email = sanitizeSingleLine(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2) {
    res.status(400).json({ error: 'Informe um nome com pelo menos 2 caracteres.' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
    return;
  }
  const pwErr = validatePasswordStrength(password);
  if (pwErr) {
    res.status(400).json({ error: pwErr });
    return;
  }

  const user = createUser({
    name,
    email,
    passwordHash: hashPassword(password),
    role: 'admin',
  });
  updateUserLastLogin(user.id);
  const session = generateSessionToken();
  createAuthSession(user.id, session.tokenHash, session.expiresAt);

  insertSecurityAuditLog({
    actorUserId: user.id,
    actorEmail: user.email,
    action: 'auth.setup',
    resource: 'users',
    status: 'success',
    details: 'Conta de administrador inicial criada.',
    ipAddress: getClientIp(req),
  });

  setSessionCookie(res, session.rawToken);
  res.status(201).json({
    user: getUserById(user.id),
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const mode = req.body?.mode === 'passcode' ? 'passcode' : 'password';

  if (mode === 'passcode') {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const rateKey = `passcode:${ip}`;
    if (isLoginRateLimited(rateKey)) {
      res.status(429).json({
        error: 'Muitas tentativas de login. Aguarde 15 minutos antes de tentar novamente.',
      });
      return;
    }
    if (!verifyEnvAdminPasscode(passcode)) {
      recordFailedLoginAttempt(rateKey);
      insertSecurityAuditLog({
        action: 'auth.login.passcode',
        resource: 'auth',
        status: 'denied',
        details: 'Tentativa de acesso com código administrativo inválido.',
        ipAddress: ip,
      });
      res.status(401).json({ error: 'Código de acesso administrativo inválido.' });
      return;
    }

    let adminUser = getFirstActiveAdmin();
    if (!adminUser) {
      adminUser = createUser({
        name: 'Administrador',
        email: 'admin@local.mapaleads',
        passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
        role: 'admin',
      });
    }
    clearLoginAttempts(rateKey);
    updateUserLastLogin(adminUser.id);
    const session = generateSessionToken();
    createAuthSession(adminUser.id, session.tokenHash, session.expiresAt);

    insertSecurityAuditLog({
      actorUserId: adminUser.id,
      actorEmail: adminUser.email,
      action: 'auth.login.passcode',
      resource: 'auth',
      status: 'success',
      details: 'Login via ADMIN_PASSCODE do servidor.',
      ipAddress: ip,
    });

    setSessionCookie(res, session.rawToken);
    res.json({
      user: getUserById(adminUser.id),
    });
    return;
  }

  const email = sanitizeSingleLine(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const rateKey = `${ip}:${email || 'unknown'}`;

  if (isLoginRateLimited(rateKey)) {
    res.status(429).json({
      error: 'Muitas tentativas de login. Aguarde 15 minutos antes de tentar novamente.',
    });
    return;
  }

  if (!isValidEmail(email) || !password) {
    res.status(400).json({ error: 'Informe e-mail e senha válidos.' });
    return;
  }

  const found = getUserWithPasswordByEmail(email);
  if (found && found.active !== 1 && verifyPassword(password, found.password_hash)) {
    // Senha correta, mas conta ainda não aprovada (ou desativada).
    res.status(403).json({
      error: 'Sua conta ainda não foi liberada. Aguarde a aprovação de um administrador.',
      code: 'ACCOUNT_PENDING',
    });
    return;
  }
  if (!found || found.active !== 1 || !verifyPassword(password, found.password_hash)) {
    recordFailedLoginAttempt(rateKey);
    insertSecurityAuditLog({
      actorEmail: email,
      action: 'auth.login',
      resource: 'auth',
      status: 'denied',
      details: 'Credenciais inválidas ou usuário desativado.',
      ipAddress: ip,
    });
    res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    return;
  }

  clearLoginAttempts(rateKey);
  updateUserLastLogin(found.id);
  const session = generateSessionToken();
  createAuthSession(found.id, session.tokenHash, session.expiresAt);

  insertSecurityAuditLog({
    actorUserId: found.id,
    actorEmail: found.email,
    action: 'auth.login',
    resource: 'auth',
    status: 'success',
    details: 'Sessão iniciada com sucesso.',
    ipAddress: ip,
  });

  setSessionCookie(res, session.rawToken);
  res.json({
    user: getUserById(found.id),
  });
});

// Protect all remaining /api/* endpoints with server-verified session auth
app.use('/api', requireAuth);

app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.authUser });
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res: Response) => {
  if (req.authTokenHash) {
    deleteAuthSessionByTokenHash(req.authTokenHash);
  }
  if (req.authUser) {
    insertSecurityAuditLog({
      actorUserId: req.authUser.id,
      actorEmail: req.authUser.email,
      action: 'auth.logout',
      resource: 'auth',
      status: 'success',
      details: 'Sessão encerrada.',
      ipAddress: getClientIp(req),
    });
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/security/overview', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const stats = getStats(uid(_req));
  res.json({
    environment: {
      hasEnvAdminPasscode: Boolean((process.env.ADMIN_PASSCODE || '').trim()),
      nodeEnv: process.env.NODE_ENV || 'development',
    },
    lgpd: {
      purpose:
        'Coleta restrita a dados comerciais públicos de estabelecimentos para prospecção B2B legítima, com registro de consentimento e bloqueio imediato de opt-out.',
      authorizedLeads: stats.authorizedLeads,
      optedOutLeads: stats.optedOutLeads,
      totalLeads: stats.totalLeads,
    },
    users: listUsers(),
    auditLogs: listSecurityAuditLogs(120),
  });
});

app.get('/api/auth/users', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  res.json({ users: listUsers() });
});

app.post('/api/auth/users', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const name = sanitizeSingleLine(req.body?.name, 80);
  const email = sanitizeSingleLine(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role: UserRole = req.body?.role === 'admin' ? 'admin' : 'operador';

  if (name.length < 2) {
    res.status(400).json({ error: 'Informe um nome com pelo menos 2 caracteres.' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Informe um e-mail válido.' });
    return;
  }
  const pwErr = validatePasswordStrength(password);
  if (pwErr) {
    res.status(400).json({ error: pwErr });
    return;
  }
  if (getUserWithPasswordByEmail(email)) {
    res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
    return;
  }

  const created = createUser({
    name,
    email,
    passwordHash: hashPassword(password),
    role,
  });

  insertSecurityAuditLog({
    actorUserId: req.authUser?.id,
    actorEmail: req.authUser?.email,
    action: 'user.create',
    resource: `user:${created.id}`,
    status: 'success',
    details: `Usuário ${created.email} (${created.role}) criado.`,
    ipAddress: getClientIp(req),
  });

  res.status(201).json({ user: created });
});

app.patch('/api/auth/users/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID de usuário inválido.' });
    return;
  }
  if (req.authUser?.id === id && req.body?.active === false) {
    res.status(400).json({ error: 'Você não pode desativar sua própria conta ativa.' });
    return;
  }
  const role: UserRole | undefined =
    req.body?.role === 'admin' ? 'admin' : req.body?.role === 'operador' ? 'operador' : undefined;
  const active = typeof req.body?.active === 'boolean' ? req.body.active : undefined;

  const updated = updateUserAccount(id, { active, role });
  if (!updated) {
    res.status(404).json({ error: 'Usuário não encontrado.' });
    return;
  }

  insertSecurityAuditLog({
    actorUserId: req.authUser?.id,
    actorEmail: req.authUser?.email,
    action: 'user.update',
    resource: `user:${updated.id}`,
    status: 'success',
    details: `Atualizado: papel=${updated.role}, ativo=${updated.active === 1}.`,
    ipAddress: getClientIp(req),
  });

  res.json({ user: updated });
});

app.post('/api/lgpd/purge-stale', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const rawDays = Number(req.body?.days ?? 30);
  const days = Number.isFinite(rawDays) ? Math.min(Math.max(Math.round(rawDays), 0), 3650) : 30;
  const deletedCount = purgeStaleOrOptedOutLeads(days);

  insertSecurityAuditLog({
    actorUserId: req.authUser?.id,
    actorEmail: req.authUser?.email,
    action: 'lgpd.purge',
    resource: 'leads',
    status: 'success',
    details: `Expurgo LGPD executado (retenção >= ${days} dias): ${deletedCount} registro(s) removido(s).`,
    ipAddress: getClientIp(req),
  });

  res.json({ ok: true, deletedCount });
});

app.get('/api/security/export-zip', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const { buffer, fileCount } = buildProjectSourceZip(process.cwd());
  insertSecurityAuditLog({
    actorUserId: req.authUser?.id,
    actorEmail: req.authUser?.email,
    action: 'project.export_zip',
    resource: 'source_code',
    status: 'success',
    details: `Pacote ZIP gerado para download (${fileCount} arquivo(s), sem .env ou banco de dados).`,
    ipAddress: getClientIp(req),
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="mapaleads-${dateStamp}.zip"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.send(buffer);
});

function sanitizeSpreadsheetText(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  const str = String(value).replace(/"/g, '""');
  // Prevent CSV formula injection when opening in Excel/Sheets
  const safeStr = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safeStr}"`;
}

app.get('/api/stats', (req: Request, res: Response) => {
  res.json(getStats(uid(req)));
});

app.get('/api/searches', (req: Request, res: Response) => {
  res.json({ searches: listSearches(uid(req), 100) });
});

app.delete('/api/searches/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID de busca inválido.' });
    return;
  }
  if (getUserSearch(uid(req), id)) cancelScrapeJob(id);
  const removed = deleteSearch(uid(req), id);
  if (!removed) {
    res.status(404).json({ error: 'Busca não encontrada.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/scrape', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const payload = validateScrapePayload(req.body);
    const { query, maxResults } = payload;
    let location = payload.location;
    let cepLabel: string | null = null;

    // Opcional: "empresas perto de mim" — o CEP substitui a cidade/região digitada.
    if (payload.cep) {
      const resolved = await resolveCepLocation(payload.cep);
      location = resolved.location;
      cepLabel = resolved.cep;
    }

    if (hasRunningIdenticalSearch(uid(req), query, location)) {
      res.status(409).json({
        error: 'Já existe uma extração em andamento para este mesmo termo e localização.',
        code: 'DUPLICATE_SCRAPE_RUNNING',
      });
      return;
    }

    // Cada busca abre um Chromium: limita para o servidor não cair.
    const maxJobs = Number(process.env.MAX_CONCURRENT_SCRAPES) || 2;
    if (countRunningJobs(uid(req)) >= 1 || countRunningJobs() >= maxJobs) {
      res.status(429).json({
        error: countRunningJobs(uid(req))
          ? 'Você já tem uma busca em andamento. Aguarde ela terminar.'
          : 'O servidor está ocupado com outras buscas. Tente novamente em alguns minutos.',
        code: 'SCRAPE_LIMIT',
      });
      return;
    }

    const search = createSearch(uid(req), query, location, maxResults);
    startScrapeJob(uid(req), search.id, query, location, maxResults);

    insertSecurityAuditLog({
      actorUserId: req.authUser?.id,
      actorEmail: req.authUser?.email,
      action: 'scrape.start',
      resource: `search:${search.id}`,
      status: 'success',
      details: `Extração iniciada${cepLabel ? ' (modo perto de mim)' : ''} (máx ${maxResults}).`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ search });
  } catch (err) {
    next(err);
  }
});

app.post('/api/scrape/:id/cancel', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const cancelled = getUserSearch(uid(req), id) ? cancelScrapeJob(id) : false;
  res.json({ ok: cancelled });
});

app.get('/api/scrape/:id/stream', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: ScrapeProgressEvent) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  const search = getUserSearch(uid(req), id);
  const job = search && search.status === 'running' ? getActiveJob(id) : undefined;
  if (!job) {
    if (!search) {
      sendEvent({
        type: 'failed',
        searchId: id,
        error: 'Busca não encontrada.',
        message: 'Busca não encontrada.',
      });
    } else if (search.status === 'completed') {
      sendEvent({
        type: 'completed',
        searchId: id,
        current: search.total_found,
        total: search.total_found,
        message: `Extração concluída: ${search.total_found} leads salvos.`,
      });
    } else if (search.status === 'cancelled') {
      sendEvent({
        type: 'cancelled',
        searchId: id,
        current: search.total_found,
        total: search.total_found,
        message: search.error_message || 'Extração cancelada.',
      });
    } else {
      sendEvent({
        type: 'failed',
        searchId: id,
        error: search.error_message || 'Falha na extração.',
        message: search.error_message || 'Falha na extração.',
      });
    }
    res.end();
    return;
  }

  if (job.lastEvent) {
    sendEvent(job.lastEvent);
    if (['completed', 'failed', 'cancelled'].includes(job.lastEvent.type)) {
      res.end();
      return;
    }
  }

  const onProgress = (event: ScrapeProgressEvent) => {
    sendEvent(event);
    if (event.type === 'completed' || event.type === 'failed' || event.type === 'cancelled') {
      job.emitter.off('progress', onProgress);
      res.end();
    }
  };

  job.emitter.on('progress', onProgress);

  req.on('close', () => {
    job.emitter.off('progress', onProgress);
  });
});

app.get('/api/leads', (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const searchIdParam = req.query.searchId ? Number(req.query.searchId) : undefined;
  const hasPhone = req.query.hasPhone === 'true';
  const website =
    req.query.website === 'with' || req.query.website === 'without' || req.query.website === 'social'
      ? req.query.website
      : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 250;
  const offset = req.query.offset ? Number(req.query.offset) : 0;

  const result = listLeads(uid(req), {
    search,
    searchId: Number.isInteger(searchIdParam) ? searchIdParam : undefined,
    hasPhone,
    website,
    limit: Number.isFinite(limit) ? limit : 250,
    offset: Number.isFinite(offset) ? offset : 0,
  });

  res.json(result);
});

app.get('/api/leads/export', (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const searchIdParam = req.query.searchId ? Number(req.query.searchId) : undefined;
  const hasPhone = req.query.hasPhone === 'true';
  const website =
    req.query.website === 'with' || req.query.website === 'without' || req.query.website === 'social'
      ? req.query.website
      : undefined;
  const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';

  const { leads } = listLeads(uid(req), {
    search,
    searchId: Number.isInteger(searchIdParam) ? searchIdParam : undefined,
    hasPhone,
    website,
    limit: 1000,
    offset: 0,
  });

  if (format === 'xlsx') {
    const rows = leads.map((lead) => ({
      ID: lead.id,
      'Nome do Estabelecimento': sanitizeSpreadsheetText(lead.name),
      Telefone: sanitizeSpreadsheetText(lead.phone),
      Endereço: sanitizeSpreadsheetText(lead.address),
      'Possui site': linkKind(lead.website) === 'site' ? 'Sim' : 'Não',
      Categoria: sanitizeSpreadsheetText(lead.category),
      Avaliação: lead.rating ?? '',
      Avaliações: lead.reviews_count ?? '',
      Website: linkKind(lead.website) === 'site' ? sanitizeSpreadsheetText(lead.website) : '',
      'Redes sociais': linkKind(lead.website) === 'social' ? sanitizeSpreadsheetText(lead.website) : '',
      Busca: sanitizeSpreadsheetText(lead.search_query),
      'Data de Coleta': sanitizeSpreadsheetText(lead.created_at),
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows, {
      header: [
        'ID',
        'Nome do Estabelecimento',
        'Telefone',
        'Endereço',
        'Possui site',
        'Categoria',
        'Avaliação',
        'Avaliações',
        'Website',
        'Redes sociais',
        'Busca',
        'Data de Coleta',
      ],
    });

    worksheet['!cols'] = [
      { wch: 8 },
      { wch: 36 },
      { wch: 20 },
      { wch: 48 },
      { wch: 13 },
      { wch: 22 },
      { wch: 10 },
      { wch: 12 },
      { wch: 32 },
      { wch: 32 },
      { wch: 26 },
      { wch: 20 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Leads');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="leads-google-maps.xlsx"');
    res.send(buffer);
    return;
  }

  const header = [
    'ID',
    'Nome do Estabelecimento',
    'Telefone',
    'Endereço',
    'Possui site',
    'Categoria',
    'Avaliação',
    'Avaliações',
    'Website',
    'Redes sociais',
    'Busca',
    'Data de Coleta',
  ].join(';');

  const lines = leads.map((lead) =>
    [
      escapeCsvCell(lead.id),
      escapeCsvCell(lead.name),
      escapeCsvCell(lead.phone || ''),
      escapeCsvCell(lead.address || ''),
      escapeCsvCell(linkKind(lead.website) === 'site' ? 'Sim' : 'Não'),
      escapeCsvCell(lead.category || ''),
      escapeCsvCell(lead.rating ?? ''),
      escapeCsvCell(lead.reviews_count ?? ''),
      escapeCsvCell(linkKind(lead.website) === 'site' ? lead.website : ''),
      escapeCsvCell(linkKind(lead.website) === 'social' ? lead.website : ''),
      escapeCsvCell(lead.search_query),
      escapeCsvCell(lead.created_at),
    ].join(';')
  );

  // Add UTF-8 BOM for proper Portuguese character rendering in Excel
  const csvContent = '\uFEFF' + [header, ...lines].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="leads-google-maps.csv"');
  res.send(csvContent);
});

app.delete('/api/leads/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const removed = ownedLeadIds(uid(req), [id]).length > 0 && deleteLead(id);
  if (!removed) {
    res.status(404).json({ error: 'Lead não encontrado.' });
    return;
  }
  insertSecurityAuditLog({
    actorUserId: req.authUser?.id,
    actorEmail: req.authUser?.email,
    action: 'lead.delete',
    resource: `lead:${id}`,
    status: 'success',
    details: 'Registro removido definitivamente (eliminação LGPD).',
    ipAddress: getClientIp(req),
  });
  res.json({ ok: true });
});

app.delete('/api/leads', (req: AuthenticatedRequest, res: Response) => {
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
    : null;

  if (ids && ids.length > 0) {
    const deleted = deleteLeadsBulk(ownedLeadIds(uid(req), ids));
    insertSecurityAuditLog({
      actorUserId: req.authUser?.id,
      actorEmail: req.authUser?.email,
      action: 'lead.delete_bulk',
      resource: 'leads',
      status: 'success',
      details: `${deleted} lead(s) removido(s) em lote.`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true, deleted });
    return;
  }

  if (req.body?.all === true) {
    if (req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'Apenas administradores podem limpar toda a base de leads.' });
      return;
    }
    const deleted = clearAllLeads(uid(req));
    insertSecurityAuditLog({
      actorUserId: req.authUser?.id,
      actorEmail: req.authUser?.email,
      action: 'lead.clear_all',
      resource: 'leads',
      status: 'success',
      details: `Base limpa (${deleted} lead(s)).`,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true, deleted });
    return;
  }

  res.status(400).json({ error: 'Informe IDs válidos ou all: true.' });
});

app.get('/api/leads/categories', (req: Request, res: Response) => {
  res.json({ categories: listLeadCategories(uid(req)) });
});

app.patch('/api/leads/:id/authorization', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const authorized = req.body?.authorized === true;
  const existing = ownedLeadIds(uid(req), [id]).length ? getLeadById(id) : undefined;
  if (!existing) {
    res.status(404).json({ error: 'Lead não encontrado.' });
    return;
  }

  if (authorized) {
    if (existing.opted_out === 1) {
      res.status(400).json({
        error: 'Este contato está bloqueado por opt-out e não pode ser autorizado.',
      });
      return;
    }
  }

  const updated = updateLeadAuthorization(id, authorized);
  res.json({ lead: updated });
});

app.post('/api/leads/authorize-bulk', (req: Request, res: Response) => {
  const ids: number[] = ownedLeadIds(uid(req), Array.isArray(req.body?.ids)
    ? req.body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
    : []);
  const authorized = req.body?.authorized === true;

  if (ids.length === 0) {
    res.status(400).json({ error: 'Selecione ao menos um lead.' });
    return;
  }

  if (authorized) {
    const selectedLeads = getLeadsByIds(ids);
    const eligibleCount = selectedLeads.filter((l) => l.opted_out === 0).length;

    if (eligibleCount === 0) {
      res.status(400).json({
        error: 'Todos os leads selecionados estão em opt-out e não podem ser autorizados.',
      });
      return;
    }

    const updatedCount = bulkUpdateLeadAuthorization(ids, true);
    const skippedCount = Math.max(0, selectedLeads.length - updatedCount);
    res.json({
      ok: true,
      updatedCount,
      skippedCount,
      message:
        skippedCount > 0
          ? `${updatedCount} lead(s) autorizado(s). ${skippedCount} ignorado(s) por estarem em opt-out.`
          : `${updatedCount} lead(s) autorizado(s) com sucesso.`,
    });
    return;
  }

  const updatedCount = bulkUpdateLeadAuthorization(ids, false);
  res.json({ ok: true, updatedCount, skippedCount: 0 });
});

app.patch('/api/leads/:id/opt-out', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const optedOut = req.body?.optedOut === true;
  const reason =
    typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : null;
  const updated = ownedLeadIds(uid(req), [id]).length
    ? updateLeadOptOut(id, optedOut, reason)
    : undefined;
  if (updated && optedOut) propagateOptOut([id]);
  if (!updated) {
    res.status(404).json({ error: 'Lead não encontrado.' });
    return;
  }
  res.json({ lead: updated });
});

app.post('/api/leads/opt-out-bulk', (req: Request, res: Response) => {
  const ids: number[] = ownedLeadIds(uid(req), Array.isArray(req.body?.ids)
    ? req.body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
    : []);
  const optedOut = req.body?.optedOut === true;
  const reason =
    typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : null;

  if (ids.length === 0) {
    res.status(400).json({ error: 'Selecione ao menos um contato.' });
    return;
  }
  const updatedCount = bulkUpdateLeadOptOut(ids, optedOut, reason);
  if (optedOut) propagateOptOut(ids);
  res.json({ ok: true, updatedCount });
});

// Centralized API error handler
app.use('/api', (err: unknown, req: AuthenticatedRequest, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }

  const message = err instanceof Error ? err.message : 'Erro interno inesperado no servidor.';
  insertSecurityAuditLog({
    actorUserId: req.authUser?.id ?? null,
    actorEmail: req.authUser?.email ?? null,
    action: 'server.error',
    resource: `${req.method} ${req.path}`,
    status: 'error',
    details: message.slice(0, 300),
    ipAddress: getClientIp(req),
  });
  console.error('[API Error]', req.method, req.path, err);
  res.status(500).json({
    error: 'Ocorreu um erro interno ao processar sua solicitação.',
    code: 'INTERNAL_ERROR',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    // Caminhos explícitos: sem o vite.config.ts o Tailwind não roda e a tela fica sem estilo.
    // Assim funciona de qualquer pasta, e a falta do arquivo gera erro em vez de tela quebrada.
    const root = import.meta.dirname;
    const vite = await createViteServer({
      root,
      configFile: path.join(root, 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MapaLeads server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
