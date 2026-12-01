import { KEYS } from "../config.js";

let currentFocus = null;
let lastMainContentFocus = null;
let focusables = [];
let enabled = true;
let editingInput = false;

// controle de rolagem / repetição de teclas
let lastFocusAt = 0;
let lastSection = null;
let lastMoveAt = 0;
let lastKeyAt = 0;

function markHandled(event) {
  event.__tedflixFocusHandled = true;
}

export function setEnabled(value) {
  enabled = !!value;
}

export function getCurrent() {
  return currentFocus;
}

export function isEditing() {
  return editingInput;
}

function isInput(el) {
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

function isVisible(el) {
  if (!el || el.closest?.(".hidden")) return false;
  if (el.disabled) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

// Versão leve (sem getComputedStyle) usada na navegação por setas.
function isVisibleFast(el) {
  if (!el || el.disabled || el.closest?.(".hidden")) return false;
  return el.offsetWidth > 0 && el.offsetHeight > 0;
}

export function refreshFocusables(root = document) {
  const scope = root || document;
  focusables = Array.from(scope.querySelectorAll("[data-focusable]"))
    .filter(isVisible);
  if (currentFocus && !focusables.includes(currentFocus)) {
    currentFocus = null;
    editingInput = false;
  }
  return focusables;
}

function markFieldWrapper(el, on) {
  const field = el?.closest?.(".field");
  if (field) field.classList.toggle("focused", !!on);
}

function clearVisualFocus(el) {
  if (!el) return;
  el.classList.remove("focused");
  markFieldWrapper(el, false);
}

// Rolagem que acompanha o foco SEM brigar consigo mesma:
// - dentro de uma fileira: só a fileira rola na horizontal;
// - a página só rola na vertical quando o foco muda de fileira;
// - se as teclas vierem rápidas, a rolagem é instantânea (sem animação acumulada).
function scrollToFocus(el) {
  if (el.closest(".sidebar")) return;

  const now = performance.now();
  const behavior = now - lastFocusAt < 250 ? "auto" : "smooth";
  lastFocusAt = now;

  const page = el.closest(".page");
  const row = el.closest(".row-scroll, .pluto-scroller");

  if (row) {
    const r = el.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    const left = row.scrollLeft + (r.left - rr.left) - (row.clientWidth - r.width) / 2;
    row.scrollTo({ left: Math.max(0, left), behavior });

    const section = row.closest(".row-section, .pluto-row");
    if (section && page && section !== lastSection) {
      lastSection = section;
      const pageRect = page.getBoundingClientRect();
      const sectionRect = section.getBoundingClientRect();
      const targetTop = page.scrollTop + sectionRect.top - pageRect.top - (page.clientHeight - sectionRect.height) / 2;
      page.scrollTo({ top: Math.max(0, targetTop), behavior });
    }
    return;
  }

  lastSection = null;

  // Banner/hero: volta ao topo da página
  if (page && el.closest(".hero")) {
    page.scrollTo({ top: 0, behavior });
    return;
  }

  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior });
}

export function focusElement(el, scroll = true) {
  if (!el || !isVisible(el)) return;

  if (currentFocus?.closest?.("#main-content") && !currentFocus.closest(".sidebar")) {
    lastMainContentFocus = currentFocus;
  }

  if (currentFocus && currentFocus !== el) {
    if (isInput(currentFocus)) {
      try { currentFocus.blur(); } catch (_) {}
    }
    clearVisualFocus(currentFocus);
  }

  editingInput = false;
  currentFocus = el;
  el.classList.add("focused");
  markFieldWrapper(el, true);

  if (!isInput(el)) {
    try { el.focus({ preventScroll: true }); } catch (_) {
      try { el.focus(); } catch (__) {}
    }
  }

  if (scroll) {
    try { scrollToFocus(el); } catch (_) {}
  }
}

export function focusFirst(root) {
  const list = refreshFocusables(root || document);
  if (list.length) focusElement(list[0]);
}

export function focusIndex(index) {
  if (!focusables.length) refreshFocusables();
  if (!focusables.length) return;
  const safeIndex = Math.max(0, Math.min(index, focusables.length - 1));
  focusElement(focusables[safeIndex]);
}

function getRect(el) {
  const rect = el.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
    top: rect.top,
    left: rect.left,
    right: rect.right,
    bottom: rect.bottom,
  };
}

function moveSequential(direction) {
  if (!focusables.length) refreshFocusables();
  if (!focusables.length) return null;
  let index = focusables.indexOf(currentFocus);
  if (index < 0) index = 0;
  if (direction === "down" || direction === "right") {
    return index < focusables.length - 1 ? focusables[index + 1] : null;
  }
  if (direction === "up" || direction === "left") {
    return index > 0 ? focusables[index - 1] : null;
  }
  return null;
}

