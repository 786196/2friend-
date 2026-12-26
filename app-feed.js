// ==========================================
// 2friend — app-feed.js (Complete with Stories + Fixed Video Layout)
// ==========================================

function isFourDaysAdEligible() {
  try {
    let firstUsed = Number(localStorage.getItem(FIRST_USED_AT_KEY) || 0);
    if (!firstUsed || !Number.isFinite(firstUsed)) {
      firstUsed = Date.now();
      localStorage.setItem(FIRST_USED_AT_KEY, String(firstUsed));
    }
    return true;
  } catch (e) {
    return true;
  }
}

function applyFourDayAdVisibility() {
  const eligible = isFourDaysAdEligible();
  document.querySelectorAll('.ad-banner-strip, .reel-bottom-ad-bar, .story-inline-ad-card').forEach(el => {
    el.style.display = eligible ? '' : 'none';
  });
}

let safetyTarget = { reelId: "", author: "" };
let viewingProfileUser = null;
let isFeedFullscreenMode = false;
let selectedUploadAudioMixMode = "both";

const ROYALTY_FREE_CATALOG = {
  none: { label: "Original Audio (Copyright-Free)", type: "none" },
  track_desh_beats: { label: "Desh Ki Dhadkan (Copyright-Free)", type: "melody", notes: [261.63, 329.63, 392.00, 523.25, 392.00, 329.63], tempoMs: 360, wave: "triangle" },
  track_happy_vlog: { label: "Khushiyon Ka Safar (Copyright-Free)", type: "melody", notes: [293.66, 369.99, 440.00, 587.33, 440.00, 369.99], tempoMs: 320, wave: "sine" },
  track_emotional_flute: { label: "Shant Bansuri Dhun (Copyright-Free)", type: "melody", notes: [329.63, 392.00, 493.88, 587.33, 493.88, 392.00], tempoMs: 520, wave: "sine" },
  track_motivational: { label: "Jeet Ki Udaan (Motivational Tune)", type: "melody", notes: [220.00, 277.18, 329.63, 440.00, 554.37, 440.00], tempoMs: 300, wave: "triangle" },
  dialogue_shukriya: { label: "Dil Se Shukriya Dosto! (Royalty-Free)", type: "dialogue", speechText: "Dil se shukriya dosto, 2friend par judne ke liye!" },
  dialogue_namaste: { label: "Namaste India, Swagat Hai 2friend Par!", type: "dialogue", speechText: "Namaste India, swagat hai 2friend par!" }
};

let activeSynthCtx = null;
let activeSynthTimer = null;
let activePlayingTrackId = "none";

function stopRoyaltyFreeAudio() {
  if (activeSynthTimer) {
    clearInterval(activeSynthTimer);
    activeSynthTimer = null;
  }
  if (activeSynthCtx) {
    try { activeSynthCtx.close(); } catch (e) {}
    activeSynthCtx = null;
  }
  if ("speechSynthesis" in window) {
    try { window.speechSynthesis.cancel(); } catch (e) {}
  }
  activePlayingTrackId = "none";
  const prevBtn = document.getElementById("previewMusicBtn");
  if (prevBtn) prevBtn.textContent = "▶ सुनें";
}

function startRoyaltyFreeAudio(trackId, volumeLevel = 0.22) {
  stopRoyaltyFreeAudio();
  const spec = ROYALTY_FREE_CATALOG[trackId];
  if (!spec || spec.type === "none") return;
  activePlayingTrackId = trackId;
  if (spec.type === "dialogue") {
    if ("speechSynthesis" in window) {
      try {
        const utter = new SpeechSynthesisUtterance(spec.speechText);
        utter.lang = "hi-IN";
        utter.rate = 0.96;
        utter.volume = Math.min(1, Math.max(0.2, volumeLevel * 2.5));
        window.speechSynthesis.speak(utter);
      } catch (e) {}
    }
    return;
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    activeSynthCtx = ctx;
    let step = 0;
    const playNote = () => {
      if (!activeSynthCtx || activeSynthCtx.state === "closed") return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = spec.wave || "sine";
      osc.frequency.setValueAtTime(spec.notes[step % spec.notes.length], ctx.currentTime);
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.02, volumeLevel), ctx.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (spec.tempoMs / 1000) * 0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (spec.tempoMs / 1000) * 0.95);
      step++;
    };
    playNote();
    activeSynthTimer = setInterval(playNote, spec.tempoMs || 380);
  } catch (e) {}
}

