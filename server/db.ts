import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { linkKind } from '../src/utils/links.ts';
import type {
  AuthUser,
  Lead,
  SearchJob,
  SearchStatus,
  SecurityAuditLog,
  StatsSummary,
  UserRole,
} from '../src/types.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'leads.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.function('link_kind', { deterministic: true }, (url) => linkKind(url as string | null));

db.exec(`
  CREATE TABLE IF NOT EXISTS searches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query TEXT NOT NULL,
    location TEXT,
    max_results INTEGER NOT NULL DEFAULT 20,
    status TEXT NOT NULL DEFAULT 'running',
    total_found INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    search_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    category TEXT,
    rating REAL,
    reviews_count INTEGER,
    website TEXT,
    maps_url TEXT,
    search_query TEXT NOT NULL,
    authorized INTEGER NOT NULL DEFAULT 0,
    authorized_at TEXT,
    opted_out INTEGER NOT NULL DEFAULT 0,
    opted_out_at TEXT,
    opt_out_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (search_id) REFERENCES searches(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'operador',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS auth_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS security_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    actor_email TEXT,
    action TEXT NOT NULL,
    resource TEXT NOT NULL,
    status TEXT NOT NULL,
    details TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_leads_search_id ON leads(search_id);
  CREATE INDEX IF NOT EXISTS idx_leads_name_address ON leads(name, address);
  CREATE INDEX IF NOT EXISTS idx_searches_created_at ON searches(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_auth_sessions_token ON auth_sessions(token_hash);
  CREATE INDEX IF NOT EXISTS idx_security_audit_created ON security_audit_logs(id DESC);
`);

// Safe migration for existing databases created before authorization/opt-out columns existed
const leadColumns = db.prepare('PRAGMA table_info(leads)').all() as Array<{ name: string }>;
const hasAuthorizedColumn = leadColumns.some((col) => col.name === 'authorized');
if (!hasAuthorizedColumn) {
  db.exec(`
    ALTER TABLE leads ADD COLUMN authorized INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE leads ADD COLUMN authorized_at TEXT;
  `);
}
const hasOptedOutColumn = leadColumns.some((col) => col.name === 'opted_out');
if (!hasOptedOutColumn) {
  db.exec(`
    ALTER TABLE leads ADD COLUMN opted_out INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE leads ADD COLUMN opted_out_at TEXT;
    ALTER TABLE leads ADD COLUMN opt_out_reason TEXT;
  `);
}
// Isolamento por usuário: cada busca e cada lead têm um dono.
for (const table of ['searches', 'leads']) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'user_id')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN user_id INTEGER`);
  }
  // Registros antigos (sem dono) passam para o primeiro administrador.
  db.exec(`UPDATE ${table} SET user_id =
    (SELECT id FROM users WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1)
    WHERE user_id IS NULL`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_user ON ${table}(user_id)`);
}

// Cadastros que aguardavam aprovação passam a ter acesso (contas desativadas pelo admin não mudam).
db.exec(`
  UPDATE users SET active = 1
  WHERE active = 0 AND last_login_at IS NULL
    AND EXISTS (SELECT 1 FROM security_audit_logs l WHERE l.action = 'user.register' AND l.resource = 'user:' || users.id)
    AND NOT EXISTS (SELECT 1 FROM security_audit_logs l WHERE l.action = 'user.update' AND l.resource = 'user:' || users.id)
`);

// Um lead pode aparecer em várias buscas: o histórico não pode perdê-lo.
db.exec(`
  CREATE TABLE IF NOT EXISTS search_leads (
    search_id INTEGER NOT NULL REFERENCES searches(id) ON DELETE CASCADE,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    PRIMARY KEY (search_id, lead_id)
  );
  INSERT OR IGNORE INTO search_leads SELECT search_id, id FROM leads;
`);

// Mark any interrupted jobs from a previous server restart as failed
db.prepare(`
  UPDATE searches
  SET status = 'failed',
      error_message = 'Extração interrompida pelo reinício do servidor.',
      completed_at = datetime('now')
  WHERE status = 'running'
`).run();

export function createSearch(userId: number, query: string, location: string | null, maxResults: number): SearchJob {
  const stmt = db.prepare(`
    INSERT INTO searches (user_id, query, location, max_results, status)
    VALUES (?, ?, ?, ?, 'running')
  `);
  const info = stmt.run(userId, query, location, maxResults);
  return getSearchById(Number(info.lastInsertRowid))!;
}

