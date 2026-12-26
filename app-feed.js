// ==========================================
// 2friend — app-feed.js
// (Ads Visibility, Royalty-Free Audio, Fullscreen, Play/Pause & Share)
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

