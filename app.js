const APP_DOMAIN = "https://2friend.app";
const API_BASE = "https://still-star-01fc.sanchirawat786.workers.dev";

function showAppToast(message) {
  const msg = String(message || "").trim();
  if (!msg) return;
  let toast = document.getElementById("tfAppToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "tfAppToast";
    toast.style.cssText = "position:fixed;bottom:72px;left:50%;transform:translateX(-50%);background:rgba(20,24,33,0.96);color:#fff;border:1px solid #374151;padding:10px 16px;border-radius:12px;font-size:12.5px;font-weight:600;z-index:2000;max-width:88vw;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,0.65);transition:opacity 0.25s ease;pointer-events:none;";
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.opacity = "1";
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => {
    toast.style.opacity = "0";
  }, 2800);
}

const CHAT_PARTNER = "2friend_support";
const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const FOUNDER_DISPLAY_NAME = "2friend founder";
const MAX_PRELOAD_VIDEOS = 2;
const MAX_VIDEO_DURATION_SEC = 60;
const MAX_UPLOAD_SIZE_MB = 50;
const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;
const SERVER_FEED_CACHE_KEY = "2friend_server_feed_cache_v1";
const SERVER_FEED_CACHE_TTL_MS = 30 * 1000;
let serverFeedFetchPromise = null;
const AUTH_SESSION_KEY = "2friend_auth_session_v1";

// Firebase Authentication
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDohGgdE3Aw9EAXqgOPY0ToZyj6MBakJ7s",
  authDomain: "friend-4d3de.firebaseapp.com",
  databaseURL: "https://friend-4d3de-default-rtdb.firebaseio.com",
  projectId: "friend-4d3de",
  storageBucket: "friend-4d3de.firebasestorage.app",
  messagingSenderId: "288690662418",
  appId: "1:288690662418:web:3d64e547dd74329552fccb",
  measurementId: "G-MF3Q5V0QSX"
};
try {
  if (window.firebase && !window.firebase.apps.length) window.firebase.initializeApp(FIREBASE_CONFIG);
  window.firebaseAuth = window.firebase ? window.firebase.auth() : null;
  if (window.firebaseAuth) window.firebaseAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
} catch (firebaseInitError) {
  console.error("2friend Firebase initialization failed:", firebaseInitError);
  window.firebaseAuth = null;
}

// Attach Firebase ID token on non-public requests to Worker
if (!window.__twofriendFetchAuthInstalled) {
  window.__twofriendFetchAuthInstalled = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async function(input, init) {
    const requestUrl = typeof input === "string" ? input : (input && input.url) || "";
    const isPublicRead = requestUrl.includes("/api/config") || requestUrl.includes("/api/feed") || requestUrl.includes("/api/videos") || requestUrl.includes("/api/reels");
    if (!isPublicRead && requestUrl.startsWith(API_BASE) && window.firebaseAuth && window.firebaseAuth.currentUser) {
      try {
        const token = await window.firebaseAuth.currentUser.getIdToken();
        const requestInit = init ? { ...init } : {};
        const headers = new Headers(requestInit.headers || (input instanceof Request ? input.headers : undefined));
        headers.set("Authorization", "Bearer " + token);
        requestInit.headers = headers;
        return originalFetch(input, requestInit);
      } catch (tokenError) {
        console.warn("Could not attach Firebase ID token:", tokenError);
      }
    }
    return originalFetch(input, init);
  };
}

const LOCAL_ACCOUNTS_KEY = "2friend_registered_users_v1";
const BLOCKED_USERS_KEY = "2friend_blocked_users_v1";
const REPORTED_REELS_KEY = "2friend_reported_reels_v1";
const FOUNDER_REWARDS_KEY = "2friend_founder_top6_rewards_v2";
const DELETED_REWARD_USERS_KEY = "2friend_deleted_reward_users_v1";
const SCREEN_TIME_SECONDS_KEY = "2friend_daily_screen_seconds_v1";
const CHAT_PERSIST_KEY = "2friend_saved_chat_messages_v1";
const LIKES_STORAGE_KEY = "2friend_persisted_likes_v1";
const FOLLOWING_STORAGE_KEY = "2friend_persisted_following_v1";
const COMMENTS_STORAGE_KEY = "2friend_persisted_comments_v1";
const FIRST_USED_AT_KEY = "2friend_first_used_at_v1";
const AD_GRACE_PERIOD_MS = 0;

function parseTimestampMs(val) {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return Number.isFinite(val) ? (val < 1e12 ? val * 1000 : val) : 0;
  const num = Number(val);
  if (Number.isFinite(num) && num > 0) return num < 1e12 ? num * 1000 : num;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function applyRepoLogoFallback() {
  const repoLogo = "1795486781322.png";
  document.querySelectorAll('img[src="logo.png"]').forEach((img) => {
    img.dataset.fallbackLogo = "logo.png";
    img.onerror = function () {
      if (this.dataset.fallbackLogo) {
        const nextSrc = this.dataset.fallbackLogo;
        this.dataset.fallbackLogo = "";
        this.src = nextSrc;
      } else {
        this.style.display = "none";
      }
    };
    img.src = repoLogo;
  });
}

async function safeWorkerFetch(path, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, unauthorized: true, status: res.status, data: null };
    }
    const data = await res.json().catch(() => null);
    return { ok: res.ok, unauthorized: false, status: res.status, data };
  } catch (err) {
    return { ok: false, unauthorized: false, status: 0, data: null, error: err };
  } finally {
    clearTimeout(timer);
  }
}

function read2FriendStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function write2FriendStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}

function getFollowingSet(userName = loggedInUser) {
  const all = read2FriendStorage(FOLLOWING_STORAGE_KEY, {});
  const key = resolvePublicDisplayName(userName || "User");
  const list = Array.isArray(all[key]) ? all[key] : [];
  return new Set(list.map(resolvePublicDisplayName));
}

function saveFollowingSet(set, userName = loggedInUser) {
  const all = read2FriendStorage(FOLLOWING_STORAGE_KEY, {});
  const key = resolvePublicDisplayName(userName || "User");
  all[key] = Array.from(set);
  write2FriendStorage(FOLLOWING_STORAGE_KEY, all);
}

function isFollowingUser(targetAuthor) {
  const target = resolvePublicDisplayName(targetAuthor || "");
  if (!target) return false;
  return getFollowingSet(loggedInUser).has(target);
}