export function getSearchById(id: number): SearchJob | undefined {
  return db.prepare('SELECT * FROM searches WHERE id = ?').get(id) as SearchJob | undefined;
}

export function getUserSearch(userId: number, id: number): SearchJob | undefined {
  return db.prepare('SELECT * FROM searches WHERE id = ? AND user_id = ?').get(id, userId) as SearchJob | undefined;
}

export function listSearches(userId: number, limit = 50): SearchJob[] {
  return db
    .prepare('SELECT * FROM searches WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, limit) as SearchJob[];
}

export function updateSearchStatus(
  id: number,
  status: SearchStatus,
  totalFound: number,
  errorMessage: string | null = null
): void {
  const isFinished = status !== 'running';
  db.prepare(`
    UPDATE searches
    SET status = ?,
        total_found = ?,
        error_message = ?,
        completed_at = CASE WHEN ? THEN datetime('now') ELSE completed_at END
    WHERE id = ?
  `).run(status, totalFound, errorMessage, isFinished ? 1 : 0, id);
}

export function updateSearchTotal(id: number, totalFound: number): void {
  db.prepare('UPDATE searches SET total_found = ? WHERE id = ?').run(totalFound, id);
}

export function deleteSearch(userId: number, id: number): boolean {
  return db.transaction(() => {
    // Leads que também estão em outra busca são mantidos.
    db.prepare(`
      UPDATE leads SET search_id = COALESCE(
        (SELECT MAX(search_id) FROM search_leads WHERE lead_id = leads.id AND search_id != @id), search_id)
      WHERE search_id = @id AND user_id = @u
    `).run({ id, u: userId });
    return db.prepare('DELETE FROM searches WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
  })();
}

export interface UpsertLeadInput {
  userId: number;
  searchId: number;
  name: string;
  phone: string | null;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviewsCount: number | null;
  website: string | null;
  mapsUrl: string | null;
  searchQuery: string;
}

export function upsertLead(input: UpsertLeadInput): { lead: Lead; inserted: boolean } {
  const result = saveLead(input);
  db.prepare('INSERT OR IGNORE INTO search_leads VALUES (?, ?)').run(input.searchId, result.lead.id);
  return result;
}

function saveLead(input: UpsertLeadInput): { lead: Lead; inserted: boolean } {
  const normalizedName = input.name.trim();
  const normalizedAddress = input.address?.trim() || null;

  const existing = normalizedAddress
    ? (db
        .prepare('SELECT * FROM leads WHERE lower(name) = lower(?) AND lower(address) = lower(?) AND user_id = ? LIMIT 1')
        .get(normalizedName, normalizedAddress, input.userId) as Lead | undefined)
    : (db
        .prepare('SELECT * FROM leads WHERE lower(name) = lower(?) AND address IS NULL AND user_id = ? LIMIT 1')
        .get(normalizedName, input.userId) as Lead | undefined);

  if (existing) {
    const phoneChanged = Boolean(
      input.phone && existing.phone && input.phone.trim() !== existing.phone.trim()
    );
    db.prepare(`
      UPDATE leads
      SET phone = COALESCE(?, phone),
          category = COALESCE(?, category),
          rating = COALESCE(?, rating),
          reviews_count = COALESCE(?, reviews_count),
          website = COALESCE(?, website),
          maps_url = COALESCE(?, maps_url),
          search_id = ?,
          authorized = CASE WHEN ? = 1 THEN 0 ELSE authorized END,
          authorized_at = CASE WHEN ? = 1 THEN NULL ELSE authorized_at END
      WHERE id = ?
    `).run(
      input.phone,
      input.category,
      input.rating,
      input.reviewsCount,
      input.website,
      input.mapsUrl,
      input.searchId,
      phoneChanged ? 1 : 0,
      phoneChanged ? 1 : 0,
      existing.id
    );
    const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(existing.id) as Lead;
    return { lead: updated, inserted: false };
  }

  const info = db.prepare(`
    INSERT INTO leads (
      search_id, name, phone, address, category, rating, reviews_count, website, maps_url, search_query, user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.searchId,
    normalizedName,
    input.phone,
    normalizedAddress,
    input.category,
    input.rating,
    input.reviewsCount,
    input.website,
    input.mapsUrl,
    input.searchQuery,
    input.userId
  );
  // Opt-out (LGPD) de um contato vale para todos os usuários.
  db.prepare(`
    UPDATE leads SET opted_out = 1, opted_out_at = datetime('now'), opt_out_reason = 'Opt-out já registrado.'
    WHERE id = ? AND EXISTS (SELECT 1 FROM leads o WHERE o.opted_out = 1
      AND lower(o.name) = lower(leads.name) AND lower(COALESCE(o.address,'')) = lower(COALESCE(leads.address,'')))
  `).run(info.lastInsertRowid);

  const created = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(info.lastInsertRowid)) as Lead;
  return { lead: created, inserted: true };
}

export interface LeadQueryOptions {
  search?: string;
  searchId?: number;
  hasPhone?: boolean;
  website?: 'with' | 'without' | 'social';
  authorizedOnly?: boolean;
  limit?: number;
  offset?: number;
}

export function listLeads(userId: number, options: LeadQueryOptions = {}): { leads: Lead[]; total: number } {
  const conditions: string[] = ['user_id = ?'];
  const params: Array<string | number> = [userId];

  if (options.search && options.search.trim()) {
    const term = `%${options.search.trim()}%`;
    conditions.push('(name LIKE ? OR phone LIKE ? OR address LIKE ? OR category LIKE ? OR search_query LIKE ?)');
    params.push(term, term, term, term, term);
  }

  if (typeof options.searchId === 'number' && Number.isFinite(options.searchId)) {
    conditions.push('id IN (SELECT lead_id FROM search_leads WHERE search_id = ?)');
    params.push(options.searchId);
  }

  if (options.hasPhone) {
    conditions.push("phone IS NOT NULL AND trim(phone) != ''");
  }

  if (options.website) {
    conditions.push(
      { with: "link_kind(website) = 'site'", social: "link_kind(website) = 'social'", without: "link_kind(website) != 'site'" }[options.website]
    );
  }

  if (options.authorizedOnly) {
    conditions.push('authorized = 1');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM leads ${whereClause}`)
    .get(...params) as { total: number };

  const limit = Math.min(Math.max(options.limit ?? 200, 1), 1000);
  const offset = Math.max(options.offset ?? 0, 0);

  const rows = db
    .prepare(`SELECT * FROM leads ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as Lead[];

  return { leads: rows, total: countRow.total };
}

export function listLeadCategories(userId: number): Array<{ category: string; count: number }> {
  return db
    .prepare(`
      SELECT category, COUNT(*) as count
      FROM leads
      WHERE user_id = ? AND category IS NOT NULL AND trim(category) != ''
      GROUP BY category
      ORDER BY count DESC, category ASC
    `)
    .all(userId) as Array<{ category: string; count: number }>;
}

export function getLeadsByIds(ids: number[]): Lead[] {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(', ');
  return db
    .prepare(`SELECT * FROM leads WHERE id IN (${placeholders}) ORDER BY id DESC`)
    .all(...ids) as Lead[];
}

/** Mantém só os IDs que pertencem ao usuário. */
export function ownedLeadIds(userId: number, ids: number[]): number[] {
  const stmt = db.prepare('SELECT 1 FROM leads WHERE id = ? AND user_id = ?');
  return ids.filter((id) => stmt.get(id, userId));
}

/** Replica o opt-out (LGPD) nas cópias do mesmo contato de outros usuários. */
export function propagateOptOut(ids: number[]): void {
  const stmt = db.prepare(`
    UPDATE leads SET opted_out = 1, opted_out_at = datetime('now'), authorized = 0, authorized_at = NULL,
      opt_out_reason = 'Opt-out já registrado.'
    WHERE opted_out = 0 AND EXISTS (SELECT 1 FROM leads o WHERE o.id = ?
      AND lower(o.name) = lower(leads.name) AND lower(COALESCE(o.address,'')) = lower(COALESCE(leads.address,'')))
  `);
  for (const id of ids) stmt.run(id);
}

export function getLeadById(id: number): Lead | undefined {
  return db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Lead | undefined;
}

export function updateLeadAuthorization(id: number, authorized: boolean): Lead | undefined {
  if (authorized) {
    db.prepare(`
      UPDATE leads
      SET authorized = 1,
          authorized_at = datetime('now')
      WHERE id = ? AND opted_out = 0
    `).run(id);
  } else {
    db.prepare(`
      UPDATE leads
      SET authorized = 0,
          authorized_at = NULL
      WHERE id = ?
    `).run(id);
  }
  return db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Lead | undefined;
}

export function bulkUpdateLeadAuthorization(ids: number[], authorized: boolean): number {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(', ');
  if (authorized) {
    const info = db
      .prepare(`
        UPDATE leads
        SET authorized = 1,
            authorized_at = datetime('now')
        WHERE id IN (${placeholders}) AND opted_out = 0
      `)
      .run(...ids);
    return info.changes;
  }
  const info = db
    .prepare(`
      UPDATE leads
      SET authorized = 0,
          authorized_at = NULL
      WHERE id IN (${placeholders})
    `)
    .run(...ids);
  return info.changes;
}

export function updateLeadOptOut(
  id: number,
  optedOut: boolean,
  reason: string | null = null
): Lead | undefined {
  db.prepare(`
    UPDATE leads
    SET opted_out = ?,
        opted_out_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END,
        opt_out_reason = CASE WHEN ? = 1 THEN ? ELSE NULL END,
        authorized = CASE WHEN ? = 1 THEN 0 ELSE authorized END
    WHERE id = ?
  `).run(optedOut ? 1 : 0, optedOut ? 1 : 0, optedOut ? 1 : 0, reason, optedOut ? 1 : 0, id);
  return db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Lead | undefined;
}

export function bulkUpdateLeadOptOut(
  ids: number[],
  optedOut: boolean,
  reason: string | null = null
): number {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(', ');
  const val = optedOut ? 1 : 0;
  const info = db
    .prepare(`
      UPDATE leads
      SET opted_out = ?,
          opted_out_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END,
          opt_out_reason = CASE WHEN ? = 1 THEN ? ELSE NULL END,
          authorized = CASE WHEN ? = 1 THEN 0 ELSE authorized END
      WHERE id IN (${placeholders})
    `)
    .run(val, val, val, reason, val, ...ids);
  return info.changes;
}

export function deleteLead(id: number): boolean {
  const info = db.prepare('DELETE FROM leads WHERE id = ?').run(id);
  return info.changes > 0;
}

export function deleteLeadsBulk(ids: number[]): number {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(', ');
  const info = db.prepare(`DELETE FROM leads WHERE id IN (${placeholders})`).run(...ids);
  return info.changes;
}

export function clearAllLeads(userId: number): number {
  const info = db.prepare('DELETE FROM leads WHERE user_id = ?').run(userId);
  return info.changes;
}

export function getStats(userId: number): StatsSummary {
  return db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM leads WHERE user_id = @u) AS totalLeads,
        (SELECT COUNT(*) FROM leads WHERE user_id = @u AND phone IS NOT NULL AND trim(phone) != '') AS leadsWithPhone,
        (SELECT COUNT(*) FROM leads WHERE user_id = @u AND address IS NOT NULL AND trim(address) != '') AS leadsWithAddress,
        (SELECT COUNT(*) FROM leads WHERE user_id = @u AND link_kind(website) = 'site') AS leadsWithWebsite,
        (SELECT COUNT(*) FROM leads WHERE user_id = @u AND link_kind(website) = 'social') AS leadsWithSocial,
        (SELECT COUNT(*) FROM leads WHERE user_id = @u AND authorized = 1 AND opted_out = 0) AS authorizedLeads,
        (SELECT COUNT(*) FROM leads WHERE user_id = @u AND opted_out = 1) AS optedOutLeads,
        (SELECT COUNT(*) FROM searches WHERE user_id = @u) AS totalSearches,
        (SELECT COUNT(*) FROM searches WHERE user_id = @u AND status = 'running') AS runningSearches
    `)
    .get({ u: userId }) as StatsSummary;
}

interface RawUserRow extends AuthUser {
  password_hash: string;
}

function toSafeAuthUser(row: RawUserRow): AuthUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: row.active,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
  };
}

