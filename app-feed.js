// ==========================================
// 2friend — app-feed.js (Extracted from app (18).js for Home Feed)
// ==========================================

const TF_FEED_API_BASE = (typeof API_BASE !== "undefined" && API_BASE)
  ? API_BASE
  : "https://still-star-01fc.sanchirawat786.workers.dev";
const TF_FEED_APP_DOMAIN = (typeof APP_DOMAIN !== "undefined" && APP_DOMAIN)
  ? APP_DOMAIN
  : "https://2friend.app";
const TF_FEED_MAX_PRELOAD = (typeof MAX_PRELOAD_VIDEOS !== "undefined") ? MAX_PRELOAD_VIDEOS : 2;
const TF_FEED_MAX_DURATION_SEC = (typeof MAX_VIDEO_DURATION_SEC !== "undefined") ? MAX_VIDEO_DURATION_SEC : 60;
const TF_FEED_CACHE_KEY = (typeof SERVER_FEED_CACHE_KEY !== "undefined")
  ? SERVER_FEED_CACHE_KEY
  : "2friend_server_feed_cache_v1";
const TF_FEED_CACHE_TTL_MS = (typeof SERVER_FEED_CACHE_TTL_MS !== "undefined")
  ? SERVER_FEED_CACHE_TTL_MS
  : 90 * 1000;
const TF_FEED_LIKES_KEY = (typeof LIKES_STORAGE_KEY !== "undefined")
  ? LIKES_STORAGE_KEY
  : "2friend_persisted_likes_v1";
const TF_FEED_COMMENTS_KEY = (typeof COMMENTS_STORAGE_KEY !== "undefined")
  ? COMMENTS_STORAGE_KEY
  : "2friend_persisted_comments_v1";
const TF_FEED_BOOKMARKS_KEY = (typeof BOOKMARKS_STORAGE_KEY !== "undefined")
  ? BOOKMARKS_STORAGE_KEY
  : "2friend_bookmarked_videos_v1";

let tfFeedServerPromise = null;
let tfFeedServerAuthoritative = false;
let tfFeedVideoCounter = 1;
let tfFeedScrollTimer = null;
let tfFeedCurrentReelId = "reel-1";
let tfFeedCommentCountEl = null;
let tfFeedFullscreenMode = false;
let tfFeedMutedPref = false;
const tfLoadedRemoteReelIds = new Set();
const tfBookmarkedMap = new Map();

function tfFeedToast(msg) {
  if (typeof showAppToast === "function") showAppToast(msg);
}

function tfFeedName(raw) {
  if (typeof resolvePublicDisplayName === "function") return resolvePublicDisplayName(raw);
  const s = String(raw || "").trim();
  return s || "User";
}

function tfFeedIsFounder(name) {
  if (typeof isFounderAccount === "function") return isFounderAccount(name);
  return tfFeedName(name).toLowerCase() === "2friend founder";
}

function tfFeedUser() {
  return tfFeedName((typeof loggedInUser !== "undefined" && loggedInUser) || window.loggedInUser || "User");
}

function tfFeedReadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function tfFeedWriteJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}