function getFollowerCountForAuthor(targetAuthor) {
  const target = resolvePublicDisplayName(targetAuthor || "");
  if (!target) return 0;
  const all = read2FriendStorage(FOLLOWING_STORAGE_KEY, {});
  let count = 0;
  Object.values(all || {}).forEach((list) => {
    if (Array.isArray(list) && list.map(resolvePublicDisplayName).includes(target)) {
      count++;
    }
  });
  return count;
}

function applyFollowButtonUI(btn, following) {
  if (!btn) return;
  btn.innerText = following ? "Following" : "Follow";
  btn.style.background = following ? "#4ade80" : "#ff2a6d";
  btn.style.color = following ? "#000" : "#fff";
}

function syncAllFollowButtonsForAuthor(targetAuthor, following, serverFollowersCount = null) {
  const target = resolvePublicDisplayName(targetAuthor || "");
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(slide => {
    if (resolvePublicDisplayName(slide.dataset.author || "") === target) {
      const btn = slide.querySelector(".follow-chip");
      if (btn) applyFollowButtonUI(btn, following);
    }
  });

  const activeOwner = resolvePublicDisplayName(viewingProfileUser || loggedInUser || "");
  const profileFollowBtn = document.getElementById("profileFollowBtn");
  if (profileFollowBtn && activeOwner === target && target !== resolvePublicDisplayName(loggedInUser || "")) {
    applyFollowButtonUI(profileFollowBtn, following);
  }

  const followersEl = document.getElementById("userFollowersCount");
  if (followersEl && activeOwner === target) {
    const fallbackCount = getFollowerCountForAuthor(target);
    const nextCount = typeof serverFollowersCount === "number" ? Math.max(0, serverFollowersCount) : fallbackCount;
    followersEl.innerText = String(nextCount);
  }
}

function getPersistedLikeState(reelId, userName = loggedInUser) {
  const all = read2FriendStorage(LIKES_STORAGE_KEY, {});
  const byReel = all && all[String(reelId)] ? all[String(reelId)] : {};
  return byReel && byReel[String(userName || "User")] ? byReel[String(userName || "User")] : null;
}

function savePersistedLikeState(reelId, userName, liked, count) {
  const all = read2FriendStorage(LIKES_STORAGE_KEY, {});
  const key = String(reelId || "");
  if (!key) return;
  if (!all[key] || typeof all[key] !== "object") all[key] = {};
  all[key][String(userName || "User")] = { liked: Boolean(liked), count: Math.max(0, Number(count) || 0), updatedAt: Date.now() };
  write2FriendStorage(LIKES_STORAGE_KEY, all);
}

function getLocalReelComments(reelId) {
  const all = read2FriendStorage(COMMENTS_STORAGE_KEY, {});
  const rows = all && Array.isArray(all[String(reelId)]) ? all[String(reelId)] : [];
  return rows;
}

