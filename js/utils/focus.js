/**
 * TEDFLIX Smart TV — Focus Manager para Samsung Tizen
 *
 * O controle remoto usa um foco visual próprio. O foco nativo só é aplicado
 * quando OK/Enter confirma um campo de texto, pois é isso que abre o IME
 * (teclado) nativo da TV.
 */
import { KEYS } from "../config.js";

let currentFocus = null;
let focusables = [];
let enabled = true;
let editingInput = false;
let lastKeyAt = 0;

function inSidebar(el) {
  return !!el?.closest?.(".sidebar");
}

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

export function focusElement(el, scroll = true) {
  if (!el || !isVisible(el)) return;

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
    try {
      const centerFocused = el.matches?.(".card, .hero-thumb");
      el.scrollIntoView({ block: "nearest", inline: centerFocused ? "center" : "nearest" });
    } catch (_) {}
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
  // o sequencial fica dentro do mesmo grupo (menu ou conteúdo), nunca atravessa
  const list = !currentFocus
    ? focusables
    : focusables.filter((el) => inSidebar(el) === inSidebar(currentFocus));
  if (!list.length) return null;
  let index = list.indexOf(currentFocus);
  if (index < 0) index = 0;
  if (direction === "down" || direction === "right") {
    return index < list.length - 1 ? list[index + 1] : null;
  }
  if (direction === "up" || direction === "left") {
    return index > 0 ? list[index - 1] : null;
  }
  return null;
}

function sameColumn(a, b) {
  return !(a.right < b.left + 20 || b.right < a.left + 20);
}

function findNearest(direction) {
  if (!currentFocus || !focusables.length) {
    refreshFocusables();
    return focusables[0] || null;
  }

  const inLinearForm = currentFocus.closest?.(".auth-form, .auth-wrap, .modal, #screen-auth");
  if (inLinearForm && (direction === "up" || direction === "down")) {
    return moveSequential(direction);
  }

  const current = getRect(currentFocus);
  const fromSidebar = inSidebar(currentFocus);
  const inHero = !!currentFocus.closest?.("#hero, .hero");
  let best = null;
  let bestScore = Infinity;

  for (const el of focusables) {
    if (el === currentFocus) continue;
    const toSidebar = inSidebar(el);

    // REGRA: do conteúdo, só vai pro menu com ESQUERDA e estando no Hero.
    // Cima/Baixo/Direita e carrosséis nunca teleportam pro menu.
    if (!fromSidebar && toSidebar && !(direction === "left" && inHero)) continue;

    // No menu: só Cima/Baixo andam entre os itens; Direita volta pro conteúdo.
    if (fromSidebar) {
      if (direction === "left") continue;
      if (direction === "right" && toSidebar) continue;
      if ((direction === "up" || direction === "down") && !toSidebar) continue;
    }

    const rect = getRect(el);

    // Saindo do menu pela Direita: pega o item do conteúdo mais alinhado na vertical
    // (o menu abre e muda de largura, por isso não usa a borda direita dele)
    if (fromSidebar && direction === "right") {
      const score = Math.abs(rect.y - current.y) + rect.left * 0.01;
      if (score < bestScore) { bestScore = score; best = el; }
      continue;
    }

    let valid = false;
    let primary = 0;
    let secondary = 0;

    if (direction === "left") {
      // ✅ REGRA NOVA: Só aceita se estiver na mesma linha (evita pular pra baixo)
      valid = rect.right <= current.left + 12 && (current.bottom > rect.top + 10 && current.top < rect.bottom - 10);
      primary = current.x - rect.x;
      secondary = Math.abs(rect.y - current.y);
    } else if (direction === "right") {
      // ✅ REGRA NOVA: Só aceita se estiver na mesma linha (evita pular pra baixo)
      valid = rect.left >= current.right - 12 && (current.bottom > rect.top + 10 && current.top < rect.bottom - 10);
      primary = rect.x - current.x;
      secondary = Math.abs(rect.y - current.y);
    } else if (direction === "up") {
      valid = rect.bottom <= current.top + 12;
      primary = current.y - rect.y;
      secondary = Math.abs(rect.x - current.x);
      if (valid && sameColumn(current, rect)) secondary *= 0.3;
    } else if (direction === "down") {
      valid = rect.top >= current.bottom - 12;
      primary = rect.y - current.y;
      secondary = Math.abs(rect.x - current.x);
      if (valid && sameColumn(current, rect)) secondary *= 0.3;
    }

    if (!valid || primary < 0) continue;
    const score = primary + secondary * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best) return best;
  
  if (direction === "up" || direction === "down") {
    return moveSequential(direction);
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

export function move(direction) {
  if (!enabled) return;
  if (editingInput || (isInput(currentFocus) && document.activeElement === currentFocus)) {
    leaveEditing();
  }
  refreshFocusables();
  const next = findNearest(direction);
  if (next) focusElement(next);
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
  lastKeyAt = Date.now();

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
    const moved = Math.abs(event.clientX - lx) + Math.abs(event.clientY - ly);
    lx = event.clientX; ly = event.clientY;
    // ignora mouse parado/tremido e logo após apertar tecla do controle
    if (moved < 4 || Date.now() - lastKeyAt < 1500) return;
    if (!enabled || editingInput) return;
    const el = event.target?.closest?.("[data-focusable]");
    if (!el || el === currentFocus || isInput(el)) return;
    refreshFocusables();
    if (focusables.includes(el)) focusElement(el, false);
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
    if (currentFocus && currentFocus !== el) clearVisualFocus(currentFocus);
    currentFocus = el;
    el.classList.add("focused");
    markFieldWrapper(el, true);
    editingInput = isInput(el);
  });
}
