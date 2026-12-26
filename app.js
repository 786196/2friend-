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
const SERVER_FEED_CACHE_TTL_MS = 90 * 1000;
let serverFeedFetchPromise = null;
let serverFeedLastFetchAuthoritative = false;
const AUTH_SESSION_KEY = "2friend_auth_session_v1";

// Firebase Authentication: Google GIS credential -> Firebase ID token.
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

// Attach a fresh Firebase ID token to every request sent to the 2friend Worker.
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
const CHAT_PERSIST_KEY = "2friend_saved_chat_messages_v1";
const LIKES_STORAGE_KEY = "2friend_persisted_likes_v1";
const FOLLOWING_STORAGE_KEY = "2friend_persisted_following_v1";
const COMMENTS_STORAGE_KEY = "2friend_persisted_comments_v1";
const FIRST_USED_AT_KEY = "2friend_first_used_at_v1";
const AD_GRACE_PERIOD_MS = 0;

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

async function safeWorkerFetch(path, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      const errData = await res.json().catch(() => null);
      return { ok: false, unauthorized: true, status: res.status, data: errData };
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
    const stamp = Number(c.timestamp || c.created_at || 0);
    const key = author + "\u0000" + body + "\u0000" + (stamp ? String(stamp) : "");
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
  if (activeSynthTimer) {
    clearInterval(activeSynthTimer);
    activeSynthTimer = null;
  }
  if (activeSynthCtx) {
    try { activeSynthCtx.close(); } catch (e) {}
    activeSynthCtx = null;
  }
  if ("speechSynthesis" in window) {
    try { window.speechSynthesis.cancel(); } catch (e) {}
  }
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
        utter.lang = "hi-IN";
        utter.rate = 0.96;
        utter.volume = Math.min(1, Math.max(0.2, volumeLevel * 2.5));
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
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (spec.tempoMs / 1000) * 0.95);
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
  if (activePlayingTrackId !== "none") {
    stopRoyaltyFreeAudio();
    return;
  }
  if (sel.value === "none") {
    showAppToast("पहले सूची में से कोई कॉपीराइट-फ़्री गाना या डायलॉग चुनें।");
    return;
  }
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

  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
  syncFeedPlaybackOnScroll();
}

function handleSingleTapFullscreen(event, videoId, ctrlId, spkId) {
  if (event) event.stopPropagation();
  if (isFeedFullscreenMode) {
    togglePlayPauseOnly(videoId, ctrlId, spkId);
  } else {
    enterFeedFullscreen();
    try {
      window.history.pushState({ twofriendView: "fullscreen" }, "");
    } catch (e) {}
    const video = document.getElementById(videoId);
    if (video && video.paused) {
      togglePlayPauseOnly(videoId, ctrlId, spkId);
    }
  }
}

function syncSlideOverlayAudio(slide, video) {
  if (!slide || !video) return;
  const trackId = slide.dataset.audioTrack || "none";
  const audioMode = slide.dataset.audioMode || "both";
  if (!trackId || trackId === "none") {
    stopRoyaltyFreeAudio();
    video.muted = userPrefersMuted;
    return;
  }
  if (userPrefersMuted || video.paused) {
    stopRoyaltyFreeAudio();
    video.muted = true;
    return;
  }
  if (audioMode === "music_only") {
    video.muted = true;
    if (activePlayingTrackId !== trackId) {
      startRoyaltyFreeAudio(trackId, 0.28);
    }
  } else {
    video.muted = false;
    video.volume = 1.0;
    if (activePlayingTrackId !== trackId) {
      startRoyaltyFreeAudio(trackId, 0.14);
    }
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
    if (!video.getAttribute("src") && video.dataset.videoSrc) {
      video.src = video.dataset.videoSrc;
      video.load();
    } else if (video.readyState === 0) {
      video.load();
    }
    video.muted = userPrefersMuted;
    if (!video.muted) video.volume = 1.0;
    if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
    video.play().then(() => {
      ctrl.style.display = "none";
      syncSlideOverlayAudio(slide, video);
    }).catch(() => {
      video.muted = true;
      if (spk) spk.innerText = "🔇";
      video.play().then(() => {
        ctrl.style.display = "none";
      }).catch(() => {
        ctrl.style.display = "flex";
      });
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
  const baseDomainUrl = (window.location.hostname === "2friend.app")
    ? window.location.href
    : APP_DOMAIN;
  const shareUrl = (rawCand && !rawCand.startsWith("blob:"))
    ? rawCand
    : baseDomainUrl;

  if (navigator.share) {
    try {
      await navigator.share({ title: "2friend Video", text: desc, url: shareUrl });
      return;
    } catch (e) {}
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(shareUrl);
      showAppToast("🔗 वीडियो लिंक कॉपी हो गया है!");
      return;
    } catch (e) {}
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
        ux_mode: "popup",
        use_fedcm_for_prompt: false
      });
      const btnBox = document.getElementById("googleSignInBtnBox");
      if (btnBox && !btnBox.dataset.rendered) {
        btnBox.dataset.rendered = "true";
        window.google.accounts.id.renderButton(btnBox, {
          type: "standard",
          shape: "pill",
          theme: "filled_blue",
          text: "signin_with",
          size: "large",
          logo_alignment: "left"
        });
      }
    }
  } catch (e) {
    console.error("Google Sign-In init error:", e);
  }
}

window.addEventListener("load", initGoogleSignInSmooth);
setTimeout(initGoogleSignInSmooth, 800);

async function handleGoogleCredentialResponse(response) {
  const errEl = document.getElementById("authErrorMsg");
  if (errEl) errEl.textContent = "";

  try {
    if (!response || !response.credential) {
      throw new Error("Google credential प्राप्त नहीं हुआ");
    }
    if (!window.firebaseAuth || !window.firebase) {
      throw new Error("Firebase शुरू नहीं हो पाया। पेज रीफ्रेश करके फिर प्रयास करें।");
    }

    const googleCredential = window.firebase.auth.GoogleAuthProvider.credential(response.credential);
    const result = await window.firebaseAuth.signInWithCredential(googleCredential);
    const firebaseUser = result && result.user;
    if (!firebaseUser) {
      throw new Error("Firebase यूज़र सत्यापित नहीं हुआ");
    }

    const idToken = await firebaseUser.getIdToken(true);
    const rawGoogleName = firebaseUser.displayName || firebaseUser.email || "User";
    const email = firebaseUser.email || "";
    const publicName = resolvePublicDisplayName(rawGoogleName);

    const syncResponse = await fetch(`${API_BASE}/api/auth/google`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + idToken
      },
      body: JSON.stringify({ email, publicName, firebaseUid: firebaseUser.uid })
    });

    const syncData = await syncResponse.json().catch(() => ({}));
    if (!syncResponse.ok) {
      throw new Error(syncData.error || ("सर्वर से लॉगिन सत्यापन नहीं हो सका (" + syncResponse.status + ")"));
    }

    saveRegisteredUserLocal(publicName.toLowerCase(), "google_oauth", publicName);
    try {
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({
        username: email || rawGoogleName,
        publicName,
        provider: "google_firebase",
        firebaseUid: firebaseUser.uid,
        loggedInAt: Date.now()
      }));
    } catch (e) {}

    await completeLoginSession(publicName);
  } catch (err) {
    console.error("2friend Firebase Google login error:", err);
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
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    let changed = false;
    Object.keys(parsed).forEach(key => {
      const entry = parsed[key];
      if (!entry || typeof entry !== "object") {
        delete parsed[key];
        changed = true;
        return;
      }
      // Remove legacy plaintext passwords left by older app versions.
      if (Object.prototype.hasOwnProperty.call(entry, "password")) {
        delete entry.password;
        changed = true;
      }
    });
    if (changed) localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(parsed));
    return parsed;
  } catch (e) {
    return {};
  }
}

function saveRegisteredUserLocal(usernameKey, password, publicName) {
  // Never store plaintext passwords in browser storage. Firebase handles authentication.
  try {
    const users = getRegisteredUsersMap();
    users[usernameKey] = { publicName: String(publicName || "User"), provider: "firebase", updatedAt: Date.now() };
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(users));
  } catch (e) {}
}

async function handleAuthSubmit() {
  const errEl = document.getElementById("authErrorMsg");
  if (errEl) {
    errEl.textContent = "यूज़रनेम/पासवर्ड लॉगिन अभी सर्वर पर उपलब्ध नहीं है। कृपया Google से सुरक्षित लॉगिन करें।";
  }
  showAppToast("कृपया Google Sign-In का उपयोग करें।");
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
  syncFeedFromD1AndR2().then(() => {
    applyBlockedAndReportedFilters();
    const feedEl = document.getElementById("reelsFeedContainer");
    if (feedEl) feedEl.scrollTop = 0;
    syncFeedPlaybackOnScroll();
  }).catch(() => {});

  if (window.OneSignalDeferred) {
    window.OneSignalDeferred.push(async function(OneSignal) {
      await checkAndSyncPushStatus(OneSignal);
    });
  }
}

function handleLogout() {
  if (isFounderAccount(loggedInUser)) return;
  exitFeedFullscreen();
  pauseAllVideosAndMute();
  try {
    localStorage.removeItem(AUTH_SESSION_KEY);
  } catch (e) {}
  document.getElementById("loginPassword").value = "";
  document.getElementById("confirmPasswordInput").value = "";
  document.getElementById("authErrorMsg").textContent = "";
  switchAuthMode("login");
  document.getElementById("auth-screen").style.display = "flex";
}

const PRESENCE_STORAGE_KEY = "2friend_device_presence_v1";
const PRESENCE_DEVICE_ID_KEY = "2friend_device_uid_v1";
const HEARTBEAT_INTERVAL_MS = 60000;
const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const ACTIVE_24H_WINDOW_MS = 24 * 60 * 60 * 1000;

function getDevicePresenceId() {
  try {
    let uid = localStorage.getItem(PRESENCE_DEVICE_ID_KEY);
    if (!uid) {
      uid = "dev_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
      localStorage.setItem(PRESENCE_DEVICE_ID_KEY, uid);
    }
    return uid;
  } catch (e) {
    return "dev_guest";
  }
}

