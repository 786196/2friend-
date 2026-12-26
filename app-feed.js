// ==========================================
// 2friend — app-feed.js (Complete Hardened: No Stuck Loader + Local Fallback + Stories + Full-Width Fix)
// ==========================================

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

const TF_API_BASE = (typeof API_BASE !== "undefined" && API_BASE) ? API_BASE : "https://still-star-01fc.sanchirawat786.workers.dev";
const TF_MAX_PRELOAD = (typeof MAX_PRELOAD_VIDEOS !== "undefined") ? MAX_PRELOAD_VIDEOS : 2;
const TF_MAX_DURATION_SEC = (typeof MAX_VIDEO_DURATION_SEC !== "undefined") ? MAX_VIDEO_DURATION_SEC : 60;
const TF_CACHE_KEY = (typeof SERVER_FEED_CACHE_KEY !== "undefined") ? SERVER_FEED_CACHE_KEY : "2friend_server_feed_cache_v1";
const TF_CACHE_TTL_MS = 90 * 1000;
const TF_FIRST_USED_KEY = (typeof FIRST_USED_AT_KEY !== "undefined") ? FIRST_USED_AT_KEY : "2friend_first_used_at_v1";

let tfServerFeedFetchPromise = null;
let isFeedFullscreenMode = false;
let activeFallbackBlobUrls = [];
let tfFeedBooted = false;

function tfEscapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function tfDisplayName(raw) {
  if (typeof resolvePublicDisplayName === "function") return resolvePublicDisplayName(raw);
  const s = String(raw || "").trim();
  return s || "User";
}

function tfIsFounder(name) {
  if (typeof isFounderAccount === "function") return isFounderAccount(name);
  return String(name || "").trim().toLowerCase() === "2friend founder";
}

function tfToast(msg) {
  if (typeof showAppToast === "function") showAppToast(msg);
}

