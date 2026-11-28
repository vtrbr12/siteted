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
  const res = await fetch(key, { headers: { Accept: "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
  if (data?.success === false || data?.erro) {
    throw new Error(data?.message || data?.error || "Serviço indisponível.");
  }
  cache.set(key, { time: Date.now(), value: data });
  return data;
}

export const getPlutoHome = () => getJSON("/v1/home", 3 * 60 * 1000);
export const getPlutoCategories = () => getJSON("/v1/categories", 5 * 60 * 1000);
export const getPlutoCategory = (slug) =>
  getJSON(`/v1/categories/${encodeURIComponent(slug)}`, 3 * 60 * 1000);
export const getPlutoChannels = () => getJSON("/v1/channels", 3 * 60 * 1000);
export const getPlutoStream = (id) =>
  getJSON(`/v1/live/${encodeURIComponent(id)}`, 60 * 1000);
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