function updateLocalPresenceFallback(userName) {
  try {
    const raw = localStorage.getItem(PRESENCE_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const key = String(userName || getDevicePresenceId());
    map[key] = { name: resolvePublicDisplayName(userName || "User"), lastSeen: Date.now() };
    const cutoff = Date.now() - ACTIVE_24H_WINDOW_MS;
    Object.keys(map).forEach(k => {
      if (!map[k] || (map[k].lastSeen || 0) < cutoff) delete map[k];
    });
    localStorage.setItem(PRESENCE_STORAGE_KEY, JSON.stringify(map));
  } catch (e) {}
}

async function sendUserPresenceHeartbeat() {
  if (document.visibilityState !== "visible") return;
  const authScreen = document.getElementById("auth-screen");
  if (authScreen && authScreen.style.display !== "none") return;

  const firebaseUser = window.firebaseAuth?.currentUser;
  if (!firebaseUser) return;

  const currentUser = resolvePublicDisplayName(loggedInUser || firebaseUser.displayName || "User");
  const deviceId = getDevicePresenceId();
  updateLocalPresenceFallback(currentUser);

  try {
    const idToken = await firebaseUser.getIdToken();
    if (!idToken) return;
    await safeWorkerFetch("/api/presence/ping", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${idToken}`
      },
      body: JSON.stringify({
        user: currentUser,
        deviceId: deviceId,
        isFounder: isFounderAccount(currentUser),
        timestamp: Date.now()
      })
    });
  } catch (e) {}

  if (isFounderAccount(currentUser)) {
    refreshFounderLiveUsersCount(false);
  }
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
  if (res.ok && res.data && typeof res.data.onlineCount === "number") {
    onlineCount = res.data.onlineCount;
    totalActive24h = typeof res.data.active24hCount === "number" ? res.data.active24hCount : onlineCount;
    onlineNames = Array.isArray(res.data.onlineUsers) ? res.data.onlineUsers : [];
  }

  if (onlineCount === 0) {
    try {
      const raw = localStorage.getItem(PRESENCE_STORAGE_KEY);
      const map = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      const entries = Object.values(map);
      const onlineEntries = entries.filter(u => u && (now - (u.lastSeen || 0)) <= ONLINE_WINDOW_MS);
      const activeEntries = entries.filter(u => u && (now - (u.lastSeen || 0)) <= ACTIVE_24H_WINDOW_MS);
      onlineCount = Math.max(1, onlineEntries.length);
      totalActive24h = Math.max(onlineCount, activeEntries.length);
      onlineNames = onlineEntries.map(u => u.name).filter(Boolean);
    } catch (e) {
      onlineCount = 1;
      totalActive24h = 1;
    }
  }

  onlineEl.textContent = String(onlineCount);
  totalEl.textContent = String(totalActive24h);

  const uniqueOnlineNames = Array.from(new Set(onlineNames)).map(n => resolvePublicDisplayName(n)).filter(Boolean);
  if (listEl) {
    listEl.innerHTML = "";
    uniqueOnlineNames.slice(0, 12).forEach(pubName => {
      const pill = document.createElement("span");
      pill.className = "live-user-pill";
      pill.textContent = "🟢 " + pubName;
      listEl.appendChild(pill);
    });
  }

  syncOnlineUsersToRewardsList(uniqueOnlineNames);

  if (hintEl && isManual) {
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    hintEl.textContent = `अंतिम अपडेट: ${nowStr} • हर 60 सेकंड में ऑटो-अपडेट`;
  }
}

setInterval(sendUserPresenceHeartbeat, HEARTBEAT_INTERVAL_MS);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") sendUserPresenceHeartbeat();
});

function toggleUserSettingsDrawer() {
  const drawer = document.getElementById("userSettingsDrawer");
  if (!drawer) return;
  const isOpen = drawer.style.display === "flex";
  drawer.style.display = isOpen ? "none" : "flex";
  if (!isOpen) {
    const savedCnt = document.getElementById("settingsSavedCount");
    const blkCnt = document.getElementById("settingsBlockedCount");
    if (savedCnt) savedCnt.textContent = `${bookmarkedVideosMap.size} ›`;
    if (blkCnt) blkCnt.textContent = `${getBlockedUsersSet().size} ›`;
  }
}

function openBlockedUsersModal() {
  const modal = document.getElementById("blockedUsersModal");
  const listEl = document.getElementById("blockedUsersModalList");
  if (!modal || !listEl) return;
  const blocked = Array.from(getBlockedUsersSet());
  if (blocked.length === 0) {
    listEl.innerHTML = `<p style="color:#9ca3af;">अभी आपने किसी भी यूज़र को ब्लॉक नहीं किया है।</p>`;
  } else {
    listEl.innerHTML = "";
    blocked.forEach(u => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #262626;";
      row.innerHTML = `<span>${u}</span>`;
      const unbBtn = document.createElement("button");
      unbBtn.textContent = "Unblock";
      unbBtn.style.cssText = "background:#1f2937; color:#fff; border:1px solid #374151; padding:4px 10px; border-radius:6px; font-size:11px; cursor:pointer;";
      unbBtn.onclick = () => {
        const set = getBlockedUsersSet();
        set.delete(u);
        try { localStorage.setItem(BLOCKED_USERS_KEY, JSON.stringify(Array.from(set))); } catch (e) {}
        openBlockedUsersModal();
      };
      row.appendChild(unbBtn);
      listEl.appendChild(row);
    });
  }
  modal.classList.add("open");
}

function closeBlockedUsersModal() {
  document.getElementById("blockedUsersModal")?.classList.remove("open");
}

function renderProfileScreenForUser(targetUserName) {
  const profileOwner = resolvePublicDisplayName(targetUserName || loggedInUser);
  const me = resolvePublicDisplayName(loggedInUser || "User");
  const isOwnProfile = profileOwner === me;
  const isFounder = isFounderAccount(profileOwner);

  const initials = isFounder ? "2F" : (profileOwner.replace(/^@/, "").slice(0, 2).toUpperCase() || "U");

  document.getElementById("profileUsername").innerText = profileOwner;
  const avatarPic = document.getElementById("profileAvatarPic");
  if (avatarPic) {
    const savedPhoto = getUserAvatarDataUrl(profileOwner);
    avatarPic.innerHTML = savedPhoto
      ? `<div class="profile-pic-inner"><img src="${savedPhoto}" alt="${profileOwner}"></div>`
      : `<div class="profile-pic-inner">${initials}</div>`;
    if (isOwnProfile) {
      avatarPic.style.cursor = "pointer";
      avatarPic.title = "प्रोफ़ाइल फ़ोटो बदलें";
      avatarPic.onclick = () => {
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = "image/*";
        inp.onchange = async () => {
          const f = inp.files && inp.files[0];
          if (!f) return;
          const dataUrl = await readImageFileAsCompressedDataUrl(f);
          if (dataUrl) {
            try { localStorage.setItem("2friend_avatar_" + profileOwner, dataUrl); } catch (e) {}
            renderProfileScreenForUser(profileOwner);
          }
        };
        inp.click();
      };
    } else {
      avatarPic.style.cursor = "default";
      avatarPic.title = "";
      avatarPic.onclick = null;
    }
  }

  const bannerEl = document.getElementById("viewingOtherProfileBanner");
  if (bannerEl) bannerEl.style.display = isOwnProfile ? "none" : "flex";

  const badge = document.getElementById("founderBadgePill");
  if (badge) badge.style.display = isFounder ? "inline-flex" : "none";

  const profileFollowBtn = document.getElementById("profileFollowBtn");
  if (profileFollowBtn) {
    if (!isOwnProfile && profileOwner !== me) {
      profileFollowBtn.style.display = "inline-flex";
      profileFollowBtn.style.alignItems = "center";
      profileFollowBtn.style.justifyContent = "center";
      applyFollowButtonUI(profileFollowBtn, isFollowingUser(profileOwner));
      profileFollowBtn.onclick = (e) => {
        e.stopPropagation();
        toggleFollow(profileFollowBtn, profileOwner);
      };
    } else {
      profileFollowBtn.style.display = "none";
      profileFollowBtn.onclick = null;
    }
  }

  const regTopBar = document.getElementById("regularUserTopBar");
  const regDashboard = document.getElementById("regularUserDashboard");
  const settingsDrawer = document.getElementById("userSettingsDrawer");
  if (regTopBar) regTopBar.style.display = (isOwnProfile && !isFounder) ? "flex" : "none";
  if (regDashboard) regDashboard.style.display = (isOwnProfile && !isFounder) ? "flex" : "none";
  if (settingsDrawer && (!isOwnProfile || isFounder)) settingsDrawer.style.display = "none";

  const livePanel = document.getElementById("founderLiveUsersPanel");
  if (livePanel) {
    livePanel.style.display = (isOwnProfile && isFounder) ? "block" : "none";
    if (isOwnProfile && isFounder) refreshFounderLiveUsersCount(false);
  }

  const rewardsPanel = document.getElementById("founderRewardsPanel");
  if (rewardsPanel) {
    rewardsPanel.style.display = (isOwnProfile && isFounder) ? "block" : "none";
    if (isOwnProfile && isFounder) renderFounderRewardsPanel();
  }

  const modPanel = document.getElementById("founderModerationPanel");
  if (modPanel) modPanel.style.display = (isOwnProfile && isFounder) ? "flex" : "none";

  const safetyBox = document.getElementById("accountSafetyBox");
  if (safetyBox) safetyBox.style.display = (isOwnProfile && !isFounder) ? "flex" : "none";

  const bookmarksSec = document.getElementById("profileBookmarksSection");
  if (bookmarksSec) bookmarksSec.style.display = isOwnProfile ? "block" : "none";

  const userSlides = Array.from(document.querySelectorAll("#reelsFeedContainer .reel-slide")).filter(
    s => resolvePublicDisplayName(s.dataset.author || "") === profileOwner
  );
  document.getElementById("userPostCount").innerText = String(userSlides.length);
  const followersEl = document.getElementById("userFollowersCount");
  if (followersEl) followersEl.innerText = String(getFollowerCountForAuthor(profileOwner));

  const dashVids = document.getElementById("dashVideosCount");
  const dashViews = document.getElementById("dashViewsCount");
  const dashSaved = document.getElementById("dashSavedCount");
  if (dashVids) dashVids.textContent = String(userSlides.length);
  if (dashViews) dashViews.textContent = "0";
  if (dashSaved) dashSaved.textContent = String(bookmarkedVideosMap.size);

  const buildVisualVideoTile = (slide) => {
    const rId = slide.dataset.reelId || "";
    const vidEl = slide.querySelector("video");
    const vSrc = vidEl ? (vidEl.dataset.videoSrc || vidEl.currentSrc || vidEl.getAttribute("src") || "") : "";
    const tile = document.createElement("div");
    tile.className = "profile-visual-video-tile";
    tile.onclick = () => playBookmarkedReelInHome(rId);
    if (vSrc) {
      const thumbVid = document.createElement("video");
      thumbVid.src = vSrc;
      thumbVid.muted = true;
      thumbVid.playsInline = true;
      thumbVid.preload = "metadata";
      thumbVid.setAttribute("controlsList", "nodownload");
      thumbVid.addEventListener("loadeddata", () => { try { thumbVid.currentTime = 0.1; } catch (e) {} }, { once: true });
      tile.appendChild(thumbVid);
    }
    const playCircle = document.createElement("div");
    playCircle.style.cssText = "position:absolute; width:30px; height:30px; border-radius:50%; background:rgba(0,0,0,0.48); border:1px solid rgba(255,255,255,0.4); display:flex; align-items:center; justify-content:center; font-size:12px; color:#fff;";
    playCircle.textContent = "▶";
    tile.appendChild(playCircle);
    return tile;
  };

  const ownVideosList = document.getElementById("profileOwnVideosList");
  const ownVideosCount = document.getElementById("profileOwnVideosCount");
  if (ownVideosCount) ownVideosCount.textContent = String(userSlides.length);

  if (ownVideosList) {
    if (userSlides.length === 0) {
      ownVideosList.innerHTML = `<div style="grid-column: 1 / -1; font-size: 11.5px; color: #888; padding: 8px 0;">अभी तक कोई वीडियो अपलोड नहीं किया गया है।</div>`;
    } else {
      ownVideosList.innerHTML = "";
      userSlides.forEach(slide => ownVideosList.appendChild(buildVisualVideoTile(slide)));
    }
  }

  const dlBox = document.getElementById("profileDownloadedVideosBox");
  const dlList = document.getElementById("profileDownloadedVideosList");
  const dlCount = document.getElementById("profileDownloadedVideosCount");
  if (dlBox && dlList && dlCount) {
    dlBox.style.display = "none";
    dlList.innerHTML = "";
    dlCount.textContent = "0";
  }
}

function openPublicUserProfile(targetName) {
  exitFeedFullscreen();
  const cleanTarget = resolvePublicDisplayName(targetName);
  viewingProfileUser = cleanTarget === loggedInUser ? null : cleanTarget;
  const profileNavBtn = document.querySelectorAll(".nav-tab")[5];
  navigateTab("profile", profileNavBtn);
  renderProfileScreenForUser(cleanTarget);
}

function returnToOwnProfile() {
  viewingProfileUser = null;
  renderProfileScreenForUser(loggedInUser);
}

function getAllKnownProfiles() {
  const map = new Map();
  const addProfile = (rawName, roleHint = "") => {
    const pub = resolvePublicDisplayName(rawName);
    if (!pub) return;
    if (!map.has(pub)) {
      map.set(pub, {
        name: pub,
        isFounder: isFounderAccount(pub),
        subtitle: isFounderAccount(pub) ? "Official Founder • 2friend" : (roleHint || "2friend Creator")
      });
    }
  };

  addProfile(FOUNDER_DISPLAY_NAME, "Official Founder • 2friend");
  if (loggedInUser) addProfile(loggedInUser, "Your Profile");

  const regMap = getRegisteredUsersMap();
  Object.values(regMap).forEach(u => {
    if (u && u.publicName) addProfile(u.publicName, "2friend Member");
  });

  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(slide => {
    if (slide.dataset.author) addProfile(slide.dataset.author, "Creator");
  });

  storiesList.forEach(st => {
    if (st && st.user) addProfile(st.user, "Creator");
  });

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
          row.innerHTML = `
            <div class="search-user-left">
              <div class="search-user-avatar">${init}</div>
              <div style="min-width:0;">
                <div style="font-size:14px; font-weight:800; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${u.name}</div>
                <div style="font-size:11px; color:${u.isFounder ? '#ffb74d' : '#9ca3af'};">${u.subtitle}</div>
              </div>
            </div>
            <span style="background:#1f2937; color:#fff; border:1px solid #374151; padding:5px 10px; border-radius:8px; font-size:11.5px; font-weight:700;">प्रोफ़ाइल देखें</span>
          `;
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
      thumbVid.src = vSrc;
      thumbVid.muted = true;
      thumbVid.playsInline = true;
      thumbVid.preload = "metadata";
      thumbVid.setAttribute("controlsList", "nodownload");
      thumbVid.addEventListener("loadeddata", () => { try { thumbVid.currentTime = 0.1; } catch (e) {} }, { once: true });
      thumb.appendChild(thumbVid);
    }
    const playIcon = document.createElement("div");
    playIcon.style.cssText = "position:absolute; width:42px; height:42px; border-radius:50%; background:rgba(0,0,0,0.48); border:1px solid rgba(255,255,255,0.35); display:flex; align-items:center; justify-content:center; font-size:18px; color:#fff;";
    playIcon.textContent = "▶";
    thumb.appendChild(playIcon);
    const badge = document.createElement("div");
    badge.className = "search-video-badge";
    badge.textContent = `▶ ${author}`;
    thumb.appendChild(badge);

    const meta = document.createElement("div");
    meta.className = "search-video-meta";
    meta.innerHTML = `
      <div style="font-size:12px; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${desc}</div>
      <div style="font-size:10.5px; color:#9ca3af;">${author}</div>
    `;

    card.appendChild(thumb);
    card.appendChild(meta);
    container.appendChild(card);
  });
}

const ALLOWED_REWARD_AMOUNTS = [];
const DEFAULT_TOP6_REWARD_USERS = [];
let founderRewardCandidates = [];

function getDeletedRewardUsersSet() {
  try {
    const arr = JSON.parse(localStorage.getItem(DELETED_REWARD_USERS_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function markRewardUserDeleted(userName) {
  try {
    const set = getDeletedRewardUsersSet();
    set.add(resolvePublicDisplayName(userName));
    localStorage.setItem(DELETED_REWARD_USERS_KEY, JSON.stringify(Array.from(set)));
  } catch (e) {}
}

function getDownloadedUsersForRewards() {
  const deletedSet = getDeletedRewardUsersSet();
  const merged = new Map();
  founderRewardCandidates.forEach(u => {
    if (u && u.name) {
      const pub = resolvePublicDisplayName(u.name);
      if (!deletedSet.has(pub)) {
        merged.set(pub, { ...u, rewardCount: Math.max(0, Number(u.rewardCount) || (u.paid ? 1 : 0)) });
      }
    }
  });

  const regMap = getRegisteredUsersMap();
  Object.values(regMap).forEach((u, idx) => {
    if (!u || !u.publicName) return;
    const pub = resolvePublicDisplayName(u.publicName);
    if (isFounderAccount(pub) || deletedSet.has(pub)) return;
    if (!merged.has(pub)) {
      merged.set(pub, { id: "rwd-reg-" + idx + "-" + pub, name: pub, amount: 20, approved: false, paytm: "", paid: false, rewardCount: 0 });
    }
  });

  return Array.from(merged.values());
}

function syncOnlineUsersToRewardsList(onlineNamesArray) {
  if (!isFounderAccount(loggedInUser) || !Array.isArray(onlineNamesArray)) return;
  const deletedSet = getDeletedRewardUsersSet();
  let changed = false;

  onlineNamesArray.forEach(rawName => {
    const pub = resolvePublicDisplayName(rawName);
    if (!pub || isFounderAccount(pub) || deletedSet.has(pub)) return;
    const exists = founderRewardCandidates.some(u => resolvePublicDisplayName(u.name) === pub);
    if (!exists) {
      founderRewardCandidates.unshift({
        id: "rwd-live-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
        name: pub, amount: 20, approved: false, paytm: "", paid: false, rewardCount: 0, isOnlineNow: true
      });
      changed = true;
    }
  });

  if (changed) {
    saveFounderRewardsState();
    renderFounderRewardsPanel();
  }
}

function loadFounderRewardsState() {
  try {
    const raw = localStorage.getItem(FOUNDER_REWARDS_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        founderRewardCandidates = parsed.map(item => ({
          ...item,
          amount: Number(item.amount) > 0 ? Number(item.amount) : 20,
          paytm: String(item.paytm || ""),
          paid: Boolean(item.paid),
          rewardCount: Math.max(0, Number(item.rewardCount) || (item.paid ? 1 : 0))
        }));
        founderRewardCandidates = getDownloadedUsersForRewards();
        return;
      }
    }
  } catch (e) {}
  founderRewardCandidates = DEFAULT_TOP6_REWARD_USERS.map(item => ({ ...item }));
  founderRewardCandidates = getDownloadedUsersForRewards();
  saveFounderRewardsState();
}

function saveFounderRewardsState() {
  try { localStorage.setItem(FOUNDER_REWARDS_KEY, JSON.stringify(founderRewardCandidates)); } catch (e) {}
}

async function syncTop6FromServer() {
  if (!isFounderAccount(loggedInUser)) return;
  const res = await safeWorkerFetch("/api/rewards/top6");
  if (!res.ok || !res.data) return;
  const arr = Array.isArray(res.data) ? res.data : (Array.isArray(res.data.users) ? res.data.users : []);
  if (arr.length > 0) {
    const existingMap = new Map(founderRewardCandidates.map(x => [resolvePublicDisplayName(x.name), x]));
    founderRewardCandidates = arr.map((u, idx) => {
      const pubName = resolvePublicDisplayName(u.name || u.username || `@user_${idx + 1}`);
      const prev = existingMap.get(pubName);
      const parsedAmt = Number(u.amount ?? u.rewardAmount ?? (prev ? prev.amount : 20));
      return {
        id: String(u.id || (prev ? prev.id : `rwd-${idx + 1}`)),
        name: pubName,
        amount: Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : 20,
        approved: prev ? Boolean(prev.approved) : Boolean(u.approved),
        paytm: String((prev && prev.paytm) || u.paytm || ""),
        paid: prev ? Boolean(prev.paid) : Boolean(u.paid),
        rewardCount: Math.max(Number(u.rewardCount || 0), prev ? Number(prev.rewardCount || 0) : (u.paid ? 1 : 0))
      };
    });
    founderRewardCandidates = getDownloadedUsersForRewards();
    saveFounderRewardsState();
    renderFounderRewardsPanel();
  }
}

function selectRewardAmount(userId, amount, skipRerender = false) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  const numericAmt = Number(amount);
  if (!target || !Number.isFinite(numericAmt) || numericAmt <= 0) return;
  if (Number(target.amount) !== numericAmt) {
    target.amount = numericAmt;
    target.approved = false;
    target.paid = false;
  }
  saveFounderRewardsState();
  if (!skipRerender) renderFounderRewardsPanel();
}

async function approveUserReward(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  const amountToSend = Number(target.amount);
  if (!Number.isFinite(amountToSend) || amountToSend <= 0) {
    showAppToast("पहले सही इनाम राशि लिखकर सेव करें।");
    return;
  }
  const roundNumber = (Number(target.rewardCount) || 0) + 1;
  target.amount = amountToSend;
  target.approved = true;
  target.paid = false;
  saveFounderRewardsState();
  renderFounderRewardsPanel();

  const userApprovalMessage = "आपका Creator Bonus अप्रूव हो गया है";
  appendChatBubbleForPartner(target.name, userApprovalMessage, true, true);
  try { await sendChatMessage(FOUNDER_DISPLAY_NAME, target.name, userApprovalMessage); } catch (e) {}

  await safeWorkerFetch("/api/rewards/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      approvedBy: FOUNDER_DISPLAY_NAME,
      userId: target.id,
      username: target.name,
      amount: amountToSend,
      round: roundNumber,
      paytm: target.paytm || "",
      notificationText: userApprovalMessage
    })
  });

  showAppToast(`✅ ${target.name} को Creator Bonus #${roundNumber} के लिए मैसेज भेज दिया गया है।`);
}

function saveUserPaytmNumber(userId, paytmValue) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  target.paytm = String(paytmValue || "").trim();
  saveFounderRewardsState();
  renderFounderRewardsPanel();
}

function markRewardAsPaid(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  if (!target.paid) {
    target.paid = true;
    target.rewardCount = (Number(target.rewardCount) || 0) + 1;
  } else {
    target.paid = false;
    target.rewardCount = Math.max(0, (Number(target.rewardCount) || 1) - 1);
  }
  saveFounderRewardsState();
  renderFounderRewardsPanel();
}

function startNextRewardRound(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  target.approved = false;
  target.paid = false;
  saveFounderRewardsState();
  renderFounderRewardsPanel();
}

async function deleteRewardCandidate(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (target && target.name) markRewardUserDeleted(target.name);
  founderRewardCandidates = founderRewardCandidates.filter(u => u.id !== userId);
  saveFounderRewardsState();
  renderFounderRewardsPanel();

  await safeWorkerFetch("/api/rewards/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deletedBy: FOUNDER_DISPLAY_NAME, userId })
  });
}

async function clearAllRewardCandidates() {
  founderRewardCandidates.forEach(u => {
    if (u && u.name) markRewardUserDeleted(u.name);
  });
  founderRewardCandidates = [];
  saveFounderRewardsState();
  renderFounderRewardsPanel();

  await safeWorkerFetch("/api/rewards/clear", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deletedBy: FOUNDER_DISPLAY_NAME })
  });

  showAppToast("🗑️ Creator Bonus सूची डिलीट कर दी गई है।");
}

function renderFounderRewardsPanel() {
  const listEl = document.getElementById("founderRewardsList");
  if (!listEl) return;

  if (founderRewardCandidates.length === 0) {
    listEl.innerHTML = `<div style="font-size:11.5px; color:#9ca3af; padding:8px 0; text-align:center;">कोई Creator Bonus सूची सक्रिय नहीं है।</div>`;
    return;
  }

  listEl.innerHTML = "";
  founderRewardCandidates.forEach((u, index) => {
    const currentAmt = Number(u.amount) > 0 ? Number(u.amount) : 20;
    const paidTimes = Math.max(0, Number(u.rewardCount) || 0);
    const nextRoundNum = u.paid ? paidTimes : paidTimes + 1;
    const card = document.createElement("div");
    card.className = "reward-user-card";

    const topRow = document.createElement("div");
    topRow.className = "reward-user-top";
    topRow.innerHTML = `
      <span><strong style="color:#ffb74d;">#${index + 1}</strong> <strong>${u.name}</strong></span>
      <span style="color:#4ade80; font-size:11px; font-weight:700;">${paidTimes > 0 ? `🏆 ${paidTimes} बार Bonus मिला` : "📲 App User"}</span>
    `;

    const amtRow = document.createElement("div");
    amtRow.className = "reward-amount-row";
    ALLOWED_REWARD_AMOUNTS.forEach(amt => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `amt-chip-btn ${currentAmt === amt ? "selected" : ""}`;
      chip.textContent = `₹${amt}`;
      chip.onclick = () => selectRewardAmount(u.id, amt);
      amtRow.appendChild(chip);
    });

    const actRow = document.createElement("div");
    actRow.className = "reward-action-row";

    const appBtn = document.createElement("button");
    appBtn.type = "button";
    appBtn.className = `reward-approve-btn ${u.approved ? "approved" : ""}`;
    appBtn.textContent = u.approved ? `✓ Approved #${nextRoundNum} (₹${currentAmt})` : `Approve #${nextRoundNum} (₹${currentAmt})`;
    appBtn.onclick = () => approveUserReward(u.id);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "reward-del-btn";
    delBtn.textContent = "Delete";
    delBtn.onclick = () => deleteRewardCandidate(u.id);

    actRow.appendChild(appBtn);
    actRow.appendChild(delBtn);

    const customBox = document.createElement("div");
    customBox.style.cssText = "display:flex; gap:6px; align-items:center; width:100%;";
    const customInput = document.createElement("input");
    customInput.type = "number";
    customInput.inputMode = "decimal";
    customInput.min = "1";
    customInput.value = String(currentAmt);
    customInput.placeholder = "Creator Bonus राशि लिखें (₹)";
    customInput.style.cssText = "flex:1; min-width:0; padding:6px 8px; border-radius:7px; border:1px solid #374151; background:#14151c; color:#fff; font-size:12px;";
    customInput.oninput = () => {
      const rawVal = customInput.value.trim();
      if (!rawVal) return;
      const val = parseInt(rawVal, 10);
      if (Number.isFinite(val) && val > 0) {
        selectRewardAmount(u.id, val, true);
        appBtn.classList.remove("approved");
        appBtn.textContent = `Approve #${paidTimes + 1} (₹${val})`;
        amtRow.querySelectorAll(".amt-chip-btn").forEach(c => c.classList.toggle("selected", c.textContent === `₹${val}`));
      }
    };
    const customSetBtn = document.createElement("button");
    customSetBtn.type = "button";
    customSetBtn.textContent = "राशि सेट करें";
    customSetBtn.style.cssText = "padding:6px 10px; border-radius:7px; border:none; background:#d97706; color:#fff; font-size:12px; font-weight:700; cursor:pointer; white-space:nowrap;";
    customSetBtn.onclick = () => {
      const val = Number(customInput.value.trim());
      if (!Number.isFinite(val) || val <= 0) {
        showAppToast("कृपया ₹1 या उससे अधिक सही राशि लिखें।");
        customInput.focus();
        return;
      }
      selectRewardAmount(u.id, val);
      showAppToast(`Creator Bonus राशि ₹${val} सेव हो गई है।`);
    };
    customBox.appendChild(customInput);
    customBox.appendChild(customSetBtn);

    const paytmRow = document.createElement("div");
    paytmRow.className = "reward-paytm-row";
    const paytmInput = document.createElement("input");
    paytmInput.type = "text";
    paytmInput.className = "reward-paytm-input";
    paytmInput.placeholder = "Paytm फ़ोन नंबर या UPI डालें";
    paytmInput.value = u.paytm || "";
    const paytmSaveBtn = document.createElement("button");
    paytmSaveBtn.type = "button";
    paytmSaveBtn.className = "reward-save-paytm-btn";
    paytmSaveBtn.textContent = u.paytm ? "Saved ✓" : "Save";
    paytmSaveBtn.onclick = () => {
      saveUserPaytmNumber(u.id, paytmInput.value);
      showAppToast("Paytm / UPI नंबर सेव हो गया है।");
    };
    paytmRow.appendChild(paytmInput);
    paytmRow.appendChild(paytmSaveBtn);

    const paidBtn = document.createElement("button");
    paidBtn.type = "button";
    paidBtn.className = `reward-paid-btn ${u.paid ? "paid" : ""}`;
    paidBtn.textContent = u.paid ? `✓ Paid #${paidTimes} (₹${currentAmt})` : `Paid #${nextRoundNum} मार्क करें`;
    paidBtn.onclick = () => markRewardAsPaid(u.id);

    card.appendChild(topRow);
    card.appendChild(amtRow);
    card.appendChild(actRow);
    card.appendChild(customBox);
    card.appendChild(paytmRow);
    card.appendChild(paidBtn);

    if (u.paid) {
      const nextRoundBtn = document.createElement("button");
      nextRoundBtn.type = "button";
      nextRoundBtn.style.cssText = "width:100%; background:#1f2937; color:#fbbf24; border:1px solid #d97706; padding:7px 10px; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer;";
      nextRoundBtn.textContent = `🔄 अगला Creator Bonus (#${paidTimes + 1}) देने के लिए नया राउंड शुरू करें`;
      nextRoundBtn.onclick = () => startNextRewardRound(u.id);
      card.appendChild(nextRoundBtn);
    }

    listEl.appendChild(card);
  });
}

