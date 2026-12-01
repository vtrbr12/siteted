import { KEYS, CATEGORIAS, avatarUrl, AVATAR_SEEDS, AVATAR_STYLE } from "./config.js";
import * as Auth from "./api/auth.js";
import * as Content from "./api/content.js";
import * as Pluto from "./api/pluto.js";
import * as Canais from "./api/canais.js";
import * as Focus from "./utils/focus.js";
import * as Player from "./utils/player.js";

const $ = id => document.getElementById(id);

const state = {
  page: "home",
  previousPage: "home",
  history: [],
  favorites: [],
  account: null,
  subscription: null,
  lastContentFocus: null,
  carouselTimer: null,
  carousel: [],
  carouselIndex: 0,
  search: "",
  searchResults: [],
  catalog: {
    filmes: { page: 0, apiPage: 0, items: [], total: 0, loading: false, hasMore: true },
    series: { page: 0, apiPage: 0, items: [], total: 0, loading: false, hasMore: true }
  }
};

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;"
}[c]));

/* =========================================
   UTILITÁRIOS DE TELA / NAVEGAÇÃO
   ========================================= */
function showScreen(id) {
  document.querySelectorAll(".screen").forEach(x => x.classList.remove("active"));
  $(id)?.classList.add("active");
}

function toast(msg, ms = 3000) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove("show"), ms);
}

function loader() {
  return '<div class="loading-overlay"><div class="spinner"></div></div>';
}

function img(url) {
  return Content.imageUrl(url);
}

function extractList(v) {
  return Array.isArray(v)
    ? v
    : (v?.data || v?.items || v?.results || v?.favorites || v?.history || v?.profiles || v?.favoritos || []);
}

function contentId(item) {
  return String(
    item?.contentId || item?.url || item?.link || item?.pageUrl || item?.id || item?.slug || ""
  ).trim();
}

function contentType(item) {
  return item?.type === "serie" || item?.contentType === "series" ? "series" : "movie";
}

function normalizeRecord(item = {}) {
  return {
    ...item,
    url: item.url || item.contentId || item.slug,
    poster: item.poster || item.thumb || item.imagem || item.cover,
    type: item.type || (item.contentType === "series" ? "serie" : "filme")
  };
}

async function hydrateHistory(rows, profileId) {
  return Promise.all(rows.map(async row => {
    try {
      const r = await Auth.getProgress(profileId, contentId(row));
      return normalizeRecord({ ...row, ...(r?.progress || r?.data || {}) });
    } catch (_) {
      return normalizeRecord(row);
    }
  }));
}

/* =========================================
   LOADER GLOBAL (substitui o vídeo de transição)
   Cobre a tela toda e bloqueia cliques/teclas até a ação terminar.
   ========================================= */
let busyCount = 0;

function busyEl() {
  let el = $("busy-overlay");
  if (!el) {
    el = document.createElement("div");
    el.id = "busy-overlay";
    el.className = "busy-overlay";
    el.innerHTML = '<div class="spinner"></div>';
    document.body.appendChild(el);
  }
  return el;
}

function showBusy() {
  busyCount++;
  busyEl().classList.add("show");
}

function hideBusy() {
  busyCount = Math.max(0, busyCount - 1);
  if (!busyCount) busyEl().classList.remove("show");
}

async function withBusy(fn) {
  showBusy();
  try {
    return await fn();
  } finally {
    hideBusy();
  }
}

// Mantém o nome antigo: onde chamava runTransition agora mostra só o loader.
function runTransition(next) {
  return withBusy(next);
}

function setNav(page) {
  document.querySelectorAll(".nav-item").forEach(b =>
    b.classList.toggle("active", b.dataset.page === page)
  );
}

function focusFirst(root) {
  setTimeout(() => Focus.focusFirst(root), 80);
}

function focusHomeCard(root) {
  setTimeout(() => {
    const target = root.querySelector("#home-continue .card, #home-favorites .card, #home-filmes .card, #hero-play");
    if (target) Focus.focusElement(target);
  }, 80);
}

/* =========================================
   AUTENTICAÇÃO
   ========================================= */
function showAuthForm(which) {
  ["login", "register", "forgot"].forEach(x =>
    $(`auth-form-${x}`)?.classList.toggle("hidden", x !== which)
  );
  $("auth-title").textContent = {
    login: "Entrar",
    register: "Criar conta",
    forgot: "Recuperar senha"
  }[which];
  $("auth-error").textContent = "";
  $("auth-success").textContent = "";
  focusFirst($("screen-auth"));
}

function authError(msg) {
  $("auth-error").textContent = msg;
  $("auth-success").textContent = "";
}

async function login() {
  const email = $("login-email").value.trim();
  const password = $("login-password").value;
  if (!email || !password) return authError("Preencha e-mail e senha.");
  try {
    await withBusy(async () => {
      const r = await Auth.login(email, password);
      await goProfiles(r.profiles);
    });
  } catch (e) {
    authError(e.message || "Falha no login.");
  }
}

async function register() {
  const name = $("reg-name").value.trim();
  const email = $("reg-email").value.trim();
  const password = $("reg-password").value;
  const password2 = $("reg-password2").value;
  if (!name || !email) return authError("Preencha nome e e-mail.");
  if (password.length < 6) return authError("A senha deve ter pelo menos 6 caracteres.");
  if (password !== password2) return authError("As senhas não conferem.");
  try {
    await withBusy(async () => {
      const r = await Auth.register({ name, email, password });
      await goProfiles(r.profiles);
    });
  } catch (e) {
    authError(e.message || "Falha no cadastro.");
  }
}

async function forgot() {
  await withBusy(async () => {
    try {
      await Auth.forgotPassword($("forgot-email").value.trim());
    } catch (_) { /* ignora */ }
  });
  $("auth-success").textContent = "Se o e-mail estiver cadastrado, você receberá instruções.";
}

/* =========================================
   PERFIS
   ========================================= */
async function goProfiles(initial) {
  showScreen("screen-profiles");
  const g = $("profiles-grid");
  g.innerHTML = loader();
  try {
    const r = initial?.length ? { profiles: initial } : await Auth.listProfiles();
    const list = extractList(r);
    g.innerHTML = "";
    list.forEach(p => {
      const b = document.createElement("button");
      b.className = "profile-card";
      b.dataset.focusable = "";
      b.innerHTML = `
        <img class="profile-avatar"
             src="${esc(p.avatar?.url || avatarUrl(p.avatar?.seed || p.avatarSeed || "tedflix-avatar-01"))}"
             onerror="this.src='${esc(avatarUrl(p.avatar?.seed || p.avatarSeed || "tedflix-avatar-01"))}'">
        <span class="profile-name">${esc(p.name || "Perfil")}</span>`;
      b.onclick = () => selectProfile(p);
      g.appendChild(b);
    });
    if (!list.length) g.innerHTML = '<p class="empty-state">Nenhum perfil criado.</p>';
    focusFirst($("screen-profiles"));
  } catch (e) {
    g.innerHTML = `<p class="empty-state">${esc(e.message)}</p>`;
  }
}

