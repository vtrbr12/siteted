/** TEDFLIX Smart TV — Configuração */
export const APP_VERSION = "1.2.9";

export const CONTENT_API = "https://api.tedflix.site";
export const LOGIN_API = "https://login.tedflix.site";
export const PLUTO_API = "https://pluto.tedflix.site";

/** Fallback se login.tedflix.site redirecionar para o mesmo domínio */
export const AUTH_BASE = "https://login.tedflix.site";

export const CATEGORIAS = [
  { slug: "acao", label: "Ação" },
  { slug: "animacao", label: "Animação" },
  { slug: "aventura", label: "Aventura" },
  { slug: "comedia", label: "Comédia" },
  { slug: "crime", label: "Crime" },
  { slug: "documentario", label: "Documentário" },
  { slug: "drama", label: "Drama" },
  { slug: "familia", label: "Família" },
  { slug: "fantasia", label: "Fantasia" },
  { slug: "faroeste", label: "Faroeste" },
  { slug: "ficcao-cientifica", label: "Ficção científica" },
  { slug: "guerra", label: "Guerra" },
  { slug: "historia", label: "História" },
  { slug: "kids", label: "Kids" },
  { slug: "misterio", label: "Mistério" },
  { slug: "musica", label: "Música" },
  { slug: "nacionais", label: "Nacionais" },
  { slug: "policial", label: "Policial" },
  { slug: "reality", label: "Reality" },
  { slug: "romance", label: "Romance" },
  { slug: "suspense", label: "Suspense" },
  { slug: "terror", label: "Terror" },
];

export const AVATAR_SEEDS = Array.from({ length: 15 }, (_, i) =>
  `tedflix-avatar-${String(i + 1).padStart(2, "0")}`
);

export const AVATAR_STYLE = "fun-emoji";

export function avatarUrl(seed, size = 256) {
  return `https://api.dicebear.com/10.x/${AVATAR_STYLE}/png?seed=${encodeURIComponent(seed)}&size=${size}`;
}

export const KEYS = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
  ENTER: 13, BACK: 10009, // Tizen BACK
  PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252,
  STOP: 413, FF: 417, REW: 412,
  RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
};
