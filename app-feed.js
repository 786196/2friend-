// ==========================================
// 2friend — app-feed.js (Complete Final: Real Worker Endpoints + R2 /media/ + Stories + Full-Width Fix)
// ==========================================

// 1. CSS Override (!important से होम पेज फ़ुल-स्क्रीन फ़िक्स)
(function forceHomeFeedLayoutFix() {
  if (document.getElementById("tf-layout-fix-style")) return;
  const style = document.createElement("style");
  style.id = "tf-layout-fix-style";
  style.innerHTML = `
    #storiesBarContainer {
      display: flex !important;
      flex-direction: row !important;
      align-items: center !important;
      gap: 12px !important;
      padding: 10px 12px !important;
      overflow-x: auto !important;
      background: #0b0c10 !important;
      border-bottom: 1px solid #1f2937 !important;
      width: 100% !important;
      box-sizing: border-box !important;
    }
    #reelsFeedContainer {
      display: block !important;
      width: 100% !important;
      height: calc(100vh - 190px) !important;
      min-height: 460px !important;
      overflow-y: auto !important;
      overflow-x: hidden !important;
      scroll-snap-type: y mandatory !important;
      position: relative !important;
      background: #000 !important;
      padding: 0 !important;
      margin: 0 !important;
      box-sizing: border-box !important;
    }
    #reelsFeedContainer .reel-slide {
      display: block !important;
      position: relative !important;
      width: 100% !important;
      min-width: 100% !important;
      max-width: 100% !important;
      height: 100% !important;
      min-height: 100% !important;
      overflow: hidden !important;
      background: #000 !important;
      scroll-snap-align: start !important;
      box-sizing: border-box !important;
    }
    #reelsFeedContainer .reel-slide video,
    #reelsFeedContainer .reel-video {
      position: absolute !important;
      top: 0 !important;
      left: 0 !important;
      width: 100% !important;
      height: 100% !important;
      object-fit: cover !important;
      display: block !important;
      margin: 0 !important;
    }
    #reelsFeedContainer .play-pause-overlay {
      position: absolute !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      z-index: 3 !important;
    }
    #reelsFeedContainer .reel-info {
      position: absolute !important;
      left: 14px !important;
      bottom: 24px !important;
      right: 76px !important;
      width: auto !important;
      z-index: 5 !important;
      color: #fff !important;
      text-shadow: 0 1px 4px rgba(0,0,0,0.85) !important;
    }
    #reelsFeedContainer .reel-actions {
      position: absolute !important;
      right: 12px !important;
      bottom: 28px !important;
      width: auto !important;
      z-index: 6 !important;
      display: flex !important;
      flex-direction: column !important;
      gap: 14px !important;
      align-items: center !important;
    }
  `;
  document.head.appendChild(style);
})();

// वीडियो नियम और कॉन्फ़िगरेशन (पुरानी app.js से)
const TF_API_BASE = (typeof API_BASE !== "undefined" && API_BASE) ? API_BASE : "https://still-star-01fc.sanchirawat786.workers.dev";
const TF_MAX_PRELOAD = (typeof MAX_PRELOAD_VIDEOS !== "undefined") ? MAX_PRELOAD_VIDEOS : 2;
const TF_MAX_DURATION_SEC = (typeof MAX_VIDEO_DURATION_SEC !== "undefined") ? MAX_VIDEO_DURATION_SEC : 60;
const TF_MAX_UPLOAD_MB = (typeof MAX_UPLOAD_SIZE_MB !== "undefined") ? MAX_UPLOAD_SIZE_MB : 50;
const TF_CACHE_KEY = (typeof SERVER_FEED_CACHE_KEY !== "undefined") ? SERVER_FEED_CACHE_KEY : "2friend_server_feed_cache_v1";
const TF_CACHE_TTL_MS = 90 * 1000;

let serverFeedFetchPromise = null;
let isFeedFullscreenMode = false;
let selectedUploadAudioMixMode = "both";

