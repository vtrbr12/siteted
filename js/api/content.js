/** TEDFLIX TV — catálogo e reprodução */
import { CONTENT_API } from "../config.js";
const BASE = CONTENT_API.replace(/\/$/, "");

async function request(path, timeout = 30000) {
  const url = path.startsWith("http") ? path : `${BASE}${path}`;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeout);
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: controller?.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.message || body?.error || `HTTP ${res.status}`);
    return body;
  } finally { clearTimeout(timer); }
}

export function imageUrl(value, size = "w780") {
  const s = String(value || "").trim();
  const absolute = s.startsWith("//") ? `https:${s}` : s;
  return absolute.replace(
    /(https?:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/)/i,
    `$1${size}$2`
  );
}
export function contentKey(raw = {}) {
  return String(raw.url || raw.link || raw.pageUrl || raw.page_url || raw.href || raw.playerUrl || raw.slug || raw.id || "").trim();
}
export function normalizeItem(raw = {}) {
  const title = String(raw.title || raw.titulo || raw.name || "Sem título").trim();
  const type = /serie|series|tv/i.test(String(raw.type || raw.tipo || raw.contentType || "")) ? "serie" : "filme";
  const link = contentKey(raw);
  return { ...raw, title, titulo: title, type, contentType: type, url: raw.url || link,
    link, pageUrl: raw.pageUrl || link, poster: imageUrl(raw.poster || raw.cover || raw.imagem || raw.capa || raw.thumb || raw.image),
    backdrop: imageUrl(raw.backdrop || raw.banner || raw.cover || raw.poster || raw.cover, "w1280"),
    year: raw.year || raw.ano || "", imdb: raw.imdb || raw.rating || "", overview: raw.overview || raw.synopsis || raw.sinopse || raw.description || "",
    genres: Array.isArray(raw.genres) ? raw.genres : (raw.genre ? [raw.genre] : []), source: raw.source || "" };
}
function list(body, depth = 0) {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object" || depth > 4) return [];
  for (const key of ["items", "results", "filmes", "series", "movies", "content", "records"]) {
    if (Array.isArray(body[key])) return body[key];
  }
  for (const key of ["data", "result", "payload", "response"]) {
    const nested = list(body[key], depth + 1);
    if (nested.length) return nested;
  }
  return [];
}

function pageMetadata(body, requestedPage, requestedLimit, itemCount) {
  const sources = [
    body?.pagination,
    body?.meta,
    body?.data?.pagination,
    body?.data?.meta,
    body?.data,
    body
  ].filter(value => value && typeof value === "object" && !Array.isArray(value));

  const numberFrom = keys => {
    for (const source of sources) {
      for (const key of keys) {
        const value = Number(source[key]);
        if (Number.isFinite(value) && value >= 0) return value;
      }
    }
    return 0;
  };
  const booleanFrom = keys => {
    for (const source of sources) {
      for (const key of keys) {
        if (typeof source[key] === "boolean") return source[key];
      }
    }
    return null;
  };

  const page = numberFrom(["page", "currentPage", "current_page"]) || requestedPage;
  const limit = numberFrom(["limit", "perPage", "per_page", "pageSize", "page_size"]) || requestedLimit;
  const total = numberFrom(["total", "totalItems", "total_items", "count"]);
  const totalPages = numberFrom(["totalPages", "total_pages", "lastPage", "last_page"]);
  const explicitHasMore = booleanFrom(["hasNext", "hasMore", "has_next", "has_more"]);
  const hasMore = explicitHasMore !== null
    ? explicitHasMore
    : totalPages > 0
      ? page < totalPages
      : total > 0
        ? page * limit < total
        : itemCount >= limit && itemCount > 0;

  return { page, limit, total, totalPages, hasMore };
}

function paginated(body, requestedPage, requestedLimit) {
  const items = list(body).map(normalizeItem);
  return { items, ...pageMetadata(body, requestedPage, requestedLimit, items.length) };
}

async function collection(path) { return list(await request(path)).map(normalizeItem); }

export const getCarrosel = () => collection("/carrosel");
export const getHomeFilmes = () => collection("/homefilmes");
export const getHomeSeries = () => collection("/homeseries");
export const getDestaques = () => collection("/destaques");
export const getFilmesNovos = () => collection("/filmes-novos");
export const getFilmes = async ({ page = 1, limit = 200 } = {}) =>
  paginated(await request(`/filmes?page=${page}&limit=${limit}`), page, limit);
export const getSeries = async ({ page = 1, limit = 200 } = {}) =>
  paginated(await request(`/series?page=${page}&limit=${limit}`), page, limit);
export const getCategoria = async (slug, { page = 1, limit = 200 } = {}) =>
  paginated(await request(`/${encodeURIComponent(slug)}?page=${page}&limit=${limit}`), page, limit);
export const search = async (term) => collection(`/searchq?q=${encodeURIComponent(term)}`);
export const detailPath = (item) => contentKey(item);

export async function getDetalhe(itemOrUrl) {
  const key = typeof itemOrUrl === "string" ? itemOrUrl : detailPath(itemOrUrl);
  const body = await request(`/detalhe/v1/${key}`, 30000);
  const d = body?.data || body?.item || body;
  const normalized = normalizeItem({ ...(typeof itemOrUrl === "object" ? itemOrUrl : {}), ...d });
  normalized.playerUrl = d?.playerUrl || itemOrUrl?.playerUrl || "";
  normalized.episodes = Array.isArray(d?.episodes) ? d.episodes : [];
  normalized.players = Array.isArray(d?.players) ? d.players : [];
  normalized.detailType = d?.type || normalized.type;
  return normalized;
}
export async function getPlayV2(itemOrUrl) {
  const key = typeof itemOrUrl === "string" ? itemOrUrl : detailPath(itemOrUrl);
  const body = await request(`/play/v2/${key}`, 60000);
  return { ...body, finalUrl: body?.finalUrl || body?.url || body?.directUrl || "" };
}
export async function getPlayV1(playerUrl) {
  const body = await request(`/play/v1/${playerUrl}`, 60000);
  return { ...body, finalUrl: body?.finalUrl || body?.url || body?.directUrl || body?.stream || "" };
}
