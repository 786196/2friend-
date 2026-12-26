async function fetchServerFeedReels(forceRefresh = false) {
  let cached = null;
  try {
    const c = JSON.parse(localStorage.getItem(TF_CACHE_KEY) || "null");
    if (c && Array.isArray(c.items)) cached = c;
  } catch (e) {}

  if (!forceRefresh && cached && Number(cached.savedAt || 0) + TF_CACHE_TTL_MS > Date.now()) {
    return cached.items;
  }

  if (tfServerFeedFetchPromise) return tfServerFeedFetchPromise;

  tfServerFeedFetchPromise = (async () => {
    const endpoints = ["/api/feed", "/api/videos", "/api/reels"];
    const merged = [];
    const seenKeys = new Set();
    let anyEndpointSucceeded = false;

    for (const ep of endpoints) {
      let offset = 0;
      let keepGoing = true;

      while (keepGoing && merged.length < 200) {
        const res = await tfSafeFetch(`${ep}?limit=100&offset=${offset}`);
        if (!res.ok || !res.data || typeof res.data !== "object") break;

        anyEndpointSucceeded = true;
        const data = res.data;

        const list = Array.isArray(data)
          ? data
          : (Array.isArray(data.reels) ? data.reels
          : (Array.isArray(data.videos) ? data.videos
          : (Array.isArray(data.feed) ? data.feed
          : (Array.isArray(data.items) ? data.items
          : (Array.isArray(data.results) ? data.results
          : (Array.isArray(data.data) ? data.data : []))))));

        list.forEach(item => {
          if (!item || typeof item !== "object") return;
          const url = resolveFeedItemVideoUrl(item);
          const key = String(item.id || item.reelId || item.videoId || url);
          if (!key || seenKeys.has(key)) return;
          seenKeys.add(key);
          merged.push(item);
        });

        if (data.has_more === true && list.length > 0) {
          offset += list.length;
        } else {
          keepGoing = false;
        }
      }
    }

    if (merged.length > 0) {
      merged.sort((a, b) =>
        Number(b.created_at || b.createdAt || b.timestamp || 0) -
        Number(a.created_at || a.createdAt || a.timestamp || 0)
      );

      try {
        localStorage.setItem(
          TF_CACHE_KEY,
          JSON.stringify({ savedAt: Date.now(), items: merged.slice(0, 200) })
        );
      } catch (e) {}

      return merged;
    }

    const localFallback = await getLocalVideosFallback();
    if (localFallback.length > 0) return localFallback;

    return anyEndpointSucceeded
      ? []
      : (cached && Array.isArray(cached.items) ? cached.items : []);
  })();

  try {
    return await tfServerFeedFetchPromise;
  } finally {
    tfServerFeedFetchPromise = null;
  }
}