function saveLocalReelComment(reelId, author, text) {
  const key = String(reelId || "");
  if (!key) return null;
  const all = read2FriendStorage(COMMENTS_STORAGE_KEY, {});
  if (!Array.isArray(all[key])) all[key] = [];
  const item = { id: "local-comment-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8), author: String(author || "User"), text: String(text || ""), timestamp: Date.now() };
  all[key].push(item);
  all[key] = all[key].slice(-500);
  write2FriendStorage(COMMENTS_STORAGE_KEY, all);
  return item;
}

function mergeReelComments(serverComments, localComments) {
  const merged = [];
  const seen = new Set();
  [...(Array.isArray(serverComments) ? serverComments : []), ...(Array.isArray(localComments) ? localComments : [])].forEach(c => {
    if (!c) return;
    const author = String(c.author || c.user || "User");
    const body = String(c.text || c.comment || "");
    const stamp = parseTimestampMs(c.timestamp || c.created_at || 0);
    const key = author.toLowerCase() + "\u0000" + body.trim();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push({ ...c, author, text: body, timestamp: stamp });
  });
  return merged.sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
}

function getUserAvatarDataUrl(userName) {
  try { return localStorage.getItem("2friend_avatar_" + resolvePublicDisplayName(userName || "User")) || ""; }
  catch (e) { return ""; }
}

function renderProfileAvatarContent(container, userName) {
  if (!container) return;
  const name = resolvePublicDisplayName(userName || "User");
  const photo = getUserAvatarDataUrl(name);
  container.innerHTML = "";
  if (photo) {
    const img = document.createElement("img");
    img.src = photo;
    img.alt = name;
    img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;";
    container.appendChild(img);
  } else {
    container.textContent = isFounderAccount(name) ? "2F" : (name.replace(/^@/, "").slice(0, 2).toUpperCase() || "U");
  }
}

function makeReelAvatar(userName) {
  const avatar = document.createElement("span");
  avatar.className = "reel-user-avatar";
  const photo = getUserAvatarDataUrl(userName);
  if (photo) {
    const img = document.createElement("img");
    img.src = photo;
    img.alt = resolvePublicDisplayName(userName);
    avatar.appendChild(img);
  } else {
    const name = resolvePublicDisplayName(userName || "User");
    avatar.textContent = isFounderAccount(name) ? "2F" : (name.replace(/^@/, "").slice(0, 2).toUpperCase() || "U");
  }
  return avatar;
}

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

let authMode = "signup";
let safetyTarget = { reelId: "", author: "" };
let viewingProfileUser = null;
let isFeedFullscreenMode = false;
let selectedUploadAudioMixMode = "both";

const ROYALTY_FREE_CATALOG = {
  none: { label: "Original Audio (Copyright-Free)", type: "none" },
  track_desh_beats: { label: "🎶 Desh Ki Dhadkan (Copyright-Free)", type: "melody", notes: [261.63, 329.63, 392.00, 523.25, 392.00, 329.63], tempoMs: 360, wave: "triangle" },
  track_happy_vlog: { label: "🎸 Khushiyon Ka Safar (Copyright-Free)", type: "melody", notes: [293.66, 369.99, 440.00, 587.33, 440.00, 369.99], tempoMs: 320, wave: "sine" },
  track_emotional_flute: { label: "🪈 Shant Bansuri Dhun (Copyright-Free)", type: "melody", notes: [329.63, 392.00, 493.88, 587.33, 493.88, 392.00], tempoMs: 520, wave: "sine" },
  track_motivational: { label: "🔥 Jeet Ki Udaan (Motivational Tune)", type: "melody", notes: [220.00, 277.18, 329.63, 440.00, 554.37, 440.00], tempoMs: 300, wave: "triangle" },
  dialogue_shukriya: { label: "🎙️ Dil Se Shukriya Dosto! (Royalty-Free)", type: "dialogue", speechText: "Dil se shukriya dosto, 2friend par judne ke liye!" },
  dialogue_namaste: { label: "🎙️ Namaste India, Swagat Hai 2friend Par!", type: "dialogue", speechText: "Namaste India, swagat hai 2friend par!" }
};

let activeSynthCtx = null;
let activeSynthTimer = null;
let activePlayingTrackId = "none";

function stopRoyaltyFreeAudio() {
  if (activeSynthTimer) { clearInterval(activeSynthTimer); activeSynthTimer = null; }
  if (activeSynthCtx) { try { activeSynthCtx.close(); } catch (e) {} activeSynthCtx = null; }
  if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  activePlayingTrackId = "none";
  const prevBtn = document.getElementById("previewMusicBtn");
  if (prevBtn) prevBtn.textContent = "▶ सुनें";
}

function startRoyaltyFreeAudio(trackId, volumeLevel = 0.22) {
  stopRoyaltyFreeAudio();
  const spec = ROYALTY_FREE_CATALOG[trackId];
  if (!spec || spec.type === "none") return;
  activePlayingTrackId = trackId;
  if (spec.type === "dialogue") {
    if ("speechSynthesis" in window) {
      try {
        const utter = new SpeechSynthesisUtterance(spec.speechText);
        utter.lang = "hi-IN"; utter.rate = 0.96; utter.volume = Math.min(1, Math.max(0.2, volumeLevel * 2.5));
        window.speechSynthesis.speak(utter);
      } catch (e) {}
    }
    return;
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    activeSynthCtx = ctx;
    let step = 0;
    const playNote = () => {
      if (!activeSynthCtx || activeSynthCtx.state === "closed") return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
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

function onRoyaltyFreeTrackChange() {
  stopRoyaltyFreeAudio();
  const sel = document.getElementById("royaltyFreeTrackSelect");
  const mixBox = document.getElementById("audioMixOptionsBox");
  if (!sel || !mixBox) return;
  mixBox.style.display = sel.value === "none" ? "none" : "flex";
}

function setUploadAudioMixMode(mode) {
  selectedUploadAudioMixMode = mode === "music_only" ? "music_only" : "both";
  const bothBtn = document.getElementById("mixModeBothBtn");
  const onlyBtn = document.getElementById("mixModeMusicOnlyBtn");
  if (bothBtn) bothBtn.classList.toggle("active", selectedUploadAudioMixMode === "both");
  if (onlyBtn) onlyBtn.classList.toggle("active", selectedUploadAudioMixMode === "music_only");
}

function togglePreviewRoyaltyFreeTrack() {
  const sel = document.getElementById("royaltyFreeTrackSelect");
  const btn = document.getElementById("previewMusicBtn");
  if (!sel || !btn) return;
  if (activePlayingTrackId !== "none") { stopRoyaltyFreeAudio(); return; }
  if (sel.value === "none") { showAppToast("पहले सूची में से कोई कॉपीराइट-फ़्री गाना या डायलॉग चुनें।"); return; }
  startRoyaltyFreeAudio(sel.value, 0.25);
  btn.textContent = "⏹ रोकें";
}

function insertEmojiIntoInput(inputId, emoji) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.value = (inp.value || "") + emoji;
  inp.focus();
}

function resolvePublicDisplayName(rawName) {
  const val = String(rawName || "").trim();
  if (!val) return "User";
  const lower = val.toLowerCase();
  if (
    lower === "to friend founder" ||
    lower === "2friend founder" ||
    lower === "2friend" ||
    lower === "2friend_founder" ||
    lower === "@2friend_founder" ||
    val === "टू फ्रेंड फाउंडर"
  ) {
    return FOUNDER_DISPLAY_NAME;
  }
  return val;
}

function isFounderAccount(name) {
  return resolvePublicDisplayName(name) === FOUNDER_DISPLAY_NAME;
}

function enterFeedFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  isFeedFullscreenMode = true;
  feed.classList.add("tf-feed-fullscreen");
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(s => s.classList.add("tf-slide-fullscreen"));
  syncFeedPlaybackOnScroll();
}

function exitFeedFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  isFeedFullscreenMode = false;
  if (feed) feed.classList.remove("tf-feed-fullscreen");
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(s => s.classList.remove("tf-slide-fullscreen"));
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  syncFeedPlaybackOnScroll();
}

function handleSingleTapFullscreen(event, videoId, ctrlId, spkId) {
  if (event) event.stopPropagation();
  if (isFeedFullscreenMode) {
    togglePlayPauseOnly(videoId, ctrlId, spkId);
  } else {
    enterFeedFullscreen();
    try { window.history.pushState({ twofriendView: "fullscreen" }, ""); } catch (e) {}
    const video = document.getElementById(videoId);
    if (video && video.paused) togglePlayPauseOnly(videoId, ctrlId, spkId);
  }
}

function syncSlideOverlayAudio(slide, video) {
  if (!slide || !video) return;
  const trackId = slide.dataset.audioTrack || "none";
  const audioMode = slide.dataset.audioMode || "both";
  if (!trackId || trackId === "none") { stopRoyaltyFreeAudio(); video.muted = userPrefersMuted; return; }
  if (userPrefersMuted || video.paused) { stopRoyaltyFreeAudio(); video.muted = true; return; }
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
    pauseAndMuteOtherVideos(videoId);
    if (video.ended || video.currentTime >= MAX_VIDEO_DURATION_SEC) video.currentTime = 0;
    if (!video.getAttribute("src") && video.dataset.videoSrc) { video.src = video.dataset.videoSrc; video.load(); }
    else if (video.readyState === 0) video.load();
    video.muted = userPrefersMuted;
    if (!video.muted) video.volume = 1.0;
    if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
    video.play().then(() => { ctrl.style.display = "none"; syncSlideOverlayAudio(slide, video); }).catch(() => {
      video.muted = true;
      if (spk) spk.innerText = "🔇";
      video.play().then(() => { ctrl.style.display = "none"; }).catch(() => { ctrl.style.display = "flex"; });
    });
  } else {
    video.pause();
    stopRoyaltyFreeAudio();
    if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
    ctrl.style.display = "flex";
  }
}

