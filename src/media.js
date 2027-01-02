export const STORY_TTL_MS = 86400000;
const STORY_CLEANUP_BATCH = 100;

export async function handleMediaRoutes(ctxData) {
  const {
    request, env, ctx, url, path, method, cors,
    uid, actorName, requireUser, isAdmin, body,
    helpers
  } = ctxData;
  const {
    json, addCors, cleanText, clamp, normalizeDisplayName,
    resolveVerifiedUserName, encodeMediaPath, guessMediaExtension,
    notifyAllUsersNewVideo, FOUNDER_NAME
  } = helpers;

  // MEDIA
  if (path.startsWith("/media/") && ["GET", "HEAD"].includes(method)) {
    if (!env.VIDEOS_BUCKET) {
      return json({ error: "R2 binding VIDEOS_BUCKET missing" }, 500, cors);
    }

    let key;
    try {
      key = decodeURIComponent(path.slice(7));
    } catch {
      return json({ error: "Invalid media key" }, 400, cors);
    }

    if (!key || key.includes("..") || key.startsWith("/")) {
      return json({ error: "Invalid media key" }, 400, cors);
    }

    const range = request.headers.get("Range");
    const isStory = key.startsWith("stories/");
    const safePath = encodeMediaPath(key);
    const cacheKey = !range && !isStory
      ? new Request(`${url.origin}/media/${safePath}`)
      : null;

    if (cacheKey && method === "GET") {
      const hit = await caches.default.match(cacheKey);
      if (hit) {
        const h = new Headers(hit.headers);
        h.set("X-Cache", "HIT-EDGE");
        addCors(h, cors);
        return new Response(hit.body, { status: hit.status, headers: h });
      }
    }

    const opts = {};
    if (range) {
      const m = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!m || (!m[1] && !m[2])) {
        return new Response(null, {
          status: 416,
          headers: { ...cors, "Content-Range": "bytes */*" }
        });
      }

      if (m[1]) {
        const a = Number(m[1]);
        const b = m[2] ? Number(m[2]) : null;
        if (!Number.isSafeInteger(a) || a < 0 ||
            (b !== null && (!Number.isSafeInteger(b) || b < a))) {
          return new Response(null, {
            status: 416,
            headers: { ...cors, "Content-Range": "bytes */*" }
          });
        }
        opts.range = {
          offset: a,
          length: b === null ? undefined : b - a + 1
        };
      } else {
        const n = Number(m[2]);
        if (!Number.isSafeInteger(n) || n <= 0) {
          return new Response(null, {
            status: 416,
            headers: { ...cors, "Content-Range": "bytes */*" }
          });
        }
        opts.range = { suffix: n };
      }
    }

    const obj = await env.VIDEOS_BUCKET.get(key, opts);
    if (!obj) return json({ error: "Media not found" }, 404, cors);

    const h = new Headers(cors);
    obj.writeHttpMetadata(h);
    h.set("Accept-Ranges", "bytes");
    h.set("Content-Type", obj.httpMetadata?.contentType || "video/mp4");
    h.set("Cache-Control", isStory
      ? "no-store"
      : "public,max-age=31536000,s-maxage=31536000,immutable");
    h.set("ETag", obj.httpEtag);

    if (range) {
      if (!obj.range) {
        return new Response(null, {
          status: 416,
          headers: { ...cors, "Content-Range": `bytes */${obj.size}` }
        });
      }
      const a = obj.range.offset;
      const n = obj.range.length;
      h.set("Content-Range", `bytes ${a}-${a + n - 1}/${obj.size}`);
      h.set("Content-Length", String(n));
      h.set("X-Cache", "BYPASS-RANGE");
      return new Response(method === "HEAD" ? null : obj.body, {
        status: 206,
        headers: h
      });
    }

    h.set("Content-Length", String(obj.size));
    h.set("X-Cache", isStory ? "BYPASS-STORY" : "MISS-R2");

    if (cacheKey && method === "GET" && obj.body) {
      const [a, b] = obj.body.tee();
      const cacheHeaders = new Headers(h);
      cacheHeaders.set("X-Cache", "HIT-EDGE");
      ctx.waitUntil(
        caches.default.put(
          cacheKey,
          new Response(b, { status: 200, headers: cacheHeaders })
        )
      );
      return new Response(a, { status: 200, headers: h });
    }

    return new Response(method === "HEAD" ? null : obj.body, {
      status: 200,
      headers: h
    });
  }

  // STORIES LIST
  if (path === "/api/stories" && method === "GET") {
    const now = Date.now();
    const limit = clamp(url.searchParams.get("limit"), 1, 100, 50);
    const r = await env.DB.prepare(
      "SELECT * FROM stories WHERE expires_at > ?1 AND r2_key LIKE 'stories/%' ORDER BY created_at DESC LIMIT ?2"
    ).bind(now, limit).all();

    const stories = (r.results || []).map(s => {
      const u = s.r2_key
        ? `${url.origin}/media/${encodeMediaPath(s.r2_key)}`
        : s.media_url;
      const a = normalizeDisplayName(s.display_name || s.username || FOUNDER_NAME) || FOUNDER_NAME;
      return {
        ...s,
        username: a,
        display_name: a,
        author: a,
        media_url: u,
        video_url: u,
        url: u
      };
    }).filter(x => x.url);

    return json({ ok: true, stories, count: stories.length }, 200, cors);
  }

  // UPLOAD STORY (REST alias matching frontend story.js)
  if (path === "/api/stories" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    if (!env.VIDEOS_BUCKET) {
      return json({ error: "R2 binding VIDEOS_BUCKET missing" }, 500, cors);
    }
    if (!(request.headers.get("Content-Type") || "").includes("multipart/form-data")) {
      return json({ error: "Expected multipart/form-data" }, 400, cors);
    }

    const f = await request.formData();
    const file = f.get("story") || f.get("video") || f.get("image") || f.get("file");
    if (!file || typeof file.arrayBuffer !== "function") {
      return json({ error: "Media file required" }, 400, cors);
    }
    if (file.size < 1 || file.size > 50 * 1024 * 1024) {
      return json({ error: "File must be 1 byte to 50 MB" }, 413, cors);
    }

    const mime = String(file.type || "").toLowerCase();
    if (
      mime &&
      !mime.startsWith("video/") &&
      !mime.startsWith("image/") &&
      mime !== "application/octet-stream"
    ) {
      return json({ error: "Unsupported media format" }, 415, cors);
    }

    const verifiedName = await resolveVerifiedUserName(env.DB, uid, actorName);
    const id = "sty_" + Date.now() + "_" + crypto.randomUUID().replace(/-/g, "");
    const ext = guessMediaExtension(file.name, mime);
    const key = "stories/" + id + "." + ext;
    const media = `${url.origin}/media/${encodeMediaPath(key)}`;
    const now = Date.now();
    const expiresAt = now + STORY_TTL_MS;
    const rawDur = Number(f.get("duration_sec") || f.get("duration") || 0);
    const dur = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(Math.floor(rawDur), 60) : 0;
    const caption = cleanText(f.get("caption") || f.get("description") || f.get("title") || "", 500);
    const resolution = cleanText(f.get("resolution") || "auto", 20) || "auto";
    const contentType = mime.startsWith("video/") || mime.startsWith("image/")
      ? mime
      : (["jpg", "jpeg", "png", "webp"].includes(ext) ? `image/${ext === "jpg" ? "jpeg" : ext}` : "video/mp4");

    await env.VIDEOS_BUCKET.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType, cacheControl: "no-store" }
    });

    try {
      await env.DB.prepare(
        "INSERT INTO stories(id,user_id,username,display_name,caption,r2_key,media_url,duration_sec,resolution,created_at,expires_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)"
      ).bind(
        id, uid, verifiedName, verifiedName, caption, key, media, dur,
        resolution, now, expiresAt
      ).run();
    } catch (e) {
      await env.VIDEOS_BUCKET.delete(key);
      throw e;
    }

    return json({
      ok: true,
      id,
      is_story: true,
      author: verifiedName,
      url: media,
      media_url: media,
      video_url: media,
      expires_at: expiresAt
    }, 201, cors);
  }

  // DELETE STORY BY ID (REST alias matching frontend story.js)
  const storyDeleteMatch = path.match(/^\/api\/stories\/([^/]+)$/);
  if (storyDeleteMatch && method === "DELETE") {
    const denied = requireUser();
    if (denied) return denied;
    const id = cleanText(decodeURIComponent(storyDeleteMatch[1]), 160);
    if (!id) return json({ error: "id required" }, 400, cors);

    const row = await env.DB.prepare(
      "SELECT id,user_id,r2_key FROM stories WHERE id=?1"
    ).bind(id).first();

    if (!row) return json({ error: "Not found" }, 404, cors);
    if (row.user_id !== uid && !isAdmin()) {
      return json({ error: "Forbidden" }, 403, cors);
    }
    if (row.r2_key && (!row.r2_key.startsWith("stories/") || row.r2_key.includes(".."))) {
      return json({ error: "Invalid storage key" }, 400, cors);
    }

    await env.DB.prepare("DELETE FROM stories WHERE id=?1").bind(id).run();
    if (row.r2_key && env.VIDEOS_BUCKET) {
      await env.VIDEOS_BUCKET.delete(row.r2_key);
      ctx.waitUntil(
        caches.default.delete(
          new Request(`${url.origin}/media/${encodeMediaPath(row.r2_key)}`)
        )
      );
    }
    return json({ ok: true, deleted_id: id }, 200, cors);
  }

  // STORY INTERACTIONS (view / like / reply)
  const storyActionMatch = path.match(/^\/api\/stories\/([^/]+)\/(view|like|reply)$/);
  if (storyActionMatch && method === "POST") {
    const storyId = cleanText(decodeURIComponent(storyActionMatch[1]), 160);
    const action = storyActionMatch[2];
    const b = await body();
    const actorId = uid || cleanText(b.viewerId || b.actorId || b.senderId || "guest", 128);
    const actorName = normalizeDisplayName(b.viewerName || b.senderName || actorName || FOUNDER_NAME) || FOUNDER_NAME;

    if (action === "reply") {
      const msg = cleanText(b.message || b.text || "", 500);
      if (!msg) return json({ error: "Message required" }, 400, cors);
      const story = await env.DB.prepare("SELECT user_id FROM stories WHERE id=?1").bind(storyId).first();
      if (story && story.user_id && story.user_id !== actorId) {
        await env.DB.prepare(
          "INSERT INTO notifications(id,recipient_id,type,video_id,actor_id,actor_name,message,created_at,is_read) VALUES(?1,?2,'story_reply',?3,?4,?5,?6,?7,0)"
        ).bind(
          "ntf_" + crypto.randomUUID(),
          story.user_id,
          storyId,
          actorId,
          actorName,
          `${actorName}: ${msg}`,
          Date.now()
        ).run();
      }
      return json({ ok: true, story_id: storyId }, 200, cors);
    }

    return json({ ok: true, story_id: storyId, action, actor_id: actorId }, 200, cors);
  }

  // UPLOAD STORY / VIDEO
  if (
    (path === "/api/upload-story" && method === "POST") ||
    (path === "/api/upload-video" && method === "POST")
  ) {
    const denied = requireUser();
    if (denied) return denied;
    if (!env.VIDEOS_BUCKET) {
      return json({ error: "R2 binding VIDEOS_BUCKET missing" }, 500, cors);
    }
    if (!(request.headers.get("Content-Type") || "").includes("multipart/form-data")) {
      return json({ error: "Expected multipart/form-data" }, 400, cors);
    }

    const f = await request.formData();
    const isStory = path === "/api/upload-story" ||
      f.get("is_story") === "1" ||
      String(f.get("type") || "").toLowerCase() === "story";

    const file = isStory
      ? (f.get("story") || f.get("video") || f.get("image") || f.get("file"))
      : (f.get("video") || f.get("file"));

    if (!file || typeof file.arrayBuffer !== "function") {
      return json({ error: "Media file required" }, 400, cors);
    }
    if (file.size < 1 || file.size > 50 * 1024 * 1024) {
      return json({ error: "File must be 1 byte to 50 MB" }, 413, cors);
    }

    const mime = String(file.type || "").toLowerCase();
    if (
      mime &&
      !mime.startsWith("video/") &&
      !mime.startsWith("image/") &&
      mime !== "application/octet-stream"
    ) {
      return json({ error: "Unsupported media format" }, 415, cors);
    }
    if (!isStory && mime.startsWith("image/")) {
      return json({ error: "Video file required" }, 415, cors);
    }

    const verifiedName = await resolveVerifiedUserName(env.DB, uid, actorName);

    const id = (isStory ? "sty_" : "vid_") +
      Date.now() + "_" + crypto.randomUUID().replace(/-/g, "");
    const ext = guessMediaExtension(file.name, mime);
    const key = (isStory ? "stories/" : "videos/") + id + "." + ext;
    const media = `${url.origin}/media/${encodeMediaPath(key)}`;
    const now = Date.now();
    const rawDur = Number(f.get("duration_sec") || f.get("duration") || 0);
    const dur = Number.isFinite(rawDur) && rawDur > 0
      ? Math.min(Math.floor(rawDur), 60)
      : 0;

    const caption = cleanText(
      f.get("caption") || f.get("description") || f.get("title") || "",
      isStory ? 500 : 1000
    );
    const resolution = cleanText(f.get("resolution") || "auto", 20) || "auto";
    const contentType = mime.startsWith("video/") || mime.startsWith("image/")
      ? mime
      : (["jpg", "jpeg", "png", "webp"].includes(ext) ? `image/${ext === "jpg" ? "jpeg" : ext}` : "video/mp4");

    await env.VIDEOS_BUCKET.put(key, await file.arrayBuffer(), {
      httpMetadata: {
        contentType,
        cacheControl: isStory
          ? "no-store"
          : "public,max-age=31536000,immutable"
      }
    });

    try {
      if (isStory) {
        await env.DB.prepare(
          "INSERT INTO stories(id,user_id,username,display_name,caption,r2_key,media_url,duration_sec,resolution,created_at,expires_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)"
        ).bind(
          id, uid, verifiedName, verifiedName, caption, key, media, dur,
          resolution, now, now + STORY_TTL_MS
        ).run();
      } else {
        await env.DB.prepare(
          "INSERT INTO videos(id,user_id,username,display_name,title,caption,r2_key,video_url,duration_sec,resolution,likes_count,views_count,comments_count,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,0,0,0,?11)"
        ).bind(
          id, uid, verifiedName, verifiedName, caption.slice(0, 150), caption,
          key, media, dur, resolution, now
        ).run();

        ctx.waitUntil(
          notifyAllUsersNewVideo(env, {
            actorId: uid,
            actorName: verifiedName,
            videoId: id,
            message: `${verifiedName} ने नया वीडियो अपलोड किया है।`
          }).catch(err => console.error("Broadcast video notification error:", err))
        );
      }
    } catch (e) {
      await env.VIDEOS_BUCKET.delete(key);
      throw e;
    }

    return json({
      ok: true,
      id,
      is_story: isStory,
      author: verifiedName,
      url: media,
      media_url: media,
      video_url: media,
      expires_at: isStory ? now + STORY_TTL_MS : null
    }, 201, cors);
  }

  // DELETE STORY / VIDEO
  if (
    (path === "/api/delete-story" && method === "POST") ||
    (path === "/api/delete-video" && method === "POST")
  ) {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const id = cleanText(b.storyId || b.reelId || b.id, 160);
    if (!id) return json({ error: "id required" }, 400, cors);

    const story = path === "/api/delete-story";
    const table = story ? "stories" : "videos";
    const row = await env.DB.prepare(
      `SELECT id,user_id,r2_key FROM ${table} WHERE id=?1`
    ).bind(id).first();

    if (!row) return json({ error: "Not found" }, 404, cors);
    if (row.user_id !== uid && !isAdmin()) {
      return json({ error: "Forbidden" }, 403, cors);
    }
    if (
      row.r2_key &&
      (!row.r2_key.startsWith(story ? "stories/" : "videos/") || row.r2_key.includes(".."))
    ) {
      return json({ error: "Invalid storage key" }, 400, cors);
    }

    await env.DB.prepare(`DELETE FROM ${table} WHERE id=?1`).bind(id).run();
    if (row.r2_key && env.VIDEOS_BUCKET) {
      await env.VIDEOS_BUCKET.delete(row.r2_key);
      ctx.waitUntil(
        caches.default.delete(
          new Request(`${url.origin}/media/${encodeMediaPath(row.r2_key)}`)
        )
      );
    }
    return json({ ok: true, deleted_id: id }, 200, cors);
  }

  // FEED / REELS / VIDEOS
  if (["/api/feed", "/api/reels", "/api/videos"].includes(path) && method === "GET") {
    const q = cleanText(url.searchParams.get("q"), 200);
    const user = cleanText(
      url.searchParams.get("user_id") || url.searchParams.get("userId"),
      128
    );
    const limit = clamp(url.searchParams.get("limit"), 1, 200, 100);
    const offset = clamp(url.searchParams.get("offset"), 0, 100000, 0);

    let r;
    if (path === "/api/videos" && user) {
      r = await env.DB.prepare(
        "SELECT * FROM videos WHERE user_id=?1 ORDER BY created_at DESC LIMIT ?2 OFFSET ?3"
      ).bind(user, limit, offset).all();
    } else if (q) {
      const pattern = `%${q}%`;
      r = await env.DB.prepare(
        "SELECT * FROM videos WHERE username LIKE ?1 OR display_name LIKE ?2 OR title LIKE ?3 OR caption LIKE ?4 ORDER BY created_at DESC LIMIT ?5 OFFSET ?6"
      ).bind(pattern, pattern, pattern, pattern, limit, offset).all();
    } else {
      r = await env.DB.prepare(
        "SELECT * FROM videos ORDER BY created_at DESC LIMIT ?1 OFFSET ?2"
      ).bind(limit, offset).all();
    }

    const rawVideos = r.results || [];
    const likedVideoIds = new Set();

    if (uid && rawVideos.length > 0) {
      const ids = rawVideos.map(v => String(v.id || "")).filter(Boolean);
      for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        const placeholders = chunk.map((_, idx) => `?${idx + 2}`).join(",");
        const likesRes = await env.DB.prepare(
          `SELECT video_id FROM video_likes WHERE user_id=?1 AND video_id IN (${placeholders})`
        ).bind(uid, ...chunk).all().catch(() => ({ results: [] }));
        for (const row of (likesRes.results || [])) {
          if (row?.video_id) likedVideoIds.add(String(row.video_id));
        }
      }
    }

    const videos = rawVideos.map(v => {
      const media = v.r2_key
        ? `${url.origin}/media/${encodeMediaPath(v.r2_key)}`
        : v.video_url;
      const a = normalizeDisplayName(v.display_name || v.username || FOUNDER_NAME) || FOUNDER_NAME;
      const viewerLiked = likedVideoIds.has(String(v.id || ""));
      return {
        ...v,
        username: a,
        display_name: a,
        author: a,
        video_url: media,
        url: media,
        viewer_liked: viewerLiked,
        liked: viewerLiked
      };
    }).filter(v => v.url);

    return json({
      ok: true,
      feed: "all_users",
      videos,
      reels: videos,
      limit,
      offset,
      count: videos.length,
      has_more: videos.length === limit
    }, 200, cors);
  }

  return null;
}

export async function cleanupExpiredStories(env, ensureSchema) {
  if (!env.DB || !env.VIDEOS_BUCKET) {
    throw new Error("DB and VIDEOS_BUCKET bindings required");
  }

  await ensureSchema(env.DB);
  const now = Date.now();

  const r = await env.DB.prepare(
    "SELECT id,r2_key FROM stories WHERE expires_at<=?1 ORDER BY expires_at LIMIT ?2"
  ).bind(now, STORY_CLEANUP_BATCH).all();

  let deleted = 0;
  let failed = 0;

  for (const s of r.results || []) {
    try {
      const k = String(s.r2_key || "");
      if (k.startsWith("stories/") && !k.includes("..")) {
        await env.VIDEOS_BUCKET.delete(k);
      }
      await env.DB.prepare(
        "DELETE FROM stories WHERE id=?1 AND expires_at<=?2"
      ).bind(s.id, now).run();
      deleted++;
    } catch (e) {
      failed++;
      console.error("Story cleanup item failed", s.id, e);
    }
  }

  console.log("Story cleanup", {
    checked: (r.results || []).length,
    deleted,
    failed
  });

  return { deleted, failed };
}
