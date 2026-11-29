/** Reprodução HTML5/HLS/DASH com controles acessíveis a controle remoto. */
import { saveProgress, getActiveProfile } from "../api/auth.js";
import * as Focus from "./focus.js";

let video = null;
let hls = null;
let dash = null;
let currentItem = null;
let timer = null;
let hideTimer = null;
let bound = false;
let playing = false;
let duration = 0;
let position = 0;
let seekPreview = null;
let onCloseCb = null;
let playerReady = false;
let firstPlay = true;

const $ = id => document.getElementById(id);
const fmt = value => {
  const v = Math.max(0, Math.floor(value || 0));
  const h = Math.floor(v / 3600);
  const m = Math.floor((v % 3600) / 60);
  const s = v % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
const currentFocus = () => Focus.getCurrent();
const isProgressFocused = () => currentFocus()?.id === "player-progress-bar";

function setLoading(visible, message = "Carregando vídeo…") {
  const loader = $("player-loading");
  if (!loader) return;
  loader.classList.toggle("hidden", !visible);
  const text = loader.querySelector("p");
  if (text) text.textContent = message;
}

function ui() {
  const displayed = seekPreview ?? position;
  const pct = duration ? Math.max(0, Math.min(100, displayed / duration * 100)) : 0;
  const fill = $("player-progress-fill");
  const knob = $("player-progress-knob");
  const bar = $("player-progress-bar");
  if (fill) fill.style.width = `${pct}%`;
  if (knob) knob.style.left = `${pct}%`;
  if ($("player-time-cur")) $("player-time-cur").textContent = fmt(displayed);
  if ($("player-time-dur")) $("player-time-dur").textContent = duration ? fmt(duration) : "AO VIVO";
  if (bar) {
    bar.setAttribute("aria-valuenow", String(Math.round(pct)));
    bar.setAttribute("aria-valuetext", `${fmt(displayed)} de ${duration ? fmt(duration) : "ao vivo"}`);
  }
  const toggle = $("player-playpause");
  if (toggle) {
    toggle.textContent = playing ? "Ⅱ" : "▶";
    toggle.setAttribute("aria-label", playing ? "Pausar" : "Reproduzir");
  }
}

function showUI() {
  if (!playerReady) return;
  const element = $("player-ui");
  element?.classList.add("visible");
  clearTimeout(hideTimer);
  if (playing) {
    hideTimer = setTimeout(() => {
      if (playing) {
        seekPreview = null;
        ui();
        Focus.focusElement($("player-playpause"), false);
        element?.classList.remove("visible");
      }
    }, 5000);
  }
}

function startLoadingForSeek() {
  setLoading(true, "Buscando trecho…");
  clearTimeout(hideTimer);
  $("player-ui")?.classList.remove("visible");
}

async function progress() {
  if (!currentItem || position < 5 || !duration) return;
  const profile = getActiveProfile();
  if (!profile?.id) return;
  try {
    await saveProgress(profile.id, {
      contentId: currentItem.contentId || currentItem.url || currentItem.link || currentItem.id || currentItem.slug,
      title: currentItem.title,
      thumb: currentItem.poster || currentItem.thumb,
      contentType: currentItem.contentType || ((currentItem.type === "serie" || currentItem.type === "series") ? "series" : "movie"),
      positionSeconds: Math.min(Math.floor(position), Math.floor(duration)),
      durationSeconds: Math.floor(duration),
      slug: currentItem.slug || currentItem.url || currentItem.id || ""
    });
  } catch (_) {}
}

function loop() {
  clearInterval(timer);
  timer = setInterval(() => {
    if (!video) return;
    position = video.currentTime || 0;
    if (Number.isFinite(video.duration)) duration = video.duration;
    ui();
    if (Math.floor(position) > 0 && Math.floor(position) % 30 === 0) progress();
  }, 1000);
}

function seekTo(seconds, resume = true) {
  if (!video || !duration) return;
  const target = Math.max(0, Math.min(duration - 0.5, seconds));
  seekPreview = null;
  startLoadingForSeek();
  try { video.currentTime = target; } catch (_) { setLoading(false); showUI(); return; }
  position = target;
  ui();
  if (resume && video.paused) video.play().catch(() => {});
}

function attach(url) {
  const source = String(url || "").trim();
  const isHls = /\.m3u8(?:[?#]|$)/i.test(source) || /format=m3u8/i.test(source);
  const isDash = /\.mpd(?:[?#]|$)/i.test(source);
  if (isHls && window.Hls && window.Hls.isSupported() && !video.canPlayType("application/vnd.apple.mpegurl")) {
    hls = new window.Hls({ enableWorker: true, capLevelToPlayerSize: true, startLevel: -1 });
    hls.loadSource(source);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.ERROR, (_, data) => {
      if (data?.fatal) {
        console.error("HLS", data);
        setLoading(false);
      }
    });
  } else if (isDash && window.dashjs?.MediaPlayer) {
    dash = window.dashjs.MediaPlayer().create();
    dash.initialize(video, source, true);
    dash.on(window.dashjs.MediaPlayer.events.ERROR, error => {
      if (error?.error) console.error("DASH", error);
    });
  } else {
    video.src = source;
  }
}

function bind() {
  if (bound) return;
  bound = true;
  const screen = $("screen-player");
  const bar = $("player-progress-bar");
  screen?.addEventListener("mousemove", showUI);
  screen?.addEventListener("pointerdown", showUI);
  screen?.addEventListener("click", event => {
    if (event.target.closest?.("#player-back")) close();
    else if (event.target.closest?.("#player-playpause")) togglePlayPause();
    else if (event.target.closest?.("#player-center-hint")) togglePlayPause();
  });
  const seekFromPointer = event => {
    if (!duration || !bar) return;
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    seekTo(ratio * duration);
  };
  bar?.addEventListener("pointerdown", event => {
    Focus.focusElement(bar, false);
    try { bar.setPointerCapture?.(event.pointerId); } catch (_) {}
    seekFromPointer(event);
    event.preventDefault();
  });
  bar?.addEventListener("pointerup", event => { try { bar.releasePointerCapture?.(event.pointerId); } catch (_) {} });
  bar?.addEventListener("click", seekFromPointer);
}

export function openPlayer(item, url, { startPosition = 0, onClose } = {}) {
  currentItem = item;
  onCloseCb = onClose || null;
  position = Math.max(0, Number(startPosition) || 0);
  duration = 0;
  playing = false;
  playerReady = false;
  firstPlay = true;
  seekPreview = null;
  bind();
  document.querySelectorAll(".screen").forEach(screen => screen.classList.remove("active"));
  $("screen-player")?.classList.add("active");
  $("player-ui")?.classList.remove("visible");
  setLoading(true, "Carregando vídeo…");
  $("player-title").textContent = String(item?.title || item?.nome || "").trim();
  const subtitle = String(item?.liveMeta || item?.episodeLabel || item?.subtitle || ((item?.type === "live" || item?.contentType === "live") ? "AO VIVO" : "")).trim();
  $("player-subtitle").textContent = subtitle;
  $("player-subtitle").hidden = !subtitle;
  const box = $("avplay-container");
  box.innerHTML = "";
  video = document.createElement("video");
  video.autoplay = true;
  video.playsInline = true;
  video.controls = false;
  video.preload = "auto";
  video.style.cssText = "width:100%;height:100%;object-fit:contain;background:#000";
  box.appendChild(video);

  video.addEventListener("loadedmetadata", () => {
    if (Number.isFinite(video.duration)) duration = video.duration;
    if (position > 0 && duration > 0) {
      try { video.currentTime = Math.min(position, Math.max(0, duration - 1)); } catch (_) {}
    }
    ui();
  });
  video.addEventListener("loadeddata", () => { if (!playing) setLoading(true, "Preparando reprodução…"); });
  video.addEventListener("timeupdate", () => { position = video.currentTime || 0; ui(); });
  video.addEventListener("play", () => { playing = true; ui(); });
  video.addEventListener("playing", () => {
    playing = true;
    playerReady = true;
    setLoading(false);
    $("player-ui")?.classList.add("visible");
    if (firstPlay) {
      firstPlay = false;
      Focus.refreshFocusables($("screen-player"));
      Focus.focusElement($("player-back"), false);
    }
    showUI();
  });
  video.addEventListener("waiting", () => { if (playerReady) setLoading(true, "Carregando vídeo…"); });
  video.addEventListener("seeking", () => { if (playerReady) setLoading(true, "Buscando trecho…"); });
  video.addEventListener("seeked", () => { if (!video.paused) setLoading(true, "Retomando reprodução…"); });
  video.addEventListener("pause", () => { playing = false; ui(); if (playerReady) { setLoading(false); $("player-ui")?.classList.add("visible"); } });
  video.addEventListener("error", () => {
    console.error("Video", video?.error);
    setLoading(false);
    $("player-subtitle").textContent = "Não foi possível reproduzir este stream.";
    $("player-subtitle").hidden = false;
    Focus.refreshFocusables($("screen-player"));
    Focus.focusElement($("player-back"), false);
  });
  video.addEventListener("ended", () => { playing = false; progress().finally(close); });
  attach(url);
  video.play().catch(() => {});
  loop();
  ui();
}

export function togglePlayPause() {
  if (!video) return;
  if (video.paused) video.play().catch(() => {});
  else video.pause();
  showUI();
}

export function seek(delta) {
  if (!video || !duration) return;
  seekTo(position + delta);
}

export function seekToRatio(ratio) {
  if (!duration) return;
  seekTo(duration * Math.max(0, Math.min(1, ratio)));
}

function focusPause() {
  seekPreview = null;
  ui();
  Focus.refreshFocusables($("screen-player"));
  Focus.focusElement($("player-playpause"));
  showUI();
}

export function handleRemoteKey(event) {
  if (!isPlayerOpen()) return false;
  const key = event.keyCode || event.which;
  const name = event.key;
  const left = key === 37 || name === "ArrowLeft";
  const right = key === 39 || name === "ArrowRight";
  const up = key === 38 || name === "ArrowUp";
  const down = key === 40 || name === "ArrowDown";
  const enter = key === 13 || key === 23 || key === 32 || name === "Enter" || name === "OK";
  const back = key === 8 || key === 27 || key === 10009 || name === "Escape" || name === "Backspace" || name === "Return";
  const playPause = key === 179 || key === 415 || key === 19;
  const current = currentFocus();
  const consume = () => { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation?.(); };

  if (playPause) { consume(); togglePlayPause(); return true; }
  if (back) {
    consume();
    if (isProgressFocused() || seekPreview !== null) focusPause();
    else if (current?.id === "player-playpause") Focus.focusElement($("player-back"));
    else close();
    return true;
  }
  if (left || right) {
    consume();
    if (isProgressFocused() && duration) {
      const base = seekPreview ?? position;
      const step = Math.max(5, Math.round(duration / 100));
      seekPreview = Math.max(0, Math.min(duration, base + (left ? -step : step)));
      ui(); showUI();
    } else if (current?.id === "player-playpause" && right) {
      Focus.focusElement($("player-progress-bar")); showUI();
    } else if (current?.id === "player-back" && down) {
      Focus.focusElement($("player-playpause"));
    } else if (current?.id === "player-playpause" && left) {
      Focus.focusElement($("player-back")); showUI();
    }
    return true;
  }
  if (up || down) {
    consume();
    if (current?.id === "player-progress-bar" && down) Focus.focusElement($("player-playpause"));
    else if (current?.id === "player-playpause" && up) Focus.focusElement($("player-back"));
    else if (current?.id === "player-back" && down) Focus.focusElement($("player-playpause"));
    showUI();
    return true;
  }
  if (enter) {
    consume();
    if (isProgressFocused()) {
      if (seekPreview !== null) seekTo(seekPreview);
      else togglePlayPause();
    } else if (current?.id === "player-back") close();
    else togglePlayPause();
    showUI();
    return true;
  }
  return false;
}

export function getPosition() { return video?.currentTime ?? position; }
export function getDuration() { return duration; }
export function close() {
  progress();
  clearInterval(timer);
  clearTimeout(hideTimer);
  try { hls?.destroy(); } catch (_) {}
  try { dash?.reset(); } catch (_) {}
  hls = null;
  dash = null;
  if (video) {
    try { video.pause(); video.removeAttribute("src"); video.load(); } catch (_) {}
    video = null;
  }
  if ($("avplay-container")) $("avplay-container").innerHTML = "";
  $("screen-player")?.classList.remove("active");
  setLoading(false);
  $("player-ui")?.classList.remove("visible");
  const callback = onCloseCb;
  onCloseCb = null;
  currentItem = null;
  playing = false;
  playerReady = false;
  seekPreview = null;
  if (callback) callback();
}
export function isPlayerOpen() { return $("screen-player")?.classList.contains("active"); }
export function showPlayerUI() { showUI(); }