function getBlockedUsersSet() {
  try {
    const arr = JSON.parse(localStorage.getItem(BLOCKED_USERS_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function getReportedReelsSet() {
  try {
    const arr = JSON.parse(localStorage.getItem(REPORTED_REELS_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function applyBlockedAndReportedFilters() {
  const blocked = getBlockedUsersSet();
  const reported = getReportedReelsSet();
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(slide => {
    const rId = String(slide.dataset.reelId || "");
    const author = resolvePublicDisplayName(slide.dataset.author || "");
    if (reported.has(rId)) {
      slide.remove();
    } else if (author && !isFounderAccount(author) && blocked.has(author)) {
      slide.remove();
    }
  });
}

function openSafetyMenu(reelId, author) {
  safetyTarget = { reelId: String(reelId || ""), author: String(author || "") };
  const infoEl = document.getElementById("safetyTargetInfo");
  if (infoEl) infoEl.textContent = `यूज़र: ${safetyTarget.author || "User"} — उचित विकल्प चुनें:`;
  document.getElementById("safetyModal").classList.add("open");
}

function closeSafetyMenu() {
  document.getElementById("safetyModal").classList.remove("open");
}

async function submitSafetyAction(reason) {
  const { reelId, author } = safetyTarget;
  closeSafetyMenu();

  if (reason === "block_user" && author) {
    if (author === loggedInUser) {
      showAppToast("आप अपने खुद के अकाउंट को ब्लॉक नहीं कर सकते।");
      return;
    }
    const blocked = getBlockedUsersSet();
    blocked.add(author);
    try { localStorage.setItem(BLOCKED_USERS_KEY, JSON.stringify(Array.from(blocked))); } catch (e) {}
    applyBlockedAndReportedFilters();
    syncFeedPlaybackOnScroll();
    showAppToast(`⛔ ${author} को ब्लॉक कर दिया गया है।`);
  } else {
    if (reelId && reelId !== "chat") {
      const reported = getReportedReelsSet();
      reported.add(reelId);
      try { localStorage.setItem(REPORTED_REELS_KEY, JSON.stringify(Array.from(reported))); } catch (e) {}
      applyBlockedAndReportedFilters();
      syncFeedPlaybackOnScroll();
    }
    showAppToast("✅ आपकी रिपोर्ट दर्ज कर ली गई है।");
  }

  await safeWorkerFetch("/api/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reporter: loggedInUser, reelId, targetUser: author, reason })
  });
}

function openDeleteAccountModal() {
  if (isFounderAccount(loggedInUser)) return;
  document.getElementById("deleteAccountModal").classList.add("open");
}

function closeDeleteAccountModal() {
  document.getElementById("deleteAccountModal").classList.remove("open");
}

async function confirmDeleteAccount() {
  if (isFounderAccount(loggedInUser)) return;
  closeDeleteAccountModal();
  exitFeedFullscreen();
  pauseAllVideosAndMute();

  await safeWorkerFetch("/api/auth/delete-account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user: loggedInUser })
  });

  try {
    localStorage.removeItem(AUTH_SESSION_KEY);
    localStorage.removeItem(BOOKMARKS_STORAGE_KEY);
    localStorage.removeItem(STORIES_META_KEY);
    localStorage.removeItem(SEEN_STORIES_KEY);
    localStorage.removeItem(BLOCKED_USERS_KEY);
    localStorage.removeItem(REPORTED_REELS_KEY);
    localStorage.removeItem(CHAT_PERSIST_KEY);
    localStorage.removeItem(FOLLOWING_STORAGE_KEY);
  } catch (e) {}

  try { indexedDB.deleteDatabase(DB_NAME); } catch (e) {}

  showAppToast("🗑️ आपका अकाउंट और लोकल डेटा स्थायी रूप से डिलीट कर दिया गया है।");
  location.reload();
}

function openPolicyModal(type) {
  const titleEl = document.getElementById("policyModalTitle");
  const bodyEl = document.getElementById("policyModalBody");
  if (type === "terms") {
    titleEl.textContent = "Terms of Service — 2friend";
    bodyEl.innerHTML = `
      <p style="margin-bottom:8px;"><strong>1. कंटेंट नियम:</strong> 2friend पर केवल 60 सेकंड तक के मौलिक और कॉपीराइट-मुक्त वीडियो व स्टोरी ही अपलोड करें।</p>
      <p style="margin-bottom:8px;"><strong>2. सुरक्षित व्यवहार:</strong> किसी भी प्रकार की हिंसा, नफरत, स्पैम या अश्लील सामग्री सख्त वर्जित है।</p>
      <p><strong>3. 1-to-1 चैट:</strong> चैट सुविधा केवल सुरक्षित टेक्स्ट संवाद के लिए है।</p>
    `;
  } else {
    titleEl.textContent = "Privacy Policy — 2friend";
    bodyEl.innerHTML = `
      <p style="margin-bottom:8px;"><strong>1. डेटा संग्रह:</strong> 2friend केवल आपकी प्रोफाइल पहचान, अपलोड किए गए वीडियो, टेक्स्ट चैट और नोटिफिकेशन टोकन सुरक्षित रूप से स्टोर करता है।</p>
      <p style="margin-bottom:8px;"><strong>2. डेटा सुरक्षा:</strong> आपका मीडिया डेटा Cloudflare R2 और D1 डेटाबेस पर सुरक्षित रहता है।</p>
      <p><strong>3. डेटा हटाने का अधिकार:</strong> सामान्य यूज़र अपनी प्रोफाइल से <strong>Delete Account</strong> द्वारा अपना डेटा हटा सकते हैं।</p>
    `;
  }
  document.getElementById("policyModal").classList.add("open");
}

function closePolicyModal() {
  document.getElementById("policyModal").classList.remove("open");
}

async function sendChatMessage(sender, receiver, text, peerUid = "") {
  const cleanText = typeof text === "string" ? text.trim() : "";
  if (!cleanText) throw new Error("Empty message");

  const res = await safeWorkerFetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sender,
      receiver,
      peerUid: peerUid || receiver,
      receiverId: peerUid || receiver,
      text: cleanText
    })
  });
  if (!res.ok) throw new Error(`Chat error: ${res.status}`);
  return res.data || {};
}

async function fetchChatMessages(userA, userB, peerUid = "") {
  const target = peerUid || userB || CHAT_PARTNER;
  const params = new URLSearchParams({
    user1: userA || loggedInUser || "User",
    user2: userB || CHAT_PARTNER,
    peerUid: target,
    receiverId: target
  });
  const res = await safeWorkerFetch(`/api/chat?${params.toString()}`);
  if (!res.ok || !res.data) return [];
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.data.messages)) return res.data.messages;
  return [];
}

async function uploadVideo(file, audioMeta = {}) {
  if (!file) throw new Error("No video file selected");
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error(`फ़ाइल का आकार ${MAX_UPLOAD_SIZE_MB} MB से अधिक है।`);
  }

  const publicAuthor = resolvePublicDisplayName(loggedInUser);
  const captionText = (audioMeta.caption || "").trim();
  const durationSec = Math.min(Math.max(Math.round(Number(audioMeta.duration_sec || 0)), 0), MAX_VIDEO_DURATION_SEC);
  const resolutionVal = String(audioMeta.resolution || "auto").trim() || "auto";

  const formData = new FormData();
  formData.append("video", file);
  formData.append("file", file);
  formData.append("user_id", publicAuthor);
  formData.append("author", publicAuthor);
  formData.append("display_name", publicAuthor);
  formData.append("username", publicAuthor);
  formData.append("user", publicAuthor);
  formData.append("duration_sec", String(durationSec));
  formData.append("duration", String(durationSec));
  formData.append("resolution", resolutionVal);
  if (captionText) {
    formData.append("title", captionText.slice(0, 150));
    formData.append("caption", captionText);
    formData.append("description", captionText);
  }
  if (audioMeta.audioTrack) formData.append("audioTrack", audioMeta.audioTrack);
  if (audioMeta.audioMode) formData.append("audioMode", audioMeta.audioMode);
  if (audioMeta.isStory) {
    formData.append("is_story", "1");
    formData.append("type", "story");
  }

  const firebaseUser = window.firebaseAuth && window.firebaseAuth.currentUser;
  if (!firebaseUser) {
    throw new Error("वीडियो अपलोड करने से पहले Google से लॉगिन करें।");
  }

  const headers = {};
  try {
    const token = await firebaseUser.getIdToken(true);
    if (!token) throw new Error("Firebase ID token नहीं मिला।");
    headers["Authorization"] = "Bearer " + token;
  } catch (e) {
    throw new Error("लॉगिन सत्यापन नहीं हो पाया। कृपया दोबारा Google लॉगिन करें।");
  }

  const res = await fetch(`${API_BASE}/api/upload-video`, { method: "POST", headers, body: formData });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.ok === false) throw new Error(payload.error || `Upload error: ${res.status}`);
  return payload;
}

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

async function fetchServerFeedReels(forceRefresh = false) {
  const cached = readServerFeedCache();
  serverFeedLastFetchAuthoritative = false;

  if (!forceRefresh && cached && Number(cached.savedAt || 0) + SERVER_FEED_CACHE_TTL_MS > Date.now()) {
    return cached.items;
  }
  if (serverFeedFetchPromise) return serverFeedFetchPromise;

  serverFeedFetchPromise = (async () => {
    const endpoints = ["/api/feed", "/api/videos", "/api/reels"];
    for (const ep of endpoints) {
      const merged = [];
      const seenKeys = new Set();
      let offset = 0;
      let endpointSucceeded = false;
      let keepGoing = true;

      while (keepGoing && merged.length < 200) {
        const res = await safeWorkerFetch(`${ep}?limit=100&offset=${offset}`);
        if (!res.ok || !res.data || typeof res.data !== "object") break;
        endpointSucceeded = true;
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
          const rawUrl = item.url || item.videoUrl || item.video_url || item.r2Url || item.fileUrl || item.src || item.r2_key || item.r2Key || "";
          const key = String(item.id || item.reelId || item.videoId || rawUrl);
          if (!key || seenKeys.has(key)) return;
          seenKeys.add(key);
          merged.push(item);
        });

        if (data.has_more === true && list.length > 0) offset += list.length;
        else keepGoing = false;
      }

      if (endpointSucceeded) {
        serverFeedLastFetchAuthoritative = true;
        try {
          localStorage.setItem(SERVER_FEED_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), items: merged.slice(0, 200) }));
        } catch (e) {}
        return merged;
      }
    }
    // A failed request is not proof that the server feed is empty.
    return cached && Array.isArray(cached.items) ? cached.items : [];
  })();

  try {
    return await serverFeedFetchPromise;
  } finally {
    serverFeedFetchPromise = null;
  }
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

async function syncFeedFromD1AndR2() {
  try {
    const reels = await fetchServerFeedReels(true);
    if (!Array.isArray(reels)) return;

    const feedContainer = document.getElementById("reelsFeedContainer");
    if (!feedContainer) return;

    // A successful server response is authoritative: remove remote videos absent from it.
    // Keep local drafts and the built-in starter content.
    if (serverFeedLastFetchAuthoritative) {
      const serverIds = new Set();
      reels.forEach(item => {
        if (!item || typeof item !== "object") return;
        const story = item.is_story === 1 || item.is_story === "1" || item.is_story === true ||
          item.isStory === true || String(item.type || "").toLowerCase() === "story" ||
          String(item.kind || "").toLowerCase() === "story" ||
          String(item.r2_key || item.r2Key || "").toLowerCase().includes("stories/") ||
          String(item.caption || "").includes("__STORY_ONLY__");
        if (story) return;
        const url = resolveFeedItemVideoUrl(item);
        if (url) serverIds.add(String(item.id || item.reelId || item.videoId || url));
      });

      feedContainer.querySelectorAll(".reel-slide").forEach(slide => {
        const id = String(slide.dataset.reelId || "");
        if (id && !id.startsWith("local-") && id !== "reel-1" && !serverIds.has(id)) {
          slide.remove();
          loadedRemoteReelIds.delete(id);
        }
      });
    }

    const blocked = getBlockedUsersSet();
    const reported = getReportedReelsSet();
    const starterSlide = feedContainer.querySelector('.reel-slide[data-reel-id="reel-1"]');
    const chronologicalReels = [...reels].sort((a, b) =>
      Number(a.created_at || a.createdAt || a.timestamp || 0) - Number(b.created_at || b.createdAt || b.timestamp || 0)
    );

    let addedAny = false;
    chronologicalReels.forEach(item => {
      if (!item || typeof item !== "object") return;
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
      if (reported.has(reelId) || (author && !isFounderAccount(author) && blocked.has(author))) return;
      if (loadedRemoteReelIds.has(reelId)) return;

      loadedRemoteReelIds.add(reelId);
      const caption = item.caption || item.description || item.title || "2friend Reel #2friend";
      const likes = Number(item.likes_count ?? item.likes ?? item.likeCount ?? item.like_count ?? 0);
      const comments = Number(item.comments_count ?? item.commentsCount ?? item.commentCount ?? item.comment_count ?? 0);
      appendVideoSlideToFeed(videoUrl, caption, author, true, {
        reelId, likes, comments,
        audioTrack: item.audioTrack || item.audio_track || "none",
        audioMode: item.audioMode || item.audio_mode || "both"
      });
      addedAny = true;
    });

    if (addedAny && starterSlide && feedContainer.children.length > 1) feedContainer.appendChild(starterSlide);
    insertSixReelAdSlides();
    enforceMaxTwoVideoPreload();
    renderBookmarkedVideos();
    renderProfileScreenForUser(viewingProfileUser || loggedInUser);
    if (document.getElementById("view-search")?.classList.contains("active")) renderSearchScreen();
    if (addedAny || serverFeedLastFetchAuthoritative) feedContainer.scrollTop = 0;
    syncFeedPlaybackOnScroll();
  } catch (err) {
    console.error("2friend feed sync failed:", err);
  }
}
async function fetchReelComments(reelId) {
  let serverComments = [];
  const res = await safeWorkerFetch(`/api/comments?reelId=${encodeURIComponent(reelId)}`);
  if (res.ok && res.data) {
    serverComments = Array.isArray(res.data) ? res.data : (Array.isArray(res.data.comments) ? res.data.comments : []);
  }
  return mergeReelComments(serverComments, getLocalReelComments(reelId));
}

async function saveReelComment(reelId, author, text) {
  const res = await safeWorkerFetch("/api/comments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId, author, text })
  });
  if (!res.ok) throw new Error(`Comment save error: ${res.status}`);
  return res.data || {};
}

async function syncLikeToServer(reelId, liked, totalCount) {
  await safeWorkerFetch("/api/like", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId, user: loggedInUser, liked, likes: totalCount })
  });
}

async function syncFollowToServer(targetUser, following) {
  return safeWorkerFetch("/api/follow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      follower: loggedInUser,
      targetUser,
      targetUid: targetUser,
      following
    })
  });
}

let loggedInUser = "User";
let pendingVideoFile = null;
let pendingVideoURL = null;
let pendingStoryMediaFile = null;
let pendingStoryMediaType = "";
let pendingStoryImageDataUrl = "";
let videoCounter = 1;
let storyTimer = null;
let activeStoryIndex = -1;
let activeStoryPlaybackSession = 0;
let activeStoryObjectUrl = "";
let pushPromptRequested = false;
let userPrefersMuted = false;
let currentActiveReelId = "reel-1";
let currentCommentCountEl = document.getElementById("comment-count-1");
const loadedRemoteReelIds = new Set();
const renderedChatKeys = new Set();

const BOOKMARKS_STORAGE_KEY = "2friend_bookmarked_videos_v1";
let bookmarkedVideosMap = new Map();

function loadBookmarkedVideos() {
  try {
    const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) bookmarkedVideosMap = new Map(arr.map(item => [String(item.reelId), item]));
  } catch (e) {}
  updateBookmarkUIStates();
  renderBookmarkedVideos();
}

function saveBookmarkedVideos() {
  try { localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(Array.from(bookmarkedVideosMap.values()))); } catch (e) {}
  updateBookmarkUIStates();
  renderBookmarkedVideos();
}

function updateBookmarkUIStates() {
  const count = bookmarkedVideosMap.size;
  const statEl = document.getElementById("bookmarkCountStat");
  const secCountEl = document.getElementById("bookmarkSectionCount");
  if (statEl) statEl.textContent = String(count);
  if (secCountEl) secCountEl.textContent = String(count);

  document.querySelectorAll(".reel-slide").forEach(slide => {
    const rId = slide.dataset.reelId;
    const btn = slide.querySelector(".side-btn[id^='bm-btn-']");
    if (btn && rId) btn.classList.toggle("bookmarked", bookmarkedVideosMap.has(String(rId)));
  });
}

