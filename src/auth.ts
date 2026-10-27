/* Authentication layer: OTP login against the Alyve API, the same flow
   Lighthouse Pro uses.
   send OTP (email or mobile) -> verify OTP -> jsonData.token -> that user token
   authorises every warehouse call (see warehouse.ts). Calls go straight to the
   /api path derived from VITE_API_SERVER; there is no proxy. */

import type { Session, SessionUser } from './types';
import { API_ENDPOINT } from './endpoints';

const SESSION_KEY = 'ns_session';

interface ApiUser {
  id?: string | number;
  name?: string;
  email?: string;
  personalEmail?: string;
  phoneNumber?: string;
  userType?: string;
  profileImg?: string;
  roles?: unknown[];
  empId?: string;
  token?: string;
}

interface ApiJsonResponse {
  status?: string;
  message?: string;
  login?: string;
  errorCode?: string;
  error_code?: string;
  jsonData?: ApiUser & { token?: string; accessToken?: string; access_token?: string };
}

function parseUserAgent(ua: string): string {
  ua = ua || '';
  const browser =
    /Edg\//.test(ua) ? 'Edge' :
    /Chrome\//.test(ua) ? 'Chrome' :
    /Safari\//.test(ua) ? 'Safari' :
    /Firefox\//.test(ua) ? 'Firefox' : 'Browser';
  const os =
    /Mac OS X/.test(ua) ? 'macOS' :
    /Windows/.test(ua) ? 'Windows' :
    /Android/.test(ua) ? 'Android' :
    /iPhone|iPad/.test(ua) ? 'iOS' :
    /Linux/.test(ua) ? 'Linux' : 'Unknown OS';
  return `${browser} on ${os}`;
}

async function post(path: string, body: Record<string, unknown>): Promise<ApiJsonResponse> {
  const res = await fetch(`${API_ENDPOINT}${path}`, {
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let json: ApiJsonResponse | null = null;
  try { json = await res.json(); } catch { /* non-JSON error body */ }
  if (!res.ok) throw new Error(json?.message || `Login service error (HTTP ${res.status})`);
  return json || {};
}

/* OTP: email */
export const sendOtpEmail = (email: string) => post('/sendOtpEmail', { email, web: 'true' });
export const verifyOtpEmail = (email: string, otp: string) =>
  post('/verifyOtpEmail', { email, otp, device_name: parseUserAgent(navigator.userAgent) });

/* OTP: mobile */
export const loginMobile = (mobile: string) => post('/login-mobile', { mobile, web: 'true' });
export const loginMobileVerify = (mobile: string, otp: string) =>
  post('/login-mobile-verify', { mobile, otp, source: 'Web', device_name: parseUserAgent(navigator.userAgent) });

function mapUser(u: ApiUser): SessionUser {
  return {
    id: u.id ?? '',
    name: (u.name || '').replace(/\s+/g, ' ').trim() || u.email || u.phoneNumber || 'User',
    email: u.email || u.personalEmail || '',
    phone: u.phoneNumber || '',
    userType: u.userType || '',
    profileImg: u.profileImg || '',
    roles: u.roles || [],
    empId: u.empId || '',
  };
}

/* Success: { login:"true", jsonData:{ token, name, email, ... } }
   Failure: { login:"false", errorCode, message } */
export function sessionFromVerifyResponse(res: ApiJsonResponse): Session {
  if (res?.login === 'true' && res.jsonData?.token) {
    return { token: res.jsonData.token, user: mapUser(res.jsonData), loginAt: new Date().toISOString() };
  }
  const code = (res?.errorCode || res?.error_code) ? ` (${res.errorCode || res.error_code})` : '';
  throw new Error(
    (typeof res?.message === 'string' && res.message !== 'true' && res.message !== 'false'
      ? res.message
      : 'Invalid or expired OTP. Please try again.') + code,
  );
}

/* Token refresh: POST /regenerate_token authenticates with the CURRENT (possibly
   expired) token and returns a new one. Dev returns `access_token`, the docs say
   `accessToken`; both are accepted. */
async function requestNewToken(): Promise<string> {
  const token = getSessionToken();
  if (!token) throw new Error('AUTH_INVALID');
  const res = await fetch(`${API_ENDPOINT}/regenerate_token`, {
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ source: 'web' }),
  });
  let json: ApiJsonResponse | null = null;
  try { json = await res.json(); } catch { /* non-JSON body */ }
  if (res.status >= 500 || res.status === 429) throw new Error('AUTH_UNAVAILABLE');
  const next = json?.jsonData?.accessToken || json?.jsonData?.access_token;
  if (!res.ok || json?.status === 'false' || !next) throw new Error('AUTH_INVALID');
  return next;
}