async function tfFeedFetch(path, options = {}, timeoutMs = 20000) {
  if (typeof safeWorkerFetch === "function") return safeWorkerFetch(path, options, timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${TF_FEED_API_BASE}${path}`, { ...options, signal: controller.signal });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function tfResolveVideoUrl(rawUrl) {
  if (typeof resolvePlayableVideoUrl === "function") return resolvePlayableVideoUrl(rawUrl);
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("blob:") || s.startsWith("data:")) return s;
  if (s.startsWith("/")) return `${TF_FEED_API_BASE}${s}`;
  return `${TF_FEED_API_BASE}/${s}`;
}

function tfResolveItemVideoUrl(item) {
  if (typeof resolveFeedItemVideoUrl === "function") return resolveFeedItemVideoUrl(item);
  if (!item || typeof item !== "object") return "";
  const direct = item.video_url || item.url || item.videoUrl || item.r2Url || item.fileUrl || item.src || item.media_url || item.mediaUrl;
  if (direct) return tfResolveVideoUrl(direct);
  const r2Key = String(item.r2_key || item.r2Key || item.key || "").trim().replace(/^\/+/, "");
  if (!r2Key) return "";
  return tfResolveVideoUrl(`/media/${r2Key.split("/").map(encodeURIComponent).join("/")}`);
}

function tfIsStoryRecord(item) {
  if (!item || typeof item !== "object") return false;
  return (
    item.is_story === 1 || item.is_story === "1" || item.is_story === true || item.isStory === true ||
    String(item.type || "").toLowerCase() === "story" ||
    String(item.kind || "").toLowerCase() === "story" ||
    String(item.r2_key || item.r2Key || "").toLowerCase().includes("stories/") ||
    String(item.caption || "").includes("__STORY_ONLY__")
  );
}

function tfGetLikeState(reelId) {
  const all = tfFeedReadJson(TF_FEED_LIKES_KEY, {});
  const byReel = all[String(reelId || "")];
  return byReel && byReel[tfFeedUser()] ? byReel[tfFeedUser()] : null;
}

function tfSaveLikeState(reelId, liked, count) {
  const all = tfFeedReadJson(TF_FEED_LIKES_KEY, {});
  const key = String(reelId || "");
  if (!key) return;
  if (!all[key] || typeof all[key] !== "object") all[key] = {};
  all[key][tfFeedUser()] = { liked: Boolean(liked), count: Math.max(0, Number(count) || 0), updatedAt: Date.now() };
  tfFeedWriteJson(TF_FEED_LIKES_KEY, all);
}

function tfGetLocalComments(reelId) {
  const all = tfFeedReadJson(TF_FEED_COMMENTS_KEY, {});
  return Array.isArray(all[String(reelId || "")]) ? all[String(reelId || "")] : [];
}

function tfSaveLocalComment(reelId, author, text) {
  const key = String(reelId || "");
  if (!key) return;
  const all = tfFeedReadJson(TF_FEED_COMMENTS_KEY, {});
  if (!Array.isArray(all[key])) all[key] = [];
  all[key].push({
    id: "local-comment-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
    author: tfFeedName(author || tfFeedUser()),
    text: String(text || ""),
    timestamp: Date.now()
  });
  all[key] = all[key].slice(-500);
  tfFeedWriteJson(TF_FEED_COMMENTS_KEY, all);
}

function tfMergeComments(serverList, localList) {
  const merged = [];
  const seen = new Set();
  [...(Array.isArray(serverList) ? serverList : []), ...(Array.isArray(localList) ? localList : [])].forEach(c => {
    if (!c) return;
    const author = tfFeedName(c.author || c.user || "User");
    const text = String(c.text || c.comment || "");
    const timestamp = Number(c.timestamp || c.created_at || 0);
    const key = `${author}\u0000${text}\u0000${timestamp || ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push({ ...c, author, text, timestamp });
  });
  return merged.sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
}

function tfFormatTime(sec) {
  if (!isFinite(sec) || sec < 0) return "00:00";
  const t = Math.floor(Math.min(sec, TF_FEED_MAX_DURATION_SEC));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

function tfBindTimeline(video) {
  if (!video || video.dataset.tfTimelineBound === "true") return;
  video.dataset.tfTimelineBound = "true";
  const vidId = video.id;
  const update = () => {
    const curEl = document.getElementById("time-cur-" + vidId);
    const durEl = document.getElementById("time-dur-" + vidId);
    const fillEl = document.getElementById("seek-fill-" + vidId);
    const effDur = isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration, TF_FEED_MAX_DURATION_SEC) : 0;
    let cur = isFinite(video.currentTime) ? video.currentTime : 0;
    if (cur >= TF_FEED_MAX_DURATION_SEC) { video.currentTime = 0; cur = 0; }
    if (curEl) curEl.textContent = tfFormatTime(cur);
    if (durEl) durEl.textContent = tfFormatTime(effDur);
    if (fillEl) fillEl.style.width = (effDur > 0 ? Math.min(100, Math.max(0, (cur / effDur) * 100)) : 0) + "%";
  };
  ["loadedmetadata", "loadeddata", "durationchange", "timeupdate", "playing", "seeked"].forEach(ev => video.addEventListener(ev, update));
  update();
}