function toggleBookmark(btn, reelId) {
  const key = String(reelId || "");
  if (!key) return;

  if (bookmarkedVideosMap.has(key)) {
    bookmarkedVideosMap.delete(key);
    if (btn) btn.classList.remove("bookmarked");
  } else {
    const slide = document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(key)}"]`);
    const vidEl = slide ? slide.querySelector("video") : null;
    const descEl = slide ? slide.querySelector(".reel-desc") : null;
    const authorEl = slide ? slide.querySelector(".reel-user span") : null;

    bookmarkedVideosMap.set(key, {
      reelId: key,
      videoSrc: vidEl ? (vidEl.currentSrc || vidEl.dataset.videoSrc || vidEl.src || "") : "",
      caption: descEl ? descEl.textContent.trim() : "2friend Video",
      author: resolvePublicDisplayName(authorEl ? authorEl.textContent : "User"),
      savedAt: Date.now()
    });
    if (btn) btn.classList.add("bookmarked");
  }

  saveBookmarkedVideos();
  safeWorkerFetch("/api/bookmark", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reelId: key, user: loggedInUser, bookmarked: bookmarkedVideosMap.has(key) })
  }).catch(() => {});
}

function renderBookmarkedVideos() {
  const listEl = document.getElementById("bookmarkedVideosList");
  if (!listEl) return;

  const items = Array.from(bookmarkedVideosMap.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  if (items.length === 0) {
    listEl.innerHTML = `<div style="grid-column: 1 / -1; font-size: 11.5px; color: #888; padding: 8px 0;">अभी कोई वीडियो बुकमार्क नहीं किया गया है। वीडियो के दाईं तरफ 🔖 दबाएं।</div>`;
    return;
  }

  listEl.innerHTML = "";
  items.forEach(item => {
    const card = document.createElement("div");
    card.className = "bookmark-card";
    card.onclick = () => playBookmarkedReelInHome(item.reelId);

    const titleDiv = document.createElement("div");
    titleDiv.className = "bookmark-card-title";
    titleDiv.textContent = item.caption || "2friend Video";

    const subDiv = document.createElement("div");
    subDiv.className = "bookmark-card-sub";

    const authorSpan = document.createElement("span");
    authorSpan.textContent = resolvePublicDisplayName(item.author);

    const removeBtn = document.createElement("button");
    removeBtn.textContent = "हटाएं";
    removeBtn.style.cssText = "background:none; border:none; color:#f87171; font-size:10.5px; cursor:pointer;";
    removeBtn.onclick = (e) => {
      e.stopPropagation();
      bookmarkedVideosMap.delete(String(item.reelId));
      saveBookmarkedVideos();
    };

    subDiv.appendChild(authorSpan);
    subDiv.appendChild(removeBtn);
    card.appendChild(titleDiv);
    card.appendChild(subDiv);
    listEl.appendChild(card);
  });
}

let openedVideoFromSearch = false;
function playSearchResultInHome(reelId) {
  openedVideoFromSearch = true;
  try {
    window.history.pushState({ twofriendTab: "search" }, "");
    window.history.pushState({ twofriendView: "search_video" }, "");
  } catch (e) {}
  const homeNavBtn = document.querySelectorAll(".nav-tab")[0];
  navigateTab("home", homeNavBtn, false, true);
  const feed = document.getElementById("reelsFeedContainer");
  const slide = document.querySelector(`#reelsFeedContainer .reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  if (!feed || !slide) return;

  const video = slide.querySelector("video");
  if (!video) return;
  pauseAllVideosAndMute();
  if (!video.getAttribute("src") && video.dataset.videoSrc) {
    video.src = video.dataset.videoSrc;
    video.load();
  }
  feed.scrollTop = slide.offsetTop;
  currentActiveReelId = slide.dataset.reelId || String(reelId);
  const startSelectedVideo = () => {
    try { video.currentTime = 0; } catch (e) {}
    requestAnimationFrame(() => syncFeedPlaybackOnScroll());
  };
  if (video.readyState >= 1) startSelectedVideo();
  else video.addEventListener("loadedmetadata", startSelectedVideo, { once: true });
  setTimeout(syncFeedPlaybackOnScroll, 120);
}

function playBookmarkedReelInHome(reelId) {
  const homeNavBtn = document.querySelectorAll(".nav-tab")[0];
  navigateTab("home", homeNavBtn);
  const slide = document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  if (slide) {
    slide.scrollIntoView({ behavior: "smooth" });
    setTimeout(syncFeedPlaybackOnScroll, 150);
  }
}

function scrollToBookmarkedVideos() {
  document.getElementById("profileBookmarksSection")?.scrollIntoView({ behavior: "smooth" });
}

function formatVideoTime(sec) {
  if (!isFinite(sec) || sec < 0) return "00:00";
  const totalSec = Math.floor(Math.min(sec, MAX_VIDEO_DURATION_SEC));
  return String(Math.floor(totalSec / 60)).padStart(2, "0") + ":" + String(totalSec % 60).padStart(2, "0");
}

function getEffectiveVideoDuration(video) {
  if (!video || !isFinite(video.duration) || video.duration <= 0) return 0;
  return Math.min(video.duration, MAX_VIDEO_DURATION_SEC);
}

function bindVideoTimelineControls(video) {
  if (!video) return;
  const vidId = video.id;
  const curEl = document.getElementById("time-cur-" + vidId);
  const durEl = document.getElementById("time-dur-" + vidId);
  const fillEl = document.getElementById("seek-fill-" + vidId);

  const updateTimelineUI = () => {
    const effDur = getEffectiveVideoDuration(video);
    let cur = isFinite(video.currentTime) ? video.currentTime : 0;
    if (cur >= MAX_VIDEO_DURATION_SEC) { video.currentTime = 0; cur = 0; }
    if (curEl) curEl.textContent = formatVideoTime(cur);
    if (durEl) durEl.textContent = formatVideoTime(effDur);
    if (fillEl) fillEl.style.width = (effDur > 0 ? Math.min(100, Math.max(0, (cur / effDur) * 100)) : 0) + "%";
  };

  if (video.dataset.timelineBound !== "true") {
    video.dataset.timelineBound = "true";
    ["loadedmetadata", "loadeddata", "durationchange", "timeupdate", "playing", "seeked"].forEach(ev => video.addEventListener(ev, updateTimelineUI));
  }
  updateTimelineUI();
}

setInterval(() => {
  document.querySelectorAll("#reelsFeedContainer video").forEach(video => {
    if (video.paused && !video.getAttribute("src")) return;
    const vidId = video.id;
    const curEl = document.getElementById("time-cur-" + vidId);
    const durEl = document.getElementById("time-dur-" + vidId);
    const fillEl = document.getElementById("seek-fill-" + vidId);
    const effDur = getEffectiveVideoDuration(video);
    let cur = isFinite(video.currentTime) ? video.currentTime : 0;
    if (cur >= MAX_VIDEO_DURATION_SEC) { video.currentTime = 0; cur = 0; }
    if (curEl) curEl.textContent = formatVideoTime(cur);
    if (durEl && effDur > 0) durEl.textContent = formatVideoTime(effDur);
    if (fillEl) fillEl.style.width = (effDur > 0 ? Math.min(100, Math.max(0, (cur / effDur) * 100)) : 0) + "%";
  });
}, 250);

function seekVideoFromBar(event, videoId) {
  if (event) event.stopPropagation();
  const video = document.getElementById(videoId);
  const bar = document.getElementById("seek-bar-" + videoId);
  if (!video || !bar) return;
  if (!video.getAttribute("src") && video.dataset.videoSrc) { video.src = video.dataset.videoSrc; video.load(); }
  else if (video.readyState === 0) video.load();
  const effDur = getEffectiveVideoDuration(video);
  if (effDur <= 0) return;

  const rect = bar.getBoundingClientRect();
  const touchPoint = (event.touches && event.touches[0]) || (event.changedTouches && event.changedTouches[0]);
  const clientX = touchPoint ? touchPoint.clientX : event.clientX;
  if (typeof clientX !== "number") return;

  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  const targetTime = ratio * effDur;
  video.currentTime = targetTime;

  const curEl = document.getElementById("time-cur-" + videoId);
  const fillEl = document.getElementById("seek-fill-" + videoId);
  if (curEl) curEl.textContent = formatVideoTime(targetTime);
  if (fillEl) fillEl.style.width = (ratio * 100) + "%";
}

function insertSixReelAdSlides() {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  feed.querySelectorAll(".reel-ad-slide-6").forEach(el => el.remove());
  if (!isFourDaysAdEligible()) return;
  let count = 0;
  Array.from(feed.querySelectorAll(".reel-slide")).forEach((slide) => {
    count++;
    if (count % 6 === 0) {
      const adSlide = document.createElement("div");
      adSlide.className = "reel-ad-slide-6";
      adSlide.style.cssText = "width:100%;height:100%;scroll-snap-align:start;scroll-snap-stop:always;background:#0d1017;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:24px;text-align:center;border-top:1px solid #262a36;border-bottom:1px solid #262a36;gap:12px;";
      adSlide.innerHTML = `<span class="ad-tag-pill" style="font-size:12px;padding:4px 10px;">AD</span><div style="font-size:20px;font-weight:800;color:#fff;">Sponsored Advertisement</div><div style="font-size:13px;color:#9ca3af;max-width:280px;">AppLovin MAX Mediation • Google / Unity / Meta / Liftoff / InMobi</div><div style="font-size:11px;color:#60a5fa;margin-top:6px;">अगली रील देखने के लिए ऊपर स्वाइप करें ↑</div>`;
      slide.insertAdjacentElement("afterend", adSlide);
    }
  });
}

function enforceMaxTwoVideoPreload() {
  const slides = Array.from(document.querySelectorAll("#reelsFeedContainer .reel-slide"));
  if (slides.length === 0) return;
  let activeIdx = slides.findIndex(s => s.dataset.reelId === currentActiveReelId);
  if (activeIdx < 0) activeIdx = 0;

  slides.forEach((slide, idx) => {
    const vid = slide.querySelector("video");
    if (!vid) return;
    const storedSrc = vid.dataset.videoSrc || vid.getAttribute("src") || "";
    if (storedSrc && !vid.dataset.videoSrc) vid.dataset.videoSrc = storedSrc;

    if (idx === activeIdx) {
      if (vid.dataset.videoSrc && vid.getAttribute("src") !== vid.dataset.videoSrc) vid.src = vid.dataset.videoSrc;
      vid.preload = "auto";
    } else if (idx > activeIdx && idx <= activeIdx + MAX_PRELOAD_VIDEOS) {
      if (vid.dataset.videoSrc && vid.getAttribute("src") !== vid.dataset.videoSrc) vid.src = vid.dataset.videoSrc;
      vid.preload = "metadata";
    } else {
      try { vid.pause(); } catch (e) {}
      if (vid.dataset.videoSrc && vid.getAttribute("src") !== vid.dataset.videoSrc) vid.src = vid.dataset.videoSrc;
      vid.preload = "none";
    }
  });
}

function pauseAllVideosAndMute(exceptVideoId = null) {
  stopRoyaltyFreeAudio();
  document.querySelectorAll("video").forEach(v => {
    if (exceptVideoId && v.id === exceptVideoId) return;
    try { v.pause(); v.muted = true; } catch (e) {}
  });
}

function revokeActiveStoryObjectUrl() {
  if (activeStoryObjectUrl) {
    try { URL.revokeObjectURL(activeStoryObjectUrl); } catch (e) {}
    activeStoryObjectUrl = "";
  }
}

function readImageFileAsCompressedDataUrl(file) {
  return new Promise((resolve) => {
    if (!file) { resolve(""); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 900;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round((img.width || 400) * scale));
          canvas.height = Math.max(1, Math.round((img.height || 400) * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.85));
        } catch (e) {
          resolve(typeof reader.result === "string" ? reader.result : "");
        }
      };
      img.onerror = () => resolve(typeof reader.result === "string" ? reader.result : "");
      img.src = reader.result;
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

const DB_NAME = "2friend_video_store";
const STORE_NAME = "uploaded_reels";
const STORY_STORE_NAME = "saved_stories";

function openVideoDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains(STORY_STORE_NAME)) db.createObjectStore(STORY_STORE_NAME, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveStoryRecordToDB(record) {
  try {
    const db = await openVideoDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORY_STORE_NAME, "readwrite");
      const req = tx.objectStore(STORY_STORE_NAME).put(record);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {}
}

async function deleteExpiredStoryFromDB(id) {
  try {
    const db = await openVideoDB();
    db.transaction(STORY_STORE_NAME, "readwrite").objectStore(STORY_STORE_NAME).delete(id);
  } catch (err) {}
}

async function loadStoryRecordsFromDB() {
  try {
    const db = await openVideoDB();
    return new Promise((resolve) => {
      const req = db.transaction(STORY_STORE_NAME, "readonly").objectStore(STORY_STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch (err) { return []; }
}

async function saveVideoToLocalDB(fileBlob, caption, author, audioTrack = "none", audioMode = "both") {
  try {
    const db = await openVideoDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).add({ blob: fileBlob, caption, author: resolvePublicDisplayName(author), audioTrack, audioMode, createdAt: Date.now() });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {}
}

async function loadSavedVideosFromLocalDB() {
  try {
    const db = await openVideoDB();
    return new Promise((resolve) => {
      const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch (err) { return []; }
}

const STORIES_META_KEY = "2friend_circle_stories_meta_v6";
const SEEN_STORIES_KEY = "2friend_seen_stories_v6";
const DEFAULT_STORIES = [];
let storiesList = [];
let seenStoryIds = new Set();

function isStoryWithin24Hours(story) {
  if (!story) return false;
  const created = Number(story.createdAt) || 0;
  return created > 0 && (Date.now() - created) < STORY_TTL_MS;
}

function formatStoryRelativeTime(createdAt) {
  const diffMs = Math.max(0, Date.now() - (Number(createdAt) || Date.now()));
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now • 24h";
  if (mins < 60) return `${mins}m ago • 24h`;
  return `${Math.floor(mins / 60)}h ago • 24h`;
}

function loadSeenStories() {
  try {
    const arr = JSON.parse(localStorage.getItem(SEEN_STORIES_KEY) || "[]");
    if (Array.isArray(arr)) seenStoryIds = new Set(arr);
  } catch (e) {}
}

function markStorySeen(storyId) {
  if (!storyId) return;
  seenStoryIds.add(storyId);
  try { localStorage.setItem(SEEN_STORIES_KEY, JSON.stringify(Array.from(seenStoryIds))); } catch (e) {}
}

function persistStoriesMetadata() {
  try {
    const meta = storiesList.filter(isStoryWithin24Hours).map(s => ({
      id: s.id,
      user: resolvePublicDisplayName(s.user),
      label: resolvePublicDisplayName(s.label),
      mediaType: s.mediaType || (s.imageDataUrl ? "image" : (s.blob || s.remoteVideoUrl || s.videoUrl ? "video" : "text")),
      videoUrl: s.remoteVideoUrl || (!s.hasBlob && s.videoUrl && !s.videoUrl.startsWith("blob:") ? s.videoUrl : ""),
      remoteVideoUrl: s.remoteVideoUrl || "",
      imageDataUrl: s.imageDataUrl || "",
      hasBlob: Boolean(s.hasBlob || s.blob),
      text: s.text || "",
      isDefault: Boolean(s.isDefault),
      createdAt: s.createdAt || Date.now()
    }));
    localStorage.setItem(STORIES_META_KEY, JSON.stringify(meta));
  } catch (e) {}
}

function createFreshStoryPlaybackUrl(story) {
  revokeActiveStoryObjectUrl();
  if (!story) return "";
  if (story.blob instanceof Blob && story.mediaType === "video") {
    const freshUrl = URL.createObjectURL(story.blob);
    activeStoryObjectUrl = freshUrl;
    return freshUrl;
  }
  if (story.remoteVideoUrl && !story.remoteVideoUrl.startsWith("blob:")) return story.remoteVideoUrl;
  if (story.videoUrl && !story.videoUrl.startsWith("blob:")) return story.videoUrl;
  return "";
}

async function pruneExpiredStoriesAutomatically() {
  const dbRecords = await loadStoryRecordsFromDB();
  for (const rec of dbRecords) {
    if (rec && rec.id && !isStoryWithin24Hours(rec)) await deleteExpiredStoryFromDB(rec.id);
  }
  const beforeLen = storiesList.length;
  storiesList = storiesList.filter(isStoryWithin24Hours);
  if (storiesList.length !== beforeLen) { persistStoriesMetadata(); renderStoriesBar(); }
}

async function initStories() {
  loadSeenStories();
  let metaArr = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STORIES_META_KEY) || "null");
    if (Array.isArray(parsed)) metaArr = parsed;
  } catch (e) {}

  const dbRecords = await loadStoryRecordsFromDB();
  const dbMap = new Map();
  for (const rec of dbRecords) {
    if (!rec || !rec.id) continue;
    if (!isStoryWithin24Hours(rec)) { await deleteExpiredStoryFromDB(rec.id); continue; }
    dbMap.set(rec.id, rec);
  }

  const mergedMap = new Map();
  metaArr.forEach(m => {
    if (!m || !m.id || m.id === "story-founder" || m.isDefault || !isStoryWithin24Hours(m)) return;
    const dbRec = dbMap.get(m.id);
    const blob = (dbRec && dbRec.blob instanceof Blob) ? dbRec.blob : null;
    const remoteUrl = (dbRec && dbRec.remoteVideoUrl) || m.remoteVideoUrl || (m.videoUrl && !m.videoUrl.startsWith("blob:") ? m.videoUrl : "");
    const imageDataUrl = (dbRec && dbRec.imageDataUrl) || m.imageDataUrl || "";
    const pubUser = resolvePublicDisplayName((dbRec && dbRec.user) || m.user || FOUNDER_DISPLAY_NAME);
    const detectedType = (dbRec && dbRec.mediaType) || m.mediaType || (imageDataUrl ? "image" : ((blob || remoteUrl) ? "video" : "text"));
    if (detectedType === "video" && !blob && !remoteUrl && !m.isDefault) return;
    mergedMap.set(m.id, { id: m.id, user: pubUser, label: pubUser, mediaType: detectedType, blob, hasBlob: Boolean(blob), remoteVideoUrl: remoteUrl, videoUrl: remoteUrl, imageDataUrl, text: (dbRec && typeof dbRec.text === "string") ? dbRec.text : (m.text || ""), isDefault: Boolean(m.isDefault), createdAt: (dbRec && dbRec.createdAt) || m.createdAt || Date.now() });
  });

  dbMap.forEach((rec, id) => {
    if (mergedMap.has(id)) return;
    const blob = rec.blob instanceof Blob ? rec.blob : null;
    const remoteUrl = rec.remoteVideoUrl || "";
    const imageDataUrl = rec.imageDataUrl || "";
    const pubUser = resolvePublicDisplayName(rec.user || FOUNDER_DISPLAY_NAME);
    const detectedType = rec.mediaType || (imageDataUrl ? "image" : ((blob || remoteUrl) ? "video" : "text"));
    if (detectedType === "video" && !blob && !remoteUrl) return;
    mergedMap.set(id, { id: rec.id, user: pubUser, label: pubUser, mediaType: detectedType, blob, hasBlob: Boolean(blob), remoteVideoUrl: remoteUrl, videoUrl: remoteUrl, imageDataUrl, text: rec.text || "", isDefault: false, createdAt: rec.createdAt || Date.now() });
  });

  const serverRes = await safeWorkerFetch("/api/stories");
  if (serverRes.ok && serverRes.data && Array.isArray(serverRes.data.stories)) {
    for (const row of serverRes.data.stories) {
      if (!row || !row.id || !row.media_url) continue;
      const createdAt = Number(row.created_at || Date.now());
      const ext = String(row.r2_key || "").split("?")[0].split(".").pop().toLowerCase();
      const isImage = ["jpg", "jpeg", "png", "webp"].includes(ext);
      const pubUser = resolvePublicDisplayName(row.display_name || row.username || FOUNDER_DISPLAY_NAME);
      mergedMap.set(String(row.id), { id: String(row.id), user: pubUser, label: pubUser, mediaType: isImage ? "image" : "video", blob: null, hasBlob: false, remoteVideoUrl: isImage ? "" : row.media_url, videoUrl: isImage ? "" : row.media_url, imageDataUrl: isImage ? row.media_url : "", text: row.caption || "", isDefault: false, createdAt });
    }
  }

  DEFAULT_STORIES.forEach(def => {
    if (!mergedMap.has(def.id) && isStoryWithin24Hours(def)) mergedMap.set(def.id, { ...def, hasBlob: false, remoteVideoUrl: def.videoUrl || "", blob: null });
  });

  storiesList = Array.from(mergedMap.values()).filter(isStoryWithin24Hours).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  persistStoriesMetadata();
  renderStoriesBar();
  setInterval(pruneExpiredStoriesAutomatically, 60 * 1000);
}

function renderStoriesBar() {
  const bar = document.getElementById("storiesBarContainer");
  if (!bar) return;
  storiesList = storiesList.filter(isStoryWithin24Hours);
  const dict = translations[document.getElementById("languageSelect")?.value] || translations.hi;
  const yourStoryLabel = dict.yourStory || "Your story";
  bar.innerHTML = "";

  const ownStory = storiesList.find(s => resolvePublicDisplayName(s.user) === loggedInUser && !s.isDefault);
  const yourItem = document.createElement("div");
  yourItem.className = "circle-story-item your-story-item";
  yourItem.onclick = () => {
    if (ownStory) { const idx = storiesList.indexOf(ownStory); openStoryByIndex(idx >= 0 ? idx : 0); }
    else openStoryCreator();
  };

  const yourRing = document.createElement("div");
  yourRing.className = "circle-story-ring";
  const yourInner = document.createElement("div");
  yourInner.className = "circle-story-inner";

  const savedPhoto = getUserAvatarDataUrl(loggedInUser);
  if (ownStory && ownStory.imageDataUrl) {
    const img = document.createElement("img"); img.src = ownStory.imageDataUrl; img.alt = yourStoryLabel; yourInner.appendChild(img);
  } else if (savedPhoto) {
    const img = document.createElement("img"); img.src = savedPhoto; img.alt = yourStoryLabel; yourInner.appendChild(img);
  } else {
    const initDiv = document.createElement("div");
    initDiv.className = "circle-story-initial";
    initDiv.textContent = isFounderAccount(loggedInUser) ? "2F" : (loggedInUser.replace(/^@/, "").slice(0, 1).toUpperCase() || "U");
    yourInner.appendChild(initDiv);
  }

  const plusBadge = document.createElement("div");
  plusBadge.className = "circle-story-plus-badge";
  plusBadge.title = "नई स्टोरी डालें";
  plusBadge.onclick = (e) => { e.stopPropagation(); openStoryCreator(); };
  plusBadge.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>`;

  yourRing.appendChild(yourInner);
  yourRing.appendChild(plusBadge);
  const yourLabel = document.createElement("div");
  yourLabel.className = "circle-story-label";
  yourLabel.textContent = yourStoryLabel;
  yourItem.appendChild(yourRing);
  yourItem.appendChild(yourLabel);
  bar.appendChild(yourItem);

  storiesList.forEach((story, idx) => {
    if (resolvePublicDisplayName(story.user) === loggedInUser && !story.isDefault) return;
    const isSeen = seenStoryIds.has(story.id);
    const item = document.createElement("div");
    item.className = `circle-story-item ${isSeen ? "seen-story" : ""}`;
    item.onclick = () => openStoryByIndex(idx);

    const ring = document.createElement("div");
    ring.className = "circle-story-ring";
    const inner = document.createElement("div");
    inner.className = "circle-story-inner";

    if (story.imageDataUrl) {
      const img = document.createElement("img"); img.src = story.imageDataUrl; img.alt = resolvePublicDisplayName(story.user); inner.appendChild(img);
    } else if (story.blob instanceof Blob && story.mediaType === "video") {
      const vid = document.createElement("video"); vid.src = URL.createObjectURL(story.blob); vid.muted = true; vid.playsInline = true; vid.preload = "metadata"; inner.appendChild(vid);
    } else if (story.text) {
      const txtThumb = document.createElement("div"); txtThumb.className = "circle-story-text-thumb"; txtThumb.textContent = story.text; inner.appendChild(txtThumb);
    } else {
      const initDiv = document.createElement("div"); initDiv.className = "circle-story-initial";
      const disp = resolvePublicDisplayName(story.user);
      initDiv.textContent = isFounderAccount(disp) ? "2F" : (disp.replace(/^@/, "").slice(0, 1).toUpperCase() || "U");
      inner.appendChild(initDiv);
    }

    ring.appendChild(inner);
    const label = document.createElement("div");
    label.className = "circle-story-label";
    label.textContent = resolvePublicDisplayName(story.label || story.user);
    item.appendChild(ring);
    item.appendChild(label);
    bar.appendChild(item);

    if ((idx + 1) % 3 === 0 && isFourDaysAdEligible()) {
      const adCard = document.createElement("div");
      adCard.className = "story-inline-ad-card";
      adCard.innerHTML = `<span class="ad-tag-pill">AD</span><strong style="color:#fff;">AppLovin MAX</strong><span>Google / Unity / InMobi</span>`;
      bar.appendChild(adCard);
    }
  });
}

function openStoryCreator() {
  pendingStoryMediaFile = null; pendingStoryMediaType = ""; pendingStoryImageDataUrl = "";
  const fileInp = document.getElementById("storyMediaInput");
  const nameEl = document.getElementById("storyVideoFileName");
  const capEl = document.getElementById("storyCaptionInput");
  const stEl = document.getElementById("storyCreatorStatus");
  if (fileInp) fileInp.value = "";
  if (nameEl) nameEl.textContent = "स्टोरी के लिए फोटो या वीडियो चुनें";
  if (capEl) capEl.value = "";
  if (stEl) stEl.textContent = "";
  document.getElementById("storyCreatorModal").classList.add("open");
}

function closeStoryCreator() { document.getElementById("storyCreatorModal").classList.remove("open"); }

function handleStoryMediaSelect(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    pendingStoryMediaFile = null;
    pendingStoryMediaType = "";
    input.value = "";
    document.getElementById("storyCreatorStatus").textContent = `❌ फ़ाइल ${MAX_UPLOAD_SIZE_MB} MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।`;
    return;
  }
  const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
  pendingStoryMediaFile = file;
  pendingStoryMediaType = isImage ? "image" : "video";
  document.getElementById("storyVideoFileName").textContent = file.name;
  document.getElementById("storyCreatorStatus").textContent = isImage ? "✅ फोटो तैयार (24 घंटे के लिए)" : "✅ वीडियो तैयार (अधिकतम 60s • 50 MB तक • 24 घंटे के लिए)";
}

async function publishNewStory() {
  const caption = document.getElementById("storyCaptionInput").value.trim();
  const statusEl = document.getElementById("storyCreatorStatus");
  const shareBtn = document.getElementById("storyShareBtnEl");
  if (!pendingStoryMediaFile && !caption) { statusEl.textContent = "कृपया फोटो, वीडियो या संदेश चुनें/लिखें।"; return; }

  const storyId = "story-" + Date.now();
  const pubAuthor = resolvePublicDisplayName(loggedInUser);
  const createdAt = Date.now();
  let imageDataUrl = "";
  let remoteVideoUrl = "";
  if (shareBtn) shareBtn.disabled = true;

  if (pendingStoryMediaFile && pendingStoryMediaType === "image") {
    statusEl.textContent = "फोटो प्रोसेस हो रही है...";
    imageDataUrl = await readImageFileAsCompressedDataUrl(pendingStoryMediaFile);
  }

  const newStory = {
    id: storyId, user: pubAuthor, label: pubAuthor,
    mediaType: pendingStoryMediaFile ? pendingStoryMediaType : "text",
    blob: (pendingStoryMediaFile && pendingStoryMediaType === "video") ? pendingStoryMediaFile : null,
    hasBlob: Boolean(pendingStoryMediaFile && pendingStoryMediaType === "video"),
    remoteVideoUrl: "",
    videoUrl: "",
    imageDataUrl: pendingStoryMediaType === "image" ? imageDataUrl : "",
    text: caption || "", isDefault: false, createdAt
  };

  if (pendingStoryMediaFile) {
    statusEl.textContent = "Cloudflare R2 पर स्टोरी अपलोड हो रही है...";
    try {
      const storyForm = new FormData();
      storyForm.append("story", pendingStoryMediaFile);
      storyForm.append("file", pendingStoryMediaFile);
      storyForm.append("is_story", "1");
      storyForm.append("type", "story");
      storyForm.append("caption", caption || "");
      storyForm.append("display_name", pubAuthor);
      storyForm.append("username", pubAuthor);
      const storyRes = await fetch(`${API_BASE}/api/upload-story`, { method: "POST", body: storyForm });
      if (storyRes.ok) {
        const storyData = await storyRes.json();
        const uploadedStoryUrl = (storyData.story && storyData.story.media_url) || storyData.media_url || storyData.video_url || storyData.url || "";
        if (uploadedStoryUrl) {
          if (pendingStoryMediaType === "image") newStory.imageDataUrl = uploadedStoryUrl;
          else {
            remoteVideoUrl = uploadedStoryUrl;
            newStory.remoteVideoUrl = remoteVideoUrl;
            newStory.videoUrl = remoteVideoUrl;
          }
        }
      } else {
        statusEl.textContent = "⚠️ क्लाउड अपलोड नहीं हो सका, स्टोरी लोकल सेव की गई।";
      }
    } catch (e) {
      statusEl.textContent = "⚠️ क्लाउड अपलोड नहीं हो सका, स्टोरी लोकल सेव की गई।";
    }
  }

  await saveStoryRecordToDB({ id: storyId, user: pubAuthor, mediaType: newStory.mediaType, blob: newStory.blob, remoteVideoUrl: newStory.remoteVideoUrl, imageDataUrl: newStory.imageDataUrl, text: newStory.text, createdAt });
  storiesList.unshift(newStory);
  persistStoriesMetadata();
  renderStoriesBar();

  if (shareBtn) shareBtn.disabled = false;
  closeStoryCreator();
  const idx = storiesList.findIndex(s => s.id === storyId);
  openStoryByIndex(idx >= 0 ? idx : 0);
}

function renderStoryProgressBars(activeIdx) {
  const row = document.getElementById("storyProgressRow");
  if (!row) return;
  row.innerHTML = "";
  storiesList.forEach((st, i) => {
    const seg = document.createElement("div"); seg.className = "story-progress-seg";
    const fill = document.createElement("div"); fill.className = "story-progress-fill"; fill.id = `story-prog-${i}`;
    fill.style.width = i < activeIdx ? "100%" : (i === activeIdx ? "10%" : "0%");
    seg.appendChild(fill); row.appendChild(seg);
  });
}

function startStoryProgressAnimation(idx, durationMs) {
  if (storyTimer) { clearInterval(storyTimer); storyTimer = null; }
  const startTime = Date.now();
  const total = Math.max(2000, durationMs);
  storyTimer = setInterval(() => {
    const elapsed = Date.now() - startTime;
    const fill = document.getElementById(`story-prog-${idx}`);
    if (fill) fill.style.width = Math.min(100, (elapsed / total) * 100) + "%";
    if (elapsed >= total) { clearInterval(storyTimer); storyTimer = null; stepStory(1); }
  }, 60);
}

function openStoryByIndex(idx) {
  if (!storiesList.length) return;
  exitFeedFullscreen(); pauseAllVideosAndMute();
  storiesList = storiesList.filter(isStoryWithin24Hours);
  if (!storiesList.length) { renderStoriesBar(); return; }

  const safeIdx = ((idx % storiesList.length) + storiesList.length) % storiesList.length;
  const story = storiesList[safeIdx];
  activeStoryIndex = safeIdx;
  const sessionId = ++activeStoryPlaybackSession;
  markStorySeen(story.id); renderStoriesBar();

  const pubAuthor = resolvePublicDisplayName(story.user);
  document.getElementById("storyModalUser").innerText = pubAuthor;
  document.getElementById("storyModalTimeAgo").innerText = formatStoryRelativeTime(story.createdAt);
  const badgeEl = document.getElementById("storyModalBadge");
  if (badgeEl) {
    const savedPhoto = getUserAvatarDataUrl(pubAuthor);
    badgeEl.innerHTML = savedPhoto ? `<img src="${savedPhoto}" alt="${pubAuthor}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">` : (isFounderAccount(pubAuthor) ? "2F" : (pubAuthor.replace(/^@/, "").slice(0, 2).toUpperCase() || "U"));
  }

  const textEl = document.getElementById("storyModalText");
  const videoEl = document.getElementById("storyModalVideo");
  const posterEl = document.getElementById("storyModalPoster");
  const heartsLayer = document.getElementById("storyHeartsLayer");
  if (heartsLayer) heartsLayer.innerHTML = "";
  document.getElementById("storyLikeHeartBtn")?.classList.remove("liked");
  const replyOverlay = document.getElementById("storyReplyOverlay");
  const bottomBar = document.getElementById("storyBottomBar");
  if (replyOverlay) replyOverlay.style.display = "none";
  if (bottomBar) bottomBar.style.display = "flex";

  renderStoryProgressBars(safeIdx);
  document.getElementById("storyModal").classList.add("open");

  textEl.innerText = story.text || "";
  textEl.style.display = story.text ? "block" : "none";
  videoEl.pause(); videoEl.removeAttribute("src"); videoEl.load(); videoEl.style.display = "none";
  posterEl.style.display = "none"; posterEl.removeAttribute("src");

  if (story.imageDataUrl) {
    revokeActiveStoryObjectUrl();
    posterEl.src = story.imageDataUrl; posterEl.style.display = "block";
    startStoryProgressAnimation(safeIdx, 6000);
  } else if (story.mediaType === "video") {
    const srcToPlay = createFreshStoryPlaybackUrl(story);
    if (srcToPlay) {
      videoEl.style.display = "block"; videoEl.muted = false; videoEl.src = srcToPlay; videoEl.load();
      videoEl.addEventListener("loadedmetadata", () => {
        if (sessionId !== activeStoryPlaybackSession) return;
        const durSec = (isFinite(videoEl.duration) && videoEl.duration > 0) ? Math.min(videoEl.duration, MAX_VIDEO_DURATION_SEC) : 15;
        startStoryProgressAnimation(safeIdx, durSec * 1000);
      }, { once: true });
      videoEl.addEventListener("timeupdate", () => { if (sessionId === activeStoryPlaybackSession && videoEl.currentTime >= MAX_VIDEO_DURATION_SEC) stepStory(1); });
      videoEl.play().catch(() => { videoEl.muted = true; videoEl.play().catch(() => {}); });
      startStoryProgressAnimation(safeIdx, 15000);
    } else startStoryProgressAnimation(safeIdx, 5000);
  } else {
    revokeActiveStoryObjectUrl();
    startStoryProgressAnimation(safeIdx, 5500);
  }
}

function stepStory(delta) {
  if (!storiesList.length) return;
  if (delta > 0 && activeStoryIndex >= storiesList.length - 1) { closeStory(); return; }
  openStoryByIndex(activeStoryIndex + delta);
}

function toggleStoryPlayPause() {
  const videoEl = document.getElementById("storyModalVideo");
  if (!videoEl || videoEl.style.display === "none") return;
  if (videoEl.paused) videoEl.play().catch(() => {}); else videoEl.pause();
}

function sendStoryEmojiBurst(emoji) {
  const heartsLayer = document.getElementById("storyHeartsLayer");
  document.getElementById("storyLikeHeartBtn")?.classList.add("liked");
  if (heartsLayer) {
    for (let i = 0; i < 4; i++) {
      const el = document.createElement("div");
      el.className = "floating-story-heart"; el.textContent = emoji || "❤️";
      el.style.right = (28 + (i * 14)) + "px";
      el.style.setProperty("--drift-x", ((i - 1.5) * 18) + "px");
      el.style.setProperty("--drift-x-end", ((i - 1.5) * 28) + "px");
      heartsLayer.appendChild(el);
      setTimeout(() => el.remove(), 1650);
    }
  }
}

function openChatFromStory() {
  const replyOverlay = document.getElementById("storyReplyOverlay");
  const bottomBar = document.getElementById("storyBottomBar");
  const replyInput = document.getElementById("storyReplyInput");
  const videoEl = document.getElementById("storyModalVideo");
  if (videoEl && videoEl.style.display !== "none") { try { videoEl.pause(); } catch (e) {} }
  if (storyTimer) { clearInterval(storyTimer); storyTimer = null; }
  if (bottomBar) bottomBar.style.display = "none";
  if (replyOverlay) replyOverlay.style.display = "flex";
  if (replyInput) { replyInput.value = ""; setTimeout(() => replyInput.focus(), 60); }
}

function insertEmojiIntoStoryInput(emoji) {
  const replyInput = document.getElementById("storyReplyInput");
  if (!replyInput) return;
  replyInput.value = (replyInput.value || "") + emoji;
  replyInput.focus();
}

async function sendStoryTextReply() {
  const replyInput = document.getElementById("storyReplyInput");
  const text = replyInput ? replyInput.value.trim() : "";
  if (!text) return;
  const story = storiesList[activeStoryIndex];
  const storyAuthor = resolvePublicDisplayName((story && story.user) || FOUNDER_DISPLAY_NAME);
  const replyMessage = `Story reply: ${text}`;
  if (replyInput) replyInput.value = "";
  closeStory();
  navigateTab("chat", document.querySelectorAll(".nav-tab")[3]);
  openIgChatThread(storyAuthor);
  appendChatBubbleForPartner(storyAuthor, replyMessage, true, true);
  try { await sendChatMessage(loggedInUser, storyAuthor, replyMessage); } catch (e) {}
}

function closeStory() {
  activeStoryPlaybackSession++;
  if (storyTimer) { clearInterval(storyTimer); storyTimer = null; }
  const videoEl = document.getElementById("storyModalVideo");
  const posterEl = document.getElementById("storyModalPoster");
  if (videoEl) { try { videoEl.pause(); videoEl.removeAttribute("src"); videoEl.load(); } catch (e) {} videoEl.style.display = "none"; }
  if (posterEl) { posterEl.style.display = "none"; posterEl.removeAttribute("src"); }
  revokeActiveStoryObjectUrl();
  const replyOverlay = document.getElementById("storyReplyOverlay");
  const bottomBar = document.getElementById("storyBottomBar");
  if (replyOverlay) replyOverlay.style.display = "none";
  if (bottomBar) bottomBar.style.display = "flex";
  document.getElementById("storyModal").classList.remove("open");
  syncFeedPlaybackOnScroll();
}

function validateSelectedVideo(input) {
  const file = input.files[0];
  if (!file) return;
  const feedback = document.getElementById("uploadFeedback");
  const publishBtn = document.getElementById("publishBtn");
  const previewBox = document.getElementById("uploadPreviewBox");
  const previewVid = document.getElementById("uploadPreviewVideo");
  const durBadge = document.getElementById("uploadDurationBadge");

  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    pendingVideoFile = null;
    input.value = "";
    if (previewBox) previewBox.style.display = "none";
    feedback.style.color = "#f87171";
    feedback.innerText = `❌ वीडियो ${MAX_UPLOAD_SIZE_MB} MB से बड़ा है। कृपया छोटा वीडियो चुनें।`;
    publishBtn.disabled = true;
    return;
  }

  if (pendingVideoURL) { URL.revokeObjectURL(pendingVideoURL); pendingVideoURL = null; }
  const objectUrl = URL.createObjectURL(file);
  pendingVideoURL = objectUrl;
  pendingVideoFile = file;
  document.getElementById("selectedFileName").innerText = file.name;

  if (previewBox && previewVid) {
    previewBox.style.display = "flex"; previewVid.src = objectUrl; previewVid.muted = false; previewVid.load();
    previewVid.onloadedmetadata = () => {
      const rawDur = previewVid.duration || 0;
      if (durBadge) durBadge.textContent = formatVideoTime(Math.min(rawDur, MAX_VIDEO_DURATION_SEC));
      feedback.style.color = rawDur > MAX_VIDEO_DURATION_SEC ? "#facc15" : "#4ade80";
      feedback.innerText = rawDur > MAX_VIDEO_DURATION_SEC ? "⏱️ वीडियो 60s से लंबा है — प्लेबैक व अपलोड 60 सेकंड पर सेट होगा।" : "✅ वीडियो तैयार है (480p / 720p / 1080p • 50 MB तक सपोर्टेड)।";
      publishBtn.disabled = false;
    };
    previewVid.ontimeupdate = () => { if (previewVid.currentTime >= MAX_VIDEO_DURATION_SEC) { previewVid.pause(); previewVid.currentTime = 0; } };
  }
  publishBtn.disabled = false;
}

