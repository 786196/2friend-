// Ensure shared globals exist before any auth/profile callbacks run
if (typeof window.loggedInUser === "undefined") window.loggedInUser = "User";
if (typeof window.viewingProfileUser === "undefined") window.viewingProfileUser = null;

// ==========================================
// 2friend — core.js
// Config, Firebase Helper, Fetch Wrapper, Storage, Ads, Presence
// ==========================================

const APP_DOMAIN = "https://2friend.app";
const API_BASE = "https://still-star-01fc.sanchirawat786.workers.dev";
const FOUNDER_UIDS_CORE = ["8AKRAcHGbtax2UQDT76XWJPaDFI3"];
const FOUNDER_EMAILS_CORE = ["sanchirawat786@gmail.com"];

function isFounderAccount(nameOrUser) {
  if (!nameOrUser) return false;
  if (typeof nameOrUser === "object") {
    const uid = String(nameOrUser.uid || "").trim();
    const email = String(nameOrUser.email || "").trim().toLowerCase();
    const name = String(nameOrUser.displayName || "").trim().toLowerCase();
    return FOUNDER_UIDS_CORE.includes(uid) || FOUNDER_EMAILS_CORE.includes(email) || name === "2friend founder";
  }
  const clean = String(nameOrUser).trim().toLowerCase();
  return clean === "2friend founder" || FOUNDER_EMAILS_CORE.includes(clean);
}

if (typeof window.resolvePublicDisplayName !== "function") {
  window.resolvePublicDisplayName = function resolvePublicDisplayName(rawName, currentUser = null) {
    if (isFounderAccount(currentUser) || isFounderAccount(rawName)) {
      return "2friend founder";
    }
    const clean = String(rawName || "").trim();
    if (!clean) return "User";
    if (clean.includes("@")) return clean.split("@")[0];
    return clean;
  };
}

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

function ensureFirebaseAuthReady() {
  try {
    if (!window.firebase) return null;
    if (!window.firebase.apps || !window.firebase.apps.length) {
      window.firebase.initializeApp(FIREBASE_CONFIG);
    }
    if (!window.firebaseAuth) {
      window.firebaseAuth = window.firebase.auth();
      window.firebaseAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
    }
    return window.firebaseAuth;
  } catch (firebaseInitError) {
    console.error("2friend Firebase initialization failed:", firebaseInitError);
    window.firebaseAuth = null;
    return null;
  }
}

ensureFirebaseAuthReady();