async function selectProfile(p) {
  try {
    await withBusy(async () => {
      const selected = await Auth.selectProfile(p.id);
      Auth.setActiveProfile(selected.selectedProfile || p);
      const [fav, hist, sub] = await Promise.all([
        Auth.getFavorites(p.id).catch(() => []),
        Auth.getHistory(p.id).catch(() => []),
        Auth.getSubscription().catch(() => null)
      ]);
      state.favorites = extractList(fav).map(normalizeRecord);
      state.history = await hydrateHistory(extractList(hist), p.id);

      const session = Auth.getSession() || {};
      state.account = session.user;
      state.subscription = sub?.subscription || sub || session.subscription;

      openMain();
    });
  } catch (e) {
    toast(e.message || "Não foi possível selecionar o perfil");
  }
}

function openMain() {
  showScreen("screen-main");
  navigate("home");
}

/* =========================================
   NAVEGAÇÃO ENTRE PÁGINAS
   ========================================= */
function navigate(page) {
  clearInterval(state.carouselTimer);
  $("screen-main")?.classList.remove("detail-mode"); // volta o menu lateral
  state.previousPage = state.page;
  state.page = page;
  setNav(page);
  const main = $("main-content");
  main.innerHTML = loader();
  if (page === "home") renderHome(main);
  else if (page === "buscar") renderSearch(main);
  else if (page === "filmes") renderCatalog(main, "filmes");
  else if (page === "series") renderCatalog(main, "series");
  else if (page === "categorias") renderCategorias(main);
  else if (page === "favoritos") renderFavorites(main);
  else if (page === "pluto") renderPluto(main);
  else if (page === "canais") renderCanais(main);
  else if (page === "config") renderConfig(main);
}

/* =========================================
   HELPERS DE LISTAS / CARDS
   ========================================= */
function section(title, id) {
  const s = document.createElement("section");
  s.className = "row-section";
  s.innerHTML = `<h2 class="row-title">${esc(title)}</h2><div id="${id}" class="row-scroll"></div>`;
  return s;
}

function makeCard(item, click) {
  const b = document.createElement("button");
  b.className = "card";
  b.dataset.focusable = "";
  const id = contentId(item);
  const fav = state.favorites.some(x => contentId(x) === id);
  const hist = state.history.find(x => contentId(x) === id);
  const pct = hist?.durationSeconds
    ? Math.min(100, Math.round(Number(hist.positionSeconds || 0) / Number(hist.durationSeconds) * 100))
    : 0;

  b.innerHTML = `
    <img class="card-poster" src="${esc(img(item.poster || item.cover || item.thumb))}" onerror="this.style.opacity=.15">
    ${pct ? `<div class="progress-track"><span style="width:${pct}%"></span></div>` : ""}
    <div class="card-info">
      <div class="card-title">${esc(item.title || item.titulo || "Sem título")}</div>
      <div class="card-meta">
        ${fav ? "♥ " : ""}${esc(item.year || item.type || item.contentType || "")}
        ${item.imdb ? ` · ★ ${esc(item.imdb)}` : ""}
        ${pct ? ` · ${pct}%` : ""}
      </div>
    </div>`;
  b.onclick = () => click(item);
  return b;
}

function fillRow(id, items) {
  const r = $(id);
  if (!r) return;
  items.forEach(x => r.appendChild(makeCard(x, openDetail)));
}

/* bindAutoLoad: registra listeners uma vez por grid
   e sempre usa a versão mais recente do loadNext (evita acúmulo). */
function bindAutoLoad(grid, loadNext) {
  if (!grid) return;

  grid._autoLoadNext = loadNext;

  if (grid._autoLoadBound) return;
  grid._autoLoadBound = true;

  const checkLastRow = event => {
    const card = event.target.closest?.(".card");
    if (!card || !grid.contains(card)) return;

    const cards = Array.from(grid.querySelectorAll(".card"));
    if (!cards.length) return;

    const cardTop = card.getBoundingClientRect().top;
    const lastRowTop = Math.max(...cards.map(item => item.getBoundingClientRect().top));
    if (cardTop >= lastRowTop - Math.max(6, card.getBoundingClientRect().height * 0.15)) {
      grid._autoLoadNext?.();
    }
  };

  grid.addEventListener("focusin", checkLastRow);
}

/* =========================================
   FAVORITOS
   ========================================= */
async function renderFavorites(main) {
  const p = document.createElement("div");
  p.className = "page";
  p.innerHTML = `
    <div class="page-heading">
      <div><h1>Meus favoritos</h1><p>Filmes, séries e episódios salvos no seu perfil</p></div>
      <button id="favorites-refresh" class="btn btn-secondary" data-focusable>Atualizar</button>
    </div>
    <div id="favorites-grid" class="grid-cards">${loader()}</div>`;
  main.innerHTML = "";
  main.appendChild(p);
  try {
    const r = await Auth.getFavorites();
    const items = extractList(r).map(normalizeRecord);
    state.favorites = items;
    const g = $("favorites-grid");
    g.innerHTML = "";
    if (!items.length) {
      g.innerHTML = '<div class="favorites-empty">Você ainda não adicionou favoritos.</div>';
    } else {
      items.forEach(x => g.appendChild(makeCard(x, openDetail)));
    }
    $("favorites-refresh").onclick = () => renderFavorites(main);
    focusFirst(p);
  } catch (e) {
    $("favorites-grid").innerHTML = `<div class="empty-state">${esc(e.message || "Não foi possível carregar favoritos")}</div>`;
    focusFirst(p);
  }
}

/* =========================================
   HOME (HERO + CARROSSÉIS)
   ========================================= */
