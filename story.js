// ==========================================
// 2friend — story.js (Isolated Story Module)
// Audio Kill Switch + 24h Stories + R2 Upload
// ==========================================

(() => {
  const STORY_DB_NAME = "2friend_video_store";
  const STORY_STORE_NAME = "saved_stories";
  const STORIES_META_KEY = "2friend_circle_stories_meta_v6";
  const SEEN_STORIES_KEY = "2friend_seen_stories_v6";
  const STORY_TTL = typeof STORY_TTL_MS === "number" ? STORY_TTL_MS : 24 * 60 * 60 * 1000;
  const MAX_BYTES = typeof MAX_UPLOAD_SIZE_BYTES === "number" ? MAX_UPLOAD_SIZE_BYTES : 50 * 1024 * 1024;
  const MAX_MB = typeof MAX_UPLOAD_SIZE_MB === "number" ? MAX_UPLOAD_SIZE_MB : 50;
  const MAX_SEC = typeof MAX_VIDEO_DURATION_SEC === "number" ? MAX_VIDEO_DURATION_SEC : 60;
  const BASE_API = typeof API_BASE === "string" && API_BASE
    ? API_BASE
    : (window.WORKER_BASE_URL || "https://still-star-01fc.sanchirawat786.workers.dev");

  window.storiesList = Array.isArray(window.storiesList) ? window.storiesList : [];
  let seenStoryIds = new Set();
  let storyTimer = null;
  let activeStoryIndex = -1;
  let activeStoryPlaybackSession = 0;
  let activeStoryObjectUrl = "";
  let pendingStoryMediaFile = null;
  let pendingStoryMediaType = "";
  let pendingStoryImageDataUrl = "";
  let pruneIntervalBound = false;

  function currentUserName() {
    const raw = (typeof loggedInUser !== "undefined" && loggedInUser) || window.loggedInUser || "User";
    return typeof resolvePublicDisplayName === "function" ? resolvePublicDisplayName(raw) : String(raw);
  }

  function isFounderName(name) {
    return typeof isFounderAccount === "function" ? isFounderAccount(name) : String(name).toLowerCase() === "2friend founder";
  }

  function avatarUrlFor(name) {
    return typeof getUserAvatarDataUrl === "function" ? getUserAvatarDataUrl(name) : "";
  }

  // Audio Kill Switch: स्टोरी खुलते या गैलरी जाते ही पीछे के वीडियो/ऑडियो बंद
  function lockStoryAudioKillSwitch() {
    window.__twoFriendStoryLock = true;
    if (typeof stopRoyaltyFreeAudio === "function") {
      try { stopRoyaltyFreeAudio(); } catch (_) {}
    }
    document.querySelectorAll("video, audio").forEach((el) => {
      if (el.id === "storyModalVideo") return;
      try {
        el.pause();
        el.muted = true;
        el.volume = 0;
      } catch (_) {}
    });
  }

  function unlockStoryAudioKillSwitch() {
    window.__twoFriendStoryLock = false;
  }

  function revokeActiveStoryObjectUrl() {
    if (activeStoryObjectUrl) {
      try { URL.revokeObjectURL(activeStoryObjectUrl); } catch (_) {}
      activeStoryObjectUrl = "";
    }
  }

  function openStoryDB() {
    if (typeof openVideoDB === "function") return openVideoDB();
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(STORY_DB_NAME, 2);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("uploaded_reels")) db.createObjectStore("uploaded_reels", { keyPath: "id", autoIncrement: true });
        if (!db.objectStoreNames.contains(STORY_STORE_NAME)) db.createObjectStore(STORY_STORE_NAME, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveStoryRecordToDB(record) {
    try {
      const db = await openStoryDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORY_STORE_NAME, "readwrite");
        const req = tx.objectStore(STORY_STORE_NAME).put(record);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {}
  }

  async function deleteExpiredStoryFromDB(id) {
    try {
      const db = await openStoryDB();
      db.transaction(STORY_STORE_NAME, "readwrite").objectStore(STORY_STORE_NAME).delete(id);
    } catch (_) {}
  }

  async function loadStoryRecordsFromDB() {
    try {
      const db = await openStoryDB();
      return await new Promise((resolve) => {
        const req = db.transaction(STORY_STORE_NAME, "readonly").objectStore(STORY_STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
    } catch (_) {
      return [];
    }
  }

  function isStoryWithin24Hours(story) {
    if (!story) return false;
    const created = Number(story.createdAt) || 0;
    return created > 0 && (Date.now() - created) < STORY_TTL;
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
    } catch (_) {}
  }

  function markStorySeen(storyId) {
    if (!storyId) return;
    seenStoryIds.add(storyId);
    try { localStorage.setItem(SEEN_STORIES_KEY, JSON.stringify(Array.from(seenStoryIds))); } catch (_) {}
  }

  function persistStoriesMetadata() {
    try {
      const meta = window.storiesList.filter(isStoryWithin24Hours).map((s) => ({
        id: s.id,
        user: currentUserName() && s.user ? s.user : "User",
        label: s.label || s.user || "User",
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
    } catch (_) {}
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
    const beforeLen = window.storiesList.length;
    window.storiesList = window.storiesList.filter(isStoryWithin24Hours);
    if (window.storiesList.length !== beforeLen) {
      persistStoriesMetadata();
      renderStoriesBar();
    }
  }

  async function initStories() {
    loadSeenStories();
    let metaArr = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(STORIES_META_KEY) || "null");
      if (Array.isArray(parsed)) metaArr = parsed;
    } catch (_) {}

    const dbRecords = await loadStoryRecordsFromDB();
    const dbMap = new Map();
    for (const rec of dbRecords) {
      if (!rec || !rec.id) continue;
      if (!isStoryWithin24Hours(rec)) {
        await deleteExpiredStoryFromDB(rec.id);
        continue;
      }
      dbMap.set(rec.id, rec);
    }

    const mergedMap = new Map();
    const founderName = typeof FOUNDER_DISPLAY_NAME === "string" ? FOUNDER_DISPLAY_NAME : "2friend founder";

    metaArr.forEach((m) => {
      if (!m || !m.id || m.id === "story-founder" || m.isDefault || !isStoryWithin24Hours(m)) return;
      const dbRec = dbMap.get(m.id);
      const blob = dbRec && dbRec.blob instanceof Blob ? dbRec.blob : null;
      const remoteUrl = (dbRec && dbRec.remoteVideoUrl) || m.remoteVideoUrl || (m.videoUrl && !m.videoUrl.startsWith("blob:") ? m.videoUrl : "");
      const imageDataUrl = (dbRec && dbRec.imageDataUrl) || m.imageDataUrl || "";
      const pubUser = (dbRec && dbRec.user) || m.user || founderName;
      const detectedType = (dbRec && dbRec.mediaType) || m.mediaType || (imageDataUrl ? "image" : ((blob || remoteUrl) ? "video" : "text"));
      if (detectedType === "video" && !blob && !remoteUrl && !m.isDefault) return;
      mergedMap.set(m.id, {
        id: m.id,
        user: pubUser,
        label: pubUser,
        mediaType: detectedType,
        blob,
        hasBlob: Boolean(blob),
        remoteVideoUrl: remoteUrl,
        videoUrl: remoteUrl,
        imageDataUrl,
        text: (dbRec && typeof dbRec.text === "string") ? dbRec.text : (m.text || ""),
        isDefault: Boolean(m.isDefault),
        createdAt: (dbRec && dbRec.createdAt) || m.createdAt || Date.now()
      });
    });

    dbMap.forEach((rec, id) => {
      if (mergedMap.has(id)) return;
      const blob = rec.blob instanceof Blob ? rec.blob : null;
      const remoteUrl = rec.remoteVideoUrl || "";
      const imageDataUrl = rec.imageDataUrl || "";
      const pubUser = rec.user || founderName;
      const detectedType = rec.mediaType || (imageDataUrl ? "image" : ((blob || remoteUrl) ? "video" : "text"));
      if (detectedType === "video" && !blob && !remoteUrl) return;
      mergedMap.set(id, {
        id: rec.id,
        user: pubUser,
        label: pubUser,
        mediaType: detectedType,
        blob,
        hasBlob: Boolean(blob),
        remoteVideoUrl: remoteUrl,
        videoUrl: remoteUrl,
        imageDataUrl,
        text: rec.text || "",
        isDefault: false,
        createdAt: rec.createdAt || Date.now()
      });
    });

    if (typeof safeWorkerFetch === "function") {
      const serverRes = await safeWorkerFetch("/api/stories");
      if (serverRes.ok && serverRes.data && Array.isArray(serverRes.data.stories)) {

