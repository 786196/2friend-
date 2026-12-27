const FOUNDER_REWARDS_KEY = "2friend_founder_top6_rewards_v2";
const DELETED_REWARD_USERS_KEY = "2friend_deleted_reward_users_v1";
const ALLOWED_REWARD_AMOUNTS = [];
const DEFAULT_TOP6_REWARD_USERS = [];
let founderRewardCandidates = [];

function lockFounderIdentity() {
  try {
    const fbUser = window.firebaseAuth && window.firebaseAuth.currentUser;
    const isFounder =
      (typeof isFounderFirebaseUser === "function" && isFounderFirebaseUser(fbUser)) ||
      (typeof isFounderAccount === "function" && isFounderAccount(loggedInUser));

    if (!isFounder) return false;

    if (typeof loggedInUser !== "undefined") {
      loggedInUser = "2friend founder";
    }
    if (typeof viewingProfileUser !== "undefined" && viewingProfileUser && String(viewingProfileUser).toLowerCase() === "2friend founder") {
      viewingProfileUser = null;
    }

    const profileEl = document.getElementById("profileUsername");
    const headerEl = document.getElementById("displayUser");
    const badgeEl = document.getElementById("founderBadgePill");
    if (profileEl) profileEl.textContent = "2friend founder";
    if (headerEl) headerEl.textContent = "2friend founder";
    if (badgeEl) badgeEl.style.display = "inline-flex";
    return true;
  } catch (e) {
    return false;
  }
}