function tfSeekVideo(event, videoId) {
  if (event) event.stopPropagation();
  const video = document.getElementById(videoId);
  const bar = document.getElementById("seek-bar-" + videoId);
  if (!video || !bar) return;
  const effDur = isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration, TF_FEED_MAX_DURATION_SEC) : 0;
  if (effDur <= 0) return;
  const rect = bar.getBoundingClientRect();
  const touch = (event.touches && event.touches[0]) || (event.changedTouches && event.changedTouches[0]);
  const clientX = touch ? touch.clientX : event.clientX;
  if (typeof clientX !== "number") return;
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  video.currentTime = ratio * effDur;
}

function tfPauseOthers(exceptId = null) {
  if (typeof stopRoyaltyFreeAudio === "function") stopRoyaltyFreeAudio();
  document.querySelectorAll("#reelsFeedContainer video").forEach(v => {
    if (exceptId && v.id === exceptId) return;
    try { v.pause(); v.muted = true; } catch (e) {}
    const ctrl = v.closest(".reel-slide")?.querySelector(".center-controls-overlay");
    if (ctrl) ctrl.style.display = "flex";
  });
}

function tfEnforcePreloadWindow() {
  const slides = Array.from(document.querySelectorAll("#reelsFeedContainer .reel-slide"));
  if (!slides.length) return;
  let activeIdx = slides.findIndex(s => s.dataset.reelId === tfFeedCurrentReelId);
  if (activeIdx < 0) activeIdx = 0;

  slides.forEach((slide, idx) => {
    const vid = slide.querySelector("video");
    if (!vid) return;
    const src = vid.dataset.videoSrc || vid.getAttribute("src") || "";
    if (src && !vid.dataset.videoSrc) vid.dataset.videoSrc = src;
    if (idx === activeIdx) {
      if (vid.dataset.videoSrc && vid.getAttribute("src") !== vid.dataset.videoSrc) vid.src = vid.dataset.videoSrc;
      vid.preload = "auto";
    } else if (idx > activeIdx && idx <= activeIdx + TF_FEED_MAX_PRELOAD) {
      if (vid.dataset.videoSrc && vid.getAttribute("src") !== vid.dataset.videoSrc) vid.src = vid.dataset.videoSrc;
      vid.preload = "metadata";
    } else {
      try { vid.pause(); } catch (e) {}
      vid.preload = "none";
    }
  });
}

function tfEnterFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  tfFeedFullscreenMode = true;
  feed.classList.add("tf-feed-fullscreen");
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(s => s.classList.add("tf-slide-fullscreen"));
  tfSyncFeedPlayback();
}

function tfExitFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  tfFeedFullscreenMode = false;
  if (feed) feed.classList.remove("tf-feed-fullscreen");
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(s => s.classList.remove("tf-slide-fullscreen"));
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  tfSyncFeedPlayback();
}

