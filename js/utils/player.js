/** Player web: HTML5 <video> + hls.js (m3u8) — substitui o AVPlay da Samsung. */
import { saveProgress, getActiveProfile } from "../api/auth.js";
let video = null, hls = null, currentItem = null, timer = null, hideTimer = null, bound = false;
let playing = false, duration = 0, position = 0, onCloseCb = null, draggingProgress = false;
const $ = (id) => document.getElementById(id);
const fmt = (v) => { v = Math.max(0, Math.floor(v || 0)); const h=Math.floor(v/3600), m=Math.floor(v%3600/60), s=v%60; return h ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}` : `${m}:${String(s).padStart(2,"0")}`; };
function ui(){ const p=duration?Math.min(100,position/duration*100):0; if($("player-progress-fill")) $("player-progress-fill").style.width=`${p}%`; if($("player-progress-knob")) $("player-progress-knob").style.left=`${p}%`; if($("player-time-cur")) $("player-time-cur").textContent=fmt(position); if($("player-time-dur")) $("player-time-dur").textContent=duration?fmt(duration):"AO VIVO"; if($("player-progress-bar")){ $("player-progress-bar").setAttribute("aria-valuenow",String(Math.round(p))); $("player-progress-bar").setAttribute("aria-valuetext",`${fmt(position)} de ${duration?fmt(duration):"ao vivo"}`); } if($("player-playpause")){ $("player-playpause").textContent=playing?"Ⅱ":"▶"; $("player-playpause").setAttribute("aria-label",playing?"Pausar":"Reproduzir"); } if($("player-hint-icon")) $("player-hint-icon").textContent=playing?"Ⅱ":"▶"; if($("player-center-hint")) $("player-center-hint").setAttribute("aria-label",playing?"Pausar":"Reproduzir"); }
function hint(icon){ const e=$("player-center-hint"), i=$("player-hint-icon"); if(!e)return; i.textContent=icon; e.classList.add("show"); clearTimeout(e._t); e._t=setTimeout(()=>e.classList.remove("show"),700); }
function showUI(){ const e=$("player-ui"); e?.classList.add("visible"); clearTimeout(hideTimer); hideTimer=setTimeout(()=>{if(playing)e?.classList.remove("visible")},5000); }
async function progress(){ if(!currentItem||position<5||!duration)return; const p=getActiveProfile(); if(!p?.id)return; try{await saveProgress(p.id,{contentId:currentItem.contentId||currentItem.url||currentItem.link||currentItem.id||currentItem.slug,title:currentItem.title,thumb:currentItem.poster||currentItem.thumb,contentType:currentItem.contentType||((currentItem.type==="serie"||currentItem.type==="series")?"series":"movie"),positionSeconds:Math.min(Math.floor(position),Math.floor(duration)),durationSeconds:Math.floor(duration),slug:currentItem.slug||currentItem.url||currentItem.id||""})}catch(_){} }
function loop(){ clearInterval(timer); timer=setInterval(()=>{ if(!video)return; position=video.currentTime||0; if(isFinite(video.duration))duration=video.duration; ui(); if(Math.floor(position)%30===0)progress(); },1000); }
function bind(){
  if(bound)return; bound=true;
  const screen=$("screen-player"), bar=$("player-progress-bar");
  screen?.addEventListener("mousemove",showUI);
  screen?.addEventListener("pointerdown",showUI);
  screen?.addEventListener("click",(e)=>{ if(e.target.closest?.("#player-center-hint")){togglePlayPause();return} if(e.target===$("player-ui")||e.target===$("avplay-container")||e.target===video){ togglePlayPause(); } });
  const seekFromPointer=(e)=>{ if(!duration||!bar)return; const r=bar.getBoundingClientRect(); if(r.width>0)seekToRatio((e.clientX-r.left)/r.width,true); };
  bar?.addEventListener("pointerdown",(e)=>{ if(!duration)return; draggingProgress=true; showUI(); try{bar.setPointerCapture?.(e.pointerId)}catch(_){} seekFromPointer(e); e.preventDefault(); });
  bar?.addEventListener("pointermove",(e)=>{ if(draggingProgress)seekFromPointer(e); });
  const stopDragging=()=>{draggingProgress=false};
  bar?.addEventListener("pointerup",stopDragging);
  bar?.addEventListener("pointercancel",stopDragging);
  bar?.addEventListener("lostpointercapture",stopDragging);
  bar?.addEventListener("click",(e)=>{ if(!duration)return; seekFromPointer(e); });
}
function attach(url){
  const isHls=/\.m3u8(\?|$)/i.test(url);
  if(isHls&&window.Hls&&window.Hls.isSupported()&&!video.canPlayType("application/vnd.apple.mpegurl")){
    hls=new window.Hls({enableWorker:true}); hls.loadSource(url); hls.attachMedia(video);
    hls.on(window.Hls.Events.ERROR,(_,d)=>{ if(d?.fatal){ console.error("HLS",d); hint("⚠"); } });
  } else video.src=url;
}
function fitSmallVideo(){
  if(!video)return;
  const sourceWidth=Number(video.videoWidth||0),sourceHeight=Number(video.videoHeight||0),box=$("avplay-container");
  const boxWidth=Number(box?.clientWidth||window.innerWidth||0),boxHeight=Number(box?.clientHeight||window.innerHeight||0);
  if(!sourceWidth||!sourceHeight||!boxWidth||!boxHeight)return;
  const lowResolution=sourceWidth<960||sourceHeight<540;
  const sourceRatio=sourceWidth/sourceHeight,boxRatio=boxWidth/boxHeight;
  const mismatchedRatio=Math.abs(sourceRatio-boxRatio)/boxRatio>.14;
  video.style.objectFit=lowResolution&&mismatchedRatio?"cover":"contain";
  video.dataset.fitMode=video.style.objectFit;
}
export function openPlayer(item,url,{startPosition=0,onClose}={}){
  currentItem=item; onCloseCb=onClose||null; position=startPosition||0; duration=0; playing=false; bind();
  document.querySelectorAll(".screen").forEach(s=>s.classList.remove("active"));
  $("screen-player")?.classList.add("active");
  let displayTitle=String(item?.title||item?.nome||"").trim();
  let displaySubtitle=String(item?.liveMeta||item?.episodeLabel||item?.subtitle||"").trim();
  const episodeTag=displayTitle.match(/^(.*?)\s*[·•–-]\s*T(\d+)\s*E(\d+)\s*$/i);
  if(episodeTag){ displayTitle=episodeTag[1].trim(); displaySubtitle=`Temporada ${episodeTag[2]} • Episódio ${episodeTag[3]}`; }
  else {
    const season=item?.seasonNumber??item?.season??item?.temporada;
    const episode=item?.episodeNumber??item?.episode??item?.episodio;
    if(season!=null&&episode!=null)displaySubtitle=`Temporada ${season} • Episódio ${episode}`;
    else if(!displaySubtitle&&(item?.type==="live"||item?.contentType==="live"))displaySubtitle="AO VIVO";
  }
  $("player-title").textContent=displayTitle;
  $("player-subtitle").textContent=displaySubtitle;
  $("player-subtitle").hidden=!displaySubtitle;
  draggingProgress=false;
  const box=$("avplay-container"); box.innerHTML="";
  video=document.createElement("video"); video.autoplay=true; video.playsInline=true; video.controls=false;
  video.style.cssText="width:100%;height:100%;object-fit:contain;background:#000";
  box.appendChild(video);
  video.addEventListener("loadedmetadata",()=>{ if(isFinite(video.duration))duration=video.duration; if(startPosition)video.currentTime=startPosition; fitSmallVideo(); ui(); });
  video.addEventListener("timeupdate",()=>{ position=video.currentTime||0; ui(); });
  video.addEventListener("play",()=>{ playing=true; ui(); });
  video.addEventListener("pause",()=>{ playing=false; ui(); showUI(); });
  video.addEventListener("error",()=>{ console.error("Video",video?.error); hint("⚠"); });
  video.addEventListener("ended",()=>{ playing=false; progress().finally(close); });
  attach(url); video.play().catch(()=>{}); loop(); showUI(); ui();
}
export function togglePlayPause(){ if(!video)return; if(video.paused){video.play().catch(()=>{});playing=true}else{video.pause();playing=false} ui(); hint(playing?"⏸":"▶"); showUI(); }
export function seek(delta){ if(!video)return; const target=Math.max(0,Math.min(duration||999999,position+delta)); video.currentTime=target; position=target; ui(); hint(delta<0?"⏪":"⏩"); showUI(); }
export function seekToRatio(r,silent=false){ const target=duration*Math.max(0,Math.min(1,r)); if(silent){ if(!video||!duration)return; video.currentTime=target; position=target; ui(); showUI(); return; } seek(target-position); }
export function toggleFullscreen(){ try{ document.fullscreenElement?document.exitFullscreen():$("screen-player")?.requestFullscreen(); }catch(_){} }
export function getPosition(){return position} export function getDuration(){return duration}
export function close(){
  progress(); clearInterval(timer); clearTimeout(hideTimer);
  try{ if(document.fullscreenElement)document.exitFullscreen(); }catch(_){}
  try{ hls?.destroy(); hls=null; if(video){ video.pause(); video.removeAttribute("src"); video.load(); video=null; } }catch(_){}
  $("avplay-container").innerHTML=""; $("screen-player")?.classList.remove("active");
  const cb=onCloseCb; onCloseCb=null; currentItem=null; playing=false; if(cb)cb();
}
export function isPlayerOpen(){return $("screen-player")?.classList.contains("active")}
export function showPlayerUI(){showUI()}
