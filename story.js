/* 2friend story.js — complete story module with auto-mounted stories bar */
(function () {
  'use strict';

  const DEFAULT_WORKER_URL = 'https://still-star-01fc.sanchirawat786.workers.dev';
  const STORY_TTL_MS = 24 * 60 * 60 * 1000;
  const MAX_STORY_BYTES = 50 * 1024 * 1024;
  const LOCAL_STORIES_KEY = 'twofriend_local_stories_v1';
  const LOCAL_STORY_LIKES_KEY = 'twofriend_story_likes_v1';
  const LOCAL_STORY_VIEWS_KEY = 'twofriend_story_views_v1';

  const state = {
    groups: [],
    activeGroupIndex: 0,
    activeStoryIndex: 0,
    timerId: null,
    rafId: null,
    startedAt: 0,
    durationMs: 6500,
    isPaused: false,
    isUploading: false,
    isPickingFile: false,
    viewerOpen: false,
    menuOpen: false,
    pendingStoryInput: null,
    likesMap: loadJsonMap(LOCAL_STORY_LIKES_KEY),
    viewsMap: loadJsonMap(LOCAL_STORY_VIEWS_KEY)
  };

  function loadJsonMap(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveJsonMap(key, map) {
    try {
      localStorage.setItem(key, JSON.stringify(map || {}));
    } catch (_) {}
  }

  function getWorkerBase() {
    const base = window.WORKER_BASE_URL || window.API_BASE || DEFAULT_WORKER_URL;
    return String(base).replace(/\/+$/, '');
  }

  function formatCompactCount(value) {
    const num = Math.max(0, Number(value) || 0);
    if (num < 1000) return String(Math.floor(num));
    if (num < 1000000) {
      const k = num / 1000;
      const rounded = Math.floor(k * 10) / 10;
      return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '')) + 'K';
    }
    const m = num / 1000000;
    const roundedM = Math.floor(m * 10) / 10;
    return (Number.isInteger(roundedM) ? String(roundedM) : roundedM.toFixed(1).replace(/\.0$/, '')) + 'M';
  }

  function getAuthUser() {
    try {
      if (window.firebaseAuth && window.firebaseAuth.currentUser) return window.firebaseAuth.currentUser;
    } catch (_) {}
    try {
      if (window.auth && window.auth.currentUser) return window.auth.currentUser;
    } catch (_) {}
    return null;
  }

  async function waitForAuthUser(timeoutMs = 1500) {
    const existing = getAuthUser();
    if (existing) return existing;

    const authObj = window.firebaseAuth || window.auth;
    if (!authObj || typeof authObj.onAuthStateChanged !== 'function') return null;

    return new Promise((resolve) => {
      let settled = false;
      const finish = (u) => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        try { unsub(); } catch (_) {}
        resolve(u || null);
      };
      const t = setTimeout(() => finish(getAuthUser()), timeoutMs);
      let unsub = () => {};
      try {
        unsub = authObj.onAuthStateChanged((u) => {
          if (u) finish(u);
        });
      } catch (_) {
        finish(getAuthUser());
      }
    });
  }

  function getCurrentActorId() {
    const user = getAuthUser();
    if (user && user.uid) return String(user.uid);
    try {
      const saved = localStorage.getItem('twofriend_actor_id');
      if (saved) return saved;
      const generated = 'guest_' + Math.random().toString(36).slice(2, 12);
      localStorage.setItem('twofriend_actor_id', generated);
      return generated;
    } catch (_) {
      return 'guest_user';
    }
  }

  async function getAuthHeaders() {
    const headers = {};
    const user = getAuthUser();
    if (user && typeof user.getIdToken === 'function') {
      try {
        const token = await user.getIdToken();
        if (token) headers.Authorization = 'Bearer ' + token;
      } catch (_) {}
    }
    const actorId = getCurrentActorId();
    if (actorId) headers['X-Actor-Id'] = actorId;
    return headers;
  }

  function getCurrentDisplayName() {
    if (typeof window.resolvePublicDisplayName === 'function') {
      try {
        const n = window.resolvePublicDisplayName();
        if (n && String(n).trim()) return String(n).trim();
      } catch (_) {}
    }
    const user = getAuthUser();
    if (user && user.displayName) return String(user.displayName).trim();
    return '2friend founder';
  }

  function isOwnStory(story) {
    if (!story) return false;
    const actorId = getCurrentActorId();
    const ownerIds = [
      story.ownerId,
      story.owner_id,
      story.authorUid,
      story.author_uid,
      story.userId,
      story.user_id,
      story.uid
    ].filter(Boolean).map(String);
    if (ownerIds.includes(String(actorId))) return true;
    const user = getAuthUser();
    if (user && user.uid && ownerIds.includes(String(user.uid))) return true;
    return false;
  }

  /* ================= HOME FEED VIDEO & AUDIO LOCK ================= */

  function lockHomeFeedPlayback(reason) {
    window.__twoFriendStoryLock = true;
    window.__twoFriendStoryLockReason = reason || 'story';

    const container = document.getElementById('reelsFeedContainer') || document.body;
    container.querySelectorAll('video').forEach((video) => {
      try {
        video.muted = true;
        video.volume = 0;
        if (!video.paused) video.pause();
      } catch (_) {}
    });

    document.querySelectorAll('audio').forEach((audio) => {
      try {
        audio.muted = true;
        if (!audio.paused) audio.pause();
      } catch (_) {}
    });
  }

  function unlockHomeFeedPlayback() {
    if (state.viewerOpen || state.isUploading || state.isPickingFile) return;
    window.__twoFriendStoryLock = false;
    window.__twoFriendStoryLockReason = '';
    if (typeof window.syncFeedPlaybackOnScroll === 'function') {
      try { window.syncFeedPlaybackOnScroll(); } catch (_) {}
    }
  }

  function showToast(msg) {
    if (typeof window.showToast === 'function' && window.showToast !== showToast) {
      try {
        window.showToast(msg);
        return;
      } catch (_) {}
    }
    let toast = document.getElementById('storyToastBox');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'storyToastBox';
      toast.style.cssText = [
        'position:fixed',
        'bottom:84px',
        'left:50%',
        'transform:translateX(-50%)',
        'background:rgba(15,23,42,0.94)',
        'color:#fff',
        'padding:10px 16px',
        'border-radius:999px',
        'font-size:13px',
        'z-index:100000',
        'pointer-events:none',
        'max-width:88vw',
        'text-align:center',
        'box-shadow:0 8px 24px rgba(0,0,0,0.35)'
      ].join(';');
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.opacity = '1';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      toast.style.opacity = '0';
    }, 2400);
  }

  /* ================= STORY STORAGE & NORMALIZATION ================= */

  function readLocalStories() {
    const now = Date.now();
    const list = loadJsonMap(LOCAL_STORIES_KEY);
    const items = Array.isArray(list.items) ? list.items : [];
    const valid = items.filter((s) => {
      const created = Number(s.createdAt || s.created_at || 0);
      return created > 0 && now - created < STORY_TTL_MS;
    });
    if (valid.length !== items.length) {
      saveJsonMap(LOCAL_STORIES_KEY, { items: valid });
    }
    return valid;
  }

  function writeLocalStory(story) {
    const current = readLocalStories().filter((x) => x.id !== story.id);
    current.unshift(story);
    saveJsonMap(LOCAL_STORIES_KEY, { items: current.slice(0, 60) });
  }

  function removeLocalStory(storyId) {
    const current = readLocalStories().filter((x) => x.id !== storyId);
    saveJsonMap(LOCAL_STORIES_KEY, { items: current });
  }

  function normalizeStoryItem(raw) {
    const id = String(raw.id || raw.story_id || raw.key || ('st_' + Math.random().toString(36).slice(2, 10)));
    const createdAt = Number(raw.createdAt || raw.created_at || Date.now());
    const mediaUrl = raw.mediaUrl || raw.media_url || raw.videoUrl || raw.video_url || raw.url || '';
    const isVideo = Boolean(
      raw.isVideo ||
      raw.mediaType === 'video' ||
      raw.media_type === 'video' ||
      /\.(mp4|webm|mov|m4v)(\?|$)/i.test(mediaUrl)
    );
    const ownerId = String(
      raw.ownerId || raw.owner_id || raw.authorUid || raw.author_uid || raw.userId || raw.user_id || raw.uid || ''
    );
    const authorName = String(raw.authorName || raw.author_name || raw.displayName || raw.userName || '2friend founder');
    const avatarUrl = raw.avatarUrl || raw.avatar_url || raw.userAvatar || '';

    const serverLikes = Number(raw.likesCount ?? raw.likes_count ?? raw.likes ?? 0) || 0;
    const localLikeEntry = state.likesMap[id];
    const liked = typeof raw.viewerLiked === 'boolean'
      ? raw.viewerLiked
      : Boolean(localLikeEntry && localLikeEntry.liked);
    const likesCount = Math.max(serverLikes, Number(localLikeEntry && localLikeEntry.count) || 0);

    const serverViews = Number(raw.viewsCount ?? raw.views_count ?? raw.views ?? 0) || 0;
    const localViewEntry = state.viewsMap[id];
    const viewerList = Array.isArray(raw.viewers) && raw.viewers.length
      ? raw.viewers
      : (localViewEntry && Array.isArray(localViewEntry.viewers) ? localViewEntry.viewers : []);
    const viewsCount = Math.max(serverViews, viewerList.length, Number(localViewEntry && localViewEntry.count) || 0);

    return {
      id,
      ownerId,
      authorName,
      avatarUrl,
      mediaUrl,
      isVideo,
      createdAt,
      likesCount,
      liked,
      viewsCount,
      viewers: viewerList
    };
  }

  function groupStories(stories) {
    const now = Date.now();
    const active = stories.filter((s) => s.mediaUrl && now - s.createdAt < STORY_TTL_MS);
    const map = new Map();

    for (const st of active) {
      const key = st.ownerId || st.authorName;
      if (!map.has(key)) {
        map.set(key, {
          ownerId: st.ownerId,
          authorName: st.authorName,
          avatarUrl: st.avatarUrl,
          isOwn: isOwnStory(st),
          items: []
        });
      }
      const g = map.get(key);
      if (isOwnStory(st)) g.isOwn = true;
      g.items.push(st);
    }

    const groups = Array.from(map.values()).map((g) => {
      g.items.sort((a, b) => a.createdAt - b.createdAt);
      return g;
    });

    groups.sort((a, b) => {
      if (a.isOwn && !b.isOwn) return -1;
      if (!a.isOwn && b.isOwn) return 1;
      const aLatest = a.items[a.items.length - 1]?.createdAt || 0;
      const bLatest = b.items[b.items.length - 1]?.createdAt || 0;
      return bLatest - aLatest;
    });

    return groups;
  }

  /* ================= NETWORK SYNC ================= */

  async function loadStories() {
    ensureStoriesBar();
    const localItems = readLocalStories().map(normalizeStoryItem);
    let remoteItems = [];

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(getWorkerBase() + '/api/stories', { headers });
      if (res.ok) {
        const data = await res.json();
        const rawList = Array.isArray(data) ? data : (data.stories || data.items || []);
        remoteItems = rawList.map(normalizeStoryItem);
      }
    } catch (_) {}

    const mergedMap = new Map();
    for (const item of remoteItems) mergedMap.set(item.id, item);
    for (const item of localItems) {
      if (!mergedMap.has(item.id)) {
        mergedMap.set(item.id, item);
      } else {
        const existing = mergedMap.get(item.id);
        existing.likesCount = Math.max(existing.likesCount, item.likesCount);
        existing.viewsCount = Math.max(existing.viewsCount, item.viewsCount);
      }
    }

    state.groups = groupStories(Array.from(mergedMap.values()));
    renderStoriesBar();
    return state.groups;
  }

  async function recordStoryView(story) {
    if (!story || !story.id) return;
    const actorId = getCurrentActorId();
    const actorName = getCurrentDisplayName();

    const entry = state.viewsMap[story.id] || { count: story.viewsCount || 0, viewers: [], viewerIds: [] };
    entry.viewerIds = Array.isArray(entry.viewerIds) ? entry.viewerIds : [];
    entry.viewers = Array.isArray(entry.viewers) ? entry.viewers : [];

    if (!entry.viewerIds.includes(actorId)) {
      entry.viewerIds.push(actorId);
      entry.viewers.unshift({ id: actorId, name: actorName, viewedAt: Date.now() });
      entry.count = Math.max(Number(story.viewsCount) || 0, entry.viewerIds.length);
      state.viewsMap[story.id] = entry;
      saveJsonMap(LOCAL_STORY_VIEWS_KEY, state.viewsMap);
    }

    story.viewsCount = Math.max(story.viewsCount || 0, entry.count);
    story.viewers = entry.viewers;

    try {
      const headers = await getAuthHeaders();
      headers['Content-Type'] = 'application/json';
      const res = await fetch(getWorkerBase() + '/api/stories/' + encodeURIComponent(story.id) + '/view', {
        method: 'POST',
        headers,
        body: JSON.stringify({ viewerId: actorId, viewerName: actorName })
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.viewsCount === 'number') {
          story.viewsCount = Math.max(story.viewsCount, data.viewsCount);
          entry.count = story.viewsCount;
          state.viewsMap[story.id] = entry;
          saveJsonMap(LOCAL_STORY_VIEWS_KEY, state.viewsMap);
        }
      }
    } catch (_) {}
  }

  async function toggleStoryLike(story) {
    if (!story || !story.id) return;
    const nextLiked = !story.liked;
    story.liked = nextLiked;
    story.likesCount = Math.max(0, (Number(story.likesCount) || 0) + (nextLiked ? 1 : -1));

    state.likesMap[story.id] = { liked: story.liked, count: story.likesCount };
    saveJsonMap(LOCAL_STORY_LIKES_KEY, state.likesMap);
    updateViewerMeta(story);

    try {
      const headers = await getAuthHeaders();
      headers['Content-Type'] = 'application/json';
      const res = await fetch(getWorkerBase() + '/api/stories/' + encodeURIComponent(story.id) + '/like', {
        method: 'POST',
        headers,
        body: JSON.stringify({ liked: story.liked, actorId: getCurrentActorId() })
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.likesCount === 'number') {
          story.likesCount = Math.max(0, data.likesCount);
          state.likesMap[story.id] = { liked: story.liked, count: story.likesCount };
          saveJsonMap(LOCAL_STORY_LIKES_KEY, state.likesMap);
          updateViewerMeta(story);
        }
      }
    } catch (_) {}
  }

  /* ================= STORY UPLOAD (ALL USERS) ================= */

  function openStoryPicker() {
    if (state.isUploading) {
      showToast('स्टोरी अपलोड हो रही है...');
      return;
    }
    lockHomeFeedPlayback('story_pick');
    state.isPickingFile = true;

    let input = state.pendingStoryInput;
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*,video/mp4,video/webm,video/quicktime';
      input.style.display = 'none';
      document.body.appendChild(input);
      state.pendingStoryInput = input;
    }

    input.value = '';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      state.isPickingFile = false;
      if (!file) {
        unlockHomeFeedPlayback();
        return;
      }
      await uploadStoryFile(file);
    };

    try {
      input.click();
    } catch (_) {
      state.isPickingFile = false;
      unlockHomeFeedPlayback();
      showToast('फ़ाइल सेलेक्टर नहीं खुल सका।');
    }
  }

  async function uploadStoryFile(file) {
    if (!file) return;
    if (file.size > MAX_STORY_BYTES) {
      unlockHomeFeedPlayback();
      showToast('स्टोरी 50 MB से बड़ी नहीं होनी चाहिए।');
      return;
    }

    state.isUploading = true;
    lockHomeFeedPlayback('story_upload');
    showToast('स्टोरी अपलोड हो रही है...');

    await waitForAuthUser(1200);
    const user = getAuthUser();
    const actorId = getCurrentActorId();
    const authorName = getCurrentDisplayName();
    const isVideo = /^video\//i.test(file.type) || /\.(mp4|webm|mov|m4v)$/i.test(file.name);

    const localStory = normalizeStoryItem({
      id: 'st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      ownerId: actorId,
      authorUid: (user && user.uid) || actorId,
      authorName,
      avatarUrl: (user && user.photoURL) || '',
      mediaUrl: URL.createObjectURL(file),
      isVideo,
      createdAt: Date.now(),
      likesCount: 0,
      liked: false,
      viewsCount: 0,
      viewers: []
    });

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('is_story', '1');
      formData.append('ownerId', actorId);
      formData.append('authorName', authorName);
      formData.append('mediaType', isVideo ? 'video' : 'image');

      const headers = await getAuthHeaders();
      const res = await fetch(getWorkerBase() + '/api/stories', {
        method: 'POST',
        headers,
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        const saved = normalizeStoryItem({
          ...localStory,
          ...data,
          id: data.id || data.story_id || localStory.id,
          mediaUrl: data.mediaUrl || data.media_url || data.url || localStory.mediaUrl,
          ownerId: data.ownerId || data.owner_id || actorId
        });
        writeLocalStory(saved);
        showToast('स्टोरी डल गई।');
      } else {
        writeLocalStory(localStory);
        showToast('स्टोरी लोकल में सेव हुई; सर्वर सिंक बाद में होगा।');
      }
    } catch (_) {
      writeLocalStory(localStory);
      showToast('ऑफ़लाइन/नेटवर्क कारण से स्टोरी लोकल में सेव हुई।');
    } finally {
      state.isUploading = false;
      await loadStories();
      unlockHomeFeedPlayback();
    }
  }

  /* ================= AUTO-MOUNTED STORIES BAR ================= */

  function ensureStoriesBar() {
    let bar =
      document.getElementById('storiesBar') ||
      document.getElementById('storyStrip') ||
      document.querySelector('[data-stories-bar]');

    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'storiesBar';
      bar.setAttribute('data-stories-bar', '1');
      bar.style.cssText = [
        'position:fixed',
        'top:106px',
        'left:0',
        'right:0',
        'display:flex',
        'align-items:center',
        'gap:10px',
        'padding:6px 12px',
        'overflow-x:auto',
        'background:rgba(10,12,18,0.72)',
        'backdrop-filter:blur(8px)',
        'z-index:45',
        'scrollbar-width:none'
      ].join(';');

      const feed = document.getElementById('reelsFeedContainer');
      if (feed && feed.parentNode) {
        feed.parentNode.insertBefore(bar, feed);
      } else {
        document.body.appendChild(bar);
      }
    }

    bar.style.display = 'flex';
    return bar;
  }

  function formatHoursAgo(createdAt) {
    const hrs = Math.max(1, Math.floor((Date.now() - createdAt) / 3600000));
    return hrs >= 24 ? '24h' : hrs + 'h';
  }

  function renderStoriesBar() {
    const bar = ensureStoriesBar();
    const parts = [];

    parts.push(`
      <button type="button" class="story-tile story-create-tile" data-action="create-story" style="display:inline-flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:#fff;cursor:pointer;flex:0 0 auto;width:64px;">
        <span style="width:52px;height:52px;border-radius:999px;border:2px dashed #38bdf8;display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(56,189,248,0.16);">+</span>
        <span style="font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:62px;">Your story</span>
      </button>
    `);

    state.groups.forEach((group, gIdx) => {
      const latest = group.items[group.items.length - 1];
      const ringColor = group.isOwn ? '#22c55e' : '#ec4899';
      const label = group.isOwn ? 'Your story' : (group.authorName || 'User');
      const thumb = group.avatarUrl || (latest && !latest.isVideo ? latest.mediaUrl : '');

      parts.push(`
        <button type="button" class="story-tile" data-group-index="${gIdx}" style="display:inline-flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:#fff;cursor:pointer;flex:0 0 auto;width:64px;">
          <span style="width:52px;height:52px;border-radius:999px;padding:2px;background:${ringColor};display:flex;align-items:center;justify-content:center;overflow:hidden;">
            ${
              thumb
                ? `<img src="${escapeAttr(thumb)}" alt="" style="width:100%;height:100%;border-radius:999px;object-fit:cover;background:#111;">`
                : `<span style="width:100%;height:100%;border-radius:999px;background:#1e293b;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px;">${escapeHtml(label.slice(0, 1).toUpperCase())}</span>`
            }
          </span>
          <span style="font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:62px;">${escapeHtml(label)}</span>
        </button>
      `);
    });

    bar.innerHTML = parts.join('');
    bar.querySelectorAll('[data-action="create-story"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        openStoryPicker();
      });
    });
    bar.querySelectorAll('.story-tile[data-group-index]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const idx = Number(el.getAttribute('data-group-index')) || 0;
        openStoryViewer(idx, 0);
      });
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
  }

  /* ================= STORY VIEWER & 3-DOT MENU ================= */

  function ensureViewerDom() {
    let overlay = document.getElementById('storyViewerOverlay');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'storyViewerOverlay';
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'background:#000',
      'color:#fff',
      'z-index:99990',
      'display:none',
      'flex-direction:column',
      'justify-content:space-between',
      'user-select:none'
    ].join(';');

    overlay.innerHTML = `
      <div id="storyProgressRow" style="display:flex;gap:4px;padding:10px 10px 6px;position:relative;z-index:4;"></div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 12px;position:relative;z-index:4;">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <img id="storyAuthorAvatar" src="" alt="" style="width:36px;height:36px;border-radius:999px;object-fit:cover;background:#222;">
          <div style="display:flex;flex-direction:column;line-height:1.2;">
            <span id="storyAuthorName" style="font-weight:600;font-size:14px;"></span>
            <span id="storyTimeAgo" style="font-size:11px;opacity:0.8;"></span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button id="storyMenuBtn" type="button" aria-label="More options" style="width:34px;height:34px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:18px;cursor:pointer;">•••</button>
          <button id="storyCloseBtn" type="button" aria-label="Close" style="width:34px;height:34px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:18px;cursor:pointer;">✕</button>
        </div>
      </div>

      <div id="storyMediaStage" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;overflow:hidden;z-index:1;"></div>

      <div style="position:relative;z-index:4;padding:14px 14px 22px;display:flex;align-items:center;justify-content:space-between;background:linear-gradient(to top,rgba(0,0,0,0.72),transparent);">
        <div id="storyViewsBox" style="font-size:13px;font-weight:600;display:none;cursor:pointer;"></div>
        <button id="storyLikeBtn" type="button" style="margin-left:auto;display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:14px;font-weight:600;cursor:pointer;">
          <span id="storyLikeIcon">♡</span>
          <span id="storyLikeCount">0</span>
        </button>
      </div>

      <div id="storyMenuSheet" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:99999;align-items:flex-end;">
        <div style="width:100%;background:#18181b;color:#fff;border-radius:18px 18px 0 0;padding:14px 12px 24px;display:flex;flex-direction:column;gap:6px;">
          <button type="button" data-menu="create" style="text-align:left;padding:12px;border:0;background:rgba(255,255,255,0.06);color:#fff;border-radius:10px;font-size:14px;cursor:pointer;">Create a story</button>
          <button type="button" data-menu="share" style="text-align:left;padding:12px;border:0;background:rgba(255,255,255,0.06);color:#fff;border-radius:10px;font-size:14px;cursor:pointer;">Share this story</button>
          <button type="button" data-menu="copy" style="text-align:left;padding:12px;border:0;background:rgba(255,255,255,0.06);color:#fff;border-radius:10px;font-size:14px;cursor:pointer;">Copy link</button>
          <button type="button" data-menu="delete" style="display:none;text-align:left;padding:12px;border:0;background:rgba(239,68,68,0.18);color:#fca5a5;border-radius:10px;font-size:14px;cursor:pointer;">Delete story</button>
          <button type="button" data-menu="report" style="text-align:left;padding:12px;border:0;background:rgba(255,255,255,0.06);color:#fff;border-radius:10px;font-size:14px;cursor:pointer;">Report story</button>
          <button type="button" data-menu="close" style="text-align:center;padding:12px;border:0;background:transparent;color:#94a3b8;font-size:14px;cursor:pointer;">Cancel</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    overlay.querySelector('#storyCloseBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      closeStoryViewer();
    });

    overlay.querySelector('#storyMenuBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      openStoryMenu();
    });

    overlay.querySelector('#storyLikeBtn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const story = getCurrentStory();
      if (story) await toggleStoryLike(story);
    });

    overlay.querySelector('#storyViewsBox').addEventListener('click', (e) => {
      e.stopPropagation();
      const story = getCurrentStory();
      if (!story || !isOwnStory(story)) return;
      const names = (story.viewers || []).map((v) => v.name || v.id).filter(Boolean);
      const text = names.length ? 'देखा: ' + names.slice(0, 15).join(', ') : 'कुल व्यूज़: ' + formatCompactCount(story.viewsCount || 0);
      showToast(text);
    });

    overlay.querySelector('#storyMediaStage').addEventListener('click', (e) => {
      if (state.menuOpen) return;
      const rect = overlay.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (x < rect.width * 0.3) prevStory();
      else nextStory();
    });

    const sheet = overlay.querySelector('#storyMenuSheet');
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) {
        closeStoryMenu();
        return;
      }
      const btn = e.target.closest('[data-menu]');
      if (!btn) return;
      handleMenuAction(btn.getAttribute('data-menu'));
    });

    return overlay;
  }

  function getCurrentStory() {
    const group = state.groups[state.activeGroupIndex];
    if (!group) return null;
    return group.items[state.activeStoryIndex] || null;
  }

  function openStoryMenu() {
    const overlay = ensureViewerDom();
    const story = getCurrentStory();
    const sheet = overlay.querySelector('#storyMenuSheet');
    const delBtn = sheet.querySelector('[data-menu="delete"]');
    delBtn.style.display = story && isOwnStory(story) ? 'block' : 'none';
    state.menuOpen = true;
    pauseStoryTimer();
    sheet.style.display = 'flex';
  }

  function closeStoryMenu() {
    const overlay = document.getElementById('storyViewerOverlay');
    if (!overlay) return;
    const sheet = overlay.querySelector('#storyMenuSheet');
    if (sheet) sheet.style.display = 'none';
    state.menuOpen = false;
    if (state.viewerOpen) resumeStoryTimer();
  }

  async function handleMenuAction(action) {
    const story = getCurrentStory();
    closeStoryMenu();

    if (action === 'create') {
      closeStoryViewer();
      openStoryPicker();
      return;
    }
    if (action === 'share') {
      const url = window.location.href;
      if (navigator.share) {
        try {
          await navigator.share({ title: '2friend Story', url });
          return;
        } catch (_) {}
      }
      try {
        await navigator.clipboard.writeText(url);
        showToast('लिंक कॉपी हो गया।');
      } catch (_) {
        showToast(url);
      }
      return;
    }
    if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast('लिंक कॉपी हो गया।');
      } catch (_) {
        showToast('लिंक कॉपी नहीं हो सका।');
      }
      return;
    }
    if (action === 'delete' && story && isOwnStory(story)) {
      removeLocalStory(story.id);
      try {
        const headers = await getAuthHeaders();
        await fetch(getWorkerBase() + '/api/stories/' + encodeURIComponent(story.id), {
          method: 'DELETE',
          headers
        });
      } catch (_) {}
      showToast('स्टोरी हटा दी गई।');
      closeStoryViewer();
      await loadStories();
      return;
    }
    if (action === 'report' && story) {
      try {
        const headers = await getAuthHeaders();
        headers['Content-Type'] = 'application/json';
        await fetch(getWorkerBase() + '/api/stories/' + encodeURIComponent(story.id) + '/report', {
          method: 'POST',
          headers,
          body: JSON.stringify({ actorId: getCurrentActorId() })
        });
      } catch (_) {}
      showToast('रिपोर्ट दर्ज हो गई।');
    }
  }

  function updateViewerMeta(story) {
    const overlay = document.getElementById('storyViewerOverlay');
    if (!overlay || !story) return;

    const group = state.groups[state.activeGroupIndex];
    const avatar = overlay.querySelector('#storyAuthorAvatar');
    const nameEl = overlay.querySelector('#storyAuthorName');
    const timeEl = overlay.querySelector('#storyTimeAgo');
    const viewsBox = overlay.querySelector('#storyViewsBox');
    const likeIcon = overlay.querySelector('#storyLikeIcon');
    const likeCount = overlay.querySelector('#storyLikeCount');

    nameEl.textContent = (group && group.isOwn) ? 'Your story' : (story.authorName || '2friend founder');
    timeEl.textContent = formatHoursAgo(story.createdAt);

    if (story.avatarUrl) {
      avatar.src = story.avatarUrl;
      avatar.style.display = 'block';
    } else {
      avatar.removeAttribute('src');
      avatar.style.display = 'none';
    }

    if (isOwnStory(story)) {
      viewsBox.style.display = 'inline-flex';
      viewsBox.textContent = '👁 ' + formatCompactCount(story.viewsCount || 0) + ' views';
    } else {
      viewsBox.style.display = 'none';
      viewsBox.textContent = '';
    }

    likeIcon.textContent = story.liked ? '♥' : '♡';
    likeIcon.style.color = story.liked ? '#f43f5e' : '#fff';
    likeCount.textContent = formatCompactCount(story.likesCount || 0);
  }

  function renderProgressBars(group, activeIdx) {
    const overlay = document.getElementById('storyViewerOverlay');
    if (!overlay) return;
    const row = overlay.querySelector('#storyProgressRow');
    row.innerHTML = group.items
      .map((_, i) => {
        const fill = i < activeIdx ? '100%' : '0%';
        return `
          <div style="flex:1;height:3px;background:rgba(255,255,255,0.32);border-radius:999px;overflow:hidden;">
            <div data-prog="${i}" style="width:${fill};height:100%;background:#fff;"></div>
          </div>
        `;
      })
      .join('');
  }

  function clearTimers() {
    clearTimeout(state.timerId);
    cancelAnimationFrame(state.rafId);
    state.timerId = null;
    state.rafId = null;
  }

  function pauseStoryTimer() {
    state.isPaused = true;
    clearTimers();
    const stage = document.getElementById('storyMediaStage');
    const vid = stage && stage.querySelector('video');
    if (vid) {
      try { vid.pause(); } catch (_) {}
    }
  }

  function resumeStoryTimer() {
    if (!state.viewerOpen || state.menuOpen) return;
    state.isPaused = false;
    const stage = document.getElementById('storyMediaStage');
    const vid = stage && stage.querySelector('video');
    if (vid) {
      try { vid.play().catch(() => {}); } catch (_) {}
    }
    startProgressLoop(state.durationMs);
  }

  function startProgressLoop(durationMs) {
    clearTimers();
    state.durationMs = durationMs;
    state.startedAt = performance.now();

    const tick = (now) => {
      if (!state.viewerOpen || state.isPaused || state.menuOpen) return;
      const elapsed = now - state.startedAt;
      const pct = Math.min(100, (elapsed / state.durationMs) * 100);
      const bar = document.querySelector('#storyProgressRow [data-prog="' + state.activeStoryIndex + '"]');
      if (bar) bar.style.width = pct.toFixed(1) + '%';

      if (elapsed >= state.durationMs) {
        nextStory();
        return;
      }
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  async function showActiveStory() {
    const overlay = ensureViewerDom();
    const group = state.groups[state.activeGroupIndex];
    if (!group || !group.items.length) {
      closeStoryViewer();
      return;
    }

    const story = group.items[state.activeStoryIndex];
    if (!story) {
      closeStoryViewer();
      return;
    }

    lockHomeFeedPlayback('story_view');
    renderProgressBars(group, state.activeStoryIndex);
    updateViewerMeta(story);

    const stage = overlay.querySelector('#storyMediaStage');
    stage.innerHTML = '';

    if (story.isVideo) {
      const vid = document.createElement('video');
      vid.src = story.mediaUrl;
      vid.playsInline = true;
      vid.autoplay = true;
      vid.controls = false;
      vid.muted = false;
      vid.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;';
      vid.addEventListener('loadedmetadata', () => {
        const dur = Number.isFinite(vid.duration) && vid.duration > 0
          ? Math.min(30000, vid.duration * 1000)
          : 12000;
        startProgressLoop(dur);
      });
      vid.addEventListener('ended', () => nextStory());
      stage.appendChild(vid);
      vid.play().catch(() => {
        vid.muted = true;
        vid.play().catch(() => {});
      });
      startProgressLoop(12000);
    } else {
      const img = document.createElement('img');
      img.src = story.mediaUrl;
      img.alt = '';
      img.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;';
      stage.appendChild(img);
      startProgressLoop(6500);
    }

    await recordStoryView(story);
    updateViewerMeta(story);
  }

  function openStoryViewer(groupIndex = 0, storyIndex = 0) {
    if (!state.groups.length) return;
    state.activeGroupIndex = Math.max(0, Math.min(groupIndex, state.groups.length - 1));
    const group = state.groups[state.activeGroupIndex];
    state.activeStoryIndex = Math.max(0, Math.min(storyIndex, group.items.length - 1));
    state.viewerOpen = true;
    state.menuOpen = false;
    state.isPaused = false;

    lockHomeFeedPlayback('story_open');
    const overlay = ensureViewerDom();
    overlay.style.display = 'flex';
    showActiveStory();
  }

  function nextStory() {
    const group = state.groups[state.activeGroupIndex];
    if (!group) return closeStoryViewer();

    if (state.activeStoryIndex + 1 < group.items.length) {
      state.activeStoryIndex += 1;
      showActiveStory();
      return;
    }
    if (state.activeGroupIndex + 1 < state.groups.length) {
      state.activeGroupIndex += 1;
      state.activeStoryIndex = 0;
      showActiveStory();
      return;
    }
    closeStoryViewer();
  }

  function prevStory() {
    if (state.activeStoryIndex > 0) {
      state.activeStoryIndex -= 1;
      showActiveStory();
      return;
    }
    if (state.activeGroupIndex > 0) {
      state.activeGroupIndex -= 1;
      const prevGroup = state.groups[state.activeGroupIndex];
      state.activeStoryIndex = Math.max(0, prevGroup.items.length - 1);
      showActiveStory();
      return;
    }
    closeStoryViewer();
  }

  function closeStoryViewer() {
    clearTimers();
    state.viewerOpen = false;
    state.menuOpen = false;
    state.isPaused = false;

    const overlay = document.getElementById('storyViewerOverlay');
    if (overlay) {
      const sheet = overlay.querySelector('#storyMenuSheet');
      if (sheet) sheet.style.display = 'none';
      const stage = overlay.querySelector('#storyMediaStage');
      if (stage) stage.innerHTML = '';
      overlay.style.display = 'none';
    }

    unlockHomeFeedPlayback();
  }

  /* ================= GLOBAL EXPORTS ================= */

  window.loadStories = loadStories;
  window.renderStoriesBar = renderStoriesBar;
  window.openStoryPicker = openStoryPicker;
  window.openStoryViewer = openStoryViewer;
  window.closeStoryViewer = closeStoryViewer;
  window.lockHomeFeedPlayback = lockHomeFeedPlayback;
  window.unlockHomeFeedPlayback = unlockHomeFeedPlayback;
  window.formatCompactCount = formatCompactCount;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      ensureStoriesBar();
      renderStoriesBar();
      loadStories();
    });
  } else {
    ensureStoriesBar();
    renderStoriesBar();
    loadStories();
  }
})();