async function publishVideoToFeed() {
  if (!pendingVideoFile) return;
  stopRoyaltyFreeAudio();
  const caption = document.getElementById("videoCaptionInput").value.trim() || "2friend Reel #2friend";
  const trackSelect = document.getElementById("royaltyFreeTrackSelect");
  const selectedTrack = trackSelect ? trackSelect.value : "none";
  const feedback = document.getElementById("uploadFeedback");
  const publishBtn = document.getElementById("publishBtn");

  publishBtn.disabled = true;
  feedback.style.color = "#4ade80";
  feedback.innerText = "⏳ Cloudflare R2 पर वीडियो अपलोड हो रहा है...";

  const publicAuthor = resolvePublicDisplayName(loggedInUser);
  const previewEl = document.getElementById("uploadPreviewVideo");
  const measuredDuration = (previewEl && isFinite(previewEl.duration) && previewEl.duration > 0) ? Math.min(Math.round(previewEl.duration), MAX_VIDEO_DURATION_SEC) : MAX_VIDEO_DURATION_SEC;

  let finalVideoSrc = pendingVideoURL;
  let uploadedReelId = "";
  try {
    const uploadRes = await uploadVideo(pendingVideoFile, { caption, duration_sec: measuredDuration, resolution: "auto", audioTrack: selectedTrack, audioMode: selectedUploadAudioMixMode });
    const serverUrl = resolvePlayableVideoUrl(uploadRes.url || uploadRes.videoUrl || uploadRes.r2Url || "");
    if (serverUrl) finalVideoSrc = serverUrl;
    uploadedReelId = String(uploadRes.id || uploadRes.reelId || uploadRes.videoId || "");
    if (uploadedReelId) loadedRemoteReelIds.add(uploadedReelId);
    invalidateServerFeedCache();
    feedback.innerText = "✅ Cloudflare R2 और D1 में सेव हो गया!";
  } catch (err) {
    feedback.style.color = "#facc15";
    const uploadReason = String(err && err.message ? err.message : "अज्ञात त्रुटि").slice(0, 180);
    feedback.innerText = `⚠️ वीडियो क्लाउड पर अपलोड नहीं हुआ। यह केवल इस डिवाइस में सेव है। कारण: ${uploadReason}`;
  }

  await saveVideoToLocalDB(pendingVideoFile, caption, publicAuthor, selectedTrack, selectedUploadAudioMixMode);
  appendVideoSlideToFeed(finalVideoSrc, caption, publicAuthor, true, { reelId: uploadedReelId || ("local-" + Date.now()), audioTrack: selectedTrack, audioMode: selectedUploadAudioMixMode });
  renderProfileScreenForUser(viewingProfileUser || loggedInUser);

  pendingVideoFile = null; pendingVideoURL = null;
  document.getElementById("videoCaptionInput").value = "";
  document.getElementById("selectedFileName").innerText = "मोबाइल से वीडियो चुनें";
  const previewBox = document.getElementById("uploadPreviewBox");
  const previewVid = document.getElementById("uploadPreviewVideo");
  if (previewVid) { previewVid.pause(); previewVid.removeAttribute("src"); }
  if (previewBox) previewBox.style.display = "none";
  if (trackSelect) { trackSelect.value = "none"; onRoyaltyFreeTrackChange(); }

  navigateTab("home", document.querySelectorAll(".nav-tab")[0]);
  const feed = document.getElementById("reelsFeedContainer");
  if (feed) feed.scrollTop = 0;
  syncFeedPlaybackOnScroll();
}