async function shareReel(reelId, videoId) {
  const slide = document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  const desc = slide?.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
  const vid = document.getElementById(videoId);
  const rawCand = (vid && (vid.currentSrc || vid.dataset.videoSrc)) || "";
  const baseDomainUrl = (window.location.hostname === "2friend.app") ? window.location.href : APP_DOMAIN;
  const shareUrl = (rawCand && !rawCand.startsWith("blob:")) ? rawCand : baseDomainUrl;

  if (navigator.share) {
    try { await navigator.share({ title: "2friend Video", text: desc, url: shareUrl }); return; } catch (e) {}
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(shareUrl); showAppToast("🔗 वीडियो लिंक कॉपी हो गया है!"); return; } catch (e) {}
  }
  showAppToast("🔗 लिंक: " + shareUrl);
}

function initGoogleSignInSmooth() {
  try {
    if (window.google && window.google.accounts && window.google.accounts.id) {
      window.google.accounts.id.initialize({
        client_id: "857463414976-qe5jfut213pj6mmjvml1hasmicc255q2.apps.googleusercontent.com",
        callback: handleGoogleCredentialResponse,
        auto_select: false,
        ux_mode: "popup"
      });
      const btnBox = document.getElementById("googleSignInBtnBox");
      if (btnBox && !btnBox.dataset.rendered) {
        btnBox.dataset.rendered = "true";
        window.google.accounts.id.renderButton(btnBox, { type: "standard", shape: "pill", theme: "filled_blue", text: "signin_with", size: "large", logo_alignment: "left" });
      }
    }
  } catch (e) {}
}

window.addEventListener("load", initGoogleSignInSmooth);
setTimeout(initGoogleSignInSmooth, 800);