function onRoyaltyFreeTrackChange() {
  stopRoyaltyFreeAudio();
  const sel = document.getElementById("royaltyFreeTrackSelect");
  const mixBox = document.getElementById("audioMixOptionsBox");
  if (!sel || !mixBox) return;
  mixBox.style.display = sel.value === "none" ? "none" : "flex";
}

function setUploadAudioMixMode(mode) {
  selectedUploadAudioMixMode = mode === "music_only" ? "music_only" : "both";
  const bothBtn = document.getElementById("mixModeBothBtn");
  const onlyBtn = document.getElementById("mixModeMusicOnlyBtn");
  if (bothBtn) bothBtn.classList.toggle("active", selectedUploadAudioMixMode === "both");
  if (onlyBtn) onlyBtn.classList.toggle("active", selectedUploadAudioMixMode === "music_only");
}

function togglePreviewRoyaltyFreeTrack() {
  const sel = document.getElementById("royaltyFreeTrackSelect");
  const btn = document.getElementById("previewMusicBtn");
  if (!sel || !btn) return;
  if (activePlayingTrackId !== "none") {
    stopRoyaltyFreeAudio();
    return;
  }
  if (sel.value === "none") {
    showAppToast("पहले सूची में से कोई कॉपीराइट-फ़्री गाना या डायलॉग चुनें।");
    return;
  }
  startRoyaltyFreeAudio(sel.value, 0.25);
  btn.textContent = "⏹ रोकें";
}

function enterFeedFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  if (!feed) return;
  isFeedFullscreenMode = true;
  feed.classList.add("tf-feed-fullscreen");
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(s => s.classList.add("tf-slide-fullscreen"));
  if (typeof syncFeedPlaybackOnScroll === "function") syncFeedPlaybackOnScroll();
}

function exitFeedFullscreen() {
  const feed = document.getElementById("reelsFeedContainer");
  isFeedFullscreenMode = false;
  if (feed) feed.classList.remove("tf-feed-fullscreen");
  document.querySelectorAll("#reelsFeedContainer .reel-slide").forEach(s => s.classList.remove("tf-slide-fullscreen"));
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
  if (typeof syncFeedPlaybackOnScroll === "function") syncFeedPlaybackOnScroll();
}

function handleSingleTapFullscreen(event, videoId, ctrlId, spkId) {
  if (event) event.stopPropagation();
  if (isFeedFullscreenMode) {
    togglePlayPauseOnly(videoId, ctrlId, spkId);
  } else {
    enterFeedFullscreen();
    try { window.history.pushState({ twofriendView: "fullscreen" }, ""); } catch (e) {}
    const video = document.getElementById(videoId);
    if (video && video.paused) {
      togglePlayPauseOnly(videoId, ctrlId, spkId);
    }
  }
}

function syncSlideOverlayAudio(slide, video) {
  if (!slide || !video) return;
  const trackId = slide.dataset.audioTrack || "none";
  const audioMode = slide.dataset.audioMode || "both";
  if (!trackId || trackId === "none") {
    stopRoyaltyFreeAudio();
    video.muted = typeof userPrefersMuted !== "undefined" ? userPrefersMuted : false;
    return;
  }
  if ((typeof userPrefersMuted !== "undefined" && userPrefersMuted) || video.paused) {
    stopRoyaltyFreeAudio();
    video.muted = true;
    return;
  }
  if (audioMode === "music_only") {
    video.muted = true;
    if (activePlayingTrackId !== trackId) {
      startRoyaltyFreeAudio(trackId, 0.28);
    }
  } else {
    video.muted = false;
    video.volume = 1.0;
    if (activePlayingTrackId !== trackId) {
      startRoyaltyFreeAudio(trackId, 0.14);
    }
  }
}