function getDeletedRewardUsersSet() {
  try {
    const arr = JSON.parse(localStorage.getItem(DELETED_REWARD_USERS_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function markRewardUserDeleted(userName) {
  try {
    const set = getDeletedRewardUsersSet();
    set.add(resolvePublicDisplayName(userName));
    localStorage.setItem(DELETED_REWARD_USERS_KEY, JSON.stringify(Array.from(set)));
  } catch (e) {}
}

function getDownloadedUsersForRewards() {
  const deletedSet = getDeletedRewardUsersSet();
  const merged = new Map();
  founderRewardCandidates.forEach(u => {
    if (u && u.name) {
      const pub = resolvePublicDisplayName(u.name);
      if (!deletedSet.has(pub)) {
        merged.set(pub, { ...u, rewardCount: Math.max(0, Number(u.rewardCount) || (u.paid ? 1 : 0)) });
      }
    }
  });

  const regMap = getRegisteredUsersMap();
  Object.values(regMap).forEach((u, idx) => {
    if (!u || !u.publicName) return;
    const pub = resolvePublicDisplayName(u.publicName);
    if (isFounderAccount(pub) || deletedSet.has(pub)) return;
    if (!merged.has(pub)) {
      merged.set(pub, { id: "rwd-reg-" + idx + "-" + pub, name: pub, amount: 20, approved: false, paytm: "", paid: false, rewardCount: 0 });
    }
  });

  return Array.from(merged.values());
}

function syncOnlineUsersToRewardsList(onlineNamesArray) {
  if (!isFounderAccount(loggedInUser) || !Array.isArray(onlineNamesArray)) return;
  const deletedSet = getDeletedRewardUsersSet();
  let changed = false;

  onlineNamesArray.forEach(rawName => {
    const pub = resolvePublicDisplayName(rawName);
    if (!pub || isFounderAccount(pub) || deletedSet.has(pub)) return;
    const exists = founderRewardCandidates.some(u => resolvePublicDisplayName(u.name) === pub);
    if (!exists) {
      founderRewardCandidates.unshift({
        id: "rwd-live-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
        name: pub, amount: 20, approved: false, paytm: "", paid: false, rewardCount: 0, isOnlineNow: true
      });
      changed = true;
    }
  });

  if (changed) {
    saveFounderRewardsState();
    renderFounderRewardsPanel();
  }
}

function loadFounderRewardsState() {
  try {
    const raw = localStorage.getItem(FOUNDER_REWARDS_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        founderRewardCandidates = parsed.map(item => ({
          ...item,
          amount: Number(item.amount) > 0 ? Number(item.amount) : 20,
          paytm: String(item.paytm || ""),
          paid: Boolean(item.paid),
          rewardCount: Math.max(0, Number(item.rewardCount) || (item.paid ? 1 : 0))
        }));
        founderRewardCandidates = getDownloadedUsersForRewards();
        return;
      }
    }
  } catch (e) {}
  founderRewardCandidates = DEFAULT_TOP6_REWARD_USERS.map(item => ({ ...item }));
  founderRewardCandidates = getDownloadedUsersForRewards();
  saveFounderRewardsState();
}

function saveFounderRewardsState() {
  try { localStorage.setItem(FOUNDER_REWARDS_KEY, JSON.stringify(founderRewardCandidates)); } catch (e) {}
}

async function syncTop6FromServer() {
  if (!isFounderAccount(loggedInUser)) return;
  const res = await safeWorkerFetch("/api/rewards/top6");
  if (!res.ok || !res.data) return;
  const arr = Array.isArray(res.data) ? res.data : (Array.isArray(res.data.users) ? res.data.users : []);
  if (arr.length > 0) {
    const existingMap = new Map(founderRewardCandidates.map(x => [resolvePublicDisplayName(x.name), x]));
    founderRewardCandidates = arr.map((u, idx) => {
      const pubName = resolvePublicDisplayName(u.name || u.username || `@user_${idx + 1}`);
      const prev = existingMap.get(pubName);
      const parsedAmt = Number(u.amount ?? u.rewardAmount ?? (prev ? prev.amount : 20));
      return {
        id: String(u.id || (prev ? prev.id : `rwd-${idx + 1}`)),
        name: pubName,
        amount: Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : 20,
        approved: prev ? Boolean(prev.approved) : Boolean(u.approved),
        paytm: String((prev && prev.paytm) || u.paytm || ""),
        paid: prev ? Boolean(prev.paid) : Boolean(u.paid),
        rewardCount: Math.max(Number(u.rewardCount || 0), prev ? Number(prev.rewardCount || 0) : (u.paid ? 1 : 0))
      };
    });
    founderRewardCandidates = getDownloadedUsersForRewards();
    saveFounderRewardsState();
    renderFounderRewardsPanel();
  }
}

function selectRewardAmount(userId, amount, skipRerender = false) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  const numericAmt = Number(amount);
  if (!target || !Number.isFinite(numericAmt) || numericAmt <= 0) return;
  if (Number(target.amount) !== numericAmt) {
    target.amount = numericAmt;
    target.approved = false;
    target.paid = false;
  }
  saveFounderRewardsState();
  if (!skipRerender) renderFounderRewardsPanel();
}

async function approveUserReward(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  const amountToSend = Number(target.amount);
  if (!Number.isFinite(amountToSend) || amountToSend <= 0) {
    showAppToast("पहले सही इनाम राशि लिखकर सेव करें।");
    return;
  }
  const roundNumber = (Number(target.rewardCount) || 0) + 1;
  target.amount = amountToSend;
  target.approved = true;
  target.paid = false;
  saveFounderRewardsState();
  renderFounderRewardsPanel();

  const userApprovalMessage = "आपका Creator Bonus अप्रूव हो गया है";
  appendChatBubbleForPartner(target.name, userApprovalMessage, true, true);
  try { await sendChatMessage(FOUNDER_DISPLAY_NAME, target.name, userApprovalMessage); } catch (e) {}

  await safeWorkerFetch("/api/rewards/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      approvedBy: FOUNDER_DISPLAY_NAME,
      userId: target.id,
      username: target.name,
      amount: amountToSend,
      round: roundNumber,
      paytm: target.paytm || "",
      notificationText: userApprovalMessage
    })
  });

  showAppToast(`✅ ${target.name} को Creator Bonus #${roundNumber} के लिए मैसेज भेज दिया गया है।`);
}

function saveUserPaytmNumber(userId, paytmValue) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  target.paytm = String(paytmValue || "").trim();
  saveFounderRewardsState();
  renderFounderRewardsPanel();
}

function markRewardAsPaid(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  if (!target.paid) {
    target.paid = true;
    target.rewardCount = (Number(target.rewardCount) || 0) + 1;
  } else {
    target.paid = false;
    target.rewardCount = Math.max(0, (Number(target.rewardCount) || 1) - 1);
  }
  saveFounderRewardsState();
  renderFounderRewardsPanel();
}

function startNextRewardRound(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (!target) return;
  target.approved = false;
  target.paid = false;
  saveFounderRewardsState();
  renderFounderRewardsPanel();
}

async function deleteRewardCandidate(userId) {
  const target = founderRewardCandidates.find(u => u.id === userId);
  if (target && target.name) markRewardUserDeleted(target.name);
  founderRewardCandidates = founderRewardCandidates.filter(u => u.id !== userId);
  saveFounderRewardsState();
  renderFounderRewardsPanel();

  await safeWorkerFetch("/api/rewards/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deletedBy: FOUNDER_DISPLAY_NAME, userId })
  });
}

