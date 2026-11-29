/**
 * Pluto TV API — pluto.tedflix.site
 * Mesmas rotas do app original.
 */
import { PLUTO_API } from "../config.js";

const BASE = String(PLUTO_API || "https://pluto.tedflix.site").replace(/\/$/, "");
const cache = new Map();

async function getJSON(path, ttl = 60_000) {
  const key = `${BASE}${path}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.time < ttl) return cached.value;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), 25_000);
  try {
    const res = await fetch(key, {
      headers: { Accept: "application/json" },
      signal: controller?.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
    if (data?.success === false || data?.erro) {
      throw new Error(data?.message || data?.error || "Serviço indisponível.");
    }
    cache.set(key, { time: Date.now(), value: data });
    return data;
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("A conexão com Pluto TV demorou demais. Tente novamente.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export const getPlutoHome = () => getJSON("/v1/home", 3 * 60 * 1000);
export const getPlutoCategories = () => getJSON("/v1/categories", 5 * 60 * 1000);
export const getPlutoCategory = (slug) =>
  getJSON(`/v1/categories/${encodeURIComponent(slug)}`, 3 * 60 * 1000);
export const getPlutoChannels = () => getJSON("/v1/channels", 3 * 60 * 1000);
export const getPlutoStream = (id) =>
  getJSON(`/v1/live/${encodeURIComponent(id)}`, 60 * 1000);

export function streamUrl(payload) {
  const candidates = [];
  const visit = (value, key = "", depth = 0) => {
    if (depth > 5 || value == null) return;
    if (typeof value === "string") {
      if (/^(https?:)?\/\//i.test(value) && (/\.m3u8?(?:[?#]|$)|\.mpd(?:[?#]|$)|\.mp4(?:[?#]|$)|stream/i.test(`${key} ${value}`) || /^(url|src|finalurl|hls|dash|stream)$/i.test(key))) {
        candidates.push({ key: key.toLowerCase(), url: value.startsWith("//") ? `https:${value}` : value });
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(entry => visit(entry, key, depth + 1));
      return;
    }
    if (typeof value === "object") {
      for (const [childKey, child] of Object.entries(value)) visit(child, childKey, depth + 1);
    }
  };
  visit(payload);
  return candidates.sort((a, b) => {
    const score = key => /hls|m3u8/.test(key) ? 0 : /dash|mpd/.test(key) ? 1 : /url|stream|src/.test(key) ? 2 : 3;
    return score(a.key) - score(b.key);
  })[0]?.url || "";
}

export const getPlutoVod = () => getJSON("/v1/vod", 5 * 60 * 1000);
export const getPlutoVodStream = (slug) =>
  getJSON(`/v1/vod/${encodeURIComponent(slug)}/stream`, 60 * 1000);

export function restanteTxt(agora) {
  if (!agora) return "Ao vivo";
  if (agora.restante_min != null) {
    const m = agora.restante_min;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const r = m % 60;
      return r ? `${h}h ${r}m restante` : `${h}h restante`;
    }
    return `${m}m restante`;
  }
  return agora.titulo || "Ao vivo";
}