function directionalCandidates(direction) {
  if (!currentFocus) return focusables;

  // Miniaturas do hero: ↑/↓ enxergam o conteúdo inteiro (fileiras de baixo),
  // só ←/→ ficam limitados ao próprio grupo de miniaturas.
  if (currentFocus.closest?.(".hero-thumbs") && (direction === "up" || direction === "down")) {
    const content = currentFocus.closest("#main-content");
    if (content) {
      return Array.from(content.querySelectorAll("[data-focusable]"))
        .filter(el => isVisibleFast(el) && !el.closest(".hero-thumbs"));
    }
  }

  const carousel = currentFocus.closest?.(".row-scroll, .pluto-scroller");
  if (carousel && (direction === "left" || direction === "right")) {
    return Array.from(carousel.querySelectorAll("[data-focusable]")).filter(isVisibleFast);
  }

  const boundedGroups = [
    ".grid-cards", ".category-grid", ".keyboard", ".profiles-grid",
    ".sidebar-nav", ".hero-thumbs", ".detail-actions", ".episode-grid",
    ".canais-grid", ".history"
  ];
  const group = currentFocus.closest?.(boundedGroups.join(", "));
  if (group) return Array.from(group.querySelectorAll("[data-focusable]")).filter(isVisibleFast);

  const content = currentFocus.closest?.("#main-content");
  if (content) return Array.from(content.querySelectorAll("[data-focusable]")).filter(isVisibleFast);

  const sidebar = currentFocus.closest?.(".sidebar");
  if (sidebar) return Array.from(sidebar.querySelectorAll(".sidebar-nav [data-focusable]")).filter(isVisibleFast);

  const screen = currentFocus.closest?.(".screen.active");
  if (screen) {
    return Array.from(screen.querySelectorAll("[data-focusable]"))
      .filter(el => !el.closest(".sidebar") && isVisibleFast(el));
  }

  return focusables.filter(el => !el.closest(".sidebar"));
}

function findNearest(direction) {
  if (!currentFocus || !focusables.length) {
    refreshFocusables();
    return focusables[0] || null;
  }

  const current = getRect(currentFocus);
  let best = null;
  let bestScore = Infinity;
  const candidates = directionalCandidates(direction);

  for (const el of candidates) {
    if (el === currentFocus) continue;
    const rect = getRect(el);
    let valid = false;
    let primary = 0;
    let secondary = 0;

    const isSameRow = (current.bottom > rect.top + 20) && (current.top < rect.bottom - 20);
    const isSameCol = (current.right > rect.left + 20) && (current.left < rect.right - 20);

    if (direction === "left") {
      valid = rect.right <= current.left + 12 && isSameRow;
      primary = current.x - rect.x;
      secondary = Math.abs(rect.y - current.y);
    } else if (direction === "right") {
      valid = rect.left >= current.right - 12 && isSameRow;
      primary = rect.x - current.x;
      secondary = Math.abs(rect.y - current.y);
    } else if (direction === "up") {
      valid = rect.bottom <= current.top + 12;
      primary = current.y - rect.y;
      secondary = Math.abs(rect.x - current.x);
      if (valid && isSameCol) secondary *= 0.3;
    } else if (direction === "down") {
      valid = rect.top >= current.bottom - 12;
      primary = rect.y - current.y;
      secondary = Math.abs(rect.x - current.x);
      if (valid && isSameCol) secondary *= 0.3;
    }

    if (!valid || primary < 0) continue;
    const score = primary + secondary * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best) return best;

  // ← na primeira miniatura do hero: vai para o botão "Assistir agora"
  if (direction === "left" && currentFocus?.closest?.(".hero-thumbs")) {
    const hero = currentFocus.closest(".hero") || document.querySelector("#main-content .hero");
    const playBtn = Array.from(hero?.querySelectorAll("[data-focusable]") || [])
      .find(el => !el.closest(".hero-thumbs") && isVisible(el));
    if (playBtn) return playBtn;
  }

  // Seta ESQUERDA sem nenhum vizinho à esquerda: vai para o menu lateral.
  if (direction === "left" && currentFocus?.closest?.("#main-content")) {
    const page = document.querySelector(".nav-item.active")?.dataset.page;
    const nav =
      (page && document.querySelector(`.nav-item[data-page="${page}"]`)) ||
      document.querySelector(".sidebar-nav .nav-item");
    if (nav && isVisible(nav)) return nav;
  }

  // Seta DIREITA no menu: volta ao último item do conteúdo.
  if (direction === "right" && currentFocus?.closest?.(".sidebar-nav")) {
    if (lastMainContentFocus?.isConnected && isVisible(lastMainContentFocus)) return lastMainContentFocus;
    const main = document.querySelector("#main-content");
    const first = main?.querySelector(".card[data-focusable], .category-tile[data-focusable], .episode[data-focusable], .btn[data-focusable]");
    if (first && isVisible(first)) return first;
  }

  return null;
}

function leaveEditing() {
  editingInput = false;
  if (isInput(currentFocus)) {
    try { currentFocus.blur(); } catch (_) {}
    currentFocus.classList.add("focused");
    markFieldWrapper(currentFocus, true);
  }
}