function appendVideoSlideToFeed(videoSrc, caption, author, prepend = false, options = {}) {
  const feed = document.getElementById("reelsFeedContainer");
  document.getElementById("reelsFeedEmptyState")?.remove();
  videoCounter++;
  const vidId = "vid-" + videoCounter;
  const ctrlId = "ctrl-" + videoCounter;
  const spkId = "spk-" + videoCounter;
  const reelId = options.reelId || ("reel-" + videoCounter);
  const initialLikes = Number(options.likes || 0);
  const initialComments = Number(options.comments || 0);
  const persistedLike = getPersistedLikeState(reelId, loggedInUser);
  const effectiveLiked = persistedLike ? Boolean(persistedLike.liked) : false;
  const effectiveLikes = persistedLike ? Number(persistedLike.count || 0) : initialLikes;
  const effectiveComments = Math.max(initialComments, getLocalReelComments(reelId).length);
  const publicAuthor = resolvePublicDisplayName(author || loggedInUser);
  const audioTrack = options.audioTrack || "none";
  const audioMode = options.audioMode || "both";
  const playableSrc = resolvePlayableVideoUrl(videoSrc);

  const slide = document.createElement("div");
  slide.className = isFeedFullscreenMode ? "reel-slide tf-slide-fullscreen" : "reel-slide";
  slide.dataset.reelId = reelId; slide.dataset.author = publicAuthor; slide.dataset.audioTrack = audioTrack; slide.dataset.audioMode = audioMode;

  const video = document.createElement("video");
  video.id = vidId; video.playsInline = true; video.setAttribute("webkit-playsinline", ""); video.setAttribute("playsinline", "");
  video.loop = true; video.muted = false; video.preload = prepend ? "auto" : "metadata";
  video.setAttribute("controlsList", "nodownload"); video.disablePictureInPicture = true;
  video.dataset.videoSrc = playableSrc; video.src = playableSrc;
  video.addEventListener("click", (e) => handleSingleTapFullscreen(e, vidId, ctrlId, spkId));

  const overlay = document.createElement("div"); overlay.className = "center-controls-overlay"; overlay.id = ctrlId; overlay.style.display = "none";
  const spkBtn = document.createElement("button"); spkBtn.className = "center-speaker-btn"; spkBtn.id = spkId; spkBtn.innerText = "🔊";
  spkBtn.onclick = (e) => { e.stopPropagation(); toggleMuteOnly(vidId, spkId); };
  const playBtn = document.createElement("button"); playBtn.className = "center-play-btn"; playBtn.innerText = "▶";
  playBtn.onclick = (e) => { e.stopPropagation(); togglePlayPauseOnly(vidId, ctrlId, spkId); };
  overlay.appendChild(spkBtn); overlay.appendChild(playBtn);

  const info = document.createElement("div"); info.className = "reel-bottom-info";
  const userDiv = document.createElement("div"); userDiv.className = "reel-user";
  userDiv.appendChild(makeReelAvatar(publicAuthor));
  const authorSpan = document.createElement("span"); authorSpan.className = "reel-author-link"; authorSpan.textContent = publicAuthor;
  authorSpan.onclick = (e) => { e.stopPropagation(); openPublicUserProfile(publicAuthor); };
  const followBtn = document.createElement("button");
  followBtn.className = "follow-chip";
  if (publicAuthor === resolvePublicDisplayName(loggedInUser)) {
    followBtn.style.display = "none";
  } else {
    applyFollowButtonUI(followBtn, isFollowingUser(publicAuthor));
    followBtn.onclick = (e) => { e.stopPropagation(); toggleFollow(followBtn, publicAuthor); };
  }
  userDiv.appendChild(authorSpan); userDiv.appendChild(followBtn);

  const descDiv = document.createElement("div"); descDiv.className = "reel-desc"; descDiv.textContent = caption;
  info.appendChild(userDiv); info.appendChild(descDiv);
  if (audioTrack && audioTrack !== "none" && ROYALTY_FREE_CATALOG[audioTrack]) {
    const musicDiv = document.createElement("div"); musicDiv.className = "reel-music"; musicDiv.textContent = ROYALTY_FREE_CATALOG[audioTrack].label; info.appendChild(musicDiv);
  }

  const actions = document.createElement("div"); actions.className = "reel-side-actions";
  const makeSide = (btnText, countText, onClick, extraClass = "", id = "", fontSize = "") => {
    const wrap = document.createElement("div"); wrap.className = "side-btn-wrap";
    const btn = document.createElement("button"); btn.className = `side-btn ${extraClass}`; if (id) btn.id = id; if (fontSize) btn.style.fontSize = fontSize; btn.innerText = btnText; btn.onclick = onClick;
    wrap.appendChild(btn);
    if (countText !== null) { const cnt = document.createElement("span"); cnt.className = "side-count"; cnt.textContent = String(countText); wrap.appendChild(cnt); return { wrap, btn, cnt }; }
    return { wrap, btn };
  };

  const likeObj = makeSide("♥", effectiveLikes, null, effectiveLiked ? "liked" : "");
  likeObj.btn.onclick = (e) => { e.stopPropagation(); toggleLike(likeObj.btn, likeObj.cnt, reelId); };
  const cmtObj = makeSide("💬", effectiveComments, null);
  cmtObj.btn.onclick = (e) => { e.stopPropagation(); openComments(cmtObj.cnt, reelId); };
  const bmObj = makeSide("🔖", null, (e) => { e.stopPropagation(); toggleBookmark(bmObj.btn, reelId); }, bookmarkedVideosMap.has(String(reelId)) ? "bookmarked" : "", "bm-btn-" + reelId);
  const shrObj = makeSide("↗", null, (e) => { e.stopPropagation(); shareReel(reelId, vidId); });
  const moreObj = makeSide("⋯", null, (e) => { e.stopPropagation(); openReelOptionsMenu(reelId, publicAuthor, vidId); }, "", "", "20px");
  actions.appendChild(likeObj.wrap); actions.appendChild(cmtObj.wrap); actions.appendChild(bmObj.wrap); actions.appendChild(shrObj.wrap); actions.appendChild(moreObj.wrap);

  const timelineWrap = document.createElement("div"); timelineWrap.className = "reel-timeline-wrap"; timelineWrap.onclick = (e) => e.stopPropagation();
  const timeRow = document.createElement("div"); timeRow.className = "reel-time-row";
  const curTimeSpan = document.createElement("span"); curTimeSpan.id = "time-cur-" + vidId; curTimeSpan.textContent = "00:00";
  const durTimeSpan = document.createElement("span"); durTimeSpan.id = "time-dur-" + vidId; durTimeSpan.textContent = "00:00";
  timeRow.appendChild(curTimeSpan); timeRow.appendChild(durTimeSpan);

  const seekBar = document.createElement("div"); seekBar.className = "reel-seek-bar"; seekBar.id = "seek-bar-" + vidId;
  seekBar.onclick = (e) => seekVideoFromBar(e, vidId); seekBar.ontouchstart = (e) => seekVideoFromBar(e, vidId); seekBar.ontouchmove = (e) => seekVideoFromBar(e, vidId);
  const seekTrack = document.createElement("div"); seekTrack.className = "reel-seek-track";
  const seekFill = document.createElement("div"); seekFill.className = "reel-seek-fill"; seekFill.id = "seek-fill-" + vidId;
  const seekThumb = document.createElement("div"); seekThumb.className = "reel-seek-thumb";
  seekFill.appendChild(seekThumb); seekTrack.appendChild(seekFill); seekBar.appendChild(seekTrack);
  timelineWrap.appendChild(timeRow); timelineWrap.appendChild(seekBar);

  if (isFounderAccount(loggedInUser)) {
    const founderDelBtn = document.createElement("button");
    founderDelBtn.type = "button";
    founderDelBtn.className = "founder-video-del-btn";
    founderDelBtn.title = "Founder Delete (इस वीडियो को हटाएँ)";
    founderDelBtn.textContent = "🗑️";
    founderDelBtn.style.cssText = "position:absolute;top:14px;right:14px;z-index:25;width:36px;height:36px;border-radius:50%;border:1px solid rgba(255,80,80,0.65);background:rgba(120,0,0,0.85);color:#fff;font-size:16px;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.5);";
    founderDelBtn.onclick = (e) => {
      e.stopPropagation();
      openFounderDeleteForVideo(reelId, publicAuthor);
    };
    slide.appendChild(founderDelBtn);
  }

  slide.appendChild(video); slide.appendChild(overlay); slide.appendChild(info); slide.appendChild(actions); slide.appendChild(timelineWrap);
  if (prepend && feed.firstChild) feed.insertBefore(slide, feed.firstChild); else feed.appendChild(slide);

  bindVideoTimelineControls(video);
  applyFourDayAdVisibility();
  enforceMaxTwoVideoPreload();
}

function pauseAndMuteOtherVideos(activeVideoId) {
  pauseAllVideosAndMute(activeVideoId);
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(slide => {
    const v = slide.querySelector("video");
    const ctrl = slide.querySelector(".center-controls-overlay");
    if (v && v.id !== activeVideoId && ctrl) ctrl.style.display = "flex";
  });
}

function toggleMuteOnly(videoId, spkId) {
  const video = document.getElementById(videoId);
  const spk = document.getElementById(spkId);
  const slide = video ? video.closest(".reel-slide") : null;
  if (!video) return;
  userPrefersMuted = !video.muted;
  video.muted = userPrefersMuted;
  if (!video.muted) video.volume = 1.0;
  if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
  syncSlideOverlayAudio(slide, video);
}

let feedScrollDebounce = null;
function syncFeedPlaybackOnScroll() {
  const homeView = document.getElementById("view-home");
  if (!homeView || !homeView.classList.contains("active")) return;
  const authScreen = document.getElementById("auth-screen");
  if (authScreen && authScreen.style.display !== "none") return;
  if (document.getElementById("storyModal")?.classList.contains("open")) return;

  const feed = document.getElementById("reelsFeedContainer");
  const slides = Array.from(document.querySelectorAll("#reelsFeedContainer .reel-slide"));
  if (!feed || slides.length === 0) return;

  const feedRect = feed.getBoundingClientRect();
  const feedCenter = feedRect.top + feedRect.height / 2;
  let bestSlide = slides[0];
  let bestDist = Infinity;

  slides.forEach(slide => {
    const rect = slide.getBoundingClientRect();
    const dist = Math.abs((rect.top + rect.height / 2) - feedCenter);
    if (dist < bestDist) { bestDist = dist; bestSlide = slide; }
  });

  const activeVideo = bestSlide.querySelector("video");
  if (!activeVideo) return;
  currentActiveReelId = bestSlide.dataset.reelId || currentActiveReelId;
  enforceMaxTwoVideoPreload();
  pauseAndMuteOtherVideos(activeVideo.id);

  const activeCtrl = bestSlide.querySelector(".center-controls-overlay");
  const activeSpk = bestSlide.querySelector(".center-speaker-btn");
  if (activeVideo.dataset.videoSrc && activeVideo.getAttribute("src") !== activeVideo.dataset.videoSrc) { activeVideo.src = activeVideo.dataset.videoSrc; activeVideo.load(); }
  else if (activeVideo.readyState === 0) activeVideo.load();
  activeVideo.muted = userPrefersMuted;
  if (!activeVideo.muted) activeVideo.volume = 1.0;
  if (activeSpk) activeSpk.innerText = activeVideo.muted ? "🔇" : "🔊";

  activeVideo.play().then(() => {
    if (activeCtrl) activeCtrl.style.display = "none";
    syncSlideOverlayAudio(bestSlide, activeVideo);
  }).catch(() => {
    activeVideo.muted = true;
    if (activeSpk) activeSpk.innerText = "🔇";
    activeVideo.play().then(() => { if (activeCtrl) activeCtrl.style.display = "none"; }).catch(() => { if (activeCtrl) activeCtrl.style.display = "flex"; });
  });
}

document.getElementById("reelsFeedContainer").addEventListener("scroll", () => {
  if (feedScrollDebounce) clearTimeout(feedScrollDebounce);
  feedScrollDebounce = setTimeout(syncFeedPlaybackOnScroll, 80);
}, { passive: true });

function toggleLike(btn, cntEl, reelId) {
  const liked = !btn.classList.contains("liked");
  btn.classList.toggle("liked", liked);
  const updated = Math.max(0, liked ? (parseInt(cntEl.innerText, 10) || 0) + 1 : (parseInt(cntEl.innerText, 10) || 0) - 1);
  cntEl.innerText = String(updated);
  savePersistedLikeState(reelId, loggedInUser, liked, updated);
  syncLikeToServer(reelId, liked, updated);
}

