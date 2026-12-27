export interface AccountSummary {
  aid: string;
  mid?: string;
  avatarUserId?: string;
  name?: string;
  hasAvatar: boolean;
}

export interface BootstrapResponse {
  brandName?: string;
  serverName: string;
  serverVersion: string;
  contract: number;
  authModes: string[];
  cdnHost: string;
  loggedIn: boolean;
  account: AccountSummary | null;
}

export interface AuthStartResponse {
  mode: string;
  loggedIn?: boolean;
  account?: AccountSummary | null;
  authorizeUrl?: string;
  error?: string;
}

export interface SessionCheckResponse {
  loggedIn: boolean;
  account?: AccountSummary | null;
  error?: string;
}

export async function fetchBootstrap(): Promise<BootstrapResponse> {
  const resp = await fetch('/api/bootstrap', { credentials: 'same-origin' });
  if (!resp.ok) {
    throw new Error(`Bootstrap failed (HTTP ${resp.status})`);
  }
  return (await resp.json()) as BootstrapResponse;
}

export async function startAuth(devName?: string): Promise<AuthStartResponse> {
  const resp = await fetch('/api/auth/start', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(devName ? { as: devName } : {}),
  });
  const data = (await resp.json()) as AuthStartResponse;
  if (!resp.ok) {
    throw new Error(data.error ?? `Sign-in failed (HTTP ${resp.status})`);
  }
  return data;
}

export async function checkSession(): Promise<SessionCheckResponse> {
  const resp = await fetch('/api/auth/session', { credentials: 'same-origin' });
  // Only 401 means the session is gone; a gateway error says nothing about it.
  if (!resp.ok && resp.status !== 401) throw new Error(`Session check failed (HTTP ${resp.status})`);
  return (await resp.json()) as SessionCheckResponse;
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  });
}