export function countAdminUsers(): number {
  const row = db
    .prepare("SELECT COUNT(*) as total FROM users WHERE role = 'admin' AND active = 1")
    .get() as { total: number };
  return row.total;
}

export function getUserWithPasswordByEmail(email: string): RawUserRow | undefined {
  return db
    .prepare('SELECT * FROM users WHERE lower(email) = lower(?) LIMIT 1')
    .get(email.trim()) as RawUserRow | undefined;
}

export function getUserById(id: number): AuthUser | undefined {
  const row = db
    .prepare('SELECT id, name, email, role, active, created_at, last_login_at FROM users WHERE id = ?')
    .get(id) as AuthUser | undefined;
  return row;
}

export function getFirstActiveAdmin(): AuthUser | undefined {
  return db
    .prepare(
      "SELECT id, name, email, role, active, created_at, last_login_at FROM users WHERE role = 'admin' AND active = 1 ORDER BY id ASC LIMIT 1"
    )
    .get() as AuthUser | undefined;
}

export function listUsers(): AuthUser[] {
  return db
    .prepare('SELECT id, name, email, role, active, created_at, last_login_at FROM users ORDER BY id ASC')
    .all() as AuthUser[];
}

export function createUser(input: {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  active?: boolean;
}): AuthUser {
  const info = db
    .prepare(`
      INSERT INTO users (name, email, password_hash, role, active)
      VALUES (?, lower(?), ?, ?, ?)
    `)
    .run(
      input.name.trim(),
      input.email.trim(),
      input.passwordHash,
      input.role,
      input.active === false ? 0 : 1
    );
  return getUserById(Number(info.lastInsertRowid))!;
}

