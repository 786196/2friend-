/**
 * 2friend - Production Story System (story.js)
 * Features:
 * - Universal Image Normalization (Canvas -> JPEG)
 * - Universal Video Support (50MB, 60s max, inline playback + fallback)
 * - 24-Hour Auto-Expiry & Cleanup
 * - Firebase Auth Bearer Token Integration
 * - Circular Story Bar + Fullscreen Viewer
 * - Clear, non-disappearing error feedback
 */

(function () {
  "use strict";

  const STORY_CONFIG = {
    MAX_BYTES: 50 * 1024 * 1024, // 50 MB
    MAX_VIDEO_SECONDS: 60,       // 60 seconds
    EXPIRE_MS: 24 * 60 * 60 * 1000, // 24 hours
    IMAGE_MAX_SIDE: 1440,
    IMAGE_QUALITY: 0.85,
    STORAGE_KEY: "2friend_stories_cache_v1",
    WORKER_BASE: window.WORKER_BASE_URL || "https://still-star-01fc.sanchirawat786.workers.dev"
  };

  let activeStories = [];
  let viewerIndex = 0;
  let viewerTimer = null;

  // ---------- 1. UI Helpers (Error / Status) ----------
  function showStoryStatus(msg, isError = false) {
    let el = document.getElementById("storyUploadStatus");
    if (!el) {
      el = document.createElement("div");
      el.id = "storyUploadStatus";
      el.style.cssText =
        "position:fixed;bottom:76px;left:50%;transform:translateX(-50%);" +
        "z-index:99999;max-width:92%;padding:10px 14px;border-radius:10px;" +
        "font-size:12.5px;font-weight:700;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.45);";
      document.body.appendChild(el);
    }
    el.style.background = isError ? "#7f1d1d" : "#14532d";
    el.style.color = "#ffffff";
    el.style.border = isError ? "1px solid #ef4444" : "1px solid #4ade80";
    el.textContent = msg;
    el.style.display = "block";

    // Error होने पर अपने-आप न हटाएं (user tap करके बंद कर सकता है)
    el.onclick = () => { el.style.display = "none"; };
    if (!isError) {
      setTimeout(() => { if (el.textContent === msg) el.style.display = "none"; }, 3500);
    }
  }

  // ---------- 2. Firebase Auth Token Helper ----------
  async function getAuthHeaders() {
    const auth =
      window.firebaseAuth ||
      (typeof firebase !== "undefined" && firebase.apps && firebase.apps.length
        ? firebase.auth()
        : null);
    const user = auth && auth.currentUser;
    if (!user) throw new Error("कृपया पहले लॉगिन करें।");
    const token = await user.getIdToken(true);
    return {
      Authorization: `Bearer ${token}`,
      uid: user.uid,
      displayName:
        typeof window.resolvePublicDisplayName === "function"
          ? window.resolvePublicDisplayName(user.displayName || user.email || "User", user)
          : user.displayName || "User"
    };
  }

  // ---------- 3. Media Normalization (Big-App Style) ----------
  function isImageFile(file) {
    return (
      (file.type && file.type.startsWith("image/")) ||
      /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(file.name || "")
    );
  }

  function isVideoFile(file) {
    return (
      (file.type && file.type.startsWith("video/")) ||
      /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i.test(file.name || "")
    );
  }

  async function normalizeImageToJpeg(file) {
    try {
      let source;
      if (typeof createImageBitmap === "function") {
        source = await createImageBitmap(file);
      } else {
        source = await new Promise((resolve, reject) => {
          const img = new Image();
          const u = URL.createObjectURL(file);
          img.onload = () => { URL.revokeObjectURL(u); resolve(img); };
          img.onerror = (e) => { URL.revokeObjectURL(u); reject(e); };
          img.src = u;
        });
      }

      const w = source.width || source.naturalWidth;
      const h = source.height || source.naturalHeight;
      if (!w || !h) return file;

      const scale = Math.min(1, STORY_CONFIG.IMAGE_MAX_SIDE / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      if (source.close) source.close();

      const blob = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", STORY_CONFIG.IMAGE_QUALITY)
      );
      if (!blob) return file;

      const baseName = (file.name || "story").replace(/\.[^.]+$/, "");
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    } catch {
      // कुछ विशेष HEIC फ़ाइलें ब्राउज़र में decode नहीं होतीं -> मूल फ़ाइल भेजें
      return file;
    }
  }

  function getVideoDuration(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      v.playsInline = true;
      const done = (sec) => {
        URL.revokeObjectURL(url);
        resolve(sec);
      };
      v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : 0);
      v.onerror = () => done(0);
      setTimeout(() => done(0), 5000);
      v.src = url;
    });
  }

  async function prepareStoryFile(file) {
    if (!file) throw new Error("कोई फ़ाइल नहीं चुनी गई।");
    if (file.size > STORY_CONFIG.MAX_BYTES) {
      throw new Error("फ़ाइल 50 MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।");
    }

    if (isImageFile(file)) {
      const normalized = await normalizeImageToJpeg(file);
      return { kind: "image", file: normalized, duration: 5 };
    }

    if (isVideoFile(file)) {
      const duration = await getVideoDuration(file);
      if (duration > STORY_CONFIG.MAX_VIDEO_SECONDS) {
        throw new Error("स्टोरी वीडियो 60 सेकंड से लंबा नहीं हो सकता।");
      }
      return { kind: "video", file, duration: Math.min(duration || 15, STORY_CONFIG.MAX_VIDEO_SECONDS) };
    }

    throw new Error("कृपया फ़ोटो या वीडियो फ़ाइल चुनें।");
  }

  // ---------- 4. 24-Hour Auto-Expiry & Local Cache ----------
  function pruneExpiredStories(list) {
    const now = Date.now();
    return (Array.isArray(list) ? list : []).filter((s) => {
      const exp = s.expiresAt ? Number(s.expiresAt) : Number(s.createdAt || now) + STORY_CONFIG.EXPIRE_MS;
      return exp > now;
    });
  }

  function saveLocalStories(list) {
    try {
      localStorage.setItem(STORY_CONFIG.STORAGE_KEY, JSON.stringify(pruneExpiredStories(list)));
    } catch {}
  }

  function readLocalStories() {
    try {
      const raw = localStorage.getItem(STORY_CONFIG.STORAGE_KEY);
      return raw ? pruneExpiredStories(JSON.parse(raw)) : [];
    } catch {
      return [];
    }
  }

  // ---------- 5. Upload Story to Cloudflare Worker + R2 + D1 ----------
  async function uploadStoryFile(file) {
    try {
      showStoryStatus("स्टोरी तैयार की जा रही है...");
      const auth = await getAuthHeaders();
      const prepared = await prepareStoryFile(file);

      const formData = new FormData();
      formData.append("file", prepared.file);
      formData.append("mediaType", prepared.kind);
      formData.append("duration", String(prepared.duration));
      formData.append("authorName", auth.displayName);
      formData.append("expiresAt", String(Date.now() + STORY_CONFIG.EXPIRE_MS));

      showStoryStatus("स्टोरी अपलोड हो रही है...");
      const res = await fetch(`${STORY_CONFIG.WORKER_BASE}/api/stories`, {
        method: "POST",
        headers: { Authorization: auth.Authorization },
        body: formData
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) throw new Error("लॉगिन सेशन समाप्त हो गया (401)। कृपया दोबारा लॉगिन करें।");
        if (res.status === 413) throw new Error("फ़ाइल 50 MB से बड़ी है (413)।");
        throw new Error(data.error || `अपलोड फेल हुआ (${res.status})।`);
      }

      const newStory = data.story || {
        id: data.id || `st_${Date.now()}`,
        authorName: auth.displayName,
        mediaUrl: data.mediaUrl || data.url,
        mediaType: prepared.kind,
        duration: prepared.duration,
        createdAt: Date.now(),
        expiresAt: Date.now() + STORY_CONFIG.EXPIRE_MS
      };

      activeStories = pruneExpiredStories([newStory, ...activeStories]);
      saveLocalStories(activeStories);
      renderStoriesBar();
      showStoryStatus("✅ स्टोरी अपलोड हो गई (24 घंटे के लिए लाइव)!");
    } catch (err) {
      showStoryStatus(err && err.message ? err.message : "स्टोरी अपलोड में समस्या आई।", true);
    }
  }

  // ---------- 6. Load Stories from Server ----------
  async function loadStories() {
    try {
      const res = await fetch(`${STORY_CONFIG.WORKER_BASE}/api/stories`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const serverStories = Array.isArray(data) ? data : data.stories || [];
        activeStories = pruneExpiredStories(serverStories);
        saveLocalStories(activeStories);
      } else {
        activeStories = readLocalStories();
      }
    } catch {
      activeStories = readLocalStories();
    }
    renderStoriesBar();
  }

  // ---------- 7. Circular Stories Bar ----------
  function ensureHiddenFileInput() {
    let input = document.getElementById("storyHiddenFileInput");
    if (!input) {
      input = document.createElement("input");
      input.id = "storyHiddenFileInput";
      input.type = "file";
      input.accept = "image/*,video/*";
      input.style.display = "none";
      input.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) uploadStoryFile(f);
        e.target.value = "";
      };
      document.body.appendChild(input);
    }
    return input;
  }

  function renderStoriesBar() {
    const bar = document.getElementById("storiesBarContainer");
    if (!bar) return;
    activeStories = pruneExpiredStories(activeStories);

    bar.innerHTML = "";

    // "Your Story" (+ Button)
    const addItem = document.createElement("div");
    addItem.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:4px;cursor:pointer;flex:0 0 auto;";
    addItem.innerHTML = `
      <div style="position:relative;width:62px;height:62px;border-radius:50%;border:2px dashed #4ade80;display:flex;align-items:center;justify-content:center;background:#181b24;color:#fff;font-size:24px;">+</div>
      <span style="font-size:11px;color:#e5e7eb;max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Your story</span>
    `;
    addItem.onclick = () => ensureHiddenFileInput().click();
    bar.appendChild(addItem);

    // Other circular stories
    activeStories.forEach((story, idx) => {
      const item = document.createElement("div");
      item.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:4px;cursor:pointer;flex:0 0 auto;";

      const thumb =
        story.mediaType === "video"
          ? `<video src="${story.mediaUrl}#t=0.5" muted playsinline preload="metadata" style="width:100%;height:100%;object-fit:cover;border-radius:50%;"></video>`
          : `<img src="${story.mediaUrl}" alt="story" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.opacity='0.3'">`;

      item.innerHTML = `
        <div style="width:62px;height:62px;border-radius:50%;padding:2px;background:linear-gradient(45deg,#1877f2,#4ade80);">
          <div style="width:100%;height:100%;border-radius:50%;overflow:hidden;background:#000;">${thumb}</div>
        </div>
        <span style="font-size:11px;color:#e5e7eb;max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${story.authorName || "User"}</span>
      `;
      item.onclick = () => openStoryViewer(idx);
      bar.appendChild(item);
    });
  }

  // ---------- 8. Fullscreen Story Viewer ----------
  function closeStoryViewer() {
    if (viewerTimer) clearTimeout(viewerTimer);
    const modal = document.getElementById("storyViewerOverlay");
    if (modal) modal.remove();
  }

  function openStoryViewer(index) {
    activeStories = pruneExpiredStories(activeStories);
    if (!activeStories.length || !activeStories[index]) return;
    viewerIndex = index;
    const story = activeStories[viewerIndex];

    closeStoryViewer();

    const overlay = document.createElement("div");
    overlay.id = "storyViewerOverlay";
    overlay.style.cssText =
      "position:fixed;inset:0;background:#000;z-index:99998;display:flex;flex-direction:column;justify-content:center;align-items:center;";

    const header = document.createElement("div");
    header.style.cssText =
      "position:absolute;top:0;left:0;right:0;padding:14px 16px;display:flex;justify-content:space-between;align-items:center;background:linear-gradient(to bottom,rgba(0,0,0,.75),transparent);z-index:2;";
    header.innerHTML = `
      <div style="color:#fff;font-size:13.5px;font-weight:700;">${story.authorName || "User"} • <span style="font-weight:400;color:#d1d5db;">24h</span></div>
      <button id="closeStoryViewerBtn" style="background:none;border:none;color:#fff;font-size:22px;cursor:pointer;">✕</button>
    `;
    overlay.appendChild(header);

    const mediaBox = document.createElement("div");
    mediaBox.style.cssText = "width:100%;height:100%;display:flex;align-items:center;justify-content:center;position:relative;";

    if (story.mediaType === "video") {
      const video = document.createElement("video");
      video.src = story.mediaUrl;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute("webkit-playsinline", "");
      video.controls = true;
      video.preload = "metadata";
      video.style.cssText = "max-width:100%;max-height:100%;object-fit:contain;background:#000;";
      video.onerror = () => {
        showStoryStatus("यह वीडियो फ़ॉर्मेट आपके फ़ोन/ब्राउज़र में सपोर्ट नहीं है।", true);
      };
      video.onended = () => {
        if (viewerIndex + 1 < activeStories.length) openStoryViewer(viewerIndex + 1);
        else closeStoryViewer();
      };
      mediaBox.appendChild(video);
    } else {
      const img = document.createElement("img");
      img.src = story.mediaUrl;
      img.alt = "2friend story";
      img.style.cssText = "max-width:100%;max-height:100%;object-fit:contain;background:#000;";
      img.onerror = () => {
        showStoryStatus("फ़ोटो लोड नहीं हो सकी।", true);
      };
      mediaBox.appendChild(img);

      viewerTimer = setTimeout(() => {
        if (viewerIndex + 1 < activeStories.length) openStoryViewer(viewerIndex + 1);
        else closeStoryViewer();
      }, (Number(story.duration) || 5) * 1000);
    }

    overlay.appendChild(mediaBox);
    document.body.appendChild(overlay);
    document.getElementById("closeStoryViewerBtn").onclick = closeStoryViewer;
  }

  // ---------- 9. Auto-Init & Periodic 24h Cleanup ----------
  window.loadStories = loadStories;
  window.uploadStoryFile = uploadStoryFile;

  document.addEventListener("DOMContentLoaded", () => {
    loadStories();
    // हर 5 मिनट में 24 घंटे से पुरानी स्टोरीज़ हटाएँ
    setInterval(() => {
      const before = activeStories.length;
      activeStories = pruneExpiredStories(activeStories);
      if (activeStories.length !== before) {
        saveLocalStories(activeStories);
        renderStoriesBar();
      }
    }, 5 * 60 * 1000);
  });
})();
