// ==========================================
// 2friend — story.js (Self-Contained Story Module)
// Injects Story CSS + Creator/Viewer Modals + Logic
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
  window.storyReplyReturnActive = Boolean(window.storyReplyReturnActive);

  let seenStoryIds = new Set();
  let storyTimer = null;
  let activeStoryIndex = -1;
  let lastStoryIndexFromReply = -1;
  let activeStoryPlaybackSession = 0;
  let activeStoryObjectUrl = "";
  const barThumbnailUrls = new Set();
  let pendingStoryMediaFile = null;
  let pendingStoryMediaType = "";
  let pendingStoryDurationSec = 0;
  let pruneIntervalBound = false;
  let domInjected = false;

  function setStoryReplyReturn(active, idx = -1) {
    lastStoryIndexFromReply = active ? idx : -1;
    window.storyReplyReturnActive = Boolean(active && idx >= 0);
  }

  function clearBarThumbnailUrls() {
    barThumbnailUrls.forEach((url) => {
      try { URL.revokeObjectURL(url); } catch (_) {}
    });
    barThumbnailUrls.clear();
  }

  function injectStoryStylesAndModals() {
    if (domInjected) return;
    domInjected = true;

    if (!document.getElementById("tfStoryModuleStyle")) {
      const style = document.createElement("style");
      style.id = "tfStoryModuleStyle";
      style.textContent = `
        #storyCreatorModal, #storyModal {
          display: none;
          position: fixed;
          inset: 0;
          z-index: 9999;
          background: rgba(0, 0, 0, 0.94);
          flex-direction: column;
          justify-content: center;
          align-items: center;
          padding: 16px;
        }
        #storyCreatorModal.open, #storyModal.open { display: flex; }
        .tf-story-creator-card {
          width: 100%;
          max-width: 400px;
          background: #141720;
          border: 1px solid #2a3040;
          border-radius: 18px;
          padding: 18px;
          color: #fff;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .tf-story-creator-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-weight: 800;
          font-size: 15px;
        }
        .tf-story-close-btn {
          background: rgba(255,255,255,0.12);
          color: #fff;
          border: none;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          font-size: 18px;
          cursor: pointer;
        }
        .tf-story-pick-btn {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          padding: 14px;
          border-radius: 14px;
          border: 1px dashed #4b5563;
          background: #0d1017;
          color: #fff;
          cursor: pointer;
          text-align: center;
        }
        .tf-story-emoji-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .tf-story-emoji-chip {
          background: #1d2230;
          border: 1px solid #333b4f;
          border-radius: 8px;
          padding: 5px 9px;
          font-size: 16px;
          cursor: pointer;
        }
        .tf-story-input {
          width: 100%;
          padding: 11px 12px;
          border-radius: 12px;
          border: 1px solid #2d3446;
          background: #0d1017;
          color: #fff;
          font-size: 13.5px;
          box-sizing: border-box;
        }
        .tf-story-submit-btn {
          width: 100%;
          padding: 12px;
          border-radius: 12px;
          border: none;
          background: linear-gradient(135deg, #ef4444, #ec4899);
          color: #fff;
          font-weight: 800;
          font-size: 14px;
          cursor: pointer;
        }
        .tf-story-viewer-frame {
          position: relative;
          width: 100%;
          max-width: 420px;
          height: 86vh;
          max-height: 760px;
          border-radius: 18px;
          overflow: hidden;
          background: #07080c;
          border: 1px solid #232734;
          display: flex;
          flex-direction: column;
        }
        .story-progress-row {
          position: absolute;
          top: 10px;
          left: 10px;
          right: 10px;
          z-index: 6;
          display: flex;
          gap: 4px;
        }
        .story-progress-seg {
          flex: 1;
          height: 3px;
          border-radius: 99px;
          background: rgba(255,255,255,0.28);
          overflow: hidden;
        }
        .story-progress-fill {
          height: 100%;
          width: 0%;
          background: #fff;
        }
        .tf-story-header {
          position: relative;
          z-index: 6;
          margin-top: 20px;
          padding: 8px 12px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: linear-gradient(to bottom, rgba(0,0,0,0.65), transparent);
        }
        .tf-story-user-wrap { display: flex; align-items: center; gap: 10px; }
        .tf-story-badge {
          width: 36px; height: 36px; border-radius: 50%;
          background: #1f2937; color: #fff; font-weight: 800; font-size: 12px;
          display: flex; align-items: center; justify-content: center; overflow: hidden;
        }
        .tf-story-stage {
          position: relative;
          flex: 1;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
        }
        .tf-story-tap-left, .tf-story-tap-right {
          position: absolute; top: 0; bottom: 0; width: 22%; z-index: 3;
        }
        .tf-story-tap-left { left: 0; }
        .tf-story-tap-right { right: 0; }
        #storyModalVideo, #storyModalPoster {
          position: absolute;
          inset: 0;
          width: 100%; height: 100%; object-fit: contain; display: none; z-index: 2;
        }
        #storyModalText {
          position: absolute;
          left: 16px;
          right: 16px;
          top: 50%;
          transform: translateY(-50%);
          max-width: calc(100% - 32px);
          overflow-wrap: anywhere;
          word-break: break-word;
          z-index: 8;
          padding: 12px 16px;
          color: #fff;
          font-size: 20px;
          font-weight: 800;
          text-align: center;
          text-shadow: 0 2px 12px rgba(0,0,0,0.9);
          pointer-events: none;
        }
        #storyHeartsLayer { position: absolute; inset: 0; pointer-events: none; z-index: 5; }
        .floating-story-heart {
          position: absolute; bottom: 86px; font-size: 26px;
          animation: tfStoryFloat 1.6s ease-out forwards;
        }
        @keyframes tfStoryFloat {
          0% { opacity: 1; transform: translate(0, 0) scale(0.8); }
          100% { opacity: 0; transform: translate(var(--drift-x-end, 0px), -220px) scale(1.35); }
        }
        #storyBottomBar {
          position: relative; z-index: 6; padding: 10px 12px 14px;
          display: flex; align-items: center; gap: 8px; background: rgba(0,0,0,0.65);
        }
        .tf-story-reply-trigger {
          flex: 1; text-align: left; padding: 10px 14px; border-radius: 999px;
          border: 1px solid rgba(255,255,255,0.28); background: rgba(255,255,255,0.08);
          color: #e5e7eb; font-size: 13px; cursor: pointer;
        }
        .tf-story-icon-btn {
          width: 38px; height: 38px; border-radius: 50%; border: none;
          background: rgba(255,255,255,0.14); color: #fff; font-size: 16px; cursor: pointer;
        }
        .tf-story-icon-btn.liked { background: #ef4444; }
        #storyReplyOverlay {
          display: none; position: relative; z-index: 7; padding: 10px 12px 14px;
          flex-direction: column; gap: 8px; background: rgba(10,12,18,0.95);
        }
        .tf-story-emoji-row { display: flex; gap: 8px; }
        .tf-story-emoji-row button {
          background: rgba(255,255,255,0.1); border: none; border-radius: 8px;
          padding: 4px 8px; font-size: 16px; cursor: pointer;
        }
        .tf-story-reply-form { display: flex; gap: 8px; }
      `;
      document.head.appendChild(style);
    }

    if (!document.getElementById("storyCreatorModal")) {
      const creator = document.createElement("div");
      creator.id = "storyCreatorModal";
      creator.innerHTML = `
        <div class="tf-story-creator-card" onclick="event.stopPropagation()">
          <div class="tf-story-creator-top">
            <span data-key="storyModalTitle">नई स्टोरी डालें (24 घंटे के लिए)</span>
            <button type="button" class="tf-story-close-btn" onclick="closeStoryCreator()">×</button>
          </div>
          <label class="tf-story-pick-btn">
            <input id="storyMediaInput" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" style="display:none" onchange="handleStoryMediaSelect(this)">
            <strong id="storyVideoFileName" data-key="storyPickVideo">स्टोरी के लिए फोटो या वीडियो चुनें</strong>
            <small style="color:#9ca3af" data-key="storyHint">फोटो या अधिकतम 60 सेकंड का वीडियो • 50 MB तक • 24 घंटे बाद स्वतः हट जाएगी</small>
          </label>
          <div class="tf-story-emoji-bar">
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '❤️')">❤️</button>
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '🔥')">🔥</button>
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '😂')">😂</button>
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '😍')">😍</button>
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '🙏')">🙏</button>
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '🇮🇳')">🇮🇳</button>
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '🎵')">🎵</button>
            <button type="button" class="tf-story-emoji-chip" onclick="insertEmojiIntoInput('storyCaptionInput', '✨')">✨</button>
          </div>
          <input id="storyCaptionInput" class="tf-story-input" type="text" maxlength="140" placeholder="या स्टोरी का संदेश लिखें..." data-key-placeholder="storyMsgPlaceholder">
          <div id="storyCreatorStatus" style="font-size:12px;color:#facc15;min-height:16px;"></div>
          <button id="storyShareBtnEl" type="button" class="tf-story-submit-btn" onclick="publishNewStory()" data-key="storyShareBtn">स्टोरी शेयर करें</button>
        </div>
      `;
      creator.onclick = () => closeStoryCreator();
      document.body.appendChild(creator);
    }

    if (!document.getElementById("storyModal")) {
      const viewer = document.createElement("div");
      viewer.id = "storyModal";
      viewer.innerHTML = `
        <div class="tf-story-viewer-frame" onclick="event.stopPropagation()">
          <div id="storyProgressRow" class="story-progress-row"></div>
          <div class="tf-story-header">
            <div class="tf-story-user-wrap">
              <div id="storyModalBadge" class="tf-story-badge">2F</div>
              <div>
                <div id="storyModalUser" style="font-size:13.5px;font-weight:800;color:#fff;">2friend founder</div>
                <div id="storyModalTimeAgo" style="font-size:11px;color:#cbd5e1;">Just now • 24h</div>
              </div>
            </div>
            <button type="button" class="tf-story-close-btn" onclick="closeStory()">×</button>
          </div>
          <div class="tf-story-stage" onclick="toggleStoryPlayPause()">
            <div class="tf-story-tap-left" onclick="event.stopPropagation(); stepStory(-1)"></div>
            <div class="tf-story-tap-right" onclick="event.stopPropagation(); stepStory(1)"></div>
            <img id="storyModalPoster" alt="Story">
            <video id="storyModalVideo" playsinline webkit-playsinline></video>
            <div id="storyModalText"></div>
            <div id="storyHeartsLayer"></div>
          </div>
          <div id="storyBottomBar">
            <button type="button" class="tf-story-reply-trigger" onclick="openChatFromStory()">स्टोरी का जवाब दें...</button>
            <button id="storyLikeHeartBtn" type="button" class="tf-story-icon-btn" onclick="sendStoryEmojiBurst('❤️')">❤️</button>
          </div>
          <div id="storyReplyOverlay">
            <div class="tf-story-emoji-row">
              <button type="button" onclick="insertEmojiIntoStoryInput('❤️')">❤️</button>
              <button type="button" onclick="insertEmojiIntoStoryInput('🔥')">🔥</button>
              <button type="button" onclick="insertEmojiIntoStoryInput('😂')">😂</button>
              <button type="button" onclick="insertEmojiIntoStoryInput('👏')">👏</button>
              <button type="button" onclick="insertEmojiIntoStoryInput('🙏')">🙏</button>
            </div>
            <div class="tf-story-reply-form">
              <input id="storyReplyInput" class="tf-story-input" type="text" placeholder="मैसेज लिखें...">
              <button type="button" class="tf-story-icon-btn" onclick="sendStoryTextReply()">➤</button>
            </div>
          </div>
        </div>
      `;
      viewer.onclick = () => closeStory();
      document.body.appendChild(viewer);
    }
  }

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

  function lockStoryAudioKillSwitch() {
    window.__twoFriendStoryLock = true;
    if (typeof stopRoyaltyFreeAudio === "function") {
      try { stopRoyaltyFreeAudio(); } catch (_) {}
    }
    document.querySelectorAll("video, audio").forEach((el) => {
      if (el.id === "storyModalVideo") return;
      try { el.pause(); el.muted = true; el.volume = 0; } catch (_) {}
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

  async function getFirebaseIdToken() {
    try {
      const authInst = window.firebaseAuth || (typeof firebase !== "undefined" && firebase.apps && firebase.apps.length ? firebase.auth() : null);
      const user = authInst && authInst.currentUser;
      if (user && typeof user.getIdToken === "function") {
        return await user.getIdToken();
      }
    } catch (_) {}
    return "";
  }

  function probeVideoDurationSec(file) {
    return new Promise((resolve) => {
      try {
        const tmpUrl = URL.createObjectURL(file);
        const vid = document.createElement("video");
        vid.preload = "metadata";
        const cleanup = (val) => {
          try { URL.revokeObjectURL(tmpUrl); } catch (_) {}
          resolve(val);
        };
        vid.onloadedmetadata = () => {
          const d = Number(vid.duration);
          cleanup(Number.isFinite(d) && d > 0 ? Math.round(d) : 0);
        };
        vid.onerror = () => cleanup(0);
        setTimeout(() => cleanup(0), 4000);
        vid.src = tmpUrl;
      } catch (_) {
        resolve(0);
      }
    });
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
    } catch (_) { return []; }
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
        user: s.user || "User",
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
    injectStoryStylesAndModals();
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
      if (!isStoryWithin24Hours(rec)) { await deleteExpiredStoryFromDB(rec.id); continue; }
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
      if (detectedType === "video" && !blob && !remoteUrl) return;
      mergedMap.set(m.id, {
        id: m.id, user: pubUser, label: pubUser, mediaType: detectedType,
        blob, hasBlob: Boolean(blob), remoteVideoUrl: remoteUrl, videoUrl: remoteUrl,
        imageDataUrl, text: (dbRec && typeof dbRec.text === "string") ? dbRec.text : (m.text || ""),
        isDefault: false, createdAt: (dbRec && dbRec.createdAt) || m.createdAt || Date.now()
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
        id: rec.id, user: pubUser, label: pubUser, mediaType: detectedType,
        blob, hasBlob: Boolean(blob), remoteVideoUrl: remoteUrl, videoUrl: remoteUrl,
        imageDataUrl, text: rec.text || "", isDefault: false, createdAt: rec.createdAt || Date.now()
      });
    });

    if (typeof safeWorkerFetch === "function") {
      const serverRes = await safeWorkerFetch("/api/stories");
      if (serverRes.ok && serverRes.data && Array.isArray(serverRes.data.stories)) {
        for (const row of serverRes.data.stories) {
          if (!row || !row.id || !row.media_url) continue;
          const createdAt = Number(row.created_at || Date.now());
          const ext = String(row.r2_key || "").split("?")[0].split(".").pop().toLowerCase();
          const isImage = ["jpg", "jpeg", "png", "webp"].includes(ext);
          const pubUser = row.display_name || row.username || founderName;
          mergedMap.set(String(row.id), {
            id: String(row.id), user: pubUser, label: pubUser, mediaType: isImage ? "image" : "video",
            blob: null, hasBlob: false, remoteVideoUrl: isImage ? "" : row.media_url,
            videoUrl: isImage ? "" : row.media_url, imageDataUrl: isImage ? row.media_url : "",
            text: row.caption || "", isDefault: false, createdAt
          });
        }
      }
    }

    window.storiesList = Array.from(mergedMap.values())
      .filter(isStoryWithin24Hours)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    persistStoriesMetadata();
    renderStoriesBar();

    if (!pruneIntervalBound) {
      pruneIntervalBound = true;
      setInterval(pruneExpiredStoriesAutomatically, 60 * 1000);
    }
  }

  function renderStoriesBar() {
    injectStoryStylesAndModals();
    clearBarThumbnailUrls();
    const bar = document.getElementById("storiesBarContainer");
    if (!bar) return;
    window.storiesList = window.storiesList.filter(isStoryWithin24Hours);
    const me = currentUserName();
    const dict = (typeof translations !== "undefined" && (translations[document.getElementById("languageSelect")?.value] || translations.hi)) || {};
    const yourStoryLabel = dict.yourStory || "Your story";
    bar.innerHTML = "";

    const ownStory = window.storiesList.find((s) => s.user === me && !s.isDefault);
    const yourItem = document.createElement("div");
    yourItem.className = "circle-story-item your-story-item";
    yourItem.onclick = () => {
      if (ownStory) openStoryByIndex(window.storiesList.indexOf(ownStory));
      else openStoryCreator();
    };

    const yourRing = document.createElement("div");
    yourRing.className = "circle-story-ring";
    const yourInner = document.createElement("div");
    yourInner.className = "circle-story-inner";

    const savedPhoto = avatarUrlFor(me);
    if (ownStory && ownStory.imageDataUrl) {
      const img = document.createElement("img"); img.src = ownStory.imageDataUrl; img.alt = yourStoryLabel; yourInner.appendChild(img);
    } else if (savedPhoto) {
      const img = document.createElement("img"); img.src = savedPhoto; img.alt = yourStoryLabel; yourInner.appendChild(img);
    } else {
      const initDiv = document.createElement("div");
      initDiv.className = "circle-story-initial";
      initDiv.textContent = isFounderName(me) ? "2F" : (me.replace(/^@/, "").slice(0, 1).toUpperCase() || "U");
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

    const adsAllowed = typeof isFourDaysAdEligible === "function" ? isFourDaysAdEligible() : true;

    window.storiesList.forEach((story, idx) => {
      if (story.user === me && !story.isDefault) return;
      const isSeen = seenStoryIds.has(story.id);
      const item = document.createElement("div");
      item.className = `circle-story-item ${isSeen ? "seen-story" : ""}`;
      item.onclick = () => openStoryByIndex(idx);

      const ring = document.createElement("div");
      ring.className = "circle-story-ring";
      const inner = document.createElement("div");
      inner.className = "circle-story-inner";

      if (story.imageDataUrl) {
        const img = document.createElement("img"); img.src = story.imageDataUrl; img.alt = story.user; inner.appendChild(img);
      } else if (story.blob instanceof Blob && story.mediaType === "video") {
        const thumbUrl = URL.createObjectURL(story.blob);
        barThumbnailUrls.add(thumbUrl);
        const vid = document.createElement("video"); vid.src = thumbUrl; vid.muted = true; vid.playsInline = true; vid.preload = "metadata"; inner.appendChild(vid);
      } else if (story.text) {
        const txtThumb = document.createElement("div"); txtThumb.className = "circle-story-text-thumb"; txtThumb.textContent = story.text; inner.appendChild(txtThumb);
      } else {
        const initDiv = document.createElement("div"); initDiv.className = "circle-story-initial";
        initDiv.textContent = isFounderName(story.user) ? "2F" : (story.user.replace(/^@/, "").slice(0, 2).toUpperCase() || "U");
        inner.appendChild(initDiv);
      }

      ring.appendChild(inner);
      const label = document.createElement("div");
      label.className = "circle-story-label";
      label.textContent = story.label || story.user;
      item.appendChild(ring);
      item.appendChild(label);
      bar.appendChild(item);

      if ((idx + 1) % 3 === 0 && adsAllowed) {
        const adCard = document.createElement("div");
        adCard.className = "story-inline-ad-card";
        adCard.innerHTML = `<span class="ad-tag-pill">AD</span><strong style="color:#fff;">AppLovin MAX</strong><span>Google / Unity / InMobi</span>`;
        bar.appendChild(adCard);
      }
    });
  }

  function openStoryCreator() {
    injectStoryStylesAndModals();
    lockStoryAudioKillSwitch();
    pendingStoryMediaFile = null;
    pendingStoryMediaType = "";
    pendingStoryDurationSec = 0;
    const fileInp = document.getElementById("storyMediaInput");
    const nameEl = document.getElementById("storyVideoFileName");
    const capEl = document.getElementById("storyCaptionInput");
    const stEl = document.getElementById("storyCreatorStatus");
    if (fileInp) fileInp.value = "";
    if (nameEl) nameEl.textContent = "स्टोरी के लिए फोटो या वीडियो चुनें";
    if (capEl) capEl.value = "";
    if (stEl) stEl.textContent = "";
    document.getElementById("storyCreatorModal")?.classList.add("open");
  }

  function closeStoryCreator() {
    document.getElementById("storyCreatorModal")?.classList.remove("open");
    if (!document.getElementById("storyModal")?.classList.contains("open")) {
      unlockStoryAudioKillSwitch();
      if (typeof syncFeedPlaybackOnScroll === "function") syncFeedPlaybackOnScroll();
    }
  }

  async function handleStoryMediaSelect(input) {
    lockStoryAudioKillSwitch();
    const file = input.files && input.files[0];
    if (!file) return;
    const st = document.getElementById("storyCreatorStatus");
    const nameEl = document.getElementById("storyVideoFileName");

    if (file.size > MAX_BYTES) {
      pendingStoryMediaFile = null;
      pendingStoryMediaType = "";
      pendingStoryDurationSec = 0;
      input.value = "";
      if (st) st.textContent = `❌ फ़ाइल ${MAX_MB} MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।`;
      return;
    }

    const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
    pendingStoryMediaFile = file;
    pendingStoryMediaType = isImage ? "image" : "video";
    pendingStoryDurationSec = 0;

    if (nameEl) nameEl.textContent = file.name;

    if (isImage) {
      if (st) st.textContent = "✅ फोटो तैयार (24 घंटे के लिए)";
      return;
    }

    if (st) st.textContent = "वीडियो की लंबाई जांची जा रही है...";
    const dur = await probeVideoDurationSec(file);
    pendingStoryDurationSec = dur > 0 ? Math.min(dur, MAX_SEC) : 0;

    if (st) {
      if (dur > MAX_SEC) {
        st.textContent = `✅ वीडियो तैयार (${dur}s → ${MAX_SEC}s तक चलेगा • ${MAX_MB} MB तक • 24h)`;
      } else if (dur > 0) {
        st.textContent = `✅ वीडियो तैयार (${dur}s • ${MAX_MB} MB तक • 24h)`;
      } else {
        st.textContent = `✅ वीडियो तैयार (अधिकतम ${MAX_SEC}s • ${MAX_MB} MB तक • 24h)`;
      }
    }
  }

  async function publishNewStory() {
    lockStoryAudioKillSwitch();
    const caption = (document.getElementById("storyCaptionInput")?.value || "").trim();
    const statusEl = document.getElementById("storyCreatorStatus");
    const shareBtn = document.getElementById("storyShareBtnEl");
    if (!pendingStoryMediaFile && !caption) {
      if (statusEl) statusEl.textContent = "कृपया फोटो, वीडियो या संदेश चुनें/लिखें।";
      return;
    }

    const storyId = "story-" + Date.now();
    const pubAuthor = currentUserName();
    const createdAt = Date.now();
    let imageDataUrl = "";
    if (shareBtn) shareBtn.disabled = true;

    if (pendingStoryMediaFile && pendingStoryMediaType === "image" && typeof readImageFileAsCompressedDataUrl === "function") {
      if (statusEl) statusEl.textContent = "फोटो प्रोसेस हो रही है...";
      imageDataUrl = await readImageFileAsCompressedDataUrl(pendingStoryMediaFile);
    }

    const newStory = {
      id: storyId, user: pubAuthor, label: pubAuthor,
      mediaType: pendingStoryMediaFile ? pendingStoryMediaType : "text",
      blob: pendingStoryMediaFile && pendingStoryMediaType === "video" ? pendingStoryMediaFile : null,
      hasBlob: Boolean(pendingStoryMediaFile && pendingStoryMediaType === "video"),
      remoteVideoUrl: "", videoUrl: "",
      imageDataUrl: pendingStoryMediaType === "image" ? imageDataUrl : "",
      text: caption || "", isDefault: false, createdAt
    };

    if (pendingStoryMediaFile) {
      if (statusEl) statusEl.textContent = "Cloudflare R2 पर स्टोरी अपलोड हो रही है...";
      try {
        const headers = {};
        const idToken = await getFirebaseIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;

        const storyForm = new FormData();
        storyForm.append("story", pendingStoryMediaFile);
        storyForm.append("file", pendingStoryMediaFile);
        storyForm.append("is_story", "1");
        storyForm.append("type", "story");
        storyForm.append("duration_sec", String(pendingStoryDurationSec || 0));
        storyForm.append("caption", caption || "");
        storyForm.append("display_name", pubAuthor);
        storyForm.append("username", pubAuthor);

        const storyRes = await fetch(`${BASE_API}/api/upload-story`, {
          method: "POST",
          headers,
          body: storyForm
        });

        if (storyRes.ok) {
          const storyData = await storyRes.json().catch(() => ({}));
          const uploadedStoryUrl = (storyData.story && storyData.story.media_url) || storyData.media_url || storyData.video_url || storyData.url || "";
          if (uploadedStoryUrl) {
            if (pendingStoryMediaType === "image") newStory.imageDataUrl = uploadedStoryUrl;
            else { newStory.remoteVideoUrl = uploadedStoryUrl; newStory.videoUrl = uploadedStoryUrl; }
          }
        } else {
          const errData = await storyRes.json().catch(() => ({}));
          const reason = errData.error || `HTTP ${storyRes.status}`;
          if (statusEl) statusEl.textContent = `⚠️ क्लाउड अपलोड नहीं हो सका (${reason}), स्टोरी लोकल सेव की गई।`;
        }
      } catch (_) {
        if (statusEl) statusEl.textContent = "⚠️ क्लाउड अपलोड नहीं हो सका, स्टोरी लोकल सेव की गई।";
      }
    }

    await saveStoryRecordToDB({
      id: storyId, user: pubAuthor, mediaType: newStory.mediaType, blob: newStory.blob,
      remoteVideoUrl: newStory.remoteVideoUrl, imageDataUrl: newStory.imageDataUrl, text: newStory.text, createdAt
    });
    window.storiesList.unshift(newStory);
    persistStoriesMetadata();
    renderStoriesBar();

    if (shareBtn) shareBtn.disabled = false;
    closeStoryCreator();
    const idx = window.storiesList.findIndex((s) => s.id === storyId);
    openStoryByIndex(idx >= 0 ? idx : 0);
  }

  function renderStoryProgressBars(activeIdx) {
    const row = document.getElementById("storyProgressRow");
    if (!row) return;
    row.innerHTML = "";
    window.storiesList.forEach((_, i) => {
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
    injectStoryStylesAndModals();
    if (!window.storiesList.length) return;
    if (typeof exitFeedFullscreen === "function") exitFeedFullscreen();
    lockStoryAudioKillSwitch();

    window.storiesList = window.storiesList.filter(isStoryWithin24Hours);
    if (!window.storiesList.length) { renderStoriesBar(); return; }

    const safeIdx = ((idx % window.storiesList.length) + window.storiesList.length) % window.storiesList.length;
    const story = window.storiesList[safeIdx];
    activeStoryIndex = safeIdx;
    setStoryReplyReturn(false);
    const sessionId = ++activeStoryPlaybackSession;
    markStorySeen(story.id);
    renderStoriesBar();

    const pubAuthor = story.user || currentUserName();
    document.getElementById("storyModalUser").innerText = pubAuthor;
    document.getElementById("storyModalTimeAgo").innerText = formatStoryRelativeTime(story.createdAt);
    const badgeEl = document.getElementById("storyModalBadge");
    if (badgeEl) {
      const savedPhoto = avatarUrlFor(pubAuthor);
      badgeEl.innerHTML = savedPhoto
        ? `<img src="${savedPhoto}" alt="${pubAuthor}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`
        : (isFounderName(pubAuthor) ? "2F" : (pubAuthor.replace(/^@/, "").slice(0, 2).toUpperCase() || "U"));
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
          const durSec = (isFinite(videoEl.duration) && videoEl.duration > 0) ? Math.min(videoEl.duration, MAX_SEC) : 15;
          startStoryProgressAnimation(safeIdx, durSec * 1000);
        }, { once: true });
        videoEl.addEventListener("error", () => {
          if (sessionId !== activeStoryPlaybackSession) return;
          textEl.innerText = story.text || "वीडियो लोड नहीं हो सका";
          textEl.style.display = "block";
        }, { once: true });
        videoEl.addEventListener("timeupdate", () => {
          if (sessionId === activeStoryPlaybackSession && videoEl.currentTime >= MAX_SEC) stepStory(1);
        });
        videoEl.play().catch(() => { videoEl.muted = true; videoEl.play().catch(() => {}); });
        startStoryProgressAnimation(safeIdx, 15000);
      } else {
        startStoryProgressAnimation(safeIdx, 5000);
      }
    } else {
      revokeActiveStoryObjectUrl();
      startStoryProgressAnimation(safeIdx, 5500);
    }
  }

  function stepStory(delta) {
    if (!window.storiesList.length) return;
    if (delta > 0 && activeStoryIndex >= window.storiesList.length - 1) { closeStory(); return; }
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
    if (videoEl && videoEl.style.display !== "none") { try { videoEl.pause(); } catch (_) {} }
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

  function reopenStoryAfterReply() {
    const idx = lastStoryIndexFromReply;
    setStoryReplyReturn(false);
    if (idx >= 0 && idx < window.storiesList.length) {
      openStoryByIndex(idx);
    }
  }

  async function sendStoryTextReply() {
    const replyInput = document.getElementById("storyReplyInput");
    const text = replyInput ? replyInput.value.trim() : "";
    if (!text) return;
    const story = window.storiesList[activeStoryIndex];
    const returnIndex = activeStoryIndex;
    const storyAuthor = (story && story.user) || (typeof FOUNDER_DISPLAY_NAME === "string" ? FOUNDER_DISPLAY_NAME : "2friend founder");
    const replyMessage = `Story reply: ${text}`;
    if (replyInput) replyInput.value = "";

    setStoryReplyReturn(true, returnIndex);
    closeStory();
    if (typeof navigateTab === "function") navigateTab("chat", document.querySelectorAll(".nav-tab")[3]);
    if (typeof openIgChatThread === "function") openIgChatThread(storyAuthor);
    if (typeof appendChatBubbleForPartner === "function") appendChatBubbleForPartner(storyAuthor, replyMessage, true, true);
    if (typeof sendChatMessage === "function") {
      try { await sendChatMessage(currentUserName(), storyAuthor, replyMessage, storyAuthor); } catch (_) {}
    }
  }

  function closeStory() {
    activeStoryPlaybackSession++;
    if (storyTimer) { clearInterval(storyTimer); storyTimer = null; }
    const videoEl = document.getElementById("storyModalVideo");
    const posterEl = document.getElementById("storyModalPoster");
    if (videoEl) { try { videoEl.pause(); videoEl.removeAttribute("src"); videoEl.load(); } catch (_) {} videoEl.style.display = "none"; }
    if (posterEl) { posterEl.style.display = "none"; posterEl.removeAttribute("src"); }
    revokeActiveStoryObjectUrl();
    const replyOverlay = document.getElementById("storyReplyOverlay");
    const bottomBar = document.getElementById("storyBottomBar");
    if (replyOverlay) replyOverlay.style.display = "none";
    if (bottomBar) bottomBar.style.display = "flex";
    document.getElementById("storyModal")?.classList.remove("open");
    unlockStoryAudioKillSwitch();
    if (typeof syncFeedPlaybackOnScroll === "function") syncFeedPlaybackOnScroll();
  }

  Object.assign(window, {
    initStories, renderStoriesBar, openStoryCreator, closeStoryCreator, handleStoryMediaSelect,
    publishNewStory, openStoryByIndex, stepStory, toggleStoryPlayPause, sendStoryEmojiBurst,
    openChatFromStory, insertEmojiIntoStoryInput, sendStoryTextReply, reopenStoryAfterReply,
    closeStory, pruneExpiredStoriesAutomatically, lockStoryAudioKillSwitch, unlockStoryAudioKillSwitch
  });
})();
