export interface Lead {
  id: number;
  search_id: number;
  name: string;
  phone: string | null;
  address: string | null;
  category: string | null;
  rating: number | null;
  reviews_count: number | null;
  website: string | null;
  maps_url: string | null;
  search_query: string;
  authorized: number;
  authorized_at: string | null;
  opted_out: number;
  opted_out_at: string | null;
  opt_out_reason: string | null;
  created_at: string;
}

export type SearchStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface SearchJob {
  id: number;
  query: string;
  location: string | null;
  max_results: number;
  status: SearchStatus;
  total_found: number;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface StatsSummary {
  totalLeads: number;
  leadsWithPhone: number;
  leadsWithAddress: number;
  leadsWithWebsite: number;
  leadsWithSocial: number;
  authorizedLeads: number;
  optedOutLeads: number;
  totalSearches: number;
  runningSearches: number;
}

export interface ScrapeProgressEvent {
  type: 'status' | 'lead' | 'progress' | 'completed' | 'failed' | 'cancelled';
  searchId: number;
  message?: string;
  phase?: 'launching' | 'searching' | 'scrolling' | 'extracting' | 'finishing';
  current?: number;
  total?: number;
  lead?: Lead;
  error?: string;
}

export type UserRole = 'admin' | 'operador';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  active: number;
  created_at: string;
  last_login_at: string | null;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  hasEnvAdminPasscode: boolean;
  needsSetupKey?: boolean;
  registrationOpen?: boolean;
}

export interface SecurityAuditLog {
  id: number;
  actor_user_id: number | null;
  actor_email: string | null;
  action: string;
  resource: string;
  status: 'success' | 'denied' | 'error';
  details: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface SecurityOverviewResponse {
  environment: {
    hasEnvAdminPasscode: boolean;
    nodeEnv: string;
  };
  lgpd: {
    purpose: string;
    authorizedLeads: number;
    optedOutLeads: number;
    totalLeads: number;
  };
  users: AuthUser[];
  auditLogs: SecurityAuditLog[];
}
