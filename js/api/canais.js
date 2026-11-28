/**
 * Rei dos Canais — https://api.reidoscanais.im
 * Documentação: https://reidoscanais.im/api
 */
const BASE = "https://api.reidoscanais.im";
const cache = new Map();

async function getJSON(path, ttl = 120_000) {
  const key = `${BASE}${path}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.time < ttl) return cached.value;
  const res = await fetch(key, { headers: { Accept: "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
  }
  cache.set(key, { time: Date.now(), value: data });
  return data;
}

/** Categorias de canais */
export async function getCategories() {
  const body = await getJSON("/channels/categories", 10 * 60 * 1000);
  return Array.isArray(body?.data) ? body.data : [];
}

/** Lista canais (opcionalmente por categoria) */
export async function getChannels(category = null) {
  const q = category ? `?category=${encodeURIComponent(category)}` : "";
  const body = await getJSON(`/channels${q}`, 3 * 60 * 1000);
  return Array.isArray(body?.data) ? body.data : [];
}

/** Detalhe de um canal */
export async function getChannel(id) {
  const body = await getJSON(`/channels/${encodeURIComponent(id)}`, 60 * 1000);
  return body?.data || body;
}

/**
 * Normaliza embeds: lista de { provider, quality, embed_url }
 */
export function embedsOf(channel) {
  const list = Array.isArray(channel?.embeds) ? channel.embeds : [];
  return list
    .filter((e) => e && (e.embed_url || e.url))
    .map((e) => ({
      provider: e.provider || e.name || "Servidor",
      quality: e.quality || "HD",
      embed_url: e.embed_url || e.url,
    }));
}

export function epgCurrent(channel) {
  return channel?.epg?.current || null;
}