async function clearAllRewardCandidates() {
  founderRewardCandidates.forEach(u => {
    if (u && u.name) markRewardUserDeleted(u.name);
  });
  founderRewardCandidates = [];
  saveFounderRewardsState();
  renderFounderRewardsPanel();

  await safeWorkerFetch("/api/rewards/clear", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deletedBy: FOUNDER_DISPLAY_NAME })
  });

  showAppToast("🗑️ Creator Bonus सूची डिलीट कर दी गई है।");
}

function renderFounderRewardsPanel() {
  const listEl = document.getElementById("founderRewardsList");
  if (!listEl) return;

  if (founderRewardCandidates.length === 0) {
    listEl.innerHTML = `<div style="font-size:11.5px; color:#9ca3af; padding:8px 0; text-align:center;">कोई Creator Bonus सूची सक्रिय नहीं है।</div>`;
    return;
  }

  listEl.innerHTML = "";
  founderRewardCandidates.forEach((u, index) => {
    const currentAmt = Number(u.amount) > 0 ? Number(u.amount) : 20;
    const paidTimes = Math.max(0, Number(u.rewardCount) || 0);
    const nextRoundNum = u.paid ? paidTimes : paidTimes + 1;
    const card = document.createElement("div");
    card.className = "reward-user-card";

    const topRow = document.createElement("div");
    topRow.className = "reward-user-top";
    topRow.innerHTML = `
      <span><strong style="color:#ffb74d;">#${index + 1}</strong> <strong>${u.name}</strong></span>
      <span style="color:#4ade80; font-size:11px; font-weight:700;">${paidTimes > 0 ? `🏆 ${paidTimes} बार Bonus मिला` : "📲 App User"}</span>
    `;

    const amtRow = document.createElement("div");
    amtRow.className = "reward-amount-row";
    ALLOWED_REWARD_AMOUNTS.forEach(amt => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `amt-chip-btn ${currentAmt === amt ? "selected" : ""}`;
      chip.textContent = `₹${amt}`;
      chip.onclick = () => selectRewardAmount(u.id, amt);
      amtRow.appendChild(chip);
    });

    const actRow = document.createElement("div");
    actRow.className = "reward-action-row";

    const appBtn = document.createElement("button");
    appBtn.type = "button";
    appBtn.className = `reward-approve-btn ${u.approved ? "approved" : ""}`;
    appBtn.textContent = u.approved ? `✓ Approved #${nextRoundNum} (₹${currentAmt})` : `Approve #${nextRoundNum} (₹${currentAmt})`;
    appBtn.onclick = () => approveUserReward(u.id);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "reward-del-btn";
    delBtn.textContent = "Delete";
    delBtn.onclick = () => deleteRewardCandidate(u.id);

    actRow.appendChild(appBtn);
    actRow.appendChild(delBtn);

    const customBox = document.createElement("div");
    customBox.style.cssText = "display:flex; gap:6px; align-items:center; width:100%;";
    const customInput = document.createElement("input");
    customInput.type = "number";
    customInput.inputMode = "decimal";
    customInput.min = "1";
    customInput.value = String(currentAmt);
    customInput.placeholder = "Creator Bonus राशि लिखें (₹)";
    customInput.style.cssText = "flex:1; min-width:0; padding:6px 8px; border-radius:7px; border:1px solid #374151; background:#14151c; color:#fff; font-size:12px;";
    customInput.oninput = () => {
      const rawVal = customInput.value.trim();
      if (!rawVal) return;
      const val = parseInt(rawVal, 10);
      if (Number.isFinite(val) && val > 0) {
        selectRewardAmount(u.id, val, true);
        appBtn.classList.remove("approved");
        appBtn.textContent = `Approve #${paidTimes + 1} (₹${val})`;
        amtRow.querySelectorAll(".amt-chip-btn").forEach(c => c.classList.toggle("selected", c.textContent === `₹${val}`));
      }
    };
    const customSetBtn = document.createElement("button");
    customSetBtn.type = "button";
    customSetBtn.textContent = "राशि सेट करें";
    customSetBtn.style.cssText = "padding:6px 10px; border-radius:7px; border:none; background:#d97706; color:#fff; font-size:12px; font-weight:700; cursor:pointer; white-space:nowrap;";
    customSetBtn.onclick = () => {
      const val = Number(customInput.value.trim());
      if (!Number.isFinite(val) || val <= 0) {
        showAppToast("कृपया ₹1 या उससे अधिक सही राशि लिखें।");
        customInput.focus();
        return;
      }
      selectRewardAmount(u.id, val);
      showAppToast(`Creator Bonus राशि ₹${val} सेव हो गई है।`);
    };
    customBox.appendChild(customInput);
    customBox.appendChild(customSetBtn);

    const paytmRow = document.createElement("div");
    paytmRow.className = "reward-paytm-row";
    const paytmInput = document.createElement("input");
    paytmInput.type = "text";
    paytmInput.className = "reward-paytm-input";
    paytmInput.placeholder = "Paytm फ़ोन नंबर या UPI डालें";
    paytmInput.value = u.paytm || "";
    const paytmSaveBtn = document.createElement("button");
    paytmSaveBtn.type = "button";
    paytmSaveBtn.className = "reward-save-paytm-btn";
    paytmSaveBtn.textContent = u.paytm ? "Saved ✓" : "Save";
    paytmSaveBtn.onclick = () => {
      saveUserPaytmNumber(u.id, paytmInput.value);
      showAppToast("Paytm / UPI नंबर सेव हो गया है।");
    };
    paytmRow.appendChild(paytmInput);
    paytmRow.appendChild(paytmSaveBtn);

    const paidBtn = document.createElement("button");
    paidBtn.type = "button";
    paidBtn.className = `reward-paid-btn ${u.paid ? "paid" : ""}`;
    paidBtn.textContent = u.paid ? `✓ Paid #${paidTimes} (₹${currentAmt})` : `Paid #${nextRoundNum} मार्क करें`;
    paidBtn.onclick = () => markRewardAsPaid(u.id);

    card.appendChild(topRow);
    card.appendChild(amtRow);
    card.appendChild(actRow);
    card.appendChild(customBox);
    card.appendChild(paytmRow);
    card.appendChild(paidBtn);

    if (u.paid) {
      const nextRoundBtn = document.createElement("button");
      nextRoundBtn.type = "button";
      nextRoundBtn.style.cssText = "width:100%; background:#1f2937; color:#fbbf24; border:1px solid #d97706; padding:7px 10px; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer;";
      nextRoundBtn.textContent = `🔄 अगला Creator Bonus (#${paidTimes + 1}) देने के लिए नया राउंड शुरू करें`;
      nextRoundBtn.onclick = () => startNextRewardRound(u.id);
      card.appendChild(nextRoundBtn);
    }

    listEl.appendChild(card);
  });
}