async function handleGoogleCredentialResponse(response) {
  const errEl = document.getElementById("authErrorMsg");
  if (errEl) errEl.textContent = "";
  try {
    if (!response || !response.credential) throw new Error("Google credential प्राप्त नहीं हुआ");
    if (!window.firebaseAuth || !window.firebase) throw new Error("Firebase शुरू नहीं हो पाया।");
    const googleCredential = window.firebase.auth.GoogleAuthProvider.credential(response.credential);
    const result = await window.firebaseAuth.signInWithCredential(googleCredential);
    const firebaseUser = result && result.user;
    if (!firebaseUser) throw new Error("Firebase यूज़र सत्यापित नहीं हुआ");
    const idToken = await firebaseUser.getIdToken(true);
    const rawGoogleName = firebaseUser.displayName || firebaseUser.email || "User";
    const email = firebaseUser.email || "";
    const publicName = resolvePublicDisplayName(rawGoogleName);

    saveRegisteredUserLocal(publicName.toLowerCase(), "google_oauth", publicName);
    try {
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({ username: email || rawGoogleName, publicName, provider: "google_firebase", firebaseUid: firebaseUser.uid, loggedInAt: Date.now() }));
    } catch (e) {}

    const syncResponse = await fetch(`${API_BASE}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
      body: JSON.stringify({ email, publicName, firebaseUid: firebaseUser.uid })
    });
    if (!syncResponse.ok) throw new Error("सर्वर से लॉगिन सत्यापन नहीं हो सका (" + syncResponse.status + ")");
    await completeLoginSession(publicName);
  } catch (err) {
    if (errEl) {
      const code = err && err.code ? " (" + err.code + ")" : "";
      errEl.textContent = "Google लॉगिन पूरा नहीं हो सका" + code + ": " + (err && err.message ? err.message : "कृपया पुनः प्रयास करें।");
    }
  }
}

function switchAuthMode(mode) {
  authMode = mode === "signup" ? "signup" : "login";
  const confirmInput = document.getElementById("confirmPasswordInput");
  const errEl = document.getElementById("authErrorMsg");
  const btnIn = document.getElementById("tabSignInBtn");
  const btnUp = document.getElementById("tabSignUpBtn");
  const submitBtn = document.getElementById("authSubmitBtn");
  if (errEl) errEl.textContent = "";
  if (authMode === "signup") {
    if (confirmInput) confirmInput.style.display = "block";
    if (btnIn) btnIn.classList.remove("active");
    if (btnUp) btnUp.classList.add("active");
    if (submitBtn) submitBtn.textContent = "अकाउंट बनाएं और शुरू करें";
  } else {
    if (confirmInput) confirmInput.style.display = "none";
    if (btnIn) btnIn.classList.add("active");
    if (btnUp) btnUp.classList.remove("active");
    if (submitBtn) submitBtn.textContent = "लॉगिन करें";
  }
}

function getRegisteredUsersMap() {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === "object") ? parsed : {};
  } catch (e) { return {}; }
}

function saveRegisteredUserLocal(usernameKey, password, publicName) {
  try {
    const users = getRegisteredUsersMap();
    users[usernameKey] = { password, publicName, updatedAt: Date.now() };
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(users));
  } catch (e) {}
}

async function handleAuthSubmit() {
  const uRaw = document.getElementById("loginUsername").value.trim();
  const pass = document.getElementById("loginPassword").value.trim();
  const confirmPass = document.getElementById("confirmPasswordInput").value.trim();
  const errEl = document.getElementById("authErrorMsg");
  if (errEl) errEl.textContent = "";
  if (!uRaw) { if (errEl) errEl.textContent = "कृपया अपना नाम या यूज़रनेम दर्ज करें।"; return; }
  if (!pass || pass.length < 4) { if (errEl) errEl.textContent = "कृपया कम से कम 4 अक्षरों का पासवर्ड दर्ज करें।"; return; }

  const normKey = uRaw.toLowerCase();
  const publicName = resolvePublicDisplayName(uRaw);
  const usersMap = getRegisteredUsersMap();

  if (authMode === "signup") {
    if (pass !== confirmPass) { if (errEl) errEl.textContent = "दोनों पासवर्ड एक जैसे नहीं हैं।"; return; }
    if (usersMap[normKey]) { if (errEl) errEl.textContent = "यह नाम पहले से बना हुआ है, कृपया लॉगिन टैब चुनें।"; return; }
    saveRegisteredUserLocal(normKey, pass, publicName);
    safeWorkerFetch("/api/auth/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: uRaw, password: pass, publicName }) }).catch(() => {});
  } else {
    if (usersMap[normKey] && usersMap[normKey].password !== pass) { if (errEl) errEl.textContent = "गलत पासवर्ड!"; return; }
    if (!usersMap[normKey]) saveRegisteredUserLocal(normKey, pass, publicName);
    safeWorkerFetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: uRaw, password: pass }) }).catch(() => {});
  }

  try { localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({ username: uRaw, publicName, loggedInAt: Date.now() })); } catch (e) {}
  await completeLoginSession(publicName);
}

async function completeLoginSession(publicName) {
  loggedInUser = resolvePublicDisplayName(publicName || "User");
  viewingProfileUser = null;
  document.getElementById("displayUser").innerText = loggedInUser;
  document.getElementById("auth-screen").style.display = "none";

  renderProfileScreenForUser(loggedInUser);
  renderStoriesBar();
  navigateTab("home", document.querySelectorAll(".nav-tab")[0]);
  const feed = document.getElementById("reelsFeedContainer");
  if (feed) feed.scrollTop = 0;

  syncFeedPlaybackOnScroll();
  sendUserPresenceHeartbeat();

  invalidateServerFeedCache();
  await syncFeedFromD1AndR2(true);
  applyBlockedAndReportedFilters();
  if (feed) feed.scrollTop = 0;
  syncFeedPlaybackOnScroll();

  if (window.OneSignalDeferred) {
    window.OneSignalDeferred.push(async function(OneSignal) { await checkAndSyncPushStatus(OneSignal); });
  }
}

function handleLogout() {
  if (isFounderAccount(loggedInUser)) return;
  exitFeedFullscreen();
  pauseAllVideosAndMute();
  try { localStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
  document.getElementById("loginPassword").value = "";
  document.getElementById("confirmPasswordInput").value = "";
  document.getElementById("authErrorMsg").textContent = "";
  switchAuthMode("login");
  document.getElementById("auth-screen").style.display = "flex";
}

const PRESENCE_STORAGE_KEY = "2friend_device_presence_v1";
const PRESENCE_DEVICE_ID_KEY = "2friend_device_uid_v1";
const HEARTBEAT_INTERVAL_MS = 30000;
const ONLINE_WINDOW_MS = 3 * 60 * 1000;
const ACTIVE_24H_WINDOW_MS = 24 * 60 * 60 * 1000;
let serverOnlineUsersCache = [];

function getDevicePresenceId() {
  try {
    let uid = localStorage.getItem(PRESENCE_DEVICE_ID_KEY);
    if (!uid) { uid = "dev_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7); localStorage.setItem(PRESENCE_DEVICE_ID_KEY, uid); }
    return uid;
  } catch (e) { return "dev_guest"; }
}

function updateLocalPresenceFallback(userName) {
  try {
    const raw = localStorage.getItem(PRESENCE_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const key = String(userName || getDevicePresenceId());
    map[key] = { name: resolvePublicDisplayName(userName || "User"), lastSeen: Date.now() };
    const cutoff = Date.now() - ACTIVE_24H_WINDOW_MS;
    Object.keys(map).forEach(k => { if (!map[k] || (map[k].lastSeen || 0) < cutoff) delete map[k]; });
    localStorage.setItem(PRESENCE_STORAGE_KEY, JSON.stringify(map));
  } catch (e) {}
}

async function sendUserPresenceHeartbeat() {
  if (document.visibilityState !== "visible") return;
  const authScreen = document.getElementById("auth-screen");
  if (authScreen && authScreen.style.display !== "none") return;

  const currentUser = resolvePublicDisplayName(loggedInUser || "User");
  const deviceId = getDevicePresenceId();
  updateLocalPresenceFallback(currentUser);

  const headers = { "Content-Type": "application/json" };
  try {
    const firebaseUser = window.firebaseAuth?.currentUser;
    if (firebaseUser) {
      const idToken = await firebaseUser.getIdToken();
      if (idToken) headers["Authorization"] = `Bearer ${idToken}`;
    }
  } catch (e) {}

  await safeWorkerFetch("/api/presence/ping", {
    method: "POST",
    headers,
    body: JSON.stringify({ user: currentUser, deviceId, isFounder: isFounderAccount(currentUser), timestamp: Date.now() })
  });

  if (isFounderAccount(currentUser)) refreshFounderLiveUsersCount(false);
}

async function refreshFounderLiveUsersCount(isManual = false) {
  if (!isFounderAccount(loggedInUser)) return;
  const onlineEl = document.getElementById("founderOnlineNowCount");
  const totalEl = document.getElementById("founderTotalActiveCount");
  const listEl = document.getElementById("founderOnlineUsersList");
  const hintEl = document.getElementById("founderLiveSyncHint");
  if (!onlineEl || !totalEl) return;

  let onlineCount = 0;
  let totalActive24h = 0;
  let onlineNames = [];

  const res = await safeWorkerFetch(`/api/presence/stats?requester=${encodeURIComponent(FOUNDER_DISPLAY_NAME)}`);
  if (res.ok && res.data) {
    onlineNames = Array.isArray(res.data.onlineUsers) ? res.data.onlineUsers : (Array.isArray(res.data.users) ? res.data.users : []);
    onlineCount = typeof res.data.onlineCount === "number" ? res.data.onlineCount : onlineNames.length;
    totalActive24h = typeof res.data.active24hCount === "number" ? res.data.active24hCount : Math.max(onlineCount, res.data.totalCount || 0);
  }

  const uniqueOnlineNames = Array.from(new Set(onlineNames.map(n => resolvePublicDisplayName(typeof n === "string" ? n : (n?.user || n?.name || ""))))).filter(Boolean);
  serverOnlineUsersCache = uniqueOnlineNames;

  if (onlineCount === 0 && uniqueOnlineNames.length === 0) {
    try {
      const map = JSON.parse(localStorage.getItem(PRESENCE_STORAGE_KEY) || "{}");
      const now = Date.now();
      const entries = Object.values(map);
      const onlineEntries = entries.filter(u => u && (now - (u.lastSeen || 0)) <= ONLINE_WINDOW_MS);
      const activeEntries = entries.filter(u => u && (now - (u.lastSeen || 0)) <= ACTIVE_24H_WINDOW_MS);
      onlineCount = Math.max(1, onlineEntries.length);
      totalActive24h = Math.max(onlineCount, activeEntries.length);
      onlineEntries.forEach(u => { if (u?.name) uniqueOnlineNames.push(resolvePublicDisplayName(u.name)); });
    } catch (e) {
      onlineCount = 1;
      totalActive24h = 1;
    }
  }

  onlineEl.textContent = String(Math.max(onlineCount, uniqueOnlineNames.length, 1));
  totalEl.textContent = String(Math.max(totalActive24h, onlineCount, 1));

  if (listEl) {
    listEl.innerHTML = "";
    Array.from(new Set(uniqueOnlineNames)).slice(0, 20).forEach(pubName => {
      const pill = document.createElement("span");
      pill.className = "live-user-pill";
      pill.textContent = "🟢 " + pubName;
      listEl.appendChild(pill);
    });
  }

  syncOnlineUsersToRewardsList(uniqueOnlineNames);
  if (hintEl && isManual) {
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    hintEl.textContent = `अंतिम अपडेट: ${nowStr} • हर 30 सेकंड में ऑटो-अपडेट`;
  }
}

setInterval(sendUserPresenceHeartbeat, HEARTBEAT_INTERVAL_MS);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sendUserPresenceHeartbeat(); });

// Feed fetch & Newest-First sorting
function readServerFeedCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(SERVER_FEED_CACHE_KEY) || "null");
    if (cached && Array.isArray(cached.items)) return cached;
  } catch (e) {}
  return null;
}

function invalidateServerFeedCache() {
  try { localStorage.removeItem(SERVER_FEED_CACHE_KEY); } catch (e) {}
}

function resolvePlayableVideoUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("blob:") || s.startsWith("data:")) return s;
  if (s.startsWith("/")) return `${API_BASE}${s}`;
  return `${API_BASE}/${s}`;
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

async function fetchServerFeedReels(forceRefresh = false) {
  const cached = readServerFeedCache();
  if (!forceRefresh && cached && Number(cached.savedAt || 0) + SERVER_FEED_CACHE_TTL_MS > Date.now()) {
    return cached.items;
  }
  if (serverFeedFetchPromise && !forceRefresh) return serverFeedFetchPromise;

  const runner = (async () => {
    const endpoints = ["/api/feed", "/api/videos", "/api/reels"];
    const merged = [];
    const seenKeys = new Set();

    for (const ep of endpoints) {
      const res = await safeWorkerFetch(`${ep}?limit=80&offset=0&_t=${Date.now()}`);
      if (!res.ok || !res.data) continue;
      const data = res.data;
      const list = Array.isArray(data) ? data : (data.reels || data.videos || data.items || data.results || data.data || []);
      if (!Array.isArray(list)) continue;
      list.forEach(item => {
        if (!item || typeof item !== "object") return;
        const rawUrl = resolveFeedItemVideoUrl(item);
        const key = String(item.id || item.reelId || item.videoId || rawUrl);
        if (!key || seenKeys.has(key)) return;
        seenKeys.add(key);
        merged.push(item);
      });
      if (merged.length > 0) break;
    }

    if (merged.length > 0) {
      try { localStorage.setItem(SERVER_FEED_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), items: merged.slice(0, 80) })); } catch (e) {}
      return merged;
    }
    return cached && Array.isArray(cached.items) ? cached.items : merged;
  })();

  if (!forceRefresh) serverFeedFetchPromise = runner;
  try { return await runner; } finally { if (serverFeedFetchPromise === runner) serverFeedFetchPromise = null; }
}

async function syncFeedFromD1AndR2(forceRefresh = false) {
  try {
    const reels = await fetchServerFeedReels(forceRefresh);
    if (!Array.isArray(reels) || reels.length === 0) return;

    const blocked = getBlockedUsersSet();
    const reported = getReportedReelsSet();
    const feedContainer = document.getElementById("reelsFeedContainer");
    if (!feedContainer) return;

    const newestFirstReels = [...reels].sort((a, b) => {
      const diff = parseTimestampMs(b.created_at || b.createdAt || b.timestamp || b.uploaded_at) - parseTimestampMs(a.created_at || a.createdAt || a.timestamp || a.uploaded_at);
      if (diff !== 0) return diff;
      return String(b.id || "").localeCompare(String(a.id || ""));
    });

    const existingUrlSet = new Set(
      Array.from(feedContainer.querySelectorAll(".reel-slide video")).map(v => v.dataset.videoSrc || v.getAttribute("src") || "")
    );

    let addedAny = false;
    newestFirstReels.forEach((item) => {
      if (
        item.is_story === 1 || item.is_story === "1" || item.is_story === true || item.isStory === true ||
        String(item.type || "").toLowerCase() === "story" || String(item.kind || "").toLowerCase() === "story" ||
        String(item.r2_key || item.r2Key || "").toLowerCase().includes("stories/") ||
        String(item.caption || "").includes("__STORY_ONLY__")
      ) return;

      const videoUrl = resolveFeedItemVideoUrl(item);
      if (!videoUrl) return;

      const reelId = String(item.id || item.reelId || item.videoId || videoUrl);
      const author = resolvePublicDisplayName(item.display_name || item.author || item.username || item.user || item.uploader || "User");

      if (reported.has(reelId) || (author && blocked.has(author))) return;
      if (loadedRemoteReelIds.has(reelId) || existingUrlSet.has(videoUrl)) {
        const existingSlide = feedContainer.querySelector(`.reel-slide[data-reel-id="${CSS.escape(reelId)}"]`);
        if (existingSlide) {
          const likes = Number(item.likes_count ?? item.likes ?? item.likeCount ?? item.like_count ?? 0);
          const comments = Number(item.comments_count ?? item.commentsCount ?? item.commentCount ?? item.comment_count ?? 0);
          const counts = existingSlide.querySelectorAll(".side-count");
          if (counts[0] && !getPersistedLikeState(reelId, loggedInUser)) counts[0].textContent = String(likes);
          if (counts[1]) counts[1].textContent = String(Math.max(comments, getLocalReelComments(reelId).length));
        }
        return;
      }

      loadedRemoteReelIds.add(reelId);
      existingUrlSet.add(videoUrl);

      const caption = item.caption || item.description || item.title || "2friend Reel #2friend";
      const likes = Number(item.likes_count ?? item.likes ?? item.likeCount ?? item.like_count ?? 0);
      const comments = Number(item.comments_count ?? item.commentsCount ?? item.commentCount ?? item.comment_count ?? 0);

      appendVideoSlideToFeed(videoUrl, caption, author, false, {
        reelId, likes, comments,
        audioTrack: item.audioTrack || item.audio_track || "none",
        audioMode: item.audioMode || item.audio_mode || "both"
      });
      addedAny = true;
    });

    insertSixReelAdSlides();
    enforceMaxTwoVideoPreload();
    renderBookmarkedVideos();
    renderProfileScreenForUser(viewingProfileUser || loggedInUser);
    if (document.getElementById("view-search")?.classList.contains("active")) renderSearchScreen();
    if (addedAny) feedContainer.scrollTop = 0;
    syncFeedPlaybackOnScroll();
  } catch (err) {}
}

// Remaining helper & UI functions (Search, Profile, Rewards, Stories, Chat, Comments, Init)
function getAllKnownProfiles() {
  const map = new Map();
  const addProfile = (rawName, roleHint = "") => {
    const pub = resolvePublicDisplayName(rawName);
    if (!pub) return;
    if (!map.has(pub)) {
      map.set(pub, { name: pub, isFounder: isFounderAccount(pub), subtitle: isFounderAccount(pub) ? "Official Founder • 2friend" : (roleHint || "2friend Creator") });
    }
  };
  addProfile(FOUNDER_DISPLAY_NAME, "Official Founder • 2friend");
  if (loggedInUser) addProfile(loggedInUser, "Your Profile");
  serverOnlineUsersCache.forEach(u => addProfile(u, "Online Now"));
  const regMap = getRegisteredUsersMap();
  Object.values(regMap).forEach(u => { if (u && u.publicName) addProfile(u.publicName, "2friend Member"); });
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(slide => { if (slide.dataset.author) addProfile(slide.dataset.author, "Creator"); });
  (typeof storiesList !== "undefined" ? storiesList : []).forEach(st => { if (st && st.user) addProfile(st.user, "Creator"); });
  return Array.from(map.values());
}

function clearSearchQuery() {
  const inp = document.getElementById("globalSearchInput");
  if (inp) { inp.value = ""; inp.focus(); }
  renderSearchScreen();
}

function renderSearchScreen() {
  const inputEl = document.getElementById("globalSearchInput");
  const clearBtn = document.getElementById("searchClearBtn");
  const usersSection = document.getElementById("searchUsersSection");
  const usersListEl = document.getElementById("searchUsersList");
  const usersCountEl = document.getElementById("searchUsersCount");
  const videosHeadingEl = document.getElementById("searchVideosHeading");
  const videosCountEl = document.getElementById("searchVideosCount");
  const videosGridEl = document.getElementById("searchVideosGrid");

  const query = (inputEl ? inputEl.value : "").trim().toLowerCase();
  if (clearBtn) clearBtn.style.display = query ? "flex" : "none";
  const allSlides = Array.from(document.querySelectorAll("#reelsFeedContainer .reel-slide"));

  if (query) {
    const matchedUsers = getAllKnownProfiles().filter(p => p.name.toLowerCase().includes(query));
    if (usersSection) usersSection.style.display = "block";
    if (usersCountEl) usersCountEl.textContent = String(matchedUsers.length);
    if (usersListEl) {
      if (matchedUsers.length === 0) {
        usersListEl.innerHTML = `<div style="font-size:12px; color:#888; padding:6px 2px;">"${inputEl.value.trim()}" नाम से कोई प्रोफ़ाइल नहीं मिली।</div>`;
      } else {
        usersListEl.innerHTML = "";
        matchedUsers.forEach(u => {
          const row = document.createElement("div");
          row.className = "search-user-row";
          row.onclick = () => openPublicUserProfile(u.name);
          const init = u.isFounder ? "2F" : (u.name.replace(/^@/, "").slice(0, 2).toUpperCase() || "U");
          row.innerHTML = `<div class="search-user-left"><div class="search-user-avatar">${init}</div><div style="min-width:0;"><div style="font-size:14px; font-weight:800; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${u.name}</div><div style="font-size:11px; color:${u.isFounder ? '#ffb74d' : '#9ca3af'};">${u.subtitle}</div></div></div><span style="background:#1f2937; color:#fff; border:1px solid #374151; padding:5px 10px; border-radius:8px; font-size:11.5px; font-weight:700;">प्रोफ़ाइल देखें</span>`;
          usersListEl.appendChild(row);
        });
      }
    }
    const matchedSlides = allSlides.filter(slide => {
      const author = resolvePublicDisplayName(slide.dataset.author || "").toLowerCase();
      const desc = (slide.querySelector(".reel-desc")?.textContent || "").toLowerCase();
      return author.includes(query) || desc.includes(query);
    });
    if (videosHeadingEl) videosHeadingEl.textContent = `🎬 "${inputEl.value.trim()}" के वीडियो कंटेंट`;
    if (videosCountEl) videosCountEl.textContent = String(matchedSlides.length);
    renderSearchVideoCards(videosGridEl, matchedSlides, "इस नाम से अभी कोई वीडियो नहीं मिला।");
  } else {
    if (usersSection) usersSection.style.display = "none";
    if (videosHeadingEl) videosHeadingEl.textContent = "🔥 लोकप्रिय और चुनिंदा लोगों के वीडियो";
    if (videosCountEl) videosCountEl.textContent = String(allSlides.length);
    renderSearchVideoCards(videosGridEl, allSlides, "अभी कोई वीडियो उपलब्ध नहीं है।");
  }
}