function tfTogglePlayPause(videoId, ctrlId, spkId) {
  const video = document.getElementById(videoId);
  const ctrl = document.getElementById(ctrlId);
  const spk = document.getElementById(spkId);
  if (!video || !ctrl) return;

  if (video.paused || video.ended) {
    tfPauseOthers(videoId);
    if (video.ended || video.currentTime >= TF_FEED_MAX_DURATION_SEC) video.currentTime = 0;
    if (!video.getAttribute("src") && video.dataset.videoSrc) { video.src = video.dataset.videoSrc; video.load(); }
    video.muted = tfFeedMutedPref;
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

function tfToggleMute(videoId, spkId) {
  const video = document.getElementById(videoId);
  const spk = document.getElementById(spkId);
  if (!video) return;
  tfFeedMutedPref = !video.muted;
  video.muted = tfFeedMutedPref;
  if (!video.muted) video.volume = 1.0;
  if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
}

function tfSyncFeedPlayback() {
  const homeView = document.getElementById("view-home");
  if (homeView && !homeView.classList.contains("active")) return;
  if (document.getElementById("storyModal")?.classList.contains("open")) return;

  const feed = document.getElementById("reelsFeedContainer");
  const slides = Array.from(document.querySelectorAll("#reelsFeedContainer .reel-slide"));
  if (!feed || !slides.length) return;

  const rectFeed = feed.getBoundingClientRect();
  const center = rectFeed.top + rectFeed.height / 2;
  let best = slides[0];
  let bestDist = Infinity;

  slides.forEach(s => {
    const r = s.getBoundingClientRect();
    const d = Math.abs((r.top + r.height / 2) - center);
    if (d < bestDist) { bestDist = d; best = s; }
  });

  const vid = best.querySelector("video");
  if (!vid) return;
  tfFeedCurrentReelId = best.dataset.reelId || tfFeedCurrentReelId;
  tfEnforcePreloadWindow();
  tfPauseOthers(vid.id);

  const ctrl = best.querySelector(".center-controls-overlay");
  const spk = best.querySelector(".center-speaker-btn");
  if (vid.dataset.videoSrc && vid.getAttribute("src") !== vid.dataset.videoSrc) { vid.src = vid.dataset.videoSrc; vid.load(); }
  vid.muted = tfFeedMutedPref;
  if (!vid.muted) vid.volume = 1.0;
  if (spk) spk.innerText = vid.muted ? "🔇" : "🔊";

  vid.play().then(() => { if (ctrl) ctrl.style.display = "none"; }).catch(() => {
    vid.muted = true;
    if (spk) spk.innerText = "🔇";
    vid.play().then(() => { if (ctrl) ctrl.style.display = "none"; }).catch(() => { if (ctrl) ctrl.style.display = "flex"; });
  });
}

function tfInsertSixReelAds() {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  feed.querySelectorAll(".reel-ad-slide-6").forEach(el => el.remove());
  let count = 0;
  Array.from(feed.querySelectorAll(".reel-slide")).forEach(slide => {
    count++;
    if (count % 6 === 0) {
      const ad = document.createElement("div");
      ad.className = "reel-ad-slide-6";
      ad.style.cssText = "width:100%;height:100%;scroll-snap-align:start;scroll-snap-stop:always;background:#0d1017;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:24px;text-align:center;gap:12px;";
      ad.innerHTML = `<span class="ad-tag-pill">AD</span><div style="font-size:20px;font-weight:800;color:#fff;">Sponsored Advertisement</div><div style="font-size:13px;color:#9ca3af;">AppLovin MAX • Google / Unity / Meta / Liftoff / InMobi</div>`;
      slide.insertAdjacentElement("afterend", ad);
    }
  });
}

function tfLoadBookmarks() {
  const arr = tfFeedReadJson(TF_FEED_BOOKMARKS_KEY, []);
  tfBookmarkedMap.clear();
  if (Array.isArray(arr)) arr.forEach(item => item && tfBookmarkedMap.set(String(item.reelId), item));
  tfUpdateBookmarkUI();
}

function tfSaveBookmarks() {
  tfFeedWriteJson(TF_FEED_BOOKMARKS_KEY, Array.from(tfBookmarkedMap.values()));
  tfUpdateBookmarkUI();
}

function tfUpdateBookmarkUI() {
  const count = tfBookmarkedMap.size;
  const statEl = document.getElementById("bookmarkCountStat");
  const secCountEl = document.getElementById("bookmarkSectionCount");
  if (statEl) statEl.textContent = String(count);
  if (secCountEl) secCountEl.textContent = String(count);
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(slide => {
    const rId = slide.dataset.reelId;
    const btn = slide.querySelector(".side-btn[id^='bm-btn-']");
    if (btn && rId) btn.classList.toggle("bookmarked", tfBookmarkedMap.has(String(rId)));
  });
}

function tfToggleBookmark(btn, reelId) {
  const key = String(reelId || "");
  if (!key) return;
  if (tfBookmarkedMap.has(key)) {
    tfBookmarkedMap.delete(key);
  } else {
    const slide = document.querySelector(`#reelsFeedContainer .reel-slide[data-reel-id="${CSS.escape(key)}"]`);
    const vid = slide?.querySelector("video");
    const desc = slide?.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
    const author = tfFeedName(slide?.dataset.author || tfFeedUser());
    tfBookmarkedMap.set(key, {
      reelId: key,
      videoSrc: vid ? (vid.currentSrc || vid.dataset.videoSrc || "") : "",
      caption: desc,
      author,
      savedAt: Date.now()
    });
  }
  tfSaveBookmarks();
  tfFeedFetch("/api/bookmark", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId: key, user: tfFeedUser(), bookmarked: tfBookmarkedMap.has(key) })
  }, 6000).catch(() => {});
}