if (!window.__twofriendFetchAuthInstalled) {
  window.__twofriendFetchAuthInstalled = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async function(input, init) {
    const requestUrl = typeof input === "string" ? input : (input && input.url) || "";
    const isPublicRead = requestUrl.includes("/api/config") || requestUrl.includes("/api/feed") || requestUrl.includes("/api/videos") || requestUrl.includes("/api/reels");
    const auth = ensureFirebaseAuthReady();
    if (!isPublicRead && requestUrl.startsWith(API_BASE) && auth && auth.currentUser) {
      try {
        const token = await auth.currentUser.getIdToken();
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
const CHAT_PERSIST_KEY = "2friend_saved_chat_messages_v1";
const LIKES_STORAGE_KEY = "2friend_persisted_likes_v1";
const FOLLOWING_STORAGE_KEY = "2friend_persisted_following_v1";
const COMMENTS_STORAGE_KEY = "2friend_persisted_comments_v1";
const FIRST_USED_AT_KEY = "2friend_first_used_at_v1";
const AD_GRACE_PERIOD_MS = 0;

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

if (typeof window.getPersistedLikeState !== "function") {
  window.getPersistedLikeState = function getPersistedLikeState(reelId, actorKey = "User") {
    try {
      const store = read2FriendStorage(LIKES_STORAGE_KEY, {});
      const rKey = String(reelId || "");
      const entry = store[rKey];
      if (!entry || typeof entry !== "object") return null;
      const aKey = String(actorKey || "User").toLowerCase();
      const users = entry.users && typeof entry.users === "object" ? entry.users : {};
      const liked = Object.prototype.hasOwnProperty.call(users, aKey)
        ? Boolean(users[aKey])
        : Boolean(entry.liked);
      const count = Number(entry.count ?? 0);
      return { liked, count: Number.isFinite(count) ? count : 0 };
    } catch (e) {
      return null;
    }
  };
}

if (typeof window.savePersistedLikeState !== "function") {
  window.savePersistedLikeState = function savePersistedLikeState(reelId, actorKey, liked, count) {
    try {
      const store = read2FriendStorage(LIKES_STORAGE_KEY, {});
      const rKey = String(reelId || "");
      if (!rKey) return;
      const prev = store[rKey] && typeof store[rKey] === "object" ? store[rKey] : {};
      const users = prev.users && typeof prev.users === "object" ? { ...prev.users } : {};
      const aKey = String(actorKey || "User").toLowerCase();
      users[aKey] = Boolean(liked);
      store[rKey] = {
        liked: Boolean(liked),
        count: Math.max(0, Number(count || 0)),
        users,
        updatedAt: Date.now()
      };
      write2FriendStorage(LIKES_STORAGE_KEY, store);
    } catch (e) {}
  };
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

function setAuthStatus(message, isError = false) {
  const errEl = document.getElementById("authErrorMsg");
  if (!errEl) return;
  errEl.style.color = isError ? "#f87171" : "#60a5fa";
  errEl.textContent = message || "";
}

function switchAuthMode(mode) {
  authMode = mode === "signup" ? "signup" : "login";
  const confirmInput = document.getElementById("confirmPasswordInput");
  const btnIn = document.getElementById("tabSignInBtn");
  const btnUp = document.getElementById("tabSignUpBtn");
  const submitBtn = document.getElementById("authSubmitBtn");

  setAuthStatus("", false);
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
  try {
    const users = getRegisteredUsersMap();
    users[usernameKey] = { publicName: String(publicName || "User"), provider: "firebase", updatedAt: Date.now() };
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(users));
  } catch (e) {}
}

async function handleAuthSubmit() {
  setAuthStatus("यूज़रनेम/पासवर्ड लॉगिन अभी सर्वर पर उपलब्ध नहीं है। कृपया Google से सुरक्षित लॉगिन करें।", true);
  showAppToast("कृपया Google Sign-In का उपयोग करें।");
}

async function completeLoginSession(publicName) {
  const auth = ensureFirebaseAuthReady();
  const currentUser = auth && auth.currentUser ? auth.currentUser : null;

  loggedInUser = window.resolvePublicDisplayName(publicName || (currentUser && (currentUser.displayName || currentUser.email)) || "User", currentUser);
  viewingProfileUser = null;

  try {
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({
      user: loggedInUser,
      uid: currentUser ? currentUser.uid : null,
      updatedAt: Date.now()
    }));
  } catch (e) {}

  const displayUserEl = document.getElementById("displayUser");
  if (displayUserEl) displayUserEl.innerText = loggedInUser;
  const authScreen = document.getElementById("auth-screen");
  if (authScreen) authScreen.style.display = "none";

  if (typeof syncAccountActions === "function") syncAccountActions(currentUser, true);
  if (typeof enforceFounderDisplayLock === "function") enforceFounderDisplayLock();
  if (typeof renderProfileScreenForUser === "function") renderProfileScreenForUser(loggedInUser);
  if (typeof renderStoriesBar === "function") renderStoriesBar();

  if (typeof navigateTab === "function") navigateTab("home", document.querySelectorAll(".nav-tab")[0]);
  const feed = document.getElementById("reelsFeedContainer");
  if (feed) feed.scrollTop = 0;

  if (typeof syncFeedPlaybackOnScroll === "function") syncFeedPlaybackOnScroll();
  sendUserPresenceHeartbeat();

  if (typeof invalidateServerFeedCache === "function") invalidateServerFeedCache();
  if (typeof syncFeedFromD1AndR2 === "function") {
    syncFeedFromD1AndR2().then(() => {
      if (typeof applyBlockedAndReportedFilters === "function") applyBlockedAndReportedFilters();
      if (typeof enforceFounderDisplayLock === "function") enforceFounderDisplayLock();
      const feedEl = document.getElementById("reelsFeedContainer");
      if (feedEl) feedEl.scrollTop = 0;
      if (typeof syncFeedPlaybackOnScroll === "function") syncFeedPlaybackOnScroll();
    }).catch(() => {});
  }

  if (window.OneSignalDeferred && typeof checkAndSyncPushStatus === "function") {
    window.OneSignalDeferred.push(async function(OneSignal) {
      await checkAndSyncPushStatus(OneSignal);
    });
  }
}

async function handleLogout() {
  const auth = ensureFirebaseAuthReady();
  const currentUser = auth && auth.currentUser ? auth.currentUser : null;
  if (isFounderAccount(currentUser) || isFounderAccount(loggedInUser)) return;
  if (typeof exitFeedFullscreen === "function") exitFeedFullscreen();
  if (typeof pauseAllVideosAndMute === "function") pauseAllVideosAndMute();
  try {
    localStorage.removeItem(AUTH_SESSION_KEY);
  } catch (e) {}
  try {
    if (auth && typeof auth.signOut === "function") {
      await auth.signOut();
    }
  } catch (e) {
    console.warn("Firebase signOut error:", e);
  }
  const passEl = document.getElementById("loginPassword");
  const confirmEl = document.getElementById("confirmPasswordInput");
  if (passEl) passEl.value = "";
  if (confirmEl) confirmEl.value = "";
  setAuthStatus("", false);
  switchAuthMode("login");
  const authScreen = document.getElementById("auth-screen");
  if (authScreen) authScreen.style.display = "flex";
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
    map[key] = {
      name: window.resolvePublicDisplayName(userName || "User"),
      lastSeen: Date.now()
    };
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

  const auth = ensureFirebaseAuthReady();
  const firebaseUser = auth && auth.currentUser;
  if (!firebaseUser) return;

  const currentUser = window.resolvePublicDisplayName(
    loggedInUser || firebaseUser.displayName || firebaseUser.email || "User",
    firebaseUser
  );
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
        isFounder: isFounderAccount(firebaseUser) || isFounderAccount(currentUser),
        timestamp: Date.now()
      })
    });
  } catch (e) {}

  if (isFounderAccount(firebaseUser) || isFounderAccount(currentUser)) {
    window.twofriendAdmin?.refreshFounderLiveUsersCount?.(false);
  }
}

setInterval(sendUserPresenceHeartbeat, HEARTBEAT_INTERVAL_MS);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") sendUserPresenceHeartbeat();
});
