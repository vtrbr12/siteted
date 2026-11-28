/** TEDFLIX TV — autenticação e dados do perfil no user-admin-server */
import { AUTH_BASE } from "../config.js";

const BASE = String(AUTH_BASE || "https://login.tedflix.site").replace(/\/$/, "");
let _session = { token: null, refreshToken: null, user: null, profile: null, profiles: [], subscription: null, expiresAt: 0 };
const PREFS_KEY = "tedflix:tv:prefs";

export function getSession() { return { ..._session }; }
export function isLoggedIn() { return !!_session.token; }
export function getActiveProfile() { return _session.profile; }
export function getToken() { return _session.token; }

function headers() {
  const h = { Accept: "application/json", "Content-Type": "application/json" };
  if (_session.token) h.Authorization = `Bearer ${_session.token}`;
  return h;
}

async function request(path, options = {}, retry = true) {
  const url = path.startsWith("http") ? path : `${BASE}${path}`;
  const res = await fetch(url, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && retry && _session.refreshToken && !path.includes("/refresh")) {
    try { await refreshSession(); return request(path, options, false); } catch (_) {}
  }
  if (!res.ok) {
    const message = body?.message || body?.error?.message || body?.error || `HTTP ${res.status}`;
    const err = new Error(String(message)); err.status = res.status; err.body = body; throw err;
  }
  return body;
}

function store(key, value) { try { value == null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, value); } catch (_) {} }
function read(key) { try { return sessionStorage.getItem(key); } catch (_) { return null; } }

function applySession(data = {}) {
  const auth = data.auth || data;
  const token = auth.idToken || auth.id_token || auth.token || auth.accessToken || auth.access_token;
  const refresh = auth.refreshToken || auth.refresh_token;
  if (token) { _session.token = token; store("tedflix:tok", token); }
  if (refresh) { _session.refreshToken = refresh; store("tedflix:rtok", refresh); }
  if (data.account || data.user) _session.user = data.account || data.user;
  if (Array.isArray(data.profiles)) _session.profiles = data.profiles;
  if (data.subscription) _session.subscription = data.subscription;
  const expires = Number(auth.expiresIn || auth.expires_in || 0);
  if (expires) _session.expiresAt = Date.now() + expires * 1000;
  return data;
}

export async function login(email, password) { return applySession(await request("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })); }
export async function register({ name, email, password }) { return applySession(await request("/api/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) })); }
export function forgotPassword(email) { return request("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }); }
export async function me() { const body = await request("/api/auth/me"); applySession(body); return body; }
export async function refreshSession() {
  if (!_session.refreshToken) throw new Error("Sessão expirada");
  const body = await request("/api/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken: _session.refreshToken, refresh_token: _session.refreshToken }) }, false);
  return applySession(body);
}
export async function getSubscription() { const body = await request("/api/subscription"); _session.subscription = body.subscription || body; return body; }

export function logout() {
  _session = { token: null, refreshToken: null, user: null, profile: null, profiles: [], subscription: null, expiresAt: 0 };
  store("tedflix:tok", null); store("tedflix:rtok", null); store("tedflix:profileId", null);
  try { sessionStorage.clear(); } catch (_) {}
}
export function restoreSession() { const token = read("tedflix:tok"); const refresh = read("tedflix:rtok"); if (!token) return false; _session.token = token; _session.refreshToken = refresh; return true; }

export async function listProfiles() { const body = await request("/api/profiles"); _session.profiles = body.profiles || body.data || []; return body; }
export async function createProfile({ name, isKids = false, avatar }) { return request("/api/profiles", { method: "POST", body: JSON.stringify({ name, isKids, avatar: avatar || { style: "fun-emoji", seed: "tedflix-avatar-01" } }) }); }
export async function selectProfile(id) { const body = await request(`/api/profiles/${encodeURIComponent(id)}/select`, { method: "POST" }); _session.profile = body.selectedProfile || body.profile || _session.profiles.find(p => String(p.id) === String(id)) || null; store("tedflix:profileId", id); return body; }
export function setActiveProfile(profile) { _session.profile = profile; store("tedflix:profileId", profile?.id || ""); }
export function getProfileId() { return _session.profile?.id || read("tedflix:profileId") || ""; }
export async function checkProfileAccess(id) { return request(`/api/profiles/${encodeURIComponent(id)}/access`); }
export async function updateProfile(id, data) { return request(`/api/profiles/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }); }
export async function deleteProfile(id) { return request(`/api/profiles/${encodeURIComponent(id)}`, { method: "DELETE" }); }

export async function getFavorites(profileId = getProfileId()) { return request(`/api/profiles/${encodeURIComponent(profileId)}/favorites`); }
export async function toggleFavorite(profileId, item) { return request(`/api/profiles/${encodeURIComponent(profileId)}/favorites/toggle`, { method: "POST", body: JSON.stringify(item) }); }
export async function getHistory(profileId = getProfileId()) { return request(`/api/profiles/${encodeURIComponent(profileId)}/history`); }
export async function getProgress(profileId, contentId) { return request(`/api/profiles/${encodeURIComponent(profileId)}/progress?contentId=${encodeURIComponent(contentId)}`); }
export async function saveProgress(profileId, data) { return request(`/api/profiles/${encodeURIComponent(profileId)}/progress`, { method: "PUT", body: JSON.stringify(data) }); }
export async function deleteProgress(profileId, contentId) { return request(`/api/profiles/${encodeURIComponent(profileId)}/progress?contentId=${encodeURIComponent(contentId)}`, { method: "DELETE" }); }

export function getPrefs() { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"); } catch (_) { return {}; } }
export function setPrefs(partial) { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...getPrefs(), ...partial })); }
