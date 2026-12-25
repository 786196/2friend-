export async function handleUserRoutes(ctxData) {
  const {
    env, ctx, url, path, method, cors,
    uid, hasFirebaseLogin, actorName,
    requireUser, isAdmin, requireAdmin, body,
    helpers
  } = ctxData;
  const {
    json, cleanText, clamp, normalizeDisplayName,
    resolveVerifiedUserName, splitUsageAcrossIstDays,
    getIndiaDayKey, formatChatMessage, parseReactionsMap,
    findUserReactionEmoji, summarizeReactions,
    createNotification, notifyAllUsersBroadcast,
    FOUNDER_NAME
  } = helpers;

  // FOUNDER BROADCAST NOTIFICATION
  if (path === "/api/notifications/broadcast" && method === "POST") {
    const denied = requireAdmin();
    if (denied) return denied;
    const b = await body();
    const message = cleanText(b.message || b.text || "", 500);
    const title = cleanText(b.title || "2friend", 80) || "2friend";
    if (!message) return json({ ok: false, error: "Message required" }, 400, cors);

    ctx.waitUntil(
      notifyAllUsersBroadcast(env, {
        actorId: uid,
        actorName: FOUNDER_NAME,
        title,
        message
      }).catch(err => console.error("Manual broadcast error:", err))
    );

    return json({ ok: true, sent: true, message }, 200, cors);
  }

  // VIDEO VIEW
  if (path === "/api/view" && method === "POST") {
    const b = await body();
    const id = cleanText(b.reelId || b.videoId || b.id, 160);
    if (!id) return json({ error: "reelId required" }, 400, cors);

    const updated = await env.DB.prepare(
      "UPDATE videos SET views_count = views_count + 1 WHERE id=?1 RETURNING views_count"
    ).bind(id).first().catch(() => null);

    if (!updated) {
      const res = await env.DB.prepare(
        "UPDATE videos SET views_count = views_count + 1 WHERE id=?1"
      ).bind(id).run();
      if (!res.meta?.changes) return json({ error: "Video not found" }, 404, cors);
      const row = await env.DB.prepare(
        "SELECT views_count FROM videos WHERE id=?1"
      ).bind(id).first();
      return json({ ok: true, views: Number(row?.views_count || 0) }, 200, cors);
    }

    return json({ ok: true, views: Number(updated.views_count || 0) }, 200, cors);
  }

  // COMMENTS GET
  if (path === "/api/comments" && method === "GET") {
    const id = cleanText(url.searchParams.get("reelId"), 160);
    if (!id) return json({ ok: true, comments: [] }, 200, cors);

    const r = await env.DB.prepare(
      "SELECT id,video_id,user_id,display_name,text,created_at FROM comments WHERE video_id=?1 ORDER BY created_at DESC LIMIT 100"
    ).bind(id).all();

    return json({
      ok: true,
      comments: (r.results || []).map(c => ({
        ...c,
        author: normalizeDisplayName(c.display_name) || FOUNDER_NAME
      }))
    }, 200, cors);
  }

  // COMMENTS POST
  if (path === "/api/comments" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const id = cleanText(b.reelId, 160);
    const txt = cleanText(b.text, 2000);
    if (!id || !txt) {
      return json({ error: "reelId and text required" }, 400, cors);
    }

    const v = await env.DB.prepare("SELECT user_id FROM videos WHERE id=?1").bind(id).first();
    if (!v) return json({ error: "Video not found" }, 404, cors);

    const verifiedName = await resolveVerifiedUserName(env.DB, uid, actorName);
    const cid = "cmt_" + crypto.randomUUID();
    const now = Date.now();

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO comments(id,video_id,user_id,display_name,text,created_at) VALUES(?1,?2,?3,?4,?5,?6)"
      ).bind(cid, id, uid, verifiedName, txt, now),
      env.DB.prepare(
        "UPDATE videos SET comments_count=comments_count+1 WHERE id=?1"
      ).bind(id)
    ]);

    if (v.user_id && v.user_id !== uid) {
      await createNotification(env, {
        recipientId: v.user_id,
        actorId: uid,
        actorName: verifiedName,
        type: "comment",
        videoId: id,
        message: `${verifiedName} ने आपके वीडियो पर comment किया।`
      }, ctx);
    }

    return json({
      ok: true,
      comment: { id: cid, reelId: id, author: verifiedName, text: txt, created_at: now }
    }, 201, cors);
  }

  // LIKE
  if (path === "/api/like" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const id = cleanText(b.reelId, 160);

    if (!id || typeof b.liked !== "boolean") {
      return json({ error: "reelId and boolean liked required" }, 400, cors);
    }

    const v = await env.DB.prepare("SELECT user_id FROM videos WHERE id=?1").bind(id).first();
    if (!v) return json({ error: "Video not found" }, 404, cors);

    const verifiedName = await resolveVerifiedUserName(env.DB, uid, actorName);

    if (b.liked) {
      const r = await env.DB.prepare(
        "INSERT OR IGNORE INTO video_likes(video_id,user_id,created_at) VALUES(?1,?2,?3)"
      ).bind(id, uid, Date.now()).run();

      if (r.meta?.changes && v.user_id && v.user_id !== uid) {
        await createNotification(env, {
          recipientId: v.user_id,
          actorId: uid,
          actorName: verifiedName,
          type: "like",
          videoId: id,
          message: `${verifiedName} ने आपका वीडियो Like किया।`
        }, ctx);
      }
    } else {
      await env.DB.prepare(
        "DELETE FROM video_likes WHERE video_id=?1 AND user_id=?2"
      ).bind(id, uid).run();
    }

    await env.DB.prepare(
      "UPDATE videos SET likes_count=(SELECT COUNT(*) FROM video_likes WHERE video_id=?1) WHERE id=?2"
    ).bind(id, id).run();

    const n = await env.DB.prepare("SELECT likes_count FROM videos WHERE id=?1").bind(id).first();
    return json({ ok: true, likes: Number(n?.likes_count || 0), liked: b.liked }, 200, cors);
  }

  // BOOKMARK
  if (path === "/api/bookmark" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const id = cleanText(b.reelId || b.id, 160);
    if (!id) return json({ error: "reelId required" }, 400, cors);

    if (b.bookmarked === false) {
      await env.DB.prepare("DELETE FROM bookmarks WHERE user_id=?1 AND reel_id=?2").bind(uid, id).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO bookmarks(user_id,reel_id,created_at) VALUES(?1,?2,?3) ON CONFLICT(user_id,reel_id) DO UPDATE SET created_at=excluded.created_at"
      ).bind(uid, id, Date.now()).run();
    }
    return json({ ok: true, reelId: id, bookmarked: b.bookmarked !== false }, 200, cors);
  }

  // FOLLOW STATS
  if (path === "/api/follow/stats" && method === "GET") {
    const targetUid = cleanText(url.searchParams.get("targetUid") || url.searchParams.get("userId") || "", 128);
    if (!targetUid) return json({ error: "targetUid required" }, 400, cors);

    const cntRow = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM followers WHERE following_id=?1").bind(targetUid).first();
    let isFollowing = false;
    if (hasFirebaseLogin) {
      const row = await env.DB.prepare("SELECT 1 AS ok FROM followers WHERE follower_id=?1 AND following_id=?2 LIMIT 1").bind(uid, targetUid).first();
      isFollowing = Boolean(row?.ok);
    }
    return json({ ok: true, targetUid, followersCount: Number(cntRow?.cnt || 0), isFollowing }, 200, cors);
  }

  // FOLLOW
  if (path === "/api/follow" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const targetUid = cleanText(b.targetUid || b.userId || b.followingId || "", 128);
    if (!targetUid || targetUid === uid) return json({ error: "Valid targetUid required" }, 400, cors);

    const following = b.following !== false;
    if (following) {
      await env.DB.prepare("INSERT OR IGNORE INTO followers(follower_id,following_id,created_at) VALUES(?1,?2,?3)").bind(uid, targetUid, Date.now()).run();
    } else {
      await env.DB.prepare("DELETE FROM followers WHERE follower_id=?1 AND following_id=?2").bind(uid, targetUid).run();
    }
    const cntRow = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM followers WHERE following_id=?1").bind(targetUid).first();
    return json({ ok: true, targetUid, following, isFollowing: following, followersCount: Number(cntRow?.cnt || 0) }, 200, cors);
  }

  // REPORT
  if (path === "/api/report" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const targetType = cleanText(b.targetType || b.type || "video", 32);
    const targetId = cleanText(b.targetId || b.reelId || b.userId || b.id || "", 160);
    const reason = cleanText(b.reason || "", 1000);
    if (!targetId || !reason) return json({ error: "targetId and reason required" }, 400, cors);

    const id = "rpt_" + crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES(?1,?2,?3,?4,?5,?6)"
    ).bind(id, uid, targetType, targetId, reason, Date.now()).run();
    return json({ ok: true, id }, 201, cors);
  }

  // USERS LIST
  if (path === "/api/users" && method === "GET") {
    const limit = clamp(url.searchParams.get("limit"), 1, 200, 100);
    const r = await env.DB.prepare(
      `SELECT id, id AS uid, display_name, username,
              CASE WHEN LOWER(display_name) = '2friend founder' OR LOWER(username) = '2friend founder' THEN 1 ELSE 0 END AS is_founder,
              updated_at
       FROM users
       ORDER BY is_founder DESC, updated_at DESC
       LIMIT ?1`
    ).bind(limit).all().catch(() => ({ results: [] }));
    const users = (r && Array.isArray(r.results))
      ? r.results.map(u => ({
          ...u,
          display_name: normalizeDisplayName(u.display_name || u.username || FOUNDER_NAME) || FOUNDER_NAME,
          is_founder: Boolean(u.is_founder)
        }))
      : [];
    return json({ ok: true, users }, 200, cors);
  }

  // CHAT GET
  if (path === "/api/chat" && method === "GET") {
    const denied = requireUser();
    if (denied) return denied;
    const peerUid = cleanText(url.searchParams.get("peerUid") || url.searchParams.get("receiverId") || url.searchParams.get("user2") || "", 128);
    if (!peerUid || peerUid === uid) return json({ error: "Valid peerUid required" }, 400, cors);

    const limit = clamp(url.searchParams.get("limit"), 1, 500, 300);
    const r = await env.DB.prepare(
      `SELECT id,sender_id,sender_name,receiver_id,receiver_name,text,
              reply_to_id,reply_to_text,reply_to_sender,reactions_json,is_deleted,deleted_at,created_at
       FROM messages
       WHERE (sender_id=?1 AND receiver_id=?2) OR (sender_id=?2 AND receiver_id=?1)
       ORDER BY created_at ASC LIMIT ?3`
    ).bind(uid, peerUid, limit).all();

    return json({ ok: true, unlimited: true, messages: (r.results || []).map(m => formatChatMessage(m, uid)) }, 200, cors);
  }

  // CHAT POST
  if (path === "/api/chat" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const peerUid = cleanText(b.peerUid || b.receiverId || "", 128);
    const txt = cleanText(b.text, 2000);
    const replyToId = cleanText(b.replyToId || b.reply_to_id || "", 160);
    if (!peerUid || peerUid === uid || !txt) return json({ error: "Valid peerUid and text required" }, 400, cors);

    const recRow = await env.DB.prepare("SELECT id,display_name,username FROM users WHERE id=?1").bind(peerUid).first();
    if (!recRow) return json({ error: "Receiver user not found" }, 404, cors);

    const verifiedName = await resolveVerifiedUserName(env.DB, uid, actorName);
    const now = Date.now();
    let replyText = "", replySender = "", validReplyId = "";

    if (replyToId) {
      const target = await env.DB.prepare(
        `SELECT id,sender_id,sender_name,receiver_id,text,is_deleted
         FROM messages
         WHERE id=?1 AND ((sender_id=?2 AND receiver_id=?3) OR (sender_id=?3 AND receiver_id=?2))`
      ).bind(replyToId, uid, peerUid).first();
      if (target) {
        validReplyId = target.id;
        replySender = normalizeDisplayName(target.sender_name) || FOUNDER_NAME;
        replyText = target.is_deleted ? "मैसेज हटा दिया गया" : cleanText(target.text, 300);
      }
    }

    const receiverName = normalizeDisplayName(recRow.display_name || recRow.username || FOUNDER_NAME) || FOUNDER_NAME;
    const id = "msg_" + crypto.randomUUID();

    await env.DB.prepare(
      `INSERT INTO messages(
         id,sender_id,sender_name,receiver_id,receiver_name,text,
         reply_to_id,reply_to_text,reply_to_sender,reactions_json,is_deleted,deleted_at,created_at
       ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,'{}',0,0,?10)`
    ).bind(id, uid, verifiedName, peerUid, receiverName, txt, validReplyId, replyText, replySender, now).run();

    const created = await env.DB.prepare(
      `SELECT id,sender_id,sender_name,receiver_id,receiver_name,text,
              reply_to_id,reply_to_text,reply_to_sender,reactions_json,is_deleted,deleted_at,created_at
       FROM messages WHERE id=?1`
    ).bind(id).first();

    return json({
      ok: true, id, sender: verifiedName, receiver: receiverName,
      created_at: now, timestamp: now,
      message: created ? formatChatMessage(created, uid) : null
    }, 201, cors);
  }

  // CHAT REACTION
  if (path === "/api/chat/reaction" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const msgId = cleanText(b.messageId || b.msgId || b.id || "", 160);
    const emoji = cleanText(b.emoji || b.reaction || "", 16);
    if (!msgId || !emoji) return json({ error: "messageId and emoji required" }, 400, cors);

    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await env.DB.prepare(
        `SELECT id,sender_id,receiver_id,reactions_json,is_deleted
         FROM messages WHERE id=?1 AND (sender_id=?2 OR receiver_id=?2)`
      ).bind(msgId, uid).first();
      if (!row) return json({ error: "Message not found" }, 404, cors);
      if (row.is_deleted) return json({ error: "Cannot react to deleted message" }, 400, cors);

      const prevRaw = String(row.reactions_json || "{}");
      const map = parseReactionsMap(prevRaw);
      const existingEmoji = findUserReactionEmoji(map, uid);

      for (const key of Object.keys(map)) {
        map[key] = (map[key] || []).filter(u => u !== uid);
        if (map[key].length === 0) delete map[key];
      }
      if (existingEmoji !== emoji) map[emoji] = [...(map[emoji] || []), uid];

      const serialized = JSON.stringify(map);
      const res = await env.DB.prepare("UPDATE messages SET reactions_json=?1 WHERE id=?2 AND reactions_json=?3").bind(serialized, msgId, prevRaw).run();
      if (res.meta?.changes) {
        const summary = summarizeReactions(map, uid);
        return json({ ok: true, messageId: msgId, reactions: summary.reactions, userReaction: summary.userReaction }, 200, cors);
      }
    }
    return json({ ok: false, error: "Conflict updating reaction, retry" }, 409, cors);
  }

  // CHAT DELETE
  if (path === "/api/chat/delete" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const msgId = cleanText(b.messageId || b.msgId || b.id || "", 160);
    if (!msgId) return json({ error: "messageId required" }, 400, cors);

    const row = await env.DB.prepare("SELECT id,sender_id,is_deleted FROM messages WHERE id=?1").bind(msgId).first();
    if (!row) return json({ error: "Message not found" }, 404, cors);
    if (row.sender_id !== uid) return json({ error: "Only the sender can delete this message" }, 403, cors);

    const now = Date.now();
    await env.DB.prepare("UPDATE messages SET text='', is_deleted=1, deleted_at=?1 WHERE id=?2 AND sender_id=?3").bind(now, msgId, uid).run();
    return json({ ok: true, deleted_id: msgId, is_deleted: true, deleted_at: now }, 200, cors);
  }

  // PRESENCE PING
  if (path === "/api/presence/ping" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const now = Date.now();
    const verifiedName = await resolveVerifiedUserName(env.DB, uid, actorName);
    const previous = await env.DB.prepare("SELECT last_seen FROM presence WHERE user_id=?1").bind(uid).first();
    const lastSeen = Number(previous?.last_seen || 0);
    const cappedStart = lastSeen > 0 ? Math.max(lastSeen, now - 90000) : now;
    const segments = splitUsageAcrossIstDays(cappedStart, now);

    await env.DB.prepare(
      `INSERT INTO presence(user_id,display_name,username,avatar_url,last_seen)
       VALUES(?1,?2,?2,'',?3)
       ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name, username=excluded.username, last_seen=excluded.last_seen`
    ).bind(uid, verifiedName, now).run();

    for (const seg of segments) {
      if (seg.seconds <= 0) continue;
      await env.DB.prepare(
        `INSERT INTO daily_usage(user_id,day_key,display_name,active_seconds,updated_at)
         VALUES(?1,?2,?3,?4,?5)
         ON CONFLICT(user_id,day_key) DO UPDATE SET
           display_name=excluded.display_name,
           active_seconds=daily_usage.active_seconds + excluded.active_seconds,
           updated_at=excluded.updated_at`
      ).bind(uid, seg.dayKey, verifiedName, seg.seconds, now).run();
    }

    const totalAdded = segments.reduce((acc, s) => acc + s.seconds, 0);
    return json({ ok: true, last_seen: now, added_seconds: totalAdded, segments, day: getIndiaDayKey(now) }, 200, cors);
  }

  // PRESENCE STATS
  if (path === "/api/presence/stats" && method === "GET") {
    const now = Date.now();
    const indiaDay = getIndiaDayKey(now);
    const r = await env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS cnt FROM presence WHERE last_seen>=?1").bind(now - 120000).first();
    const d = await env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS cnt FROM daily_usage WHERE day_key=?1 AND active_seconds>0").bind(indiaDay).first();
    return json({ ok: true, day: indiaDay, onlineCount: Number(r?.cnt || 0), active24hCount: Number(d?.cnt || 0) }, 200, cors);
  }

  // SAVE NOTIFICATION TOKEN
  if (path === "/api/save-token" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const token = cleanText(b.subscriptionId || b.subscription_id || b.playerId || b.player_id || b.token, 200);
    if (!token) return json({ error: "subscriptionId required" }, 400, cors);

    await env.DB.prepare(
      "INSERT INTO notification_tokens(user_id,subscription_id,updated_at) VALUES(?1,?2,?3) ON CONFLICT(user_id) DO UPDATE SET subscription_id=excluded.subscription_id,updated_at=excluded.updated_at"
    ).bind(uid, token, Date.now()).run();
    return json({ ok: true, saved: true }, 200, cors);
  }

  // NOTIFICATIONS GET
  if (path === "/api/notifications" && method === "GET") {
    const denied = requireUser();
    if (denied) return denied;
    const r = await env.DB.prepare(
      "SELECT id,type,video_id,actor_id,actor_name,message,created_at,is_read FROM notifications WHERE recipient_id=?1 ORDER BY created_at DESC LIMIT 100"
    ).bind(uid).all();
    return json({ ok: true, notifications: r.results || [] }, 200, cors);
  }

  // NOTIFICATIONS READ
  if (path === "/api/notifications/read" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const id = cleanText(b.id, 160);
    if (!id) return json({ error: "Notification id required" }, 400, cors);
    await env.DB.prepare("UPDATE notifications SET is_read=1 WHERE id=?1 AND recipient_id=?2").bind(id, uid).run();
    return json({ ok: true }, 200, cors);
  }

  // GOOGLE AUTH / USER PROFILE
  if (path === "/api/auth/google" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const b = await body();
    const email = cleanText(auth.user?.email || "", 200);
    const rawDisplay = cleanText(b.publicName || b.displayName || b.name || auth.user?.name || email || FOUNDER_NAME, 80);
    const publicName = normalizeDisplayName(rawDisplay) || FOUNDER_NAME;

    await env.DB.prepare(
      "INSERT INTO users(id,username,display_name,bio,avatar_url,cover_url,updated_at) VALUES(?1,?2,?3,'','','',?4) ON CONFLICT(id) DO UPDATE SET username=excluded.username,display_name=excluded.display_name,updated_at=excluded.updated_at"
    ).bind(uid, email || publicName, publicName, Date.now()).run();

    return json({ ok: true, persistent: true, user: { uid, email, displayName: publicName, publicName } }, 200, cors);
  }

  // ACCOUNT DELETION
  if (path === "/api/auth/delete-account" && method === "POST") {
    const denied = requireUser();
    if (denied) return denied;
    const verifiedName = await resolveVerifiedUserName(env.DB, uid, actorName);
    if (isAdmin() || verifiedName.toLowerCase() === FOUNDER_NAME.toLowerCase()) {
      return json({ ok: false, error: "Founder/Admin account cannot be deleted" }, 403, cors);
    }

    const mediaRows = await env.DB.prepare(
      "SELECT r2_key FROM videos WHERE user_id=?1 UNION ALL SELECT r2_key FROM stories WHERE user_id=?1"
    ).bind(uid).all();

    if (env.VIDEOS_BUCKET) {
      for (const row of (mediaRows.results || [])) {
        const key = String(row?.r2_key || "");
        if (key && !key.includes("..") && (key.startsWith("videos/") || key.startsWith("stories/"))) {
          await env.VIDEOS_BUCKET.delete(key).catch(() => {});
        }
      }
    }

    await env.DB.batch([
      env.DB.prepare("DELETE FROM videos WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM stories WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM comments WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM video_likes WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM bookmarks WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM followers WHERE follower_id=?1 OR following_id=?1").bind(uid, uid),
      env.DB.prepare("DELETE FROM notification_tokens WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM notifications WHERE recipient_id=?1 OR actor_id=?1").bind(uid, uid),
      env.DB.prepare("DELETE FROM presence WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM daily_usage WHERE user_id=?1").bind(uid),
      env.DB.prepare("DELETE FROM messages WHERE sender_id=?1 OR receiver_id=?1").bind(uid, uid),
      env.DB.prepare("DELETE FROM users WHERE id=?1").bind(uid)
    ]);

    return json({ ok: true, deleted_uid: uid }, 200, cors);
  }

  // TOP 6 REWARDS
  if (path === "/api/rewards/top6" && method === "GET") {
    const denied = requireAdmin();
    if (denied) return denied;
    const now = Date.now();
    const indiaDay = getIndiaDayKey(now);

    const usageRows = await env.DB.prepare(
      `SELECT user_id,display_name,active_seconds FROM daily_usage WHERE day_key=?1 ORDER BY active_seconds DESC LIMIT 50`
    ).bind(indiaDay).all();
    const savedRows = await env.DB.prepare("SELECT * FROM rewards WHERE is_deleted=0").all();
    const deletedRows = await env.DB.prepare("SELECT user_key,user_name FROM rewards WHERE is_deleted=1").all();

    const deletedSet = new Set((deletedRows.results || []).map(x => String(x.user_key || normalizeDisplayName(x.user_name)).toLowerCase()));
    const savedMap = new Map((savedRows.results || []).map(x => [String(x.user_key || normalizeDisplayName(x.user_name)).toLowerCase(), x]));
    const users = [];

    for (const u of (usageRows.results || [])) {
      const name = normalizeDisplayName(u.display_name);
      const key = name.toLowerCase();
      if (!name || key === FOUNDER_NAME.toLowerCase() || deletedSet.has(key)) continue;
      const saved = savedMap.get(key);
      const activeSeconds = Number(u.active_seconds || 0);
      users.push({
        id: saved?.id || `rwd_${u.user_id}`,
        userId: u.user_id,
        name,
        amount: Number(saved?.amount) > 0 ? Number(saved.amount) : 20,
        approved: Boolean(saved?.approved),
        paytm: String(saved?.paytm || ""),
        paid: Boolean(saved?.paid),
        rewardCount: Number(saved?.reward_count || 0),
        activeSeconds,
        activeMinutes: Math.floor(activeSeconds / 60),
        isActiveRecently: (now - Number(saved?.updated_at || 0)) <= 86400000
      });
    }

    users.sort((a, b) => b.activeSeconds - a.activeSeconds);
    return json({ ok: true, day: indiaDay, users: users.slice(0, 6) }, 200, cors);
  }

  // REWARD APPROVE / DELETE / CLEAR
  if (["/api/rewards/approve", "/api/rewards/delete", "/api/rewards/clear"].includes(path) && method === "POST") {
    const denied = requireAdmin();
    if (denied) return denied;
    const b = await body();
    const now = Date.now();
    const indiaDay = getIndiaDayKey(now);

    if (path.endsWith("/clear")) {
      await env.DB.prepare("UPDATE rewards SET is_deleted=1, updated_at=?1").bind(now).run();
      return json({ ok: true }, 200, cors);
    }

    const user = normalizeDisplayName(cleanText(b.username || b.name, 100));
    const userKey = user.toLowerCase();

    if (path.endsWith("/delete")) {
      const id = cleanText(b.userId || b.id, 160);
      if (!user && !id) return json({ error: "username or id required" }, 400, cors);
      if (user) {
        await env.DB.prepare(
          `INSERT INTO rewards(user_key,id,user_name,amount,approved,paytm,paid,reward_count,is_deleted,updated_at)
           VALUES(?1,?2,?3,0,0,'',0,0,1,?4)
           ON CONFLICT(user_key) DO UPDATE SET is_deleted=1,updated_at=excluded.updated_at`
        ).bind(userKey, id || "rwd_" + userKey, user, now).run();
      } else {
        await env.DB.prepare("UPDATE rewards SET is_deleted=1, updated_at=?1 WHERE id=?2").bind(now, id).run();
      }
      return json({ ok: true }, 200, cors);
    }

    if (!user) return json({ error: "username required" }, 400, cors);
    const id = cleanText(b.userId || b.id || "rwd_" + userKey, 160);
    const amount = Number(b.amount);
    const valid = Number.isFinite(amount) && amount > 0 ? Math.min(Math.floor(amount), 100000) : 20;
    const approved = b.approved === undefined ? 1 : (b.approved ? 1 : 0);
    const paid = b.paid ? 1 : 0;
    const paytm = cleanText(b.paytm, 120);
    const grantRepeat = Boolean(b.grantRepeat || b.incrementReward);

    const existing = await env.DB.prepare("SELECT reward_count, paid FROM rewards WHERE user_key=?1").bind(userKey).first();
    let nextCount = Number(existing?.reward_count || 0);
    if (grantRepeat || (paid && !existing?.paid)) nextCount += 1;
    if (Number.isFinite(Number(b.rewardCount)) && Number(b.rewardCount) > nextCount) {
      nextCount = Math.min(100000, Math.floor(Number(b.rewardCount)));
    }

    const stmts = [
      env.DB.prepare(
        `INSERT INTO rewards(user_key,id,user_name,amount,approved,paytm,paid,reward_count,is_deleted,updated_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,0,?9)
         ON CONFLICT(user_key) DO UPDATE SET
           id=excluded.id, user_name=excluded.user_name, amount=excluded.amount,
           approved=excluded.approved,
           paytm=CASE WHEN excluded.paytm!='' THEN excluded.paytm ELSE rewards.paytm END,
           paid=excluded.paid, reward_count=excluded.reward_count, is_deleted=0, updated_at=excluded.updated_at`
      ).bind(userKey, id, user, valid, approved, paytm, paid, nextCount, now)
    ];

    if (paid || grantRepeat) {
      stmts.push(
        env.DB.prepare(
          "INSERT INTO reward_events(id,user_key,user_name,day_key,amount,paid,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7)"
        ).bind("rwe_" + crypto.randomUUID(), userKey, user, indiaDay, valid, paid, now)
      );
    }

    await env.DB.batch(stmts);
    return json({ ok: true, rewardCount: nextCount }, 200, cors);
  }

  if (["/api/auth/signup", "/api/auth/login"].includes(path)) {
    return json({ ok: false, error: "Use Firebase Authentication for sign up and sign in" }, 501, cors);
  }

  return null;
}