export function updateUserLastLogin(userId: number): void {
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(userId);
}

export function updateUserAccount(
  id: number,
  patch: { active?: boolean; role?: UserRole }
): AuthUser | undefined {
  const existing = getUserById(id);
  if (!existing) return undefined;
  const nextActive = patch.active !== undefined ? (patch.active ? 1 : 0) : existing.active;
  const nextRole = patch.role ?? existing.role;
  db.prepare('UPDATE users SET active = ?, role = ? WHERE id = ?').run(nextActive, nextRole, id);
  return getUserById(id);
}

export function createAuthSession(userId: number, tokenHash: string, expiresAt: string): void {
  db.prepare(`
    INSERT INTO auth_sessions (user_id, token_hash, expires_at)
    VALUES (?, ?, ?)
  `).run(userId, tokenHash, expiresAt);
}

export function getAuthSessionByTokenHash(
  tokenHash: string
): { sessionId: number; user: AuthUser } | undefined {
  const row = db
    .prepare(`
      SELECT
        s.id AS sessionId,
        u.id, u.name, u.email, u.role, u.active, u.created_at, u.last_login_at
      FROM auth_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now')
      LIMIT 1
    `)
    .get(tokenHash) as (RawUserRow & { sessionId: number }) | undefined;
  if (!row) return undefined;
  return {
    sessionId: row.sessionId,
    user: toSafeAuthUser(row),
  };
}