// Rola a página quando não há nenhum focável na direção (↑/↓).
function scrollPage(direction) {
  const delta = direction === "down" ? 240 : -240;
  let el = currentFocus?.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    const oy = window.getComputedStyle(el).overflowY;
    if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) break;
    el = el.parentElement;
  }
  if (el && el !== document.body && el !== document.documentElement) {
    el.scrollBy({ top: delta, behavior: "smooth" });
  } else {
    window.scrollBy({ top: delta, behavior: "smooth" });
  }
}

export function move(direction) {
  if (!enabled) return;
  if (editingInput || (isInput(currentFocus) && document.activeElement === currentFocus)) {
    leaveEditing();
  }
  // Só recalcula a lista inteira quando precisa (evita travar com centenas de cards)
  if (!currentFocus || !currentFocus.isConnected || !focusables.length) {
    refreshFocusables();
  }
  const next = findNearest(direction);
  if (next) {
    focusElement(next);
  } else if ((direction === "up" || direction === "down") && currentFocus?.closest?.("#main-content")) {
    scrollPage(direction);
  }
}

export function activate() {
  if (!enabled || !currentFocus) return;
  const el = currentFocus;

  if (isInput(el)) {
    editingInput = true;
    try {
      el.focus();
      const length = (el.value || "").length;
      el.setSelectionRange(length, length);
    } catch (_) {}
    return;
  }

  try { el.click?.(); } catch (_) {}
}

export function handleKey(event) {
  if (!enabled) return false;
  const key = event.keyCode || event.which;
  const isBack = key === KEYS.BACK || key === 10009 || key === 27;
  const isEnter = key === KEYS.ENTER || key === 13;
  const isUp = key === KEYS.UP || key === 38;
  const isDown = key === KEYS.DOWN || key === 40;

  if (isBack && (editingInput || (isInput(currentFocus) && document.activeElement === currentFocus))) {
    event.preventDefault();
    event.stopPropagation();
    leaveEditing();
    markHandled(event);
    return true;
  }

  if (editingInput || (isInput(currentFocus) && document.activeElement === currentFocus)) {
    if (isUp || isDown) {
      event.preventDefault();
      event.stopPropagation();
      leaveEditing();
      move(isUp ? "up" : "down");
      markHandled(event);
      return true;
    }
    if (isEnter) {
      event.preventDefault();
      event.stopPropagation();
      leaveEditing();
      const next = moveSequential("down");
      if (next && next.classList.contains("btn-primary")) next.click();
      else if (next) focusElement(next);
      markHandled(event);
      return true;
    }
    return false;
  }

  let direction = null;
  if (key === KEYS.LEFT || key === 37) direction = "left";
  else if (isUp) direction = "up";
  else if (key === KEYS.RIGHT || key === 39) direction = "right";
  else if (isDown) direction = "down";

  if (direction) {
    event.preventDefault();
    event.stopPropagation();
    const now = performance.now();
    lastKeyAt = now;
    // Tecla segurada: limita a ~14 movimentos por segundo (evita travar/tremer)
    if (event.repeat && now - lastMoveAt < 70) {
      markHandled(event);
      return true;
    }
    lastMoveAt = now;
    move(direction);
    markHandled(event);
    return true;
  }

  if (isEnter) {
    event.preventDefault();
    event.stopPropagation();
    activate();
    markHandled(event);
    return true;
  }

  return false;
}

export function initFocusSystem() {
  document.addEventListener("keydown", (event) => {
    const specialScreen = document.querySelector(
      "#screen-player.active, #screen-canal.active, #screen-canal-fs.active"
    );
    if (!specialScreen) handleKey(event);
  }, true);

  document.addEventListener("click", (event) => {
    const el = event.target?.closest?.("[data-focusable]");
    if (el) focusElement(el);
  }, true);

  let lx = -1, ly = -1;
  document.addEventListener("mousemove", (event) => {
    if (event.clientX === lx && event.clientY === ly) return;
    lx = event.clientX; ly = event.clientY;
    if (!enabled || editingInput) return;
    // Logo após usar o teclado, ignora o mouse (a rolagem gera mousemove falso)
    if (performance.now() - lastKeyAt < 600) return;
    const el = event.target?.closest?.("[data-focusable]");
    if (!el || el === currentFocus || isInput(el)) return;
    if (isVisible(el)) focusElement(el, false);
  });

  document.addEventListener("focusout", (event) => {
    if (!isInput(event.target)) return;
    setTimeout(() => {
      if (document.activeElement !== event.target) editingInput = false;
    }, 80);
  });

  document.addEventListener("focusin", (event) => {
    const el = event.target;
    if (!el.hasAttribute || !el.hasAttribute("data-focusable")) return;
    document.querySelectorAll(".sidebar.is-open").forEach(sidebar => sidebar.classList.remove("is-open"));
    if (el.closest?.(".sidebar-nav")) el.closest(".sidebar")?.classList.add("is-open");
    if (currentFocus && currentFocus !== el) clearVisualFocus(currentFocus);
    currentFocus = el;
    el.classList.add("focused");
    markFieldWrapper(el, true);
    editingInput = isInput(el);
  });
}