function renderSearchVideoCards(container, slides, emptyMsg) {
  if (!container) return;
  if (!slides || slides.length === 0) {
    container.innerHTML = `<div style="grid-column:1/-1; font-size:12px; color:#888; padding:12px 0; text-align:center;">${emptyMsg}</div>`;
    return;
  }
  container.innerHTML = "";
  slides.forEach(slide => {
    const rId = slide.dataset.reelId || "";
    const author = resolvePublicDisplayName(slide.dataset.author || FOUNDER_DISPLAY_NAME);
    const desc = slide.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
    const card = document.createElement("div");
    card.className = "search-video-card";
    card.onclick = () => playSearchResultInHome(rId);

    const vidEl = slide.querySelector("video");
    const vSrc = vidEl ? (vidEl.dataset.videoSrc || vidEl.currentSrc || vidEl.getAttribute("src") || "") : "";
    const thumb = document.createElement("div");
    thumb.className = "search-video-thumb";
    thumb.style.cssText = "background:linear-gradient(145deg,#161822,#1f2937 60%,#0f172a);display:flex;align-items:center;justify-content:center;";
    if (vSrc) {
      const thumbVid = document.createElement("video");
      thumbVid.src = vSrc; thumbVid.muted = true; thumbVid.playsInline = true; thumbVid.preload = "metadata";
      thumbVid.setAttribute("controlsList", "nodownload");
      thumbVid.addEventListener("loadeddata", () => { try { thumbVid.currentTime = 0.1; } catch (e) {} }, { once: true });
      thumb.appendChild(thumbVid);
    }
    const playIcon = document.createElement("div");
    playIcon.style.cssText = "position:absolute; width:42px; height:42px; border-radius:50%; background:rgba(0,0,0,0.48); border:1px solid rgba(255,255,255,0.35); display:flex; align-items:center; justify-content:center; font-size:18px; color:#fff;";
    playIcon.textContent = "▶";
    thumb.appendChild(playIcon);
    const badge = document.createElement("div"); badge.className = "search-video-badge"; badge.textContent = `▶ ${author}`;
    thumb.appendChild(badge);

    const meta = document.createElement("div"); meta.className = "search-video-meta";
    meta.innerHTML = `<div style="font-size:12px; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${desc}</div><div style="font-size:10.5px; color:#9ca3af;">${author}</div>`;
    card.appendChild(thumb); card.appendChild(meta); container.appendChild(card);
  });
}