function tfToggleLike(btn, cntEl, reelId) {
  const liked = !btn.classList.contains("liked");
  btn.classList.toggle("liked", liked);
  const cur = parseInt(cntEl.innerText, 10) || 0;
  const updated = Math.max(0, liked ? cur + 1 : cur - 1);
  cntEl.innerText = String(updated);
  tfSaveLikeState(reelId, liked, updated);
  tfFeedFetch("/api/like", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId, user: tfFeedUser(), liked, likes: updated })
  }, 6000).catch(() => {});
}

async function tfOpenComments(cntEl, reelId) {
  tfFeedCommentCountEl = cntEl;
  tfFeedCurrentReelId = String(reelId || "reel-1");
  const sheet = document.getElementById("commentSheet");
  const list = document.getElementById("commentsList");
  if (sheet) sheet.classList.add("open");
  if (!list) return;

  const local = tfGetLocalComments(tfFeedCurrentReelId);
  list.innerHTML = local.length
    ? local.map(c => `<div><strong>${tfFeedName(c.author)}:</strong> ${String(c.text || "")}</div>`).join("")
    : `<div style="color:#9ca3af;">अभी कोई कमेंट नहीं है। पहले कमेंट करें!</div>`;

  const res = await tfFeedFetch(`/api/comments?reelId=${encodeURIComponent(tfFeedCurrentReelId)}`);
  const server = res.ok && res.data ? (Array.isArray(res.data) ? res.data : (res.data.comments || [])) : [];
  const merged = tfMergeComments(server, local);
  if (merged.length) {
    list.innerHTML = "";
    merged.forEach(c => {
      const div = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = `${tfFeedName(c.author)}: `;
      div.appendChild(strong);
      div.appendChild(document.createTextNode(c.text || ""));
      list.appendChild(div);
    });
  }
}

async function tfPostComment() {
  const inp = document.getElementById("commentInput");
  const list = document.getElementById("commentsList");
  const text = (inp?.value || "").trim();
  if (!text) return;

  const me = tfFeedUser();
  if (list) {
    const div = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `${me}: `;
    div.appendChild(strong);
    div.appendChild(document.createTextNode(text));
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  }
  inp.value = "";
  if (tfFeedCommentCountEl) tfFeedCommentCountEl.innerText = String((parseInt(tfFeedCommentCountEl.innerText, 10) || 0) + 1);
  tfSaveLocalComment(tfFeedCurrentReelId, me, text);
  await tfFeedFetch("/api/comments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId: tfFeedCurrentReelId, author: me, text })
  }, 6000).catch(() => {});
}

async function tfShareReel(reelId, videoId) {
  const slide = document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  const desc = slide?.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
  const vid = document.getElementById(videoId);
  const raw = (vid && (vid.currentSrc || vid.dataset.videoSrc)) || "";
  const url = raw && !raw.startsWith("blob:") ? raw : (window.location.hostname === "2friend.app" ? window.location.href : TF_FEED_APP_DOMAIN);

  if (navigator.share) {
    try { await navigator.share({ title: "2friend Video", text: desc, url }); return; } catch (e) {}
  }
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(url); tfFeedToast("🔗 वीडियो लिंक कॉपी हो गया है!"); return; } catch (e) {}
  }
  tfFeedToast("🔗 लिंक: " + url);
}