async function renderHome(main) {
  const page = document.createElement("div");
  page.className = "page";
  page.innerHTML = `
    <section id="hero" class="hero" tabindex="0" data-focusable>
      <div id="hero-bg" class="hero-bg"></div>
      <div id="hero-bg2" class="hero-bg"></div>
      <div class="hero-shade"></div>
      <div class="hero-content">
        <span id="hero-kicker" class="hero-kicker">TEDFLIX ORIGINAL</span>
        <h1 id="hero-title" class="hero-title">Carregando…</h1>
        <p id="hero-desc" class="hero-desc"></p>
        <button id="hero-play" class="btn btn-primary hero-play" data-focusable>▶ Assistir agora</button>
      </div>
      <div id="hero-dots" class="hero-dots"></div>
      <div id="hero-thumbs" class="hero-thumbs" aria-label="Selecionar destaque"></div>
    </section>
    <div id="home-rows"></div>`;
  main.innerHTML = "";
  main.appendChild(page);

  const rows = $("home-rows");
  if (state.history.length) rows.appendChild(section("Continuar assistindo", "home-continue"));
  if (state.favorites.length) rows.appendChild(section("Meus favoritos", "home-favorites"));
  ["Filmes", "Séries", "Lançamentos", "Novos filmes"].forEach((t, i) =>
    rows.appendChild(section(t, ["home-filmes", "home-series", "home-destaques", "home-novos"][i]))
  );

  fillRow("home-continue", state.history);
  fillRow("home-favorites", state.favorites);

  try {
    const [car, filmes, series, dest, novos] = await Promise.all([
      Content.getCarrosel(),
      Content.getHomeFilmes(),
      Content.getHomeSeries(),
      Content.getDestaques(),
      Content.getFilmesNovos()
    ]);
    state.carousel = car;
    state.carouselIndex = 0;
    renderHero();
    fillRow("home-filmes", filmes);
    fillRow("home-series", series);
    fillRow("home-destaques", dest);
    fillRow("home-novos", novos);
    focusHomeCard(page);
  } catch (e) {
    $("hero-title").textContent = "TEDFLIX";
    $("hero-desc").textContent = "Não foi possível carregar o catálogo agora.";
    focusHomeCard(page);
  }
}

/* Crossfade entre duas camadas de fundo; a nova começa ampliada e se afasta (zoom out) */
let heroSwapToken = 0;
function swapHeroBg(cssUrl) {
  const layers = [$("hero-bg"), $("hero-bg2")];
  if (!layers[0] || !layers[1]) return;
  const token = ++heroSwapToken;
  const urlOnly = cssUrl.slice(5, -2);
  let portrait = false;
  const apply = () => {
    if (token !== heroSwapToken) return; // chegou outra troca na frente
    const cur = layers.find(l => l.classList.contains("ativo"));
    const next = layers.find(l => l !== cur) || layers[0];
    clearTimeout(next._t);
    next.classList.remove("ativo", "saindo");
    next.classList.toggle("poster", portrait); // imagem vertical: mostra inteira, sem cortar
    next.style.backgroundImage = cssUrl;
    void next.offsetWidth; // reinicia o zoom da camada que vai entrar
    next.classList.add("ativo");
    if (cur) {
      cur.classList.remove("ativo");
      cur.classList.add("saindo");
      clearTimeout(cur._t);
      cur._t = setTimeout(() => cur.classList.remove("saindo"), 800);
    }
  };
  // pré-carrega a imagem para o fade não mostrar um fundo vazio
  const pre = new Image();
  pre.onload = () => {
    // Backdrop de verdade é horizontal (16:9). Se vier vertical (pôster), não usa cover.
    portrait = pre.naturalHeight > pre.naturalWidth;
    apply();
  };
  pre.onerror = apply;
  pre.src = urlOnly;
}

function renderHero() {
  const x = state.carousel[state.carouselIndex];
  if (!x) return;
  const hero = $("hero");

  swapHeroBg(`url("${esc(img(x.backdrop || x.banner || x.poster))}")`);

  $("hero-kicker").textContent = `${x.type === "serie" ? "SÉRIE" : "FILME"}${x.year ? ` · ${x.year}` : ""}`;
  $("hero-title").textContent = x.title || "TEDFLIX";
  $("hero-desc").textContent = x.overview || "Escolha um título para assistir.";
  $("hero-play").onclick = () => openDetail(x);

  const dots = $("hero-dots");
  dots.innerHTML = state.carousel
    .map((_, i) => `<span class="hero-dot ${i === state.carouselIndex ? "active" : ""}"></span>`)
    .join("");

  const thumbs = $("hero-thumbs");
  const thumbItems = state.carousel.slice(0, 10);
  let thumbButtons = Array.from(thumbs.querySelectorAll(".hero-thumb"));
  const focusedThumb = thumbs.contains(Focus.getCurrent()) ? thumbButtons.indexOf(Focus.getCurrent()) : -1;

  if (thumbButtons.length !== thumbItems.length) {
    thumbs.innerHTML = "";
    thumbButtons = thumbItems.map(() => {
      const button = document.createElement("button");
      button.className = "hero-thumb";
      button.dataset.focusable = "";
      button.innerHTML = '<img alt="">';
      thumbs.appendChild(button);
      return button;
    });
  }

  thumbItems.forEach((item, i) => {
    const button = thumbButtons[i];
    const poster = img(item.poster || item.cover || item.backdrop);
    button.classList.toggle("active", i === state.carouselIndex);
    button.setAttribute("aria-label", `Selecionar ${item.title || "destaque"}`);
    const image = button.querySelector("img");
    if (image.getAttribute("src") !== poster) image.src = poster;
    button.onclick = () => {
      state.carouselIndex = i;
      renderHero();
      Focus.focusElement(document.querySelectorAll("#hero-thumbs .hero-thumb")[i]);
    };
  });

  if (focusedThumb >= 0 && thumbButtons[focusedThumb]) {
    Focus.focusElement(thumbButtons[focusedThumb], false);
  }

  hero.onclick = event => {
    if (event.target.closest("button")) return;
    openDetail(x);
  };
  startCarousel();
}

function startCarousel() {
  clearInterval(state.carouselTimer);
  if (state.carousel.length < 2) return;
  state.carouselTimer = setInterval(() => {
    if ($("hero")?.contains(Focus.getCurrent())) return;
    state.carouselIndex = (state.carouselIndex + 1) % state.carousel.length;
    renderHero();
  }, 6000);
}

/* =========================================
   CATÁLOGO (FILMES / SÉRIES)
   ========================================= */
