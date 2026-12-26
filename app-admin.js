// ==========================================
// 2friend — app-admin.js (Complete & Fixed)
// ==========================================

window.loggedInUser = window.loggedInUser || "User";

async function refreshFounderLiveUsersCount(isManual = false) {
  if (typeof isFounderAccount !== "function" || !isFounderAccount(window.loggedInUser)) return;
  const onlineEl = document.getElementById("founderOnlineNowCount");
  const totalEl = document.getElementById("founderTotalActiveCount");
  const listEl = document.getElementById("founderOnlineUsersList");
  const hintEl = document.getElementById("founderLiveSyncHint");
  if (!onlineEl || !totalEl) return;

  let onlineCount = 0;
  let totalActive24h = 0;
  let onlineNames = [];

  if (typeof safeWorkerFetch === "function") {
    const res = await safeWorkerFetch(`/api/presence/stats?requester=${encodeURIComponent(FOUNDER_DISPLAY_NAME)}`);
    if (res.ok && res.data && typeof res.data.onlineCount === "number") {
      onlineCount = res.data.onlineCount;
      totalActive24h = typeof res.data.active24hCount === "number" ? res.data.active24hCount : onlineCount;
      onlineNames = Array.isArray(res.data.onlineUsers) ? res.data.onlineUsers : [];
    }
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

  const uniqueOnlineNames = Array.from(new Set(onlineNames))
    .map(n => (typeof resolvePublicDisplayName === "function" ? resolvePublicDisplayName(n) : String(n)))
    .filter(Boolean);

  if (listEl) {
    listEl.innerHTML = "";
    uniqueOnlineNames.slice(0, 12).forEach(pubName => {
      const pill = document.createElement("span");
      pill.className = "live-user-pill";
      pill.textContent = pubName;
      listEl.appendChild(pill);
    });
  }

  if (typeof syncOnlineUsersToRewardsList === "function") {
    syncOnlineUsersToRewardsList(uniqueOnlineNames);
  }

  if (hintEl && isManual) {
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    hintEl.textContent = `अंतिम अपडेट: ${nowStr} • हर 60 सेकंड में ऑटो-अपडेट`;
  }
}

// Navigation
function navigateTab(tabName, btnEl) {
  document.querySelectorAll(".screen-view").forEach(v => v.classList.remove("active"));
  document.querySelectorAll(".nav-tab").forEach(b => b.classList.remove("active"));
  const target = document.getElementById("view-" + tabName);
  if (target) target.classList.add("active");
  if (btnEl) btnEl.classList.add("active");
}

// Profile Screen (2friend founder से Log Out व Delete हटाकर Panels दिखाना)
function renderProfileScreenForUser(userName) {
  const pubName = resolvePublicDisplayName(userName || window.loggedInUser || "User");
  const isFounder = isFounderAccount(pubName);

  const nameEl = document.getElementById("profileUsername");
  if (nameEl) nameEl.innerText = pubName;

  const avatarEl = document.getElementById("profileAvatarPic");
  if (avatarEl && typeof renderProfileAvatarContent === "function") {
    renderProfileAvatarContent(avatarEl, pubName);
  }

  const badge = document.getElementById("founderBadgePill");
  if (badge) badge.style.display = isFounder ? "inline-flex" : "none";

  // 2friend founder से लॉगआउट और डिलीट बटन हटाएं
  const safetyBox = document.getElementById("accountSafetyBox");
  const logoutBtn = document.getElementById("profileLogoutBtn");
  const deleteBtn = document.getElementById("profileDeleteAccountBtn");
  if (safetyBox) safetyBox.style.display = isFounder ? "none" : "block";
  if (logoutBtn) logoutBtn.style.display = isFounder ? "none" : "inline-block";
  if (deleteBtn) deleteBtn.style.display = isFounder ? "none" : "inline-block";

  // 2friend founder के पैनल दिखाएं
  const livePanel = document.getElementById("founderLiveUsersPanel");
  const rewardsPanel = document.getElementById("founderRewardsPanel");
  const broadcastPanel = document.getElementById("founderBroadcastPanel");
  if (livePanel) livePanel.style.display = isFounder ? "block" : "none";
  if (rewardsPanel) rewardsPanel.style.display = isFounder ? "block" : "none";
  if (broadcastPanel) broadcastPanel.style.display = isFounder ? "block" : "none";

  if (isFounder && typeof refreshFounderLiveUsersCount === "function") {
    refreshFounderLiveUsersCount(false);
  }
}

// Auto-Login Boot
function initApp() {
  if (typeof applyRepoLogoFallback === "function") applyRepoLogoFallback();
  if (typeof applyFourDayAdVisibility === "function") applyFourDayAdVisibility();
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    const session = raw ? JSON.parse(raw) : null;
    if (session && session.publicName) {
      completeLoginSession(session.publicName);
    }
  } catch (e) {}
}

document.addEventListener("DOMContentLoaded", initApp);
window.addEventListener("load", () => {
  if (typeof applyRepoLogoFallback === "function") applyRepoLogoFallback();
  if (typeof applyFourDayAdVisibility === "function") applyFourDayAdVisibility();
});
