// ==========================================
// 2friend — app-social.js (Extracted Social Module)
// Load AFTER core.js in index.html
// ==========================================

const TF_SOCIAL_API_BASE =
  (typeof API_BASE !== "undefined" && API_BASE)
    ? API_BASE
    : "https://still-star-01fc.sanchirawat786.workers.dev";

const TF_FOLLOWING_KEY =
  (typeof FOLLOWING_STORAGE_KEY !== "undefined" && FOLLOWING_STORAGE_KEY)
    ? FOLLOWING_STORAGE_KEY
    : "2friend_following_v1";

const TF_LIKES_KEY =
  (typeof LIKES_STORAGE_KEY !== "undefined" && LIKES_STORAGE_KEY)
    ? LIKES_STORAGE_KEY
    : "2friend_persisted_likes_v1";

const TF_COMMENTS_KEY =
  (typeof COMMENTS_STORAGE_KEY !== "undefined" && COMMENTS_STORAGE_KEY)
    ? COMMENTS_STORAGE_KEY
    : "2friend_persisted_comments_v1";

const TF_BLOCKED_KEY =
  (typeof BLOCKED_USERS_KEY !== "undefined" && BLOCKED_USERS_KEY)
    ? BLOCKED_USERS_KEY
    : "2friend_blocked_users_v1";