function isFourDaysAdEligible() {
  try {
    let firstUsed = Number(localStorage.getItem(FIRST_USED_AT_KEY) || 0);
    if (!firstUsed || !Number.isFinite(firstUsed)) {
      firstUsed = Date.now();
      localStorage.setItem(FIRST_USED_AT_KEY, String(firstUsed));
    }
    return true;
  } catch (e) {
    return true;
  }
}

function applyFourDayAdVisibility() {
  const eligible = isFourDaysAdEligible();
  document.querySelectorAll('.ad-banner-strip, .reel-bottom-ad-bar, .story-inline-ad-card').forEach(el => {
    el.style.display = eligible ? '' : 'none';
  });
}

// असली URL बनाने वाला नियम (r2_key -> /media/)
function resolvePlayableVideoUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("blob:") || s.startsWith("data:")) return s;
  if (s.startsWith("/")) return `${TF_API_BASE}${s}`;
  return `${TF_API_BASE}/${s}`;
}

function resolveFeedItemVideoUrl(item) {
  if (!item || typeof item !== "object") return "";
  const directUrl = item.video_url || item.url || item.videoUrl || item.r2Url || item.fileUrl || item.src || item.media_url || item.mediaUrl;
  if (directUrl) return resolvePlayableVideoUrl(directUrl);
  const r2Key = String(item.r2_key || item.r2Key || item.key || "").trim().replace(/^\/+/, "");
  if (!r2Key) return "";
  const safeKey = r2Key.split("/").map(part => encodeURIComponent(part)).join("/");
  return resolvePlayableVideoUrl(`/media/${safeKey}`);
}

function isStoryItem(item) {
  if (!item || typeof item !== "object") return false;
  return (
    item.is_story === 1 || item.is_story === "1" || item.is_story === true || item.isStory === true ||
    String(item.type || "").toLowerCase() === "story" ||
    String(item.kind || "").toLowerCase() === "story" ||
    String(item.r2_key || item.r2Key || "").toLowerCase().includes("stories/") ||
    String(item.caption || "").includes("__STORY_ONLY__")
  );
}

// रॉयल्टी-फ़्री ऑडियो कंट्रोल
const ROYALTY_FREE_CATALOG = {
  none: { label: "Original Audio (Copyright-Free)", type: "none" },
  track_desh_beats: { label: "Desh Ki Dhadkan (Copyright-Free)", type: "melody", notes: [261.63, 329.63, 392.00, 523.25, 392.00, 329.63], tempoMs: 360, wave: "triangle" },
  track_happy_vlog: { label: "Khushiyon Ka Safar (Copyright-Free)", type: "melody", notes: [293.66, 369.99, 440.00, 587.33, 440.00, 369.99], tempoMs: 320, wave: "sine" },
  track_emotional_flute: { label: "Shant Bansuri Dhun (Copyright-Free)", type: "melody", notes: [329.63, 392.00, 493.88, 587.33, 493.88, 392.00], tempoMs: 520, wave: "sine" },
  track_motivational: { label: "Jeet Ki Udaan (Motivational Tune)", type: "melody", notes: [220.00, 277.18, 329.63, 440.00, 554.37, 440.00], tempoMs: 300, wave: "triangle" },
  dialogue_shukriya: { label: "Dil Se Shukriya Dosto! (Royalty-Free)", type: "dialogue", speechText: "Dil se shukriya dosto, 2friend par judne ke liye!" },
  dialogue_namaste: { label: "Namaste India, Swagat Hai 2friend Par!", type: "dialogue", speechText: "Namaste India, swagat hai 2friend par!" }
};

let activeSynthCtx = null;
let activeSynthTimer = null;
let activePlayingTrackId = "none";

function stopRoyaltyFreeAudio() {
  if (activeSynthTimer) { clearInterval(activeSynthTimer); activeSynthTimer = null; }
  if (activeSynthCtx) { try { activeSynthCtx.close(); } catch (e) {} activeSynthCtx = null; }
  if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  activePlayingTrackId = "none";
}