function renderCatalog(main, type, { items = state.catalog[type].items, append = false } = {}) {
  const c = state.catalog[type];
  const page = document.createElement("div");
  page.className = `page catalog-page catalog-${type}`;
  page.innerHTML = `
    <div class="page-heading">
      <div>
        <span class="page-eyebrow">CATÁLOGO TEDFLIX</span>
        <h1>${type === "filmes" ? "Filmes" : "Séries"}</h1>
        <p id="catalog-count">${c.total ? `${c.total} títulos` : "Catálogo completo"}</p>
      </div>
    </div>
    ${type === "series"
      ? '<div class="catalog-toolbar"><span>Explore por título</span><span class="catalog-note">Episódios organizados dentro de cada série</span></div>'
      : ""}
    <div id="catalog-grid" class="grid-cards">${append ? "" : loader()}</div>
    <div id="catalog-loader"></div>`;
  main.innerHTML = "";
  main.appendChild(page);

  const grid = $("catalog-grid");
  if (append) {
    [...new Map(items.map(x => [contentId(x), x])).values()]
      .forEach(x => grid.appendChild(makeCard(x, openDetail)));
    return;
  }
  loadCatalogPage(type, 1, page).then(() => focusFirst(page));
}

async function loadCatalogPage(type, pageNo, root) {
  const c = state.catalog[type];

  if (c.loading) return;
  if (pageNo > 1 && !c.hasMore) return;

  c.loading = true;

  if (pageNo === 1) {
    c.items = [];
    c.page = 0;
    c.apiPage = 0;
    c.total = 0;
    c.hasMore = true;
  }

  const grid = root.querySelector("#catalog-grid");
  const target = root.querySelector("#catalog-loader");

  if (pageNo === 1) grid.innerHTML = "";
  if (pageNo > 1 && target) target.innerHTML = loader();

  try {
    const added = [];
    while (added.length < 200 && c.hasMore) {
      const requestedPage = c.apiPage + 1;
      const r = type === "filmes"
        ? await Content.getFilmes({ page: requestedPage, limit: 200 })
        : await Content.getSeries({ page: requestedPage, limit: 200 });
      const received = Array.isArray(r.items) ? r.items : [];
      const existing = new Set(c.items.map(contentId).filter(Boolean));
      const unique = [];

      for (const item of received) {
        const key = contentId(item);
        if (key && existing.has(key)) continue;
        if (key) existing.add(key);
        unique.push(item);
        if (added.length + unique.length >= 200) break;
      }

      c.apiPage = Number(r.page) || requestedPage;
      c.total = Number(r.total) || c.total;
      c.page = pageNo;
      c.items.push(...unique);
      added.push(...unique);
      unique.forEach(item => grid.appendChild(makeCard(item, openDetail)));

      c.hasMore = Boolean(r.hasMore);
      if (!received.length || (c.total > 0 && c.items.length >= c.total)) c.hasMore = false;
    }

    const count = root.querySelector("#catalog-count");
    if (count) {
      count.textContent = c.total
        ? `${c.items.length} de ${c.total} títulos`
        : `${c.items.length} títulos carregados`;
    }

    if (!c.items.length) {
      grid.innerHTML = '<div class="empty-state">Nenhum título encontrado.</div>';
    }
    if (target) target.innerHTML = "";

    if (c.hasMore) {
      bindAutoLoad(grid, () => loadCatalogPage(type, c.page + 1, root));
    }

    Focus.refreshFocusables();

  } catch (e) {
    if (!c.items.length) {
      grid.innerHTML =
        `<div class="empty-state">${esc(e.message || "Falha ao carregar catálogo")}</div>`;
    } else {
      toast("Não foi possível carregar os próximos títulos");
    }
  } finally {
    if (target) target.innerHTML = "";
    c.loading = false;
  }
}


/* =========================================
   CATEGORIAS
   ========================================= */
function renderCategorias(main) {
  const p = document.createElement("div");
  p.className = "page";
  p.innerHTML = `
    <div class="page-heading">
      <div><h1>Categorias ›</h1><p>Escolha um gênero</p></div>
    </div>
    <div id="category-grid" class="category-grid"></div>`;
  main.innerHTML = "";
  main.appendChild(p);

  const icons = ["🎬", "✦", "☠", "☁", "♥", "▣", "🚀", "♢", "♛", "♞", "◉", "✣", "◈", "♟", "◌", "♫", "▦", "⚽", "◆", "◒", "♢", "☄", "♨"];
  CATEGORIAS.forEach((cat, i) => {
    const b = document.createElement("button");
    b.className = "category-tile";
    b.dataset.focusable = "";
    b.innerHTML = `<span class="cat-icon">${icons[i % icons.length]}</span><span>${esc(cat.label)}</span>`;
    b.onclick = () => openCategory(cat);
    $("category-grid").appendChild(b);
  });
  focusFirst(p);
}

async function openCategory(cat) {
  state.previousPage = "categorias";

  const main = $("main-content");

  main.innerHTML = `
    <div class="page">
      <div class="page-heading">
        <div>
          <h1>${esc(cat.label)}</h1>
          <p id="category-count">Carregando títulos...</p>
        </div>
        <button id="category-back" class="btn btn-ghost" data-focusable>
          ← Voltar
        </button>
      </div>

      <div id="category-grid-results" class="grid-cards">
        ${loader()}
      </div>

      <div id="category-loader"></div>
    </div>
  `;

  const root = main.firstElementChild;
  const grid = $("category-grid-results");

  const pager = {
    page: 0,
    apiPage: 0,
    items: [],
    total: 0,
    loading: false,
    hasMore: true
  };

  $("category-back").onclick = () => navigate("categorias");

  async function loadNextCategoryPage() {
    if (pager.loading || !pager.hasMore) return;

    pager.loading = true;

    const batchPage = pager.page + 1;
    const target = root.querySelector("#category-loader");

    if (batchPage > 1 && target) target.innerHTML = loader();

    try {
      if (batchPage === 1) grid.innerHTML = "";
      while (pager.items.length < batchPage * 200 && pager.hasMore) {
        const requestedPage = pager.apiPage + 1;
        const r = await Content.getCategoria(cat.slug, { page: requestedPage, limit: 200 });
        const received = Array.isArray(r.items) ? r.items : [];
        const existing = new Set(pager.items.map(contentId).filter(Boolean));
        const unique = [];

        for (const item of received) {
          const key = contentId(item);
          if (key && existing.has(key)) continue;
          if (key) existing.add(key);
          unique.push(item);
          if (pager.items.length + unique.length >= batchPage * 200) break;
        }

        pager.apiPage = Number(r.page) || requestedPage;
        pager.total = Number(r.total) || pager.total;
        pager.page = batchPage;
        pager.items.push(...unique);
        unique.forEach(item => grid.appendChild(makeCard(item, openDetail)));

        pager.hasMore = Boolean(r.hasMore);
        if (!received.length || (pager.total > 0 && pager.items.length >= pager.total)) {
          pager.hasMore = false;
        }
      }

      const count = root.querySelector("#category-count");
      if (count) {
        count.textContent = pager.total
          ? `${pager.items.length} de ${pager.total} títulos`
          : `${pager.items.length} títulos carregados`;
      }

      if (!pager.items.length) grid.innerHTML = '<div class="empty-state">Nenhum título encontrado.</div>';
      if (target) target.innerHTML = "";

      if (pager.hasMore) bindAutoLoad(grid, loadNextCategoryPage);

      Focus.refreshFocusables();

      if (batchPage === 1) focusFirst(grid);

    } catch (e) {
      if (!pager.items.length) {
        grid.innerHTML =
          `<div class="empty-state">${esc(e.message || "Falha ao carregar categoria")}</div>`;
      } else {
        toast("Não foi possível carregar mais títulos");
      }
    } finally {
      if (target) target.innerHTML = "";
      pager.loading = false;
    }
  }

  await loadNextCategoryPage();
}