function togglePlayPauseOnly(videoId, ctrlId, spkId) {
  const video = document.getElementById(videoId);
  const ctrl = document.getElementById(ctrlId);
  const spk = document.getElementById(spkId);
  const slide = video ? video.closest(".reel-slide") : null;
  if (!video || !ctrl) return;
  if (video.paused || video.ended) {
    if (typeof pauseAndMuteOtherVideos === "function") pauseAndMuteOtherVideos(videoId);
    if (video.ended || video.currentTime >= MAX_VIDEO_DURATION_SEC) video.currentTime = 0;
    if (!video.getAttribute("src") && video.dataset.videoSrc) {
      video.src = video.dataset.videoSrc;
      video.load();
    } else if (video.readyState === 0) {
      video.load();
    }
    video.muted = typeof userPrefersMuted !== "undefined" ? userPrefersMuted : false;
    if (!video.muted) video.volume = 1.0;
    if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
    video.play().then(() => {
      ctrl.style.display = "none";
      syncSlideOverlayAudio(slide, video);
    }).catch(() => {
      video.muted = true;
      if (spk) spk.innerText = "🔇";
      video.play().then(() => {
        ctrl.style.display = "none";
      }).catch(() => {
        ctrl.style.display = "flex";
      });
    });
  } else {
    video.pause();
    stopRoyaltyFreeAudio();
    if (spk) spk.innerText = video.muted ? "🔇" : "🔊";
    ctrl.style.display = "flex";
  }
}

async function shareReel(reelId, videoId) {
  const slide = document.querySelector(`.reel-slide[data-reel-id="${CSS.escape(String(reelId))}"]`);
  const desc = slide?.querySelector(".reel-desc")?.textContent?.trim() || "2friend Video";
  const vid = document.getElementById(videoId);
  const rawCand = (vid && (vid.currentSrc || vid.dataset.videoSrc)) || "";
  const baseDomainUrl = (window.location.hostname === "2friend.app") ? window.location.href : APP_DOMAIN;
  const shareUrl = (rawCand && !rawCand.startsWith("blob:")) ? rawCand : baseDomainUrl;
  if (navigator.share) {
    try {
      await navigator.share({ title: "2friend Video", text: desc, url: shareUrl });
      return;
    } catch (e) {}
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(shareUrl);
      showAppToast("वीडियो लिंक कॉपी हो गया है!");
      return;
    } catch (e) {}
  }
  showAppToast("लिंक: " + shareUrl);
}

// ==========================================
// 2friend — Cloudflare D1/R2 से वीडियो वापस लोड करना (फ़ुल-स्क्रीन फ़िक्स के साथ)
// ==========================================

function invalidateServerFeedCache() {
  try { localStorage.removeItem(SERVER_FEED_CACHE_KEY); } catch (e) {}
}

