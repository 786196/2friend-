/* 2friend story.js — complete, single-file story module */
(function () {
  'use strict';

  const DEFAULT_WORKER_URL = 'https://still-star-01fc.sanchirawat786.workers.dev';
  const STORY_TTL_MS = 24 * 60 * 60 * 1000;
  const MAX_STORY_BYTES = 50 * 1024 * 1024;
  const FOUNDER_NAME = '2friend founder';
  const LOCAL_STORIES_KEY = 'twofriend_local_stories_v1';
  const LOCAL_STORY_LIKES_KEY = 'twofriend_story_likes_v1';
  const LOCAL_STORY_VIEWS_KEY = 'twofriend_story_views_v1';

  const QUICK_EMOJIS = ['😍', '😂', '🔥', '❤️', '👏', '😮', '😢', '🙏'];

  const EMOJI_CATEGORIES = {
    'रिएक्शन': ['😍', '🥰', '😘', '😂', '🤣', '😊', '😎', '🤩', '🥳', '😇', '🥲', '😅', '🤗', '🤭', '🤔', '🫡', '😮', '😲', '😢', '😭', '😡', '🤯', '😴', '🤤'],
    'दिल व प्यार': ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💖', '💗', '💓', '💞', '💕', '💘', '💝', '♥️', '💔', '❤️‍🔥', '✨', '💫', '🌟', '⭐', '🔥'],
    'हाथ व इशारे': ['👍', '👎', '👏', '🙌', '🫶', '🤝', '🙏', '✌️', '🤞', '🤟', '🤘', '👌', '🤌', '👈', '👉', '☝️', '👆', '👇', '💪', '✍️', '🤳', '👀', '🫂', '💐'],
    'जश्न व चीज़ें': ['🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '🎶', '🎵', '🎤', '📸', '🎬', '☕', '🍵', '🍰', '🍫', '🌹', '🌸', '🌺', '🌻', '☀️', '🌙', '🌈', '🇮🇳', '✅']
  };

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
    draftOpen: false,
    draftFile: null,
    draftPreviewUrl: '',
    draftIsVideo: false,
    viewerOpen: false,
    menuOpen: false,
    viewersSheetOpen: false,
    emojiPickerOpen: false,
    activeEmojiCategory: 'रिएक्शन',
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

  function getFounderAvatarUrl() {
    const custom = window.FOUNDER_STORY_AVATAR || window.FOUNDER_AVATAR_URL || '';
    return typeof custom === 'string' ? custom.trim() : '';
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

  function formatRelativeTime(ts) {
    const diff = Math.max(0, Date.now() - Number(ts || Date.now()));
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'अभी';
    if (mins < 60) return mins + 'm';
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + 'h';
    return '24h';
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

  function isFounderIdentity(name, ownerId) {
    const clean = String(name || '').trim().toLowerCase();
    const uid = String(ownerId || '').trim().toLowerCase();
    if (
      clean === '2friend founder' ||
      clean === 'to friend founder' ||
      clean === 'टू फ्रेंड फाउंडर' ||
      clean === 'founder' ||
      clean === 'sanchi rawat' ||
      clean === 'verender rawat' ||
      clean === 'verender singh rawat' ||
      uid === 'founder' ||
      uid === '2friend_founder'
    ) {
      return true;
    }
    const user = getAuthUser();
    const authUid = String((user && user.uid) || '').trim().toLowerCase();
    const founderUid = String(window.FOUNDER_UID || '').trim().toLowerCase();
    if (founderUid && (uid === founderUid || authUid === founderUid)) {
      return true;
    }
    return false;
  }

  function normalizeUserName(rawName, ownerId) {
    if (isFounderIdentity(rawName, ownerId)) return FOUNDER_NAME;
    const clean = String(rawName || '').trim();
    if (!clean || clean.toLowerCase() === 'user' || clean.toLowerCase() === 'guest') {
      return '2friend user';
    }
    return clean;
  }

  function getCurrentDisplayName() {
    const user = getAuthUser();
    const uid = user && user.uid ? String(user.uid) : '';
    const rawName = (user && user.displayName) ? String(user.displayName).trim() : '';
    const email = (user && user.email) ? String(user.email).trim().toLowerCase() : '';
    const founderUid = String(window.FOUNDER_UID || '').trim();

    if (
      !uid ||
      (founderUid && uid === founderUid) ||
      email === 'sanchirawat786@gmail.com' ||
      isFounderIdentity(rawName, uid)
    ) {
      return FOUNDER_NAME;
    }
    if (typeof window.resolvePublicDisplayName === 'function') {
      try {
        const resolved = String(window.resolvePublicDisplayName(rawName, user) || '').trim();
        if (resolved && resolved.toLowerCase() !== 'user') {
          return normalizeUserName(resolved, uid);
        }
      } catch (_) {}
    }
    if (rawName) {
      return normalizeUserName(rawName, uid);
    }
    if (email) {
      return email.split('@')[0];
    }
    return '2friend user';
  }

  function isCurrentUserFounder() {
    return getCurrentDisplayName() === FOUNDER_NAME;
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
    return isFounderIdentity(story.authorName, story.ownerId) && isCurrentUserFounder();
  }

  function resolveAvatarForStory(story, isFounder) {
    if (isFounder) {
      const founderImg = getFounderAvatarUrl();
      if (founderImg && !founderImg.startsWith('blob:')) return founderImg;
    }
    const raw = String(story && story.avatarUrl || '').trim();
    if (raw && !raw.startsWith('blob:')) return raw;
    return '';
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
    if (state.viewerOpen || state.draftOpen || state.isUploading || state.isPickingFile) return;
    window.__twoFriendStoryLock = false;
    window.__twoFriendStoryLockReason = '';
    if (typeof window.syncFeedPlaybackOnScroll === 'function') {
      try { window.syncFeedPlaybackOnScroll(); } catch (_) {}
    }
  }

  function showToast(msg) {
    if (typeof window.showAppToast === 'function') {
      try {
        window.showAppToast(msg);
        return;
      } catch (_) {}
    }
    let toast = document.getElementById('storyToastBox');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'storyToastBox';
      toast.style.cssText = [
        'position:fixed',
        'bottom:96px',
        'left:50%',
        'transform:translateX(-50%)',
        'background:rgba(15,23,42,0.95)',
        'color:#fff',
        'padding:10px 16px',
        'border-radius:999px',
        'font-size:13px',
        'z-index:100005',
        'pointer-events:none',
        'max-width:88vw',
        'text-align:center',
        'box-shadow:0 8px 24px rgba(0,0,0,0.4)'
      ].join(';');
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.opacity = '1';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      toast.style.opacity = '0';
    }, 3200);
  }

  /* ================= STORY STORAGE & NORMALIZATION ================= */

  function isValidRemoteMediaUrl(url) {
    const clean = String(url || '').trim();
    return /^https?:\/\//i.test(clean) && !clean.startsWith('blob:');
  }

  function isPlayableStoryMediaUrl(url) {
    const clean = String(url || '').trim();
    return /^https?:\/\//i.test(clean) || /^blob:/i.test(clean);
  }

  function readLocalStories() {
    const now = Date.now();
    const list = loadJsonMap(LOCAL_STORIES_KEY);
    const items = Array.isArray(list.items) ? list.items : [];
    const valid = items.filter((s) => {
      const created = Number(s.createdAt || s.created_at || 0);
      const url = s.mediaUrl || s.media_url || s.videoUrl || s.video_url || s.url || '';
      return created > 0 && now - created < STORY_TTL_MS && isPlayableStoryMediaUrl(url);
    });
    if (valid.length !== items.length) {
      saveJsonMap(LOCAL_STORIES_KEY, { items: valid });
    }
    return valid;
  }

  function writeLocalStory(story) {
    if (!story || !isPlayableStoryMediaUrl(story.mediaUrl)) return;
    const current = readLocalStories().filter((x) => x.id !== story.id);
    current.unshift(story);
    saveJsonMap(LOCAL_STORIES_KEY, { items: current.slice(0, 60) });
  }

  function removeLocalStory(storyId) {
    const current = readLocalStories().filter((x) => x.id !== storyId);
    saveJsonMap(LOCAL_STORIES_KEY, { items: current });
  }

  function normalizeViewerEntry(v) {
    if (!v || typeof v !== 'object') {
      return { id: 'viewer', name: '2friend user', avatar: '', viewedAt: Date.now() };
    }
    const rawName = String(v.name || v.viewerName || v.displayName || v.userName || '').trim();
    const cleanName = (!rawName || rawName.toLowerCase() === 'user') ? '2friend user' : normalizeUserName(rawName, v.id || v.uid);
    return {
      id: String(v.id || v.viewerId || v.uid || cleanName),
      name: cleanName,
      avatar: String(v.avatar || v.avatarUrl || v.photoURL || ''),
      viewedAt: Number(v.viewedAt || v.viewed_at || Date.now())
    };
  }

  function normalizeStoryItem(raw) {
    const id = String(raw.id || raw.story_id || raw.key || ('st_' + Math.random().toString(36).slice(2, 10)));
    const createdAt = Number(raw.createdAt || raw.created_at || Date.now());
    const mediaUrl = String(raw.mediaUrl || raw.media_url || raw.videoUrl || raw.video_url || raw.url || '').trim();
    const isVideo = Boolean(
      raw.isVideo ||
      raw.mediaType === 'video' ||
      raw.media_type === 'video' ||
      /\.(mp4|webm|mov|m4v)(\?|$)/i.test(mediaUrl)
    );
    const ownerId = String(
      raw.ownerId || raw.owner_id || raw.authorUid || raw.author_uid || raw.userId || raw.user_id || raw.uid || ''
    );
    const rawAuthor = String(raw.authorName || raw.author_name || raw.displayName || raw.userName || '').trim();
    const isFounder = isFounderIdentity(rawAuthor, ownerId);
    const authorName = isFounder ? FOUNDER_NAME : normalizeUserName(rawAuthor, ownerId);
    const caption = String(raw.caption || raw.description || raw.title || '').trim();
    const rawAvatar = String(raw.avatarUrl || raw.avatar_url || raw.userAvatar || '').trim();
    const avatarUrl = isFounder ? (getFounderAvatarUrl() || rawAvatar) : rawAvatar;

    const serverLikes = Number(raw.likesCount ?? raw.likes_count ?? raw.likes ?? 0) || 0;
    const localLikeEntry = state.likesMap[id];
    const liked = typeof raw.viewerLiked === 'boolean'
      ? raw.viewerLiked
      : Boolean(localLikeEntry && localLikeEntry.liked);
    const likesCount = Math.max(serverLikes, Number(localLikeEntry && localLikeEntry.count) || 0);

    const serverViews = Number(raw.viewsCount ?? raw.views_count ?? raw.views ?? 0) || 0;
    const localViewEntry = state.viewsMap[id];
    const rawViewers = Array.isArray(raw.viewers) && raw.viewers.length
      ? raw.viewers
      : (localViewEntry && Array.isArray(localViewEntry.viewers) ? localViewEntry.viewers : []);
    const viewerList = rawViewers.map(normalizeViewerEntry);
    const viewsCount = Math.max(serverViews, viewerList.length, Number(localViewEntry && localViewEntry.count) || 0);

    return {
      id,
      ownerId,
      authorName,
      isFounder,
      caption,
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
    const active = stories.filter((s) => isPlayableStoryMediaUrl(s.mediaUrl) && now - s.createdAt < STORY_TTL_MS);
    const map = new Map();

    for (const st of active) {
      const key = st.isFounder ? 'founder_group' : (st.ownerId || st.authorName);
      if (!map.has(key)) {
        map.set(key, {
          ownerId: st.ownerId,
          authorName: st.isFounder ? FOUNDER_NAME : st.authorName,
          isFounder: Boolean(st.isFounder),
          avatarUrl: st.avatarUrl,
          isOwn: isOwnStory(st),
          items: []
        });
      }
      const g = map.get(key);
      if (isOwnStory(st)) g.isOwn = true;
      if (!g.avatarUrl && st.avatarUrl) g.avatarUrl = st.avatarUrl;
      g.items.push(st);
    }

    const groups = Array.from(map.values()).map((g) => {
      g.items.sort((a, b) => a.createdAt - b.createdAt);
      return g;
    });

    groups.sort((a, b) => {
      if (a.isFounder && !b.isFounder) return -1;
      if (!a.isFounder && b.isFounder) return 1;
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
        remoteItems = rawList.map(normalizeStoryItem).filter((s) => isValidRemoteMediaUrl(s.mediaUrl));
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
        if (!existing.caption && item.caption) existing.caption = item.caption;
        if ((!existing.viewers || !existing.viewers.length) && item.viewers && item.viewers.length) {
          existing.viewers = item.viewers;
        }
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
    const user = getAuthUser();
    const actorAvatar = (user && user.photoURL) || '';

    const entry = state.viewsMap[story.id] || { count: story.viewsCount || 0, viewers: [], viewerIds: [] };
    entry.viewerIds = Array.isArray(entry.viewerIds) ? entry.viewerIds : [];
    entry.viewers = Array.isArray(entry.viewers) ? entry.viewers.map(normalizeViewerEntry) : [];

    const existingIdx = entry.viewers.findIndex((v) => String(v.id) === String(actorId));
    const freshViewer = { id: actorId, name: actorName, avatar: actorAvatar, viewedAt: Date.now() };
    if (existingIdx >= 0) {
      entry.viewers[existingIdx] = freshViewer;
    } else {
      entry.viewers.unshift(freshViewer);
    }
    if (!entry.viewerIds.includes(actorId)) entry.viewerIds.push(actorId);
    entry.count = Math.max(Number(story.viewsCount) || 0, entry.viewerIds.length, entry.viewers.length);
    state.viewsMap[story.id] = entry;
    saveJsonMap(LOCAL_STORY_VIEWS_KEY, state.viewsMap);

    story.viewsCount = Math.max(story.viewsCount || 0, entry.count);
    story.viewers = entry.viewers;

    try {
      const headers = await getAuthHeaders();
      headers['Content-Type'] = 'application/json';
      const res = await fetch(getWorkerBase() + '/api/stories/' + encodeURIComponent(story.id) + '/view', {
        method: 'POST',
        headers,
        body: JSON.stringify({ viewerId: actorId, viewerName: actorName, viewerAvatar: actorAvatar })
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.viewers) && data.viewers.length) {
          story.viewers = data.viewers.map(normalizeViewerEntry);
          entry.viewers = story.viewers;
        }
        if (typeof data.viewsCount === 'number') {
          story.viewsCount = Math.max(story.viewsCount, data.viewsCount, story.viewers.length);
          entry.count = story.viewsCount;
        }
        state.viewsMap[story.id] = entry;
        saveJsonMap(LOCAL_STORY_VIEWS_KEY, state.viewsMap);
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

  async function sendStoryReactionOrReply(story, payloadText, isEmojiReaction) {
    if (!story || !story.id || !payloadText) return;
    const actorId = getCurrentActorId();
    const actorName = getCurrentDisplayName();

    if (isEmojiReaction) {
      story.likesCount = (Number(story.likesCount) || 0) + 1;
      story.liked = true;
      state.likesMap[story.id] = { liked: true, count: story.likesCount };
      saveJsonMap(LOCAL_STORY_LIKES_KEY, state.likesMap);
      updateViewerMeta(story);
    }

    showToast(isEmojiReaction ? (payloadText + ' रिएक्शन भेजा गया') : 'रिप्लाई भेजा गया');

    try {
      const headers = await getAuthHeaders();
      headers['Content-Type'] = 'application/json';
      await fetch(getWorkerBase() + '/api/stories/' + encodeURIComponent(story.id) + '/reply', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          senderId: actorId,
          senderName: actorName,
          message: payloadText,
          isEmoji: Boolean(isEmojiReaction)
        })
      });
    } catch (_) {}
  }

  /* ================= FACEBOOK-STYLE STORY PREVIEW & UPLOAD ================= */

  function ensureDraftModalDom() {
    let modal = document.getElementById('storyDraftModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'storyDraftModal';
    modal.style.cssText = [
      'position:fixed',
      'inset:0',
      'width:100vw',
      'height:100vh',
      'background:#050811',
      'color:#fff',
      'z-index:100002',
      'display:none',
      'flex-direction:column',
      'justify-content:space-between',
      'box-sizing:border-box',
      'overflow:hidden'
    ].join(';');

    const quickChips = QUICK_EMOJIS.map(
      (em) => `<button type="button" data-draft-emoji="${em}" style="background:rgba(255,255,255,0.14);border:0;border-radius:999px;width:36px;height:36px;font-size:19px;cursor:pointer;flex:0 0 auto;">${em}</button>`
    ).join('');

    modal.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:rgba(0,0,0,0.72);z-index:3;">
        <button id="storyDraftCancelBtn" type="button" style="border:0;background:rgba(255,255,255,0.14);color:#fff;padding:8px 14px;border-radius:999px;font-size:13px;font-weight:600;cursor:pointer;">✕ रद्द करें</button>
        <div style="display:flex;flex-direction:column;align-items:center;line-height:1.2;">
          <span style="font-size:14px;font-weight:700;">स्टोरी बनाएं</span>
          <span id="storyDraftAuthorLabel" style="font-size:11px;color:#94a3b8;">${escapeHtml(getCurrentDisplayName())}</span>
        </div>
        <button id="storyDraftPostBtn" type="button" style="border:0;background:#1877f2;color:#fff;padding:8px 18px;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;">Share</button>
      </div>

      <div id="storyDraftStage" style="flex:1;position:relative;display:flex;align-items:center;justify-content:center;background:#000;overflow:hidden;padding:12px;box-sizing:border-box;"></div>

      <div style="padding:10px 14px 20px;background:rgba(15,23,42,0.96);display:flex;flex-direction:column;gap:8px;z-index:3;">
        <div style="display:flex;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none;">${quickChips}</div>
        <div style="display:flex;align-items:center;gap:8px;">
          <input id="storyDraftCaption" type="text" maxlength="300" placeholder="कुछ लिखें या इमोजी जोड़ें..." style="flex:1;min-width:0;height:42px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.45);color:#fff;padding:0 14px;font-size:14px;outline:none;box-sizing:border-box;">
          <button id="storyDraftShareBottomBtn" type="button" style="height:42px;padding:0 18px;border-radius:999px;border:0;background:#1877f2;color:#fff;font-size:13px;font-weight:700;cursor:pointer;flex:0 0 auto;">पोस्ट करें</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#storyDraftCancelBtn').addEventListener('click', () => {
      if (state.isUploading) return;
      closeStoryDraft();
    });

    modal.querySelectorAll('[data-draft-emoji]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const em = btn.getAttribute('data-draft-emoji') || '';
        const input = modal.querySelector('#storyDraftCaption');
        if (input) {
          input.value = (input.value || '') + em;
          input.focus();
        }
      });
    });

    const submitDraft = async () => {
      if (state.isUploading || !state.draftFile) return;
      const caption = (modal.querySelector('#storyDraftCaption')?.value || '').trim();
      const file = state.draftFile;
      const previewUrl = state.draftPreviewUrl;
      await uploadStoryFile(file, caption, previewUrl);
      closeStoryDraft();
    };

    modal.querySelector('#storyDraftPostBtn').addEventListener('click', submitDraft);
    modal.querySelector('#storyDraftShareBottomBtn').addEventListener('click', submitDraft);

    return modal;
  }

  function openStoryDraft(file) {
    if (!file) return;
    if (file.size > MAX_STORY_BYTES) {
      unlockHomeFeedPlayback();
      showToast('स्टोरी 50 MB से बड़ी नहीं होनी चाहिए।');
      return;
    }

    if (state.draftPreviewUrl) {
      try { URL.revokeObjectURL(state.draftPreviewUrl); } catch (_) {}
      state.draftPreviewUrl = '';
    }

    const isVideo = /^video\//i.test(file.type) || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
    const previewUrl = URL.createObjectURL(file);

    state.draftFile = file;
    state.draftIsVideo = isVideo;
    state.draftPreviewUrl = previewUrl;
    state.draftOpen = true;
    lockHomeFeedPlayback('story_draft');

    const modal = ensureDraftModalDom();
    const label = modal.querySelector('#storyDraftAuthorLabel');
    if (label) label.textContent = getCurrentDisplayName();
    const stage = modal.querySelector('#storyDraftStage');
    const input = modal.querySelector('#storyDraftCaption');
    if (input) input.value = '';

    stage.innerHTML = '';
    if (isVideo) {
      const vid = document.createElement('video');
      vid.src = previewUrl;
      vid.playsInline = true;
      vid.autoplay = true;
      vid.loop = true;
      vid.muted = true;
      vid.controls = true;
      vid.style.cssText = 'max-width:100%;max-height:100%;border-radius:14px;object-fit:contain;background:#000;';
      stage.appendChild(vid);
    } else {
      const img = document.createElement('img');
      img.src = previewUrl;
      img.alt = '';
      img.style.cssText = 'max-width:100%;max-height:100%;border-radius:14px;object-fit:contain;background:#000;';
      stage.appendChild(img);
    }

    modal.style.display = 'flex';
  }

  function closeStoryDraft() {
    const modal = document.getElementById('storyDraftModal');
    if (modal) modal.style.display = 'none';
    state.draftFile = null;
    state.draftPreviewUrl = '';
    state.draftIsVideo = false;
    state.draftOpen = false;
    unlockHomeFeedPlayback();
  }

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
    input.onchange = () => {
      const file = input.files && input.files[0];
      state.isPickingFile = false;
      if (!file) {
        unlockHomeFeedPlayback();
        return;
      }
      openStoryDraft(file);
    };

    try {
      input.click();
    } catch (_) {
      state.isPickingFile = false;
      unlockHomeFeedPlayback();
      showToast('फ़ाइल सेलेक्टर नहीं खुल सका।');
    }
  }

  async function uploadStoryFile(file, captionText, fallbackPreviewUrl = '') {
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
    const founderUpload = authorName === FOUNDER_NAME;
    const caption = String(captionText || '').trim();
    const isVideo = /^video\//i.test(file.type) || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
    const avatarUrl = founderUpload ? getFounderAvatarUrl() : String((user && user.photoURL) || '');
    const localBlobUrl = isPlayableStoryMediaUrl(fallbackPreviewUrl) ? fallbackPreviewUrl : URL.createObjectURL(file);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('is_story', '1');
      formData.append('ownerId', actorId);
      formData.append('authorName', authorName);
      formData.append('caption', caption);
      formData.append('mediaType', isVideo ? 'video' : 'image');

      const headers = await getAuthHeaders();
      const res = await fetch(getWorkerBase() + '/api/stories', {
        method: 'POST',
        headers,
        body: formData
      });

      const rawText = await res.text().catch(() => '');
      let data = {};
      try { data = rawText ? JSON.parse(rawText) : {}; } catch (_) {}

      if (!res.ok) {
        const errMsg = data.error || data.message || rawText.slice(0, 80) || ('HTTP ' + res.status);
        showToast('अपलोड फेल (' + errMsg + ')। लोकल प्रीव्यू दिखाया जा रहा है।');
        writeLocalStory(normalizeStoryItem({
          id: 'local_st_' + Date.now(),
          ownerId: actorId,
          authorUid: (user && user.uid) || actorId,
          authorName,
          caption,
          avatarUrl,
          mediaUrl: localBlobUrl,
          isVideo,
          createdAt: Date.now()
        }));
        return;
      }

      const rawUrl = String(data.mediaUrl || data.media_url || data.url || '').trim();
      const finalUrl = isValidRemoteMediaUrl(rawUrl) ? rawUrl : localBlobUrl;

      const saved = normalizeStoryItem({
        ...data,
        id: data.id || data.story_id || ('st_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
        ownerId: data.ownerId || data.owner_id || actorId,
        authorUid: (user && user.uid) || actorId,
        authorName: founderUpload ? FOUNDER_NAME : (data.authorName || authorName),
        caption: data.caption || caption,
        avatarUrl: founderUpload ? (getFounderAvatarUrl() || avatarUrl) : (data.avatarUrl || avatarUrl),
        mediaUrl: finalUrl,
        isVideo,
        createdAt: Number(data.createdAt || data.created_at || Date.now()),
        likesCount: 0,
        liked: false,
        viewsCount: 0,
        viewers: []
      });

      writeLocalStory(saved);
      showToast(isValidRemoteMediaUrl(rawUrl) ? 'स्टोरी शेयर हो गई।' : 'स्टोरी लोकल में दिख रही है (सर्वर URL नहीं मिला)।');
    } catch (err) {
      const reason = (err && err.message) ? String(err.message).slice(0, 45) : 'नेटवर्क एरर';
      showToast('अपलोड फेल (' + reason + ')। लोकल प्रीव्यू सेव किया गया।');
      writeLocalStory(normalizeStoryItem({
        id: 'local_st_' + Date.now(),
        ownerId: actorId,
        authorUid: (user && user.uid) || actorId,
        authorName,
        caption,
        avatarUrl,
        mediaUrl: localBlobUrl,
        isVideo,
        createdAt: Date.now()
      }));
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
        'width:100vw',
        'box-sizing:border-box',
        'display:flex',
        'align-items:center',
        'gap:10px',
        'padding:6px 12px',
        'overflow-x:auto',
        'background:rgba(10,12,18,0.78)',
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

  function renderAvatarCircle(group, latest, ringColor, label) {
    const founderAvatar = group.isFounder ? getFounderAvatarUrl() : '';
    const customAvatar = (!String(group.avatarUrl || '').startsWith('blob:') ? group.avatarUrl : '');
    const mediaThumb = (latest && !latest.isVideo && isPlayableStoryMediaUrl(latest.mediaUrl) ? latest.mediaUrl : '');
    const avatarSrc = founderAvatar || customAvatar || mediaThumb;

    if (avatarSrc) {
      return `
        <span style="width:52px;height:52px;border-radius:999px;padding:2px;background:${ringColor};display:flex;align-items:center;justify-content:center;overflow:hidden;">
          <img src="${escapeAttr(avatarSrc)}" alt="" style="width:100%;height:100%;border-radius:999px;object-fit:cover;background:#111;">
        </span>
      `;
    }

    if (group.isFounder) {
      return `
        <span style="width:52px;height:52px;border-radius:999px;padding:2px;background:${ringColor};display:flex;align-items:center;justify-content:center;overflow:hidden;">
          <span style="width:100%;height:100%;border-radius:999px;background:linear-gradient(135deg,#0284c7,#2563eb);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;letter-spacing:0.3px;">2F</span>
        </span>
      `;
    }

    const initial = String(label || 'U').slice(0, 1).toUpperCase();
    return `
      <span style="width:52px;height:52px;border-radius:999px;padding:2px;background:${ringColor};display:flex;align-items:center;justify-content:center;overflow:hidden;">
        <span style="width:100%;height:100%;border-radius:999px;background:#1e293b;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px;">${escapeHtml(initial)}</span>
      </span>
    `;
  }

  function renderStoriesBar() {
    const bar = ensureStoriesBar();
    const parts = [];

    parts.push(`
      <button type="button" class="story-tile story-create-tile" data-action="create-story" style="display:inline-flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:#fff;cursor:pointer;flex:0 0 auto;width:64px;box-sizing:border-box;">
        <span style="width:52px;height:52px;border-radius:999px;border:2px dashed #38bdf8;display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(56,189,248,0.16);">+</span>
        <span style="font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:62px;">Your story</span>
      </button>
    `);

    state.groups.forEach((group, gIdx) => {
      const latest = group.items[group.items.length - 1];
      const ringColor = group.isFounder ? '#22c55e' : (group.isOwn ? '#38bdf8' : '#ec4899');
      const label = group.isFounder ? FOUNDER_NAME : (group.authorName || '2friend user');

      parts.push(`
        <button type="button" class="story-tile" data-group-index="${gIdx}" style="display:inline-flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:#fff;cursor:pointer;flex:0 0 auto;width:64px;box-sizing:border-box;">
          ${renderAvatarCircle(group, latest, ringColor, label)}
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

  /* ================= VIEWER, SLIDE-UP VIEWERS SHEET & FULL EMOJI PICKER ================= */

  function ensureViewerDom() {
    let overlay = document.getElementById('storyViewerOverlay');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'storyViewerOverlay';
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'width:100vw',
      'height:100vh',
      'box-sizing:border-box',
      'background:#000',
      'color:#fff',
      'z-index:99990',
      'display:none',
      'flex-direction:column',
      'justify-content:space-between',
      'overflow:hidden',
      'user-select:none'
    ].join(';');

    const quickButtons = QUICK_EMOJIS.map(
      (em) => `<button type="button" data-quick-emoji="${em}" style="background:rgba(255,255,255,0.14);border:0;border-radius:999px;width:34px;height:34px;font-size:18px;cursor:pointer;flex:0 0 auto;">${em}</button>`
    ).join('');

    overlay.innerHTML = `
      <div id="storyTopChrome" style="position:relative;z-index:6;width:100%;box-sizing:border-box;background:linear-gradient(to bottom,rgba(0,0,0,0.72),transparent);">
        <div id="storyProgressRow" style="display:flex;gap:4px;padding:10px 10px 6px;width:100%;box-sizing:border-box;"></div>
        <div id="storyHeaderBar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 12px 10px;width:100%;box-sizing:border-box;">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;max-width:72%;">
            <img id="storyAuthorAvatar" src="" alt="" style="width:36px;height:36px;border-radius:999px;object-fit:cover;background:#222;flex:0 0 auto;">
            <div style="display:flex;flex-direction:column;line-height:1.2;min-width:0;">
              <span id="storyAuthorName" style="font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
              <span id="storyTimeAgo" style="font-size:11px;opacity:0.8;"></span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex:0 0 auto;">
            <button id="storyMenuBtn" type="button" aria-label="More options" style="width:34px;height:34px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:18px;cursor:pointer;">•••</button>
            <button id="storyCloseBtn" type="button" aria-label="Close" style="width:34px;height:34px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:18px;cursor:pointer;">✕</button>
          </div>
        </div>
      </div>

      <div id="storyMediaStage" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;overflow:hidden;z-index:1;"></div>

      <div id="storyBottomChrome" style="position:relative;z-index:6;padding:10px 12px 20px;display:flex;flex-direction:column;gap:8px;width:100%;box-sizing:border-box;background:linear-gradient(to top,rgba(0,0,0,0.84),transparent);">
        <div id="storyCaptionBanner" style="display:none;align-self:center;max-width:92%;padding:6px 14px;border-radius:999px;background:rgba(0,0,0,0.62);color:#fff;font-size:13px;text-align:center;"></div>
        <div id="storyQuickEmojis" style="display:flex;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none;">${quickButtons}</div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <button id="storyViewsBtn" type="button" style="display:none;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:13px;font-weight:600;cursor:pointer;"></button>
          <div id="storyReplyRow" style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;">
            <button id="storyEmojiPickerBtn" type="button" aria-label="Emoji picker" style="width:36px;height:36px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:18px;cursor:pointer;flex:0 0 auto;">😊</button>
            <input id="storyReplyInput" type="text" placeholder="रिप्लाई या इमोजी लिखें..." style="flex:1;min-width:0;height:36px;border-radius:999px;border:1px solid rgba(255,255,255,0.22);background:rgba(0,0,0,0.45);color:#fff;padding:0 12px;font-size:13px;outline:none;box-sizing:border-box;">
            <button id="storyReplySendBtn" type="button" style="height:36px;padding:0 12px;border-radius:999px;border:0;background:#38bdf8;color:#08121c;font-weight:700;font-size:12px;cursor:pointer;flex:0 0 auto;">भेजें</button>
          </div>
          <button id="storyLikeBtn" type="button" style="margin-left:auto;display:inline-flex;align-items:center;gap:5px;padding:7px 12px;border-radius:999px;border:0;background:rgba(255,255,255,0.16);color:#fff;font-size:13px;font-weight:600;cursor:pointer;flex:0 0 auto;">
            <span id="storyLikeIcon">♡</span>
            <span id="storyLikeCount">0</span>
          </button>
        </div>
      </div>

      <div id="storyViewersSheet" style="position:fixed;inset:0;background:rgba(0,0,0,0.58);z-index:99998;display:none;align-items:flex-end;">
        <div id="storyViewersPanel" style="width:100%;max-height:62vh;background:#18181b;color:#fff;border-radius:20px 20px 0 0;padding:12px 14px 24px;box-sizing:border-box;transform:translateY(100%);transition:transform 0.24s ease;display:flex;flex-direction:column;gap:10px;">
          <div style="width:42px;height:4px;border-radius:999px;background:rgba(255,255,255,0.28);margin:0 auto;"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span id="storyViewersTitle" style="font-weight:700;font-size:15px;">Viewed by</span>
            <button id="storyViewersCloseBtn" type="button" style="background:rgba(255,255,255,0.12);border:0;color:#fff;border-radius:999px;width:30px;height:30px;cursor:pointer;">✕</button>
          </div>
          <div id="storyViewersList" style="overflow-y:auto;display:flex;flex-direction:column;gap:8px;max-height:46vh;"></div>
        </div>
      </div>

      <div id="storyEmojiSheet" style="position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:99998;display:none;align-items:flex-end;">
        <div style="width:100%;max-height:58vh;background:#18181b;color:#fff;border-radius:20px 20px 0 0;padding:12px 12px 22px;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;overflow-x:auto;">
            <div id="storyEmojiTabs" style="display:flex;gap:6px;overflow-x:auto;"></div>
            <button id="storyEmojiCloseBtn" type="button" style="background:rgba(255,255,255,0.12);border:0;color:#fff;border-radius:999px;width:30px;height:30px;cursor:pointer;flex:0 0 auto;">✕</button>
          </div>
          <div id="storyEmojiGrid" style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px;overflow-y:auto;max-height:40vh;"></div>
        </div>
      </div>

      <div id="storyMenuSheet" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:99999;align-items:flex-end;">
        <div style="width:100%;background:#18181b;color:#fff;border-radius:18px 18px 0 0;padding:14px 12px 24px;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;">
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

    overlay.querySelector('#storyViewsBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      const story = getCurrentStory();
      if (story && isOwnStory(story)) openViewersSheet(story);
    });

    overlay.querySelector('#storyLikeBtn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const story = getCurrentStory();
      if (story) await toggleStoryLike(story);
    });

    overlay.querySelectorAll('[data-quick-emoji]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const story = getCurrentStory();
        const emoji = btn.getAttribute('data-quick-emoji');
        if (story && emoji) await sendStoryReactionOrReply(story, emoji, true);
      });
    });

    overlay.querySelector('#storyEmojiPickerBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      openEmojiPicker();
    });

    const replyInput = overlay.querySelector('#storyReplyInput');
    replyInput.addEventListener('focus', () => pauseStoryTimer());
    replyInput.addEventListener('blur', () => {
      if (!state.menuOpen && !state.viewersSheetOpen && !state.emojiPickerOpen) resumeStoryTimer();
    });

    const sendReply = async () => {
      const text = replyInput.value.trim();
      const story = getCurrentStory();
      if (!text || !story) return;
      replyInput.value = '';
      await sendStoryReactionOrReply(story, text, false);
      resumeStoryTimer();
    };
    overlay.querySelector('#storyReplySendBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      sendReply();
    });
    replyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendReply();
      }
    });

    overlay.querySelector('#storyMediaStage').addEventListener('click', (e) => {
      if (state.menuOpen || state.viewersSheetOpen || state.emojiPickerOpen) return;
      const rect = overlay.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (x < rect.width * 0.3) prevStory();
      else nextStory();
    });

    const viewersSheet = overlay.querySelector('#storyViewersSheet');
    viewersSheet.addEventListener('click', (e) => {
      if (e.target === viewersSheet) closeViewersSheet();
    });
    overlay.querySelector('#storyViewersCloseBtn').addEventListener('click', closeViewersSheet);

    const emojiSheet = overlay.querySelector('#storyEmojiSheet');
    emojiSheet.addEventListener('click', (e) => {
      if (e.target === emojiSheet) closeEmojiPicker();
    });
    overlay.querySelector('#storyEmojiCloseBtn').addEventListener('click', closeEmojiPicker);

    const menuSheet = overlay.querySelector('#storyMenuSheet');
    menuSheet.addEventListener('click', (e) => {
      if (e.target === menuSheet) {
        closeStoryMenu();
        return;
      }
      const btn = e.target.closest('[data-menu]');
      if (!btn) return;
      handleMenuAction(btn.getAttribute('data-menu'));
    });

    return overlay;
  }

  function openViewersSheet(story) {
    const overlay = ensureViewerDom();
    const sheet = overlay.querySelector('#storyViewersSheet');
    const panel = overlay.querySelector('#storyViewersPanel');
    const title = overlay.querySelector('#storyViewersTitle');
    const list = overlay.querySelector('#storyViewersList');

    const viewers = Array.isArray(story.viewers) ? story.viewers.map(normalizeViewerEntry) : [];
    const total = Math.max(Number(story.viewsCount) || 0, viewers.length);
    title.textContent = 'Viewed by (' + formatCompactCount(total) + ')';

    if (!viewers.length) {
      list.innerHTML = `<div style="padding:14px;text-align:center;color:#94a3b8;font-size:13px;">अभी किसी का नाम दर्ज नहीं है (कुल व्यूज़: ${formatCompactCount(total)})</div>`;
    } else {
      list.innerHTML = viewers
        .map((v) => `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:12px;background:rgba(255,255,255,0.06);">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              ${
                v.avatar
                  ? `<img src="${escapeAttr(v.avatar)}" alt="" style="width:34px;height:34px;border-radius:999px;object-fit:cover;background:#27272a;">`
                  : `<span style="width:34px;height:34px;border-radius:999px;background:#0284c7;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;">${escapeHtml(v.name.slice(0, 1).toUpperCase())}</span>`
              }
              <span style="font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(v.name)}</span>
            </div>
            <span style="font-size:11px;color:#a1a1aa;">${escapeHtml(formatRelativeTime(v.viewedAt))}</span>
          </div>
        `)
        .join('');
    }

    state.viewersSheetOpen = true;
    pauseStoryTimer();
    sheet.style.display = 'flex';
    requestAnimationFrame(() => {
      panel.style.transform = 'translateY(0)';
    });
  }

  function closeViewersSheet() {
    const overlay = document.getElementById('storyViewerOverlay');
    if (!overlay) return;
    const sheet = overlay.querySelector('#storyViewersSheet');
    const panel = overlay.querySelector('#storyViewersPanel');
    if (panel) panel.style.transform = 'translateY(100%)';
    setTimeout(() => {
      if (sheet) sheet.style.display = 'none';
    }, 200);
    state.viewersSheetOpen = false;
    if (state.viewerOpen && !state.menuOpen && !state.emojiPickerOpen) resumeStoryTimer();
  }

  function renderEmojiPicker() {
    const overlay = ensureViewerDom();
    const tabsEl = overlay.querySelector('#storyEmojiTabs');
    const gridEl = overlay.querySelector('#storyEmojiGrid');
    const cats = Object.keys(EMOJI_CATEGORIES);

    tabsEl.innerHTML = cats
      .map((cat) => {
        const active = cat === state.activeEmojiCategory;
        return `<button type="button" data-emoji-cat="${escapeAttr(cat)}" style="padding:6px 10px;border-radius:999px;border:0;font-size:12px;cursor:pointer;flex:0 0 auto;background:${active ? '#38bdf8' : 'rgba(255,255,255,0.1)'};color:${active ? '#08121c' : '#fff'};font-weight:600;">${escapeHtml(cat)}</button>`;
      })
      .join('');

    tabsEl.querySelectorAll('[data-emoji-cat]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.activeEmojiCategory = btn.getAttribute('data-emoji-cat');
        renderEmojiPicker();
      });
    });

    const emojis = EMOJI_CATEGORIES[state.activeEmojiCategory] || QUICK_EMOJIS;
    gridEl.innerHTML = emojis
      .map((em) => `<button type="button" data-pick-emoji="${em}" style="background:rgba(255,255,255,0.06);border:0;border-radius:10px;height:42px;font-size:22px;cursor:pointer;">${em}</button>`)
      .join('');

    gridEl.querySelectorAll('[data-pick-emoji]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const em = btn.getAttribute('data-pick-emoji');
        const input = overlay.querySelector('#storyReplyInput');
        if (input) input.value = (input.value || '') + em;
        const story = getCurrentStory();
        closeEmojiPicker();
        if (story && em) await sendStoryReactionOrReply(story, em, true);
      });
    });
  }

  function openEmojiPicker() {
    const overlay = ensureViewerDom();
    state.emojiPickerOpen = true;
    pauseStoryTimer();
    renderEmojiPicker();
    overlay.querySelector('#storyEmojiSheet').style.display = 'flex';
  }

  function closeEmojiPicker() {
    const overlay = document.getElementById('storyViewerOverlay');
    if (!overlay) return;
    const sheet = overlay.querySelector('#storyEmojiSheet');
    if (sheet) sheet.style.display = 'none';
    state.emojiPickerOpen = false;
    if (state.viewerOpen && !state.menuOpen && !state.viewersSheetOpen) resumeStoryTimer();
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
    if (state.viewerOpen && !state.viewersSheetOpen && !state.emojiPickerOpen) resumeStoryTimer();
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

    const avatar = overlay.querySelector('#storyAuthorAvatar');
    const nameEl = overlay.querySelector('#storyAuthorName');
    const timeEl = overlay.querySelector('#storyTimeAgo');
    const captionEl = overlay.querySelector('#storyCaptionBanner');
    const viewsBtn = overlay.querySelector('#storyViewsBtn');
    const quickEmojis = overlay.querySelector('#storyQuickEmojis');
    const replyRow = overlay.querySelector('#storyReplyRow');
    const likeIcon = overlay.querySelector('#storyLikeIcon');
    const likeCount = overlay.querySelector('#storyLikeCount');

    const own = isOwnStory(story);
    nameEl.textContent = story.isFounder ? FOUNDER_NAME : normalizeUserName(story.authorName, story.ownerId);
    timeEl.textContent = formatRelativeTime(story.createdAt);

    if (captionEl) {
      if (story.caption) {
        captionEl.textContent = story.caption;
        captionEl.style.display = 'block';
      } else {
        captionEl.textContent = '';
        captionEl.style.display = 'none';
      }
    }

    const avatarSrc = resolveAvatarForStory(story, story.isFounder);
    if (avatarSrc) {
      avatar.src = avatarSrc;
      avatar.style.display = 'block';
    } else {
      avatar.removeAttribute('src');
      avatar.style.display = 'none';
    }

    if (own) {
      viewsBtn.style.display = 'inline-flex';
      const totalViews = Math.max(Number(story.viewsCount) || 0, (story.viewers || []).length);
      viewsBtn.textContent = '👁 ' + formatCompactCount(totalViews) + ' views';
      if (quickEmojis) quickEmojis.style.display = 'none';
      if (replyRow) replyRow.style.display = 'none';
    } else {
      viewsBtn.style.display = 'none';
      viewsBtn.textContent = '';
      if (quickEmojis) quickEmojis.style.display = 'flex';
      if (replyRow) replyRow.style.display = 'flex';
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
    if (!state.viewerOpen || state.menuOpen || state.viewersSheetOpen || state.emojiPickerOpen) return;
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
      if (!state.viewerOpen || state.isPaused || state.menuOpen || state.viewersSheetOpen || state.emojiPickerOpen) return;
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

  function renderMediaFallback(stage, msg) {
    stage.innerHTML = `<div style="padding:16px 20px;border-radius:14px;background:rgba(255,255,255,0.09);color:#e2e8f0;font-size:13px;text-align:center;">${escapeHtml(msg)}</div>`;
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

    if (!isPlayableStoryMediaUrl(story.mediaUrl)) {
      renderMediaFallback(stage, 'यह स्टोरी मीडिया उपलब्ध नहीं है।');
      startProgressLoop(4500);
    } else if (story.isVideo) {
      const vid = document.createElement('video');
      vid.src = story.mediaUrl;
      vid.playsInline = true;
      vid.autoplay = true;
      vid.controls = false;
      vid.muted = false;
      vid.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000;';
      vid.addEventListener('error', () => renderMediaFallback(stage, 'वीडियो लोड नहीं हो सका।'));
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
      img.addEventListener('error', () => renderMediaFallback(stage, 'फ़ोटो लोड नहीं हो सकी।'));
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
    state.viewersSheetOpen = false;
    state.emojiPickerOpen = false;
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
    state.viewersSheetOpen = false;
    state.emojiPickerOpen = false;
    state.isPaused = false;

    const overlay = document.getElementById('storyViewerOverlay');
    if (overlay) {
      ['#storyMenuSheet', '#storyViewersSheet', '#storyEmojiSheet'].forEach((sel) => {
        const el = overlay.querySelector(sel);
        if (el) el.style.display = 'none';
      });
      const stage = overlay.querySelector('#storyMediaStage');
      if (stage) stage.innerHTML = '';
      overlay.style.display = 'none';
    }

    unlockHomeFeedPlayback();
  }

  /* ================= GLOBAL EXPORTS ================= */

  window.initStories = loadStories;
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