/* =========================================
   BUSCA
   ========================================= */
// Limpa histórico de pesquisa antigo salvo na TV (recurso removido)
try { localStorage.removeItem("tedflix:search-history"); } catch (_) {}

function renderSearch(main) {
  const p = document.createElement("div");
  p.className = "page";
  p.innerHTML = `
    <div class="search-panel">
      <div id="search-display" class="search-display"><span>⌕</span><strong></strong></div>
      <div id="keyboard" class="keyboard"></div>
    </div>
    <div class="search-results">
      <h2 class="row-title">Resultados</h2>
      <div id="search-grid" class="grid-cards"></div>
    </div>`;
  main.innerHTML = "";
  main.appendChild(p);

  const keys = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
  keys.push("⌫", "LIMPAR", "PESQUISAR");
  keys.forEach(k => {
    const b = document.createElement("button");
    b.className = "key";
    b.dataset.focusable = "";
    b.textContent = k;
    b.onclick = () => {
      if (k === "⌫") state.search = state.search.slice(0, -1);
      else if (k === "LIMPAR") state.search = "";
      else if (k === "PESQUISAR") doSearch();
      else state.search += k;
      updateSearchDisplay();
    };
    $("keyboard").appendChild(b);
  });
  updateSearchDisplay();
  focusFirst(p);
}

function updateSearchDisplay() {
  $("search-display")?.querySelector("strong") &&
    ($("search-display").querySelector("strong").textContent = state.search || "Digite ou selecione uma letra");
}

async function doSearch() {
  const term = state.search.trim();
  if (term.length < 2) return toast("Digite pelo menos 2 letras");
  $("search-grid").innerHTML = loader();
  try {
    const items = await Content.search(term);
    $("search-grid").innerHTML = "";
    if (!items.length) {
      $("search-grid").innerHTML = '<div class="empty-state">Nenhum título encontrado.</div>';
    }
    items.forEach(x => $("search-grid").appendChild(makeCard(x, openDetail)));
    focusFirst($("search-grid"));
  } catch (e) {
    $("search-grid").innerHTML = `<div class="empty-state">${esc(e.message)}</div>`;
  }
}

/* =========================================
   FAVORITOS — TOGGLE
   ========================================= */
async function toggleFavoriteFor(item, button) {
  const profile = Auth.getActiveProfile();
  if (!profile?.id) return toast("Selecione um perfil primeiro");
  const id = contentId(item);
  if (!id) return toast("Conteúdo sem identificador");
  showBusy();
  try {
    const r = await Auth.toggleFavorite(profile.id, {
      contentId: id,
      title: item.title || item.titulo || "Sem título",
      thumb: item.poster || item.thumb || item.imagem || "",
      contentType: contentType(item)
    });
    const on = Boolean(r.favorited ?? r.favorito);
    if (on) {
      state.favorites = [...state.favorites.filter(x => contentId(x) !== id), normalizeRecord(item)];
    } else {
      state.favorites = state.favorites.filter(x => contentId(x) !== id);
    }
    button.textContent = on ? "♥ Remover dos favoritos" : "♡ Adicionar aos favoritos";
    button.classList.toggle("is-favorite", on);
    toast(on ? "Adicionado aos favoritos" : "Removido dos favoritos");
  } catch (e) {
    toast(e.message || "Não foi possível atualizar favorito");
  } finally {
    hideBusy();
  }
}

/* =========================================
   DETALHE (FILME / SÉRIE + EPISÓDIOS)
   ========================================= */