function renderVideosIntoHomeFeed(videos) {
  const container = document.getElementById("reelsFeedContainer");
  if (!container) return;

  // स्टोरी को होम रील फ़ीड से अलग रखें
  const reelsOnly = (Array.isArray(videos) ? videos : []).filter(v => {
    const t = String(v.type || v.kind || "").toLowerCase();
    const cap = String(v.caption || v.title || "").toLowerCase();
    return t !== "story" && !cap.includes("story");
  });

  if (reelsOnly.length === 0) {
    container.innerHTML = `
      <div id="reelsFeedEmptyState" style="height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:24px; color:#9ca3af; gap:10px;">
        <div style="font-size:36px;">🎬</div>
        <div style="font-size:15px; font-weight:700; color:#f3f4f6;">अभी कोई वीडियो नहीं मिला</div>
        <div style="font-size:12.5px; max-width:260px;">नीचे <strong>+</strong> बटन से अपना वीडियो अपलोड करें।</div>
      </div>`;
    renderVideosIntoProfileGrid(videos);
    return;
  }

  container.innerHTML = "";
  reelsOnly.forEach((v, idx) => {
    const reelId = String(v.id || v.video_id || ("vid_" + idx));
    const author = resolvePublicDisplayName(v.author || v.user || v.username || "User");
    const caption = String(v.caption || v.title || v.desc || "");
    const rawUrl = String(v.url || v.video_url || v.videoUrl || "");
    const videoSrc = rawUrl.startsWith("http") ? rawUrl : (rawUrl ? `${API_BASE}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}` : "");
    if (!videoSrc) return;

    const vidId = `reelVid_${idx}`;
    const ctrlId = `reelCtrl_${idx}`;
    const spkId = `reelSpk_${idx}`;

    const slide = document.createElement("div");
    slide.className = "reel-slide";
    slide.style.cssText = "position:relative; width:100%; height:100%; overflow:hidden; background:#000;";
    slide.dataset.reelId = reelId;
    slide.dataset.author = author;
    slide.dataset.audioTrack = v.audioTrack || v.audio_track || "none";
    slide.dataset.audioMode = v.audioMode || v.audio_mode || "both";

    slide.innerHTML = `
      <video id="${vidId}" class="reel-video" style="width:100%; height:100%; object-fit:cover; display:block;" data-video-src="${videoSrc}" src="${idx < MAX_PRELOAD_VIDEOS ? videoSrc : ""}" playsinline webkit-playsinline loop preload="${idx < MAX_PRELOAD_VIDEOS ? "metadata" : "none"}" onclick="handleSingleTapFullscreen(event, '${vidId}', '${ctrlId}', '${spkId}')"></video>
      <div id="${ctrlId}" class="play-pause-overlay" style="display:flex; position:absolute; inset:0; align-items:center; justify-content:center; font-size:48px; color:#fff; background:rgba(0,0,0,0.18); cursor:pointer;" onclick="togglePlayPauseOnly('${vidId}', '${ctrlId}', '${spkId}')">▶</div>
      <div class="reel-info" style="position:absolute; left:14px; bottom:24px; right:76px; z-index:5; color:#fff; text-shadow:0 1px 4px rgba(0,0,0,0.8);">
        <div class="reel-author-row" style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
          <strong class="reel-author">${author}</strong>
          <button type="button" class="follow-chip" style="background:#ff2a6d;color:#fff;border:none;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:700;">Follow</button>
        </div>
        <div class="reel-desc" style="font-size:13px;">${caption}</div>
      </div>
      <div class="reel-actions" style="position:absolute; right:12px; bottom:28px; z-index:6; display:flex; flex-direction:column; gap:14px; align-items:center;">
        <button type="button" id="${spkId}" class="reel-action-btn" style="background:rgba(0,0,0,0.45);border:none;border-radius:50%;width:42px;height:42px;color:#fff;font-size:18px;" onclick="togglePlayPauseOnly('${vidId}', '${ctrlId}', '${spkId}')">🔊</button>
        <button type="button" class="reel-action-btn" style="background:rgba(0,0,0,0.45);border:none;border-radius:50%;width:42px;height:42px;color:#fff;font-size:18px;" onclick="shareReel('${reelId}', '${vidId}')">↗</button>
      </div>
    `;
    container.appendChild(slide);
  });

  renderVideosIntoProfileGrid(videos);
}

function renderVideosIntoProfileGrid(videos) {
  const activeUser = resolvePublicDisplayName(window.viewingProfileUser || window.loggedInUser || "User");
  const isFounder = isFounderAccount(activeUser);
  const myVideos = videos.filter(v => resolvePublicDisplayName(v.author || v.user || v.username || "") === activeUser);

  const postCountEl = document.getElementById("userPostCount");
  const ownCountEl = document.getElementById("profileOwnVideosCount");
  const ownListEl = document.getElementById("profileOwnVideosList");

  if (postCountEl) postCountEl.innerText = String(myVideos.length);
  if (ownCountEl) ownCountEl.innerText = String(myVideos.length);

  if (ownListEl) {
    ownListEl.innerHTML = "";
    if (myVideos.length === 0) {
      ownListEl.innerHTML = `<div style="font-size:12px; color:#888; padding:8px 0;">अभी कोई वीडियो अपलोड नहीं किया गया है।</div>`;
    } else {
      myVideos.forEach(v => {
        const rawUrl = String(v.url || v.video_url || v.videoUrl || "");
        const src = rawUrl.startsWith("http") ? rawUrl : (rawUrl ? `${API_BASE}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}` : "");
        const card = document.createElement("div");
        card.style.cssText = "background:#111; border:1px solid #262626; border-radius:10px; overflow:hidden;";
        card.innerHTML = `<video src="${src}" playsinline muted preload="metadata" style="width:100%; height:140px; object-fit:cover; display:block;"></video>`;
        ownListEl.appendChild(card);
      });
    }
  }

  const dlCountEl = document.getElementById("profileDownloadedVideosCount");
  const dlListEl = document.getElementById("profileDownloadedVideosList");
  if (isFounder && dlCountEl && dlListEl) {
    dlCountEl.innerText = String(videos.length);
    dlListEl.innerHTML = "";
    videos.forEach(v => {
      const rawUrl = String(v.url || v.video_url || v.videoUrl || "");
      const src = rawUrl.startsWith("http") ? rawUrl : (rawUrl ? `${API_BASE}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}` : "");
      const card = document.createElement("div");
      card.style.cssText = "background:#111; border:1px solid #262626; border-radius:10px; overflow:hidden;";
      card.innerHTML = `<video src="${src}" playsinline muted preload="metadata" style="width:100%; height:120px; object-fit:cover; display:block;"></video>`;
      dlListEl.appendChild(card);
    });
  }
}