async function toggleFollow(btn, author) {
  const target = resolvePublicDisplayName(author || "");
  const me = resolvePublicDisplayName(loggedInUser || "User");
  if (!target || target === me) return;

  const set = getFollowingSet(me);
  const prevFollowing = set.has(target);
  const nextFollowing = !prevFollowing;

  if (nextFollowing) set.add(target);
  else set.delete(target);

  saveFollowingSet(set, me);
  syncAllFollowButtonsForAuthor(target, nextFollowing);

  const res = await syncFollowToServer(target, nextFollowing);
  if (res && res.unauthorized) {
    showAppToast(nextFollowing ? "Following ✓" : "Unfollowed");
    return;
  }
  if (res && res.ok && res.data && typeof res.data.followers_count === "number") {
    syncAllFollowButtonsForAuthor(target, nextFollowing, res.data.followers_count);
    return;
  }
  if (res && !res.ok && res.status !== 0) {
    if (prevFollowing) set.add(target);
    else set.delete(target);
    saveFollowingSet(set, me);
    syncAllFollowButtonsForAuthor(target, prevFollowing);
    showAppToast("Follow अपडेट नहीं हो सका।");
  }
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
  list.innerHTML = localComments.length > 0 ? "" : `<div style="color:#9ca3af;">अभी कोई कमेंट नहीं है। पहले कमेंट करें!</div>`;
  if (localComments.length > 0) renderCommentsList(localComments);
  const comments = await fetchReelComments(currentActiveReelId);
  if (comments.length > 0) renderCommentsList(comments);
}

function renderCommentsList(comments) {
  const list = document.getElementById("commentsList");
  if (!list) return;
  list.innerHTML = "";
  comments.forEach(c => {
    const div = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `${resolvePublicDisplayName(c.author || "User")}: `;
    div.appendChild(strong); div.appendChild(document.createTextNode(c.text || ""));
    list.appendChild(div);
  });
}

function closeComments(fromPopState = false) {
  const sheet = document.getElementById("commentSheet");
  if (!sheet || !sheet.classList.contains("open")) return;
  sheet.classList.remove("open");
  if (!fromPopState && window.history.state && window.history.state.twofriendModal === "comments") {
    try { window.history.back(); } catch (e) {}
  }
}

let _tfHandlingBack = false;
window.addEventListener("popstate", () => {
  if (_tfHandlingBack) return;
  _tfHandlingBack = true;
  try {
    if (document.getElementById("commentSheet")?.classList.contains("open")) { closeComments(true); return; }
    if (document.getElementById("storyModal")?.classList.contains("open")) { closeStory(); return; }
    if (document.getElementById("storyCreatorModal")?.classList.contains("open")) { closeStoryCreator(); return; }
    if (document.getElementById("view-chat")?.classList.contains("active") && document.getElementById("igChatDetailView")?.style.display === "flex") {
      closeIgChatThread();
      try { window.history.pushState({ twofriendTab: "chat" }, ""); } catch (e) {}
      return;
    }
    if (isFeedFullscreenMode) {
      exitFeedFullscreen();
      try { window.history.pushState({ twofriendTab: openedVideoFromSearch ? "search_video" : "home" }, ""); } catch (e) {}
      return;
    }
    if (openedVideoFromSearch) {
      openedVideoFromSearch = false;
      navigateTab("search", document.querySelectorAll(".nav-tab")[1], false, true);
      try { window.history.pushState({ twofriendTab: "search" }, ""); } catch (e) {}
      return;
    }
    const activeTabEl = document.querySelector(".screen-view.active");
    if (activeTabEl && activeTabEl.id !== "view-home") {
      if (lastVisitedTab === "profile" && activeTabEl.id === "view-create") {
        lastVisitedTab = "home";
        navigateTab("profile", document.querySelectorAll(".nav-tab")[5], false, true);
        try { window.history.pushState({ twofriendTab: "profile" }, ""); } catch (e) {}
        return;
      }
      navigateTab("home", document.querySelectorAll(".nav-tab")[0], false, true);
      try { window.history.pushState({ twofriendTab: "home" }, ""); } catch (e) {}
      return;
    }
    try { window.history.pushState({ twofriendTab: "home" }, ""); } catch (e) {}
  } finally { _tfHandlingBack = false; }
});

async function postComment() {
  const inp = document.getElementById("commentInput");
  const text = inp.value.trim();
  if (!text) return;
  const list = document.getElementById("commentsList");
  const div = document.createElement("div");
  const strong = document.createElement("strong"); strong.textContent = `${loggedInUser}: `;
  div.appendChild(strong); div.appendChild(document.createTextNode(text));
  list.appendChild(div); list.scrollTop = list.scrollHeight; inp.value = "";
  if (currentCommentCountEl) currentCommentCountEl.innerText = String((parseInt(currentCommentCountEl.innerText, 10) || 0) + 1);
  saveLocalReelComment(currentActiveReelId, loggedInUser, text);
  try { await saveReelComment(currentActiveReelId, loggedInUser, text); } catch (err) {}
}

let activeChatPartner = FOUNDER_DISPLAY_NAME;
let igInboxFilterMode = "primary";
const chatMessagesByPartner = new Map();

function loadSavedChatMessages() {
  const saved = read2FriendStorage(CHAT_PERSIST_KEY, {});
  if (!saved || typeof saved !== "object") return;
  Object.entries(saved).forEach(([partner, msgs]) => {
    if (!Array.isArray(msgs)) return;
    const cleanPartner = resolvePublicDisplayName(partner);
    const merged = [...(chatMessagesByPartner.get(cleanPartner) || [])];
    msgs.forEach(m => {
      if (m && m.text && !merged.some(x => x.text === m.text && Boolean(x.isSent) === Boolean(m.isSent))) {
        merged.push({ text: String(m.text), isSent: Boolean(m.isSent), ts: Number(m.ts || Date.now()) });
      }
    });
    chatMessagesByPartner.set(cleanPartner, merged);
  });
}

function persistSavedChatMessages() {
  const out = {};
  chatMessagesByPartner.forEach((msgs, partner) => { out[partner] = (msgs || []).slice(-100); });
  write2FriendStorage(CHAT_PERSIST_KEY, out);
}

function clearIgInboxSearch() {
  const inp = document.getElementById("igInboxSearchInput");
  if (inp) inp.value = "";
  renderIgChatInbox();
}

function setIgInboxFilter(mode) {
  igInboxFilterMode = mode === "all" ? "all" : "primary";
  document.getElementById("igFilterPrimaryBtn")?.classList.toggle("active", igInboxFilterMode === "primary");
  document.getElementById("igFilterAllUsersBtn")?.classList.toggle("active", igInboxFilterMode === "all");
  renderIgChatInbox();
}

function getUserNoteText(userName) {
  try { return localStorage.getItem("2friend_note_" + resolvePublicDisplayName(userName)) || ""; } catch (e) { return ""; }
}

function saveUserNoteText(userName, noteText) {
  try {
    const key = "2friend_note_" + resolvePublicDisplayName(userName);
    if (noteText) localStorage.setItem(key, noteText); else localStorage.removeItem(key);
  } catch (e) {}
}

function renderIgChatInbox() {
  const selfAvatar = document.getElementById("igInboxSelfAvatar");
  const selfName = document.getElementById("igInboxSelfName");
  if (selfName) selfName.textContent = resolvePublicDisplayName(loggedInUser);
  if (selfAvatar) renderProfileAvatarContent(selfAvatar, loggedInUser);

  const qInput = document.getElementById("igInboxSearchInput");
  const clearBtn = document.getElementById("igInboxSearchClearBtn");
  const query = (qInput ? qInput.value : "").trim().toLowerCase();
  if (clearBtn) clearBtn.style.display = query ? "inline-flex" : "none";

  const stripEl = document.getElementById("igOnlineUsersStrip");
  if (stripEl) {
    stripEl.innerHTML = "";
    const selfNote = getUserNoteText(loggedInUser) || "Note...";
    const selfNode = document.createElement("div"); selfNode.className = "ig-online-node";
    selfNode.onclick = () => {
      const nextNote = prompt("अपना छोटा Note लिखें (जैसे Busy / Reels / Online):", getUserNoteText(loggedInUser) || "");
      if (nextNote !== null) { saveUserNoteText(loggedInUser, nextNote.trim().slice(0, 40)); renderIgChatInbox(); }
    };
    const bubble = document.createElement("div"); bubble.className = "ig-note-bubble"; bubble.textContent = selfNote;
    const wrap = document.createElement("div"); wrap.className = "ig-circle-avatar-wrap"; renderProfileAvatarContent(wrap, loggedInUser);
    const dot = document.createElement("span"); dot.className = "ig-green-dot"; wrap.appendChild(dot);
    const lbl = document.createElement("div"); lbl.className = "ig-online-label"; lbl.textContent = "Your note";
    selfNode.appendChild(bubble); selfNode.appendChild(wrap); selfNode.appendChild(lbl); stripEl.appendChild(selfNode);

    let onlineNames = [];
    try {
      const map = JSON.parse(localStorage.getItem(PRESENCE_STORAGE_KEY) || "{}");
      const now = Date.now();
      onlineNames = Object.values(map).filter(u => u && (now - (u.lastSeen || 0)) <= ONLINE_WINDOW_MS).map(u => resolvePublicDisplayName(u.name)).filter(n => n && n !== resolvePublicDisplayName(loggedInUser));
    } catch (e) {}

    const known = getAllKnownProfiles().map(p => p.name).filter(n => n !== resolvePublicDisplayName(loggedInUser));
    Array.from(new Set([...onlineNames, ...known])).slice(0, 12).forEach(uName => {
      const node = document.createElement("div"); node.className = "ig-online-node"; node.onclick = () => openIgChatThread(uName);
      const uNote = getUserNoteText(uName);
      if (uNote) { const nb = document.createElement("div"); nb.className = "ig-note-bubble"; nb.textContent = uNote; node.appendChild(nb); }
      const cWrap = document.createElement("div"); cWrap.className = "ig-circle-avatar-wrap"; renderProfileAvatarContent(cWrap, uName);
      const gDot = document.createElement("span"); gDot.className = "ig-green-dot"; cWrap.appendChild(gDot);
      const uLbl = document.createElement("div"); uLbl.className = "ig-online-label"; uLbl.textContent = uName;
      node.appendChild(cWrap); node.appendChild(uLbl); stripEl.appendChild(node);
    });
  }

  const listEl = document.getElementById("igChatThreadsList");
  if (!listEl) return;
  listEl.innerHTML = "";
  const threads = [];
  const seenPartners = new Set();

  chatMessagesByPartner.forEach((msgs, partner) => {
    const clean = resolvePublicDisplayName(partner);
    if (!clean || clean === resolvePublicDisplayName(loggedInUser) || seenPartners.has(clean)) return;
    const lastMsg = msgs && msgs.length ? msgs[msgs.length - 1] : null;
    if (!lastMsg && igInboxFilterMode === "primary") return;
    seenPartners.add(clean);
    threads.push({ name: clean, preview: lastMsg ? (lastMsg.isSent ? `You: ${lastMsg.text}` : lastMsg.text) : "Tap to message", ts: lastMsg ? Number(lastMsg.ts || 0) : 0 });
  });

  if (igInboxFilterMode === "all" || threads.length === 0) {
    getAllKnownProfiles().forEach(p => {
      const clean = resolvePublicDisplayName(p.name);
      if (!clean || clean === resolvePublicDisplayName(loggedInUser) || seenPartners.has(clean)) return;
      seenPartners.add(clean);
      threads.push({ name: clean, preview: isFounderAccount(clean) ? "Official Founder • 2friend" : "Send a message", ts: 0 });
    });
  }

  threads.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const filtered = query ? threads.filter(t => t.name.toLowerCase().includes(query) || t.preview.toLowerCase().includes(query)) : threads;

  if (filtered.length === 0) {
    listEl.innerHTML = `<div style="padding:28px 16px; text-align:center; color:#888; font-size:13px;">अभी कोई चैट नहीं है। ऊपर किसी भी यूज़र पर टैप करके मैसेज भेजें।</div>`;
    return;
  }

  filtered.forEach(t => {
    const row = document.createElement("div"); row.className = "ig-thread-row"; row.onclick = () => openIgChatThread(t.name);
    const av = document.createElement("div"); av.className = "ig-thread-avatar"; renderProfileAvatarContent(av, t.name);
    const info = document.createElement("div"); info.className = "ig-thread-info";
    info.innerHTML = `<div class="ig-thread-name">${t.name}</div><div class="ig-thread-preview">${t.preview}</div>`;
    const meta = document.createElement("div"); meta.className = "ig-thread-meta"; meta.textContent = "›";
    row.appendChild(av); row.appendChild(info); row.appendChild(meta); listEl.appendChild(row);
  });
}

function openIgChatThread(partnerName) {
  activeChatPartner = resolvePublicDisplayName(partnerName || FOUNDER_DISPLAY_NAME);
  document.getElementById("igChatInboxView").style.display = "none";
  document.getElementById("igChatDetailView").style.display = "flex";
  document.getElementById("igActivePartnerName").textContent = activeChatPartner;
  renderProfileAvatarContent(document.getElementById("igActivePartnerAvatar"), activeChatPartner);
  renderChatHistoryForPartner(activeChatPartner);
  loadChatFromServer();
}

function closeIgChatThread() {
  document.getElementById("igChatDetailView").style.display = "none";
  document.getElementById("igChatInboxView").style.display = "flex";
  renderIgChatInbox();
}

function renderChatHistoryForPartner(partnerName) {
  const box = document.getElementById("chatHistory");
  if (!box) return;
  box.innerHTML = "";
  (chatMessagesByPartner.get(resolvePublicDisplayName(partnerName)) || []).forEach(m => {
    const div = document.createElement("div");
    div.className = `msg-bubble ${m.isSent ? "msg-sent" : "msg-received"}`;
    div.textContent = m.text;
    box.appendChild(div);
  });
  box.scrollTop = box.scrollHeight;
}

function appendChatBubbleForPartner(partnerName, text, isSent, shouldPersist = true) {
  const cleanPartner = resolvePublicDisplayName(partnerName || FOUNDER_DISPLAY_NAME);
  const existing = chatMessagesByPartner.get(cleanPartner) || [];
  if (!existing.some(m => m.text === text && Boolean(m.isSent) === Boolean(isSent))) {
    existing.push({ text: String(text), isSent: Boolean(isSent), ts: Date.now() });
    chatMessagesByPartner.set(cleanPartner, existing);
    if (shouldPersist) persistSavedChatMessages();
  }
  if (cleanPartner === activeChatPartner && document.getElementById("igChatDetailView")?.style.display === "flex") renderChatHistoryForPartner(cleanPartner);
  if (document.getElementById("view-chat")?.classList.contains("active")) renderIgChatInbox();
}

async function sendChatMsg() {
  const inp = document.getElementById("chatTextInput");
  const text = inp.value.trim();
  if (!text) return;
  const partner = resolvePublicDisplayName(activeChatPartner || FOUNDER_DISPLAY_NAME);
  appendChatBubbleForPartner(partner, text, true, true);
  inp.value = "";
  try { await sendChatMessage(loggedInUser, partner, text); } catch (err) {}
}

async function loadChatFromServer() {
  const partner = resolvePublicDisplayName(activeChatPartner || FOUNDER_DISPLAY_NAME);
  try {
    const messages = await fetchChatMessages(loggedInUser, partner);
    if (!Array.isArray(messages) || messages.length === 0) return;
    let added = false;
    messages.forEach(m => {
      const text = m.text || m.message || "";
      if (!text) return;
      const sender = resolvePublicDisplayName(m.sender || "");
      const isSent = sender === loggedInUser;
      const key = `${sender}::${text}`;
      if (renderedChatKeys.has(key)) return;
      renderedChatKeys.add(key);
      const existing = chatMessagesByPartner.get(partner) || [];
      if (!existing.some(x => x.text === text && Boolean(x.isSent) === isSent)) {
        existing.push({ text, isSent, ts: Number(m.created_at || m.timestamp || Date.now()) });
        chatMessagesByPartner.set(partner, existing);
        added = true;
      }
    });
    if (added) { persistSavedChatMessages(); renderChatHistoryForPartner(partner); }
  } catch (err) {}
}

let notificationsData = [];

function renderNotificationsList() {
  const container = document.getElementById("notificationsList");
  const badge = document.getElementById("notifCountBadge");
  if (!container) return;
  const unreadCount = notificationsData.filter(n => !n.read).length;
  if (badge) { badge.innerText = String(unreadCount); badge.style.display = unreadCount > 0 ? "block" : "none"; }
  container.innerHTML = `<div class="notif-section-title">New</div>`;
  if (notificationsData.length === 0) {
    container.innerHTML += `<div style="padding:24px 16px; text-align:center; color:#888; font-size:12.5px;">अभी कोई नया नोटिफिकेशन नहीं है।</div>`;
    return;
  }
  notificationsData.forEach(item => {
    const row = document.createElement("div");
    row.className = `notif-item ${item.read ? "read" : ""}`;
    row.onclick = () => { item.read = true; renderNotificationsList(); };
    row.innerHTML = `<div class="notif-avatar-wrap"><div class="notif-avatar">${item.avatar || "2F"}</div><div class="notif-mini-badge">${item.badge || "🔔"}</div></div><div class="notif-content"><div class="notif-text">${item.text}</div><div class="notif-time">${item.time || "अभी"}</div></div>`;
    container.appendChild(row);
  });
}

async function checkAndSyncPushStatus(OneSignal) {
  try {
    const isEnabled = Boolean(OneSignal.Notifications.permission);
    const label = document.getElementById("profileNotifBtnLabel");
    const btn = document.getElementById("profileNotifToggleBtn");
    if (label) label.innerText = isEnabled ? "Notifications On" : "Notifications";
    if (btn) btn.classList.toggle("enabled", isEnabled);
    if (isEnabled && OneSignal.User?.PushSubscription?.id) {
      safeWorkerFetch("/api/save-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user: loggedInUser,
          subscriptionId: OneSignal.User.PushSubscription.id,
          playerId: OneSignal.User.PushSubscription.id,
          platform: "web-push"
        })
      }).catch(() => {});
    }
  } catch (err) {}
}

async function triggerEnableNotificationsFromProfile() {
  if (isFounderAccount(loggedInUser)) {
    const msg = prompt("सभी 2friend यूज़र्स को भेजने के लिए नोटिफिकेशन मैसेज लिखें:");
    if (msg === null) return;
    const cleanMsg = msg.trim();
    if (!cleanMsg) {
      showAppToast("कृपया कोई मैसेज लिखें।");
      return;
    }
    const res = await safeWorkerFetch("/api/notifications/broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "2friend", message: cleanMsg })
    });
    if (res.ok) {
      showAppToast("📢 नोटिफिकेशन सभी यूज़र्स को भेज दिया गया है!");
    } else {
      const errDetail = (res.data && res.data.error) ? res.data.error : `Status: ${res.status}`;
      showAppToast(`⚠️ नोटिफिकेशन फेल (${errDetail})`);
    }
    return;
  }

  pushPromptRequested = true;
  if (!window.OneSignalDeferred) return;
  window.OneSignalDeferred.push(async function(OneSignal) {
    try {
      if (OneSignal.Notifications.permission) { await checkAndSyncPushStatus(OneSignal); return; }
      if (OneSignal.Slidedown?.promptPush) await OneSignal.Slidedown.promptPush();
      else await OneSignal.Notifications.requestPermission();
      await checkAndSyncPushStatus(OneSignal);
    } catch (err) {}
  });
}