async function openDetail(item) {
  const main = $("main-content");
  clearInterval(state.carouselTimer);
  state.previousPage = state.page;
  $("screen-main")?.classList.add("detail-mode"); // tela exclusiva: sem menu lateral
  main.innerHTML = loader();
  let d = item;
  try {
    d = { ...item, ...await Content.getDetalhe(item) };
  } catch (e) {
    toast("Detalhes indisponíveis; usando informações do catálogo.", 2200);
  }
  const id = contentId(d);
  const isFav = state.favorites.some(x => contentId(x) === id);

  const genresHtml = (Array.isArray(d.genres) ? d.genres : [])
    .map(g => `<span>${esc(g)}</span>`)
    .join("");

  const p = document.createElement("div");
  p.className = "page";
  p.innerHTML = `
    <div class="detail-hero" style="background-image:url('${esc(img(d.backdrop || d.poster))}')"></div>
    <div class="detail-body">
      <div class="detail-poster">
        <img src="${esc(img(d.poster))}" onerror="this.style.opacity=.2">
      </div>
      <div class="detail-info">
        <span class="hero-kicker">TEDFLIX</span>
        <h1>${esc(d.title || d.titulo || "Sem título")}</h1>
        <div class="detail-meta">
          ${d.year ? `<span>${esc(d.year)}</span>` : ""}
          <span>${d.type === "serie" || d.detailType === "serie" || d.detailType === "series" ? "Série" : "Filme"}</span>
          ${d.imdb ? `<span>★ ${esc(d.imdb)}</span>` : ""}
          ${genresHtml}
        </div>
        <p class="detail-sinopse">${esc(d.overview || d.synopsis || "Sinopse indisponível.")}</p>
        <div class="detail-actions">
          <button id="detail-play" class="btn btn-primary" data-focusable>▶ Assistir</button>
          <button id="detail-favorite" class="btn btn-secondary favorite-toggle ${isFav ? "is-favorite" : ""}" data-focusable>
            ${isFav ? "♥ Remover dos favoritos" : "♡ Adicionar aos favoritos"}
          </button>
          <button id="detail-back" class="btn btn-ghost" data-focusable>← Voltar</button>
        </div>
        <p class="detail-favorite-note">Seu favorito fica salvo neste perfil e aparece em Meus favoritos.</p>
      </div>
    </div>
    <div id="episode-area"></div>`;
  main.innerHTML = "";
  main.appendChild(p);

  $("detail-back").onclick = () => navigate(state.previousPage || "home");
  $("detail-play").onclick = () => playItem(d);
  $("detail-favorite").onclick = () => toggleFavoriteFor(d, $("detail-favorite"));

  if (Array.isArray(d.episodes) && d.episodes.length) {
    const area = $("episode-area");
    const by = new Map();
    d.episodes.forEach((ep, index) => {
      const season = String(ep.season ?? ep.seasonNumber ?? 1);
      const episode = String(ep.episode ?? ep.episodeNumber ?? index + 1);
      const key = `${season}:${episode}:${ep.url || ep.playerUrl || ep.id || ""}`;
      if (!by.has(season)) by.set(season, []);
      if (!by.get(season).some(x => x.key === key)) {
        by.get(season).push({ ep, season, episode, key });
      }
    });
    const seasons = [...by.keys()].sort((a, b) => Number(a) - Number(b));
    area.className = "episode-section";
    area.innerHTML = `
      <div class="episode-heading">
        <div><span class="page-eyebrow">GUIA DE EPISÓDIOS</span><h2>Temporadas e episódios</h2></div>
        <label class="season-filter">Temporada
          <select id="season-filter" data-focusable>
            ${seasons.map((season, i) => `<option value="${esc(season)}">${esc(season)}</option>`).join("")}
          </select>
        </label>
      </div>
      <div id="episode-list"></div>`;

    const renderEpisodes = season => {
      const list = $("episode-list");
      list.innerHTML = "";
      (by.get(String(season)) || [])
        .sort((a, b) => Number(a.episode) - Number(b.episode))
        .forEach(({ ep, episode }) => {
          const episodeItem = {
            ...d,
            contentId: ep.url || ep.playerUrl || ep.id,
            playerUrl: ep.url || ep.playerUrl,
            title: `${d.title} · T${season} E${episode}`,
            type: "serie"
          };
          const b = document.createElement("button");
          b.className = "episode";
          b.dataset.focusable = "";
          b.innerHTML = `
            <span class="episode-number">E${esc(episode)}</span>
            <span class="episode-name">Episódio ${esc(episode)}</span>
            <span class="episode-action">▶</span>`;
          b.onclick = () => playItem(episodeItem);
          list.appendChild(b);
        });
      focusFirst(list);
    };
    $("season-filter").onchange = e => renderEpisodes(e.target.value);
    renderEpisodes(seasons[0]);
  }
  focusFirst(p);
}

/* =========================================
   PLAYER DE VÍDEO
   ========================================= */
async function playItem(item) {
  showBusy();
  const saved = state.history.find(entry => contentId(entry) === contentId(item));
  const startPosition = Number(saved?.positionSeconds ?? saved?.position_seconds ?? saved?.progress?.positionSeconds ?? 0);
  try {
    let r;
    if (item.source === "topfilmes" || !item.playerUrl) {
      r = await Content.getPlayV2(item);
    } else {
      r = await Content.getPlayV1(item.playerUrl);
    }
    if (!r.finalUrl) throw new Error("Link de vídeo indisponível");
    Player.openPlayer(item, r.finalUrl, {
      startPosition,
      onClose: () => {
        const id = contentId(item);
        const positionSeconds = Math.floor(Player.getPosition());
        const durationSeconds = Math.floor(Player.getDuration());
        if (id && positionSeconds >= 5 && durationSeconds > 0) {
          const saved = normalizeRecord({
            ...item,
            contentId: id,
            positionSeconds: Math.min(positionSeconds, durationSeconds),
            durationSeconds
          });
          state.history = [saved, ...state.history.filter(row => contentId(row) !== id)];
        }
        showScreen("screen-main");
        navigate(state.page);
      }
    });
  } catch (e) {
    toast(e.message || "Não foi possível reproduzir");
  } finally {
    hideBusy();
  }
}

/* =========================================
   PLUTO TV
   ========================================= */
async function renderPluto(main) {
  const p = document.createElement("div");
  p.className = "page";
  p.innerHTML = `
    <div class="pluto-hero"><h1>Pluto TV</h1><p>Canais gratuitos ao vivo</p></div>
    <div id="pluto-body">${loader()}</div>`;
  main.innerHTML = "";
  main.appendChild(p);

  try {
    const d = await Pluto.getPlutoHome();
    const body = $("pluto-body");
    body.innerHTML = "";
    (d?.categorias || []).forEach(cat => {
      const s = document.createElement("section");
      s.className = "pluto-row";
      s.innerHTML = `<h2 class="row-title">${esc(cat.nome || cat.name || "Canais")}</h2><div class="pluto-scroller"></div>`;
      (cat.canais || cat.channels || []).forEach(ch => {
        const b = document.createElement("button");
        b.className = "canal-card pluto-channel-card";
        b.dataset.focusable = "";
        b.innerHTML = `
          <img class="canal-card-logo" src="${esc(ch.logo || ch.logo_url || "")}" alt="">
          <span>${esc(ch.nome || ch.name || "Canal")}</span>`;
        b.onclick = async () => {
          showBusy();
          try {
            const x = ch.stream ? { stream: ch.stream } : await Pluto.getPlutoStream(ch.id || ch.slug);
            const stream = Pluto.streamUrl(x);
            if (!stream) throw new Error("Stream deste canal indisponível.");
            Player.openPlayer(
              { title: ch.nome || ch.name, type: "live", poster: ch.logo },
              stream,
              { onClose: () => { showScreen("screen-main"); navigate("pluto"); } }
            );
          } catch (e) {
            toast(e.message);
          } finally {
            hideBusy();
          }
        };
        s.querySelector(".pluto-scroller").appendChild(b);
      });
      body.appendChild(s);
    });
    focusFirst(p);
  } catch (e) {
    $("pluto-body").innerHTML = `<div class="empty-state">${esc(e.message || "Falha ao carregar Pluto TV")}</div>`;
  }
}

/* =========================================
   CANAIS AO VIVO
   ========================================= */
let canalState = { channel: null, embeds: [], index: 0 };

