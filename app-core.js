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
  toast._hideTimer = setTimeout(() => { toast.style.opacity = "0"; }, 2800);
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
    const res = await fetch(`${API_BASE}${path}`, { ...options, signal: controller.signal });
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
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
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
  } catch (e) {}
}
window.addEventListener("load", initGoogleSignInSmooth);
setTimeout(initGoogleSignInSmooth, 800);

async function handleGoogleCredentialResponse(response) {
  const errEl = document.getElementById("authErrorMsg");
  if (errEl) errEl.textContent = "";
  try {
    if (!response || !response.credential) throw new Error("Google credential प्राप्त नहीं हुआ");
    if (!window.firebaseAuth || !window.firebase) {
      throw new Error("Firebase शुरू नहीं हो पाया। पेज रीफ्रेश करके फिर प्रयास करें।");
    }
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
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({
        username: email || rawGoogleName,
        publicName,
        provider: "google_firebase",
        firebaseUid: firebaseUser.uid,
        loggedInAt: Date.now()
      }));
    } catch (e) {}
    const syncResponse = await fetch(`${API_BASE}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
      body: JSON.stringify({ email, publicName, firebaseUid: firebaseUser.uid })
    });
    if (!syncResponse.ok) throw new Error("सर्वर से लॉगिन सत्यापन नहीं हो सका (" + syncResponse.status + ")");
    await completeLoginSession(publicName);
  } catch (err) {
    console.error("2friend Firebase Google login error:", err);
    if (errEl) {
      const code = err && err.code ? " (" + err.code + ")" : "";
      errEl.textContent = "Google लॉगिन पूरा नहीं हो सका" + code + ": " + (err && err.message ? err.message : "कृपया पुनः प्रयास करें।");
    }
  }
}

let authMode = "signup";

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
      if (!entry || typeof entry !== "object") { delete parsed[key]; changed = true; return; }
      if (Object.prototype.hasOwnProperty.call(entry, "password")) { delete entry.password; changed = true; }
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
      await checkAndSyncPushStatus(OneSignal, { showError: false });
    });
  }
}

function handleLogout() {
  if (isFounderAccount(loggedInUser)) return;
  exitFeedFullscreen();
  pauseAllVideosAndMute();
  try { localStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
  document.getElementById("loginPassword").value = "";
  document.getElementById("confirmPasswordInput").value = "";
  document.getElementById("authError