function tfAppendVideoSlide(videoSrc, caption, author, prepend = false, options = {}) {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  document.getElementById("reelsFeedEmptyState")?.remove();

  tfFeedVideoCounter++;
  const vidId = "vid-" + tfFeedVideoCounter;
  const ctrlId = "ctrl-" + tfFeedVideoCounter;
  const spkId = "spk-" + tfFeedVideoCounter;
  const reelId = String(options.reelId || ("reel-" + tfFeedVideoCounter));
  const publicAuthor = tfFeedName(author || tfFeedUser());
  const playableSrc = tfResolveVideoUrl(videoSrc);
  if (!playableSrc) return;

  const initialLikes = Number(options.likes ?? options.like_count ?? options.likeCount ?? 0) || 0;
  const initialComments = Number(options.comments ?? options.comments_count ?? options.commentCount ?? 0) || 0;
  const savedLike = tfGetLikeState(reelId);
  const liked = savedLike ? Boolean(savedLike.liked) : false;
  const likeCount = savedLike ? Number(savedLike.count || 0) : initialLikes;
  const commentCount = Math.max(initialComments, tfGetLocalComments(reelId).length);

  const slide = document.createElement("div");
  slide.className = tfFeedFullscreenMode ? "reel-slide tf-slide-fullscreen" : "reel-slide";
  slide.dataset.reelId = reelId;
  slide.dataset.author = publicAuthor;

  const video = document.createElement("video");
  video.id = vidId;
  video.playsInline = true;
  video.setAttribute("webkit-playsinline", "");
  video.loop = true;
  video.muted = tfFeedMutedPref;
  video.preload = prepend ? "auto" : "metadata";
  video.setAttribute("controlsList", "nodownload");
  video.dataset.videoSrc = playableSrc;
  video.src = playableSrc;
  video.addEventListener("click", (e) => {
    e.stopPropagation();
    if (tfFeedFullscreenMode) tfTogglePlayPause(vidId, ctrlId, spkId);
    else { tfEnterFullscreen(); tfTogglePlayPause(vidId, ctrlId, spkId); }
  });

  const overlay = document.createElement("div");
  overlay.className = "center-controls-overlay";
  overlay.id = ctrlId;
  overlay.style.display = "none";

  const spkBtn = document.createElement("button");
  spkBtn.className = "center-speaker-btn";
  spkBtn.id = spkId;
  spkBtn.innerText = tfFeedMutedPref ? "🔇" : "🔊";
  spkBtn.onclick = (e) => { e.stopPropagation(); tfToggleMute(vidId, spkId); };

  const playBtn = document.createElement("button");
  playBtn.className = "center-play-btn";
  playBtn.innerText = "▶";
  playBtn.onclick = (e) => { e.stopPropagation(); tfTogglePlayPause(vidId, ctrlId, spkId); };
  overlay.appendChild(spkBtn);
  overlay.appendChild(playBtn);

  const info = document.createElement("div");
  info.className = "reel-bottom-info";

  const userDiv = document.createElement("div");
  userDiv.className = "reel-user";
  if (typeof makeReelAvatar === "function") userDiv.appendChild(makeReelAvatar(publicAuthor));

  const authorSpan = document.createElement("span");
  authorSpan.className = "reel-author-link";
  authorSpan.textContent = publicAuthor;
  authorSpan.onclick = (e) => {
    e.stopPropagation();
    if (typeof openPublicUserProfile === "function") openPublicUserProfile(publicAuthor);
  };
  userDiv.appendChild(authorSpan);

  if (publicAuthor !== tfFeedUser()) {
    const followBtn = document.createElement("button");
    followBtn.className = "follow-chip";
    const following = typeof isFollowingUser === "function" ? isFollowingUser(publicAuthor) : false;
    if (typeof applyFollowButtonUI === "function") applyFollowButtonUI(followBtn, following);
    else followBtn.textContent = following ? "Following" : "Follow";
    followBtn.onclick = (e) => {
      e.stopPropagation();
      if (typeof toggleFollow === "function") toggleFollow(followBtn, publicAuthor);
    };
    userDiv.appendChild(followBtn);
  }

  const descDiv = document.createElement("div");
  descDiv.className = "reel-desc";
  descDiv.textContent = caption || "2friend Reel #2friend";
  info.appendChild(userDiv);
  info.appendChild(descDiv);

  const actions = document.createElement("div");
  actions.className = "reel-side-actions";
  const makeSide = (text, count, onClick, cls = "", id = "") => {
    const wrap = document.createElement("div");
    wrap.className = "side-btn-wrap";
    const btn = document.createElement("button");
    btn.className = `side-btn ${cls}`;
    if (id) btn.id = id;
    btn.innerText = text;
    btn.onclick = onClick;
    wrap.appendChild(btn);
    if (count !== null) {
      const cnt = document.createElement("span");
      cnt.className = "side-count";
      cnt.textContent = String(count);
      wrap.appendChild(cnt);
      return { wrap, btn, cnt };
    }
    return { wrap, btn };
  };

  const likeObj = makeSide("♥", likeCount, null, liked ? "liked" : "");
  likeObj.btn.onclick = (e) => { e.stopPropagation(); tfToggleLike(likeObj.btn, likeObj.cnt, reelId); };
  const cmtObj = makeSide("💬", commentCount, null);
  cmtObj.btn.onclick = (e) => { e.stopPropagation(); tfOpenComments(cmtObj.cnt, reelId); };
  const bmObj = makeSide("🔖", null, (e) => { e.stopPropagation(); tfToggleBookmark(bmObj.btn, reelId); }, tfBookmarkedMap.has(reelId) ? "bookmarked" : "", "bm-btn-" + reelId);
  const shrObj = makeSide("↗", null, (e) => { e.stopPropagation(); tfShareReel(reelId, vidId); });
  const moreObj = makeSide("⋯", null, (e) => {
    e.stopPropagation();
    if (typeof openReelOptionsMenu === "function") openReelOptionsMenu(reelId, publicAuthor, vidId);
  });

  actions.appendChild(likeObj.wrap);
  actions.appendChild(cmtObj.wrap);
  actions.appendChild(bmObj.wrap);
  actions.appendChild(shrObj.wrap);
  actions.appendChild(moreObj.wrap);

  const timeline = document.createElement("div");
  timeline.className = "reel-timeline-wrap";
  timeline.onclick = (e) => e.stopPropagation();
  timeline.innerHTML = `
    <div class="reel-time-row"><span id="time-cur-${vidId}">00:00</span><span id="time-dur-${vidId}">00:00</span></div>
    <div class="reel-seek-bar" id="seek-bar-${vidId}"><div class="reel-seek-track"><div class="reel-seek-fill" id="seek-fill-${vidId}"><div class="reel-seek-thumb"></div></div></div></div>
  `;
  const seekBar = timeline.querySelector("#seek-bar-" + vidId);
  if (seekBar) {
    seekBar.onclick = (e) => tfSeekVideo(e, vidId);
    seekBar.ontouchstart = (e) => tfSeekVideo(e, vidId);
    seekBar.ontouchmove = (e) => tfSeekVideo(e, vidId);
  }

  if (tfFeedIsFounder(tfFeedUser()) && typeof openFounderDeleteForVideo === "function") {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "founder-video-del-btn";
    delBtn.textContent = "🗑️";
    delBtn.style.cssText = "position:absolute;top:14px;right:14px;z-index:25;width:36px;height:36px;border-radius:50%;border:1px solid rgba(255,80,80,0.65);background:rgba(120,0,0,0.85);color:#fff;font-size:16px;display:flex;align-items:center;justify-content:center;cursor:pointer;";
    delBtn.onclick = (e) => { e.stopPropagation(); openFounderDeleteForVideo(reelId, publicAuthor); };
    slide.appendChild(delBtn);
  }

  slide.appendChild(video);
  slide.appendChild(overlay);
  slide.appendChild(info);
  slide.appendChild(actions);
  slide.appendChild(timeline);

  if (prepend && feed.firstChild) feed.insertBefore(slide, feed.firstChild);
  else feed.appendChild(slide);

  tfBindTimeline(video);
  tfEnforcePreloadWindow();
}