async function tfSafeFetch(path, options = {}, timeoutMs = 10000) {
  if (typeof safeWorkerFetch === "function") return safeWorkerFetch(path, options, timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${TF_API_BASE}${path}`, { ...options, signal: controller.signal });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function isFourDaysAdEligible() {
  try {
    let firstUsed = Number(localStorage.getItem(TF_FIRST_USED_KEY) || 0);
    if (!firstUsed || !Number.isFinite(firstUsed)) {
      firstUsed = Date.now();
      localStorage.setItem(TF_FIRST_USED_KEY, String(firstUsed));
    }
    return true;
  } catch (e) {
    return true;
  }
}

function applyFourDayAdVisibility() {
  const eligible = isFourDaysAdEligible();
  document.querySelectorAll(".ad-banner-strip, .reel-bottom-ad-bar, .story-inline-ad-card").forEach(el => {
    el.style.display = eligible ? "" : "none";
  });
}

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

function togglePlayPauseOnly(videoId, ctrlId, spkId) {
  const video = document.getElementById(videoId);
  const ctrl = document.getElementById(ctrlId);
  const spk = document.getElementById(spkId);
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
    if (!video.getAttribute("src") && video.dataset.videoSrc) {
      video.src = video.dataset.videoSrc;
      video.load();
    }
    video.muted = typeof userPrefersMuted !== "undefined" ? userPrefersMuted : false;
    if (!video.muted) video.volume = 1.0;
    if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
    video.play().then(() => { ctrl.style.display = "none"; }).catch(() => {
      video.muted = true;
      if (spk) spk.innerText = "🔇";
      video.play().then(() => { ctrl.style.display = "none"; }).catch(() => { ctrl.style.display = "flex"; });
    });
  } else {
    video.pause();
    ctrl.style.display = "flex";
  }
}

async function shareReel(reelId, videoId) {
  const slide = document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  const desc = slide?.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
  const vid = document.getElementById(videoId);
  const rawCand = (vid && (vid.currentSrc || vid.dataset.videoSrc)) || "";
  const shareUrl = (rawCand && !rawCand.startsWith("blob:")) ? rawCand : "https://2friend.app";
  if (navigator.share) {
    try { await navigator.share({ title: "2friend Video", text: desc, url: shareUrl }); return; } catch (e) {}
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(shareUrl); tfToast("वीडियो लिंक कॉपी हो गया है!"); return; } catch (e) {}
  }
  tfToast("लिंक: " + shareUrl);
}

function renderStoriesBar(extraStories = []) {
  const bar = document.getElementById("storiesBarContainer");
  if (!bar) return;

  const currentUser = tfDisplayName(window.loggedInUser || "User");
  const allVideos = Array.isArray(window.__twofriendAllVideos) ? window.__twofriendAllVideos : [];
  const stories = [...extraStories, ...allVideos.filter(isStoryItem)];

  const seen = new Set();
  const uniqueStories = stories.filter(s => {
    const key = String(s.id || resolveFeedItemVideoUrl(s) || "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  bar.innerHTML = "";

  const createItem = document.createElement("div");
  createItem.className = "story-item";
  createItem.style.cssText = "display:flex; flex-direction:column; align-items:center; gap:4px; cursor:pointer; flex-shrink:0;";
  createItem.innerHTML = `
    <div style="width:62px; height:62px; border-radius:50%; border:2px dashed #4ade80; display:flex; align-items:center; justify-content:center; font-size:24px; color:#4ade80; background:#14161f;">+</div>
    <span style="font-size:11px; color:#e5e7eb; max-width:68px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Your Story</span>
  `;
  createItem.addEventListener("click", () => {
    if (typeof openStoryCreator === "function") openStoryCreator();
  });
  bar.appendChild(createItem);

  uniqueStories.forEach((s) => {
    const author = tfDisplayName(s.display_name || s.author || s.user || s.username || currentUser);
    const initials = author.slice(0, 2).toUpperCase();
    const src = resolveFeedItemVideoUrl(s);
    const cap = String(s.caption || s.text || "");

    const item = document.createElement("div");
    item.className = "story-item";
    item.style.cssText = "display:flex; flex-direction:column; align-items:center; gap:4px; cursor:pointer; flex-shrink:0;";
    item.innerHTML = `
      <div style="width:62px; height:62px; border-radius:50%; padding:2px; background:linear-gradient(45deg,#ff2a6d,#f59e0b); display:flex; align-items:center; justify-content:center;">
        <div style="width:100%; height:100%; border-radius:50%; background:#111; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:14px;">${tfEscapeHtml(initials)}</div>
      </div>
      <span style="font-size:11px; color:#e5e7eb; max-width:68px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${tfEscapeHtml(author)}</span>
    `;
    item.addEventListener("click", () => {
      if (typeof openStoryModalWithData === "function") openStoryModalWithData(src, author, cap);
    });
    bar.appendChild(item);
  });
}

function revokeFallbackBlobUrls() {
  activeFallbackBlobUrls.forEach(u => {
    try { URL.revokeObjectURL(u); } catch (e) {}
  });
  activeFallbackBlobUrls = [];
}

async function getLocalVideosFallback() {
  if (typeof loadSavedVideosFromLocalDB !== "function") return [];
  try {
    const rows = await loadSavedVideosFromLocalDB();
    if (!Array.isArray(rows) || rows.length === 0) return [];
    revokeFallbackBlobUrls();
    return rows
      .filter(r => r && r.blob instanceof Blob)
      .map((r, idx) => {
        const blobUrl = URL.createObjectURL(r.blob);
        activeFallbackBlobUrls.push(blobUrl);
        return {
          id: "local-db-" + (r.id || idx),
          url: blobUrl,
          caption: r.caption || "2friend Video",
          author: r.author || window.loggedInUser || "User",
          created_at: r.createdAt || 0,
          type: "video"
        };
      });
  } catch (e) {
    return [];
  }
}

function renderVideosIntoHomeFeed(videos) {
  const container = document.getElementById("reelsFeedContainer");
  if (!container) return;

  const allList = Array.isArray(videos) ? videos : [];
  const reelsOnly = allList.filter(v => !isStoryItem(v) && Boolean(resolveFeedItemVideoUrl(v)));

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
    const author = tfDisplayName(v.display_name || v.author || v.username || v.user || v.uploader || "User");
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

    const video = document.createElement("video");
    video.id = vidId;
    video.className = "reel-video";
    video.dataset.videoSrc = videoSrc;
    if (idx < TF_MAX_PRELOAD) video.src = videoSrc;
    video.playsInline = true;
    video.setAttribute("webkit-playsinline", "");
    video.loop = true;
    video.preload = idx < TF_MAX_PRELOAD ? "metadata" : "none";
    video.addEventListener("click", (e) => handleSingleTapFullscreen(e, vidId, ctrlId, spkId));

    const overlay = document.createElement("div");
    overlay.id = ctrlId;
    overlay.className = "play-pause-overlay";
    overlay.style.cssText = "font-size:48px; color:#fff; background:rgba(0,0,0,0.18); cursor:pointer;";
    overlay.textContent = "▶";
    overlay.addEventListener("click", () => togglePlayPauseOnly(vidId, ctrlId, spkId));

    const info = document.createElement("div");
    info.className = "reel-info";

    const authorRow = document.createElement("div");
    authorRow.className = "reel-author-row";
    authorRow.style.cssText = "display:flex; align-items:center; gap:8px; margin-bottom:4px;";

    const authorEl = document.createElement("strong");
    authorEl.className = "reel-author";
    authorEl.style.fontSize = "15px";
    authorEl.textContent = author;

    const followBtn = document.createElement("button");
    followBtn.type = "button";
    followBtn.className = "follow-chip";
    followBtn.style.cssText = "background:#ff2a6d;color:#fff;border:none;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:700;cursor:pointer;";
    followBtn.textContent = "Follow";
    followBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof toggleFollow === "function") toggleFollow(followBtn, author);
    });

    authorRow.appendChild(authorEl);
    authorRow.appendChild(followBtn);

    const descEl = document.createElement("div");
    descEl.className = "reel-desc";
    descEl.style.fontSize = "13px";
    descEl.textContent = caption;

    info.appendChild(authorRow);
    info.appendChild(descEl);

    const actions = document.createElement("div");
    actions.className = "reel-actions";

    const spkBtn = document.createElement("button");
    spkBtn.type = "button";
    spkBtn.id = spkId;
    spkBtn.className = "reel-action-btn";
    spkBtn.style.cssText = "background:rgba(0,0,0,0.5);border:none;border-radius:50%;width:42px;height:42px;color:#fff;font-size:18px;cursor:pointer;";
    spkBtn.textContent = "🔊";
    spkBtn.addEventListener("click", () => togglePlayPauseOnly(vidId, ctrlId, spkId));

    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "reel-action-btn";
    shareBtn.style.cssText = "background:rgba(0,0,0,0.5);border:none;border-radius:50%;width:42px;height:42px;color:#fff;font-size:18px;cursor:pointer;";
    shareBtn.textContent = "↗";
    shareBtn.addEventListener("click", () => shareReel(reelId, vidId));

    actions.appendChild(spkBtn);
    actions.appendChild(shareBtn);

    slide.appendChild(video);
    slide.appendChild(overlay);
    slide.appendChild(info);
    slide.appendChild(actions);
    container.appendChild(slide);
  });

  renderVideosIntoProfileGrid(allList);
}

function renderVideosIntoProfileGrid(videos) {
  const activeUser = tfDisplayName(window.viewingProfileUser || window.loggedInUser || "User");
  const isFounder = tfIsFounder(activeUser);
  const myVideos = videos.filter(v => tfDisplayName(v.display_name || v.author || v.user || v.username || "") === activeUser);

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
        const vid = document.createElement("video");
        vid.src = src;
        vid.playsInline = true;
        vid.muted = true;
        vid.preload = "metadata";
        vid.style.cssText = "width:100%; height:140px; object-fit:cover; display:block;";
        card.appendChild(vid);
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
      const vid = document.createElement("video");
      vid.src = src;
      vid.playsInline = true;
      vid.muted = true;
      vid.preload = "metadata";
      vid.style.cssText = "width:100%; height:120px; object-fit:cover; display:block;";
      card.appendChild(vid);
      dlListEl.appendChild(card);
    });
  }
}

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
  if (tfServerFeedFetchPromise) return tfServerFeedFetchPromise;

  tfServerFeedFetchPromise = (async () => {
    const endpoints = ["/api/feed", "/api/videos", "/api/reels"];
    const merged = [];
    const seenKeys = new Set();
    let anyEndpointSucceeded = false;

    for (const ep of endpoints) {
      let offset = 0;
      let keepGoing = true;
      while (keepGoing && merged.length < 200) {
        const res = await tfSafeFetch(`${ep}?limit=100&offset=${offset}`);
        if (!res.ok || !res.data || typeof res.data !== "object") break;
        anyEndpointSucceeded = true;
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

    const localFallback = await getLocalVideosFallback();
    if (localFallback.length > 0) return localFallback;
    return anyEndpointSucceeded ? [] : (cached && Array.isArray(cached.items) ? cached.items : []);
  })();

  try {
    return await tfServerFeedFetchPromise;
  } finally {
    tfServerFeedFetchPromise = null;
  }
}

async function syncFeedFromD1AndR2() {
  renderStoriesBar([]);
  let allVideos = [];
  let serverStories = [];

  try {
    allVideos = await fetchServerFeedReels(true);
  } catch (e) {
    allVideos = await getLocalVideosFallback();
  }

  window.__twofriendAllVideos = Array.isArray(allVideos) ? allVideos : [];

  try {
    const stRes = await tfSafeFetch("/api/stories");
    if (stRes.ok && stRes.data && Array.isArray(stRes.data.stories)) {
      serverStories = stRes.data.stories;
    }
  } catch (e) {}

  renderStoriesBar(serverStories);
  renderVideosIntoHomeFeed(window.__twofriendAllVideos);
  return window.__twofriendAllVideos;
}

async function bootFeedOnce() {
  if (tfFeedBooted) return;
  tfFeedBooted = true;
  renderStoriesBar([]);
  await syncFeedFromD1AndR2();
}

document.addEventListener("DOMContentLoaded", () => {
  renderStoriesBar([]);
  bootFeedOnce().catch(() => {});
  setTimeout(() => {
    const emptyEl = document.getElementById("reelsFeedEmptyState");
    if (emptyEl && /लोड हो रही हैं/.test(emptyEl.textContent || "")) {
      syncFeedFromD1AndR2().catch(() => {});
    }
  }, 3000);
});

window.addEventListener("load", () => {
  bootFeedOnce().catch(() => {});
});