const translations = {
  hi: {
    loginSub: "एक बार नाम और पासवर्ड बनाएं, अगली बार अपने-आप खुलेगा", signInTab: "लॉगिन (Sign In)", signUpTab: "नया अकाउंट (Sign Up)",
    userPlaceholder: "अपना नाम दर्ज करें (जैसे Verender Rawat)", passPlaceholder: "पासवर्ड बनाएं (कम से कम 4 अक्षर)", loginBtn: "अकाउंट बनाएं और शुरू करें",
    yourStory: "Your story", uploadTitle: "नया वीडियो अपलोड करें", maxDuration: "अधिकतम समय:", maxDurationVal: "1 मिनट (60 सेकंड) — लंबा वीडियो अपने-आप 60s पर सेट होगा",
    qualityRule: "क्वालिटी सपोर्ट:", qualityRuleVal: "480p / 720p / 1080p (हर मोबाइल वीडियो चलेगा)", pickVideo: "मोबाइल से वीडियो चुनें",
    videoHint: "कोई भी क्वालिटी या फ़ॉर्मेट • अधिकतम 50 MB • 1 मिनट से लंबा वीडियो 60 सेकंड में चलेगा", captionPlaceholder: "वीडियो का कैप्शन लिखें (#hashtags)...",
    publishBtn: "Cloudflare R2 पर सेव करें", chatSafetyBtn: "🛡️ Report / Block", chatPlaceholder: "यहाँ संदेश टाइप करें...", sendBtn: "भेजें",
    notifTitle: "Notifications", enableNotifBtn: "🔔 Enable Push", notifNew: "New", notifBtnLabel: "Notifications", bookmarksBtnLabel: "Bookmarks",
    postsLabel: "Posts", followersLabel: "Followers", langsLabel: "Languages", savedVideosTitle: "🔖 बुकमार्क किए गए वीडियो (Saved Videos)",
    noBookmarksYet: "अभी कोई वीडियो बुकमार्क नहीं किया गया है। वीडियो के दाईं तरफ 🔖 दबाएं।", accountSafetyTitle: "🔐 अकाउंट सेटिंग्स और सुरक्षा:",
    logoutBtn: "लॉगआउट (Log Out)", deleteAccountBtn: "Delete Account", storyModalTitle: "नई स्टोरी डालें (24 घंटे के लिए)",
    storyPickVideo: "स्टोरी के लिए फोटो या वीडियो चुनें", storyHint: "फोटो या अधिकतम 60 सेकंड का वीडियो • 50 MB तक • 24 घंटे बाद स्वतः हट जाएगी",
    storyMsgPlaceholder: "या स्टोरी का संदेश लिखें...", storyShareBtn: "स्टोरी शेयर करें", commentsTitle: "Comments (क्लाउड डेटाबेस सिंक)",
    commentPlaceholder: "कमेंट लिखें...", postBtn: "Post"
  },
  en: {
    loginSub: "Create your name & password once; opens automatically next time", signInTab: "Sign In", signUpTab: "Sign Up",
    userPlaceholder: "Enter your name (e.g. Verender Rawat)", passPlaceholder: "Create password (min 4 chars)", loginBtn: "Create Account & Start",
    yourStory: "Your story", uploadTitle: "Upload New Video", maxDuration: "Max Duration:", maxDurationVal: "1 minute (60s) — longer videos cap at 60s",
    qualityRule: "Quality Support:", qualityRuleVal: "480p / 720p / 1080p (all mobile videos)", pickVideo: "Pick video from mobile",
    videoHint: "Any quality or format • Max 50 MB • >1 min caps at 60s", captionPlaceholder: "Write video caption (#hashtags)...",
    publishBtn: "Save to Cloudflare R2", chatSafetyBtn: "🛡️ Report / Block", chatPlaceholder: "Type a message here...", sendBtn: "Send",
    notifTitle: "Notifications", enableNotifBtn: "🔔 Enable Push", notifNew: "New", notifBtnLabel: "Notifications", bookmarksBtnLabel: "Bookmarks",
    postsLabel: "Posts", followersLabel: "Followers", langsLabel: "Languages", savedVideosTitle: "🔖 Bookmarked Videos",
    noBookmarksYet: "No bookmarked videos yet. Tap 🔖 on any video.", accountSafetyTitle: "🔐 Account Settings & Safety:",
    logoutBtn: "Log Out", deleteAccountBtn: "Delete Account", storyModalTitle: "Add New Story (24h)",
    storyPickVideo: "Pick photo or video for story", storyHint: "Photo or up to 60s video • Max 50 MB • Auto-deletes in 24h",
    storyMsgPlaceholder: "Or write a story message...", storyShareBtn: "Share Story", commentsTitle: "Comments (Cloud Sync)",
    commentPlaceholder: "Write a comment...", postBtn: "Post"
  }
};

function applyLanguage() {
  const lang = document.getElementById("languageSelect").value;
  document.documentElement.dir = (lang === "ar-AE" || lang === "ur") ? "rtl" : "ltr";
  const dict = translations[lang] || (lang.startsWith("en") ? translations.en : translations.hi);
  document.querySelectorAll("[data-key]").forEach(el => { const k = el.getAttribute("data-key"); if (dict[k]) el.textContent = dict[k]; });
  document.querySelectorAll("[data-key-placeholder]").forEach(el => { const k = el.getAttribute("data-key-placeholder"); if (dict[k]) el.placeholder = dict[k]; });
  renderStoriesBar();
}

let lastVisitedTab = "home";

function navigateTab(tabName, btnEl, forceScrollTop = false, fromPopState = false) {
  const currentActive = document.querySelector(".screen-view.active");
  if (!fromPopState && currentActive && currentActive.id) {
    const curName = currentActive.id.replace("view-", "");
    if (curName && curName !== tabName) {
      lastVisitedTab = curName;
    }
  }
  if (!fromPopState && tabName !== "home") { try { window.history.pushState({ twofriendTab: tabName, fromTab: lastVisitedTab }, ""); } catch (e) {} }
  if (tabName !== "home") exitFeedFullscreen();
  stopRoyaltyFreeAudio();
  document.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
  if (btnEl) btnEl.classList.add("active");
  document.querySelectorAll(".screen-view").forEach(v => v.classList.remove("active"));
  document.getElementById(`view-${tabName}`)?.classList.add("active");

  if (tabName === "home") {
    const feed = document.getElementById("reelsFeedContainer");
    if (forceScrollTop && feed) {
      feed.scrollTop = 0;
      feed.querySelectorAll("video").forEach(v => { try { v.currentTime = 0; } catch (e) {} });
      invalidateServerFeedCache();
      syncFeedFromD1AndR2().then(() => { applyBlockedAndReportedFilters(); feed.scrollTop = 0; syncFeedPlaybackOnScroll(); }).catch(() => {});
    }
    renderStoriesBar(); syncFeedPlaybackOnScroll();
  } else {
    pauseAllVideosAndMute();
    if (tabName === "search") renderSearchScreen();
    else if (tabName === "chat") closeIgChatThread();
    else if (tabName === "notifications") renderNotificationsList();
    else if (tabName === "profile") { renderProfileScreenForUser(viewingProfileUser || loggedInUser); renderBookmarkedVideos(); }
  }
}

let activeReelMenuTarget = { reelId: "", author: "", videoId: "" };
let activeCreatorDashRange = "30d";

function openReelOptionsMenu(reelId, author, videoId = "") {
  const cleanId = String(reelId || "");
  const cleanAuthor = resolvePublicDisplayName(author || "");
  activeReelMenuTarget = { reelId: cleanId, author: cleanAuthor, videoId: String(videoId || "") };

  const me = resolvePublicDisplayName(loggedInUser || "User");
  const isOwner = Boolean(cleanAuthor && cleanAuthor === me);
  const isFounder = isFounderAccount(me);

  const editBtn = document.getElementById("reelOptEditBtn");
  const delBtn = document.getElementById("reelOptDeleteBtn");
  const repBtn = document.getElementById("reelOptReportBtn");
  const saveBtn = document.getElementById("reelOptSaveBtn");

  if (saveBtn) {
    saveBtn.textContent = bookmarkedVideosMap.has(cleanId)
      ? "🔖 Remove from Saved / Bookmarks"
      : "🔖 Save / Bookmark Reel";
  }
  if (editBtn) editBtn.style.display = isOwner ? "block" : "none";
  if (delBtn) delBtn.style.display = (isOwner || isFounder) ? "block" : "none";
  if (repBtn) repBtn.style.display = isOwner ? "none" : "block";

  document.getElementById("reelOptionsSheet")?.classList.add("open");
}

function closeReelOptionsMenu() {
  document.getElementById("reelOptionsSheet")?.classList.remove("open");
}

function reelOptionSave() {
  const { reelId } = activeReelMenuTarget;
  closeReelOptionsMenu();
  if (!reelId) return;
  const btn = document.getElementById("bm-btn-" + reelId);
  toggleBookmark(btn, reelId);
  showAppToast(bookmarkedVideosMap.has(String(reelId)) ? "🔖 वीडियो सेव हो गया है।" : "बुकमार्क से हटाया गया।");
}

function reelOptionEdit() {
  const { reelId } = activeReelMenuTarget;
  closeReelOptionsMenu();
  if (!reelId) return;
  const slide = document.querySelector(`#reelsFeedContainer .reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  const descEl = slide ? slide.querySelector(".reel-desc") : null;
  const currentCaption = descEl ? descEl.textContent.trim() : "";
  const updated = prompt("नया कैप्शन लिखें:", currentCaption);
  if (updated === null) return;
  const cleanCaption = updated.trim();
  if (!cleanCaption) return;
  if (descEl) descEl.textContent = cleanCaption;
  if (bookmarkedVideosMap.has(String(reelId))) {
    const item = bookmarkedVideosMap.get(String(reelId));
    item.caption = cleanCaption;
    saveBookmarkedVideos();
  }
  showAppToast("✏️ कैप्शन अपडेट हो गया है।");
}

async function deleteVideoFromEverywhere(reelId, reason = "") {
  const key = String(reelId || "");
  if (!key) throw new Error("वीडियो ID नहीं मिली।");

  if (!key.startsWith("local-")) {
    if (!(window.firebaseAuth && window.firebaseAuth.currentUser)) {
      throw new Error("डिलीट करने से पहले Google से लॉगिन करें।");
    }
    const result = await safeWorkerFetch("/api/delete-video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: key, videoId: key, reelId: key,
        reason: reason || "User deleted own video",
        requestedBy: resolvePublicDisplayName(loggedInUser || "User")
      })
    });
    if (!result.ok || !result.data || result.data.ok !== true) {
      throw new Error(result.data?.error || (result.status ? `Server error: ${result.status}` : "सर्वर से संपर्क नहीं हो पाया।"));
    }
  }

  if (key.startsWith("local-db-")) {
    const numericId = Number(key.replace("local-db-", ""));
    if (Number.isFinite(numericId)) {
      try {
        const db = await openVideoDB();
        db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).delete(numericId);
      } catch (e) {
        console.warn("Could not remove local video copy:", e);
      }
    }
  }

  const slide = document.querySelector(`#reelsFeedContainer .reel-slide[data-reel-id="${CSS.escape(key)}"]`);
  if (slide) slide.remove();
  loadedRemoteReelIds.delete(key);
  if (bookmarkedVideosMap.has(key)) {
    bookmarkedVideosMap.delete(key);
    saveBookmarkedVideos();
  }
  invalidateServerFeedCache();
  insertSixReelAdSlides();
  renderProfileScreenForUser(viewingProfileUser || loggedInUser);
  if (document.getElementById("view-search")?.classList.contains("active")) renderSearchScreen();
  syncFeedPlaybackOnScroll();
}
async function reelOptionDelete() {
  const { reelId } = activeReelMenuTarget;
  closeReelOptionsMenu();
  if (!reelId) return;
  const ok = confirm("क्या आप अपना यह वीडियो हमेशा के लिए डिलीट करना चाहते हैं? यह हर जगह से हट जाएगा।");
  if (!ok) return;
  try {
    await deleteVideoFromEverywhere(reelId, "Deleted by owner/founder via 3-dot menu");
    showAppToast("🗑️ वीडियो सर्वर से डिलीट हो गया है।");
  } catch (err) {
    showAppToast("वीडियो डिलीट नहीं हुआ: " + String(err?.message || "कृपया फिर प्रयास करें।").slice(0, 120));
  }
}

function reelOptionReport() {
  const { reelId, author } = activeReelMenuTarget;
  closeReelOptionsMenu();
  openSafetyMenu(reelId, author);
}

async function openFounderModerationDelete(reasonLabel) {
  if (!isFounderAccount(loggedInUser)) {
    showAppToast("यह सुविधा केवल 2friend founder के लिए है।");
    return;
  }
  const targetId = currentActiveReelId || "";
  if (!targetId) {
    showAppToast("पहले होम फ़ीड पर वह वीडियो चलाएं जिसे हटाना है।");
    return;
  }
  const ok = confirm(`क्या आप इस वीडियो को "${reasonLabel}" के तहत स्थायी रूप से डिलीट करना चाहते हैं?`);
  if (!ok) return;
  try {
    await deleteVideoFromEverywhere(targetId, reasonLabel);
    showAppToast(`🗑️ वीडियो (${reasonLabel}) सर्वर से डिलीट हो गया है।`);
  } catch (err) {
    showAppToast("वीडियो डिलीट नहीं हुआ: " + String(err?.message || "कृपया फिर प्रयास करें।").slice(0, 120));
  }
}

async function openFounderDeleteForVideo(reelId, author) {
  if (!isFounderAccount(loggedInUser)) {
    showAppToast("यह सुविधा केवल 2friend founder के लिए है।");
    return;
  }
  const cleanId = String(reelId || "");
  if (!cleanId) return;

  const choice = prompt(
    `यूज़र: ${author}\nइस वीडियो को डिलीट करने का कारण चुनें (1, 2, 3 या 4 लिखें):\n1 = हिंसा वाला वीडियो\n2 = धार्मिक विरुद्ध वीडियो\n3 = अश्लील कंटेंट\n4 = गलती से वीडियो डल गया है, उसे डिलीट करें`
  );
  if (choice === null) return;

  let reasonLabel = "";
  if (choice.trim() === "1") reasonLabel = "हिंसा वाला वीडियो";
  else if (choice.trim() === "2") reasonLabel = "धार्मिक विरुद्ध वीडियो";
  else if (choice.trim() === "3") reasonLabel = "अश्लील कंटेंट";
  else if (choice.trim() === "4") reasonLabel = "गलती से वीडियो डल गया है, उसे डिलीट करें";
  else {
    showAppToast("कृपया केवल 1, 2, 3 या 4 चुनें।");
    return;
  }

  const ok = confirm(`क्या आप ${author} के इस वीडियो को "${reasonLabel}" के तहत स्थायी रूप से डिलीट करना चाहते हैं?`);
  if (!ok) return;

  await deleteVideoFromEverywhere(cleanId, reasonLabel);
  showAppToast(`🗑️ वीडियो (${reasonLabel}) स्थायी रूप से डिलीट हो गया है।`);
}

function openCreatorDashboardModal() {
  renderCreatorDashboardStats();
  document.getElementById("creatorDashboardModal")?.classList.add("open");
}

function closeCreatorDashboardModal() {
  document.getElementById("creatorDashboardModal")?.classList.remove("open");
}

function setCreatorDashboardRange(range) {
  activeCreatorDashRange = range || "30d";
  document.getElementById("cdFilter30Btn")?.classList.toggle("active", activeCreatorDashRange === "30d");
  document.getElementById("cdFilter7Btn")?.classList.toggle("active", activeCreatorDashRange === "7d");
  document.getElementById("cdFilterTodayBtn")?.classList.toggle("active", activeCreatorDashRange === "today");
  renderCreatorDashboardStats();
}

function renderCreatorDashboardStats() {
  const profileOwner = resolvePublicDisplayName(viewingProfileUser || loggedInUser || "User");
  const userSlides = Array.from(document.querySelectorAll("#reelsFeedContainer .reel-slide")).filter(
    s => resolvePublicDisplayName(s.dataset.author || "") === profileOwner
  );

  let totalLikes = 0;
  let totalComments = 0;
  userSlides.forEach(s => {
    const counts = s.querySelectorAll(".side-count");
    if (counts[0]) totalLikes += parseInt(counts[0].textContent, 10) || 0;
    if (counts[1]) totalComments += parseInt(counts[1].textContent, 10) || 0;
  });

  const followers = getFollowerCountForAuthor(profileOwner);
  const viewsEl = document.getElementById("cdViewsCount");
  const likesEl = document.getElementById("cdLikesCount");
  const followsEl = document.getElementById("cdFollowsCount");
  const vidsEl = document.getElementById("cdVideosCount");
  const latestBox = document.getElementById("cdLatestPostBox");

  if (viewsEl) viewsEl.textContent = String(totalLikes + totalComments);
  if (likesEl) likesEl.textContent = String(totalLikes);
  if (followsEl) followsEl.textContent = String(followers);
  if (vidsEl) vidsEl.textContent = String(userSlides.length);

  if (latestBox) {
    if (userSlides.length === 0) {
      latestBox.innerHTML = "अभी कोई नया वीडियो उपलब्ध नहीं है।";
    } else {
      const latest = userSlides[0];
      const desc = latest.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
      const counts = latest.querySelectorAll(".side-count");
      const lCount = counts[0] ? (parseInt(counts[0].textContent, 10) || 0) : 0;
      const cCount = counts[1] ? (parseInt(counts[1].textContent, 10) || 0) : 0;
      latestBox.innerHTML = `<div style="font-weight:700; color:#fff; margin-bottom:4px;">${desc}</div><div style="font-size:11.5px; color:#9ca3af;">❤️ ${lCount} Likes &nbsp;•&nbsp; 💬 ${cCount} Comments</div>`;
    }
  }
}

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

  const savedVideos = await loadSavedVideosFromLocalDB();
  if (savedVideos && savedVideos.length > 0) {
    savedVideos.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    savedVideos.forEach((v, idx) => {
      if (v.blob) {
        appendVideoSlideToFeed(URL.createObjectURL(v.blob), v.caption || "2friend Video", v.author || loggedInUser, true, {
          reelId: "local-db-" + (v.id || idx), audioTrack: v.audioTrack || "none", audioMode: v.audioMode || "both"
        });
      }
    });
  }

  await syncFeedFromD1AndR2();
  applyBlockedAndReportedFilters();
  renderProfileScreenForUser(viewingProfileUser || loggedInUser);
  const feed = document.getElementById("reelsFeedContainer");
  if (feed) feed.scrollTop = 0;
  syncFeedPlaybackOnScroll();
  try { window.history.replaceState({ twofriendTab: "home" }, ""); window.history.pushState({ twofriendTab: "home" }, ""); } catch (e) {}
  if (isFounderAccount(loggedInUser)) syncTop6FromServer();
  setInterval(() => { if (isFounderAccount(loggedInUser)) syncTop6FromServer(); }, 30000);
})();