async function renderCanais(main) {
  const p = document.createElement("div");
  p.className = "page";
  p.innerHTML = `
    <div class="canais-hero"><h1>Canais</h1><p>TV ao vivo</p></div>
    <div id="canais-grid" class="canais-grid">${loader()}</div>`;
  main.innerHTML = "";
  main.appendChild(p);
  try {
    const list = await Canais.getChannels();
    const g = $("canais-grid");
    g.innerHTML = "";
    list.forEach(ch => {
      const b = document.createElement("button");
      b.className = "canal-card";
      b.dataset.focusable = "";
      b.innerHTML = `<img class="canal-card-logo" src="${esc(ch.logo_url || "")}"><span>${esc(ch.name || ch.id)}</span>`;
      b.onclick = () => openCanal(ch);
      g.appendChild(b);
    });
    focusFirst(p);
  } catch (e) {
    $("canais-grid").innerHTML = `<div class="empty-state">${esc(e.message)}</div>`;
  }
}

function openCanal(ch) {
  canalState = { channel: ch, embeds: Canais.embedsOf(ch), index: 0 };
  $("canal-title").textContent = ch.name || ch.id;
  $("canal-logo").src = ch.logo_url || "";
  showScreen("screen-canal");
  $("canal-back").onclick = closeCanal;
  $("canal-fullscreen").onclick = () => {
    $("screen-canal").classList.remove("active");
    $("screen-canal-fs").classList.add("active");
    $("canal-fs-iframe").src = canalState.embeds[canalState.index]?.embed_url || "";
  };
  $("canal-fs-back").onclick = () => {
    $("canal-fs-iframe").src = "about:blank";
    $("screen-canal-fs").classList.remove("active");
    $("screen-canal").classList.add("active");
  };
  loadCanal(0);
  focusFirst($("screen-canal"));
}

function loadCanal(i) {
  const e = canalState.embeds[i];
  if (!e) {
    $("canal-error").classList.remove("hidden");
    return;
  }
  canalState.index = i;
  $("canal-loading").classList.remove("hidden");
  $("canal-iframe").onload = () => $("canal-loading").classList.add("hidden");
  $("canal-iframe").src = e.embed_url;
  setTimeout(() => $("canal-loading").classList.add("hidden"), 5000);
}

function closeCanal() {
  $("canal-iframe").src = "about:blank";
  $("screen-canal").classList.remove("active");
  showScreen("screen-main");
  navigate("canais");
}

/* =========================================
   CONFIGURAÇÕES
   ========================================= */
async function renderConfig(main) {
  const s = Auth.getSession() || {};
  const u = state.account || s.user || {};
  const sub = state.subscription || s.subscription || {};
  const profile = Auth.getActiveProfile() || {};
  const fallbackAvatar = avatarUrl("tedflix-avatar-01");
  const avatar = profile.avatar?.url || avatarUrl(profile.avatar?.seed || profile.avatarSeed || "tedflix-avatar-01");

  const days = Math.max(0, Number(sub.daysRemaining ?? sub.days_remaining ?? 0));
  const unlimited = Boolean(sub.neverExpires);
  // Barra proporcional a 30 dias, com mínimo de 8% para o vermelho sempre aparecer
  const pct = unlimited ? 100 : Math.max(8, Math.min(100, Math.round((days / 30) * 100)));

  const statusRaw = String(sub.status || u.status || "ativo").trim();
  const isActive = /^(active|ativo|ativa)$/i.test(statusRaw);
  const statusLabel = isActive ? "ativo" : statusRaw;

  const fmtDate = v => (v ? new Date(v).toLocaleDateString("pt-BR") : "—");
  const fmtDateTime = v => (v ? new Date(v).toLocaleString("pt-BR") : "—");

  const p = document.createElement("div");
  p.className = "page";
  p.innerHTML = `
    <div class="cfg-page">
      <header class="cfg-head">
        <h1>Configurações</h1>
        <p>Conta, perfil e preferências do TEDFLIX</p>
      </header>

      <div class="cfg-grid">
        <section class="cfg-card" tabindex="0" data-focusable>
          <h2>Minha conta</h2>
          <div class="cfg-row"><span>Nome</span><span>${esc(u.name || u.username || "Usuário")}</span></div>
          <div class="cfg-row"><span>E-mail</span><span>${esc(u.email || "—")}</span></div>
          <div class="cfg-row"><span>Status</span>
            <span class="cfg-status"><i class="cfg-dot ${isActive ? "" : "off"}"></i>${esc(statusLabel)}</span>
          </div>
          <div class="cfg-row"><span>Membro desde</span><span>${esc(fmtDate(u.createdAt))}</span></div>
          <div class="cfg-row"><span>Último acesso</span><span>${esc(fmtDateTime(u.lastLoginAt))}</span></div>
        </section>

        <section class="cfg-card" tabindex="0" data-focusable>
          <h2>Assinatura</h2>
          <div class="cfg-row"><span>Plano</span><span>${esc(sub.planName || sub.plan || "Grátis")}</span></div>
          <div class="cfg-row"><span>Validade</span><span>${esc(unlimited ? "Sem vencimento" : fmtDate(sub.expiresAt))}</span></div>
          <div class="cfg-row"><span>Dias restantes</span><span>${unlimited ? "Ilimitado" : days}</span></div>
          <div class="cfg-progress"><i style="width:${pct}%"></i></div>
        </section>

        <section class="cfg-card" tabindex="0" data-focusable>
          <h2>Perfil ativo</h2>
          <div class="cfg-profile">
            <img class="cfg-avatar" src="${esc(avatar)}" alt="" onerror="this.onerror=null;this.src='${esc(fallbackAvatar)}'">
            <div>
              <strong>${esc(profile.name || "Perfil")}</strong>
              <small>${profile.isKids ? "Perfil infantil" : "Perfil padrão"}</small>
            </div>
          </div>
        </section>

        <section class="cfg-card">
          <h2>Biblioteca</h2>
          <p class="cfg-sub">${state.favorites.length} favoritos salvos · ${state.history.length} títulos em continuar assistindo</p>
          <button id="cfg-favorites" class="cfg-btn outline" data-focusable>♥ Abrir favoritos</button>
          <button id="cfg-clear-history" class="cfg-btn link" data-focusable>Limpar continuar assistindo</button>
        </section>
      </div>

      <div class="cfg-actions">
        <button id="cfg-profile" class="cfg-btn" data-focusable>👤 Trocar perfil</button>
        <button id="cfg-logout" class="cfg-btn danger" data-focusable>↪ Encerrar sessão</button>
      </div>
    </div>`;
  main.innerHTML = "";
  main.appendChild(p);

  $("cfg-favorites").onclick = () => navigate("favoritos");
  $("cfg-clear-history").onclick = clearContinueWatching;
  $("cfg-profile").onclick = () => goProfiles();
  $("cfg-logout").onclick = () => {
    Auth.logout();
    showAuthForm("login");
    showScreen("screen-auth");
  };
  focusFirst(p);
}