async function refreshFounderLiveUsersCount(isManual = false) {
  if (!isFounderAccount(loggedInUser)) return;
  const onlineEl = document.getElementById("founderOnlineNowCount");
  const totalEl = document.getElementById("founderTotalActiveCount");
  const listEl = document.getElementById("founderOnlineUsersList");
  const hintEl = document.getElementById("founderLiveSyncHint");
  if (!onlineEl || !totalEl) return;

  let onlineCount = 0;
  let totalActive24h = 0;
  let onlineNames = [];

  const res = await safeWorkerFetch(`/api/presence/stats?requester=${encodeURIComponent(FOUNDER_DISPLAY_NAME)}`);
  if (res.ok && res.data && typeof res.data.onlineCount === "number") {
    onlineCount = res.data.onlineCount;
    totalActive24h = typeof res.data.active24hCount === "number" ? res.data.active24hCount : onlineCount;
    onlineNames = Array.isArray(res.data.onlineUsers) ? res.data.onlineUsers : [];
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

  const uniqueOnlineNames = Array.from(new Set(onlineNames)).map(n => resolvePublicDisplayName(n)).filter(Boolean);
  if (listEl) {
    listEl.innerHTML = "";
    uniqueOnlineNames.slice(0, 12).forEach(pubName => {
      const pill = document.createElement("span");
      pill.className = "live-user-pill";
      pill.textContent = "🟢 " + pubName;
      listEl.appendChild(pill);
    });
  }

  syncOnlineUsersToRewardsList(uniqueOnlineNames);

  if (hintEl && isManual) {
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    hintEl.textContent = `अंतिम अपडेट: ${nowStr} • हर 60 सेकंड में ऑटो-अपडेट`;
  }
}

async function openFounderModerationDelete(reasonLabel) {
  if (!isFounderAccount(loggedInUser)) {
    showAppToast("यह सुविधा केवल 2friend founder के लिए है।");
    return;
  }
  const targetId = currentActiveReelId || "";
  if (!targetId) {
    showAppToast("पहले होम फ़ीड पर वह वीडियो चलाएं जिसे हटाना है।");
    return;
  }
  const ok = confirm(`क्या आप इस वीडियो को "${reasonLabel}" के तहत स्थायी रूप से डिलीट करना चाहते हैं?`);
  if (!ok) return;
  try {
    await deleteVideoFromEverywhere(targetId, reasonLabel);
    showAppToast(`🗑️ वीडियो (${reasonLabel}) सर्वर से डिलीट हो गया है।`);
  } catch (err) {
    showAppToast("वीडियो डिलीट नहीं हुआ: " + String(err?.message || "कृपया फिर प्रयास करें।").slice(0, 120));
  }
}

async function openFounderDeleteForVideo(reelId, author) {
  if (!isFounderAccount(loggedInUser)) {
    showAppToast("यह सुविधा केवल 2friend founder के लिए है।");
    return;
  }
  const cleanId = String(reelId || "");
  if (!cleanId) return;

  const choice = prompt(
    `यूज़र: ${author}\nइस वीडियो को डिलीट करने का कारण चुनें (1, 2, 3 या 4 लिखें):\n1 = हिंसा वाला वीडियो\n2 = धार्मिक विरुद्ध वीडियो\n3 = अश्लील कंटेंट\n4 = गलती से वीडियो डल गया है, उसे डिलीट करें`
  );
  if (choice === null) return;

  let reasonLabel = "";
  if (choice.trim() === "1") reasonLabel = "हिंसा वाला वीडियो";
  else if (choice.trim() === "2") reasonLabel = "धार्मिक विरुद्ध वीडियो";
  else if (choice.trim() === "3") reasonLabel = "अश्लील कंटेंट";
  else if (choice.trim() === "4") reasonLabel = "गलती से वीडियो डल गया है, उसे डिलीट करें";
  else {
    showAppToast("कृपया केवल 1, 2, 3 या 4 चुनें।");
    return;
  }

  const ok = confirm(`क्या आप ${author} के इस वीडियो को "${reasonLabel}" के तहत स्थायी रूप से डिलीट करना चाहते हैं?`);
  if (!ok) return;

  await deleteVideoFromEverywhere(cleanId, reasonLabel);
  showAppToast(`🗑️ वीडियो (${reasonLabel}) स्थायी रूप से डिलीट हो गया है।`);
}

function attachFounderVideoDeleteButtons() {
  if (!isFounderAccount(loggedInUser)) return;
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(slide => {
    if (slide.querySelector(".founder-video-del-btn")) return;
    const reelId = slide.dataset.reelId || "";
    const publicAuthor = resolvePublicDisplayName(slide.dataset.author || "");
    const founderDelBtn = document.createElement("button");
    founderDelBtn.type = "button";
    founderDelBtn.className = "founder-video-del-btn";
    founderDelBtn.title = "Founder Delete (इस वीडियो को हटाएँ)";
    founderDelBtn.textContent = "🗑️";
    founderDelBtn.style.cssText = "position:absolute;top:14px;right:14px;z-index:25;width:36px;height:36px;border-radius:50%;border:1px solid rgba(255,80,80,0.65);background:rgba(120,0,0,0.85);color:#fff;font-size:16px;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.5);";
    founderDelBtn.onclick = (e) => {
      e.stopPropagation();
      openFounderDeleteForVideo(reelId, publicAuthor);
    };
    slide.appendChild(founderDelBtn);
  });
}

function syncFounderProfilePanels(isOwnProfile, isFounder) {
  if (isFounder) lockFounderIdentity();
  const livePanel = document.getElementById("founderLiveUsersPanel");
  if (livePanel) {
    livePanel.style.display = (isOwnProfile && isFounder) ? "block" : "none";
    if (isOwnProfile && isFounder) refreshFounderLiveUsersCount(false);
  }
  const rewardsPanel = document.getElementById("founderRewardsPanel");
  if (rewardsPanel) {
    rewardsPanel.style.display = (isOwnProfile && isFounder) ? "block" : "none";
    if (isOwnProfile && isFounder) renderFounderRewardsPanel();
  }
  const modPanel = document.getElementById("founderModerationPanel");
  if (modPanel) modPanel.style.display = (isOwnProfile && isFounder) ? "flex" : "none";
}

window.twofriendAdmin = {
  lockFounderIdentity,
  refreshFounderLiveUsersCount,
  syncOnlineUsersToRewardsList,
  loadFounderRewardsState,
  syncTop6FromServer,
  renderFounderRewardsPanel,
  openFounderModerationDelete,
  openFounderDeleteForVideo,
  attachFounderVideoDeleteButtons,
  syncFounderProfilePanels
};

window.addEventListener("DOMContentLoaded", () => {
  loadFounderRewardsState();
  if (isFounderAccount(loggedInUser)) {
    lockFounderIdentity();
    syncTop6FromServer();
    attachFounderVideoDeleteButtons();
  }
  setInterval(() => {
    if (isFounderAccount(loggedInUser)) {
      lockFounderIdentity();
      syncTop6FromServer();
    }
  }, 30000);
});