/* Who the stored session belongs to, independent of its token: a refresh
   replaces the token and must not read as "somebody else signed in". */
const identity = (s: Session | null): string => (s ? `session:${s.loginAt ?? ''}` : 'none');

/* One dashboard render fans out into many API calls, so concurrent callers share
   a single in-flight refresh instead of racing to overwrite the session. */
let refreshInFlight: Promise<string> | null = null;

export function refreshAccessToken(): Promise<string> {
  if (!refreshInFlight) {
    const owner = identity(loadSession());
    refreshInFlight = requestNewToken()
      .then((next) => {
        const current = loadSession();
        if (current && identity(current) === owner) {
          saveSession({ ...current, token: next, refreshedAt: new Date().toISOString() });
        }
        return next;
      })
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

/* Canonical user details: GET /v3/dashboard/get-user. 401 / status:"false" ->
   AUTH_INVALID. Doubles as token validation on every app load. */
async function getUserWith(token: string): Promise<ApiJsonResponse> {
  const res = await fetch(`${API_ENDPOINT}/v3/dashboard/get-user`, {
    signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${token}`, 'Cache-Control': 'no-cache' },
  });
  let json: ApiJsonResponse | null = null;
  try { json = await res.json(); } catch { /* non-JSON body */ }
  if (res.status === 401 || json?.status === 'false') throw new Error('AUTH_INVALID');
  if (!res.ok) throw new Error(`User service error (HTTP ${res.status})`);
  return json ?? {};
}

/* A stored-but-expired token is the common case on return visits: try one
   refresh before declaring the session dead. */
async function getUser(): Promise<ApiJsonResponse> {
  const token = getSessionToken();
  if (!token) throw new Error('AUTH_INVALID');
  try {
    return await getUserWith(token);
  } catch (e) {
    if (!(e instanceof Error) || e.message !== 'AUTH_INVALID') throw e;
    return getUserWith(await refreshAccessToken());
  }
}

export async function refreshUserSession(): Promise<Session> {
  const before = loadSession();
  if (!before) throw new Error('AUTH_INVALID');
  const owner = identity(before);
  const res = await getUser();
  const u = res?.jsonData;
  /* A 200 carrying no identifiable user is not proof of anything. */
  if (!u || !(u.id || u.email || u.personalEmail || u.phoneNumber)) throw new Error('AUTH_INVALID');
  const current = loadSession();
  if (!current || identity(current) !== owner) throw new Error('AUTH_STALE');
  const session: Session = {
    ...current,
    token: u.token || current.token,
    user: mapUser(u),
    refreshedAt: new Date().toISOString(),
  };
  saveSession(session);
  return session;
}

/* Sign-in from a link: /?token=<bearer token>. The link is the credential, so it
   is stripped from the address bar immediately and validated by the same
   get-user call every page load makes. There is no second auth path. */
export const TOKEN_PARAM = 'token';

export function readUrlToken(href: string): { token: string | null; cleanUrl: string } {
  let url: URL;
  try { url = new URL(href); } catch { return { token: null, cleanUrl: href }; }
  const token = url.searchParams.get(TOKEN_PARAM)?.trim() || null;
  if (!token) return { token: null, cleanUrl: href };
  url.searchParams.delete(TOKEN_PARAM);
  return { token, cleanUrl: `${url.pathname}${url.search}${url.hash}` };
}

/** Runs before React mounts (see main.tsx): App reads the session in its first
 *  render to choose between the login screen and the dashboard. */
export function adoptUrlToken(): boolean {
  const { token, cleanUrl } = readUrlToken(window.location.href);
  if (!token) return false;
  window.history.replaceState(window.history.state, '', cleanUrl);
  if (loadSession()?.token === token) return false;
  saveSession({
    token,
    user: { id: '', name: 'Signed in', email: '', phone: '', userType: '', profileImg: '', roles: [], empId: '' },
    loginAt: new Date().toISOString(),
    via: 'url-token',
  });
  return true;
}

/* Session persistence */
export function saveSession(session: Session): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const s: Session | null = raw ? JSON.parse(raw) : null;
    return typeof s?.token === 'string' && s.token.trim() && s.user && typeof s.loginAt === 'string' ? s : null;
  } catch { return null; }
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

export function getSessionToken(): string | null {
  return loadSession()?.token || null;
}