async function tfFetchServerReels(forceRefresh = false) {
  const cached = tfFeedReadJson(TF_FEED_CACHE_KEY, null);
  tfFeedServerAuthoritative = false;
  if (!forceRefresh && cached && Array.isArray(cached.items) && Number(cached.savedAt || 0) + TF_FEED_CACHE_TTL_MS > Date.now()) {
    return cached.items;
  }
  if (tfFeedServerPromise) return tfFeedServerPromise;

  tfFeedServerPromise = (async () => {
    const endpoints = ["/api/feed", "/api/videos", "/api/reels"];
    for (const ep of endpoints) {
      const merged = [];
      const seen = new Set();
      let offset = 0;
      let okAny = false;
      let keepGoing = true;
      while (keepGoing && merged.length < 200) {
        const res = await tfFeedFetch(`${ep}?limit=100&offset=${offset}`);
        if (!res.ok || !res.data || typeof res.data !== "object") break;
        okAny = true;
        const list = Array.isArray(res.data) ? res.data
          : (res.data.reels || res.data.videos || res.data.feed || res.data.items || res.data.results || res.data.data || []);
        list.forEach(item => {
          if (!item || typeof item !== "object") return;
          const url = tfResolveItemVideoUrl(item);
          const key = String(item.id || item.reelId || item.videoId || url || "");
          if (!key || seen.has(key)) return;
          seen.add(key);
          merged.push(item);
        });
        if (res.data.has_more === true && list.length > 0) offset += list.length;
        else keepGoing = false;
      }
      if (okAny) {
        tfFeedServerAuthoritative = true;
        tfFeedWriteJson(TF_FEED_CACHE_KEY, { savedAt: Date.now(), items: merged.slice(0, 200) });
        return merged;
      }
    }
    return cached && Array.isArray(cached.items) ? cached.items : [];
  })();

  try { return await tfFeedServerPromise; }
  finally { tfFeedServerPromise = null; }
}