async function clearContinueWatching() {
  const profile = Auth.getActiveProfile();
  if (!profile?.id) return;
  const rows = [...state.history];
  await withBusy(() =>
    Promise.all(rows.map(x => Auth.deleteProgress(profile.id, contentId(x)).catch(() => {})))
  );
  state.history = [];
  toast("Continuar assistindo foi limpo");
  navigate("home");
}

/* =========================================
   BOTÃO VOLTAR / TECLADO
   ========================================= */
function handleBack() {
  if (Player.isPlayerOpen()) {
    Player.close();
    return;
  }
  if ($("screen-canal-fs")?.classList.contains("active")) {
    $("canal-fs-back").click();
    return;
  }
  if ($("screen-canal")?.classList.contains("active")) {
    closeCanal();
    return;
  }
  if ($("screen-main")?.classList.contains("detail-mode")) {
    navigate(state.previousPage || state.page || "home");
    return;
  }
  if ($("screen-main")?.classList.contains("active") && state.page !== "home") {
    navigate(state.previousPage || "home");
  }
}

function onKey(e) {
  if (e.__tedflixFocusHandled) return;
  const k = e.keyCode || e.which;

  if (Player.isPlayerOpen()) {
    Player.handleRemoteKey(e);
    return;
  }

  if (k === 8 && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || "")) return;

  const current = Focus.getCurrent();
  const isMain = $("screen-main")?.classList.contains("active");
  if (isMain && current?.classList.contains("nav-item") && (k === KEYS.RIGHT || k === 39)) {
    e.preventDefault();
    const remembered = state.lastContentFocus;
    const target = remembered?.isConnected && remembered.closest("#main-content")
      ? remembered
      : $("main-content")?.querySelector(".card[data-focusable], .category-tile[data-focusable], .episode[data-focusable], .btn[data-focusable], #hero[data-focusable]");
    if (target) Focus.focusElement(target);
    return;
  }
  if (isMain && current && !current.closest("#sidebar") && (k === KEYS.LEFT || k === 37)) {
    const group = current.closest(".row-scroll, .grid-cards, .category-grid, .canais-grid, .pluto-scroller");
    const sameRowHasLeftNeighbor = group && [...group.querySelectorAll("[data-focusable]")].some(el => {
      if (el === current) return false;
      const a = current.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      return b.right <= a.left + 12 && b.bottom > a.top + 20 && b.top < a.bottom - 20;
    });
    if (group && !sameRowHasLeftNeighbor) {
      e.preventDefault();
      state.lastContentFocus = current;
      const nav = document.querySelector(`.nav-item[data-page="${state.page}"]`) || document.querySelector('.nav-item[data-page="home"]');
      Focus.focusElement(nav);
      return;
    }
    state.lastContentFocus = current;
  }
  if (current?.id === "hero" && (k === KEYS.LEFT || k === 37 || k === KEYS.RIGHT || k === 39)) {
    e.preventDefault();
    clearInterval(state.carouselTimer);
    state.carouselIndex = (state.carouselIndex + (k === KEYS.LEFT || k === 37 ? -1 : 1) + state.carousel.length) % state.carousel.length;
    renderHero();
    Focus.focusElement($("hero"));
    return;
  }
  if (k === KEYS.BACK || k === 10009 || k === 8 || k === 27) {
    e.preventDefault();
    handleBack();
    return;
  }
  Focus.handleKey(e);
}

function searchKey(e) {
  if (state.page !== "buscar" || !$("screen-main")?.classList.contains("active") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || "")) return;
  const k = e.keyCode || e.which;
  const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };

  if (k >= 37 && k <= 40) { state.kbTyped = false; return; }
  if (/^[a-z0-9]$/i.test(e.key || "")) {
    eat();
    state.search += e.key.toUpperCase();
    state.kbTyped = true;
    updateSearchDisplay();
  } else if (k === 32 && state.search) {
    eat();
    state.search += " ";
    state.kbTyped = true;
    updateSearchDisplay();
  } else if (k === 8) {
    eat();
    state.search = state.search.slice(0, -1);
    updateSearchDisplay();
  } else if (k === 13 && state.kbTyped) {
    eat();
    state.kbTyped = false;
    doSearch();
  }
}

/* =========================================
   INICIALIZAÇÃO
   ========================================= */
async function boot() {
  // Enquanto o loader está na tela, nenhuma tecla faz nada (evita ação repetida).
  // Precisa vir ANTES do initFocusSystem.
  document.addEventListener("keydown", e => {
    if (busyCount > 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  document.addEventListener("keydown", searchKey, true);
  Focus.initFocusSystem();
  document.addEventListener("keydown", onKey, true);

  document.querySelectorAll(".nav-item").forEach(b => b.onclick = () => navigate(b.dataset.page));

  $("btn-login").onclick = login;
  $("btn-register").onclick = register;
  $("btn-forgot-send").onclick = forgot;
  $("btn-goto-register").onclick = () => showAuthForm("register");
  $("btn-goto-login").onclick = () => showAuthForm("login");
  $("btn-forgot").onclick = () => showAuthForm("forgot");
  $("btn-forgot-back").onclick = () => showAuthForm("login");

  $("btn-add-profile").onclick = () => {
    const n = prompt("Nome do perfil");
    if (!n) return;
    withBusy(() =>
      Auth.createProfile({
        name: n,
        isKids: false,
        avatar: { style: AVATAR_STYLE, seed: AVATAR_SEEDS[0] }
      }).then(goProfiles)
    ).catch(e => toast(e.message || "Não foi possível criar o perfil"));
  };

  $("player-back").onclick = () => Player.close();
  $("player-playpause").onclick = () => Player.togglePlayPause();

  const restored = Auth.restoreSession();
  if (restored) {
    try {
      await Auth.me();
      await goProfiles();
      $("splash").classList.remove("active");
      return;
    } catch (_) {
      Auth.logout();
    }
  }
  setTimeout(() => {
    $("splash").classList.remove("active");
    showAuthForm("login");
    showScreen("screen-auth");
  }, 800);
}

boot().catch(e => {
  console.error(e);
  $("splash")?.classList.remove("active");
  showScreen("screen-auth");
  authError(e.message);
});