// ==========================================
// 2friend — गोलाकार स्टोरी बार (24h, होम फ़ीड से अलग)
// ==========================================

function renderStoriesBar() {
  const bar = document.getElementById("storiesBarContainer");
  if (!bar) return;

  const currentUser = resolvePublicDisplayName(window.loggedInUser || "User");
  const allVideos = Array.isArray(window.__twofriendAllVideos) ? window.__twofriendAllVideos : [];
  const stories = allVideos.filter(v => String(v.type || v.kind || "").toLowerCase() === "story" || String(v.caption || "").toLowerCase().includes("story"));

  let html = `
    <div class="story-item" onclick="if(typeof openStoryCreator==='function') openStoryCreator();" style="display:flex; flex-direction:column; align-items:center; gap:4px; cursor:pointer; flex-shrink:0;">
      <div style="width:62px; height:62px; border-radius:50%; border:2px dashed #4ade80; display:flex; align-items:center; justify-content:center; font-size:24px; color:#4ade80; background:#14161f;">+</div>
      <span style="font-size:11px; color:#e5e7eb; max-width:66px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Your Story</span>
    </div>
  `;

  stories.forEach((s) => {
    const author = resolvePublicDisplayName(s.author || s.user || s.username || currentUser);
    const initials = author.slice(0, 2).toUpperCase();
    const rawUrl = String(s.url || s.video_url || s.videoUrl || "");
    const src = rawUrl.startsWith("http") ? rawUrl : (rawUrl ? `${API_BASE}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}` : "");
    html += `
      <div class="story-item" onclick="if(typeof openStoryModalWithData==='function') openStoryModalWithData('${src}', '${author}', '${String(s.caption || '').replace(/'/g, '')}');" style="display:flex; flex-direction:column; align-items:center; gap:4px; cursor:pointer; flex-shrink:0;">
        <div style="width:62px; height:62px; border-radius:50%; padding:2px; background:linear-gradient(45deg,#ff2a6d,#f59e0b); display:flex; align-items:center; justify-content:center;">
          <div style="width:100%; height:100%; border-radius:50%; background:#111; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:14px;">${initials}</div>
        </div>
        <span style="font-size:11px; color:#e5e7eb; max-width:66px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${author}</span>
      </div>
    `;
  });

  bar.innerHTML = html;
}

async function syncFeedFromD1AndR2() {
  const endpoints = ["/api/feed", "/api/videos", "/api/reels"];
  let videos = [];

  for (const ep of endpoints) {
    const res = await safeWorkerFetch(ep, {}, 15000);
    if (res.ok && res.data) {
      const list = Array.isArray(res.data) ? res.data : (res.data.videos || res.data.reels || res.data.feed || []);
      if (Array.isArray(list) && list.length > 0) {
        videos = list;
        break;
      }
    }
  }

  if (videos.length > 0) {
    window.__twofriendAllVideos = videos;
    try { localStorage.setItem(SERVER_FEED_CACHE_KEY, JSON.stringify({ ts: Date.now(), videos })); } catch (e) {}
    renderVideosIntoHomeFeed(videos);
  }
  renderStoriesBar();
  return videos;
}

window.addEventListener("load", () => {
  syncFeedFromD1AndR2();
});