function startRoyaltyFreeAudio(trackId, volumeLevel = 0.22) {
  stopRoyaltyFreeAudio();
  const spec = ROYALTY_FREE_CATALOG[trackId];
  if (!spec || spec.type === "none") return;
  activePlayingTrackId = trackId;
  if (spec.type === "dialogue" && "speechSynthesis" in window) {
    try {
      const utter = new SpeechSynthesisUtterance(spec.speechText);
      utter.lang = "hi-IN"; utter.rate = 0.96; utter.volume = Math.min(1, Math.max(0.2, volumeLevel * 2.5));
      window.speechSynthesis.speak(utter);
    } catch (e) {}
    return;
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx(); activeSynthCtx = ctx;
    let step = 0;
    const playNote = () => {
      if (!activeSynthCtx || activeSynthCtx.state === "closed") return;
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.type = spec.wave || "sine";
      osc.frequency.setValueAtTime(spec.notes[step % spec.notes.length], ctx.currentTime);
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.02, volumeLevel), ctx.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (spec.tempoMs / 1000) * 0.9);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + (spec.tempoMs / 1000) * 0.95);
      step++;
    };
    playNote();
    activeSynthTimer = setInterval(playNote, spec.tempoMs || 380);
  } catch (e) {}
}

function enterFeedFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  isFeedFullscreenMode = true;
  feed.classList.add("tf-feed-fullscreen");
}

function exitFeedFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  isFeedFullscreenMode = false;
  if (feed) feed.classList.remove("tf-feed-fullscreen");
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

function handleSingleTapFullscreen(event, videoId, ctrlId, spkId) {
  if (event) event.stopPropagation();
  togglePlayPauseOnly(videoId, ctrlId, spkId);
}

function syncSlideOverlayAudio(slide, video) {
  if (!slide || !video) return;
  const trackId = slide.dataset.audioTrack || "none";
  const audioMode = slide.dataset.audioMode || "both";
  if (!trackId || trackId === "none") {
    stopRoyaltyFreeAudio();
    video.muted = typeof userPrefersMuted !== "undefined" ? userPrefersMuted : false;
    return;
  }
  if ((typeof userPrefersMuted !== "undefined" && userPrefersMuted) || video.paused) {
    stopRoyaltyFreeAudio();
    video.muted = true;
    return;
  }
  if (audioMode === "music_only") {
    video.muted = true;
    if (activePlayingTrackId !== trackId) startRoyaltyFreeAudio(trackId, 0.28);
  } else {
    video.muted = false; video.volume = 1.0;
    if (activePlayingTrackId !== trackId) startRoyaltyFreeAudio(trackId, 0.14);
  }
}

function togglePlayPauseOnly(videoId, ctrlId, spkId) {
  const video = document.getElementById(videoId);
  const ctrl = document.getElementById(ctrlId);
  const spk = document.getElementById(spkId);
  const slide = video ? video.closest(".reel-slide") : null;
  if (!video || !ctrl) return;

  if (video.paused || video.ended) {
    document.querySelectorAll("#reelsFeedContainer video").forEach(v => {
      if (v.id !== videoId) {
        v.pause();
        const otherCtrl = v.closest(".reel-slide")?.querySelector(".play-pause-overlay");
        if (otherCtrl) otherCtrl.style.display = "flex";
      }
    });
    if (video.ended || video.currentTime >= TF_MAX_DURATION_SEC) video.currentTime = 0;
    if (!video.getAttribute("src") && video.dataset.videoSrc) { video.src = video.dataset.videoSrc; video.load(); }
    video.muted = typeof userPrefersMuted !== "undefined" ? userPrefersMuted : false;
    if (!video.muted) video.volume = 1.0;
    if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
    video.play().then(() => { ctrl.style.display = "none"; syncSlideOverlayAudio(slide, video); }).catch(() => {
      video.muted = true; if (spk) spk.innerText = "🔇";
      video.play().then(() => { ctrl.style.display = "none"; }).catch(() => { ctrl.style.display = "flex"; });
    });
  } else {
    video.pause();
    stopRoyaltyFreeAudio();
    ctrl.style.display = "flex";
  }
}