async function openComments(cntEl, reelId) {
  currentCommentCountEl = cntEl;
  currentActiveReelId = reelId || "reel-1";
  const sheet = document.getElementById("commentSheet");
  if (!sheet.classList.contains("open")) {
    sheet.classList.add("open");
    try { window.history.pushState({ twofriendModal: "comments" }, ""); } catch (e) {}
  }
  const list = document.getElementById("commentsList");
  const localComments = getLocalReelComments(currentActiveReelId);
  list.innerHTML = localComments.length > 0 ? "" : `<div style="color:#9ca3af;">कमेंट लोड हो रहे हैं...</div>`;
  if (localComments.length > 0) renderCommentsList(localComments);
  const comments = await fetchReelComments(currentActiveReelId);
  if (comments.length > 0) {
    renderCommentsList(comments);
    if (currentCommentCountEl) currentCommentCountEl.textContent = String(comments.length);
  } else if (localComments.length === 0) {
    list.innerHTML = `<div style="color:#9ca3af;">अभी कोई कमेंट नहीं है। पहले कमेंट करें!</div>`;
  }
}

function renderCommentsList(comments) {
  const list = document.getElementById("commentsList");
  if (!list) return;
  list.innerHTML = "";
  comments.forEach(c => {
    const div = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `${resolvePublicDisplayName(c.author || "User")}: `;
    div.appendChild(strong);
    div.appendChild(document.createTextNode(c.text || ""));
    list.appendChild(div);
  });
}