export function deleteAuthSessionByTokenHash(tokenHash: string): void {
  db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
}

export function purgeExpiredAuthSessions(): void {
  db.prepare("DELETE FROM auth_sessions WHERE expires_at <= datetime('now')").run();
}

export function insertSecurityAuditLog(input: {
  actorUserId?: number | null;
  actorEmail?: string | null;
  action: string;
  resource: string;
  status: 'success' | 'denied' | 'error';
  details?: string | null;
  ipAddress?: string | null;
}): SecurityAuditLog {
  const info = db
    .prepare(`
      INSERT INTO security_audit_logs (
        actor_user_id, actor_email, action, resource, status, details, ip_address
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      input.actorUserId ?? null,
      input.actorEmail ?? null,
      input.action,
      input.resource,
      input.status,
      input.details ?? null,
      input.ipAddress ?? null
    );
  return db
    .prepare('SELECT * FROM security_audit_logs WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as SecurityAuditLog;
}

export function listSecurityAuditLogs(limit = 100): SecurityAuditLog[] {
  const safeLimit = Math.min(Math.max(limit, 1), 300);
  return db
    .prepare('SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as SecurityAuditLog[];
}

export function hasRunningIdenticalSearch(userId: number, query: string, location: string | null): boolean {
  const row = db
    .prepare(`
      SELECT 1 as found
      FROM searches
      WHERE user_id = ? AND status = 'running'
        AND lower(trim(query)) = lower(trim(?))
        AND lower(trim(COALESCE(location, ''))) = lower(trim(COALESCE(?, '')))
      LIMIT 1
    `)
    .get(userId, query, location ?? '') as { found: number } | undefined;
  return Boolean(row);
}

export function purgeStaleOrOptedOutLeads(days: number): number {
  const safeDays = Math.min(Math.max(Math.round(days), 0), 3650);
  if (safeDays === 0) {
    const info = db
      .prepare('DELETE FROM leads WHERE opted_out = 1 OR authorized = 0')
      .run();
    return info.changes;
  }
  const info = db
    .prepare(`
      DELETE FROM leads
      WHERE (opted_out = 1 OR authorized = 0)
        AND datetime(created_at) <= datetime('now', '-' || ? || ' days')
    `)
    .run(safeDays);
  return info.changes;
}