function tfSocialRead(key, fallback) {
  if (typeof read2FriendStorage === "function") return read2FriendStorage(key, fallback);
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function tfSocialWrite(key, value) {
  if (typeof write2FriendStorage === "function") {
    write2FriendStorage(key, value);
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

function tfSocialCurrentUser() {
  if (typeof loggedInUser !== "undefined" && loggedInUser) return loggedInUser;
  return window.loggedInUser || "User";
}

function tfSocialViewingUser() {
  if (typeof viewingProfileUser !== "undefined" && viewingProfileUser) return viewingProfileUser;
  return window.viewingProfileUser || tfSocialCurrentUser();
}

function tfSocialResolveName(raw) {
  if (typeof window.resolvePublicDisplayName === "function") {
    return window.resolvePublicDisplayName(raw);
  }
  const s = String(raw || "").trim();
  if (!s) return "User";
  if (s.toLowerCase().includes("founder")) return "2friend founder";
  return s;
}

function tfSocialIsFounder(name) {
  if (typeof isFounderAccount === "function") {
    return isFounderAccount(name);
  }
  return tfSocialResolveName(name).toLowerCase() === "2friend founder";
}

function tfSocialToast(msg) {
  if (typeof showAppToast === "function") {
    showAppToast(msg);
  } else {
    console.log("[2friend]", msg);
  }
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

function getFollowingSet(userName = tfSocialCurrentUser()) {
  const all = tfSocialRead(TF_FOLLOWING_KEY, {});
  const key = tfSocialResolveName(userName || "User");
  const list = Array.isArray(all[key]) ? all[key] : [];
  return new Set(list.map(tfSocialResolveName));
}

function saveFollowingSet(set, userName = tfSocialCurrentUser()) {
  const all = tfSocialRead(TF_FOLLOWING_KEY, {});
  const key = tfSocialResolveName(userName || "User");
  all[key] = Array.from(set);
  tfSocialWrite(TF_FOLLOWING_KEY, all);
}

function isFollowingUser(targetAuthor) {
  const target = tfSocialResolveName(targetAuthor || "");
  if (!target) return false;
  return getFollowingSet(tfSocialCurrentUser()).has(target);
}

function getFollowerCountForAuthor(targetAuthor) {
  const target = tfSocialResolveName(targetAuthor || "");
  if (!target) return 0;
  const all = tfSocialRead(TF_FOLLOWING_KEY, {});
  let count = 0;
  Object.values(all || {}).forEach((list) => {
    if (Array.isArray(list) && list.map(tfSocialResolveName).includes(target)) {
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
  const target = tfSocialResolveName(targetAuthor || "");
  const me = tfSocialResolveName(tfSocialCurrentUser());

  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach((slide) => {
    if (tfSocialResolveName(slide.dataset.author || "") === target) {
      const btn = slide.querySelector(".follow-chip");
      if (btn) applyFollowButtonUI(btn, following);
    }
  });

  const activeOwner = tfSocialResolveName(tfSocialViewingUser());
  const profileFollowBtn = document.getElementById("profileFollowBtn");
  if (profileFollowBtn && activeOwner === target && target !== me) {
    applyFollowButtonUI(profileFollowBtn, following);
  }

  const followersEl = document.getElementById("userFollowersCount");
  if (followersEl && activeOwner === target) {
    const fallbackCount = getFollowerCountForAuthor(target);
    const nextCount = typeof serverFollowersCount === "number" ? Math.max(0, serverFollowersCount) : fallbackCount;
    followersEl.innerText = String(nextCount);
  }

  const followingEl = document.getElementById("userFollowingCount");
  if (followingEl && activeOwner === me) {
    followingEl.innerText = String(getFollowingSet(me).size);
  }
}

function toggleFollow(btnEl, targetAuthor) {
  const me = tfSocialResolveName(tfSocialCurrentUser());
  const target = tfSocialResolveName(targetAuthor || "");
  if (!target || target === me) return false;

  const set = getFollowingSet(me);
  const nextFollowing = !set.has(target);
  if (nextFollowing) set.add(target);
  else set.delete(target);

  saveFollowingSet(set, me);
  if (btnEl) applyFollowButtonUI(btnEl, nextFollowing);
  syncAllFollowButtonsForAuthor(target, nextFollowing);

  const fetcher = typeof safeWorkerFetch === "function"
    ? safeWorkerFetch("/api/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ follower: me, following: target, active: nextFollowing })
      }, 6000)
    : fetch(`${TF_SOCIAL_API_BASE}/api/follow`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ follower: me, following: target, active: nextFollowing })
      });

  Promise.resolve(fetcher).catch(() => {});
  return nextFollowing;
}

function tfSocialGetLikeState(reelId, userName = tfSocialCurrentUser()) {
  if (typeof window.getPersistedLikeState === "function") {
    return window.getPersistedLikeState(reelId, userName);
  }
  const all = tfSocialRead(TF_LIKES_KEY, {});
  const byReel = all && all[String(reelId)] ? all[String(reelId)] : {};
  return byReel && byReel[String(userName || "User")] ? byReel[String(userName || "User")] : null;
}

function tfSocialSaveLikeState(reelId, userName, liked, count) {
  if (typeof window.savePersistedLikeState === "function") {
    window.savePersistedLikeState(reelId, userName, liked, count);
    return;
  }
  const all = tfSocialRead(TF_LIKES_KEY, {});
  const key = String(reelId || "");
  if (!key) return;
  if (!all[key] || typeof all[key] !== "object") all[key] = {};
  all[key][String(userName || "User")] = {
    liked: Boolean(liked),
    count: Math.max(0, Number(count) || 0),
    updatedAt: Date.now()
  };
  tfSocialWrite(TF_LIKES_KEY, all);
}

function getLocalReelComments(reelId) {
  const all = tfSocialRead(TF_COMMENTS_KEY, {});
  const rows = all && Array.isArray(all[String(reelId)]) ? all[String(reelId)] : [];
  return rows;
}

function saveLocalReelComment(reelId, author, text) {
  const key = String(reelId || "");
  if (!key) return null;
  const all = tfSocialRead(TF_COMMENTS_KEY, {});
  if (!Array.isArray(all[key])) all[key] = [];
  const item = {
    id: "local-comment-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
    author: String(author || "User"),
    text: String(text || ""),
    timestamp: Date.now()
  };
  all[key].push(item);
  all[key] = all[key].slice(-500);
  tfSocialWrite(TF_COMMENTS_KEY, all);
  return item;
}

function mergeReelComments(serverComments, localComments) {
  const merged = [];
  const seen = new Set();
  [...(Array.isArray(serverComments) ? serverComments : []), ...(Array.isArray(localComments) ? localComments : [])].forEach((c) => {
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
  try {
    return localStorage.getItem("2friend_avatar_" + tfSocialResolveName(userName || "User")) || "";
  } catch (e) {
    return "";
  }
}

function renderProfileAvatarContent(container, userName) {
  if (!container) return;
  const name = tfSocialResolveName(userName || "User");
  const photo = getUserAvatarDataUrl(name);
  container.innerHTML = "";
  if (photo) {
    const img = document.createElement("img");
    img.src = photo;
    img.alt = name;
    img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;";
    container.appendChild(img);
  } else {
    container.textContent = tfSocialIsFounder(name) ? "2F" : (name.replace(/^@/, "").slice(0, 2).toUpperCase() || "U");
  }
}

function makeReelAvatar(userName) {
  const avatar = document.createElement("span");
  avatar.className = "reel-user-avatar";
  const photo = getUserAvatarDataUrl(userName);
  if (photo) {
    const img = document.createElement("img");
    img.src = photo;
    img.alt = tfSocialResolveName(userName);
    avatar.appendChild(img);
  } else {
    const name = tfSocialResolveName(userName || "User");
    avatar.textContent = tfSocialIsFounder(name) ? "2F" : (name.replace(/^@/, "").slice(0, 2).toUpperCase() || "U");
  }
  return avatar;
}

function insertEmojiIntoInput(inputId, emoji) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.value = (inp.value || "") + emoji;
  inp.focus();
}

function getBlockedUsersSetSafe() {
  if (typeof getBlockedUsersSet === "function") return getBlockedUsersSet();
  const arr = tfSocialRead(TF_BLOCKED_KEY, []);
  return new Set(Array.isArray(arr) ? arr : []);
}

function toggleUserSettingsDrawer() {
  const drawer = document.getElementById("userSettingsDrawer");
  if (!drawer) return;
  const isOpen = drawer.style.display === "flex";
  drawer.style.display = isOpen ? "none" : "flex";
  if (!isOpen) {
    const founder = tfSocialIsFounder(tfSocialCurrentUser());
    drawer.querySelectorAll("[data-founder-hide='true'], .logout-btn, .delete-account-btn").forEach((el) => {
      el.style.display = founder ? "none" : "";
    });
    const savedCnt = document.getElementById("settingsSavedCount");
    const blkCnt = document.getElementById("settingsBlockedCount");
    if (savedCnt && typeof bookmarkedVideosMap !== "undefined") savedCnt.textContent = `${bookmarkedVideosMap.size} ›`;
    if (blkCnt) blkCnt.textContent = `${getBlockedUsersSetSafe().size} ›`;
  }
}

function openBlockedUsersModal() {
  const modal = document.getElementById("blockedUsersModal");
  const listEl = document.getElementById("blockedUsersModalList");
  if (!modal || !listEl) return;
  const blocked = Array.from(getBlockedUsersSetSafe());
  if (blocked.length === 0) {
    listEl.textContent = "अभी आपने किसी भी यूज़र को ब्लॉक नहीं किया है।";
  } else {
    listEl.innerHTML = "";
    blocked.forEach((u) => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #262626;";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = tfSocialResolveName(u);
      const unbBtn = document.createElement("button");
      unbBtn.textContent = "Unblock";
      unbBtn.style.cssText = "background:#1f2937; color:#fff; border:1px solid #374151; padding:4px 10px; border-radius:6px; font-size:11px; cursor:pointer;";
      unbBtn.onclick = () => {
        const set = getBlockedUsersSetSafe();
        set.delete(u);
        tfSocialWrite(TF_BLOCKED_KEY, Array.from(set));
        openBlockedUsersModal();
      };
      row.appendChild(nameSpan);
      row.appendChild(unbBtn);
      listEl.appendChild(row);
    });
  }
  modal.classList.add("open");
}

function closeBlockedUsersModal() {
  document.getElementById("blockedUsersModal")?.classList.remove("open");
}

function canDeleteOwnVideo(videoItem) {
  const currentUser = tfSocialResolveName(tfSocialCurrentUser());
  if (!currentUser || currentUser === "User") return false;
  if (tfSocialIsFounder(currentUser)) return true;
  const owner = tfSocialResolveName(
    videoItem?.display_name || videoItem?.author || videoItem?.user || videoItem?.username || ""
  );
  return Boolean(owner && owner === currentUser);
}

function clearDeletedVideoFromCache(videoId, r2Key = "") {
  const targetId = String(videoId || "");
  const targetKey = String(r2Key || "");

  if (Array.isArray(window.__twofriendAllVideos)) {
    window.__twofriendAllVideos = window.__twofriendAllVideos.filter((v) => {
      const idMatch = targetId && String(v?.id || v?.reelId || v?.videoId || "") === targetId;
      const keyMatch = targetKey && String(v?.r2_key || v?.r2Key || v?.key || "") === targetKey;
      return !idMatch && !keyMatch;
    });
  }

  try {
    const cacheKey =
      (typeof SERVER_FEED_CACHE_KEY !== "undefined" && SERVER_FEED_CACHE_KEY)
        ? SERVER_FEED_CACHE_KEY
        : "2friend_server_feed_cache_v1";
    const parsed = tfSocialRead(cacheKey, null);
    if (parsed && Array.isArray(parsed.items)) {
      parsed.items = parsed.items.filter((v) => {
        const idMatch = targetId && String(v?.id || v?.reelId || v?.videoId || "") === targetId;
        const keyMatch = targetKey && String(v?.r2_key || v?.r2Key || v?.key || "") === targetKey;
        return !idMatch && !keyMatch;
      });
      tfSocialWrite(cacheKey, parsed);
    }
  } catch (e) {}
}

async function deleteOwnVideo(videoItem) {
  if (!videoItem || typeof videoItem !== "object") return false;
  if (!canDeleteOwnVideo(videoItem)) {
    tfSocialToast("आप सिर्फ़ अपना अपलोड किया हुआ वीडियो डिलीट कर सकते हैं।");
    return false;
  }

  const confirmed = window.confirm("क्या आप यह वीडियो हमेशा के लिए डिलीट करना चाहते हैं?");
  if (!confirmed) return false;

  const videoId = String(videoItem.id || videoItem.reelId || videoItem.videoId || "");
  const r2Key = String(videoItem.r2_key || videoItem.r2Key || videoItem.key || "");
  const actor = tfSocialResolveName(tfSocialCurrentUser());

  try {
    let res;
    if (typeof safeWorkerFetch === "function") {
      res = await safeWorkerFetch("/api/videos/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: videoId, r2_key: r2Key, user: actor })
      }, 12000);
    } else {
      const r = await fetch(`${TF_SOCIAL_API_BASE}/api/videos/delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: videoId, r2_key: r2Key, user: actor })
      });
      res = { ok: r.ok, data: await r.json().catch(() => null) };
    }

    if (!res || !res.ok) {
      tfSocialToast("वीडियो डिलीट नहीं हो सका। बाद में फिर कोशिश करें।");
      return false;
    }

    clearDeletedVideoFromCache(videoId, r2Key);
    if (videoId) {
      document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(videoId)}"]`)?.remove();
    }

    if (typeof invalidateServerFeedCache === "function") invalidateServerFeedCache();
    if (typeof syncFeedFromD1AndR2 === "function") {
      await syncFeedFromD1AndR2();
    } else if (typeof renderVideosIntoProfileGrid === "function") {
      renderVideosIntoProfileGrid(window.__twofriendAllVideos || []);
    }

    tfSocialToast("वीडियो डिलीट हो गया है।");
    return true;
  } catch (e) {
    tfSocialToast("नेटवर्क एरर: वीडियो डिलीट नहीं हो पाया।");
    return false;
  }
}

function createOwnVideoDeleteButton(videoItem) {
  if (!canDeleteOwnVideo(videoItem)) return null;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tf-delete-own-video-btn";
  btn.textContent = "Delete";
  btn.style.cssText =
    "margin-top:6px;width:100%;padding:6px 8px;border:none;border-radius:8px;" +
    "background:#b91c1c;color:#fff;font-size:12px;font-weight:700;cursor:pointer;";
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    deleteOwnVideo(videoItem);
  });
  return btn;
}