async function shareReel(reelId, videoId) {
  const slide = document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  const desc = slide?.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
  const vid = document.getElementById(videoId);
  const rawCand = (vid && (vid.currentSrc || vid.dataset.videoSrc)) || "";
  const shareUrl = (rawCand && !rawCand.startsWith("blob:")) ? rawCand : "https://2friend.app";
  if (navigator.share) { try { await navigator.share({ title: "2friend Video", text: desc, url: shareUrl }); return; } catch (e) {} }
  if (navigator.clipboard && navigator.clipboard.writeText) { try { await navigator.clipboard.writeText(shareUrl); showAppToast("वीडियो लिंक कॉपी हो गया है!"); return; } catch (e) {} }
  showAppToast("लिंक: " + shareUrl);
}

// ==========================================
// 2. होम पेज के ऊपर गोलाकार स्टोरी बार (/api/stories से भी सिंक)
// ==========================================
function renderStoriesBar(extraStories = []) {
  const bar = document.getElementById("storiesBarContainer");
  if (!bar) return;

  const currentUser = resolvePublicDisplayName(window.loggedInUser || "User");
  const allVideos = Array.isArray(window.__twofriendAllVideos) ? window.__twofriendAllVideos : [];
  const stories = [...extraStories, ...allVideos.filter(isStoryItem)];

  const seen = new Set();
  const uniqueStories = stories.filter(s => {
    const key = String(s.id || resolveFeedItemVideoUrl(s) || "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  let html = `
    <div class="story-item" onclick="if(typeof openStoryCreator==='function') openStoryCreator();" style="display:flex; flex-direction:column; align-items:center; gap:4px; cursor:pointer; flex-shrink:0;">
      <div style="width:62px; height:62px; border-radius:50%; border:2px dashed #4ade80; display:flex; align-items:center; justify-content:center; font-size:24px; color:#4ade80; background:#14161f;">+</div>
      <span style="font-size:11px; color:#e5e7eb; max-width:68px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Your Story</span>
    </div>
  `;

  uniqueStories.forEach((s) => {
    const author = resolvePublicDisplayName(s.display_name || s.author || s.user || s.username || currentUser);
    const initials = author.slice(0, 2).toUpperCase();
    const src = resolveFeedItemVideoUrl(s);
    const cap = String(s.caption || s.text || "").replace(/'/g, "");
    html += `
      <div class="story-item" onclick="if(typeof openStoryModalWithData==='function') openStoryModalWithData('${src}', '${author}', '${cap}');" style="display:flex; flex-direction:column; align-items:center; gap:4px; cursor:pointer; flex-shrink:0;">
        <div style="width:62px; height:62px; border-radius:50%; padding:2px; background:linear-gradient(45deg,#ff2a6d,#f59e0b); display:flex; align-items:center; justify-content:center;">
          <div style="width:100%; height:100%; border-radius:50%; background:#111; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:14px;">${initials}</div>
        </div>
        <span style="font-size:11px; color:#e5e7eb; max-width:68px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${author}</span>
      </div>
    `;
  });

  bar.innerHTML = html;
}

// ==========================================
// 3. होम पेज वीडियो फ़ीड रेंडर करना
// ==========================================
function renderVideosIntoHomeFeed(videos) {
  const container = document.getElementById("reelsFeedContainer");
  if (!container) return;

  const allList = Array.isArray(videos) ? videos : [];
  const reelsOnly = allList.filter(v => !isStoryItem(v));

  if (reelsOnly.length === 0) {
    container.innerHTML = `
      <div id="reelsFeedEmptyState" style="width:100%; height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:24px; color:#9ca3af; gap:10px; box-sizing:border-box;">
        <div style="font-size:36px;">🎬</div>
        <div style="font-size:15px; font-weight:700; color:#f3f4f6;">अभी कोई वीडियो नहीं है</div>
        <div style="font-size:12.5px; max-width:260px;">स्टोरी ऊपर गोलाकार बार में दिख रही हैं। नया वीडियो जोड़ने के लिए <strong>+</strong> दबाएं।</div>
      </div>`;
    renderVideosIntoProfileGrid(allList);
    return;
  }

  container.innerHTML = "";
  reelsOnly.forEach((v, idx) => {
    const reelId = String(v.id || v.reelId || v.videoId || ("vid_" + idx));
    const author = resolvePublicDisplayName(v.display_name || v.author || v.username || v.user || v.uploader || "User");
    const caption = String(v.caption || v.description || v.title || "2friend Reel #2friend");
    const videoSrc = resolveFeedItemVideoUrl(v);
    if (!videoSrc) return;

    const vidId = `reelVid_${idx}`;
    const ctrlId = `reelCtrl_${idx}`;
    const spkId = `reelSpk_${idx}`;

    const slide = document.createElement("div");
    slide.className = "reel-slide";
    slide.dataset.reelId = reelId;
    slide.dataset.author = author;
    slide.dataset.audioTrack = v.audioTrack || v.audio_track || "none";
    slide.dataset.audioMode = v.audioMode || v.audio_mode || "both";

    slide.innerHTML = `
      <video id="${vidId}" class="reel-video" data-video-src="${videoSrc}" src="${idx < TF_MAX_PRELOAD ? videoSrc : ""}" playsinline webkit-playsinline loop preload="${idx < TF_MAX_PRELOAD ? "metadata" : "none"}" onclick="handleSingleTapFullscreen(event, '${vidId}', '${ctrlId}', '${spkId}')"></video>
      <div id="${ctrlId}" class="play-pause-overlay" style="font-size:48px; color:#fff; background:rgba(0,0,0,0.18); cursor:pointer;" onclick="togglePlayPauseOnly('${vidId}', '${ctrlId}', '${spkId}')">▶</div>
      <div class="reel-info">
        <div class="reel-author-row" style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
          <strong class="reel-author" style="font-size:15px;">${author}</strong>
          <button type="button" class="follow-chip" style="background:#ff2a6d;color:#fff;border:none;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:700;">Follow</button>
        </div>
        <div class="reel-desc" style="font-size:13px;">${caption}</div>
      </div>
      <div class="reel-actions">
        <button type="button" id="${spkId}" class="reel-action-btn" style="background:rgba(0,0,0,0.5);border:none;border-radius:50%;width:42px;height:42px;color:#fff;font-size:18px;" onclick="togglePlayPauseOnly('${vidId}', '${ctrlId}', '${spkId}')">🔊</button>
        <button type="button" class="reel-action-btn" style="background:rgba(0,0,0,0.5);border:none;border-radius:50%;width:42px;height:42px;color:#fff;font-size:18px;" onclick="shareReel('${reelId}', '${vidId}')">↗</button>
      </div>
    `;
    container.appendChild(slide);
  });

  renderVideosIntoProfileGrid(allList);
}

// प्रोफ़ाइल ग्रिड अपडेट करना
function renderVideosIntoProfileGrid(videos) {
  const activeUser = resolvePublicDisplayName(window.viewingProfileUser || window.loggedInUser || "User");
  const isFounder = isFounderAccount(activeUser);
  const myVideos = videos.filter(v => resolvePublicDisplayName(v.display_name || v.author || v.user || v.username || "") === activeUser);

  const postCountEl = document.getElementById("userPostCount");
  const ownCountEl = document.getElementById("profileOwnVideosCount");
  const ownListEl = document.getElementById("profileOwnVideosList");

  if (postCountEl) postCountEl.innerText = String(myVideos.length);
  if (ownCountEl) ownCountEl.innerText = String(myVideos.length);

  if (ownListEl) {
    ownListEl.innerHTML = "";
    if (myVideos.length === 0) {
      ownListEl.innerHTML = `<div style="font-size:12px; color:#888; padding:8px 0;">अभी कोई वीडियो अपलोड नहीं किया गया है।</div>`;
    } else {
      myVideos.forEach(v => {
        const src = resolveFeedItemVideoUrl(v);
        const card = document.createElement("div");
        card.style.cssText = "background:#111; border:1px solid #262626; border-radius:10px; overflow:hidden;";
        card.innerHTML = `<video src="${src}" playsinline muted preload="metadata" style="width:100%; height:140px; object-fit:cover; display:block;"></video>`;
        ownListEl.appendChild(card);
      });
    }
  }

  const dlCountEl = document.getElementById("profileDownloadedVideosCount");
  const dlListEl = document.getElementById("profileDownloadedVideosList");
  if (isFounder && dlCountEl && dlListEl) {
    dlCountEl.innerText = String(videos.length);
    dlListEl.innerHTML = "";
    videos.forEach(v => {
      const src = resolveFeedItemVideoUrl(v);
      const card = document.createElement("div");
      card.style.cssText = "background:#111; border:1px solid #262626; border-radius:10px; overflow:hidden;";
      card.innerHTML = `<video src="${src}" playsinline muted preload="metadata" style="width:100%; height:120px; object-fit:cover; display:block;"></video>`;
      dlListEl.appendChild(card);
    });
  }
}

// ==========================================
// 4. असली Worker से सारे वीडियो और स्टोरी लाना (?limit=100&offset=0 & has_more)
// ==========================================
function invalidateServerFeedCache() {
  try { localStorage.removeItem(TF_CACHE_KEY); } catch (e) {}
}

async function fetchServerFeedReels(forceRefresh = false) {
  let cached = null;
  try {
    const c = JSON.parse(localStorage.getItem(TF_CACHE_KEY) || "null");
    if (c && Array.isArray(c.items)) cached = c;
  } catch (e) {}

  if (!forceRefresh && cached && Number(cached.savedAt || 0) + TF_CACHE_TTL_MS > Date.now()) {
    return cached.items;
  }
  if (serverFeedFetchPromise) return serverFeedFetchPromise;

  serverFeedFetchPromise = (async () => {
    const endpoints = ["/api/feed", "/api/videos", "/api/reels"];
    const merged = [];
    const seenKeys = new Set();

    for (const ep of endpoints) {
      let offset = 0;
      let keepGoing = true;
      while (keepGoing && merged.length < 200) {
        const res = await safeWorkerFetch(`${ep}?limit=100&offset=${offset}`);
        if (!res.ok || !res.data || typeof res.data !== "object") break;
        const data = res.data;
        const list = Array.isArray(data)
          ? data
          : (Array.isArray(data.reels) ? data.reels
          : (Array.isArray(data.videos) ? data.videos
          : (Array.isArray(data.feed) ? data.feed
          : (Array.isArray(data.items) ? data.items
          : (Array.isArray(data.results) ? data.results
          : (Array.isArray(data.data) ? data.data : []))))));

        list.forEach(item => {
          if (!item || typeof item !== "object") return;
          const url = resolveFeedItemVideoUrl(item);
          const key = String(item.id || item.reelId || item.videoId || url);
          if (!key || seenKeys.has(key)) return;
          seenKeys.add(key);
          merged.push(item);
        });

        if (data.has_more === true && list.length > 0) offset += list.length;
        else keepGoing = false;
      }
    }

    if (merged.length > 0) {
      merged.sort((a, b) => Number(b.created_at || b.createdAt || b.timestamp || 0) - Number(a.created_at || a.createdAt || a.timestamp || 0));
      try { localStorage.setItem(TF_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), items: merged.slice(0, 200) })); } catch (e) {}
      return merged;
    }
    return cached && Array.isArray(cached.items) ? cached.items : [];
  })();

  try {
    return await serverFeedFetchPromise;
  } finally {
    serverFeedFetchPromise = null;
  }
}

async function syncFeedFromD1AndR2() {
  const allVideos = await fetchServerFeedReels(true);
  window.__twofriendAllVideos = allVideos;

  // अलग से /api/stories से भी स्टोरी लाएं
  let serverStories = [];
  const stRes = await safeWorkerFetch("/api/stories");
  if (stRes.ok && stRes.data && Array.isArray(stRes.data.stories)) {
    serverStories = stRes.data.stories;
  }

  renderStoriesBar(serverStories);
  renderVideosIntoHomeFeed(allVideos);
  return allVideos;
}

window.addEventListener("load", () => {
  syncFeedFromD1AndR2();
});