async function postComment() {
  const inp = document.getElementById("commentInput");
  const text = inp.value.trim();
  if (!text) return;
  inp.value = "";
  saveLocalReelComment(currentActiveReelId, loggedInUser, text);
  const merged = mergeReelComments([], getLocalReelComments(currentActiveReelId));
  renderCommentsList(merged);
  const list = document.getElementById("commentsList");
  if (list) list.scrollTop = list.scrollHeight;
  if (currentCommentCountEl) currentCommentCountEl.innerText = String((parseInt(currentCommentCountEl.innerText, 10) || 0) + 1);
  try {
    await saveReelComment(currentActiveReelId, loggedInUser, text);
    const serverMerged = await fetchReelComments(currentActiveReelId);
    if (serverMerged.length > 0) {
      renderCommentsList(serverMerged);
      if (currentCommentCountEl) currentCommentCountEl.innerText = String(serverMerged.length);
    }
  } catch (err) {}
}

function toggleLike(btn, cntEl, reelId) {
  const liked = !btn.classList.contains("liked");
  btn.classList.toggle("liked", liked);
  const updated = Math.max(0, liked ? (parseInt(cntEl.innerText, 10) || 0) + 1 : (parseInt(cntEl.innerText, 10) || 0) - 1);
  cntEl.innerText = String(updated);
  savePersistedLikeState(reelId, loggedInUser, liked, updated);
  syncLikeToServer(reelId, liked, updated);
}

async function syncLikeToServer(reelId, liked, totalCount) {
  await safeWorkerFetch("/api/like", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId, reel_id: reelId, user: loggedInUser, liked, likes: totalCount })
  });
}

async function fetchReelComments(reelId) {
  let serverComments = [];
  const res = await safeWorkerFetch(`/api/comments?reelId=${encodeURIComponent(reelId)}&reel_id=${encodeURIComponent(reelId)}`);
  if (res.ok && res.data) {
    serverComments = Array.isArray(res.data) ? res.data : (Array.isArray(res.data.comments) ? res.data.comments : []);
  }
  return mergeReelComments(serverComments, getLocalReelComments(reelId));
}

async function saveReelComment(reelId, author, text) {
  const res = await safeWorkerFetch("/api/comments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId, reel_id: reelId, author, text })
  });
  if (!res.ok) throw new Error(`Comment save error: ${res.status}`);
  return res.data || {};
}

// Note: keep all existing DOM IDs & handlers intact for uploadVideo, publishVideoToFeed, stories, chat, and initApp
(async function initApp() {
  applyRepoLogoFallback();
  switchAuthMode("signup");
  loadBookmarkedVideos();
  loadSavedChatMessages();
  loadFounderRewardsState();
  applyFourDayAdVisibility();

  document.querySelector('#reelsFeedContainer .reel-slide[data-reel-id="reel-1"]')?.remove();
  await initStories();
  renderNotificationsList();

  let savedSession = null;
  try { const raw = localStorage.getItem(AUTH_SESSION_KEY); if (raw) savedSession = JSON.parse(raw); } catch (e) {}

  if (savedSession && savedSession.publicName) {
    loggedInUser = resolvePublicDisplayName(savedSession.publicName);
    viewingProfileUser = null;
    document.getElementById("displayUser").innerText = loggedInUser;
    document.getElementById("auth-screen").style.display = "none";
    renderProfileScreenForUser(loggedInUser);
    renderStoriesBar();
    sendUserPresenceHeartbeat();
  } else {
    document.getElementById("auth-screen").style.display = "flex";
  }

  await syncFeedFromD1AndR2(true);
  applyBlockedAndReportedFilters();
  renderProfileScreenForUser(viewingProfileUser || loggedInUser);
  const feed = document.getElementById("reelsFeedContainer");
  if (feed) feed.scrollTop = 0;
  syncFeedPlaybackOnScroll();
  try { window.history.replaceState({ twofriendTab: "home" }, ""); window.history.pushState({ twofriendTab: "home" }, ""); } catch (e) {}
  if (isFounderAccount(loggedInUser)) syncTop6FromServer();
  setInterval(() => { if (isFounderAccount(loggedInUser)) syncTop6FromServer(); }, 30000);
})();