async function tfSyncHomeFeed() {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  tfLoadBookmarks();

  const reels = await tfFetchServerReels(true);
  if (!Array.isArray(reels)) return;

  const blocked = typeof getBlockedUsersSet === "function" ? getBlockedUsersSet() : new Set();
  const reported = typeof getReportedReelsSet === "function" ? getReportedReelsSet() : new Set();

  if (tfFeedServerAuthoritative) {
    const validIds = new Set();
    reels.forEach(item => {
      if (!item || tfIsStoryRecord(item)) return;
      const url = tfResolveItemVideoUrl(item);
      if (url) validIds.add(String(item.id || item.reelId || item.videoId || url));
    });
    feed.querySelectorAll(".reel-slide").forEach(slide => {
      const id = String(slide.dataset.reelId || "");
      if (id && !id.startsWith("local-") && id !== "reel-1" && !validIds.has(id)) {
        slide.remove();
        tfLoadedRemoteReelIds.delete(id);
      }
    });
  }

  const ordered = [...reels].sort((a, b) =>
    Number(a.created_at || a.createdAt || a.timestamp || 0) - Number(b.created_at || b.createdAt || b.timestamp || 0)
  );

  ordered.forEach(item => {
    if (!item || tfIsStoryRecord(item)) return;
    const url = tfResolveItemVideoUrl(item);
    if (!url) return;
    const reelId = String(item.id || item.reelId || item.videoId || url);
    const author = tfFeedName(item.display_name || item.author || item.username || item.user || item.uploader || "User");
    if (reported.has(reelId) || (author && !tfFeedIsFounder(author) && blocked.has(author))) return;
    if (tfLoadedRemoteReelIds.has(reelId)) return;
    tfLoadedRemoteReelIds.add(reelId);

    tfAppendVideoSlide(url, item.caption || item.description || item.title || "2friend Reel #2friend", author, true, {
      reelId,
      likes: item.likes_count ?? item.likes ?? item.likeCount ?? item.like_count ?? 0,
      comments: item.comments_count ?? item.commentsCount ?? item.commentCount ?? item.comment_count ?? 0
    });
  });

  tfInsertSixReelAds();
  tfEnforcePreloadWindow();
  if (typeof renderStoriesBar === "function") renderStoriesBar();
  tfSyncFeedPlayback();
}

document.getElementById("reelsFeedContainer")?.addEventListener("scroll", () => {
  if (tfFeedScrollTimer) clearTimeout(tfFeedScrollTimer);
  tfFeedScrollTimer = setTimeout(tfSyncFeedPlayback, 80);
}, { passive: true });
