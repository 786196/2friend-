// ==========================================
// 2friend — app-social.js
// (Follow, Likes, Comments Storage, Avatar, Settings & Blocked Users)
// ==========================================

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
  all[key][String(userName || "User")] = {
    liked: Boolean(liked),
    count: Math.max(0, Number(count) || 0),
    updatedAt: Date.now()
  };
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
  const item = {
    id: "local-comment-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
    author: String(author || "User"),
    text: String(text || ""),
    timestamp: Date.now()
  };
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
  try {
    return localStorage.getItem("2friend_avatar_" + resolvePublicDisplayName(userName || "User")) || "";
  } catch (e) {
    return "";
  }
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

function insertEmojiIntoInput(inputId, emoji) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.value = (inp.value || "") + emoji;
  inp.focus();
}

function toggleUserSettingsDrawer() {
  const drawer = document.getElementById("userSettingsDrawer");
  if (!drawer) return;
  const isOpen = drawer.style.display === "flex";
  drawer.style.display = isOpen ? "none" : "flex";
  if (!isOpen) {
    const savedCnt = document.getElementById("settingsSavedCount");
    const blkCnt = document.getElementById("settingsBlockedCount");
    if (savedCnt && typeof bookmarkedVideosMap !== "undefined") savedCnt.textContent = `${bookmarkedVideosMap.size} ›`;
    if (blkCnt && typeof getBlockedUsersSet === "function") blkCnt.textContent = `${getBlockedUsersSet().size} ›`;
  }
}

function openBlockedUsersModal() {
  const modal = document.getElementById("blockedUsersModal");
  const listEl = document.getElementById("blockedUsersModalList");
  if (!modal || !listEl) return;
  const blocked = typeof getBlockedUsersSet === "function" ? Array.from(getBlockedUsersSet()) : [];
  if (blocked.length === 0) {
    listEl.innerHTML = "अभी आपने किसी भी यूज़र को ब्लॉक नहीं किया है।";
  } else {
    listEl.innerHTML = "";
    blocked.forEach(u => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #262626;";
      row.innerHTML = `${u}`;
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

